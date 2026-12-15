// E6 — Excel interno de cada rateio (docs/planos/e6-saidas-conferencia.md, seção 4): lido de volta com o SheetJS, o arquivo tem
// FÓRMULAS VIVAS (e cada fórmula, recalculada aqui, dá o valor guardado na célula: nenhuma referência errada), todos os clientes
// do mês pelo nome (uso interno) e a coluna "Cobrado (sistema)" somando exatamente os centavos do cálculo. Só do mês fechado.
// Fixtures de aceite (CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG1G2Fixture } from '../../helpers/g1g2-fixture.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { loadGeradorFixture, loadLixoFixture } from '../../helpers/e5-fixture.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';
import { fixtureG1G2 } from '../../aceite/montar-g1g2.js';
import { fixtureAceite } from '../../aceite/montar-g3.js';
import { fixtureGerador, fixtureLixo } from '../../aceite/montar-gerador-lixo.js';

/** Valor de uma célula para o recálculo (vazia = 0, como no Excel). */
const valueAt = (sheet, address) => {
  const cell = sheet[address.replaceAll('$', '')];
  return typeof cell?.v === 'number' ? cell.v : 0;
};

/** Recalcula a fórmula: SUM de intervalo e aritmética com endereços (o que as planilhas usam; IF/ROUND ficam de fora). */
function evaluate(sheet, f) {
  const expr = f
    .replace(/SUM\((\$?[A-Z]+\$?\d+):(\$?[A-Z]+\$?\d+)\)/g, (_, a, b) => {
      const range = XLSX.utils.decode_range(`${a}:${b}`.replaceAll('$', ''));
      let total = 0;
      for (let r = range.s.r; r <= range.e.r; r += 1) {
        for (let c = range.s.c; c <= range.e.c; c += 1) total += valueAt(sheet, XLSX.utils.encode_cell({ r, c }));
      }

      return `(${total})`;
    })
    .replace(/\$?[A-Z]+\$?\d+/g, (address) => `(${valueAt(sheet, address)})`);
  assert.match(expr, /^[\d\s.+\-*/()e]+$/, `fórmula fora do recálculo do teste: ${f}`);
  return arithmetic(expr);
}

/** + − × ÷ e parênteses sobre números (sem eval). */
function arithmetic(text) {
  const tokens = text.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|[-+*/()]/g);
  let i = 0;
  const factor = () => {
    const token = tokens[i++];
    if (token === '-') return -factor();
    if (token === '(') {
      const value = sum();
      i += 1; // ')'
      return value;
    }

    return Number(token);
  };
  const product = () => {
    let value = factor();
    while (tokens[i] === '*' || tokens[i] === '/') value = tokens[i++] === '*' ? value * factor() : value / factor();
    return value;
  };
  const sum = () => {
    let value = product();
    while (tokens[i] === '+' || tokens[i] === '-') value = tokens[i++] === '+' ? value + product() : value - product();
    return value;
  };
  return sum();
}

/** Lê o arquivo; confere fórmula × valor guardado; devolve a aba, as linhas e quantas fórmulas há. */
function readBack(buffer, rateio) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellFormula: true });
  // O rateio e, por último, a aba "Ajustes" (os ajustes do mês um a um; Bruno, 04/11/2026). No ABL, que não usa ajuste (revisão
  // de 07/11/2026, 1.2; DA-74), sem ajuste lançado não há a aba.
  if (rateio === 'ABL') {
    assert.equal(workbook.SheetNames.length, 1, workbook.SheetNames.join(', '));
  } else {
    assert.deepEqual([workbook.SheetNames.length, workbook.SheetNames.at(-1)], [2, 'Ajustes']);
  }
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const ajustes = workbook.Sheets.Ajustes ? XLSX.utils.sheet_to_json(workbook.Sheets.Ajustes, { header: 1, raw: true }) : null;
  let formulas = 0;
  for (const [address, cell] of Object.entries(sheet)) {
    if (address.startsWith('!') || !cell.f || /^IF\(/.test(cell.f)) continue;
    formulas += 1;
    const expected = evaluate(sheet, cell.f);
    assert.ok(Math.abs(expected - cell.v) <= 1e-6 * Math.max(1, Math.abs(expected)), `${address} = ${cell.f}: ${expected} ≠ ${cell.v}`);
  }

  return { sheet, rows: XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true }), formulas, ajustes };
}

/** Soma da coluna "Cobrado (sistema)" nas linhas de cliente (até a linha TOTAL de cada bloco). */
function charged(rows) {
  let column = -1;
  let total = 0;
  for (const row of rows) {
    const index = row.indexOf('Cobrado (sistema)');
    if (index >= 0) {
      column = index;
      continue;
    }

    if (column < 0) continue;
    if (row[0] === 'TOTAL') break;
    if (typeof row[column] === 'number') total += row[column];
  }

  return Math.round(total * 100);
}

async function excelOf(env, month, rateio) {
  await env.closeMonth(month, rateio);
  const calc = await env.g3CalcStore.latestCalc(month, rateio);
  const snapshot = await env.g3CalcStore.latestSnapshot(month, rateio);
  const file = await env.emissions.spreadsheet(env.as('financeiro'), month, rateio);
  return { calc, snapshot, file, ...readBack(file.conteudo, rateio) };
}

const allNamesIn = (rows, snapshot) => {
  const text = rows.flat().filter((v) => typeof v === 'string');
  for (const { nome } of snapshot.entradas.cadastroClientes) assert.ok(text.includes(nome), `${nome} no Excel interno`);
};

test('E6-XLS-001 G1+G2: fórmulas vivas (tarifa, kWh × tarifa, somas) que batem; cobrado = centavos do cálculo; só do mês fechado', async () => {
  const env = await createE1World();
  await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  await env.g1g2Calc.calculate(env.as('operador'), '2026-09', 'c');
  await assert.rejects(env.emissions.spreadsheet(env.as('financeiro'), '2026-09', 'G1G2'), (e) => e.code === 'not-closed');
  const { calc, snapshot, file, rows, formulas } = await excelOf(env, '2026-09', 'G1G2');
  assert.equal(file.nomeArquivo, 'RELATORIO-INTERNO_Rateio-Energia-G1G2-2026-09.xlsx');
  assert.equal(file.formato, 'xlsx');
  assert.ok(formulas >= 3 * calc.resultado.linhas.length, `${formulas} fórmulas`);
  assert.equal(charged(rows), Number(calc.resultado.totalCobradoCentavos));
  allNamesIn(rows, snapshot);
});

test('E6-XLS-002 G3: A, B, C, custo total e consumo = base × CM % como fórmulas que batem; cobrado = centavos do cálculo', async () => {
  const env = await createE1World();
  await loadG3Fixture(env, fixtureAceite('2026-09'));
  await env.g3Calc.calculate(env.as('operador'), '2026-09', 'c');
  const { calc, snapshot, rows, formulas } = await excelOf(env, '2026-09', 'G3');
  assert.ok(formulas > 20, `${formulas} fórmulas`);
  assert.equal(charged(rows), Number(calc.resultado.totalCobradoCentavos));
  allNamesIn(rows, snapshot);
});

test('E6-XLS-003 gerador e lixo: ocorrências, taxa adm., pool e colunas (A)(B)(C) como fórmulas; cobrado = centavos do cálculo', async () => {
  for (const [load, fixture, rateio, calcOf] of [
    [loadGeradorFixture, fixtureGerador, 'GERADOR', (env) => env.geradorCalc],
    [loadLixoFixture, fixtureLixo, 'LIXO', (env) => env.lixoCalc],
  ]) {
    const env = await createE1World();
    await load(env, fixture('2026-08'));
    await calcOf(env).calculate(env.as('operador'), '2026-08', 'c');
    const { calc, snapshot, rows, formulas } = await excelOf(env, '2026-08', rateio);
    assert.ok(formulas > 10, `${rateio}: ${formulas} fórmulas`);
    assert.equal(charged(rows), Number(calc.resultado.totalCobradoCentavos), rateio);
    allNamesIn(rows, snapshot);
  }
});

test('E6-XLS-004 ABL: um bloco por lançamento com subtotal e o total geral; valor final = o do lançamento', async () => {
  const env = await createE1World();
  const { lancamento } = await loadAblFixture(env);
  await env.abl.create(env.as('operador'), await lancamento(), 'c');
  const { rows, formulas } = await excelOf(env, '2026-09', 'ABL');
  const [data] = await env.abl.documentData('2026-09');
  const final = data.participantes.reduce((t, p) => t + Number(p.valorFinalCentavos), 0);
  assert.ok(formulas >= 3);
  const grand = rows.find((row) => row[0] === 'TOTAL GERAL');
  assert.equal(Math.round(grand[5] * 100), final);
  assert.ok(rows.some((row) => typeof row[0] === 'string' && row[0].startsWith(data.numero)));
});

test('NSI38-01 ABL (SIGA v39.49): "TX_ADM + Imposto embutidos" = valor final − valor inicial por cliente, no SUBTOTAL de cada OPS e no TOTAL GERAL', async () => {
  const env = await createE1World();
  const { lancamento } = await loadAblFixture(env);
  await env.abl.create(env.as('operador'), await lancamento(), 'c');
  await env.abl.create(env.as('operador'), { ...(await lancamento()), descricao: 'Segundo serviço', valorTotal: '777,77' }, 'c');
  const { rows } = await excelOf(env, '2026-09', 'ABL'); // readBack recalcula cada fórmula e confere com o valor guardado
  const header = rows.find((row) => row[0] === 'Cliente');
  assert.deepEqual(header.slice(4, 7), [
    'Valor inicial (antes da tx adm. e do imposto)',
    'Valor final (cobrado)',
    'TX_ADM + Imposto embutidos (final − inicial)',
  ]);
  const cents = (value) => Math.round(value * 100);
  const data = await env.abl.documentData('2026-09');
  for (const lanc of data) {
    for (const p of lanc.participantes) {
      const name = (await env.registryStore.getClient(p.clienteId)).shortName;
      const row = rows.find((r) => r[0] === name && cents(r[5]) === Number(p.valorFinalCentavos));
      assert.ok(row, `${name} em ${lanc.numero}`);
      assert.equal(cents(row[4]), Number(p.valorBaseCentavos), 'valor inicial');
      assert.equal(cents(row[6]), Number(p.valorFinalCentavos) - Number(p.valorBaseCentavos), 'embutidos = final − inicial');
    }

    const subtotal = rows.find((r) => r[0] === `SUBTOTAL ${lanc.numero}`);
    const final = lanc.participantes.reduce((t, p) => t + Number(p.valorFinalCentavos), 0);
    assert.equal(cents(subtotal[4]), Number(lanc.valorTotalCentavos), 'subtotal inicial = valor do lançamento');
    assert.equal(cents(subtotal[5]), final);
    assert.equal(cents(subtotal[6]), final - Number(lanc.valorTotalCentavos));
  }

  const grand = rows.find((row) => row[0] === 'TOTAL GERAL');
  const inicial = data.reduce((t, l) => t + Number(l.valorTotalCentavos), 0);
  const final = data.flatMap((l) => l.participantes).reduce((t, p) => t + Number(p.valorFinalCentavos), 0);
  assert.equal(cents(grand[4]), inicial);
  assert.equal(cents(grand[5]), final);
  assert.equal(cents(grand[6]), final - inicial);
});

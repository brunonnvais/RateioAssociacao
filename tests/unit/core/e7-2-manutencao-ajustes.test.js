// E7.2 — manutenção do G1/G2 (DA-23, Tadeu 04/11/2026; proposta adotada pelo Bruno): a categoria com o papel "Manutenção
// G1/G2" é lançada com o valor TOTAL do serviço e o % do G1/G2 (padrão e máximo nos parâmetros), justificativa quando o % é
// outro; o custo do mês é total × %, o mesmo no cálculo, no demonstrativo e no Excel. E a aba "Ajustes" do Excel interno, um
// ajuste por linha (Bruno, 04/11/2026). Clientes CLI-xx; valores inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { createE1World } from '../../helpers/e1-world.js';
import { createDocumentBuilders } from '../../../src/server/core/documents/builders.js';
import { ValidationError } from '../../../src/server/core/shared/errors.js';
import { calculateG1G2 } from '../../../src/server/core/g1g2/calculation.js';
import { loadLixoFixture } from '../../helpers/e5-fixture.js';
import { fixtureLixo } from '../../aceite/montar-gerador-lixo.js';
import { COMUNICADO_SUGERIDO, seedComunicadoSugerido } from '../../../scripts/lib/dev-comunicado.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';

const MONTH = '2026-09';
const code = (expected) => (error) => error.code === expected;

/** G1+G2 com duas categorias (ENEL e a manutenção, com o papel) e dois clientes com kWh. */
async function world({ params = true } = {}) {
  const env = await createE1World();
  const operador = env.as('operador');
  const { ids } = await env.seedClients(2, { group: 'G1' });
  const vig = { inicio: MONTH, justificativa: 'Teste' };
  await env.passThrough(() => env.g1g2Setup.save(operador, 'categorias', { nome: 'ENEL', ordem: 1, ...vig }, {}, 'c'));
  await env.passThrough(() =>
    env.g1g2Setup.save(operador, 'categorias', { nome: 'Manutenção da subestação', ordem: 2, papel: 'MANUTENCAO_G1G2', ...vig }, {}, 'c'),
  );
  if (params) {
    for (const [chave, valor] of [
      ['g1g2.manutencao_pct_padrao', '15'],
      ['g1g2.manutencao_pct_maximo', '25'],
    ]) {
      await env.passThrough(() => env.parameters.proposeValue(operador, { chave, valor, ...vig }, 'c'));
    }
  }

  await env.competences.open(operador, MONTH, 'c');
  const [enel, manutencao] = (await env.g1g2Setup.setupAt(MONTH)).categorias.sort((a, b) => a.ordem - b.ordem);
  await env.g1g2Entries.save(
    operador,
    MONTH,
    'consumos',
    ids.map((cliente) => ({ cliente, kwh: '100' })),
    0,
    'c',
  );
  const saveCosts = async (maintenance) =>
    env.g1g2Entries.save(
      operador,
      MONTH,
      'custos',
      [
        { categoria: enel.id, valor: '1.000,00' },
        { categoria: manutencao.id, valor: '1.000,00', ...maintenance },
      ],
      (await env.g1g2Entries.entriesAt(MONTH)).version,
      'c',
    );
  return { env, operador, ids, enel, manutencao, saveCosts };
}

test('DA23-TC-001 o papel "Manutenção G1/G2" no cadastro do G1+G2: só ele, um por mês; os papéis do G3 são recusados', async () => {
  const { env, operador, manutencao } = await world();
  assert.equal(manutencao.papel, 'MANUTENCAO_G1G2');
  const vig = { inicio: '2026-10', justificativa: 'Teste' };
  await assert.rejects(
    env.g1g2Setup.save(operador, 'categorias', { nome: 'Outra', ordem: 3, papel: 'VUC', ...vig }, {}, 'c'),
    code('invalid-role'),
  );
  await assert.rejects(
    env.g1g2Setup.save(operador, 'categorias', { nome: 'Outra', ordem: 3, papel: 'MANUTENCAO_G1G2', ...vig }, {}, 'c'),
    code('duplicate-role'),
  );
});

test('DA23-TC-002 o % vem com o padrão (15%), vai de 0 ao máximo (25%) e, diferente do padrão, pede justificativa', async () => {
  const { env, operador, manutencao, saveCosts } = await world();
  await saveCosts({}); // em branco: o padrão
  const row = async () => (await env.g1g2Entries.entriesAt(MONTH)).custos.find((r) => r.categoriaId === manutencao.id);
  assert.deepEqual(await row(), { categoriaId: manutencao.id, valor: '1000', pctManutencao: '15' });

  await assert.rejects(
    saveCosts({ pctManutencao: '25,01' }),
    (e) => code('pct-above-max')(e) && e.details.field === 'itens.1.pctManutencao',
  );
  await assert.rejects(saveCosts({ pctManutencao: '-1' }), ValidationError);
  await assert.rejects(
    saveCosts({ pctManutencao: '20' }),
    (e) => code('justification-required')(e) && e.details.field === 'itens.1.justificativaManutencao',
  );
  await saveCosts({ pctManutencao: '20', justificativaManutencao: 'Serviço com troca de disjuntor do G1' });
  assert.deepEqual(await row(), {
    categoriaId: manutencao.id,
    valor: '1000',
    pctManutencao: '20',
    justificativaManutencao: 'Serviço com troca de disjuntor do G1',
  });
  await saveCosts({ pctManutencao: '0', justificativaManutencao: 'Sem parte do G1/G2 neste serviço' });
  await saveCosts({ pctManutencao: '25', justificativaManutencao: 'Limite' });

  // O cálculo: 1.000 (ENEL) + 1.000 × 25% = 1.250; o % diferente do padrão vira aviso (ALERTA no painel), com a justificativa.
  const calc = await env.g1g2Calc.calculate(operador, MONTH, 'c');
  assert.equal(calc.resultado.totalCustosCentavos, '125000');
  const aviso = calc.resultado.avisos.find((a) => a.codigo === 'manutencao-pct-diferente');
  assert.match(aviso.texto, /25% do G1\/G2 \(padrão 15%\)\. Justificativa: Limite/);
  const panel = await env.conference.get(env.as('operador'), MONTH);
  const g1g2 = panel.rateios.find((r) => r.rateio === 'G1G2');
  assert.ok(g1g2.sinais.some((s) => s.nivel === 'ALERTA' && /padrão 15%/.test(s.texto)));

  // A trilha mostra o total, o % e a justificativa.
  const { entries } = await env.world.auditStore.listPage({ entityType: 'g1g2-entrada-custos', entityId: MONTH, offset: 0, limit: 20 });
  assert.match(entries[0].after['Manutenção da subestação'], /R\$ 1\.000,00 \(total do serviço\) × 25% do G1\/G2 — Limite/);
});

test('DA23-TC-003 sem os parâmetros vigentes a manutenção não grava; a categoria comum ignora o %', async () => {
  const { env, enel, saveCosts } = await world({ params: false });
  await assert.rejects(saveCosts({}), code('missing-parameter'));
  const operador = env.as('operador');
  await env.g1g2Entries.save(operador, MONTH, 'custos', [{ categoria: enel.id, valor: '10,00', pctManutencao: '50' }], 1, 'c');
  assert.deepEqual((await env.g1g2Entries.entriesAt(MONTH)).custos, [{ categoriaId: enel.id, valor: '10' }]);
});

test('DA23-TC-004 demonstrativo e Excel interno com o custo da manutenção (total × %); a aba "Ajustes" lista cada ajuste', async () => {
  const { env, operador, ids, saveCosts } = await world();
  await saveCosts({ pctManutencao: '20', justificativaManutencao: 'Serviço maior no G1' });
  await env.competences.addAdjustment(
    operador,
    { mes: MONTH, rateio: 'G1G2', cliente: ids[0], tipo: 'VALOR', valor: '-12,34', justificativa: 'Crédito fictício', mostrar: true },
    'c',
  );
  await env.g1g2Calc.calculate(operador, MONTH, 'c');
  await env.closeMonth(MONTH, 'G1G2');
  const calc = await env.g3CalcStore.latestCalc(MONTH, 'G1G2');
  const snapshot = await env.g3CalcStore.latestSnapshot(MONTH, 'G1G2');

  const builders = createDocumentBuilders({ clients: env.registryStore, setups: { G1G2: env.g1g2Setup }, competences: env.competences });
  const [document] = await builders.G1G2({ month: MONTH, calc, snapshot });
  const costs = document.model.secoes[1];
  assert.deepEqual(costs.linhas, [
    ['ENEL', 'R$ 1.000,00'],
    ['Manutenção da subestação', 'R$ 200,00'],
  ]);
  assert.equal(costs.total[1], 'R$ 1.200,00');

  const file = await env.emissions.spreadsheet(env.as('financeiro'), MONTH, 'G1G2');
  const workbook = XLSX.read(file.conteudo, { type: 'buffer', cellFormula: true });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: true });
  assert.ok(rows.some((r) => r[0] === 'Manutenção da subestação' && r[1] === 200));
  const detail = rows.findIndex((r) => r[0] === 'MANUTENÇÃO G1/G2 (DA-23)');
  assert.deepEqual(rows[detail + 1], ['Manutenção da subestação', 1000, '20%', 200, 'Serviço maior no G1']);

  const ajustes = XLSX.utils.sheet_to_json(workbook.Sheets.Ajustes, { header: 1, raw: true });
  const header = ajustes.findIndex((r) => r[0] === 'Cliente');
  assert.deepEqual(ajustes[header], ['Cliente', 'Valor', 'Justificativa', 'Autor', 'Data', 'Corrige o mês', 'No demonstrativo']);
  const [line] = ajustes.slice(header + 1);
  assert.deepEqual(
    [line[0], line[1], line[2], line[3], line[5], line[6]],
    [(await env.registryStore.getClient(ids[0])).shortName, -12.34, 'Crédito fictício', 'operador.ficticio', '—', 'Sim'],
  );
  assert.match(line[4], /^\d{2}\/\d{2}\/\d{4}/);
});

test('E7.2 aba "Ajustes": o ajuste que corrige um mês fechado traz o mês; sem ajuste, a aba diz que não há', async () => {
  const { env, operador, ids, saveCosts } = await world();
  await saveCosts({});
  await env.g1g2Calc.calculate(operador, MONTH, 'c');
  await env.closeMonth(MONTH, 'G1G2');
  const empty = XLSX.read((await env.emissions.spreadsheet(env.as('financeiro'), MONTH, 'G1G2')).conteudo, { type: 'buffer' });
  assert.ok(XLSX.utils.sheet_to_json(empty.Sheets.Ajustes, { header: 1 }).some((r) => r[0] === 'Nenhum ajuste neste mês.'));

  const october = '2026-10';
  await env.competences.open(operador, october, 'c');
  await env.competences.addAdjustment(
    operador,
    { mes: october, rateio: 'G1G2', cliente: ids[1], tipo: 'VALOR', valor: '5,00', justificativa: 'kWh de set/2026', mesReferencia: MONTH },
    'c',
  );
  const entries = await env.g1g2Entries.entriesAt(MONTH);
  const version = (await env.g1g2Entries.entriesAt(october)).version;
  await env.g1g2Entries.save(operador, october, 'consumos', [{ cliente: ids[1], kwh: '10' }], version, 'c');
  await env.g1g2Entries.save(
    operador,
    october,
    'custos',
    entries.custos.map((r) => ({ categoria: r.categoriaId, valor: r.valor.replace('.', ',') })),
    version + 1,
    'c',
  );
  await env.g1g2Calc.calculate(operador, october, 'c');
  await env.closeMonth(october, 'G1G2');
  const book = XLSX.read((await env.emissions.spreadsheet(env.as('financeiro'), october, 'G1G2')).conteudo, { type: 'buffer' });
  const ajustes = XLSX.utils.sheet_to_json(book.Sheets.Ajustes, { header: 1, raw: true });
  const line = ajustes.find((r) => r[2] === 'kWh de set/2026');
  assert.equal(line[5], '09/2026');
});

// ------------------------------------------------------------------------------ revisão independente dos itens novos
test('REV-E72-M1/M2 o cálculo recusa o lançamento que não combina mais com o papel ou com os parâmetros vigentes', () => {
  const categorias = [
    { id: 'c1', nome: 'ENEL', ordem: 1 },
    { id: 'c2', nome: 'Manutenção', ordem: 2, papel: 'MANUTENCAO_G1G2' },
  ];
  const consumos = [{ clienteId: 'x', kwh: '10' }];
  const params = { manutencaoPctPadrao: '15', manutencaoPctMaximo: '25' };
  const run = (custos, extra = {}) =>
    calculateG1G2({ setup: { categorias }, entries: { custos, consumos }, ajustes: [], ordemClientes: ['x'], params, ...extra });
  const blocked = (pattern) => (error) => error.code === 'calculation-blocked' && pattern.test(error.message);

  assert.equal(String(run([{ categoriaId: 'c2', valor: '1000', pctManutencao: '15' }]).totalCustosCentavos), '15000');
  // M1: ganhou o papel com o mês aberto (o valor lançado era a parte); perdeu o papel (o custo ainda tem o %).
  assert.throws(() => run([{ categoriaId: 'c2', valor: '150' }]), blocked(/TOTAL do serviço/));
  assert.throws(() => run([{ categoriaId: 'c1', valor: '1000', pctManutencao: '15' }]), blocked(/não tem mais esse papel/));
  // M2: os parâmetros mudaram depois do lançamento.
  const lancado = [{ categoriaId: 'c2', valor: '1000', pctManutencao: '15' }];
  assert.throws(
    () => run(lancado, { params: { manutencaoPctPadrao: '12', manutencaoPctMaximo: '25' } }),
    blocked(/diferente do padrão vigente \(12%\)/),
  );
  assert.throws(
    () => run(lancado, { params: { manutencaoPctPadrao: '10', manutencaoPctMaximo: '10' } }),
    blocked(/passa do máximo vigente \(10%\)/),
  );
  assert.throws(() => run(lancado, { params: {} }), blocked(/Faltam os parâmetros/));
  // B2: o aviso do custo fora do cadastro usa a parte do G1/G2.
  const outside = run([
    { categoriaId: 'c2', valor: '1000', pctManutencao: '15' },
    { categoriaId: 'velha', valor: '1000', pctManutencao: '20' },
  ]);
  assert.match(outside.avisos.find((a) => a.codigo === 'custo-fora-do-cadastro').texto, /R\$ 200,00/);
});

test('REV-E72-B1/B3/B4 total da manutenção não é negativo; padrão acima do máximo é recusado; a justificativa escrita fica', async () => {
  const { env, operador, manutencao, saveCosts } = await world();
  await assert.rejects(saveCosts({ valor: '-1.000,00' }), (e) => code('invalid-value')(e) && e.details.field === 'itens.1.valor');
  await saveCosts({ pctManutencao: '15', justificativaManutencao: 'Conferido com a nota' });
  const row = (await env.g1g2Entries.entriesAt(MONTH)).custos.find((r) => r.categoriaId === manutencao.id);
  assert.equal(row.justificativaManutencao, 'Conferido com a nota');

  await env.passThrough(() =>
    env.parameters.proposeValue(operador, { chave: 'g1g2.manutencao_pct_padrao', valor: '30', inicio: '2026-10', justificativa: 'x' }, 'c'),
  );
  await env.competences.open(operador, '2026-10', 'c');
  await assert.rejects(
    env.g1g2Entries.save(operador, '2026-10', 'custos', [{ categoria: manutencao.id, valor: '10,00' }], 0, 'c'),
    code('inconsistent-parameters'),
  );
});

test('REV-E72-B5 aba "Ajustes" do lixo: o ajuste não mostrado do cliente do contrato sai como "Sim (contrato fixo)"', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo('2026-08'));
  const contractId = (await env.registryStore.findClientByShortName('CLI-32')).id;
  await env.competences.addAdjustment(
    operador,
    {
      mes: '2026-08',
      rateio: 'LIXO',
      cliente: contractId,
      tipo: 'VALOR',
      valor: '-20,00',
      justificativa: 'Crédito fictício',
      mostrar: false,
    },
    'c',
  );
  await env.lixoCalc.calculate(operador, '2026-08', 'c');
  await env.closeMonth('2026-08', 'LIXO');
  const book = XLSX.read((await env.emissions.spreadsheet(env.as('financeiro'), '2026-08', 'LIXO')).conteudo, { type: 'buffer' });
  const line = XLSX.utils.sheet_to_json(book.Sheets.Ajustes, { header: 1, raw: true }).find((r) => r[2] === 'Crédito fictício');
  assert.equal(line[6], 'Sim (contrato fixo)');
});

test('E72-COM-001 comunicado sugerido (e-mail do Pedro, 05/11/2026) na semente de desenvolvimento: só os campos, uma vez, com trilha', async () => {
  const env = await createE1World();
  let n = 0;
  const deps = { store: env.g3SetupStore, audit: env.world.audit, newId: () => `com-${(n += 1)}` };
  assert.equal(await seedComunicadoSugerido(deps), true);
  assert.equal(await seedComunicadoSugerido(deps), false, 'idempotente: não grava um segundo modelo');
  const [modelo] = await env.g3SetupStore.listVigencias('modelo');
  assert.equal(modelo.texto, COMUNICADO_SUGERIDO.texto);
  assert.ok(modelo.ativo && modelo.fim === null);
  assert.ok(modelo.texto.length <= 4000, 'cabe no campo do cadastro');
  // Só os campos que o lançamento troca (lancamentos-service, present) e nenhum cliente nem valor no texto.
  const campos = [...modelo.texto.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(campos)].sort(), ['area', 'cliente', 'data', 'descricao', 'numOps', 'participacao', 'valor']);
  assert.doesNotMatch(modelo.texto, /CLI-\d|\d+,\d{2}/);
  const trail = (await env.world.audit.list()).filter((e) => e.entityType === 'abl-modelo');
  assert.equal(trail.length, 1);
});

test('E72-COM-002 o comunicado sugerido pelo lançamento (present): todos os campos trocados, sem "R$ R$" nem "%%"; a semente não começa em mês fechado', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { lancamento } = await loadAblFixture(env);
  const [fixtureModel] = await env.g3SetupStore.listVigencias('modelo');
  await env.passThrough(() =>
    env.ablSetup.cancelVigencia(operador, 'modelos', { id: fixtureModel.id, justificativa: 'Troca pelo sugerido' }, 'c'),
  );
  await env.passThrough(() =>
    env.ablSetup.save(
      operador,
      'modelos',
      { nome: 'Sugerido', ordem: 1, ativo: true, texto: COMUNICADO_SUGERIDO.texto, inicio: fixtureModel.inicio, justificativa: 'Teste' },
      {},
      'c',
    ),
  );
  await env.abl.create(operador, await lancamento(), 'c');
  const [lanc] = (await env.abl.list(operador, fixtureModel.inicio)).lancamentos;
  for (const p of lanc.participantes) {
    assert.doesNotMatch(p.comunicado, /\{\{|\}\}|R\$ R\$|%%/);
    assert.ok(p.comunicado.includes(`Cliente: ${p.cliente}`));
    assert.ok(p.comunicado.includes(`Referente a: ${lanc.numero} — `));
    assert.ok(p.comunicado.includes(`Valor: R$ ${p.valorFinal}`));
  }

  // A semente começa no mês depois do último ABL fechado (DA-47).
  const fresh = await createE1World();
  let n = 0;
  await seedComunicadoSugerido({
    store: fresh.g3SetupStore,
    newId: () => `s-${(n += 1)}`,
    closedAblMonths: async () => ['2026-08', '2026-12'],
  });
  assert.equal((await fresh.g3SetupStore.listVigencias('modelo'))[0].inicio, '2027-01');
});

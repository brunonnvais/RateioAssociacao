// Propriedade do gerador e do lixo contra o oráculo do SIGA (revisão independente da E5: o teste do revisor virou teste do
// projeto). Cenários pseudoaleatórios com semente fixa (o mesmo conjunto a cada execução): cada cliente a ± R$ 0,01 do SIGA,
// Σ clientes = total arredondado, o cliente do contrato paga o valor exato, as colunas fecham no total de cada cliente e
// inverter a ordem da entrada não muda nenhum centavo (DA-52); onde o SIGA daria total negativo, o cálculo recusa (DA-56). Cobre CADRI, contrato zero, cliente com 0%, cliente dividido
// com 0% e ajustes de ADM; no gerador, ocorrências virando a meia-noite. Clientes como códigos (DA-35).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateGerador } from '../../src/server/core/gerador/calculation.js';
import { calculateLixo } from '../../src/server/core/lixo/calculation.js';
import { carregarOraculo } from '../oraculo/carregar.js';

/** LCG de 31 bits: determinístico, sem Math.random. */
function generator(seed) {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
}

const r2 = (x) => Math.round(x * 100) / 100;
const cents = (result) =>
  JSON.stringify(result.linhas.map((l) => [l.clienteId, l.componentes.map((c) => `${c.componente}:${c.centavos}`)]));

function lixoScenario(rnd) {
  const count = 1 + Math.floor(rnd() * 6);
  const xp = rnd() < 0.2 ? 0 : Math.floor(rnd() * 20);
  let rest = 10000 - xp * 100;
  const clientes = [];
  for (let i = 0; i < count; i += 1) {
    const v = i === count - 1 ? rest : Math.floor(rnd() * rest);
    rest -= v;
    clientes.push({ id: `CLI-${10 + i}`, pct: v / 100, aj: 0 });
  }

  if (rnd() < 0.3) clientes.push({ id: 'CLI-50', pct: 0, aj: 0 });
  if (clientes.length > 1 && rnd() < 0.6) {
    const a = Math.floor(rnd() * 40) - 20;
    clientes[0].aj = a;
    clientes[1].aj = -a;
  }

  let left = 10000;
  const pesos = []; // a pesagem em kg (soma 100 kg): o peso é a fração exata kg ÷ 100 (DA-55)
  for (let i = 0; i < 4; i += 1) {
    const v = i === 3 ? left : Math.floor(rnd() * left * 0.6);
    left -= v;
    pesos.push(v / 100);
  }

  const ajuste = rnd() < 0.5 ? 0 : Math.min(Math.floor(rnd() * 10), Math.floor(pesos[1]));
  return {
    g12: r2(rnd() * 20000),
    g3: r2(rnd() * 20000),
    caminhao: r2(rnd() * 6000),
    pragas: r2(rnd() * 1000),
    cadri: rnd() < 0.3 ? r2(rnd() * 3000) : 0,
    adm: Math.floor(rnd() * 2000) / 100,
    pesos,
    ajuste,
    xp,
    contrato: rnd() < 0.2 ? 0 : r2(rnd() * 8000),
    parte: Math.floor(rnd() * 101),
    clientes,
  };
}

const lixoInput = (s, clientes) => ({
  entries: { lixoG12: String(s.g12), lixoG3: String(s.g3), cadri: String(s.cadri) },
  params: {
    admPct: String(s.adm),
    caminhao: String(s.caminhao),
    pragas: String(s.pragas),
    pesagemG12: String(s.pesos[0]),
    pesagemDividido: String(s.pesos[1]),
    pesagemContrato: String(s.pesos[2]),
    pesagemVia: String(s.pesos[3]),
    ajustePesoG12: String(s.ajuste),
    ajustePesoDividido: String(-s.ajuste),
    divididoPctG12: String(s.xp),
    divididoParteG2: '52.5',
    contratoValor: String(s.contrato),
    contratoParteG12: String(s.parte),
    clienteDividido: 'CLI-29',
    clienteContrato: 'CLI-32',
  },
  clientes: clientes.map((c) => ({ clienteId: c.id, pct: String(c.pct), ajusteAdm: String(c.aj) })),
  ordemClientes: [...s.clientes.map((c) => c.id), 'CLI-29', 'CLI-32'].sort(),
});

test('PROP-LIXO 500 cenários × lixoCalc: cada cliente ± R$ 0,01; Σ = total; contrato exato; colunas fecham; ordem não importa', () => {
  const { lixoCalc } = carregarOraculo('lixo');
  const rnd = generator(12345);
  let refused = 0;
  for (let t = 0; t < 500; t += 1) {
    const s = lixoScenario(rnd);
    const siga = lixoCalc({
      lixoG12: s.g12,
      lixoG3: s.g3,
      caminhao: s.caminhao,
      pragas: s.pragas,
      cadri: s.cadri,
      admPct: s.adm,
      pesos: { g12: s.pesos[0] / 100, cli29: s.pesos[1] / 100, cli32: s.pesos[2] / 100, via: s.pesos[3] / 100 },
      ajPesos: { g12: s.ajuste / 100, cli29: -s.ajuste / 100 },
      cli29PctG12: s.xp,
      cli32Contrato: s.contrato,
      cli32PartG12: s.parte,
      cli29SplitG2: 52.5,
      clientes: s.clientes.map((c) => ({ nome: c.id, pct: c.pct, ajAdm: c.aj })),
    });
    const expected = {
      'CLI-29': siga.cli29.total,
      'CLI-32': siga.cli32.total,
      ...Object.fromEntries(siga.clientes.map((c) => [c.nome, c.total])),
    };
    // DA-56: onde o SIGA dá total negativo a algum cliente, o sistema recusa o cálculo (e diz o cliente e o ajuste).
    if (Object.values(expected).some((value) => value < -1e-9)) {
      assert.throws(
        () => calculateLixo(lixoInput(s, s.clientes)),
        (error) => error.code === 'calculation-blocked' && /ficaria negativo/.test(error.message),
      );
      refused += 1;
      continue;
    }

    const result = calculateLixo(lixoInput(s, s.clientes));
    for (const line of result.linhas) {
      const diff = Math.abs(Number(line.centavos) / 100 - expected[line.clienteId]);
      assert.ok(diff <= 0.01 + 1e-9, `cenário ${t}, ${line.clienteId}: ${Number(line.centavos) / 100} × ${expected[line.clienteId]}`);
      assert.equal(
        line.componentes.reduce((sum, c) => sum + c.centavos, 0n),
        line.centavos,
        `cenário ${t}: colunas de ${line.clienteId}`,
      );
    }

    assert.equal(result.totalCobradoCentavos, result.totalCentavos, `cenário ${t}: Σ = total`);
    if (s.contrato > 0) assert.equal(result.linhas.find((l) => l.clienteId === 'CLI-32').centavos, BigInt(Math.round(s.contrato * 100)));
    assert.equal(cents(calculateLixo(lixoInput(s, [...s.clientes].reverse()))), cents(result), `cenário ${t}: ordem`);
  }

  assert.ok(refused > 0 && refused < 500, `os cenários cobrem os dois casos (recusados: ${refused})`);
});

test('PROP-GERADOR 500 cenários × gerCalc: cada cliente ± R$ 0,01; Σ = total; ordem não importa; virada de dia', () => {
  const { gerCalc } = carregarOraculo('gerador');
  const rnd = generator(777);
  const hhmm = (minutes) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  for (let t = 0; t < 500; t += 1) {
    const count = 1 + Math.floor(rnd() * 5);
    let rest = 100;
    const clientes = Array.from({ length: count }, (_, i) => {
      const v = i === count - 1 ? rest : Math.floor(rnd() * rest);
      rest -= v;
      return { id: `CLI-${20 + i}`, pct: v };
    });
    const ocorrencias = Array.from({ length: Math.floor(rnd() * 5) }, (_, i) => {
      const start = Math.floor(rnd() * 1440);
      const length = Math.floor(rnd() * 600);
      const day = String(1 + i * 5).padStart(2, '0');
      const end = start + length;
      const endDay = String(Number(day) + (end >= 1440 ? 1 : 0)).padStart(2, '0');
      return { start, end, day, endDay };
    });
    const params = {
      litrosHora: r2(50 + rnd() * 100),
      kwHora: 100 + Math.floor(rnd() * 500),
      precoDiesel: r2(4 + rnd() * 4),
      manutKw: r2(rnd()),
      deprecKw: r2(rnd()),
    };
    const siga = gerCalc({
      litrosHora: params.litrosHora,
      kwHora: params.kwHora,
      precoLitro: params.precoDiesel,
      manutKw: params.manutKw,
      deprecKw: params.deprecKw,
      ocorrencias: ocorrencias.map((o) => ({ queda: hhmm(o.start), retorno: hhmm(o.end) })),
    });
    const input = (list) => ({
      params: {
        litrosHora: String(params.litrosHora),
        kwHora: String(params.kwHora),
        precoDiesel: String(params.precoDiesel),
        manutencaoKw: String(params.manutKw),
        depreciacaoKw: String(params.deprecKw),
      },
      ocorrencias: ocorrencias.map((o, i) => ({
        id: `oc-${i}`,
        queda: `2026-08-${o.day}T${hhmm(o.start)}`,
        retorno: `2026-08-${o.endDay}T${hhmm(o.end)}`,
      })),
      clientes: list.map((c) => ({ clienteId: c.id, pct: String(c.pct) })),
      ordemClientes: clientes.map((c) => c.id),
    });
    const result = calculateGerador(input(clientes));
    for (const c of clientes) {
      const got = Number(result.linhas.find((l) => l.clienteId === c.id).centavos) / 100;
      assert.ok(Math.abs(got - (siga.tot.valor * c.pct) / 100) <= 0.01 + 1e-9, `cenário ${t}, ${c.id}: ${got}`);
    }

    assert.equal(result.totalCobradoCentavos, result.totalCentavos, `cenário ${t}: Σ = total`);
    assert.equal(cents(calculateGerador(input([...clientes].reverse()))), cents(result), `cenário ${t}: ordem`);
  }
});

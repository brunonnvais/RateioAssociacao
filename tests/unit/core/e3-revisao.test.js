// E3 — achados da revisão independente (docs/auditoria/e3.md, seção 4), cada um com o cenário que falhava. Clientes CLI-xx;
// valores inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { calculateG1G2 } from '../../../src/server/core/g1g2/calculation.js';
import { toFixed } from '../../../src/server/core/money/rational.js';

const code = (expected) => (error) => error.code === expected;
const VIG = { inicio: '2026-09', justificativa: 'Cadastro inicial' };

test('REV-E3-A1 a rota de um rateio não cancela a vigência do outro (G3 fechado continua protegido); nos dois sentidos', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const operador = env.as('operador');
  await env.passThrough(() => env.g3Setup.save(operador, 'categorias', { ...VIG, nome: 'ENEL', entraEmA: true, ordem: 1 }, {}, 'c'));
  await env.passThrough(() => env.g1g2Setup.save(operador, 'categorias', { ...VIG, nome: 'SPOT', ordem: 1 }, {}, 'c'));
  await env.closeMonth('2026-09', 'G3');
  const rows = await env.g3SetupStore.listVigencias('categoria');
  const g3Row = rows.find((r) => r.rateio === 'G3');
  const g1g2Row = rows.find((r) => r.rateio === 'G1G2');
  await assert.rejects(
    env.g3Setup.cancelVigencia(operador, 'categorias', { id: g3Row.id, justificativa: 'x' }, 'c'),
    code('used-in-closed-month'),
  );
  await assert.rejects(env.g1g2Setup.cancelVigencia(operador, 'categorias', { id: g3Row.id, justificativa: 'x' }, 'c'), code('not-found'));
  await assert.rejects(env.g3Setup.cancelVigencia(operador, 'categorias', { id: g1g2Row.id, justificativa: 'x' }, 'c'), code('not-found'));
  assert.equal((await env.g3Setup.setupAt('2026-09')).categorias.length, 1, 'a categoria do G3 continua valendo');
});

test('REV-E3-M2 cancelar a vigência de uma categoria do G1+G2 não colide com o mesmo nome no G3', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await env.passThrough(() => env.g3Setup.save(operador, 'categorias', { ...VIG, nome: 'ENEL', entraEmA: true, ordem: 1 }, {}, 'c'));
  await env.passThrough(() => env.g1g2Setup.save(operador, 'categorias', { ...VIG, nome: 'ENEL', ordem: 1 }, {}, 'c'));
  const [item] = (await env.g1g2Setup.list(operador, '2026-09')).categorias;
  await env.passThrough(() =>
    env.g1g2Setup.save(
      operador,
      'categorias',
      { nome: 'ENEL', ordem: 2, inicio: '2026-11', justificativa: 'x' },
      { id: item.id, version: item.ultimaVigenciaId },
      'c',
    ),
  );
  const second = (await env.g3SetupStore.listVigencias('categoria')).find((r) => r.rateio === 'G1G2' && r.inicio === '2026-11');
  await env.passThrough(() => env.g1g2Setup.cancelVigencia(operador, 'categorias', { id: second.id, justificativa: 'Errado' }, 'c'));
  assert.equal((await env.g1g2Setup.setupAt('2026-12')).categorias[0].ordem, 1, 'a anterior voltou a valer');
  assert.deepEqual((await env.g1g2Setup.setupAt('2026-12')).linhas, [], 'o G1+G2 não devolve linhas do G3');
});

const base = (ajustes, custo = '300') => ({
  month: '2026-09',
  setup: { categorias: [{ id: 'c1', nome: 'ENEL' }] },
  entries: { custos: [{ categoriaId: 'c1', valor: custo }], consumos: [{ clienteId: 'A', kwh: '100' }] },
  ajustes,
});

test('REV-E3-B3 kWh de exibição de cliente sem consumo: sempre aviso, qualquer que seja a ordem dos ajustes', () => {
  const valor = { id: '1', clienteId: 'X', tipo: 'VALOR', valorCentavos: '1000', kwh: null };
  const kwh = { id: '2', clienteId: 'X', tipo: 'KWH_EXIBICAO', valorCentavos: null, kwh: '500' };
  for (const ajustes of [
    [valor, kwh],
    [kwh, valor],
  ]) {
    const result = calculateG1G2(base(ajustes));
    const line = result.linhas.find((l) => l.clienteId === 'X');
    assert.equal(line.kwhExibicao, null);
    assert.equal(line.centavos, 1000n);
    assert.ok(result.avisos.some((a) => a.codigo === 'kwh-exibicao-sem-consumo'));
  }
});

test('REV-E3-B4 total de custos negativo: aviso de crédito, não "nenhum custo"', () => {
  const result = calculateG1G2(base([], '-100'));
  assert.equal(toFixed(result.tarifa, 2), '-1.00');
  assert.deepEqual(
    result.avisos.filter((a) => a.codigo.startsWith('sem-custos') || a.codigo.startsWith('custos-')).map((a) => a.codigo),
    ['custos-negativos'],
  );
  assert.ok(calculateG1G2(base([], '0')).avisos.some((a) => a.codigo === 'sem-custos'));
});

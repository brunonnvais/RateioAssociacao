// E3 — Energia G1+G2 pelos serviços de verdade (docs/planos/e3-energia-g1g2.md): categorias no cadastro por rateio (fila,
// vigência, sem papéis), entradas do mês, cálculo gravado com versão e hash, foto e o teste da DA-49. Clientes CLI-xx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG1G2Fixture } from '../../helpers/g1g2-fixture.js';
import { calculateG1G2 } from '../../../src/server/core/g1g2/calculation.js';
import { AccessDeniedError } from '../../../src/server/core/shared/errors.js';
import { calcInputG1G2, fixtureG1G2 } from '../../aceite/montar-g1g2.js';

const code = (expected) => (error) => error.code === expected;
const VIG = { inicio: '2026-09', justificativa: 'Cadastro inicial' };

test('G12SETUP-TC-001 categorias do G1+G2 pela fila: sem papel, com a descrição para o cliente; nome independente do G3; 409 só em mês fechado do G1+G2', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const operador = env.as('operador');
  const save = (input, options) => env.g1g2Setup.save(operador, 'categorias', { ...VIG, ...input }, options, 'c');
  await assert.rejects(
    env.g1g2Setup.save(env.as('financeiro'), 'categorias', { ...VIG, nome: 'ENEL', ordem: 1 }, {}, 'c'),
    AccessDeniedError,
  );
  await assert.rejects(save({ nome: 'ENEL', ordem: 1, papel: 'MERCADO_LIVRE' }), code('invalid-role'));
  await assert.rejects(env.g1g2Setup.save(operador, 'linhas', { ...VIG, nome: 'X', unidade: 'kWh', ordem: 1 }, {}, 'c'), code('not-found'));
  await env.passThrough(() => save({ nome: 'ENEL', ordem: 1, descricaoCliente: 'ENEL TUSD' }));
  // O G3 também tem uma categoria "ENEL": cadastros separados por rateio.
  await env.passThrough(() => env.g3Setup.save(operador, 'categorias', { ...VIG, nome: 'ENEL', entraEmA: true, ordem: 1 }, {}, 'c'));
  const { categorias } = await env.g1g2Setup.list(env.as('diretoria'), '2026-09');
  assert.deepEqual(
    categorias.map((c) => [c.nome, c.rateio, c.descricaoCliente, c.papel]),
    [['ENEL', 'G1G2', 'ENEL TUSD', null]],
  );
  assert.equal((await env.g3Setup.setupAt('2026-09')).categorias.length, 1, 'o G3 não vê a do G1+G2');
  const trail = (await env.world.audit.list()).filter((e) => e.entityType === 'g1g2-categoria');
  assert.equal(trail.length, 1);

  await env.closeMonth('2026-09', 'G3'); // G3 fechado não trava o G1+G2
  const [enel] = categorias;
  const edit = (inicio) => save({ nome: 'ENEL', ordem: 2, inicio }, { id: enel.id, version: enel.ultimaVigenciaId });
  await env.passThrough(() => edit('2026-10'));
  await env.closeMonth('2026-10', 'G1G2');
  // 10/2026 do G1+G2 fechado: item novo (ou vigência) cobrindo esse mês → 409 com o nome do rateio.
  await assert.rejects(
    save({ nome: 'Nova', ordem: 9, inicio: '2026-10' }),
    (error) => error.code === 'closed-month' && /G1\+G2/.test(error.message),
  );
});

test('G12ENT-TC-001 entradas do mês: custos das categorias vigentes, kWh por cliente, campo exato do erro, versão e trilha', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { ids } = await env.seedClients(2);
  await env.passThrough(() => env.g1g2Setup.save(operador, 'categorias', { ...VIG, nome: 'ENEL', ordem: 1 }, {}, 'c'));
  await env.competences.open(operador, '2026-09', 'c');
  const [enel] = (await env.g1g2Setup.setupAt('2026-09')).categorias;
  const save = (section, items, version) => env.g1g2Entries.save(operador, '2026-09', section, items, version, 'c');
  await assert.rejects(
    save('custos', [{ categoria: enel.id, valor: '1.234' }], 0),
    (e) => e.details.field === 'itens.0.valor' && /Valor ambíguo/.test(e.message),
  );
  await save('custos', [{ categoria: enel.id, valor: '131.250,52' }], 0);
  await assert.rejects(
    save(
      'consumos',
      [
        { cliente: ids[0], kwh: '10' },
        { cliente: ids[0], kwh: '20' },
      ],
      1,
    ),
    (e) => e.details.field === 'itens.1.cliente',
  );
  await assert.rejects(save('consumos', [{ cliente: ids[0], kwh: '' }], 1), (e) => e.details.field === 'itens.0.kwh');
  await save(
    'consumos',
    [
      { cliente: ids[0], kwh: '263.831,03' },
      { cliente: ids[1], kwh: '30894,04' },
    ],
    1,
  );
  const entries = await env.g1g2Entries.entriesAt('2026-09');
  assert.deepEqual(entries.custos, [{ categoriaId: enel.id, valor: '131250.52' }]);
  assert.deepEqual(
    entries.consumos.map((r) => r.kwh),
    ['263831.03', '30894.04'],
  );
  assert.deepEqual(await save('custos', [{ categoria: enel.id, valor: '131.250,52' }], 2), { unchanged: true });
  assert.equal((await env.g1g2Entries.get(env.as('financeiro'), '2026-09')).canEdit, false);
  assert.equal((await env.world.audit.list()).filter((e) => e.entityType.startsWith('g1g2-entrada-')).length, 2);
});

test('G12CALC-TC-001 calcular pelos serviços = cálculo puro da fixture (set/2026, resíduo fechado); FINANCEIRO não calcula', async () => {
  const env = await createE1World();
  await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  await assert.rejects(env.g1g2Calc.calculate(env.as('financeiro'), '2026-09', 'c'), AccessDeniedError);
  const calc = await env.g1g2Calc.calculate(env.as('operador'), '2026-09', 'c');
  const expected = calculateG1G2(calcInputG1G2(fixtureG1G2('2026-09')));
  const byCode = {};
  for (const line of calc.resultado.linhas) byCode[line.cliente] = line.centavos;
  assert.deepEqual(byCode, Object.fromEntries(expected.linhas.map((l) => [l.clienteId, l.centavos.toString()])));
  assert.equal(calc.resultado.totalCobradoCentavos, '33832223');
  assert.equal(calc.versao, 1);
});

test('DA49-G12 o cálculo de hoje do G1+G2 de um mês fechado dá o mesmo resultado da foto, mesmo com mudanças para outubro', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  const first = await env.g1g2Calc.calculate(operador, '2026-09', 'c');
  await env.competences.sendToReview(operador, '2026-09', 'G1G2', 'c');
  await env.passThrough(() => env.competences.requestClose(operador, '2026-09', 'G1G2', 'c'));
  const foto = await env.g3CalcStore.latestSnapshot('2026-09', 'G1G2');
  assert.deepEqual([foto.hash, foto.calculoConfere, foto.entradas.cadastroClientes.length], [first.hash, true, 10]);

  // Só para outubro: uma categoria nova e outra desativada.
  await env.passThrough(() =>
    env.g1g2Setup.save(operador, 'categorias', { nome: 'Nova de outubro', ordem: 20, inicio: '2026-10', justificativa: 'x' }, {}, 'c'),
  );
  const enel = (await env.g1g2Setup.list(operador, '2026-09')).categorias.find((c) => c.nome === 'ENEL');
  await env.passThrough(() =>
    env.g1g2Setup.save(
      operador,
      'categorias',
      { nome: 'ENEL', ordem: enel.ordem, ativo: false, inicio: '2026-10', justificativa: 'x' },
      {
        id: enel.id,
        version: enel.ultimaVigenciaId,
      },
      'c',
    ),
  );

  // DA-69: o mês fechado não reabre; o cálculo de hoje dele confere com o gravado (a mudança de outubro não toca setembro).
  assert.equal((await env.g1g2Calc.get(operador, '2026-09')).calculo.atual, true);
  const again = calculateG1G2(await env.g1g2Calc.gather('2026-09'));
  assert.equal(String(again.totalCobradoCentavos), String(first.resultado.totalCobradoCentavos));
  assert.deepEqual(
    again.linhas.map((l) => [l.clienteId, String(l.centavos)]),
    first.resultado.linhas.map((l) => [l.clienteId, String(l.centavos)]),
  );
});

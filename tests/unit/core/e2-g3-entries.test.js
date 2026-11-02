// E2 — entradas do mês do G3 (docs/planos/e2-energia-g3.md, seção 4): seção inteira por vez, números pelo leitor pt-BR único,
// itens do cadastro que valem no mês (DA-49), só com o G3 aberto ou em conferência, trilha na mesma transação.
// Clientes FICTÍCIOS (CLI-xx); valores inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { AccessDeniedError, StateConflictError } from '../../../src/server/core/shared/errors.js';

const code = (expected) => (error) => error.code === expected;
const VIG = { inicio: '2026-09', justificativa: 'Cadastro inicial' };

/** Cadastro mínimo do G3 desde 09/2026, dois clientes e a competência 09/2026 aberta. */
async function seed(options = {}) {
  const env = await createE1World(options);
  const { ids } = await env.seedClients(2);
  const operador = env.as('operador');
  const save = (type, input) => env.passThrough(() => env.g3Setup.save(operador, type, { ...VIG, ...input }, {}, 'c'));
  await save('linhas', { nome: 'Consumo ponta TUSD', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 1 });
  await save('linhas', { nome: 'COSIP', unidade: '', ordem: 2 });
  await save('categorias', { nome: 'Mercado Livre', entraEmA: true, papel: 'MERCADO_LIVRE', ordem: 1 });
  await save('relogios', {
    nome: 'Relógio 6',
    unidade: 'LEITURA_X_FATOR',
    destino: 'DISTRIBUICAO',
    distribuicao: 'g3.vestiario',
    ordem: 1,
  });
  await env.competences.open(operador, '2026-09', 'c');
  const setup = await env.g3Setup.setupAt('2026-09');
  return { env, ids, setup, operador };
}

test('G3ENT-TC-001 espelho, custos e relógios: pt-BR, só itens do cadastro do mês, versão do mês e trilha', async () => {
  const { env, setup, operador } = await seed();
  const [ponta, cosip] = setup.linhas;
  const save = (section, items, version, who = operador) => env.g3Entries.save(who, '2026-09', section, items, version, 'c');
  await assert.rejects(save('espelho', [], 0, env.as('financeiro')), AccessDeniedError);
  await assert.rejects(save('espelho', [{ linha: ponta.id, quantidade: '1.234', valor: '10,00' }], 0), /ambíguo/);
  await assert.rejects(save('espelho', [{ linha: 'outra', valor: '1,00' }], 0), code('invalid-item'));
  assert.deepEqual(
    await save(
      'espelho',
      [
        { linha: ponta.id, quantidade: '1.000.000,5', valor: 'R$ 400.000,00' },
        { linha: cosip.id, quantidade: '9', valor: '(12,30)' },
      ],
      0,
    ),
    { version: 1 },
  );
  await assert.rejects(save('custos', [{ categoria: setup.categorias[0].id, valor: '1,00' }], 0), code('concurrency-conflict'));
  await save('custos', [{ categoria: setup.categorias[0].id, valor: '1.172.958,20' }], 1);
  await save('relogios', [{ relogio: setup.relogios[0].id, valor: '171' }], 2);

  const entries = await env.g3Entries.entriesAt('2026-09');
  assert.equal(entries.version, 3);
  assert.deepEqual(entries.espelho, [
    { linhaId: ponta.id, quantidade: '1000000.5', valor: '400000' },
    { linhaId: cosip.id, quantidade: null, valor: '-12.3' }, // linha "só R$": a quantidade não é guardada
  ]);
  assert.deepEqual(entries.custos, [{ categoriaId: setup.categorias[0].id, valor: '1172958.2' }]);
  assert.deepEqual(entries.relogios, [{ relogioId: setup.relogios[0].id, valor: '171' }]);
  assert.deepEqual(await save('relogios', [{ relogio: setup.relogios[0].id, valor: '171,0' }], 3), { unchanged: true });

  const view = await env.g3Entries.get(env.as('diretoria'), '2026-09');
  assert.deepEqual([view.canEdit, view.setup.linhas.length], [false, 2]);
  assert.equal((await env.g3Entries.get(operador, '2026-09')).canEdit, true);
  const trail = (await env.world.audit.list()).filter((entry) => entry.entityType === 'g3-entrada-espelho');
  assert.equal(trail.length, 1);
  assert.equal(trail[0].after['Consumo ponta TUSD'], '1.000.000,5 · R$ 400.000,00');
});

test('G3ENT-TC-002 consumos, câmaras e campos do mês: cliente por id, sem repetição, fonte do CM % da lista', async () => {
  const { env, ids, operador } = await seed();
  const save = (section, items, version) => env.g3Entries.save(operador, '2026-09', section, items, version, 'c');
  await assert.rejects(save('consumos', [{ cliente: 'nao-existe', apoioKwh: '1' }], 0), code('invalid-client'));
  await assert.rejects(
    save(
      'consumos',
      [
        { cliente: ids[0], apoioKwh: '1', cmKwh: '2' },
        { cliente: ids[0], apoioKwh: '3', cmKwh: '4' },
      ],
      0,
    ),
    code('duplicate-row'),
  );
  await save(
    'consumos',
    [
      {
        cliente: ids[0],
        apoioKwh: '177.866,12',
        cmKwh: '750.821,38',
        cmPct: '16,171569309944184',
        semanas: ['148.368,55', '169.791,71', '175.365,64', '257.295,49', ''],
      },
      { cliente: ids[1], apoioKwh: '10', cmKwh: '20' },
    ],
    0,
  );
  await assert.rejects(
    save(
      'camaras',
      [
        { cliente: ids[1], codigo: 'AC1_PV01', kwh: '5' },
        { cliente: ids[1], codigo: 'ac1_pv01', kwh: '6' },
      ],
      1,
    ),
    code('duplicate-row'),
  );
  await assert.rejects(
    save('camaras', [{ cliente: ids[1], codigo: 'AC1_PV01', kwh: '5', semanas: ['1', '2', '3', '4', '5', '6'] }], 1),
    code('invalid-weeks'),
  );
  await assert.rejects(save('camaras', [{ cliente: ids[1], codigo: 'AC1_PV01', kwh: '5', semanas: ['1.234'] }], 1), /SEM 1/);
  await save('camaras', [{ cliente: ids[1], codigo: 'AC1_PV01', kwh: '5.000,25', semanas: ['1.000,25'] }], 1);
  await assert.rejects(save('mes', { cmFonte: 'OUTRA' }, 2), code('invalid-option'));
  await save('mes', { baseAj9: '5.742.717,26', cmFonte: 'REGRA', vucKwh: '', manutencaoDesignada: '5.544,33' }, 2);
  const entries = await env.g3Entries.entriesAt('2026-09');
  assert.deepEqual(entries.consumos, [
    {
      clienteId: ids[0],
      apoioKwh: '177866.12',
      cmKwh: '750821.38',
      cmPct: '16.171569309944184',
      semanas: ['148368.55', '169791.71', '175365.64', '257295.49', '0'],
    },
    { clienteId: ids[1], apoioKwh: '10', cmKwh: '20', cmPct: null, semanas: ['0', '0', '0', '0', '0'] },
  ]);
  assert.deepEqual(entries.camaras, [
    { clienteId: ids[1], codigo: 'AC1_PV01', kwh: '5000.25', semanas: ['1000.25', '0', '0', '0', '0'] }, // semana ausente = 0, como no SIGA
  ]);
  assert.deepEqual(entries.mes, { baseAj9: '5742717.26', cmFonte: 'REGRA', vucKwh: null, manutencaoDesignada: '5544.33' });
  assert.equal(entries.version, 3);
});

test('G3ENT-TC-003 só com o G3 aberto ou em conferência: fechamento pendente congela, mês fechado → 409', async () => {
  const { env, setup, operador } = await seed({ travaDoFechamento: false });
  const save = (version) =>
    env.g3Entries.save(operador, '2026-09', 'relogios', [{ relogio: setup.relogios[0].id, valor: '1' }], version, 'c');
  await assert.rejects(env.g3Entries.save(operador, '2026-10', 'relogios', [], 0, 'c'), code('not-found'));
  await env.competences.sendToReview(operador, '2026-09', 'G3', 'c');
  await save(0); // em conferência: ainda lança
  const requestId = await env.submit(() => env.competences.requestClose(operador, '2026-09', 'G3', 'c'));
  await assert.rejects(save(1), StateConflictError, 'fechamento pendente congela as entradas');
  await env.approve(requestId);
  await assert.rejects(save(1), code('closed'));
  assert.equal((await env.g3Entries.get(operador, '2026-09')).canEdit, false);
});

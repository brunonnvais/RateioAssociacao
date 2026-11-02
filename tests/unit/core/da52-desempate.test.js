// DA-52 (Bruno, 30/10/2026): no empate do maior resto, o centavo vai pela ordem do cadastro de clientes (o código próprio
// do cliente, DA-53), nunca pela ordem em que a lista foi digitada. Teste obrigatório: reordenar a lista de entrada não muda
// o resultado, no G1+G2 e no G3. Clientes CLI-xx; valores inventados para forçar o empate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { calculateG1G2 } from '../../../src/server/core/g1g2/calculation.js';
import { calculateG3 } from '../../../src/server/core/g3/calculation.js';
import { calcInput, fixtureAceite } from '../../aceite/montar-g3.js';

const totals = (result) => Object.fromEntries(result.linhas.map((l) => [l.clienteId, l.centavos]));

test('DA52-TC-001 G1+G2: três clientes empatados (R$ 100,00 ÷ 3) — o centavo vai ao primeiro do cadastro em qualquer ordem de entrada', () => {
  const input = (consumos) => ({
    month: '2026-09',
    setup: { categorias: [{ id: 'c1', nome: 'ENEL' }] },
    entries: { custos: [{ categoriaId: 'c1', valor: '100' }], consumos },
    ajustes: [],
    ordemClientes: ['CLI-01', 'CLI-02', 'CLI-03'],
  });
  const rows = ['CLI-01', 'CLI-02', 'CLI-03'].map((clienteId) => ({ clienteId, kwh: '1' }));
  const straight = totals(calculateG1G2(input(rows)));
  assert.deepEqual(straight, { 'CLI-01': 3334n, 'CLI-02': 3333n, 'CLI-03': 3333n });
  assert.deepEqual(totals(calculateG1G2(input([...rows].reverse()))), straight);
  assert.deepEqual(totals(calculateG1G2(input([rows[1], rows[2], rows[0]]))), straight);
  assert.deepEqual(
    calculateG1G2(input([...rows].reverse())).linhas.map((l) => l.clienteId),
    ['CLI-01', 'CLI-02', 'CLI-03'],
    'as linhas também saem na ordem do cadastro',
  );
});

test('DA52-TC-002 G3: VUC 50/50 com centavo ímpar — reordenar consumos, câmaras, ajustes e a divisão não muda nenhum centavo', () => {
  const base = calcInput(fixtureAceite('2026-09'));
  base.ordemClientes = ['CLI-01', 'CLI-02', 'CLI-03', 'CLI-04', 'CLI-05', 'CLI-06'];
  const expected = totals(calculateG3(base));
  const vuc = (result) =>
    result.linhas
      .flatMap((l) => l.componentes)
      .filter((c) => c.componente === 'vuc')
      .map((c) => [c.clienteId, c.centavos]);
  assert.deepEqual(vuc(calculateG3(base)), [
    ['CLI-01', 202544n], // 4.050,87 ÷ 2 = 2.025,435: empate; o centavo vai ao primeiro do cadastro
    ['CLI-02', 202543n],
  ]);
  const shuffled = calcInput(fixtureAceite('2026-09'));
  shuffled.ordemClientes = base.ordemClientes;
  shuffled.entries.consumos.reverse();
  shuffled.entries.camaras.reverse();
  shuffled.ajustes.reverse();
  shuffled.params.distribuicoes['g3.vuc'].reverse();
  shuffled.params.distribuicoes['g3.vestiario'].reverse();
  assert.deepEqual(totals(calculateG3(shuffled)), expected);
  assert.deepEqual(vuc(calculateG3(shuffled)), vuc(calculateG3(base)));
});

test('DA52-TC-003 pelos serviços: a ordem é a do código do cadastro (DA-53), não a do nome nem a da digitação', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await env.passThrough(() => env.registry.createGroup(operador, { codigo: 'G1', nome: 'Galpão G1' }, 'c'));
  const g1 = (await env.registryStore.listGroups())[0].id;
  // Criados fora da ordem alfabética: CLI-03 recebe o código CLI-0001.
  for (const nome of ['CLI-03', 'CLI-01', 'CLI-02']) {
    await env.passThrough(() => env.registry.createClient(operador, { nome, grupos: [{ grupo: g1, inicio: '2026-01' }] }, 'c'));
  }

  const id = async (nome) => (await env.registryStore.findClientByShortName(nome)).id;
  await env.passThrough(() =>
    env.g1g2Setup.save(operador, 'categorias', { nome: 'ENEL', ordem: 1, inicio: '2026-09', justificativa: 'x' }, {}, 'c'),
  );
  await env.competences.open(operador, '2026-09', 'c');
  const [enel] = (await env.g1g2Setup.setupAt('2026-09')).categorias;
  await env.g1g2Entries.save(operador, '2026-09', 'custos', [{ categoria: enel.id, valor: '100,00' }], 0, 'c');
  const consumos = [await id('CLI-03'), await id('CLI-02'), await id('CLI-01')].map((cliente) => ({ cliente, kwh: '1' }));
  await env.g1g2Entries.save(operador, '2026-09', 'consumos', consumos, 1, 'c');
  const first = await env.g1g2Calc.calculate(operador, '2026-09', 'c');
  assert.deepEqual(
    first.resultado.linhas.map((l) => [l.cliente, l.centavos]),
    [
      ['CLI-03', '3334'],
      ['CLI-01', '3333'],
      ['CLI-02', '3333'],
    ],
  );

  // Digitar de novo em outra ordem: mesmo resultado, centavo a centavo.
  await env.g1g2Entries.save(operador, '2026-09', 'consumos', [consumos[2], consumos[0], consumos[1]], 2, 'c');
  const second = await env.g1g2Calc.calculate(operador, '2026-09', 'c');
  assert.deepEqual(
    second.resultado.linhas.map((l) => [l.cliente, l.centavos]),
    first.resultado.linhas.map((l) => [l.cliente, l.centavos]),
  );
});

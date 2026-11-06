// DA-53 (Bruno, 30/10/2026): código próprio do cliente, gerado pelo sistema e imutável (CLI-0001), dado pela ordem de criação
// (os existentes, pela ordem atual do cadastro: migration 20261030180000). É a chave do desempate do maior resto em todos os
// rateios e vai na foto do fechamento; o nome curto pode ser renomeado livremente. Teste obrigatório: renomear o cliente e
// recalcular não move nenhum centavo, e o mês fechado continua conferindo com a foto (DA-69: não reabre). Clientes CLI-xx (nome curto); valores inventados ou das fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';
import { fixtureAceite } from '../../aceite/montar-g3.js';
import { formatarCodigoCliente } from '../../../src/shared/codigo-cliente.js';
import { calculateG1G2 } from '../../../src/server/core/g1g2/calculation.js';
import { calculateG3 } from '../../../src/server/core/g3/calculation.js';

const MONTH = '2026-09';

/** Renomeia pela fila, mantendo todo o resto do cadastro igual. */
async function rename(env, id, nome) {
  const client = await env.registryStore.getClient(id);
  const input = {
    nome,
    razaoSocial: client.legalName,
    cnpj: client.cnpj,
    ativo: client.active,
    grupos: client.grupos.map((g) => ({ grupo: g.grupoId, inicio: g.inicio, fim: g.fim })),
    fiscal: client.fiscal.map((f) => ({ ...f, pctImposto: f.pctImposto.replace('.', ',') })),
    codigos: client.codigos,
    aliases: client.aliases,
  };
  await env.passThrough(() => env.registry.updateClient(env.as('operador'), id, input, client.version, 'c'));
}

/** Inverte a ordem alfabética de todos os clientes: pelo nome curto (regra antiga), todo empate mudaria de dono. */
async function renameAllReversed(env) {
  const clients = (await env.registryStore.listClients()).sort((a, b) => a.shortName.localeCompare(b.shortName, 'pt-BR'));
  for (const [position, client] of clients.entries()) {
    await rename(env, client.id, `Z${String(clients.length - position).padStart(3, '0')} ${client.shortName}`);
  }
}

const centsById = (linhas) => Object.fromEntries(linhas.map((l) => [l.clienteId, String(l.centavos)]));

test('DA53-TC-001 código dado na criação, em sequência (CLI-0001…), e que não muda ao renomear nem ao alterar o cadastro', async () => {
  assert.deepEqual([1, 12, 9999, 12345, 0, null].map(formatarCodigoCliente), ['CLI-0001', 'CLI-0012', 'CLI-9999', 'CLI-12345', '—', '—']);
  const env = await createE1World();
  const operador = env.as('operador');
  await env.passThrough(() => env.registry.createGroup(operador, { codigo: 'G1', nome: 'Galpão G1' }, 'c'));
  const g1 = (await env.registryStore.listGroups())[0].id;
  for (const nome of ['CLI-03', 'CLI-01', 'CLI-02']) {
    await env.passThrough(() => env.registry.createClient(operador, { nome, grupos: [{ grupo: g1, inicio: '2026-01' }] }, 'c'));
  }

  const byName = async (nome) => env.registryStore.findClientByShortName(nome);
  assert.deepEqual(
    [(await byName('CLI-03')).codigo, (await byName('CLI-01')).codigo, (await byName('CLI-02')).codigo],
    [1, 2, 3],
    'pela ordem de criação, não pelo nome',
  );
  const cli03 = await byName('CLI-03');
  await rename(env, cli03.id, 'AAA renomeado');
  // Mesmo que alguém mande um código na alteração, o repositório mantém o original.
  const renamed = await env.registryStore.getClient(cli03.id);
  await env.registryStore.saveClient({ ...renamed, codigo: 99, version: renamed.version + 1 }, renamed.version);
  assert.equal((await env.registryStore.getClient(cli03.id)).codigo, 1);
  const detail = await env.registry.getClient(operador, cli03.id);
  assert.equal(detail.client.codigo, 1);
});

test('DA53-TC-002 G1+G2: renomear e recalcular o mês não move nenhum centavo (empate de R$ 100,00 ÷ 3)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await env.passThrough(() => env.registry.createGroup(operador, { codigo: 'G1', nome: 'Galpão G1' }, 'c'));
  const g1 = (await env.registryStore.listGroups())[0].id;
  for (const nome of ['CLI-03', 'CLI-01', 'CLI-02']) {
    await env.passThrough(() => env.registry.createClient(operador, { nome, grupos: [{ grupo: g1, inicio: '2026-01' }] }, 'c'));
  }

  const id = async (nome) => (await env.registryStore.findClientByShortName(nome)).id;
  await env.passThrough(() =>
    env.g1g2Setup.save(operador, 'categorias', { nome: 'ENEL', ordem: 1, inicio: MONTH, justificativa: 'x' }, {}, 'c'),
  );
  await env.competences.open(operador, MONTH, 'c');
  const [enel] = (await env.g1g2Setup.setupAt(MONTH)).categorias;
  await env.g1g2Entries.save(operador, MONTH, 'custos', [{ categoria: enel.id, valor: '100,00' }], 0, 'c');
  const consumos = [await id('CLI-02'), await id('CLI-01'), await id('CLI-03')].map((cliente) => ({ cliente, kwh: '1' }));
  await env.g1g2Entries.save(operador, MONTH, 'consumos', consumos, 1, 'c');
  const first = await env.g1g2Calc.calculate(operador, MONTH, 'c');
  // O centavo vai a CLI-03, o primeiro criado (código CLI-0001), não ao primeiro pelo nome.
  assert.deepEqual(
    first.resultado.linhas.map((l) => [l.cliente, l.centavos]),
    [
      ['CLI-03', '3334'],
      ['CLI-01', '3333'],
      ['CLI-02', '3333'],
    ],
  );

  // CLI-03 vira o último pelo nome; CLI-02, o primeiro. Pela regra antiga (nome curto), o centavo iria para CLI-02.
  await rename(env, await id('CLI-03'), 'ZZZ');
  await rename(env, await id('CLI-02'), 'AAA');
  const second = await env.g1g2Calc.calculate(operador, MONTH, 'c');
  assert.equal(second.versao, 2);
  assert.equal(second.hash, first.hash);
  assert.deepEqual(centsById(second.resultado.linhas), centsById(first.resultado.linhas));

  await env.competences.sendToReview(operador, MONTH, 'G1G2', 'c');
  await env.passThrough(() => env.competences.requestClose(operador, MONTH, 'G1G2', 'c'));
  const foto = await env.g3CalcStore.latestSnapshot(MONTH, 'G1G2');
  assert.deepEqual(
    foto.entradas.cadastroClientes.map((c) => [c.codigo, c.nome]),
    [
      [1, 'ZZZ'],
      [2, 'CLI-01'],
      [3, 'AAA'],
    ],
    'a foto guarda o código, na ordem do código',
  );

  // Fechado (DA-69: não reabre), renomear de novo não tira o mês da foto: o cálculo de hoje confere, centavo a centavo
  // (revisão da E7.2, B1).
  await rename(env, await id('CLI-01'), 'A00');
  assert.equal((await env.g1g2Calc.get(operador, MONTH)).calculo.atual, true);
  assert.deepEqual(centsById(calculateG1G2(await env.g1g2Calc.gather(MONTH)).linhas), centsById(first.resultado.linhas));
});

test('DA53-TC-003 G3 (fixture de aceite, com o empate do VUC): renomear todos e recalcular o mês não move nenhum centavo', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG3Fixture(env, fixtureAceite(MONTH));
  const first = await env.g3Calc.calculate(operador, MONTH, 'c');
  await renameAllReversed(env);
  const second = await env.g3Calc.calculate(operador, MONTH, 'c');
  assert.equal(second.hash, first.hash);
  const vuc = (calc) =>
    calc.resultado.linhas
      .flatMap((l) => l.componentes.map((c) => ({ ...c, clienteId: l.clienteId })))
      .filter((c) => c.componente === 'vuc')
      .map((c) => [c.clienteId, c.centavos]);
  assert.deepEqual(vuc(second), vuc(first));
  assert.deepEqual(centsById(second.resultado.linhas), centsById(first.resultado.linhas));

  // Fechado (DA-69: não reabre), renomear todos de novo: o cálculo de hoje confere com a foto (revisão da E7.2, B1).
  await env.competences.sendToReview(operador, MONTH, 'G3', 'c');
  await env.passThrough(() => env.competences.requestClose(operador, MONTH, 'G3', 'c'));
  await renameAllReversed(env);
  const input = await env.g3Calc.gather(MONTH);
  assert.equal(env.g3Calc.hashOf(input), (await env.g3CalcStore.latestSnapshot(MONTH, 'G3')).hash);
  assert.deepEqual(centsById(calculateG3(input).linhas), centsById(first.resultado.linhas));
});

test('DA53-TC-004 ABL: renomear e relançar no mês não move nenhum centavo (empate de R$ 1,00 ÷ 3)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const clientes = ['CLI-03', 'CLI-01', 'CLI-02'];
  const fx = {
    mes: MONTH,
    clientes,
    areas: clientes.map((cliente) => ({ cliente, grupo: 'G3', area: '1', marcadoPorPadrao: true })),
    lancamento: {
      descricao: 'Empate',
      data: '2026-09-10',
      valorTotalCentavos: '100',
      txAdm: '15',
      grupos: ['G3'],
      participantes: clientes.map((cliente) => ({ cliente, grupo: 'G3', emiteNf: false })),
    },
  };
  const { clientId, lancamento } = await loadAblFixture(env, fx);
  const input = await lancamento(); // pelos ids: o lançamento não depende do nome
  const created = await env.abl.create(operador, input, 'c');
  const cents = async () =>
    Object.fromEntries(
      (await env.abl.list(operador, MONTH)).lancamentos[0].participantes.map((p) => [p.clienteId, [p.valorBase, p.valorFinal]]),
    );
  const before = await cents();
  assert.equal(before[await clientId('CLI-03')][0], '0,34', 'o centavo do valor-base vai ao primeiro criado (CLI-0001)');

  const [cli03, cli02] = [await clientId('CLI-03'), await clientId('CLI-02')];
  await rename(env, cli03, 'ZZZ');
  await rename(env, cli02, 'AAA');
  assert.equal((await env.abl.list(operador, MONTH)).lancamentos[0].atual, true);
  // Força o recálculo (descrição nova) e confere centavo a centavo.
  await env.passThrough(() =>
    env.abl.update(operador, created.id, { ...input, descricao: 'Empate (relançado)', justificativa: 'Recálculo' }, 1, 'c'),
  );
  assert.deepEqual(await cents(), before);

  await env.closeMonth(MONTH, 'ABL');
  const foto = await env.g3CalcStore.latestSnapshot(MONTH, 'ABL');
  assert.deepEqual(
    foto.entradas.cadastroClientes.map((c) => c.codigo),
    [1, 2, 3],
  );
});

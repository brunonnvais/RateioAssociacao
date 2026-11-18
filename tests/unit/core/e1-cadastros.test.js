// E1 — cadastros, parâmetros com vigência e competência no núcleo (docs/planos/e1-cadastros-parametros.md).
// Clientes FICTÍCIOS (CLI-xx, DA-35); valores inventados para o teste, nenhum valor real (DA-43).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { competencesExecutor } from '../../../src/server/core/competences/competences-service.js';
import { assertPeriods, covers, effectiveAt, monthInSaoPaulo, nextMonth, previousMonth } from '../../../src/server/core/shared/vigencia.js';
import { formatCnpj, isValidCnpj } from '../../../src/server/core/registry/cnpj.js';
import { AccessDeniedError, NotFoundError, StateConflictError, ValidationError } from '../../../src/server/core/shared/errors.js';

const code = (expected) => (error) => error.code === expected;

// ---------------------------------------------------------------------------------------------------------------- vigência
test('E1-TC-001 vigência por mês: anterior/seguinte, cobertura com fim aberto e sobreposição recusada (DA-44)', () => {
  assert.equal(previousMonth('2026-01'), '2025-12');
  assert.equal(nextMonth('2026-12'), '2027-01');
  assert.equal(covers({ inicio: '2026-03', fim: null }, '2030-01'), true);
  assert.equal(covers({ inicio: '2026-03', fim: '2026-05' }, '2026-06'), false);
  assert.equal(covers({ inicio: '2026-03', fim: '2026-05' }, '2026-02'), false);
  const periods = [
    { k: 'A', inicio: '2026-01', fim: '2026-03', v: 1 },
    { k: 'A', inicio: '2026-04', fim: null, v: 2 },
  ];
  assert.equal(effectiveAt(periods, '2026-04').v, 2);
  assert.doesNotThrow(() => assertPeriods(periods, (p) => p.k, { field: 'x', label: () => 'A' }));
  assert.throws(
    () => assertPeriods([...periods, { k: 'A', inicio: '2026-03', fim: '2026-03' }], (p) => p.k, { field: 'x', label: () => 'A' }),
    ValidationError,
  );
  assert.throws(
    () => assertPeriods([{ k: 'A', inicio: '2026-05', fim: '2026-04' }], (p) => p.k, { field: 'x', label: () => 'A' }),
    ValidationError,
  );
  assert.throws(
    () => assertPeriods([{ k: 'A', inicio: '2026-13', fim: null }], (p) => p.k, { field: 'x', label: () => 'A' }),
    ValidationError,
  );
});

test('E1-TC-002 CNPJ: dígitos verificadores (numérico e alfanumérico) e máscara', () => {
  assert.equal(isValidCnpj('11222333000181'), true);
  assert.equal(isValidCnpj('11222333000182'), false);
  assert.equal(isValidCnpj('00000000000000'), false);
  assert.equal(isValidCnpj('12ABC34501DE35'), true); // exemplo público da Receita (CNPJ alfanumérico)
  assert.equal(formatCnpj('11222333000181'), '11.222.333/0001-81');
});

// ---------------------------------------------------------------------------------------------------------------- cadastros
test('E1-TC-010 cliente pela fila: OPERADOR pede, o próprio não aprova, APROVADOR aprova; FINANCEIRO não cadastra', async () => {
  const env = await createE1World();
  const { groupId } = await env.seedClients(0);
  const id = await env.submit(() =>
    env.registry.createClient(
      env.as('operador'),
      { nome: 'CLI-01', cnpj: '11.222.333/0001-81', grupos: [{ grupo: groupId, inicio: '2026-01' }] },
      'c',
    ),
  );
  assert.equal(await env.registryStore.findClientByShortName('CLI-01'), null, 'nada grava antes da aprovação');
  await assert.rejects(env.approve(id, 'operador'));
  await env.approve(id);
  const client = await env.registryStore.findClientByShortName('cli-01');
  assert.equal(client.cnpj, '11222333000181');
  assert.deepEqual(
    client.grupos.map((g) => g.inicio),
    ['2026-01'],
  );
  await assert.rejects(env.registry.createClient(env.as('financeiro'), { nome: 'CLI-02' }, 'c'), AccessDeniedError);
});

test('E1-TC-011 cliente: nome único sem caixa, CNPJ inválido, grupos sobrepostos e % de imposto ≥ 100 recusados', async () => {
  const env = await createE1World();
  const { groupId } = await env.seedClients(1);
  const operador = env.as('operador');
  await assert.rejects(env.registry.createClient(operador, { nome: 'cli-01' }, 'c'), code('duplicate-name'));
  await assert.rejects(env.registry.createClient(operador, { nome: 'CLI-09', cnpj: '11222333000182' }, 'c'), code('invalid-cnpj'));
  await assert.rejects(
    env.registry.createClient(
      operador,
      {
        nome: 'CLI-09',
        grupos: [
          { grupo: groupId, inicio: '2026-01', fim: '2026-06' },
          { grupo: groupId, inicio: '2026-06' },
        ],
      },
      'c',
    ),
    ValidationError,
  );
  await assert.rejects(
    env.registry.createClient(operador, { nome: 'CLI-09', fiscal: [{ emiteNf: true, pctImposto: '100', inicio: '2026-01' }] }, 'c'),
    code('invalid-tax'),
  );
  await assert.rejects(env.registry.createClient(operador, { nome: '' }, 'c'), code('invalid-name'));
});

test('E1-TC-012 contatos são dado sensível: só quem tem "Contatos × ver" lê; a trilha guarda o e-mail', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  // E1 §6: OPERADOR mantém os contatos; FINANCEIRO só vê; DIRETORIA nem vê
  await assert.rejects(
    env.registry.setContacts(env.as('financeiro'), ids[0], [{ nome: 'Pessoa', email: 'p@empresa.example' }], 'c'),
    AccessDeniedError,
  );
  await assert.rejects(
    env.registry.setContacts(env.as('operador'), ids[0], [{ nome: 'Pessoa', email: 'sem-arroba' }], 'c'),
    code('invalid-email'),
  );
  await env.passThrough(() => env.registry.setContacts(env.as('operador'), ids[0], [{ nome: 'Pessoa', email: 'p@empresa.example' }], 'c'));
  assert.deepEqual((await env.registry.getClient(env.as('financeiro'), ids[0])).contacts, [{ nome: 'Pessoa', email: 'p@empresa.example' }]);
  assert.equal((await env.registry.getClient(env.as('diretoria'), ids[0])).contacts, null);
});

test('E1-TC-013 alias da planilha resolve o cliente por id (origem + texto); sem alias, nada', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  const { client } = await env.registry.getClient(env.as('operador'), ids[0]);
  const id = await env.submit(() =>
    env.registry.updateClient(
      env.as('operador'),
      ids[0],
      {
        nome: 'CLI-01',
        grupos: client.grupos.map((g) => ({ grupo: g.grupoId, inicio: g.inicio })),
        aliases: [{ origem: 'G3', texto: 'Cliente Um Ltda' }],
      },
      client.version,
      'c',
    ),
  );
  await env.approve(id);
  assert.equal(await env.registry.resolveAlias('G3', 'Cliente Um Ltda'), ids[0]);
  assert.equal(await env.registry.resolveAlias('G3', 'Outro'), null);
});

test('E1-TC-014 lista de clientes no grid e exportação CSV (sem fórmula na célula)', async () => {
  const env = await createE1World();
  await env.seedClients(3);
  const list = await env.registry.listClients(env.as('diretoria'), new URLSearchParams());
  assert.equal(list.total, 3);
  assert.equal(list.canExport, false);
  const csv = await env.registry.exportClients(env.as('operador'), new URLSearchParams());
  let content = '';
  for await (const chunk of csv.chunks()) content += chunk;
  assert.equal(csv.total, 3);
  assert.match(content, /CLI-03/);
});

// ---------------------------------------------------------------------------------------------------------------- parâmetros
test('E1-TC-020 parâmetro: nova vigência pela fila fecha a anterior no mês de antes; valueAt por mês', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await env.passThrough(() =>
    env.parameters.proposeValue(
      operador,
      { chave: 'lixo.adm_pct', valor: '10', inicio: '2026-01', justificativa: 'Valor inicial fictício' },
      'c',
    ),
  );
  await env.passThrough(() =>
    env.parameters.proposeValue(
      operador,
      { chave: 'lixo.adm_pct', valor: '12,5', inicio: '2026-07', justificativa: 'Reajuste fictício' },
      'c',
    ),
  );
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-06'), '10');
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-07'), '12.5');
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2025-12'), null);
  const { vigencias } = await env.parameters.get(env.as('diretoria'), 'lixo.adm_pct');
  assert.deepEqual(
    vigencias.map((v) => [v.inicio, v.fim, v.texto]),
    [
      ['2026-07', null, '12,5%'],
      ['2026-01', '2026-06', '10%'],
    ],
  );
});

test('E1-TC-021 parâmetro: leitor pt-BR único (ambíguo recusado), faixa, início antes da vigência atual e sem justificativa', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const base = { chave: 'lixo.adm_pct', inicio: '2026-01', justificativa: 'Teste' };
  await assert.rejects(env.parameters.proposeValue(operador, { ...base, valor: '1.234' }, 'c'), code('invalid-value'));
  await assert.rejects(env.parameters.proposeValue(operador, { ...base, valor: '100' }, 'c'), ValidationError); // máx 99,99
  await assert.rejects(env.parameters.proposeValue(operador, { ...base, valor: '10', justificativa: '' }, 'c'), ValidationError);
  await assert.rejects(env.parameters.proposeValue(operador, { ...base, valor: '10', inicio: '2026-1' }, 'c'), code('invalid-month'));
  await env.passThrough(() => env.parameters.proposeValue(operador, { ...base, valor: '10', inicio: '2026-05' }, 'c'));
  await assert.rejects(
    env.parameters.proposeValue(operador, { ...base, valor: '11', inicio: '2026-05' }, 'c'),
    code('start-before-latest'),
  );
  await assert.rejects(env.parameters.proposeValue(env.as('financeiro'), { ...base, valor: '10' }, 'c'), AccessDeniedError);
});

test('E1-TC-022 parâmetro por cliente: uma linha do tempo por cliente; cliente inexistente recusado', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(2);
  const operador = env.as('operador');
  const propose = (cliente, valor, inicio) =>
    env.passThrough(() =>
      env.parameters.proposeValue(operador, { chave: 'g3.cm_pct_alvo', cliente, valor, inicio, justificativa: 'Fictício' }, 'c'),
    );
  await propose(ids[0], '30', '2026-01');
  await propose(ids[1], '20', '2026-01');
  await propose(ids[0], '35', '2026-04');
  assert.equal(await env.parameters.valueAt('g3.cm_pct_alvo', '2026-03', ids[0]), '30');
  assert.equal(await env.parameters.valueAt('g3.cm_pct_alvo', '2026-04', ids[0]), '35');
  assert.equal(await env.parameters.valueAt('g3.cm_pct_alvo', '2026-04', ids[1]), '20');
  await assert.rejects(
    env.parameters.proposeValue(
      operador,
      { chave: 'g3.cm_pct_alvo', cliente: 'nao-existe', valor: '1', inicio: '2026-05', justificativa: 'x' },
      'c',
    ),
    code('invalid-client'),
  );
});

test('E1-TC-023 tabela de divisão soma-100: soma exata (sem tolerância), cliente repetido recusado; "livre" aceita extras', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(3);
  const operador = env.as('operador');
  const propose = (itens, chave = 'g3.vestiario', inicio = '2026-01') =>
    env.parameters.proposeDistribution(operador, { chave, itens, inicio, justificativa: 'Fictício' }, 'c');
  await assert.rejects(
    propose([
      { cliente: ids[0], percentual: '33,333333' },
      { cliente: ids[1], percentual: '33,333333' },
      { cliente: ids[2], percentual: '33,333333' },
    ]),
    (error) => error.code === 'sum-not-100' && error.message.includes('99,999999%'),
  );
  await assert.rejects(
    propose([
      { cliente: ids[0], percentual: '50' },
      { cliente: ids[0], percentual: '50' },
    ]),
    code('duplicate-client'),
  );
  const id = await env.submit(() =>
    propose([
      { cliente: ids[0], percentual: '33,333334' },
      { cliente: ids[1], percentual: '33,333333' },
      { cliente: ids[2], percentual: '33,333333' },
    ]),
  );
  await env.approve(id);
  assert.equal((await env.parameters.distributionAt('g3.vestiario', '2026-02')).length, 3);
  await env.passThrough(() => propose([{ cliente: ids[0], percentual: '40', extras: { ajusteAdm: '-2,5' } }], 'lixo.clientes'));
  assert.equal((await env.parameters.distributionAt('lixo.clientes', '2026-01'))[0].extras.ajusteAdm, '-2.5');
});

test('E1-TC-024 parâmetro não começa em mês FECHADO do rateio (o que valeu num mês fechado não muda)', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  await env.competences.sendToReview(operador, '2026-09', 'LIXO', 'c');
  await env.passThrough(() => env.competences.requestClose(operador, '2026-09', 'LIXO', 'c'));
  await assert.rejects(
    env.parameters.proposeValue(operador, { chave: 'lixo.adm_pct', valor: '10', inicio: '2026-09', justificativa: 'x' }, 'c'),
    code('closed-month'),
  );
  // outro rateio (ABL) segue livre no mesmo mês; LIXO no mês seguinte também
  await env.passThrough(() =>
    env.parameters.proposeValue(operador, { chave: 'abl.tx_adm_padrao', valor: '10', inicio: '2026-09', justificativa: 'x' }, 'c'),
  );
  await env.passThrough(() =>
    env.parameters.proposeValue(operador, { chave: 'lixo.adm_pct', valor: '10', inicio: '2026-10', justificativa: 'x' }, 'c'),
  );
});

// ---------------------------------------------------------------------------------------------------------------- competência
test('E1-TC-030 competência: meses em ordem; ABERTO → EM CONFERÊNCIA → (voltar com motivo) → fechamento pela fila', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  await assert.rejects(env.competences.open(operador, '2026-11', 'c'), code('not-next-month'));
  await assert.rejects(env.competences.open(operador, '2026-09', 'c'), code('already-open'));
  await assert.rejects(env.competences.requestClose(operador, '2026-09', 'G3', 'c'), StateConflictError);
  await env.competences.sendToReview(operador, '2026-09', 'G3', 'c');
  await assert.rejects(env.competences.backToOpen(operador, '2026-09', 'G3', '', 'c'), ValidationError);
  await env.competences.backToOpen(operador, '2026-09', 'G3', 'Faltou a leitura do relógio', 'c');
  await env.competences.sendToReview(operador, '2026-09', 'G3', 'c');
  const id = await env.submit(() => env.competences.requestClose(operador, '2026-09', 'G3', 'c'));
  await assert.rejects(env.approve(id, 'operador'));
  await env.approve(id);
  const { competence } = await env.competences.get(env.as('diretoria'), '2026-09');
  assert.equal(competence.rateios.find((r) => r.rateio === 'G3').estado, 'FECHADO');
  assert.equal(competence.rateios.find((r) => r.rateio === 'ABL').estado, 'ABERTO', 'cada rateio tem o seu estado (DA-32)');
  await assert.rejects(env.competences.sendToReview(env.as('financeiro'), '2026-09', 'ABL', 'c'), AccessDeniedError);
});

test('E1-TC-031 fechamento recusado com ERRO no painel de conferência (agora e de novo ao aprovar)', async () => {
  let errors = ['Soma dos percentuais diferente de 100%'];
  const env = await createE1World({ travaDoFechamento: false, conference: { errorsOf: async () => errors } });
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  await env.competences.sendToReview(operador, '2026-09', 'GERADOR', 'c');
  await assert.rejects(env.competences.requestClose(operador, '2026-09', 'GERADOR', 'c'), code('conference-errors'));
  errors = [];
  const id = await env.submit(() => env.competences.requestClose(operador, '2026-09', 'GERADOR', 'c'));
  errors = ['Apareceu um erro depois do pedido'];
  await assert.rejects(env.approve(id), code('conference-errors'));
});

test('DA69-TC-001 mês FECHADO é definitivo: não reabre; o erro vira ajuste no mês seguinte, com a referência ao mês original', async () => {
  // Revisão de 07/11/2026 (1.2): o exemplo era o ABL; o ABL não aceita mais ajuste (DA-74), então o exemplo passa a ser o lixo.
  const env = await createE1World({ travaDoFechamento: false });
  const { ids } = await env.seedClients(1);
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  await env.competences.sendToReview(operador, '2026-09', 'LIXO', 'c');
  await env.passThrough(() => env.competences.requestClose(operador, '2026-09', 'LIXO', 'c'));
  const adjustment = {
    mes: '2026-09',
    rateio: 'LIXO',
    cliente: ids[0],
    tipo: 'VALOR',
    valor: '-150,25',
    justificativa: 'Crédito fictício',
  };
  await assert.rejects(
    env.competences.addAdjustment(operador, adjustment, 'c'),
    (error) => code('closed')(error) && /não reabre \(DA-69\)/.test(error.message),
  );

  // A reabertura não existe mais; um pedido antigo que tenha ficado na fila não executa.
  assert.equal(env.competences.requestReopen, undefined);
  const oldRequest = {
    requestedBy: 'x',
    requestedByLogin: 'x',
    correlationId: 'c',
    replay: { action: 'requestReopen', args: { month: '2026-09', rateio: 'LIXO', reason: 'x' } },
  };
  assert.throws(() => competencesExecutor(env.competences)(oldRequest, {}), code('reopen-removed'));
  assert.equal((await env.competences.get(operador, '2026-09')).competence.rateios.find((r) => r.rateio === 'LIXO').estado, 'FECHADO');

  // O mês seguinte: o ajuste pode dizer qual mês fechado ele corrige (só um mês fechado anterior do MESMO rateio).
  await env.competences.open(operador, '2026-10', 'c');
  const next = { ...adjustment, mes: '2026-10' };
  const options = (await env.competences.get(operador, '2026-10')).competence.rateios;
  assert.deepEqual(options.find((r) => r.rateio === 'LIXO').opcoesAjuste.mesesReferencia, ['2026-09']);
  assert.deepEqual(options.find((r) => r.rateio === 'G3').opcoesAjuste.mesesReferencia, [], 'set/2026 do G3 não foi fechado');
  for (const mesReferencia of ['2026-10', '2026-11', '2026-08', 'setembro']) {
    await assert.rejects(
      env.competences.addAdjustment(operador, { ...next, mesReferencia }, 'c'),
      code('invalid-reference'),
      mesReferencia,
    );
  }
  await assert.rejects(
    env.competences.addAdjustment(operador, { ...next, rateio: 'G3', mesReferencia: '2026-09' }, 'c'),
    code('invalid-reference'),
  );
  await assert.rejects(
    env.competences.addAdjustment(operador, { ...next, mesReferencia: '2026-09', justificativa: ' ' }, 'c'),
    ValidationError,
  );
  const { id } = await env.competences.addAdjustment(
    operador,
    { ...next, mesReferencia: '2026-09', justificativa: 'Leitura de set/2026 corrigida' },
    'c',
  );
  await env.competences.addAdjustment(operador, { ...next, valor: '10,00' }, 'c'); // o ajuste comum continua igual
  const listed = (await env.competences.get(operador, '2026-10')).competence.rateios.find((r) => r.rateio === 'LIXO').ajustes;
  assert.deepEqual(
    listed.map((a) => a.mesReferencia),
    ['2026-09', null],
  );
  const { entries } = await env.world.auditStore.listPage({ entityType: 'adjustment', entityId: id, offset: 0, limit: 10 });
  assert.equal(entries[0].after['Corrige o mês'], '09/2026');
  assert.equal(entries[0].after.Justificativa, 'Leitura de set/2026 corrigida');
});

test('E1-TC-033 ajustes: centavos exatos, justificativa, zero recusado, exclusão marca (não apaga) e trilha com a exceção DA-42', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  const base = { mes: '2026-09', rateio: 'G3', cliente: ids[0], tipo: 'VALOR', justificativa: 'Fictício' };
  await assert.rejects(env.competences.addAdjustment(operador, { ...base, valor: '0,00' }, 'c'), code('zero-value'));
  await assert.rejects(env.competences.addAdjustment(operador, { ...base, valor: '10', justificativa: '' }, 'c'), ValidationError);
  await assert.rejects(env.competences.addAdjustment(operador, { ...base, valor: '1.234' }, 'c'), code('invalid-value'));
  await assert.rejects(env.competences.addAdjustment(env.as('diretoria'), { ...base, valor: '10' }, 'c'), AccessDeniedError);
  const { id } = await env.competences.addAdjustment(operador, { ...base, valor: '1.234,56' }, 'c');
  // QA da E6 (parte 2): kWh de exibição só no G1+G2 (DA-22) e, desde a E9.1 (C1), no G3; no lixo é recusado.
  await assert.rejects(
    env.competences.addAdjustment(operador, { ...base, rateio: 'LIXO', tipo: 'KWH_EXIBICAO', valor: '12,5' }, 'c'),
    code('invalid-type'),
  );
  await env.competences.addAdjustment(operador, { ...base, rateio: 'G1G2', tipo: 'KWH_EXIBICAO', valor: '12,5' }, 'c');
  let detail = await env.competences.get(operador, '2026-09');
  const g3 = detail.competence.rateios.find((r) => r.rateio === 'G3');
  assert.deepEqual(
    g3.ajustes.map((a) => a.valorTexto),
    ['R$ 1.234,56'],
  );
  const g1g2 = detail.competence.rateios.find((r) => r.rateio === 'G1G2');
  assert.deepEqual(
    g1g2.ajustes.map((a) => a.valorTexto),
    ['12,5 kWh'],
  );
  assert.deepEqual(
    [g3.opcoesAjuste.tipos, g1g2.opcoesAjuste.tipos],
    [
      ['VALOR', 'KWH_EXIBICAO'],
      ['VALOR', 'KWH_EXIBICAO'],
    ],
  );
  assert.equal(g3.ajustes[0].valorCentavos, '123456');
  await assert.rejects(env.competences.removeAdjustment(operador, id, '', 'c'), ValidationError);
  await env.competences.removeAdjustment(operador, id, 'Lançado em duplicidade', 'c');
  await assert.rejects(env.competences.removeAdjustment(operador, id, 'de novo', 'c'), code('already-removed'));
  await assert.rejects(env.competences.removeAdjustment(operador, 'nao-existe', 'x', 'c'), NotFoundError);
  detail = await env.competences.get(operador, '2026-09');
  const removed = detail.competence.rateios.find((r) => r.rateio === 'G3').ajustes[0];
  assert.equal(removed.motivoExclusao, 'Lançado em duplicidade');
  const { entries } = await env.world.auditStore.listPage({ entityType: 'adjustment', entityId: id, offset: 0, limit: 10 });
  assert.equal(entries.length, 2);
  assert.ok(entries.every((entry) => entry.context.exception === 'DA-42'));
  // FINANCEIRO vê os ajustes; quem não tem "Ajustes × ver" não recebe a lista
  assert.ok((await env.competences.get(env.as('financeiro'), '2026-09')).competence.rateios[0].ajustes);
});

// ---------------------------------------------------------------------------------------------- revisão independente da E1
test('E1-TC-034 achado A2: com o fechamento pedido, ajuste, exclusão e "voltar" esperam a decisão (409)', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const { ids } = await env.seedClients(1);
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  const base = { mes: '2026-09', rateio: 'G3', cliente: ids[0], tipo: 'VALOR', justificativa: 'Fictício' };
  const { id: adjustmentId } = await env.competences.addAdjustment(operador, { ...base, valor: '10' }, 'c');
  await env.competences.sendToReview(operador, '2026-09', 'G3', 'c');
  const requestId = await env.submit(() => env.competences.requestClose(operador, '2026-09', 'G3', 'c'));

  await assert.rejects(env.competences.addAdjustment(operador, { ...base, valor: '-50.000,00' }, 'c'), code('pending-close'));
  await assert.rejects(env.competences.removeAdjustment(operador, adjustmentId, 'Mudei de ideia', 'c'), code('pending-close'));
  await assert.rejects(env.competences.backToOpen(operador, '2026-09', 'G3', 'Corrigir', 'c'), code('pending-close'));
  // Outro rateio do mesmo mês segue livre (o lixo; o ABL não aceita ajuste desde a revisão de 07/11/2026, DA-74).
  await env.competences.addAdjustment(operador, { ...base, rateio: 'LIXO', valor: '1' }, 'c');

  await env.approve(requestId);
  const { competence } = await env.competences.get(env.as('diretoria'), '2026-09');
  assert.equal(competence.rateios.find((r) => r.rateio === 'G3').estado, 'FECHADO');
});

test('E1-TC-035 achado A2: se os ajustes mudarem por outro caminho depois do pedido, a aprovação do fechamento é recusada', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const { ids } = await env.seedClients(1);
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  const base = { mes: '2026-09', rateio: 'LIXO', cliente: ids[0], tipo: 'VALOR', justificativa: 'Fictício' };
  const { id: adjustmentId } = await env.competences.addAdjustment(operador, { ...base, valor: '10' }, 'c');
  await env.competences.sendToReview(operador, '2026-09', 'LIXO', 'c');
  const requestId = await env.submit(() => env.competences.requestClose(operador, '2026-09', 'LIXO', 'c'));
  // Fora da porta do serviço (ex.: uma importação futura que esqueça a trava): o executor confere a lista de novo.
  await env.competenceStore.markAdjustmentRemoved(adjustmentId, {
    excluidoPor: 'x',
    excluidoEm: '2026-10-15T12:00:00.000Z',
    motivoExclusao: 'x',
  });
  await assert.rejects(env.approve(requestId), code('adjustments-changed'));
  const { competence } = await env.competences.get(env.as('diretoria'), '2026-09');
  assert.equal(competence.rateios.find((r) => r.rateio === 'LIXO').estado, 'EM_CONFERENCIA');
});

test('E1-TC-015 achado M4: salvar o cliente com as mesmas linhas em outra ordem não vira pedido (snapshot em ordem fixa)', async () => {
  const env = await createE1World();
  const { groupId } = await env.seedClients(0);
  const operador = env.as('operador');
  const grupos = [
    { grupo: groupId, inicio: '2026-07' },
    { grupo: groupId, inicio: '2026-01', fim: '2026-06' },
  ];
  const aliases = [
    { origem: 'LIXO', texto: 'CLI UM' },
    { origem: 'G3', texto: 'CLI UM' },
  ];
  await env.passThrough(() => env.registry.createClient(operador, { nome: 'CLI-01', grupos, aliases }, 'c'));
  const client = await env.registryStore.findClientByShortName('CLI-01');
  const result = await env.registry.updateClient(
    operador,
    client.id,
    { nome: 'CLI-01', grupos: [...grupos].reverse(), aliases: [...aliases].reverse() },
    client.version,
    'c',
  );
  assert.deepEqual(result, { unchanged: true });
});

test('E1-TC-016 revisão: % de imposto comparado sem ponto flutuante; extra em branco da tabela de divisão vale 0', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  const operador = env.as('operador');
  const fiscal = [{ emiteNf: true, pctImposto: '99,999999999999999', inicio: '2026-01' }];
  await env.passThrough(() => env.registry.createClient(operador, { nome: 'CLI-08', fiscal }, 'c'));
  assert.equal((await env.registryStore.findClientByShortName('CLI-08')).fiscal[0].pctImposto, '99.999999999999999');
  await env.passThrough(() =>
    env.parameters.proposeDistribution(
      operador,
      {
        chave: 'lixo.clientes',
        itens: [{ cliente: ids[0], percentual: '40', extras: { ajusteAdm: ' ' } }],
        inicio: '2026-01',
        justificativa: 'x',
      },
      'c',
    ),
  );
  assert.equal((await env.parameters.distributionAt('lixo.clientes', '2026-01'))[0].extras.ajusteAdm, '0');
});

test('E1-TC-003 achado B2: o "mês atual" é o de Brasília (31/10 às 23h30 ainda é outubro, embora em UTC já seja novembro)', () => {
  assert.equal(monthInSaoPaulo(new Date('2026-11-01T02:30:00.000Z')), '2026-10');
  assert.equal(monthInSaoPaulo(new Date('2026-11-01T03:00:00.000Z')), '2026-11');
});

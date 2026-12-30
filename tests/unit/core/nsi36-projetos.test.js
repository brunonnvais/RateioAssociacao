// NSI-36 (SIGA v39.48, PROJETOS/GEP): base do módulo de projetos (docs/planos/nsi36-projetos-gep.md, seção 2.3). Dados
// fictícios. A permissão é dada no teste como o ADMIN daria pela tela (nenhum perfil oficial a recebe, GEP-B2).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INITIAL_GRANTS } from '../../../src/server/core/access/seed.js';
import { MODULES } from '../../../src/server/core/access/catalog.js';
import { createProjetosService } from '../../../src/server/core/projetos/projetos-service.js';
import { createMemoryProjetosStore } from '../../../src/server/adapters/memory/memory-projetos-store.js';
import {
  AccessDeniedError,
  ConcurrencyError,
  NotFoundError,
  StateConflictError,
  ValidationError,
} from '../../../src/server/core/shared/errors.js';
import { createAccessWorld } from '../../helpers/access-world.js';
import { sequentialIds } from '../../helpers/synthetic.js';

async function setup() {
  const world = await createAccessWorld();
  // Como o ADMIN faria pela tela (perfil alterado, com aprovação): o OPERADOR cria e edita; a DIRETORIA só consulta.
  for (const action of ['view', 'create', 'edit']) {
    await world.store.addGrant({ profileId: world.profileIds.get('OPERADOR'), module: 'projetos', action });
  }

  await world.store.addGrant({ profileId: world.profileIds.get('DIRETORIA'), module: 'projetos', action: 'view' });
  let now = Date.parse('2026-12-16T12:00:00.000Z');
  const store = world.track(createMemoryProjetosStore());
  const projetos = createProjetosService({
    store,
    authorizer: world.authorizer,
    audit: world.audit,
    transaction: world.transaction,
    clock: () => new Date((now += 60_000)),
    newId: sequentialIds('prj'),
    settings: async () => ({ pesos: [5, 10, 15, 50, 10, 5, 5], diasSemAtualizar: '15', janela: '7', assinatura: null }),
  });
  return { world, projetos, store, operador: world.identity('operador'), diretoria: world.identity('diretoria') };
}

test('NSI36-01 catálogo: módulo "projetos" com ver, criar e editar; nenhum perfil oficial recebe a permissão (aguardando Pedro)', () => {
  assert.deepEqual([...MODULES.projetos.actions], ['view', 'create', 'edit']);
  assert.equal(
    INITIAL_GRANTS.some((grant) => grant.module === 'projetos'),
    false,
  );
});

test('NSI36-02 criar: nome obrigatório (espaços juntados), limites de tamanho, descrição opcional; vai para a trilha', async () => {
  const { projetos, operador, world } = await setup();
  await assert.rejects(projetos.create(operador, { nome: '   ' }, 'c'), (e) => e instanceof ValidationError && e.details.field === 'nome');
  await assert.rejects(
    projetos.create(operador, { nome: 'x'.repeat(121) }, 'c'),
    (e) => e instanceof ValidationError && e.details.field === 'nome',
  );
  await assert.rejects(
    projetos.create(operador, { nome: 'Ok', descricao: 'd'.repeat(4001) }, 'c'),
    (e) => e instanceof ValidationError && e.details.field === 'descricao',
  );
  await assert.rejects(
    projetos.create(operador, { nome: 'Ok', descricao: 5 }, 'c'),
    (e) => e instanceof ValidationError && e.details.field === 'descricao',
  );

  const criado = await projetos.create(operador, { nome: '  Projeto   fictício  A ', descricao: '  ' }, 'corr-1');
  assert.equal(criado.nome, 'Projeto fictício A');
  assert.equal(criado.descricao, null);
  assert.equal(criado.situacao, 'ATIVO');
  assert.equal(criado.versao, 1);
  assert.equal(criado.criadoPor, 'u-operador');

  const itens = await world.audit.list({ entityType: 'projeto', entityId: criado.id });
  assert.equal(itens.length, 1);
  assert.equal(itens[0].operation, 'create');
  assert.deepEqual(itens[0].after, {
    Código: 'GEP-001',
    Nome: 'Projeto fictício A',
    Prioridade: 'Média',
    'Orçamento previsto': 'R$ 0,00',
    'Orçamento realizado': 'R$ 0,00',
    Situação: 'Ativo',
  });
});

test('NSI36-03 permissões no servidor: sem "criar" ou "editar" recusa; sem "ver" não lista; quem não tem o módulo não vê nada', async () => {
  const { projetos, operador, diretoria, world } = await setup();
  const criado = await projetos.create(operador, { nome: 'Projeto fictício B' }, 'c');
  await assert.rejects(projetos.create(diretoria, { nome: 'X' }, 'c'), AccessDeniedError);
  await assert.rejects(projetos.update(diretoria, criado.id, { nome: 'Y', versao: 1 }, 'c'), AccessDeniedError);
  await assert.rejects(
    projetos.archive(diretoria, criado.id, { justificativa: 'Justificativa válida', versao: 1 }, 'c'),
    AccessDeniedError,
  );
  const lista = await projetos.list(diretoria);
  assert.equal(lista.itens.length, 1);
  assert.equal(lista.podeCriar, false);
  assert.equal((await projetos.get(diretoria, criado.id)).podeEditar, false);
  // Perfis oficiais sem a permissão (aguardando Pedro): nem ver.
  for (const key of ['admin', 'aprovador', 'financeiro']) {
    await assert.rejects(projetos.list(world.identity(key)), AccessDeniedError);
    await assert.rejects(projetos.get(world.identity(key), criado.id), AccessDeniedError);
  }
});

test('NSI36-04 editar: versão lida (concorrência), sem mudança não grava, trilha com o antes e o depois', async () => {
  const { projetos, operador, world } = await setup();
  const criado = await projetos.create(operador, { nome: 'Projeto fictício C', descricao: 'Primeira' }, 'c');
  await assert.rejects(
    projetos.update(operador, criado.id, { nome: 'C2' }, 'c'),
    (e) => e instanceof ValidationError && e.details.field === 'versao',
  );
  await assert.rejects(projetos.update(operador, 'nao-existe', { nome: 'C2', versao: 1 }, 'c'), NotFoundError);
  assert.equal(
    (await projetos.update(operador, criado.id, { nome: 'Projeto fictício C', descricao: 'Primeira', versao: 1 }, 'c')).unchanged,
    true,
  );

  const { projeto } = await projetos.update(operador, criado.id, { nome: 'Projeto fictício C2', descricao: 'Segunda', versao: 1 }, 'c');
  assert.equal(projeto.versao, 2);
  await assert.rejects(projetos.update(operador, criado.id, { nome: 'Outro', versao: 1 }, 'c'), ConcurrencyError);

  const update = (await world.audit.list({ entityType: 'projeto', entityId: criado.id })).find((item) => item.operation === 'update');
  assert.deepEqual(update.before, {
    Código: 'GEP-001',
    Prioridade: 'Média',
    'Orçamento previsto': 'R$ 0,00',
    'Orçamento realizado': 'R$ 0,00',
    Nome: 'Projeto fictício C',
    Descrição: 'Primeira',
    Situação: 'Ativo',
  });
  assert.deepEqual(update.after, {
    Código: 'GEP-001',
    Prioridade: 'Média',
    'Orçamento previsto': 'R$ 0,00',
    'Orçamento realizado': 'R$ 0,00',
    Nome: 'Projeto fictício C2',
    Descrição: 'Segunda',
    Situação: 'Ativo',
  });
});

test('NSI36-05 arquivar e reativar: justificativa de 10 a 500, nada apagado, arquivado não se edita, filtro da lista', async () => {
  const { projetos, operador } = await setup();
  const a = await projetos.create(operador, { nome: 'Projeto fictício D' }, 'c');
  await projetos.create(operador, { nome: 'Projeto fictício E' }, 'c');
  await assert.rejects(
    projetos.archive(operador, a.id, { justificativa: 'curta', versao: 1 }, 'c'),
    (e) => e instanceof ValidationError && e.details.field === 'justificativa',
  );
  const arquivado = await projetos.archive(operador, a.id, { justificativa: 'Encerrado no teste fictício', versao: 1 }, 'c');
  assert.equal(arquivado.situacao, 'ARQUIVADO');
  assert.equal(arquivado.motivoSituacao, 'Encerrado no teste fictício');
  await assert.rejects(projetos.archive(operador, a.id, { justificativa: 'De novo, no teste', versao: 2 }, 'c'), StateConflictError);
  await assert.rejects(projetos.update(operador, a.id, { nome: 'Mudar', versao: 2 }, 'c'), StateConflictError);

  assert.deepEqual(
    (await projetos.list(operador)).itens.map((x) => x.projeto.nome),
    ['Projeto fictício E'],
  );
  assert.deepEqual(
    (await projetos.list(operador, { situacao: 'ARQUIVADO' })).itens.map((x) => x.projeto.nome),
    ['Projeto fictício D'],
  );
  assert.equal((await projetos.list(operador, { situacao: 'TODOS' })).itens.length, 2);
  assert.deepEqual(
    (await projetos.list(operador, { situacao: 'TODOS', busca: 'FICTÍCIO e' })).itens.map((x) => x.projeto.nome),
    ['Projeto fictício E'],
  );
  await assert.rejects(projetos.list(operador, { situacao: 'OUTRA' }), ValidationError);

  const reativado = await projetos.reactivate(operador, a.id, { justificativa: 'Voltou no teste fictício', versao: 2 }, 'c');
  assert.equal(reativado.situacao, 'ATIVO');
  assert.equal(reativado.versao, 3);
  await assert.rejects(projetos.reactivate(operador, a.id, { justificativa: 'Já está ativo agora', versao: 3 }, 'c'), StateConflictError);
  assert.equal((await projetos.update(operador, a.id, { nome: 'Projeto fictício D2', versao: 3 }, 'c')).projeto.versao, 4);
});

test('NSI36-06 falha depois de gravar desfaz o projeto e a trilha (mesma transação)', async () => {
  const { world, store, operador } = await setup();
  const falha = createProjetosService({
    store,
    authorizer: world.authorizer,
    audit: {
      record: async () => {
        throw new Error('falha simulada da trilha');
      },
    },
    transaction: world.transaction,
    clock: () => new Date('2026-12-16T12:00:00.000Z'),
    newId: () => 'prj-falha',
  });
  await assert.rejects(falha.create(operador, { nome: 'Projeto fictício F' }, 'c'), /falha simulada/);
  assert.deepEqual(await store.list(), []);
});

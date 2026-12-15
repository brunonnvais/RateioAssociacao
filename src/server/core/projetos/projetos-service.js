// NSI-36 (SIGA v39.48, PROJETOS/GEP): base do módulo de projetos (docs/planos/nsi36-projetos-gep.md, seção 2.3).
// Só o que não depende do Pedro: nome, descrição e situação (ativo/arquivado). Regras do Pulso, não do SIGA (não há HTML da
// v39.48): permissão no servidor (GEP-B1), nada apagado — arquivar e reativar com justificativa (GEP-B3), trilha na mesma
// transação (GEP-B4), versão lida (GEP-B5), sem fila de aprovação por enquanto (GEP-B6, aguardando Pedro), arquivado não se
// edita (GEP-B7). O nome não é único (GEP-B8, aguardando Pedro).
import { ConcurrencyError, NotFoundError, StateConflictError, ValidationError } from '../shared/errors.js';

export const PROJETO_SITUACOES = Object.freeze({ ATIVO: 'Ativo', ARQUIVADO: 'Arquivado' });
export const PROJETO_LIMITES = Object.freeze({ nome: 120, descricao: 4000, motivoMin: 10, motivoMax: 500 });
const FILTROS = Object.freeze(['ATIVO', 'ARQUIVADO', 'TODOS']);
const MODULE = 'projetos';
const ENTITY = 'projeto';

const text = (raw) => (typeof raw === 'string' ? raw.normalize('NFC').trim() : '');

function parseNome(raw) {
  const nome = text(raw).replace(/\s+/g, ' ');
  if (!nome) throw new ValidationError('required', 'Informe o nome do projeto.', { field: 'nome' });
  if (nome.length > PROJETO_LIMITES.nome) {
    throw new ValidationError('too-long', `Nome com até ${PROJETO_LIMITES.nome} caracteres.`, { field: 'nome' });
  }

  return nome;
}

function parseDescricao(raw) {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') {
    throw new ValidationError('invalid-text', 'Descrição inválida.', { field: 'descricao' });
  }

  const descricao = text(raw);
  if (descricao.length > PROJETO_LIMITES.descricao) {
    throw new ValidationError('too-long', `Descrição com até ${PROJETO_LIMITES.descricao} caracteres.`, { field: 'descricao' });
  }

  return descricao || null;
}

function parseMotivo(raw) {
  const motivo = text(raw);
  if (motivo.length < PROJETO_LIMITES.motivoMin || motivo.length > PROJETO_LIMITES.motivoMax) {
    throw new ValidationError(
      'invalid-reason',
      `Justificativa com ${PROJETO_LIMITES.motivoMin} a ${PROJETO_LIMITES.motivoMax} caracteres.`,
      { field: 'justificativa' },
    );
  }

  return motivo;
}

function assertVersion(version) {
  if (!Number.isInteger(version) || version < 1) {
    throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
  }
}

/** O que vai para a trilha (rótulos em português, como as outras telas de histórico). */
const view = (projeto) => ({
  Nome: projeto.nome,
  Descrição: projeto.descricao ?? '',
  Situação: PROJETO_SITUACOES[projeto.situacao],
  ...(projeto.motivoSituacao ? { Justificativa: projeto.motivoSituacao } : {}),
});

/**
 * @param {{ store: { list(): Promise<object[]>, get(id: string): Promise<object|null>, create(p: object): Promise<void>,
 *                    update(p: object, expectedVersion: number): Promise<void> },
 *           authorizer: object, audit: object, transaction?: Function, clock: () => Date, newId: () => string }} deps
 */
export function createProjetosService({ store, authorizer, audit, transaction = (work) => work(), clock, newId }) {
  const record = (identity, operation, before, after, id, correlationId) =>
    audit.record({
      actorUserId: identity.userId,
      operation,
      entityType: ENTITY,
      entityId: id,
      before: before ? view(before) : null,
      after: view(after),
      correlationId,
      context: { actorLogin: identity.login },
    });

  const stamp = (identity) => ({ atualizadoEm: clock().toISOString(), atualizadoPor: identity.userId });

  async function load(id) {
    const projeto = typeof id === 'string' && id ? await store.get(id) : null;
    if (!projeto) throw new NotFoundError();
    return projeto;
  }

  /** Lê de novo dentro da transação e confere a versão (GEP-B5). */
  async function current(id, version) {
    const projeto = await load(id);
    if (projeto.versao !== version) throw new ConcurrencyError();
    return projeto;
  }

  async function changeSituation(identity, id, input, correlationId, { from, to }) {
    await authorizer.ensure(identity, MODULE, 'edit');
    assertVersion(input?.versao);
    const motivo = parseMotivo(input?.justificativa);
    return transaction(async () => {
      const before = await current(id, input.versao);
      if (before.situacao !== from) {
        throw new StateConflictError(
          'invalid-state',
          to === 'ARQUIVADO' ? 'O projeto já está arquivado.' : 'O projeto não está arquivado.',
        );
      }

      const after = { ...before, situacao: to, motivoSituacao: motivo, versao: before.versao + 1, ...stamp(identity) };
      await store.update(after, before.versao);
      await record(identity, 'update', before, after, id, correlationId);
      return after;
    });
  }

  return Object.freeze({
    /** Lista (mais recentes primeiro), com o filtro de situação e a busca pelo nome; e o que quem pede pode fazer. */
    async list(identity, { situacao = 'ATIVO', busca = '' } = {}) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (!FILTROS.includes(situacao)) throw new ValidationError('invalid-filter', 'Filtro de situação inválido.', { field: 'situacao' });
      const termo = text(busca).toLocaleLowerCase('pt-BR');
      if (termo.length > PROJETO_LIMITES.nome) throw new ValidationError('too-long', 'Busca longa demais.', { field: 'busca' });
      const itens = (await store.list())
        .filter((p) => situacao === 'TODOS' || p.situacao === situacao)
        .filter((p) => !termo || p.nome.toLocaleLowerCase('pt-BR').includes(termo))
        .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm) || a.id.localeCompare(b.id));
      return { itens, podeCriar: await authorizer.can(identity, MODULE, 'create') };
    },

    /** Um projeto e o que quem pede pode fazer com ele. */
    async get(identity, id) {
      await authorizer.ensure(identity, MODULE, 'view');
      const projeto = await load(id);
      return { projeto, podeEditar: await authorizer.can(identity, MODULE, 'edit') };
    },

    async create(identity, input, correlationId) {
      await authorizer.ensure(identity, MODULE, 'create');
      const nome = parseNome(input?.nome);
      const descricao = parseDescricao(input?.descricao);
      const now = clock().toISOString();
      const projeto = {
        id: newId(),
        nome,
        descricao,
        situacao: 'ATIVO',
        motivoSituacao: null,
        versao: 1,
        criadoEm: now,
        criadoPor: identity.userId,
        atualizadoEm: now,
        atualizadoPor: identity.userId,
      };
      return transaction(async () => {
        await store.create(projeto);
        await record(identity, 'create', null, projeto, projeto.id, correlationId);
        return projeto;
      });
    },

    /** Nome e descrição, com a versão lida. Sem mudança → { unchanged: true }. Arquivado não se edita (GEP-B7). */
    async update(identity, id, input, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      assertVersion(input?.versao);
      const nome = parseNome(input?.nome);
      const descricao = parseDescricao(input?.descricao);
      return transaction(async () => {
        const before = await current(id, input.versao);
        if (before.situacao !== 'ATIVO') {
          throw new StateConflictError('archived', 'Projeto arquivado não é alterado. Reative antes.');
        }

        if (before.nome === nome && (before.descricao ?? null) === descricao) return { unchanged: true, projeto: before };
        const after = { ...before, nome, descricao, versao: before.versao + 1, ...stamp(identity) };
        await store.update(after, before.versao);
        await record(identity, 'update', before, after, id, correlationId);
        return { projeto: after };
      });
    },

    /** Arquivar (nada é apagado), com justificativa (GEP-B3). */
    archive: (identity, id, input, correlationId) =>
      changeSituation(identity, id, input, correlationId, { from: 'ATIVO', to: 'ARQUIVADO' }),

    /** Reativar um arquivado, com justificativa (GEP-B3). */
    reactivate: (identity, id, input, correlationId) =>
      changeSituation(identity, id, input, correlationId, { from: 'ARQUIVADO', to: 'ATIVO' }),

    /** Existe? (histórico; sem identidade: quem chama já autorizou). */
    async exists(id) {
      return typeof id === 'string' && id !== '' && (await store.get(id)) !== null;
    },
  });
}

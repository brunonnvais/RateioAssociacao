// Cadastros do G3 (docs/planos/e2-energia-g3.md, seção 3; DA-07, DA-13): linhas do espelho da fatura ENEL, categorias de
// custo e relógios internos. Toda gravação vira pedido (aprovação de cadastro, DA-41) e vai para a trilha. O cálculo lê o
// PAPEL de cada item (setup-catalog.js), por isso os papéis são únicos entre os itens ativos e as categorias com papel
// respeitam o "entra em A" do SIGA. Os valores (R$, kWh, leituras) são do mês, não daqui.
import { randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { NotFoundError, ValidationError } from '../shared/errors.js';
import { PARAMETER_DEFINITIONS } from '../parameters/definitions.js';
import { COST_ROLES, LINE_ROLES, LINE_UNITS, METER_TARGETS, METER_UNITS, SETUP_KINDS } from './setup-catalog.js';

const MODULE = 'g3-setup';
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'cadastro' })] });
const RATEIO = 'G3';

/** Tabelas de divisão do G3 que um relógio pode usar (ex.: g3.vestiario). */
export const METER_DISTRIBUTIONS = Object.freeze(
  PARAMETER_DEFINITIONS.filter((d) => d.kind === 'distribuicao' && d.rateio === RATEIO).map((d) => ({ valor: d.key, rotulo: d.label })),
);

const KIND_LABELS = Object.freeze({ linha: 'Linha do espelho ENEL', categoria: 'Categoria de custo', relogio: 'Relógio' });
const text = (value) => (typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '');
const fold = (value) => text(value).toLocaleUpperCase('pt-BR');

function readOrder(value) {
  const raw = typeof value === 'number' ? String(value) : text(value);
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1) {
    throw new ValidationError('invalid-order', 'Ordem: um número inteiro de 1 a 999.', { field: 'ordem' });
  }

  return Number(raw);
}

/**
 * @param {{ store: object, clients: { getClient(id: string): Promise<object|null> }, authorizer: object, gate: object,
 *           audit: object, transaction?: Function, newId?: () => string }} deps
 */
export function createG3SetupService({ store, clients, authorizer, gate, audit, transaction = (work) => work(), newId = randomUUID }) {
  const write = (identity, change, persist) =>
    applyChange(
      { gate, audit, transaction },
      { actorUserId: identity.userId, actorLogin: identity.login, module: MODULE, ...change },
      persist,
    );

  /** Entrada da tela/API → registro canônico validado (sem id nem versão). */
  async function normalize(kind, input, id) {
    const nome = text(input?.nome);
    if (nome === '' || nome.length > 80)
      throw new ValidationError('invalid-name', 'Informe o nome (até 80 caracteres).', { field: 'nome' });
    const base = { nome, ordem: readOrder(input?.ordem), ativo: input?.ativo !== false };
    const others = (await store.list(kind)).filter((item) => item.id !== id);
    if (others.some((item) => fold(item.nome) === fold(nome))) {
      throw new ValidationError('duplicate-name', `Já existe ${KIND_LABELS[kind].toLowerCase()} com este nome.`, { field: 'nome' });
    }

    /** Papel único entre os itens ativos (o cálculo precisa achar um só). */
    const uniqueRole = (papel, labels) => {
      if (papel === null) return;
      if (!Object.hasOwn(labels, papel)) throw new ValidationError('invalid-role', 'Escolha um papel da lista.', { field: 'papel' });
      const taken = base.ativo && others.find((item) => item.ativo && item.papel === papel);
      if (taken) {
        throw new ValidationError('duplicate-role', `"${taken.nome}" já tem este papel: só um item ativo pode tê-lo.`, { field: 'papel' });
      }
    };

    if (kind === 'linha') {
      const unidade = typeof input?.unidade === 'string' ? input.unidade : '';
      if (!Object.hasOwn(LINE_UNITS, unidade)) throw new ValidationError('invalid-unit', 'Escolha a unidade.', { field: 'unidade' });
      const papel = input?.papel || null;
      uniqueRole(papel, LINE_ROLES);
      if ((papel === 'KWH_PONTA' || papel === 'KWH_FORA_PONTA') && unidade !== 'kWh') {
        throw new ValidationError('invalid-unit', 'Linha de kWh da tarifa precisa ter a unidade kWh.', { field: 'unidade' });
      }

      return { ...base, unidade, papel };
    }

    if (kind === 'categoria') {
      const entraEmA = input?.entraEmA === true;
      const papel = input?.papel || null;
      uniqueRole(papel, COST_ROLES);
      if (papel && COST_ROLES[papel].inA !== entraEmA) {
        throw new ValidationError(
          'role-outside-a',
          COST_ROLES[papel].inA
            ? 'Esta categoria entra em A no cálculo do G3 (como no SIGA): marque "entra em A".'
            : 'Esta categoria soma ao custo por fora de A no cálculo do G3 (como no SIGA): desmarque "entra em A".',
          { field: 'entraEmA' },
        );
      }

      return { ...base, rateio: RATEIO, entraEmA, papel };
    }

    const unidade = input?.unidade;
    if (!Object.hasOwn(METER_UNITS, unidade ?? '')) throw new ValidationError('invalid-unit', 'Escolha a unidade.', { field: 'unidade' });
    const destino = input?.destino;
    if (!Object.hasOwn(METER_TARGETS, destino ?? ''))
      throw new ValidationError('invalid-target', 'Escolha o destino.', { field: 'destino' });
    let clienteId = null;
    let distribuicao = null;
    if (destino === 'CLIENTE') {
      clienteId = typeof input?.cliente === 'string' ? input.cliente : '';
      if (!(await clients.getClient(clienteId))) throw new ValidationError('invalid-client', 'Escolha o cliente.', { field: 'cliente' });
    } else if (destino === 'DISTRIBUICAO') {
      distribuicao = input?.distribuicao;
      if (!METER_DISTRIBUTIONS.some((d) => d.valor === distribuicao)) {
        throw new ValidationError('invalid-distribution', 'Escolha a tabela de divisão.', { field: 'distribuicao' });
      }
    }

    return { ...base, unidade, destino, clienteId, distribuicao };
  }

  /** Snapshot para a trilha e o pedido (rótulos em português, sem id). */
  async function snapshot(kind, item) {
    if (!item) return null;
    const common = { Nome: item.nome, Ordem: String(item.ordem), Situação: item.ativo ? 'Ativo' : 'Inativo' };
    if (kind === 'linha') return { ...common, Unidade: LINE_UNITS[item.unidade], Papel: item.papel ? LINE_ROLES[item.papel] : '—' };
    if (kind === 'categoria') {
      return { ...common, 'Entra em A': item.entraEmA ? 'Sim' : 'Não', Papel: item.papel ? COST_ROLES[item.papel].label : '—' };
    }

    const target =
      item.destino === 'CLIENTE'
        ? `Cliente ${(await clients.getClient(item.clienteId))?.shortName ?? '(cliente removido)'}`
        : item.destino === 'DISTRIBUICAO'
          ? (METER_DISTRIBUTIONS.find((d) => d.valor === item.distribuicao)?.rotulo ?? item.distribuicao)
          : METER_TARGETS.NAO_COBRADO;
    return { ...common, Unidade: METER_UNITS[item.unidade], Destino: target };
  }

  const kindOf = (type) => {
    const kind = SETUP_KINDS[type];
    if (!kind) throw new NotFoundError();
    return kind;
  };

  const service = Object.freeze({
    /** Os três cadastros, em ordem, com as opções dos formulários. */
    async list(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      const sorted = async (kind) => (await store.list(kind)).sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
      return {
        linhas: await sorted('linha'),
        categorias: (await sorted('categoria')).filter((c) => c.rateio === RATEIO),
        relogios: await sorted('relogio'),
        canEdit: await authorizer.can(identity, MODULE, 'edit'),
      };
    },

    /** Cria (sem id) ou altera (com id e a versão lida) um item: pedido na fila. */
    async save(identity, type, input, { id = null, version = null } = {}, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const kind = kindOf(type);
      const current = id ? await store.get(kind, id) : null;
      if (id && !current) throw new NotFoundError();
      const item = await normalize(kind, input, id);
      const [before, after] = [await snapshot(kind, current), await snapshot(kind, item)];
      if (current && JSON.stringify(before) === JSON.stringify(after)) return { unchanged: true };
      const newItemId = id ?? newId();
      return write(
        identity,
        {
          operation: current ? 'update' : 'create',
          entityType: `g3-${kind}`,
          entityId: current || approval ? newItemId : null,
          correlationId,
          approval,
          proposal: {
            label: `${KIND_LABELS[kind]}: ${item.nome}${current ? '' : ' (novo)'}`,
            lockKey: current ? `g3-${kind}:${id}` : `g3-${kind}-name:${fold(item.nome)}`,
            before,
            after,
            routing: ROUTING,
            replay: { action: 'save', args: { type, input, id, version } },
          },
        },
        async () => {
          const checked = await normalize(kind, input, id); // de novo na transação: nome e papel continuam livres
          await store.save(kind, { id: newItemId, ...checked, version: current ? version + 1 : 1 }, current ? version : null);
          return { before, after, result: { id: newItemId } };
        },
      );
    },

    /** Para o cálculo do G3 (sem identidade: o cálculo já autorizou). */
    async activeSetup() {
      const active = async (kind) => (await store.list(kind)).filter((item) => item.ativo);
      return {
        linhas: await active('linha'),
        categorias: (await active('categoria')).filter((c) => c.rateio === RATEIO),
        relogios: await active('relogio'),
      };
    },
  });
  return service;
}

/** Executor da fila: reaplica o cadastro aprovado como quem pediu. */
export const g3SetupExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  if (action === 'save') {
    return service.save(identity, args.type, args.input, { id: args.id, version: args.version }, request.correlationId, { approval });
  }

  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};

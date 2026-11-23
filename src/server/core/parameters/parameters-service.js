// Parâmetros e distribuições com vigência (plano 2.3; DA-31, DA-43, DA-44). Uma vigência nova SEMPRE vai para a fila e,
// aprovada, fecha a anterior no mês de antes (sem buraco nem sobreposição). Não muda o que vale numa competência FECHADA:
// a vigência nova só começa depois do último mês fechado do rateio. Os cálculos (E2–E5) leem valueAt/distributionAt.
import { randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { NotFoundError, PendingChangeExistsError, StateConflictError, ValidationError } from '../shared/errors.js';
import { covers, isMonth, monthInSaoPaulo, monthLabel, previousMonth } from '../shared/vigencia.js';
import { RATEIO_KEYS, rateioLabel } from '../shared/rateios.js';
import { add, compare, fromDecimal, ratio, sum, toFixed } from '../money/rational.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';

/** Campo extra em branco (linha nova da tabela) vale 0, como o campo ausente. */
const blankAsZero = (value) => (value === undefined || value === null || (typeof value === 'string' && value.trim() === '') ? '0' : value);
import { DEFINITION_BY_KEY, PARAMETER_DEFINITIONS } from './definitions.js';

const MODULE = 'parameters';
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'parametros' })] });
const MAX_TEXT = 120;
/** E9.5: alterações num pedido em lote (o catálogo tem ~60 parâmetros; mais que isso é engano). */
export const MAX_BATCH = 100;
const HUNDRED = ratio(100n);

const requireDefinition = (key) => {
  const definition = typeof key === 'string' ? DEFINITION_BY_KEY.get(key) : null;
  if (!definition) throw new NotFoundError();
  return definition;
};

const justification = (value) => {
  const text = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (text === '')
    throw new ValidationError('justification-required', 'Informe a justificativa da nova vigência.', { field: 'justificativa' });
  if (text.length > 500) throw new ValidationError('too-long', 'A justificativa pode ter até 500 caracteres.', { field: 'justificativa' });
  return text;
};

/** Número na faixa da definição (comparação exata). */
function assertRange(definition, canonical, field, label) {
  const valueR = fromDecimal(canonical);
  if (definition.min !== undefined && compare(valueR, fromDecimal(definition.min)) < 0) {
    throw new ValidationError('out-of-range', `${label}: o mínimo é ${formatarNumeroPtBr(definition.min)}.`, { field });
  }

  if (definition.max !== undefined && compare(valueR, fromDecimal(definition.max)) > 0) {
    throw new ValidationError('out-of-range', `${label}: o máximo é ${formatarNumeroPtBr(definition.max)}.`, { field });
  }
}

const NUMERIC = new Set(['percentual', 'reais', 'decimal', 'inteiro']);

/** DA-48: vigência cancelada não vale para nada (cálculo, lista, próxima vigência); só aparece no detalhe e na trilha. */
const VIGENTE = 'VIGENTE';
const CANCELADA = 'CANCELADA';
const active = (rows) => rows.filter((row) => (row.situacao ?? VIGENTE) === VIGENTE);

const cancelReason = (value) => {
  const text = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (text === '')
    throw new ValidationError('justification-required', 'Informe a justificativa do cancelamento.', { field: 'justificativa' });
  if (text.length > 500) throw new ValidationError('too-long', 'A justificativa pode ter até 500 caracteres.', { field: 'justificativa' });
  return text;
};

/**
 * @param {{ store: object, clients: { getClient(id: string): Promise<object|null>, listClients(): Promise<object[]> },
 *           competences: { closedFrom(month: string, rateios: string[]): Promise<string|null> },
 *           authorizer: object, gate: object, audit: object, transaction?: Function, newId?: () => string, clock?: () => Date }} deps
 *   competences.closedFrom: o primeiro mês ≥ month com algum dos rateios FECHADO, ou null.
 */
export function createParametersService({
  store,
  clients,
  competences,
  authorizer,
  gate,
  audit,
  transaction = (work) => work(),
  newId = randomUUID,
  clock = () => new Date(),
  // E9.5 (revisão, M1): o pedido pendente da fila com essa trava (a composição liga à fila; sem ela, nenhum).
  pendingByLock = async () => null,
}) {
  const write = (identity, change, persist) =>
    applyChange(
      { gate, audit, transaction },
      { actorUserId: identity.userId, actorLogin: identity.login, module: MODULE, ...change },
      persist,
    );

  const BATCH_LOCK = 'parameter-batch';
  /** Itens (chaves) do lote pendente, se houver. */
  const pendingBatch = async () => {
    const pending = await pendingByLock(BATCH_LOCK);
    return pending ? { id: pending.id, keys: new Set((pending.payload?.replay?.args?.input?.itens ?? []).map((i) => i.chave)) } : null;
  };

  /**
   * E9.5 (revisão, M1): um parâmetro que está num lote pendente não recebe outro pedido (vigência ou cancelamento) até a
   * decisão do lote — e vice-versa (proposeBatch confere as travas de cada item). Assim o "de" que o aprovador vê não
   * muda por baixo e nenhum pedido fica preso. Só no envio: ao aplicar um pedido aprovado (approval), não se confere.
   */
  async function assertNotInPendingBatch(key, approval) {
    if (approval) return;
    const batch = await pendingBatch();
    if (batch?.keys.has(key)) throw new PendingChangeExistsError(batch.id);
  }

  /**
   * As conferências de uma vigência nova de VALOR (a tela de um parâmetro e o lote da E9.5 usam as mesmas): o parâmetro, o
   * cliente (por cliente), o valor na faixa e o mês de início. Devolve o "de → para" para o pedido.
   */
  async function checkValue(input) {
    const definition = requireDefinition(input?.chave);
    if (definition.kind !== 'valor') throw new ValidationError('wrong-kind', 'Este parâmetro é uma tabela de divisão.', { field: 'chave' });
    let clientId = null;
    if (definition.escopo === 'por-cliente') {
      clientId = typeof input?.cliente === 'string' ? input.cliente : '';
      if (!(await clients.getClient(clientId))) throw new ValidationError('invalid-client', 'Escolha o cliente.', { field: 'cliente' });
    }

    const valor = await parseValue(definition, input?.valor);
    const scope = active(await store.listValues(definition.key)).filter((v) => (v.clienteId ?? null) === clientId);
    const latest = latestOf(scope);
    await assertStart(definition, input?.inicio, latest);
    const start = input.inicio;
    const clientName = clientId ? (await clients.getClient(clientId)).shortName : null;
    const subject = `${definition.label}${clientName ? ` — ${clientName}` : ''}`;
    return {
      definition,
      clientId,
      valor,
      start,
      subject,
      beforeText: latest ? `${await display(definition, latest.valor)} (desde ${monthLabel(latest.inicio)})` : null,
      afterText: `${await display(definition, valor)} (desde ${monthLabel(start)})`,
    };
  }

  /** Valor digitado (texto pt-BR, opção ou cliente) → valor canônico guardado. */
  async function parseValue(definition, raw) {
    if (NUMERIC.has(definition.tipo)) {
      const parsed = lerNumeroPtBr(raw, {
        tipo: definition.tipo === 'decimal' ? 'decimal' : definition.tipo,
        casas: definition.casas,
        negativo: definition.min === undefined || definition.min.startsWith('-'),
      });
      if (!parsed.ok) throw new ValidationError('invalid-value', `${definition.label}: ${parsed.erro}`, { field: 'valor' });
      assertRange(definition, parsed.valor, 'valor', definition.label);
      return parsed.valor;
    }

    if (definition.tipo === 'opcao') {
      if (typeof raw !== 'string' || !Object.hasOwn(definition.opcoes, raw)) {
        throw new ValidationError('invalid-option', `${definition.label}: escolha uma das opções.`, { field: 'valor' });
      }

      return raw;
    }

    if (definition.tipo === 'cliente') {
      if (typeof raw !== 'string' || !(await clients.getClient(raw))) {
        throw new ValidationError('invalid-client', `${definition.label}: escolha um cliente cadastrado.`, { field: 'valor' });
      }

      return raw;
    }

    const text = typeof raw === 'string' ? raw.normalize('NFC').trim() : '';
    if (text === '' || text.length > MAX_TEXT) {
      throw new ValidationError('invalid-value', `${definition.label}: informe o texto (até ${MAX_TEXT} caracteres).`, { field: 'valor' });
    }

    return text;
  }

  /** Valor canônico → texto da tela/trilha ("33,05%", "R$ 1.172.958,20", nome do cliente). */
  async function display(definition, valueText) {
    if (valueText === null || valueText === undefined) return '—';
    if (definition.tipo === 'percentual') return `${formatarNumeroPtBr(valueText)}%`;
    if (definition.tipo === 'reais') return `R$ ${formatarNumeroPtBr(valueText, { casas: 2 })}`;
    if (definition.tipo === 'decimal' || definition.tipo === 'inteiro') {
      return `${formatarNumeroPtBr(valueText)}${definition.unidade ? ` ${definition.unidade}` : ''}`;
    }

    if (definition.tipo === 'opcao') return definition.opcoes[valueText] ?? valueText;
    if (definition.tipo === 'cliente') return (await clients.getClient(valueText))?.shortName ?? '(cliente removido)';
    return valueText;
  }

  /**
   * Início válido para uma vigência nova: mês AAAA-MM, depois do início da última vigência da mesma chave/cliente e depois do
   * último mês FECHADO do(s) rateio(s) da definição (o que vale num mês fechado não muda).
   */
  async function assertStart(definition, start, latest) {
    if (!isMonth(start)) throw new ValidationError('invalid-month', 'Informe o mês de início (AAAA-MM).', { field: 'inicio' });
    if (latest && start <= latest.inicio) {
      throw new ValidationError(
        'start-before-latest',
        `A nova vigência precisa começar depois de ${monthLabel(latest.inicio)} (início da vigência atual).`,
        { field: 'inicio' },
      );
    }

    const rateios = definition.rateio === 'TODOS' ? RATEIO_KEYS : [definition.rateio];
    const closed = await competences.closedFrom(start, rateios);
    if (closed) {
      throw new ValidationError(
        'closed-month',
        `A competência ${monthLabel(closed)} já está fechada: a nova vigência só pode começar depois dela. Para corrigir aquele mês, use um ajuste no mês seguinte, com a referência a ele (DA-69).`,
        { field: 'inicio' },
      );
    }
  }

  const latestOf = (periods) => [...periods].sort((a, b) => b.inicio.localeCompare(a.inicio))[0] ?? null;

  async function itemsDisplay(definition, items) {
    const parts = [];
    for (const item of items) {
      const name = (await clients.getClient(item.clienteId))?.shortName ?? '(cliente removido)';
      const extras = definition.extras.map((extra) => `${extra.label} ${formatarNumeroPtBr(item.extras?.[extra.key] ?? '0')}`).join(', ');
      parts.push(`${name}: ${formatarNumeroPtBr(item.percentual)}%${extras ? ` (${extras})` : ''}`);
    }

    return parts.join('; ') || '—';
  }

  /** DA-48: o primeiro mês FECHADO dentro do período da vigência (ela já foi usada e é imutável), ou null. */
  async function usedInClosedMonth(definition, period) {
    const rateios = definition.rateio === 'TODOS' ? RATEIO_KEYS : [definition.rateio];
    const closed = await competences.closedFrom(period.inicio, rateios);
    return closed && (period.fim === null || period.fim === undefined || closed <= period.fim) ? closed : null;
  }

  async function assertCancelable(definition, period) {
    if ((period.situacao ?? VIGENTE) === CANCELADA) throw new StateConflictError('already-canceled', 'Esta vigência já foi cancelada.');
    const closed = await usedInClosedMonth(definition, period);
    if (closed) {
      throw new StateConflictError(
        'used-in-closed-month',
        `Esta vigência já valeu em ${monthLabel(closed)}, competência fechada: ela não muda mais. Para corrigir daqui para frente, lance uma nova vigência a partir do próximo mês aberto.`,
      );
    }
  }

  const service = Object.freeze({
    /** Catálogo com o que vale no mês (padrão: o mês atual). */
    async list(identity, month = monthInSaoPaulo(clock())) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      const values = active(await store.listValues());
      const tables = active(await store.listDistributions());
      const result = [];
      for (const definition of PARAMETER_DEFINITIONS) {
        const entry = { definition, rateioLabel: definition.rateio === 'TODOS' ? 'Todos' : rateioLabel(definition.rateio) };
        if (definition.kind === 'distribuicao') {
          const current = tables.find((t) => t.chave === definition.key && covers(t, month)) ?? null;
          entry.vigente = current
            ? { inicio: current.inicio, fim: current.fim, texto: await itemsDisplay(definition, current.itens) }
            : null;
        } else if (definition.escopo === 'por-cliente') {
          const current = values.filter((v) => v.chave === definition.key && covers(v, month));
          entry.vigente = current.length ? { porCliente: current.length } : null;
        } else {
          const current = values.find((v) => v.chave === definition.key && !v.clienteId && covers(v, month)) ?? null;
          entry.vigente = current
            ? { inicio: current.inicio, fim: current.fim, texto: await display(definition, current.valor), valor: current.valor }
            : null;
          // E9.5 (revisão, M4): a última vigência (pode ser futura) — é o "de" do pedido em lote e o ponto de partida da edição.
          const latest = latestOf(values.filter((v) => v.chave === definition.key && !v.clienteId));
          entry.ultima = latest ? { inicio: latest.inicio, texto: await display(definition, latest.valor), valor: latest.valor } : null;
        }

        result.push(entry);
      }

      // E9.3 (item 5 do Bruno, 19/11/2026): ao lado de um papel ("cliente dividido G2/G3", "cliente com contrato fixo"), o
      // cliente do cadastro que ocupa o papel no mês (o parâmetro do tipo cliente que define o papel).
      const byKey = new Map(result.map((entry) => [entry.definition.key, entry]));
      for (const entry of result) {
        const role = entry.definition.papel ? byKey.get(entry.definition.papel) : null;
        if (role) entry.papel = { rotulo: role.definition.label, cliente: role.vigente?.texto ?? null };
      }

      return { month, items: result, canEdit: await authorizer.can(identity, MODULE, 'edit') };
    },

    /** Uma chave com TODAS as vigências (por cliente, quando for o caso). */
    async get(identity, key) {
      await authorizer.ensure(identity, MODULE, 'view');
      const definition = requireDefinition(key);
      const canEdit = await authorizer.can(identity, MODULE, 'edit');
      if (definition.kind === 'distribuicao') {
        const tables = (await store.listDistributions(key)).sort((a, b) => b.inicio.localeCompare(a.inicio));
        const vigencias = [];
        for (const t of tables) {
          const itens = [];
          for (const item of t.itens) {
            itens.push({ ...item, cliente: (await clients.getClient(item.clienteId))?.shortName ?? '(cliente removido)' });
          }

          const total = sum(t.itens.map((item) => fromDecimal(item.percentual)));
          const podeCancelar = canEdit && (t.situacao ?? VIGENTE) === VIGENTE && !(await usedInClosedMonth(definition, t));
          vigencias.push({ ...t, itens, somaPercentual: total, podeCancelar });
        }

        return { definition, vigencias, canEdit };
      }

      const values = (await store.listValues(key)).sort((a, b) => b.inicio.localeCompare(a.inicio));
      const vigencias = [];
      for (const v of values) {
        vigencias.push({
          ...v,
          podeCancelar: canEdit && (v.situacao ?? VIGENTE) === VIGENTE && !(await usedInClosedMonth(definition, v)),
          texto: await display(definition, v.valor),
          cliente: v.clienteId ? ((await clients.getClient(v.clienteId))?.shortName ?? '(cliente removido)') : null,
        });
      }

      return { definition, vigencias, canEdit };
    },

    /** Nova vigência de um valor (global ou do cliente): pedido na fila (DA-31). */
    async proposeValue(identity, input, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      await assertNotInPendingBatch(input?.chave, approval);
      const { definition, clientId, valor, start, subject, beforeText, afterText } = await checkValue(input);
      const reason = justification(input?.justificativa);
      const before = beforeText ? { [subject]: beforeText } : null;
      const after = { [subject]: afterText, Justificativa: reason };
      const id = newId();
      return write(
        identity,
        {
          operation: 'create',
          entityType: 'parameter',
          entityId: `${definition.key}${clientId ? `:${clientId}` : ''}`,
          correlationId,
          approval,
          proposal: {
            label: `Nova vigência: ${subject}`,
            lockKey: `parameter:${definition.key}:${clientId ?? '-'}`,
            before,
            after,
            routing: ROUTING,
            replay: { action: 'proposeValue', args: { input } },
          },
        },
        async () => {
          const current = latestOf(active(await store.listValues(definition.key)).filter((v) => (v.clienteId ?? null) === clientId));
          await assertStart(definition, start, current); // de novo na transação (concorrência)
          if (current && (current.fim === null || current.fim >= start)) await store.closeValue(current.id, previousMonth(start));
          await store.insertValue({
            id,
            chave: definition.key,
            clienteId: clientId,
            valor,
            inicio: start,
            fim: null,
            justificativa: reason,
            criadoEm: clock().toISOString(),
            situacao: VIGENTE,
          });
          return { before, after, result: { id } };
        },
      );
    },

    /** Nova vigência de uma tabela de divisão (o conjunto inteiro): pedido na fila. */
    async proposeDistribution(identity, input, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const definition = requireDefinition(input?.chave);
      if (definition.kind !== 'distribuicao')
        throw new ValidationError('wrong-kind', 'Este parâmetro não é uma tabela de divisão.', { field: 'chave' });
      const raw = Array.isArray(input?.itens) ? input.itens : [];
      if (raw.length === 0) throw new ValidationError('empty-table', 'Informe pelo menos um cliente.', { field: 'itens' });
      const items = [];
      for (const [index, item] of raw.entries()) {
        const client = typeof item?.cliente === 'string' ? await clients.getClient(item.cliente) : null;
        if (!client) throw new ValidationError('invalid-client', `Linha ${index + 1}: escolha um cliente cadastrado.`, { field: 'itens' });
        if (items.some((other) => other.clienteId === client.id)) {
          throw new ValidationError('duplicate-client', `${client.shortName} aparece duas vezes.`, { field: 'itens' });
        }

        const pct = lerNumeroPtBr(item?.percentual, { tipo: 'percentual', negativo: false });
        if (!pct.ok) throw new ValidationError('invalid-percent', `${client.shortName}: ${pct.erro}`, { field: 'itens' });
        assertRange({ min: '0', max: '100' }, pct.valor, 'itens', client.shortName);
        const extras = {};
        for (const extra of definition.extras) {
          const parsed = lerNumeroPtBr(blankAsZero(item?.extras?.[extra.key]), { tipo: extra.tipo, negativo: true });
          if (!parsed.ok)
            throw new ValidationError('invalid-extra', `${client.shortName} — ${extra.label}: ${parsed.erro}`, { field: 'itens' });
          assertRange(extra, parsed.valor, 'itens', `${client.shortName} — ${extra.label}`);
          extras[extra.key] = parsed.valor;
        }

        items.push({ clienteId: client.id, percentual: pct.valor, extras, ordem: index });
      }

      if (definition.soma === 'soma-100') {
        const total = items.map((item) => fromDecimal(item.percentual)).reduce(add);
        if (compare(total, HUNDRED) !== 0) {
          throw new ValidationError(
            'sum-not-100',
            `A soma dos percentuais precisa ser exatamente 100% (está em ${formatarNumeroPtBr(toFixed(total, 6).replace(/\.?0+$/, ''))}%).`,
            { field: 'itens' },
          );
        }
      }

      const reason = justification(input?.justificativa);
      const latest = latestOf(active(await store.listDistributions(definition.key)));
      await assertStart(definition, input?.inicio, latest);
      const start = input.inicio;
      const before = latest
        ? { [definition.label]: `${await itemsDisplay(definition, latest.itens)} (desde ${monthLabel(latest.inicio)})` }
        : null;
      const after = { [definition.label]: `${await itemsDisplay(definition, items)} (desde ${monthLabel(start)})`, Justificativa: reason };
      const id = newId();
      return write(
        identity,
        {
          operation: 'create',
          entityType: 'parameter',
          entityId: definition.key,
          correlationId,
          approval,
          proposal: {
            label: `Nova vigência: ${definition.label}`,
            lockKey: `distribution:${definition.key}`,
            before,
            after,
            routing: ROUTING,
            replay: { action: 'proposeDistribution', args: { input } },
          },
        },
        async () => {
          const current = latestOf(active(await store.listDistributions(definition.key)));
          await assertStart(definition, start, current);
          if (current && (current.fim === null || current.fim >= start)) await store.closeDistribution(current.id, previousMonth(start));
          await store.insertDistribution({
            id,
            chave: definition.key,
            inicio: start,
            fim: null,
            justificativa: reason,
            criadoEm: clock().toISOString(),
            situacao: VIGENTE,
            itens: items.map((item) => ({ ...item, id: newId() })),
          });
          return { before, after, result: { id } };
        },
      );
    },

    /**
     * DA-48: cancelar uma vigência ainda não usada por nenhum mês fechado (pela fila, com justificativa). Nada é apagado: a
     * vigência fica "cancelada" e a anterior volta a cobrir o período dela. Usada em mês fechado: imutável (409).
     */
    async cancelVigencia(identity, input, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      await assertNotInPendingBatch(input?.chave, approval);
      const definition = requireDefinition(input?.chave);
      const isTable = definition.kind === 'distribuicao';
      const read = async () => (isTable ? store.listDistributions(definition.key) : store.listValues(definition.key));
      const target = (await read()).find((row) => row.id === input?.id);
      if (!target) throw new NotFoundError();
      const reason = cancelReason(input?.justificativa);
      await assertCancelable(definition, target);
      const clientId = isTable ? null : (target.clienteId ?? null);
      const clientName = clientId ? ((await clients.getClient(clientId))?.shortName ?? '(cliente removido)') : null;
      const subject = `${definition.label}${clientName ? ` — ${clientName}` : ''}`;
      const shown = isTable ? await itemsDisplay(definition, target.itens) : await display(definition, target.valor);
      const period = target.fim ? `${monthLabel(target.inicio)} a ${monthLabel(target.fim)}` : `desde ${monthLabel(target.inicio)}`;
      const before = { [subject]: `${shown} (${period})`, Situação: 'Vigente' };
      const after = { ...before, Situação: 'Cancelada', 'Motivo do cancelamento': reason };
      return write(
        identity,
        {
          operation: 'update',
          entityType: 'parameter',
          entityId: isTable ? definition.key : `${definition.key}${clientId ? `:${clientId}` : ''}`,
          correlationId,
          approval,
          proposal: {
            label: `Cancelar vigência: ${subject} (${period})`,
            lockKey: isTable ? `distribution:${definition.key}` : `parameter:${definition.key}:${clientId ?? '-'}`,
            before,
            after,
            routing: ROUTING,
            replay: { action: 'cancelVigencia', args: { input } },
          },
        },
        async () => {
          const rows = await read();
          const current = rows.find((row) => row.id === target.id);
          await assertCancelable(definition, current); // de novo na transação: um mês pode ter fechado depois do pedido
          // A anterior da mesma chave (e do mesmo cliente) volta a cobrir o período da cancelada.
          const previous = latestOf(
            active(rows).filter((row) => row.id !== current.id && row.inicio < current.inicio && (row.clienteId ?? null) === clientId),
          );
          if (previous && previous.fim === previousMonth(current.inicio)) {
            await (isTable ? store.closeDistribution(previous.id, current.fim) : store.closeValue(previous.id, current.fim));
          }

          const info = { canceladaEm: clock().toISOString(), canceladaPor: identity.userId, motivoCancelamento: reason };
          await (isTable ? store.cancelDistribution(current.id, info) : store.cancelValue(current.id, info));
          return { before, after, result: { id: current.id } };
        },
      );
    },

    /**
     * E9.5: várias vigências novas de VALORES GLOBAIS num pedido só, a partir do mesmo mês. Cada item passa
     * pelas MESMAS conferências da tela do parâmetro (checkValue); aprovado, cada um é aplicado por proposeValue, com a trilha
     * de cada parâmetro ligada ao pedido. Tabelas de divisão continuam no detalhe do parâmetro (são um conjunto).
     */
    async proposeBatch(identity, input, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const raw = Array.isArray(input?.itens) ? input.itens : [];
      if (raw.length === 0) throw new ValidationError('empty-batch', 'Mude pelo menos um valor antes de enviar.', { field: 'itens' });
      if (raw.length > MAX_BATCH) {
        throw new ValidationError('too-many', `Um pedido em lote tem no máximo ${MAX_BATCH} alterações.`, { field: 'itens' });
      }

      const reason = justification(input?.justificativa);
      const before = {};
      const after = {};
      const itens = [];
      const seen = new Set();
      for (const [index, item] of raw.entries()) {
        const field = `itens.${index}`;
        const definition = typeof item?.chave === 'string' ? DEFINITION_BY_KEY.get(item.chave) : null;
        if (!definition) throw new ValidationError('unknown-parameter', 'Parâmetro desconhecido no lote.', { field });
        const label = definition.label;
        // Revisão, B1: no lote só valores globais (tabelas de divisão e valores por cliente ficam no detalhe), todos a partir
        // do mesmo mês.
        if (definition.kind !== 'valor' || (definition.escopo ?? 'global') !== 'global') {
          throw new ValidationError('not-batchable', `${label}: altere na tela do parâmetro (não entra no lote).`, { field });
        }

        const entry = { chave: definition.key, valor: item?.valor };
        let checked;
        try {
          checked = await checkValue({ ...entry, inicio: input?.inicio });
        } catch (error) {
          if (!(error instanceof ValidationError)) throw error;
          // Revisão, M2: o nome do parâmetro uma vez só (alguns erros já o trazem). B2: erro do mês aponta o "A partir de".
          const message = error.message.startsWith(`${label}:`) ? error.message : `${label}: ${error.message}`;
          throw new ValidationError(error.code, message, error.details.field === 'inicio' ? { field: 'inicio' } : { field, index });
        }

        if (!approval) {
          const pending = await pendingByLock(`parameter:${definition.key}:-`);
          if (pending) throw new PendingChangeExistsError(pending.id);
        }

        const key = `${checked.definition.key}:${checked.clientId ?? '-'}`;
        if (seen.has(key)) throw new ValidationError('duplicate', `${label}: aparece duas vezes no lote.`, { field, index });
        seen.add(key);
        if (checked.beforeText) before[checked.subject] = checked.beforeText;
        after[checked.subject] = checked.afterText;
        itens.push(entry);
      }

      const inicio = input.inicio;
      after.Justificativa = reason;
      const label = `Parâmetros em lote: ${itens.length} ${itens.length === 1 ? 'alteração' : 'alterações'}`;
      return write(
        identity,
        {
          operation: 'update',
          entityType: 'parameter',
          entityId: 'lote',
          correlationId,
          approval,
          proposal: {
            label,
            // Um lote pendente por vez: o segundo espera a decisão do primeiro (cada item é conferido de novo ao aplicar).
            lockKey: BATCH_LOCK,
            before: Object.keys(before).length ? before : null,
            after,
            routing: ROUTING,
            replay: { action: 'proposeBatch', args: { input: { itens, inicio, justificativa: reason } } },
          },
        },
        async () => {
          // Aprovado: cada item pelo caso de uso de um parâmetro (as mesmas conferências, de novo, na transação do pedido).
          for (const entry of itens) {
            await service.proposeValue(identity, { ...entry, inicio, justificativa: reason }, correlationId, { approval });
          }

          return { before, after, result: { id: 'lote' } };
        },
      );
    },

    /**
     * E9.4 (carga do SIGA, DA-82): a nova vigência global de `key` pode começar em `start`? Devolve a mensagem do problema
     * (a mesma da tela) ou null. Só leitura: a prévia avisa antes do pedido, e a aprovação confere de novo.
     */
    async startProblem(key, start) {
      const definition = requireDefinition(key);
      const scope =
        definition.kind === 'distribuicao'
          ? active(await store.listDistributions()).filter((t) => t.chave === key)
          : active(await store.listValues(key)).filter((v) => !v.clienteId);
      try {
        await assertStart(definition, start, latestOf(scope));
        return null;
      } catch (error) {
        if (error instanceof ValidationError) return error.message;
        throw error;
      }
    },

    /** Para os cálculos (E2–E5): o valor canônico vigente no mês (null se não houver). Sem identidade: o rateio já autorizou. */
    async valueAt(key, month, clientId = null) {
      requireDefinition(key);
      const found = active(await store.listValues(key)).find((v) => (v.clienteId ?? null) === clientId && covers(v, month));
      return found ? found.valor : null;
    },

    /** Para os cálculos: os itens da tabela vigente no mês (null se não houver). */
    async distributionAt(key, month) {
      requireDefinition(key);
      return active(await store.listDistributions(key)).find((t) => covers(t, month))?.itens ?? null;
    },
  });
  return service;
}

/** Executor da fila: reaplica a vigência aprovada como quem pediu. */
export const parametersExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  const options = { approval };
  if (action === 'proposeValue') return service.proposeValue(identity, args.input, request.correlationId, options);
  if (action === 'proposeDistribution') return service.proposeDistribution(identity, args.input, request.correlationId, options);
  if (action === 'cancelVigencia') return service.cancelVigencia(identity, args.input, request.correlationId, options);
  if (action === 'proposeBatch') return service.proposeBatch(identity, args.input, request.correlationId, options);
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};

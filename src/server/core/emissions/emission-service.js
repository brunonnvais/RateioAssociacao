// Emissão dos documentos (docs/planos/e6-saidas-conferencia.md, seção 2; DA-34, DA-26): só de rateio FECHADO, com o cálculo
// que confere com a foto do fechamento. Prévia sem número (à vontade); emitir o lote é PEDIDO NA FILA (quem pede não aprova) e,
// aprovado, cada documento recebe o número RA-AAAA-NNNNNN (sequencial por ano), é gerado, guardado com o SHA-256 e registrado na
// trilha, na mesma transação. Reemissão = nova versão do mesmo número, com motivo, pela fila. As letras dos outros
// participantes são sorteadas a cada documento (o sorteio é injetado: o núcleo não usa aleatório nem relógio próprios).
import { createHash, randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { NotFoundError, StateConflictError, ValidationError } from '../shared/errors.js';
import { isMonth, monthInSaoPaulo, monthLabel } from '../shared/vigencia.js';
import { RATEIOS } from '../shared/rateios.js';

const MODULE = 'demonstrativos';
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'emissao' })] });
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const numberOf = (year, sequence) => `RA-${year}-${String(sequence).padStart(6, '0')}`;

/**
 * @param {{ store: object, calcStore: object, competences: object, clients: object, authorizer: object, gate: object,
 *           audit: object, transaction?: Function, newId?: () => string, clock?: () => Date,
 *           builders: Record<string, (ctx: object) => Promise<Array<{ clienteId: string|null, lancamentoId?: string,
 *                                                                              model: object, letras?: object }>>>,
 *           render: (model: object, options: object) => Promise<Buffer>,
 *           shuffle: (items: string[]) => string[],
 *           spreadsheets?: Record<string, (ctx: object) => Promise<{ nome: string, abas: object[] }>>,
 *           renderSpreadsheet?: (model: object) => Buffer }} deps
 *   builders: por rateio, os documentos do mês (o modelo de cada um); shuffle: o sorteio das letras (crypto na composição);
 *   spreadsheets: por rateio, o modelo do Excel interno (renderSpreadsheet escreve o arquivo).
 */
export function createEmissionService({
  store,
  calcStore,
  competences,
  clients,
  authorizer,
  gate,
  audit,
  transaction = (work) => work(),
  newId = randomUUID,
  clock = () => new Date(),
  builders,
  render,
  shuffle,
  spreadsheets = {},
  renderSpreadsheet = null,
}) {
  const write = (identity, change, persist) =>
    applyChange({ gate, audit, transaction }, { actorUserId: identity.userId, actorLogin: identity.login, ...change }, persist);

  /** Rateio do mês FECHADO, com o cálculo que confere com a foto do fechamento. */
  async function emittable(month, rateio) {
    if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
    if (!Object.hasOwn(builders, rateio)) throw new NotFoundError();
    const state = await competences.stateOf(month, rateio);
    if (state !== 'FECHADO') {
      throw new StateConflictError(
        'not-closed',
        `${RATEIOS[rateio]} de ${monthLabel(month)} não está fechado: os demonstrativos saem do mês fechado.`,
      );
    }

    const snapshot = await calcStore.latestSnapshot(month, rateio);
    const calc = rateio === 'ABL' ? null : await calcStore.latestCalc(month, rateio);
    if (!snapshot || (rateio !== 'ABL' && (!calc || !snapshot.calculoConfere || snapshot.calculoId !== calc.id))) {
      throw new StateConflictError(
        'not-emittable',
        'O cálculo do mês não confere com a foto do fechamento: reabra o mês, calcule e feche de novo.',
      );
    }

    return { month, rateio, calc, snapshot };
  }

  async function documentsOf(month, rateio) {
    const context = await emittable(month, rateio);
    return { context, documents: await builders[rateio]({ ...context, shuffle }) };
  }

  /**
   * DA-62 (Bruno, QA da E6): o mês reaberto e fechado de novo é emitido outra vez comparando cada documento com o VIGENTE do
   * mesmo cliente (no ABL, lançamento e cliente): valor mudou → nova versão do mesmo número (o vigente fica "substituído");
   * sem mudança → continua vigente; cliente novo → número novo. Documento antigo, sem o valor gravado: compara pelo cálculo.
   */
  const keyOf = (doc) => (doc.lancamentoId ? `${doc.lancamentoId}_${doc.clienteId}` : doc.clienteId);
  const changed = (current, document, context) =>
    current.valorCentavos === null || current.valorCentavos === undefined
      ? !context.calc || current.calculoId !== context.calc.id
      : BigInt(current.valorCentavos) !== BigInt(document.centavos);
  function planOf(context, documents, vigentes) {
    const byKey = new Map(vigentes.map((doc) => [keyOf(doc), doc]));
    const plan = { novos: [], reemitir: [], iguais: [] };
    for (const document of documents) {
      const current = byKey.get(document.key);
      if (!current) plan.novos.push(document);
      else if (changed(current, document, context)) plan.reemitir.push({ document, current });
      else plan.iguais.push(document);
    }

    return plan;
  }

  /** Gera e guarda um documento (na transação de quem chama). */
  async function emit(identity, approval, context, document, { number, version, previous = null, reason = null }) {
    const emitidoEm = clock();
    const conteudo = await render(document.model, { numero: number.numero, versao: version, emitidoEm });
    const doc = {
      id: newId(),
      numero: number.numero,
      ano: number.ano,
      sequencia: number.sequencia,
      versao: version,
      mes: context.month,
      rateio: context.rateio,
      tipo: document.lancamentoId ? 'ORCAMENTO_ABL' : 'PDF_CLIENTE',
      clienteId: document.clienteId,
      lancamentoId: document.lancamentoId ?? null,
      calculoId: context.calc?.id ?? null,
      valorCentavos: document.centavos ?? null, // DA-62: o valor emitido, para comparar quando o mês reaberto for emitido de novo
      nomeArquivo: `${document.model.arquivo}${version > 1 ? `_v${version}` : ''}.pdf`,
      formato: 'pdf',
      conteudo,
      sha256: sha256(conteudo),
      // DA-26: o mapa letra → cliente fica só no registro interno da emissão.
      mapaLetras: document.letras ? JSON.stringify(document.letras) : null,
      situacao: 'VIGENTE',
      motivo: reason,
      pedidoId: approval?.requestId ?? null,
      emitidoEm: emitidoEm.toISOString(),
      pedidoPor: identity.userId,
      aprovadoPor: approval?.approvedBy ?? null, // login(s) de quem aprovou, como a trilha
      substituiId: previous,
    };
    await store.insert(doc);
    return doc;
  }

  const clientLabel = async (id) => (id ? ((await clients.getClient(id))?.shortName ?? '(cliente removido)') : '—');

  const service = Object.freeze({
    /** Os documentos emitidos do mês (sem o conteúdo), por rateio. */
    async list(identity, month) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      // Por rateio: se dá para emitir agora e quais documentos sairiam (para as prévias); o motivo, quando não dá.
      const rateios = [];
      const now = new Map(); // rateio → { context, documents } dos que dá para emitir agora
      for (const rateio of Object.keys(builders)) {
        try {
          const built = await documentsOf(month, rateio);
          now.set(rateio, built);
          const previas = [];
          for (const d of built.documents)
            previas.push({ id: d.key, cliente: d.lancamentoId ? `${d.model.cliente} (${d.model.etiqueta})` : d.model.cliente });
          rateios.push({ rateio, rotulo: RATEIOS[rateio], emitivel: true, motivo: null, previas });
        } catch (error) {
          // Revisão da E6 (A1): uma falha inesperada num rateio não derruba a tela dos outros; a prévia e a emissão desse rateio
          // continuam dando o erro (500, registrado no log do servidor): ninguém emite às cegas.
          const motivo =
            error instanceof StateConflictError ? error.message : 'Não foi possível montar os documentos deste rateio: avise a TI.';
          rateios.push({ rateio, rotulo: RATEIOS[rateio], emitivel: false, motivo, previas: [] });
        }
      }

      // DA-62: documento VIGENTE é "Desatualizado" quando o valor de agora mudou (ou o cliente não tem mais documento). Sem o
      // valor gravado (emitido antes da coluna) ou com o rateio fora de emissão (reaberto), compara pelo último cálculo.
      const docs = await store.list({ mes: month });
      const out = [];
      const latest = new Map();
      for (const doc of docs) {
        let desatualizado = false;
        if (doc.situacao === 'VIGENTE') {
          const built = now.get(doc.rateio);
          if (built && doc.valorCentavos !== null && doc.valorCentavos !== undefined) {
            const current = built.documents.find((d) => d.key === keyOf(doc));
            desatualizado = !current || changed(doc, current, built.context);
          } else if (doc.calculoId) {
            if (!latest.has(doc.rateio)) latest.set(doc.rateio, (await calcStore.latestCalc(month, doc.rateio))?.id ?? null);
            desatualizado = doc.calculoId !== latest.get(doc.rateio);
          }
        }

        // DA-26: o mapa das letras é só do registro interno; a lista não o devolve.
        out.push({ ...doc, mapaLetras: undefined, cliente: await clientLabel(doc.clienteId), desatualizado });
      }

      return {
        documentos: out,
        rateios,
        podeEmitir: await authorizer.can(identity, MODULE, 'edit'),
      };
    },

    /** Prévia de um documento do mês fechado: sem número, com a marca "PRÉVIA" (não consome número nem grava). */
    async preview(identity, month, rateio, key) {
      await authorizer.ensure(identity, MODULE, 'view');
      const { documents } = await documentsOf(month, rateio);
      const document = documents.find((d) => d.key === key);
      if (!document) throw new NotFoundError();
      return {
        nomeArquivo: `PREVIA_${document.model.arquivo}.pdf`,
        conteudo: await render(document.model, { preview: true, emitidoEm: clock() }),
      };
    },

    /** Excel interno do rateio (seção 4): todos os nomes, fórmulas vivas e o cobrado pelo sistema ao lado. Do mês fechado e
     *  gerado na hora (não consome número nem grava; é de uso interno, nunca vai ao cliente). */
    async spreadsheet(identity, month, rateio) {
      await authorizer.ensure(identity, MODULE, 'view');
      const context = await emittable(month, rateio);
      if (!Object.hasOwn(spreadsheets, rateio) || !renderSpreadsheet) throw new NotFoundError();
      const model = await spreadsheets[rateio](context);
      return { nomeArquivo: `RELATORIO-INTERNO_${model.nome}.xlsx`, formato: 'xlsx', conteudo: renderSpreadsheet(model) };
    },

    /** O arquivo guardado, exatamente como emitido (mesmo hash). */
    async download(identity, id) {
      await authorizer.ensure(identity, MODULE, 'view');
      const doc = typeof id === 'string' ? await store.get(id) : null;
      if (!doc) throw new NotFoundError();
      return { nomeArquivo: doc.nomeArquivo, formato: doc.formato, conteudo: doc.conteudo, sha256: doc.sha256 };
    },

    /**
     * Emitir o lote do rateio do mês: pedido na fila; aprovado, numera, gera e guarda cada documento. Com documentos vigentes
     * (o mês foi reaberto e fechado de novo), vale como reemissão do que mudou (DA-62): ver planOf.
     */
    async requestEmission(identity, month, rateio, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const { context, documents } = await documentsOf(month, rateio);
      if (documents.length === 0) throw new StateConflictError('nothing-to-emit', 'Nenhum documento a emitir neste mês.');
      const vigentes = (await store.list({ mes: month, rateio })).filter((d) => d.situacao === 'VIGENTE');
      const plan = planOf(context, documents, vigentes);
      if (vigentes.length > 0 && plan.novos.length + plan.reemitir.length === 0) {
        throw new StateConflictError(
          'already-emitted',
          'Os documentos deste mês já foram emitidos e nenhum valor mudou: para outra versão, use a reemissão, com motivo.',
        );
      }

      const names = async (list) => {
        const out = [];
        for (const d of list) out.push(d.lancamentoId ? `${d.model.cliente} (${d.model.etiqueta})` : await clientLabel(d.clienteId));
        return out.join(', ');
      };
      const label = (doc) => `${doc.numero}${doc.versao > 1 ? `/v${doc.versao}` : ''}`;
      const after =
        vigentes.length === 0
          ? {
              Competência: monthLabel(month),
              Rateio: RATEIOS[rateio],
              Documentos: String(documents.length),
              Clientes: await names(documents),
            }
          : {
              Competência: monthLabel(month),
              Rateio: RATEIOS[rateio],
              'Mês reaberto (DA-62)': 'reemite só os documentos cujo valor mudou',
              ...(plan.reemitir.length > 0
                ? { 'Reemissão (valor mudou)': plan.reemitir.map(({ current }) => `${label(current)} → v${current.versao + 1}`).join(', ') }
                : {}),
              ...(plan.novos.length > 0 ? { 'Clientes novos (número novo)': await names(plan.novos) } : {}),
              'Sem mudança (continuam vigentes)': String(plan.iguais.length),
            };
      return write(
        identity,
        {
          module: MODULE,
          operation: 'create',
          entityType: 'emissao',
          entityId: `${month}:${rateio}`,
          correlationId,
          approval,
          proposal: {
            label:
              vigentes.length === 0
                ? `Emitir os demonstrativos de ${RATEIOS[rateio]} de ${monthLabel(month)}`
                : `Emitir de novo os demonstrativos de ${RATEIOS[rateio]} de ${monthLabel(month)} (mês reaberto)`,
            lockKey: `emissao:${month}:${rateio}`,
            before: null,
            after,
            routing: ROUTING,
            pendingMessage: 'Emissão enviada para aprovação. Os documentos só são gerados e numerados depois de aprovada.',
            replay: { action: 'requestEmission', args: { month, rateio } },
          },
        },
        async () => {
          // De novo na transação: o mês continua fechado e o plano é refeito com o que vale agora.
          const { context: now, documents: current } = await documentsOf(month, rateio);
          const stillVigentes = (await store.list({ mes: month, rateio })).filter((d) => d.situacao === 'VIGENTE');
          const todo = planOf(now, current, stillVigentes);
          if (stillVigentes.length > 0 && todo.novos.length + todo.reemitir.length === 0) {
            throw new StateConflictError('already-emitted', 'Os documentos deste mês já foram emitidos e nenhum valor mudou.');
          }

          const numbers = [];
          for (const { document, current: previous } of todo.reemitir) {
            await store.markSubstituted(previous.id);
            const doc = await emit(identity, approval, now, document, {
              number: { numero: previous.numero, ano: previous.ano, sequencia: previous.sequencia },
              version: previous.versao + 1,
              previous: previous.id,
              reason: 'Mês reaberto e fechado de novo: o valor mudou (DA-62).',
            });
            numbers.push(label(doc));
          }

          const year = Number(monthInSaoPaulo(clock()).slice(0, 4)); // revisão da E6 (B4): o ano de São Paulo, não o do servidor
          let sequence = await store.lastSequence(year);
          for (const document of todo.novos) {
            sequence += 1;
            const doc = await emit(identity, approval, now, document, {
              number: { numero: numberOf(year, sequence), ano: year, sequencia: sequence },
              version: 1,
            });
            numbers.push(doc.numero);
          }

          return { before: null, after: { ...after, Números: numbers.join(', ') }, result: { numeros: numbers } };
        },
      );
    },

    /** Reemissão de um documento: nova versão do mesmo número, com motivo, pela fila; a anterior fica "substituída". */
    async requestReissue(identity, id, reason, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const text = typeof reason === 'string' ? reason.normalize('NFC').trim() : '';
      if (text.length < 5 || text.length > 500) {
        throw new ValidationError('justification-required', 'Informe o motivo da reemissão (de 5 a 500 caracteres).', { field: 'motivo' });
      }

      const current = await store.get(id);
      if (!current || current.formato !== 'pdf') throw new NotFoundError();
      if (current.situacao !== 'VIGENTE')
        throw new StateConflictError('superseded', 'Este documento já foi substituído por uma versão mais nova.');
      const label = `${current.numero}${current.versao > 1 ? `/v${current.versao}` : ''}`;
      const after = {
        Documento: label,
        Cliente: await clientLabel(current.clienteId),
        'Nova versão': `v${current.versao + 1}`,
        Motivo: text,
        Situação: 'Substituído', // QA da E6: a versão atual passa a substituída
      };
      return write(
        identity,
        {
          module: MODULE,
          operation: 'update',
          entityType: 'emissao',
          entityId: id,
          correlationId,
          approval,
          proposal: {
            label: `Reemitir o documento ${label}`,
            lockKey: `reemissao:${current.numero}`,
            before: { Documento: label, Situação: 'Vigente' },
            after,
            routing: ROUTING,
            pendingMessage: 'Reemissão enviada para aprovação. O documento só é reemitido depois de aprovado.',
            replay: { action: 'requestReissue', args: { id, reason: text } },
          },
        },
        async () => {
          const latest = await store.get(id);
          if (latest?.situacao !== 'VIGENTE') throw new StateConflictError('superseded', 'Este documento já foi substituído.');
          const { context, documents } = await documentsOf(latest.mes, latest.rateio);
          const document = documents.find((d) => d.clienteId === latest.clienteId && (d.lancamentoId ?? null) === latest.lancamentoId);
          if (!document) throw new StateConflictError('not-emittable', 'O cliente não tem mais documento neste mês.');
          await store.markSubstituted(id);
          const doc = await emit(identity, approval, context, document, {
            number: { numero: latest.numero, ano: latest.ano, sequencia: latest.sequencia },
            version: latest.versao + 1,
            previous: latest.id,
            reason: text,
          });
          return { before: { Documento: label, Situação: 'Vigente' }, after, result: { id: doc.id, versao: doc.versao } };
        },
      );
    },
  });
  return service;
}

/** Executor da fila: a emissão e a reemissão aprovadas, como quem pediu. */
export const emissionExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  const options = { approval };
  if (action === 'requestEmission') return service.requestEmission(identity, args.month, args.rateio, request.correlationId, options);
  if (action === 'requestReissue') return service.requestReissue(identity, args.id, args.reason, request.correlationId, options);
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};

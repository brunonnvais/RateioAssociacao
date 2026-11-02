// Serviço do cálculo do mês de um rateio (E5: gerador e lixo; docs/planos/e5-gerador-lixo.md, seção 3), com as regras do
// G1+G2: junta o que vale no mês, roda o cálculo puro e grava com versão e o hash das entradas (calcular não vai para a fila
// e só vale com o rateio aberto ou em conferência); a trava do fechamento (DA-54) e, no fechamento aprovado, a FOTO (entradas,
// parâmetros vigentes e o cadastro do cliente que valia no mês, com o código, DA-49/DA-53). Cada rateio dá o `gather` (o que
// o cálculo usa) e o `calculate` (puro).
import { randomUUID } from 'node:crypto';
import { NotFoundError, ValidationError } from './errors.js';
import { isMonth, monthLabel } from './vigencia.js';
import { clientRegistryAt, closeSummary, inputHash as hashOf, reaisText, serialize } from './calculation-record.js';

/**
 * @param {{ rateio: string, module: string, entityPrefix: string, label: string, masculino?: boolean,
 *           gather(month: string): Promise<object>, calculate(input: object): object, clientIdsOf(input: object): string[],
 *           store: object, competences: object, clients: object, authorizer: object, audit: object,
 *           transaction?: Function, newId?: () => string, clock?: () => Date }} config
 *   label: o nome do rateio para as mensagens ("Gerador"); clientIdsOf: os clientes citados (para a foto).
 */
export function createMonthCalcService({
  rateio,
  module,
  entityPrefix,
  label,
  masculino = false,
  gather,
  calculate,
  clientIdsOf,
  store,
  competences,
  clients,
  authorizer,
  audit,
  transaction = (work) => work(),
  newId = randomUUID,
  clock = () => new Date(),
}) {
  const assertMonth = (month) => {
    if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
  };

  /** Hash das entradas de agora, ou undefined quando elas nem se montam (ex.: parâmetro faltando). */
  async function currentHashOf(month) {
    try {
      return hashOf(await gather(month));
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ValidationError) return undefined;
      throw error;
    }
  }

  /** O cálculo puro marca o cliente como «cliente:id» nas mensagens (DA-56); aqui a marca vira o nome curto. */
  async function withClientNames(error) {
    const names = new Map();
    const replace = async (text) => {
      let out = text;
      for (const [token, id] of [...text.matchAll(/«cliente:([^»]+)»/g)]) {
        if (!names.has(id)) names.set(id, (await clients.getClient(id))?.shortName ?? '(cliente removido)');
        out = out.replaceAll(token, names.get(id));
      }

      return out;
    };
    const erros = Array.isArray(error.details.erros) ? await Promise.all(error.details.erros.map(replace)) : undefined;
    return new ValidationError(error.code, await replace(error.message), { ...error.details, ...(erros ? { erros } : {}) });
  }

  /** Resultado gravado → nomes dos clientes (o núcleo do cálculo não conhece nomes). */
  async function view(calc, currentHash) {
    if (!calc) return null;
    const name = async (id) => (await clients.getClient(id))?.shortName ?? '(cliente removido)';
    const linhas = [];
    for (const line of calc.resultado.linhas) linhas.push({ ...line, cliente: await name(line.clienteId) });
    const avisos = [];
    for (const aviso of calc.resultado.avisos) {
      avisos.push(aviso.clienteId ? { ...aviso, texto: `${await name(aviso.clienteId)}: ${aviso.texto}` } : aviso);
    }

    return {
      id: calc.id,
      versao: calc.versao,
      hash: calc.hash,
      criadoEm: calc.criadoEm,
      atual: currentHash === undefined ? null : calc.hash === currentHash,
      resultado: { ...calc.resultado, linhas, avisos },
    };
  }

  return Object.freeze({
    gather,

    /** O último cálculo do mês, se as entradas mudaram depois dele, e a foto do fechamento. */
    async get(identity, month) {
      await authorizer.ensure(identity, module, 'view');
      assertMonth(month);
      const snapshot = await store.latestSnapshot(month, rateio);
      return {
        calculo: await view(await store.latestCalc(month, rateio), await currentHashOf(month)),
        foto: snapshot
          ? {
              criadoEm: snapshot.criadoEm,
              hash: snapshot.hash,
              calculoVersao: snapshot.calculoVersao,
              calculoConfere: snapshot.calculoConfere,
            }
          : null,
        podeCalcular: await authorizer.can(identity, module, 'edit'),
      };
    },

    /** Calcula e grava uma nova versão (ValidationError com a lista do que falta, se o cálculo não fecha). */
    async calculate(identity, month, correlationId) {
      await authorizer.ensure(identity, module, 'edit');
      assertMonth(month);
      await competences.assertWritable(month, rateio);
      const input = await gather(month);
      let computed;
      try {
        computed = calculate(input);
      } catch (error) {
        throw error instanceof ValidationError ? await withClientNames(error) : error;
      }

      const result = serialize(computed);
      const hash = hashOf(input);
      return transaction(async () => {
        await competences.assertWritable(month, rateio); // de novo na transação
        const latest = await store.latestCalc(month, rateio);
        const calc = {
          id: newId(),
          mes: month,
          rateio,
          versao: (latest?.versao ?? 0) + 1,
          hash,
          entradas: input,
          resultado: result,
          totalCentavos: result.totalCobradoCentavos,
          criadoEm: clock().toISOString(),
          criadoPor: identity.userId,
        };
        const linhas = result.linhas.flatMap((line) =>
          line.componentes.map((c) => ({
            id: newId(),
            clienteId: c.clienteId,
            componente: c.componente,
            exato: c.exato.exato,
            centavos: c.centavos,
          })),
        );
        await store.insertCalc(calc, linhas);
        const totals = {};
        for (const line of result.linhas)
          totals[(await clients.getClient(line.clienteId))?.shortName ?? line.clienteId] = reaisText(line.centavos);
        await audit.record({
          actorUserId: identity.userId,
          operation: 'create',
          entityType: `${entityPrefix}-calculo`,
          entityId: month,
          before: latest ? { Versão: String(latest.versao), 'Hash das entradas': latest.hash } : null,
          after: {
            Competência: monthLabel(month),
            Versão: String(calc.versao),
            'Hash das entradas': hash,
            'Total cobrado': reaisText(result.totalCobradoCentavos),
            ...totals,
          },
          correlationId,
          context: { actorLogin: identity.login },
        });
        return view(calc, hash);
      });
    },

    /** Trava do fechamento (DA-54): 409 sem cálculo ou com as entradas mudadas; senão o resumo do pedido. */
    async closeCheck(month) {
      return closeSummary({
        latest: await store.latestCalc(month, rateio),
        currentHash: await currentHashOf(month),
        label: `${label} de ${monthLabel(month)}`,
        masculino,
      });
    },

    /** DA-49: a foto, na transação do fechamento aprovado. */
    async snapshotOnClose(month, { userId }) {
      const input = await gather(month);
      const hash = hashOf(input);
      const latest = await store.latestCalc(month, rateio);
      const snapshot = {
        id: newId(),
        mes: month,
        rateio,
        hash,
        entradas: { ...input, cadastroClientes: await clientRegistryAt(clients, clientIdsOf(input), month, rateio) },
        calculoId: latest?.id ?? null,
        calculoVersao: latest?.versao ?? null,
        calculoConfere: latest ? latest.hash === hash : false,
        criadoEm: clock().toISOString(),
        criadoPor: userId,
      };
      await store.insertSnapshot(snapshot);
      await audit.record({
        actorUserId: userId,
        operation: 'create',
        entityType: `${entityPrefix}-foto-fechamento`,
        entityId: month,
        before: null,
        after: {
          Competência: monthLabel(month),
          'Hash das entradas': hash,
          'Cálculo usado': latest ? `versão ${latest.versao}` : 'nenhum',
          'Cálculo confere com as entradas': snapshot.calculoConfere ? 'Sim' : 'Não',
        },
        correlationId: `fechamento-${month}-${rateio}`,
        context: {},
      });
      return snapshot;
    },
  });
}

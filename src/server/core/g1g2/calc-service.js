// Serviço do cálculo da Energia G1+G2 (docs/planos/e3-energia-g1g2.md, seção 3; DA-49): junta o que vale no mês (categorias
// pela vigência, custos, consumos e ajustes), roda o cálculo puro e grava com versão e o hash das entradas. Calcular não vai
// para a fila e só vale com o G1+G2 aberto ou em conferência. No fechamento aprovado grava a FOTO (entradas, vigências e o
// cadastro do cliente que valia no mês).
import { randomUUID } from 'node:crypto';
import { NotFoundError, ValidationError } from '../shared/errors.js';
import { isMonth, monthLabel } from '../shared/vigencia.js';
import { clientOrder, clientRegistryAt, closeSummary, decimalText, inputHash as hashOf, serialize } from '../shared/calculation-record.js';
import { MANUTENCAO_G1G2, calculateG1G2 } from './calculation.js';

const MODULE = 'g1g2';
const RATEIO = 'G1G2';
const money = (cents) => `R$ ${decimalText({ n: BigInt(cents), d: 100n }, 2)}`;

/**
 * @param {{ store: object, setup: { setupAt(month: string): Promise<{ categorias: object[] }> },
 *           entries: { entriesAt(month: string): Promise<object> },
 *           competences: { assertWritable(month: string, rateio: string): Promise<object>, adjustmentsAt(month: string, rateio: string): Promise<object[]> },
 *           clients: { getClient(id: string): Promise<object|null> },
 *           parameters?: { valueAt(key: string, month: string): Promise<string|null> },
 *           authorizer: object, audit: object, transaction?: Function, newId?: () => string, clock?: () => Date }} deps
 */
export function createG1G2CalcService({
  parameters = { valueAt: async () => null },
  store,
  setup,
  entries,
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

  /** O que o cálculo do mês usa (sem identidade). Só o conteúdo entra no hash, não a versão do mês. */
  async function gather(month) {
    const monthEntries = await entries.entriesAt(month);
    const monthSetup = await setup.setupAt(month);
    const ajustes = (await competences.adjustmentsAt(month, RATEIO)).map(({ id, clienteId, tipo, valorCentavos, kwh }) => ({
      id,
      clienteId,
      tipo,
      valorCentavos,
      kwh,
    }));
    // DA-23: o papel e o % padrão só entram quando há a categoria da manutenção (o hash dos meses sem ela não muda).
    const hasMaintenance = monthSetup.categorias.some((c) => c.papel === MANUTENCAO_G1G2);
    return {
      month,
      setup: {
        categorias: monthSetup.categorias.map(({ id, vigenciaId, nome, ordem, papel }) => ({
          id,
          vigenciaId,
          nome,
          ordem,
          ...(papel ? { papel } : {}),
        })),
      },
      // ...ou quando algum custo tem o % (a categoria perdeu o papel: o cálculo recusa até gravar de novo).
      ...(hasMaintenance || monthEntries.custos.some((row) => row.pctManutencao !== undefined && row.pctManutencao !== null)
        ? {
            params: {
              manutencaoPctPadrao: await parameters.valueAt('g1g2.manutencao_pct_padrao', month),
              manutencaoPctMaximo: await parameters.valueAt('g1g2.manutencao_pct_maximo', month),
            },
          }
        : {}),
      entries: { custos: monthEntries.custos, consumos: monthEntries.consumos },
      ajustes,
      // DA-52 e DA-53: a ordem do código próprio do cliente, para o desempate do maior resto.
      ordemClientes: await clientOrder(clients, [...monthEntries.consumos.map((row) => row.clienteId), ...ajustes.map((a) => a.clienteId)]),
    };
  }

  /** Resultado gravado → nomes dos clientes (o núcleo do cálculo não conhece nomes). */
  async function view(calc, currentHash) {
    if (!calc) return null;
    const name = async (id) => (await clients.getClient(id))?.shortName ?? '(cliente removido)';
    const lines = [];
    for (const line of calc.resultado.linhas) lines.push({ ...line, cliente: await name(line.clienteId) });
    const avisos = [];
    for (const aviso of calc.resultado.avisos)
      avisos.push(aviso.clienteId ? { ...aviso, texto: `${await name(aviso.clienteId)}: ${aviso.texto}` } : aviso);
    return {
      id: calc.id,
      versao: calc.versao,
      hash: calc.hash,
      criadoEm: calc.criadoEm,
      atual: currentHash === undefined ? null : calc.hash === currentHash,
      resultado: { ...calc.resultado, linhas: lines, avisos },
    };
  }

  return Object.freeze({
    gather,

    /** O último cálculo do mês, se as entradas mudaram depois dele, e a foto do fechamento. */
    async get(identity, month) {
      await authorizer.ensure(identity, MODULE, 'view');
      assertMonth(month);
      let currentHash;
      try {
        currentHash = hashOf(await gather(month));
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
      }

      const snapshot = await store.latestSnapshot(month, RATEIO);
      return {
        calculo: await view(await store.latestCalc(month, RATEIO), currentHash),
        foto: snapshot
          ? {
              criadoEm: snapshot.criadoEm,
              hash: snapshot.hash,
              calculoVersao: snapshot.calculoVersao,
              calculoConfere: snapshot.calculoConfere,
            }
          : null,
        podeCalcular: await authorizer.can(identity, MODULE, 'edit'),
      };
    },

    /** Calcula e grava uma nova versão (ValidationError se o cálculo não fecha). */
    async calculate(identity, month, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      assertMonth(month);
      await competences.assertWritable(month, RATEIO);
      const input = await gather(month);
      const result = serialize(calculateG1G2(input));
      const hash = hashOf(input);
      return transaction(async () => {
        await competences.assertWritable(month, RATEIO); // de novo na transação
        const latest = await store.latestCalc(month, RATEIO);
        const calc = {
          id: newId(),
          mes: month,
          rateio: RATEIO,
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
          totals[(await clients.getClient(line.clienteId))?.shortName ?? line.clienteId] = money(line.centavos);
        await audit.record({
          actorUserId: identity.userId,
          operation: 'create',
          entityType: 'g1g2-calculo',
          entityId: month,
          before: latest ? { Versão: String(latest.versao), 'Hash das entradas': latest.hash } : null,
          after: {
            Competência: monthLabel(month),
            Versão: String(calc.versao),
            'Hash das entradas': hash,
            Tarifa: result.tarifa.decimal,
            'Total cobrado': money(result.totalCobradoCentavos),
            ...totals,
          },
          correlationId,
          context: { actorLogin: identity.login },
        });
        return view(calc, hash);
      });
    },

    /** Trava do fechamento (QA da E4, defeito 1): 409 sem cálculo ou com as entradas mudadas; senão o resumo do pedido. */
    async closeCheck(month) {
      let currentHash;
      try {
        currentHash = hashOf(await gather(month));
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
      }

      return closeSummary({ latest: await store.latestCalc(month, RATEIO), currentHash, label: `Energia G1+G2 de ${monthLabel(month)}` });
    },

    /** DA-49: a foto, na transação do fechamento aprovado do G1+G2. */
    async snapshotOnClose(month, { userId }) {
      const input = await gather(month);
      const hash = hashOf(input);
      const cadastroClientes = await clientRegistryAt(
        clients,
        [...input.entries.consumos.map((row) => row.clienteId), ...input.ajustes.map((a) => a.clienteId)],
        month,
        RATEIO,
      );
      const latest = await store.latestCalc(month, RATEIO);
      const snapshot = {
        id: newId(),
        mes: month,
        rateio: RATEIO,
        hash,
        entradas: { ...input, cadastroClientes },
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
        entityType: 'g1g2-foto-fechamento',
        entityId: month,
        before: null,
        after: {
          Competência: monthLabel(month),
          'Hash das entradas': hash,
          'Cálculo usado': latest ? `versão ${latest.versao}` : 'nenhum',
          'Cálculo confere com as entradas': snapshot.calculoConfere ? 'Sim' : 'Não',
        },
        correlationId: `fechamento-${month}-${RATEIO}`,
        context: {},
      });
      return snapshot;
    },
  });
}

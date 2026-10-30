// Serviço do cálculo da Energia G3 (docs/planos/e2-energia-g3.md, seção 5; DA-49). Junta o que vale no mês da competência
// (cadastro do G3 e parâmetros pelas vigências, entradas e ajustes do mês), roda o cálculo puro (calculation.js) e grava o
// resultado com versão e o HASH das entradas. Calcular não vai para a fila (a revisão é o fechamento, aprovado) e só vale
// com o G3 aberto ou em conferência. No fechamento aprovado grava a FOTO das entradas e vigências usadas (DA-49): mês
// reaberto e recalculado sem mudança nas entradas daquele mês dá o mesmo hash e os mesmos centavos.
import { createHash, randomUUID } from 'node:crypto';
import { NotFoundError, ValidationError } from '../shared/errors.js';
import { covers, isMonth, monthLabel } from '../shared/vigencia.js';
import { PARAMETER_DEFINITIONS } from '../parameters/definitions.js';
import { calculateG3, decimalText, exactText } from './calculation.js';

const MODULE = 'g3';
const RATEIO = 'G3';

/** Chaves dos parâmetros que o cálculo lê (todas definidas no catálogo da E1). */
const PARAMETER_KEYS = Object.freeze({
  mlFonte: 'g3.ml_tarifa_fonte',
  mlFixo: 'g3.ml_tarifa_fixo',
  fatorRelogio: 'g3.fator_relogio',
  baseModo: 'g3.base_modo',
  cmFontePadrao: 'g3.cm_fonte_padrao',
  clienteBaseMenos85: 'g3.cliente_base_menos_manutencao_85',
  clienteManutencaoDesignada: 'g3.cliente_manutencao_designada',
  acCede: 'g3.ajuste_ac_cliente_cede',
  acRecebe: 'g3.ajuste_ac_cliente_recebe',
  acPrefixo: 'g3.ajuste_ac_prefixo_camara',
});
const DISTRIBUTION_KEYS = PARAMETER_DEFINITIONS.filter((d) => d.kind === 'distribuicao' && d.rateio === RATEIO).map((d) => d.key);

/** JSON com as chaves em ordem: o mesmo conteúdo dá sempre o mesmo texto (e o mesmo hash). */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value ?? null);
}

const hashOf = (input) => createHash('sha256').update(canonicalJson(input)).digest('hex');
const isRational = (value) => value && typeof value === 'object' && typeof value.n === 'bigint' && typeof value.d === 'bigint';

/** Resultado → JSON gravável: racional vira { exato: "n/d", decimal } e centavos (BigInt) viram texto. */
function serialize(value) {
  if (isRational(value)) return { exato: exactText(value), decimal: decimalText(value) };
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serialize(item)]));
  return value;
}

/** Só os campos do cadastro que o cálculo usa (o id da vigência vai junto: identifica a versão na foto). */
const pickSetup = (setup) => ({
  linhas: setup.linhas.map(({ id, vigenciaId, nome, unidade, papel, ordem }) => ({ id, vigenciaId, nome, unidade, papel, ordem })),
  categorias: setup.categorias.map(({ id, vigenciaId, nome, entraEmA, papel, ordem }) => ({
    id,
    vigenciaId,
    nome,
    entraEmA,
    papel,
    ordem,
  })),
  relogios: setup.relogios.map(({ id, vigenciaId, nome, unidade, destino, clienteId, distribuicao, ordem }) => ({
    id,
    vigenciaId,
    nome,
    unidade,
    destino,
    clienteId,
    distribuicao,
    ordem,
  })),
});

/**
 * @param {{ store: object, setup: { setupAt(month: string): Promise<object> }, entries: { entriesAt(month: string): Promise<object> },
 *           parameters: { valueAt(key: string, month: string, clientId?: string|null): Promise<string|null>,
 *                         distributionAt(key: string, month: string): Promise<object[]|null> },
 *           competences: { assertWritable(month: string, rateio: string): Promise<object>, adjustmentsAt(month: string, rateio: string): Promise<object[]> },
 *           clients: { getClient(id: string): Promise<object|null> },
 *           authorizer: object, audit: object, transaction?: Function, newId?: () => string, clock?: () => Date }} deps
 */
export function createG3CalcService({
  store,
  setup,
  entries,
  parameters,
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

  /** Tudo o que o cálculo do mês usa, resolvido pelas vigências do mês (sem identidade: quem chama já autorizou). */
  async function gather(month) {
    const params = {};
    for (const [name, key] of Object.entries(PARAMETER_KEYS)) params[name] = await parameters.valueAt(key, month);
    const monthEntries = await entries.entriesAt(month);
    const alvo = {};
    for (const row of monthEntries.consumos) {
      const value = await parameters.valueAt('g3.cm_pct_alvo', month, row.clienteId);
      if (value !== null) alvo[row.clienteId] = value;
    }

    const distribuicoes = {};
    for (const key of DISTRIBUTION_KEYS) {
      const items = await parameters.distributionAt(key, month);
      distribuicoes[key] = items ? items.map(({ clienteId, percentual }) => ({ clienteId, percentual })) : null;
    }

    // Só o conteúdo entra no hash (a versão do mês sobe a cada gravação, mesmo voltando ao mesmo valor).
    const values = { ...monthEntries };
    delete values.version;
    delete values.month;
    const ajustes = (await competences.adjustmentsAt(month, RATEIO)).map(({ id, clienteId, tipo, valorCentavos }) => ({
      id,
      clienteId,
      tipo,
      valorCentavos,
    }));
    return { month, params: { ...params, alvo, distribuicoes }, setup: pickSetup(await setup.setupAt(month)), entries: values, ajustes };
  }

  /** Resultado gravado → contrato da tela (nomes dos clientes, valores em texto). */
  async function view(calc, currentHash) {
    if (!calc) return null;
    const lines = [];
    for (const line of calc.resultado.linhas) {
      lines.push({ ...line, cliente: (await clients.getClient(line.clienteId))?.shortName ?? '(cliente removido)' });
    }

    const avisos = [];
    for (const aviso of calc.resultado.avisos) {
      const name = aviso.clienteId ? ((await clients.getClient(aviso.clienteId))?.shortName ?? '(cliente removido)') : null;
      avisos.push(name ? { ...aviso, texto: `${name}: ${aviso.texto}` } : aviso);
    }

    return {
      id: calc.id,
      versao: calc.versao,
      hash: calc.hash,
      criadoEm: calc.criadoEm,
      atual: currentHash === undefined ? null : calc.hash === currentHash,
      resultado: { ...calc.resultado, linhas: lines, avisos },
    };
  }

  const service = Object.freeze({
    gather,
    hashOf,

    /** O último cálculo do mês, se as entradas mudaram depois dele, e a foto do fechamento (se houver). */
    async get(identity, month) {
      await authorizer.ensure(identity, MODULE, 'view');
      assertMonth(month);
      const latest = await store.latestCalc(month, RATEIO);
      let currentHash;
      try {
        currentHash = hashOf(await gather(month));
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
      }

      const snapshot = await store.latestSnapshot(month, RATEIO);
      return {
        calculo: await view(latest, currentHash),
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

    /** Calcula e grava uma nova versão (ValidationError com a lista do que falta, se o cálculo não fecha). */
    async calculate(identity, month, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      assertMonth(month);
      await competences.assertWritable(month, RATEIO);
      const input = await gather(month);
      const result = serialize(calculateG3(input));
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
        for (const line of result.linhas) {
          totals[(await clients.getClient(line.clienteId))?.shortName ?? line.clienteId] =
            `R$ ${decimalText({ n: BigInt(line.centavos), d: 100n }, 2)}`;
        }

        await audit.record({
          actorUserId: identity.userId,
          operation: 'create',
          entityType: 'g3-calculo',
          entityId: month,
          before: latest ? { Versão: String(latest.versao), 'Hash das entradas': latest.hash } : null,
          after: {
            Competência: monthLabel(month),
            Versão: String(calc.versao),
            'Hash das entradas': hash,
            Tarifa: result.tarifa.decimal,
            'Total cobrado': `R$ ${decimalText({ n: BigInt(result.totalCobradoCentavos), d: 100n }, 2)}`,
            ...totals,
          },
          correlationId,
          context: { actorLogin: identity.login },
        });
        return view(calc, hash);
      });
    },

    /**
     * DA-49: na transação do fechamento aprovado, a foto das entradas e vigências usadas, com o último cálculo e se ele
     * confere com as entradas de agora (o bloqueio do fechamento sem cálculo atual entra na E6, com o painel).
     */
    async snapshotOnClose(month, { userId }) {
      const input = await gather(month);
      const hash = hashOf(input);
      // Revisão independente da E2 (M2): a foto leva também o cadastro do cliente que valia no mês (grupos, imposto/NF e
      // códigos do G3, DA-47) de todo cliente citado. Fica fora do hash: o cálculo do G3 não lê esses atributos.
      const ids = new Set([
        ...input.entries.consumos.map((row) => row.clienteId),
        ...input.setup.relogios.map((meter) => meter.clienteId),
        ...Object.keys(input.params.alvo),
        ...Object.values(input.params.distribuicoes).flatMap((items) => (items ?? []).map((item) => item.clienteId)),
        ...input.ajustes.map((a) => a.clienteId),
        input.params.clienteBaseMenos85,
        input.params.clienteManutencaoDesignada,
        input.params.acCede,
        input.params.acRecebe,
      ]);
      const cadastroClientes = [];
      for (const id of [...ids].filter(Boolean).sort()) {
        const client = await clients.getClient(id);
        if (!client) continue;
        const at = (rows) => (rows ?? []).filter((row) => covers(row, month));
        cadastroClientes.push({
          id,
          nome: client.shortName,
          grupos: at(client.grupos).map(({ grupoId }) => grupoId),
          fiscal: at(client.fiscal).map(({ emiteNf, pctImposto }) => ({ emiteNf, pctImposto })),
          codigos: at(client.codigos)
            .filter((row) => row.rateio === RATEIO)
            .map(({ tipo, codigo }) => ({ tipo, codigo })),
        });
      }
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
        entityType: 'g3-foto-fechamento',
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
  return service;
}

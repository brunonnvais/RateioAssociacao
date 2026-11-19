// Cálculo do mês do lixo (docs/regras/lixo.md): junta os valores do mês, os parâmetros vigentes (pesos, taxa adm., os dois
// clientes de papel especial, o contrato fixo) e a distribuição do bloco G1/G2 com o ajuste de ADM, mais os ajustes da
// competência, e usa o serviço comum de cálculo do mês (versão, hash, trava DA-54, foto DA-49).
import { clientOrder } from '../shared/calculation-record.js';
import { createMonthCalcService } from '../shared/month-calc-service.js';
import { DEFINITION_BY_KEY } from '../parameters/definitions.js';
import { calculateLixo } from './calculation.js';
import { applyMonthValues } from '../shared/month-values.js';

const RATEIO = 'LIXO';
const PARAMETER_KEYS = Object.freeze({
  admPct: 'lixo.adm_pct',
  caminhao: 'lixo.caminhao',
  pragas: 'lixo.pragas',
  pesagemG12: 'lixo.pesagem_g12',
  pesagemDividido: 'lixo.pesagem_cliente_g2g3',
  pesagemContrato: 'lixo.pesagem_cliente_contrato',
  pesagemVia: 'lixo.pesagem_via',
  ajustePesoG12: 'lixo.ajuste_peso_g12',
  ajustePesoDividido: 'lixo.ajuste_peso_cliente_g2g3',
  divididoPctG12: 'lixo.cliente_g2g3_pct_g12',
  divididoParteG2: 'lixo.cliente_g2g3_parte_g2',
  contratoValor: 'lixo.contrato_valor',
  contratoParteG12: 'lixo.contrato_parte_g12',
  clienteDividido: 'lixo.cliente_g2g3',
  clienteContrato: 'lixo.cliente_contrato',
});

/** Campo das pesagens do mês → nome do parâmetro no cálculo. */
const PESAGEM_PARAM = Object.freeze({
  pesagemG12: 'pesagemG12',
  pesagemClienteG2g3: 'pesagemDividido',
  pesagemClienteContrato: 'pesagemContrato',
  pesagemVia: 'pesagemVia',
});

/** @param {{ entries: object, parameters: object, competences: object, clients: object } & object} deps */
export function createLixoCalcService({ entries, parameters, competences, clients, ...deps }) {
  async function gather(month) {
    const { valores, pesagens } = await entries.entriesAt(month);
    const params = {};
    for (const [name, key] of Object.entries(PARAMETER_KEYS)) params[name] = await parameters.valueAt(key, month);
    // E9.3 (DA-81): as pesagens lançadas no mês valem no lugar dos parâmetros; sem lançamento, o parâmetro vigente.
    const doMes = applyMonthValues(params, pesagens, PESAGEM_PARAM);
    const fromMonth = new Set(Object.values(PESAGEM_PARAM));
    const missing = Object.entries(PARAMETER_KEYS)
      .filter(([name]) => params[name] === null)
      .map(([name, key]) =>
        fromMonth.has(name) ? `${DEFINITION_BY_KEY.get(key).label} (lance no mês)` : DEFINITION_BY_KEY.get(key).label,
      );

    const distribuicao = await parameters.distributionAt('lixo.clientes', month);
    if (distribuicao === null) missing.push(DEFINITION_BY_KEY.get('lixo.clientes').label);

    const ajustes = (await competences.adjustmentsAt(month, RATEIO)).map(({ id, clienteId, tipo, valorCentavos }) => ({
      id,
      clienteId,
      tipo,
      valorCentavos,
    }));
    const clientes = (distribuicao ?? []).map(({ clienteId, percentual, extras }) => ({
      clienteId,
      pct: percentual,
      ajusteAdm: extras?.ajusteAdm ?? '0',
    }));
    return {
      month,
      faltando: missing, // parâmetros sem vigência no mês: o cálculo puro recusa (a foto registra assim mesmo)
      entries: { lixoG12: valores.lixoG12 ?? '0', lixoG3: valores.lixoG3 ?? '0', cadri: valores.cadri ?? '0' },
      params,
      // Só quando há: o hash dos meses sem pesagem lançada no mês continua o mesmo.
      ...(doMes.length > 0 ? { valoresDoMes: doMes } : {}),
      clientes,
      ajustes,
      // DA-52 e DA-53: a ordem do código próprio do cliente, para o desempate do maior resto.
      ordemClientes: await clientOrder(clients, [
        ...clientes.map((c) => c.clienteId),
        params.clienteDividido,
        params.clienteContrato,
        ...ajustes.map((a) => a.clienteId),
      ]),
    };
  }

  const service = createMonthCalcService({
    ...deps,
    competences,
    clients,
    rateio: RATEIO,
    module: 'lixo',
    entityPrefix: 'lixo',
    label: 'Lixo orgânico',
    masculino: true,
    gather,
    calculate: calculateLixo,
    clientIdsOf: (input) => [
      ...input.clientes.map((c) => c.clienteId),
      input.params.clienteDividido,
      input.params.clienteContrato,
      ...input.ajustes.map((a) => a.clienteId),
    ],
  });

  /** Nome curto do cliente que ocupa um papel no mês (o parâmetro do tipo cliente), ou null. */
  const roleClient = async (key, month) => {
    const id = await parameters.valueAt(key, month);
    return id ? ((await clients.getClient(id))?.shortName ?? null) : null;
  };

  return Object.freeze({
    ...service,
    /**
     * E9.3 (revisão, M2 e B1): os parâmetros vigentes que valem quando o mês não tem a pesagem lançada, e os clientes que
     * ocupam os papéis citados nos rótulos (item 5), para a tela mostrar ao lado dos campos.
     */
    async monthDefaults(month) {
      const pesagens = {};
      for (const [field, name] of Object.entries(PESAGEM_PARAM)) pesagens[field] = await parameters.valueAt(PARAMETER_KEYS[name], month);
      return {
        pesagens,
        papeis: {
          pesagemClienteG2g3: await roleClient(PARAMETER_KEYS.clienteDividido, month),
          pesagemClienteContrato: await roleClient(PARAMETER_KEYS.clienteContrato, month),
        },
      };
    },
  });
}

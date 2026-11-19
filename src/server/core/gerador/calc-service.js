// Cálculo do mês do gerador (docs/planos/e5-gerador-lixo.md, seção 1): junta os parâmetros vigentes, a divisão entre os
// clientes, as ocorrências e os ajustes da competência, e usa o serviço comum de cálculo do mês (versão, hash, trava DA-54,
// foto DA-49). As ocorrências entram no hash só por queda e retorno: regravar sem mudar não "desatualiza" o cálculo.
import { clientOrder } from '../shared/calculation-record.js';
import { createMonthCalcService } from '../shared/month-calc-service.js';
import { DEFINITION_BY_KEY } from '../parameters/definitions.js';
import { calculateGerador } from './calculation.js';
import { applyMonthValues } from '../shared/month-values.js';

const RATEIO = 'GERADOR';
const PARAMETER_KEYS = Object.freeze({
  litrosHora: 'gerador.litros_hora',
  kwHora: 'gerador.kw_hora',
  precoDiesel: 'gerador.preco_diesel',
  manutencaoKw: 'gerador.manutencao_kw',
  depreciacaoKw: 'gerador.depreciacao_kw',
});

/** @param {{ entries: object, parameters: object, competences: object, clients: object } & object} deps */
export function createGeradorCalcService({ entries, parameters, competences, clients, ...deps }) {
  async function gather(month) {
    const monthEntries = await entries.entriesAt(month);
    const params = {};
    for (const [name, key] of Object.entries(PARAMETER_KEYS)) params[name] = await parameters.valueAt(key, month);
    // E9.3 (DA-81, C8): o preço do diesel lançado no mês vale no lugar do parâmetro; sem lançamento, o parâmetro vigente.
    const doMes = applyMonthValues(params, monthEntries.valores, { precoDiesel: 'precoDiesel' });
    const missing = Object.entries(PARAMETER_KEYS)
      .filter(([name]) => params[name] === null)
      .map(([name, key]) =>
        name === 'precoDiesel' ? `${DEFINITION_BY_KEY.get(key).label} (lance no mês)` : DEFINITION_BY_KEY.get(key).label,
      );

    const distribuicao = await parameters.distributionAt('gerador.clientes', month);
    if (distribuicao === null) missing.push(DEFINITION_BY_KEY.get('gerador.clientes').label);

    const ajustes = (await competences.adjustmentsAt(month, RATEIO)).map(({ id, clienteId, tipo, valorCentavos }) => ({
      id,
      clienteId,
      tipo,
      valorCentavos,
    }));
    const clientes = (distribuicao ?? []).map(({ clienteId, percentual }) => ({ clienteId, pct: percentual }));
    return {
      month,
      faltando: missing, // parâmetros sem vigência no mês: o cálculo puro recusa (a foto registra assim mesmo)
      params,
      // Só quando há: o hash dos meses sem valor lançado no mês continua o mesmo.
      ...(doMes.length > 0 ? { valoresDoMes: doMes } : {}),
      clientes,
      ocorrencias: monthEntries.ocorrencias.map((o, index) => ({ id: `oc-${index + 1}`, queda: o.queda, retorno: o.retorno })),
      ajustes,
      // DA-52 e DA-53: a ordem do código próprio do cliente, para o desempate do maior resto.
      ordemClientes: await clientOrder(clients, [...clientes.map((c) => c.clienteId), ...ajustes.map((a) => a.clienteId)]),
    };
  }

  const service = createMonthCalcService({
    ...deps,
    competences,
    clients,
    rateio: RATEIO,
    module: 'gerador',
    entityPrefix: 'gerador',
    label: 'Gerador',
    masculino: true,
    gather,
    calculate: calculateGerador,
    clientIdsOf: (input) => [...input.clientes.map((c) => c.clienteId), ...input.ajustes.map((a) => a.clienteId)],
  });

  return Object.freeze({
    ...service,
    /** E9.3 (revisão, M2): o parâmetro vigente que vale quando o mês não tem o lançamento (para a tela mostrar ao lado). */
    async monthDefaults(month) {
      return { precoDiesel: await parameters.valueAt(PARAMETER_KEYS.precoDiesel, month) };
    },
  });
}

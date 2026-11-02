// Cálculo do gerador do G3 (docs/planos/e5-gerador-lixo.md, seção 1), reprodução de gerValorKw/gerHoras/gerCalc do SIGA v39.30
// (06:50-61, 165) com a DA-17: queda e retorno com DATA e hora (a virada de dia sai das datas e a duração ≥ 24 h existe; o
// SIGA só usa a hora). Cada cliente paga o seu % do total, num pool único do maior resto (o SIGA não arredonda). Função PURA:
// recebe os parâmetros vigentes, as ocorrências do mês e os ajustes já resolvidos. Racional exato; centavos no fim.
import { ValidationError } from '../shared/errors.js';
import { largestRemainder } from '../money/largest-remainder.js';
import { byClientOrder } from '../shared/calculation-record.js';
import { ZERO, add, compare, div, fromCents, fromDecimal, isZero, mul, ratio, sub, sum } from '../money/rational.js';

const HUNDRED = ratio(100n);
const MINUTES_PER_DAY = 24 * 60;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const shown = (value) => `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)} ${value.slice(11)}`;

/** Minutos desde 1970 de um horário local "AAAA-MM-DDTHH:MM" (só aritmética de calendário: nada de relógio nem fuso). */
export function minutesOf(text) {
  const match = DATE_TIME.exec(text ?? '');
  if (!match) throw new TypeError(`Data e hora inválidas: ${text}`);
  const [, year, month, day, hour, minute] = match.map(Number);
  return Date.UTC(year, month - 1, day, hour, minute) / 60_000;
}

/** Duração exata em horas (retorno − queda). */
export const hoursOf = (ocorrencia) => ratio(BigInt(minutesOf(ocorrencia.retorno) - minutesOf(ocorrencia.queda)), 60n);

/**
 * @param {{ params: { litrosHora: string, kwHora: string, precoDiesel: string, manutencaoKw: string, depreciacaoKw: string },
 *           ocorrencias: Array<{ id: string, queda: string, retorno: string }>,
 *           clientes: Array<{ clienteId: string, pct: string }>,
 *           ajustes: Array<{ id: string, clienteId: string, tipo: string, valorCentavos: string|null }>,
 *           ordemClientes?: string[] }} input
 */
export function calculateGerador({ params, ocorrencias, clientes, ajustes = [], ordemClientes, faltando }) {
  const erros = (faltando ?? []).map((label) => `Falta o parâmetro "${label}" vigente no mês.`);
  if (erros.length > 0) throw new ValidationError('calculation-blocked', `O cálculo não fecha: ${erros.join(' ')}`, { erros });
  const kwHora = fromDecimal(params.kwHora);
  if (isZero(kwHora)) erros.push('A geração do gerador (kW/h) é zero.');
  const somaPct = sum(clientes.map((c) => fromDecimal(c.pct)));
  if (clientes.length === 0) erros.push('Sem a divisão do gerador entre os clientes no mês.');
  else if (compare(somaPct, HUNDRED) !== 0) erros.push('A divisão do gerador entre os clientes não soma 100%.');
  if (erros.length > 0) {
    throw new ValidationError('calculation-blocked', `O cálculo não fecha: ${erros.join(' ')}`, { erros });
  }

  // 1. R$ por kW (06:50): diesel por kW + manutenção + depreciação.
  const litrosHora = fromDecimal(params.litrosHora);
  const dieselKw = mul(div(litrosHora, kwHora), fromDecimal(params.precoDiesel));
  const valorKw = add(add(dieselKw, fromDecimal(params.manutencaoKw)), fromDecimal(params.depreciacaoKw));

  // 2. Cada ocorrência (06:51-58): horas, litros, kW e valor.
  const avisos = [];
  const linhasOcorrencias = ocorrencias.map((o) => {
    const horas = hoursOf(o);
    if (compare(horas, ratio(BigInt(MINUTES_PER_DAY), 60n)) >= 0) {
      avisos.push({ codigo: 'queda-24h', nivel: 'AVISO', texto: `Ocorrência de ${shown(o.queda)} durou 24 horas ou mais.` });
    }

    return {
      id: o.id,
      queda: o.queda,
      retorno: o.retorno,
      horas,
      litros: mul(horas, litrosHora),
      kw: mul(horas, kwHora),
      valor: mul(mul(horas, kwHora), valorKw),
    };
  });
  // Revisão da E5 (B2): ocorrências sobrepostas (ex.: lançadas duas vezes) contam as duas, como no SIGA; AVISO para conferir.
  const byFall = [...ocorrencias].sort((a, b) => minutesOf(a.queda) - minutesOf(b.queda));
  for (let i = 1; i < byFall.length; i += 1) {
    if (minutesOf(byFall[i].queda) < minutesOf(byFall[i - 1].retorno)) {
      avisos.push({
        codigo: 'ocorrencias-sobrepostas',
        nivel: 'AVISO',
        texto: `A ocorrência de ${shown(byFall[i].queda)} começa antes do retorno da anterior: confira se não está repetida.`,
      });
    }
  }

  const total = sum(linhasOcorrencias.map((l) => l.valor));
  const totalLitros = sum(linhasOcorrencias.map((l) => l.litros));
  const totalKw = sum(linhasOcorrencias.map((l) => l.kw));
  if (ocorrencias.length === 0)
    avisos.push({ codigo: 'sem-ocorrencias', nivel: 'INFO', texto: 'Nenhuma ocorrência no mês: nada a cobrar.' });

  // 3. Cliente = total × % (06:165); pool único do maior resto. DA-52/53: desempate (e ordem das linhas) pelo código do cliente.
  const compareClients = byClientOrder(ordemClientes);
  const sorted = [...clientes].sort((a, b) => compareClients(a.clienteId, b.clienteId));
  const share = (c) => div(fromDecimal(c.pct), HUNDRED);
  const pool = largestRemainder(sorted.map((c) => ({ key: c.clienteId, exact: mul(total, share(c)) })));
  const lines = new Map(
    sorted.map((c) => [
      c.clienteId,
      {
        clienteId: c.clienteId,
        pct: fromDecimal(c.pct),
        litros: mul(totalLitros, share(c)),
        kw: mul(totalKw, share(c)),
        componentes: [
          { clienteId: c.clienteId, componente: 'gerador', exato: mul(total, share(c)), centavos: pool.cents.get(c.clienteId) },
        ],
      },
    ]),
  );

  // 4. Ajustes em R$ da competência (DA-42) fora do pool, como no G1+G2.
  for (const a of ajustes.filter((item) => item.tipo === 'VALOR' && item.valorCentavos !== null)) {
    if (!lines.has(a.clienteId)) lines.set(a.clienteId, { clienteId: a.clienteId, pct: ZERO, litros: ZERO, kw: ZERO, componentes: [] });
    lines.get(a.clienteId).componentes.push({
      clienteId: a.clienteId,
      componente: `ajuste:${a.id}`,
      exato: fromCents(a.valorCentavos),
      centavos: BigInt(a.valorCentavos),
    });
  }

  const linhas = [...lines.keys()].sort(compareClients).map((id) => {
    const line = lines.get(id);
    return { ...line, exato: sum(line.componentes.map((c) => c.exato)), centavos: line.componentes.reduce((t, c) => t + c.centavos, 0n) };
  });
  const totalCobrado = sum(linhas.map((l) => l.exato));
  return {
    dieselKw,
    valorKw,
    ocorrencias: linhasOcorrencias,
    total,
    totalLitros,
    totalKw,
    totalCentavos: pool.total,
    linhas,
    totalCobrado,
    totalCobradoCentavos: linhas.reduce((t, l) => t + l.centavos, 0n),
    diferenca: sub(totalCobrado, total),
    avisos,
  };
}

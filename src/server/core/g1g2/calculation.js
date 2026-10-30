// Cálculo da Energia G1+G2 (docs/planos/e3-energia-g1g2.md, seção 3), reprodução de energiaTarifa do SIGA v39.30
// (16:13-23, 247-249) com as correções do plano: só as categorias VIGENTES no mês entram no total (o SIGA soma qualquer chave
// gravada), e a soma dos clientes fecha EXATA com o total de custos (pool único do maior resto; o SIGA passa 1 centavo em
// set/2026). Função PURA: recebe o cadastro do mês, as entradas e os ajustes já resolvidos. Racional exato; centavos no fim.
import { ValidationError } from '../shared/errors.js';
import { largestRemainder } from '../money/largest-remainder.js';
import { byClientOrder } from '../shared/calculation-record.js';
import { ZERO, compare, div, fromCents, fromDecimal, isZero, mul, sub, sum, toFixed } from '../money/rational.js';
import { formatarNumeroPtBr } from '../../../shared/numero-ptbr.js';

const dec = (text) => (text === null || text === undefined ? ZERO : fromDecimal(text));
const positive = (value) => compare(value, ZERO) > 0;

/**
 * @param {{ month: string, setup: { categorias: object[] }, entries: { custos: object[], consumos: object[] },
 *           ajustes: Array<{ id: string, clienteId: string, tipo: string, valorCentavos: string|null, kwh: string|null }> }} input
 */
export function calculateG1G2({ setup, entries, ajustes, ordemClientes }) {
  // 1. Total de custos: só as categorias que valem no mês (16:13-14, corrigido).
  const costs = new Map(entries.custos.map((row) => [row.categoriaId, dec(row.valor)]));
  const totalCustos = sum(setup.categorias.map((category) => costs.get(category.id) ?? ZERO));

  // 2-3. kWh total e tarifa (16:16-23). Sem kWh o cálculo não fecha (como a falta de tarifa do G3, DA-08).
  const totalKwh = sum(entries.consumos.map((row) => dec(row.kwh)));
  if (!positive(totalKwh)) {
    throw new ValidationError('calculation-blocked', 'O cálculo não fecha: lance o kWh dos clientes do mês (o total de kWh é zero).', {
      erros: ['Sem kWh no mês.'],
    });
  }

  const tarifa = div(totalCustos, totalKwh);

  // 4. Cliente = kWh × tarifa; pool único do maior resto: Σ clientes = total de custos, exato.
  // DA-52: desempate (e ordem das linhas) pelo cadastro de clientes, nunca pela ordem digitada.
  const compareClients = byClientOrder(ordemClientes);
  const consumos = [...entries.consumos].sort((a, b) => compareClients(a.clienteId, b.clienteId));
  const order = consumos.map((row) => row.clienteId);
  const pool = largestRemainder(consumos.map((row) => ({ key: row.clienteId, exact: mul(dec(row.kwh), tarifa) })));
  const lines = new Map(
    entries.consumos.map((row) => [
      row.clienteId,
      {
        clienteId: row.clienteId,
        kwh: dec(row.kwh),
        kwhExibicao: null,
        pct: div(dec(row.kwh), totalKwh), // 6. % pelo kWh real (DA-22, 16:248)
        componentes: [
          { clienteId: row.clienteId, componente: 'consumo', exato: mul(dec(row.kwh), tarifa), centavos: pool.cents.get(row.clienteId) },
        ],
      },
    ]),
  );

  // 5. Ajustes em R$ (DA-42) fora do pool; kWh de exibição (DA-22) só muda o kWh mostrado, e só para quem tem consumo no mês
  // (revisão da E3, B3: a ordem dos ajustes não decide mais — primeiro todos os em R$, depois os de kWh).
  const avisos = [];
  for (const a of ajustes.filter((item) => item.tipo === 'VALOR' && item.valorCentavos !== null)) {
    if (!lines.has(a.clienteId)) {
      lines.set(a.clienteId, { clienteId: a.clienteId, kwh: ZERO, kwhExibicao: null, pct: ZERO, componentes: [] });
      order.push(a.clienteId);
    }

    lines.get(a.clienteId).componentes.push({
      clienteId: a.clienteId,
      componente: `ajuste:${a.id}`,
      exato: fromCents(a.valorCentavos),
      centavos: BigInt(a.valorCentavos),
    });
  }

  const hasConsumption = (clientId) => entries.consumos.some((row) => row.clienteId === clientId);
  for (const a of ajustes.filter((item) => item.tipo === 'KWH_EXIBICAO' && item.kwh !== null)) {
    if (hasConsumption(a.clienteId)) {
      lines.get(a.clienteId).kwhExibicao = dec(a.kwh); // o último lançado vale
    } else {
      avisos.push({
        codigo: 'kwh-exibicao-sem-consumo',
        nivel: 'AVISO',
        clienteId: a.clienteId,
        texto: 'kWh de exibição para um cliente sem consumo no mês: não aparece.',
      });
    }
  }

  const linhas = [...order].sort(compareClients).map((id) => {
    const line = lines.get(id);
    return {
      ...line,
      exato: sum(line.componentes.map((c) => c.exato)),
      centavos: line.componentes.reduce((total, c) => total + c.centavos, 0n),
    };
  });
  const totalCobrado = sum(linhas.map((l) => l.exato));
  const totalCobradoCentavos = linhas.reduce((total, l) => total + l.centavos, 0n);

  // Revisão da E3 (B4): zero e negativo são casos diferentes.
  if (isZero(totalCustos)) {
    avisos.push({ codigo: 'sem-custos', nivel: 'AVISO', texto: 'Nenhum custo lançado nas categorias do mês: a tarifa é zero.' });
  } else if (!positive(totalCustos)) {
    avisos.push({
      codigo: 'custos-negativos',
      nivel: 'AVISO',
      texto: 'O total de custos do mês é negativo: os clientes ficam com crédito.',
    });
  }

  for (const category of setup.categorias.filter((c) => !costs.has(c.id))) {
    avisos.push({ codigo: 'categoria-sem-valor', nivel: 'INFO', texto: `Categoria "${category.nome}" sem valor no mês (conta zero).` });
  }

  const ignored = entries.custos.filter((row) => !setup.categorias.some((c) => c.id === row.categoriaId));
  if (ignored.length > 0) {
    const value = sum(ignored.map((row) => dec(row.valor)));
    avisos.push({
      codigo: 'custo-fora-do-cadastro',
      nivel: 'AVISO',
      texto: `R$ ${formatarNumeroPtBr(toFixed(value, 2), { casas: 2 })} lançados em categorias que não valem mais no mês ficaram fora do total.`,
    });
  }

  return {
    tarifa,
    totalCustos,
    totalKwh,
    linhas,
    totalCobrado,
    totalCobradoCentavos,
    totalCustosCentavos: pool.total,
    diferenca: sub(totalCobrado, totalCustos),
    avisos,
  };
}

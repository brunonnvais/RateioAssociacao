// Excel interno de cada rateio (E6, docs/planos/e6-saidas-conferencia.md, seção 4; SIGA 15:749, 16:122, 07:770, 07:411, 18:735):
// todos os nomes (uso interno), as entradas, o cálculo com FÓRMULAS VIVAS onde o SIGA tem (tarifa, kWh × tarifa, total × %,
// somas, taxa adm., checagem de 100%) e, ao lado, o valor cobrado pelo sistema (centavos) e a diferença, para conferir. Monta
// só o modelo (abas, linhas, células); o adapter escreve com o SheetJS. Puro (os dados vêm dos serviços).
import { add, div, fromDecimal, isZero, mul, ratio, sub, ZERO } from '../money/rational.js';
import { monthLabel } from '../shared/vigencia.js';
import { exact } from '../documents/document-model.js';
import { at, cents, createSheet, FORMAT, formula, num } from './sheet.js';
import { costOfRow } from '../g1g2/calculation.js';
import { formatarNumeroPtBr } from '../../../shared/numero-ptbr.js';

const dec = (text) => (text === null || text === undefined ? ZERO : fromDecimal(text));
const componentSum = (line, predicate) => line.componentes.filter(predicate).reduce((t, c) => add(t, exact(c.exato)), ZERO);
const DESTINOS = Object.freeze({ CLIENTE: 'cliente', DISTRIBUICAO: 'divisão entre clientes' });
const isAdjustment = (c) => c.componente.startsWith('ajuste:');
const adjustmentsOf = (lines) => lines.reduce((t, line) => add(t, componentSum(line, isAdjustment)), ZERO);
/** Cobrado em centavos − o total exato do mês: o que sobra são os ajustes manuais (e o arredondamento da linha, se houver). */
const chargedMinus = (r, total) => sub(ratio(BigInt(r.totalCobradoCentavos), 100n), exact(total));
const CHECK_LABEL = (what) => `CONFERÊNCIA: cobrado − ${what} (= ajustes manuais + arredondamento)`;

/**
 * @param {{ clients: { getClient(id: string): Promise<object|null> },
 *           setups: { G1G2: { setupAt(month: string): Promise<{ categorias: object[] }> } },
 *           abl: { documentData(month: string): Promise<object[]> },
 *           competences?: { adjustmentsAt(month: string, rateio: string): Promise<object[]> },
 *           loginOf?: (userId: string) => Promise<string|null> }} deps
 */
export function createSpreadsheetBuilders({ clients, setups, abl, competences = null, loginOf = async () => null }) {
  const name = async (id) => (id ? ((await clients.getClient(id))?.shortName ?? '(cliente removido)') : '—');
  const title = (sheet, text, month) => {
    sheet.add([`${text} — ${monthLabel(month)}`]);
    sheet.add(['Uso interno: contém o nome de todos os clientes. Gerado pelo sistema Pulso a partir do mês fechado.']);
    sheet.add([]);
  };

  const when = (iso) =>
    new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

  /** Aba "Ajustes" (Bruno, 04/11/2026): os ajustes do mês um a um — cliente, valor, justificativa, autor, data e o mês que corrige. */
  async function adjustmentsSheet(month, rateio, calc) {
    const adjustments = competences ? await competences.adjustmentsAt(month, rateio) : [];
    // Revisão de 07/11/2026 (1.2): num rateio cujo cálculo não usa ajuste (o ABL, até a DA-74), a aba só existe se houver ajuste
    // lançado antes da correção, e diz que ele não entrou em nenhum valor.
    const applied = competences?.adjustmentsApply?.(rateio) ?? true;
    if (!applied && adjustments.length === 0) return null;
    // Revisão da E7.2 (B5): no lixo, o ajuste do cliente do contrato sempre aparece no documento dele (DA-63).
    const contract = rateio === 'LIXO' ? calc?.resultado?.linhas?.find((l) => l.papel === 'CONTRATO')?.clienteId : null;
    const sheet = createSheet(applied ? 'Ajustes' : 'Ajustes (não aplicados)', [30, 16, 60, 24, 18, 16, 12]);
    title(sheet, applied ? 'Ajustes manuais do mês' : 'Ajustes NÃO APLICADOS: este rateio não usa ajuste; nenhum valor mudou', month);
    sheet.add(['Cliente', 'Valor', 'Justificativa', 'Autor', 'Data', 'Corrige o mês', 'No demonstrativo']);
    if (adjustments.length === 0) sheet.add(['Nenhum ajuste neste mês.']);
    for (const a of adjustments) {
      sheet.add([
        await name(a.clienteId),
        a.tipo === 'VALOR' ? cents(a.valorCentavos) : `${formatarNumeroPtBr(a.kwh)} kWh (exibição)`,
        a.justificativa,
        (await loginOf(a.criadoPor)) ?? '—',
        when(a.criadoEm),
        a.mesReferencia ? monthLabel(a.mesReferencia) : '—',
        a.mostrar ? 'Sim' : a.clienteId === contract ? 'Sim (contrato fixo)' : 'Não',
      ]);
    }

    return sheet;
  }

  const withAdjustments = (builders) =>
    Object.freeze(
      Object.fromEntries(
        Object.entries(builders).map(([rateio, build]) => [
          rateio,
          async (context) => {
            const model = await build(context);
            const sheet = await adjustmentsSheet(context.month, rateio, context.calc);
            return { ...model, abas: sheet ? [...model.abas, sheet] : model.abas };
          },
        ]),
      ),
    );

  return withAdjustments({
    async G1G2({ month, calc, snapshot }) {
      const r = calc.resultado;
      const sheet = createSheet('Rateio Energia G1+G2', [44, 16, 14, 18, 18, 14, 14]);
      title(sheet, 'Rateio de energia elétrica — G1+G2', month);
      const setup = await setups.G1G2.setupAt(month);
      // DA-23: na manutenção G1/G2, o custo é o total do serviço × o % (o mesmo do cálculo); o detalhe vem embaixo.
      const rows = new Map(snapshot.entradas.entries.custos.map((row) => [row.categoriaId, row]));
      sheet.add(['CUSTOS DO MÊS', 'Valor']);
      const firstCost = sheet.linhas.length + 1;
      for (const c of setup.categorias) sheet.add([c.descricaoCliente || c.nome, num(rows.has(c.id) ? costOfRow(rows.get(c.id)) : ZERO)]);
      const lastCost = sheet.linhas.length;
      const maintenance = [...rows.values()].filter((row) => row.pctManutencao !== undefined && row.pctManutencao !== null);
      const totalRow = sheet.add(['TOTAL DOS CUSTOS', formula(`SUM(${at(1, firstCost)}:${at(1, lastCost)})`, num(exact(r.totalCustos)))]);
      // Clientes começam 5 linhas abaixo do total: kWh total, tarifa, linha em branco e o cabeçalho.
      const firstClient = totalRow + 5;
      const lastClient = firstClient + r.linhas.length - 1;
      const kwhRow = sheet.add([
        'kWh total',
        formula(`SUM(${at(1, firstClient)}:${at(1, lastClient)})`, num(exact(r.totalKwh)), FORMAT.kwh),
      ]);
      const rateRow = sheet.add(['Tarifa (R$/kWh)', formula(`${at(1, totalRow)}/${at(1, kwhRow)}`, num(exact(r.tarifa)), FORMAT.rate)]);
      sheet.add([]);
      sheet.add(['Cliente', 'kWh', '% do consumo', 'Valor (kWh × tarifa)', 'Ajustes manuais', 'Cobrado (sistema)', 'Diferença']);
      for (const line of r.linhas) {
        const row = sheet.linhas.length + 1;
        const kwh = line.kwh ? exact(line.kwh) : ZERO; // cliente só com ajuste manual não tem kWh
        const adjustments = componentSum(line, isAdjustment);
        sheet.add([
          await name(line.clienteId),
          formula('', num(kwh), FORMAT.kwh),
          formula(`${at(1, row)}/${at(1, kwhRow, true)}`, num(div(kwh, exact(r.totalKwh))), FORMAT.pct),
          formula(`${at(1, row)}*${at(1, rateRow, true)}`, num(mul(kwh, exact(r.tarifa)))),
          num(adjustments),
          cents(line.centavos),
          formula(
            `${at(5, row)}-${at(3, row)}-${at(4, row)}`,
            num(sub(sub(ratio(BigInt(line.centavos), 100n), mul(kwh, exact(r.tarifa))), adjustments)),
          ),
        ]);
      }

      const sumRow = sheet.linhas.length + 1;
      sheet.add([
        'TOTAL',
        formula(`SUM(${at(1, firstClient)}:${at(1, lastClient)})`, num(exact(r.totalKwh)), FORMAT.kwh),
        null,
        formula(`SUM(${at(3, firstClient)}:${at(3, lastClient)})`, num(exact(r.totalCustos))),
        formula(`SUM(${at(4, firstClient)}:${at(4, lastClient)})`, num(adjustmentsOf(r.linhas))),
        formula(`SUM(${at(5, firstClient)}:${at(5, lastClient)})`, cents(r.totalCobradoCentavos)),
      ]);
      sheet.add([]);
      sheet.add([CHECK_LABEL('total dos custos'), formula(`${at(5, sumRow)}-${at(1, totalRow)}`, num(chargedMinus(r, r.totalCustos)))]);
      if (maintenance.length > 0) {
        sheet.add([]);
        sheet.add(['MANUTENÇÃO G1/G2 (DA-23)', 'Total do serviço', '% do G1/G2', 'Parte do G1/G2', 'Justificativa']);
        for (const row of maintenance) {
          const line = sheet.linhas.length + 1;
          const category = setup.categorias.find((c) => c.id === row.categoriaId);
          sheet.add([
            category?.descricaoCliente || category?.nome || '(categoria fora do cadastro do mês)',
            num(dec(row.valor)),
            `${formatarNumeroPtBr(row.pctManutencao)}%`,
            formula(`${at(1, line)}*${row.pctManutencao}/100`, num(costOfRow(row))),
            row.justificativaManutencao ?? '',
          ]);
        }
      }

      return { nome: `Rateio-Energia-G1G2-${month}`, abas: [sheet] };
    },

    async G3({ month, calc, snapshot }) {
      const r = calc.resultado;
      const { setup, entries, params } = snapshot.entradas;
      const sheet = createSheet('Rateio Financeiro G3', [40, 14, 14, 16, 14, 14, 14, 14, 16, 16, 14]);
      title(sheet, 'Rateio financeiro de energia — G3', month);
      sheet.add(['FATURA E TARIFA', 'Valor']);
      const invoiceRow = sheet.add(['Fatura ENEL + Mercado Livre (R$)', num(exact(r.totalFatura))]);
      const kwhRow = sheet.add(['kWh da fatura (ponta + fora ponta)', formula('', num(exact(r.kwhFatura)), FORMAT.kwh)]);
      const rateRow = sheet.add(['Tarifa (R$/kWh)', formula(`${at(1, invoiceRow)}/${at(1, kwhRow)}`, num(exact(r.tarifa)), FORMAT.rate)]);
      sheet.add([]);
      sheet.add(['CUSTOS QUE ENTRAM EM [A]', 'Valor']);
      const costs = new Map(entries.custos.map((row) => [row.categoriaId, dec(row.valor)]));
      const firstA = sheet.linhas.length + 1;
      for (const c of setup.categorias.filter((x) => x.entraEmA)) sheet.add([c.nome, num(costs.get(c.id) ?? ZERO)]);
      const aRow = sheet.add(['Total [A]', formula(`SUM(${at(1, firstA)}:${at(1, sheet.linhas.length)})`, num(exact(r.A)))]);
      sheet.add([]);
      sheet.add(['RELÓGIOS', 'Destino', 'kWh', 'R$ (kWh × tarifa)']);
      const firstMeter = sheet.linhas.length + 1;
      for (const m of r.relogios.filter((x) => x.cobrado)) {
        const row = sheet.linhas.length + 1;
        sheet.add([
          m.nome,
          DESTINOS[m.destino] ?? m.destino,
          formula('', num(exact(m.kwh)), FORMAT.kwh),
          formula(`${at(2, row)}*${at(1, rateRow, true)}`, num(exact(m.valor))),
        ]);
      }

      const lastMeter = sheet.linhas.length;
      for (const m of r.relogios.filter((x) => !x.cobrado))
        sheet.add([m.nome, 'não cobrado', formula('', num(exact(m.kwh)), FORMAT.kwh), '—']);
      const bRow = sheet.add([
        'Total [B] (relógios cobrados)',
        null,
        null,
        formula(lastMeter >= firstMeter ? `SUM(${at(3, firstMeter)}:${at(3, lastMeter)})` : '0', num(exact(r.B))),
      ]);
      const cRow = sheet.add(['[C] = A − B', formula(`${at(1, aRow)}-${at(3, bRow)}`, num(exact(r.C)))]);
      const m85Row = sheet.add(['Manutenção 85% G3', num(exact(r.manutencao85))]);
      const baseRow = sheet.add([
        'Base C − manutenção (cliente do parâmetro)',
        formula(`${at(1, cRow)}-${at(1, m85Row)}`, num(exact(r.baseMenos85))),
      ]);
      const vucRow = sheet.add(['VUC', num(exact(r.vuc.valor))]);
      const manRow = sheet.add(['Manutenção designada', num(exact(r.manutencaoDesignada))]);
      const costRow = sheet.add(['Custo total', formula(`${at(1, aRow)}+${at(1, vucRow)}+${at(1, manRow)}`, num(exact(r.custoTotal)))]);
      sheet.add([]);
      sheet.add([
        'Cliente',
        'CM % usado',
        'Base',
        'Consumo (base × CM %)',
        'VUC',
        'Manut. designada',
        'Relógios',
        'Ajustes',
        'Total',
        'Cobrado (sistema)',
        'Diferença',
      ]);
      const firstClient = sheet.linhas.length + 1;
      for (const line of r.linhas) {
        const row = sheet.linhas.length + 1;
        const own = (prefix) => componentSum(line, (c) => c.componente.startsWith(prefix));
        const isBase85 = params.clienteBaseMenos85 === line.clienteId;
        const consumption = componentSum(line, (c) => c.componente === 'consumo');
        sheet.add([
          await name(line.clienteId),
          line.pct ? formula('', num(exact(line.pct)), FORMAT.pct) : null,
          line.base ? formula(isBase85 ? at(1, baseRow, true) : at(1, cRow, true), num(exact(line.base))) : null,
          line.pct ? formula(`${at(2, row)}*${at(1, row)}`, num(consumption)) : 0,
          num(own('vuc')),
          num(own('manutencao_designada')),
          num(own('relogio:')),
          num(componentSum(line, isAdjustment)),
          formula(`SUM(${at(3, row)}:${at(7, row)})`, num(exact(line.exato))),
          cents(line.centavos),
          formula(`${at(9, row)}-${at(8, row)}`, num(sub(ratio(BigInt(line.centavos), 100n), exact(line.exato)))),
        ]);
      }

      const lastClient = sheet.linhas.length;
      const usedPct = r.linhas.reduce((t, line) => (line.pct ? add(t, exact(line.pct)) : t), ZERO);
      const sumRow = sheet.add([
        'TOTAL',
        formula(`SUM(${at(1, firstClient)}:${at(1, lastClient)})`, num(usedPct), FORMAT.pct),
        null,
        null,
        null,
        null,
        null,
        null,
        formula(`SUM(${at(8, firstClient)}:${at(8, lastClient)})`, num(exact(r.totalCobrado))),
        formula(`SUM(${at(9, firstClient)}:${at(9, lastClient)})`, cents(r.totalCobradoCentavos)),
      ]);
      sheet.add([]);
      // QA da E6 (partes 1 e 2): a conferência em três linhas, com a BASE DE CADA LINHA (o cliente do parâmetro usa C −
      // manutenção 85%). "Consumo a 100%" = o que as bases pagariam com o CM % somando 100% = Σ consumo ÷ Σ CM % usado.
      //   excedente do CM % (DA-01) = Σ consumo − consumo a 100%;  base C − manutenção = consumo a 100% − [C];
      //   ajustes manuais + arredondamento = o resto (cobrado − custo total − as duas acima).
      const consumption = r.linhas.reduce(
        (t, line) =>
          add(
            t,
            componentSum(line, (c) => c.componente === 'consumo'),
          ),
        ZERO,
      );
      const at100 = isZero(usedPct) ? ZERO : div(consumption, usedPct);
      const consumptionSum = `SUM(${at(3, firstClient)}:${at(3, lastClient)})`;
      const pctSum = `SUM(${at(1, firstClient)}:${at(1, lastClient)})`;
      const excess = sub(consumption, at100);
      const baseEffect = sub(at100, exact(r.C));
      const excessRow = sheet.add([
        'Excedente do CM % (DA-01): consumo cobrado − consumo a 100% (base de cada linha)',
        formula(isZero(usedPct) ? '0' : `${consumptionSum}-${consumptionSum}/${pctSum}`, num(excess)),
      ]);
      const baseEffectRow = sheet.add([
        'Base C − manutenção do cliente do parâmetro: consumo a 100% − [C]',
        formula(isZero(usedPct) ? `0-${at(1, cRow)}` : `${consumptionSum}/${pctSum}-${at(1, cRow)}`, num(baseEffect)),
      ]);
      sheet.add([
        'Ajustes manuais + arredondamento: cobrado − custo total − as duas linhas acima',
        formula(
          `${at(9, sumRow)}-${at(1, costRow)}-${at(1, excessRow)}-${at(1, baseEffectRow)}`,
          num(sub(sub(chargedMinus(r, r.custoTotal), excess), baseEffect)),
        ),
      ]);
      // Revisão da E6 (B5): no modo NORMALIZADO o CM % usado soma 100%; a soma dos % oficiais fica numa célula própria.
      sheet.add(['Soma do CM % oficial (DA-01: pode passar de 100%)', formula('', num(exact(r.somaPct)), FORMAT.pct)]);
      if (r.normalizado) sheet.add(['Modo NORMALIZADO: o CM % usado é o oficial ÷ a soma dos oficiais']);
      return { nome: `Rateio-Financeiro-Energia-G3-${month}`, abas: [sheet] };
    },

    async GERADOR({ month, calc, snapshot }) {
      const r = calc.resultado;
      const p = snapshot.entradas.params;
      const sheet = createSheet('Relatório Gerador', [34, 18, 18, 12, 14, 14, 16, 16]);
      title(sheet, 'Rateio da usina de geradores — G3', month);
      sheet.add(['BASE DE CÁLCULO', 'Valor']);
      const lRow = sheet.add(['Consumo (L/h)', formula('', num(dec(p.litrosHora)), FORMAT.kwh)]);
      const kRow = sheet.add(['Geração (kW/h)', formula('', num(dec(p.kwHora)), FORMAT.kwh)]);
      const pRow = sheet.add(['Preço do diesel (R$/L)', formula('', num(dec(p.precoDiesel)), FORMAT.rate)]);
      const mRow = sheet.add(['Manutenção (R$/kW)', formula('', num(dec(p.manutencaoKw)), FORMAT.rate)]);
      const dRow = sheet.add(['Depreciação (R$/kW)', formula('', num(dec(p.depreciacaoKw)), FORMAT.rate)]);
      const dieselRow = sheet.add([
        'Diesel por kW',
        formula(`${at(1, lRow)}/${at(1, kRow)}*${at(1, pRow)}`, num(exact(r.dieselKw)), FORMAT.rate),
      ]);
      const vkRow = sheet.add([
        'Valor do kW (R$)',
        formula(`${at(1, dieselRow)}+${at(1, mRow)}+${at(1, dRow)}`, num(exact(r.valorKw)), FORMAT.rate),
      ]);
      sheet.add([]);
      sheet.add(['Queda', 'Retorno', 'Horas', 'Litros', 'kW', 'R$']);
      const firstOc = sheet.linhas.length + 1;
      for (const o of r.ocorrencias) {
        const row = sheet.linhas.length + 1;
        sheet.add([
          o.queda.replace('T', ' '),
          o.retorno.replace('T', ' '),
          formula('', num(exact(o.horas)), FORMAT.hours),
          formula(`${at(2, row)}*${at(1, lRow, true)}`, num(exact(o.litros)), FORMAT.kwh),
          formula(`${at(2, row)}*${at(1, kRow, true)}`, num(exact(o.kw)), FORMAT.kwh),
          formula(`${at(4, row)}*${at(1, vkRow, true)}`, num(exact(o.valor))),
        ]);
      }

      const lastOc = sheet.linhas.length;
      const sumOc = (col, value, z) => formula(lastOc >= firstOc ? `SUM(${at(col, firstOc)}:${at(col, lastOc)})` : '0', value, z);
      const totalRow = sheet.add([
        'TOTAL DO MÊS',
        null,
        null,
        sumOc(3, num(exact(r.totalLitros)), FORMAT.kwh),
        sumOc(4, num(exact(r.totalKw)), FORMAT.kwh),
        sumOc(5, num(exact(r.total))),
      ]);
      sheet.add([]);
      sheet.add(['Cliente', '%', 'Total × %', 'Ajustes manuais', 'Cobrado (sistema)', 'Diferença']);
      const firstClient = sheet.linhas.length + 1;
      for (const line of r.linhas) {
        const row = sheet.linhas.length + 1;
        const share = div(exact(line.pct), ratio(100n));
        const adjustments = componentSum(line, isAdjustment);
        sheet.add([
          await name(line.clienteId),
          formula('', num(share), FORMAT.pct),
          formula(`${at(5, totalRow, true)}*${at(1, row)}`, num(mul(exact(r.total), share))),
          num(adjustments),
          cents(line.centavos),
          formula(
            `${at(4, row)}-${at(2, row)}-${at(3, row)}`,
            num(sub(sub(ratio(BigInt(line.centavos), 100n), mul(exact(r.total), share)), adjustments)),
          ),
        ]);
      }

      const lastClient = sheet.linhas.length;
      sheet.add([
        'TOTAL',
        formula(`SUM(${at(1, firstClient)}:${at(1, lastClient)})`, 1, FORMAT.pct),
        formula(`SUM(${at(2, firstClient)}:${at(2, lastClient)})`, num(exact(r.total))),
        formula(`SUM(${at(3, firstClient)}:${at(3, lastClient)})`, num(adjustmentsOf(r.linhas))),
        formula(`SUM(${at(4, firstClient)}:${at(4, lastClient)})`, cents(r.totalCobradoCentavos)),
      ]);
      sheet.add([
        'Checagem da divisão',
        formula(
          `IF(ROUND(SUM(${at(1, firstClient)}:${at(1, lastClient)}),4)=1,"✓ soma 100%","⚠ soma diferente de 100%")`,
          '✓ soma 100%',
          '@',
        ),
      ]);
      return { nome: `Relatorio-Rateio-Gerador-${month}`, abas: [sheet] };
    },

    async LIXO({ month, calc, snapshot }) {
      const r = calc.resultado;
      const { entries, params } = snapshot.entradas;
      const sheet = createSheet('Rateio Lixo', [24, 26, 12, 16, 16, 16, 18, 16, 16, 18, 14]);
      title(sheet, 'Rateio de lixo orgânico e controle de pragas', month);
      sheet.add(['VALOR DE ENTRADA', 'Valor']);
      const g12Row = sheet.add(['Lixo orgânico G1/G2', num(dec(entries.lixoG12))]);
      const g3Row = sheet.add(['Lixo orgânico G3', num(dec(entries.lixoG3))]);
      const camRow = sheet.add(['Caminhão', num(dec(params.caminhao))]);
      const pragRow = sheet.add(['Controle de pragas', num(dec(params.pragas))]);
      const cadriRow = sheet.add(['CADRI (taxa da prefeitura)', num(dec(entries.cadri))]);
      const admPctRow = sheet.add(['Taxa adm. (%)', formula('', num(div(dec(params.admPct), ratio(100n))), FORMAT.pct)]);
      const lixoRow = sheet.add(['Lixo a ratear (G1/G2 + G3)', formula(`${at(1, g12Row)}+${at(1, g3Row)}`, num(exact(r.lixo)))]);
      const admRow = sheet.add([
        'Taxa adm. (sobre lixo + caminhão + pragas)',
        formula(`(${at(1, lixoRow)}+${at(1, camRow)}+${at(1, pragRow)})*${at(1, admPctRow)}`, num(exact(r.admValor))),
      ]);
      const poolRow = sheet.add([
        'Pool ADM (caminhão + pragas + taxa adm. + CADRI)',
        formula(`${at(1, camRow)}+${at(1, pragRow)}+${at(1, admRow)}+${at(1, cadriRow)}`, num(exact(r.pool))),
      ]);
      const totalRow = sheet.add(['TOTAL A RATEAR', formula(`${at(1, lixoRow)}+${at(1, poolRow)}`, num(exact(r.total)))]);
      sheet.add([]);
      sheet.add([
        'Papel',
        'Cliente',
        '%',
        '(A) Lixo',
        '(B) Via',
        '(C) ADM',
        'Ajuste do contrato',
        'Ajustes manuais',
        'Total',
        'Cobrado (sistema)',
        'Diferença',
      ]);
      const roles = { G1G2: 'Bloco G1/G2', DIVIDIDO: 'Dividido G2/G3', CONTRATO: 'Contrato fixo' };
      const firstClient = sheet.linhas.length + 1;
      for (const line of r.linhas) {
        const row = sheet.linhas.length + 1;
        const col = (name_) => num(componentSum(line, (c) => c.componente === name_));
        sheet.add([
          line.papel ? roles[line.papel] : 'Só ajuste manual',
          await name(line.clienteId),
          line.pct ? formula('', num(div(exact(line.pct), ratio(100n))), FORMAT.pct) : null,
          col('lixo'),
          col('via'),
          col('adm'),
          col('contrato'),
          num(componentSum(line, isAdjustment)),
          formula(`SUM(${at(3, row)}:${at(7, row)})`, num(exact(line.exato))),
          cents(line.centavos),
          formula(`${at(9, row)}-${at(8, row)}`, num(sub(ratio(BigInt(line.centavos), 100n), exact(line.exato)))),
        ]);
      }

      const lastClient = sheet.linhas.length;
      const sum = (col, value) => formula(`SUM(${at(col, firstClient)}:${at(col, lastClient)})`, value);
      const colTotal = (name_) =>
        num(
          r.linhas.reduce(
            (t, line) =>
              add(
                t,
                componentSum(line, (c) => c.componente === name_),
              ),
            ZERO,
          ),
        );
      const sumRow = sheet.add([
        'TOTAL',
        null,
        null,
        sum(3, colTotal('lixo')),
        sum(4, colTotal('via')),
        sum(5, colTotal('adm')),
        sum(6, colTotal('contrato')),
        sum(7, num(adjustmentsOf(r.linhas))),
        sum(8, num(exact(r.totalCobrado))),
        sum(9, cents(r.totalCobradoCentavos)),
      ]);
      sheet.add([]);
      sheet.add([CHECK_LABEL('total a ratear'), formula(`${at(9, sumRow)}-${at(1, totalRow)}`, num(chargedMinus(r, r.total)))]);
      if (r.divisaoDividido) {
        sheet.add(['Cliente dividido: parte G2 (informativa)', cents(r.divisaoDividido.g2.centavos)]);
        sheet.add(['Cliente dividido: parte G3 (informativa)', cents(r.divisaoDividido.g3.centavos)]);
      }

      return { nome: `Relatorio-Rateio-Lixo-${month}`, abas: [sheet] };
    },

    async ABL({ month }) {
      // NSI-38 (SIGA v39.49): como o relatório do SIGA — Valor Inicial (a parte do cliente antes do gross-up), Valor Final e
      // "TX_ADM + Imposto Embutidos" = Valor Final − Valor Inicial, por cliente, no SUBTOTAL de cada OPS e no TOTAL GERAL.
      const sheet = createSheet('Relatório de Conferência', [30, 14, 22, 14, 16, 16, 18, 8, 12, 16]);
      title(sheet, 'Rateio por área (ABL) — lançamentos do mês', month);
      let grand = 0n; // centavos exatos; vira número só na célula
      let grandInicial = 0n;
      const subtotals = [];
      for (const lanc of await abl.documentData(month)) {
        sheet.add([
          `${lanc.numero} — ${lanc.descricao}`,
          `Data ${lanc.data.slice(8, 10)}/${lanc.data.slice(5, 7)}/${lanc.data.slice(0, 4)}`,
        ]);
        sheet.add([
          'Cliente',
          'Grupo',
          'Área (m²) ou % fixo',
          'Participação',
          'Valor inicial (antes da tx adm. e do imposto)',
          'Valor final (cobrado)',
          'TX_ADM + Imposto embutidos (final − inicial)',
          'NF',
          '% imposto',
          'Valor negociado',
        ]);
        const first = sheet.linhas.length + 1;
        for (const p of lanc.participantes) {
          const line = sheet.linhas.length + 1;
          sheet.add([
            await name(p.clienteId),
            p.grupo,
            p.pctFixo !== null && p.pctFixo !== undefined ? `${p.pctFixo}% fixo` : `${p.area} m²`,
            p.participacao ? formula('', num(exact(p.participacao)), FORMAT.pct) : null,
            cents(p.valorBaseCentavos),
            cents(p.valorFinalCentavos),
            formula(`${at(5, line)}-${at(4, line)}`, cents(BigInt(p.valorFinalCentavos) - BigInt(p.valorBaseCentavos))),
            p.emiteNf ? 'sim' : 'não',
            p.pctImposto ? formula('', num(div(dec(p.pctImposto), ratio(100n))), FORMAT.pct) : null,
            p.valorNegociadoCentavos !== null && p.valorNegociadoCentavos !== undefined ? cents(p.valorNegociadoCentavos) : null,
          ]);
        }

        const last = sheet.linhas.length;
        const total = lanc.participantes.reduce((t, p) => t + BigInt(p.valorFinalCentavos), 0n);
        grand += total;
        grandInicial += BigInt(lanc.valorTotalCentavos);
        const subtotalRow = sheet.linhas.length + 1;
        subtotals.push(
          sheet.add([
            `SUBTOTAL ${lanc.numero}`,
            null,
            null,
            null,
            formula(`SUM(${at(4, first)}:${at(4, last)})`, cents(lanc.valorTotalCentavos)),
            formula(`SUM(${at(5, first)}:${at(5, last)})`, cents(total)),
            formula(`${at(5, subtotalRow)}-${at(4, subtotalRow)}`, cents(total - BigInt(lanc.valorTotalCentavos))),
          ]),
        );
        sheet.add([]);
      }

      const grandRow = sheet.linhas.length + 1;
      sheet.add([
        'TOTAL GERAL',
        null,
        null,
        null,
        formula(subtotals.length ? subtotals.map((row) => at(4, row)).join('+') : '0', cents(grandInicial)),
        formula(subtotals.length ? subtotals.map((row) => at(5, row)).join('+') : '0', cents(grand)),
        formula(`${at(5, grandRow)}-${at(4, grandRow)}`, cents(grand - grandInicial)),
      ]);
      return { nome: `Relatorio-Conferencia-Rateio-ABL-${month}`, abas: [sheet] };
    },
  });
}

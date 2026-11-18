// Cálculo da Energia G3 (docs/planos/e2-energia-g3.md, seção 5), reprodução do g3rsCalc do SIGA v39.30 (15:111-203) com as
// decisões DA-01, DA-05, DA-06, DA-08, DA-10, DA-11 e DA-13. Função PURA: recebe o cadastro, as entradas, os parâmetros e os
// ajustes do mês já resolvidos e devolve o resultado. Racional exato do começo ao fim; centavos só no fim, por componente, e
// cada pool fecha pelo maior resto. Nenhum cliente, percentual ou valor de negócio aqui: tudo vem da entrada (por id e papel).
import { ValidationError } from '../shared/errors.js';
import { formatarNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { largestRemainder } from '../money/largest-remainder.js';
import { byClientOrder } from '../shared/calculation-record.js';
import { ONE, ZERO, add, compare, div, fromCents, fromDecimal, isZero, mul, ratio, sub, sum, toFixed } from '../money/rational.js';

const HUNDRED = ratio(100n);
const pct = (text) => div(fromDecimal(text), HUNDRED);
const dec = (text) => (text === null || text === undefined ? ZERO : fromDecimal(text));
const positive = (value) => compare(value, ZERO) > 0;

/** Racional em texto exato ("n/d"), para gravar e reproduzir, e em decimal (10 casas) para ler. */
export const exactText = (value) => `${value.n}/${value.d}`;
export const decimalText = (value, places = 10) => toFixed(value, places);

/**
 * @param {{
 *   month: string,
 *   params: { mlFonte: string|null, mlFixo: string|null, fatorRelogio: string|null, baseModo: string|null, cmFontePadrao: string|null,
 *             clienteBaseMenos85: string|null, clienteManutencaoDesignada: string|null, acCede: string|null, acRecebe: string|null,
 *             acPrefixo: string|null, alvo: Record<string, string>, distribuicoes: Record<string, Array<{ clienteId: string, percentual: string }>|null> },
 *   setup: { linhas: object[], categorias: object[], relogios: object[] },
 *   entries: { mes: object, espelho: object[], custos: object[], relogios: object[], consumos: object[], camaras: object[] },
 *   ajustes: Array<{ id: string, clienteId: string, tipo: string, valorCentavos: string|null, kwh?: string|null }>,
 * }} input
 */
export function calculateG3({ params, setup, entries, ajustes, ordemClientes }) {
  const errors = [];
  const fail = (message) => errors.push(message);
  // Revisão independente da E2 (M1): o cálculo acha cada papel em UM item; dois no mesmo mês é erro, nunca "o primeiro".
  for (const [list, label] of [
    [setup.linhas, 'linhas do espelho'],
    [setup.categorias, 'categorias de custo'],
  ]) {
    const roles = list.map((item) => item.papel).filter(Boolean);
    for (const role of new Set(roles.filter((role, index) => roles.indexOf(role) !== index))) {
      fail(`Duas ${label} ativas no mês com o mesmo papel (${role}): corrija o cadastro do G3.`);
    }
  }

  // 1. Tarifa = (Σ R$ do espelho + Mercado Livre) ÷ (kWh ponta + fora ponta) (15:114-120; DA-05).
  const mirror = new Map(entries.espelho.map((row) => [row.linhaId, row]));
  const lineByRole = (role) => setup.linhas.find((line) => line.papel === role) ?? null;
  const qty = (role) => dec(mirror.get(lineByRole(role)?.id)?.quantidade);
  const lineValue = (role) => dec(mirror.get(lineByRole(role)?.id)?.valor);
  const fio = sum(setup.linhas.map((line) => dec(mirror.get(line.id)?.valor)));
  const kwhFatura = add(qty('KWH_PONTA'), qty('KWH_FORA_PONTA'));
  const costs = new Map(entries.custos.map((row) => [row.categoriaId, dec(row.valor)]));
  const costOf = (category) => costs.get(category.id) ?? ZERO;
  const costByRole = (role) => {
    const category = setup.categorias.find((c) => c.papel === role);
    return category ? costOf(category) : ZERO;
  };
  const mlMes = costByRole('MERCADO_LIVRE');
  let mlTarifa = mlMes;
  if (params.mlFonte === 'FIXO') {
    if (params.mlFixo === null) fail('Falta o parâmetro "Mercado Livre fixo da tarifa" vigente no mês.');
    mlTarifa = dec(params.mlFixo);
  } else if (params.mlFonte !== 'DO_MES') {
    fail('Falta o parâmetro "Mercado Livre usado na tarifa" vigente no mês.');
  }

  const totalFatura = add(fio, mlTarifa);
  if (!positive(kwhFatura))
    fail('Sem tarifa: lance no espelho da fatura ENEL o kWh ponta e fora ponta (DA-08: sem tarifa o cálculo não fecha).');
  const tarifa = positive(kwhFatura) ? div(totalFatura, kwhFatura) : ZERO;
  const tarifaSemUltrapassagem = positive(kwhFatura) ? div(sub(totalFatura, lineValue('ULTRAPASSAGEM_PONTA')), kwhFatura) : ZERO;

  // 2. Relógios: kWh = leitura × fator ou kWh direto; R$ = kWh × tarifa; os cobrados formam B (15:122-149; DA-07, DA-13).
  const readings = new Map(entries.relogios.map((row) => [row.relogioId, dec(row.valor)]));
  const meters = setup.relogios.map((meter) => {
    const reading = readings.get(meter.id) ?? ZERO;
    let kwh = reading;
    if (meter.unidade === 'LEITURA_X_FATOR') {
      if (params.fatorRelogio === null && !isZero(reading))
        fail('Falta o parâmetro "Fator dos relógios lidos por leitura" vigente no mês.');
      kwh = mul(reading, dec(params.fatorRelogio));
    }

    let shares = null;
    if (meter.destino === 'DISTRIBUICAO') {
      shares = params.distribuicoes[meter.distribuicao] ?? null;
      // Revisão independente da E2 (B1): sem leitura o valor é zero e não bloqueia (como o VUC sem valor).
      if (!shares && !isZero(kwh)) fail(`Relógio "${meter.nome}": a tabela de divisão não tem vigência no mês.`);
    }

    return { meter, kwh, valor: mul(kwh, tarifa), cobrado: meter.destino !== 'NAO_COBRADO', shares: shares ?? [] };
  });

  // 3-4. A, B, C e a base de quem paga "C − manutenção 85%" (15:146-151; DA-06).
  const A = sum(setup.categorias.filter((c) => c.entraEmA).map(costOf));
  const B = sum(meters.filter((m) => m.cobrado).map((m) => m.valor));
  const C = sub(A, B);
  const manutencao85 = costByRole('MANUTENCAO_85_G3');
  const baseMenos85 = sub(C, manutencao85);
  if (!isZero(manutencao85) && !params.clienteBaseMenos85) {
    fail('Falta o parâmetro "Cliente com base C − manutenção 85% G3" vigente no mês.');
  }

  // 7. VUC: kWh × tarifa quando há kWh; senão, o custo da categoria VUC (15:140-142). Manutenção designada (DA-06).
  const vucKwh = dec(entries.mes.vucKwh);
  const vuc =
    positive(vucKwh) && positive(tarifa) ? { valor: mul(vucKwh, tarifa), fonte: 'KWH' } : { valor: costByRole('VUC'), fonte: 'CUSTO' };
  const vucShares = params.distribuicoes['g3.vuc'] ?? null;
  if (!isZero(vuc.valor) && !vucShares) fail('A divisão das tomadas de carro elétrico (VUC) não tem vigência no mês.');
  const manutencaoDesignada = dec(entries.mes.manutencaoDesignada);
  if (!isZero(manutencaoDesignada) && !params.clienteManutencaoDesignada) {
    fail('Falta o parâmetro "Cliente que paga a manutenção designada" vigente no mês.');
  }

  const custoTotal = add(A, add(vuc.valor, manutencaoDesignada));

  // 5. CM % pela fonte do mês (14:123-143; DA-01, DA-10, DA-11): planilha, regra (ALVO ± ajuste AC) ou simples.
  const fonte = entries.mes.cmFonte ?? params.cmFontePadrao;
  if (!['PLANILHA', 'REGRA', 'SIMPLES'].includes(fonte))
    fail('Falta a fonte do CM % (campo do mês ou o parâmetro "Fonte do CM % de um mês novo").');
  const totalCm = sum(entries.consumos.map((row) => dec(row.cmKwh)));
  const simples = (row) => (positive(totalCm) ? div(dec(row.cmKwh), totalCm) : ZERO);
  const baseAj9 = dec(entries.mes.baseAj9);
  const ajusteAcKwh = sum(
    entries.camaras
      .filter((cam) => params.acRecebe && params.acPrefixo && cam.clienteId === params.acRecebe && cam.codigo.startsWith(params.acPrefixo))
      .map((cam) => dec(cam.kwh)),
  );
  const ajusteAc = positive(baseAj9) ? div(ajusteAcKwh, baseAj9) : ZERO;
  const regra = (row) => {
    const alvo = params.alvo[row.clienteId];
    if (alvo === undefined || alvo === null || !positive(pct(alvo))) return simples(row); // sem ALVO: simples (DA-10, 14:142)
    if (row.clienteId === params.acCede) return sub(pct(alvo), ajusteAc);
    if (row.clienteId === params.acRecebe) return add(pct(alvo), ajusteAc);
    return pct(alvo);
  };
  const oficial = (row) =>
    fonte === 'PLANILHA' ? (row.cmPct === null ? ZERO : pct(row.cmPct)) : fonte === 'REGRA' ? regra(row) : simples(row);
  const pctOficial = entries.consumos.map(oficial);
  const somaPct = sum(pctOficial);
  const normalizado = params.baseModo === 'NORMALIZADO';

  if (errors.length > 0) {
    throw new ValidationError('calculation-blocked', `O cálculo não fecha: ${errors.join(' ')}`, { erros: errors });
  }

  // 6. Linhas por cliente: consumo + VUC + manutenção designada + relógios + ajustes (15:157-181).
  const lines = new Map();
  const lineOf = (clienteId) => {
    if (!lines.has(clienteId)) lines.set(clienteId, { clienteId, pctOficial: null, pct: null, base: null, partes: [] });
    return lines.get(clienteId);
  };
  const pools = [];
  const pool = (componente, parts) => pools.push({ componente, parts: parts.filter((part) => part.exact) });

  pool(
    'consumo',
    entries.consumos.map((row, index) => {
      const line = lineOf(row.clienteId);
      line.pctOficial = pctOficial[index];
      line.pct = normalizado ? (positive(somaPct) ? div(pctOficial[index], somaPct) : ZERO) : pctOficial[index];
      line.base = row.clienteId === params.clienteBaseMenos85 ? baseMenos85 : C;
      return { clienteId: row.clienteId, exact: mul(line.base, line.pct) };
    }),
  );
  if (!isZero(vuc.valor))
    pool(
      'vuc',
      vucShares.map((s) => ({ clienteId: s.clienteId, exact: mul(vuc.valor, pct(s.percentual)) })),
    );
  if (!isZero(manutencaoDesignada))
    pool('manutencao_designada', [{ clienteId: params.clienteManutencaoDesignada, exact: manutencaoDesignada }]);
  for (const m of meters.filter((item) => item.cobrado && !isZero(item.valor))) {
    const parts =
      m.meter.destino === 'CLIENTE'
        ? [{ clienteId: m.meter.clienteId, exact: m.valor }]
        : m.shares.map((s) => ({ clienteId: s.clienteId, exact: mul(m.valor, pct(s.percentual)) }));
    pool(`relogio:${m.meter.id}`, parts);
  }

  const active = ajustes.filter((a) => a.tipo === 'VALOR' && a.valorCentavos !== null);
  // DA-52: desempate (e ordem das linhas) pelo cadastro de clientes, nunca pela ordem digitada.
  const compareClients = byClientOrder(ordemClientes);

  // 8. Cada pool fecha pelo maior resto, na ordem dos clientes.
  const components = [];
  for (const { componente, parts } of pools) {
    const merged = new Map();
    for (const part of parts) merged.set(part.clienteId, add(merged.get(part.clienteId) ?? ZERO, part.exact));
    const sorted = [...merged.entries()].sort((a, b) => compareClients(a[0], b[0]));
    const { cents } = largestRemainder(sorted.map(([clienteId, exact]) => ({ key: clienteId, exact })));
    for (const [clienteId, exact] of sorted) {
      lineOf(clienteId);
      components.push({ clienteId, componente, exato: exact, centavos: cents.get(clienteId) });
    }
  }

  for (const a of active) {
    lineOf(a.clienteId);
    components.push({
      clienteId: a.clienteId,
      componente: `ajuste:${a.id}`,
      exato: fromCents(a.valorCentavos),
      centavos: BigInt(a.valorCentavos),
    });
  }

  // C1 (E9.1; SIGA v39.45, kwhExibDe): o kWh de exibição muda só o consumo total (câmaras + apoio) mostrado no demonstrativo;
  // o R$ e o % seguem o kWh real. Como no SIGA (revisão da E9.1, M3): vale para quem tem linha no mês (também o cliente só de
  // relógio próprio, o restaurante do SIGA), e vale o PRIMEIRO lançado (exc.find); os seguintes viram aviso.
  const avisosExibicao = [];
  for (const a of ajustes.filter((item) => item.tipo === 'KWH_EXIBICAO' && item.kwh !== null && item.kwh !== undefined)) {
    const line = lines.get(a.clienteId);
    if (line && line.kwhExibicao === undefined) {
      line.kwhExibicao = dec(a.kwh);
    } else {
      avisosExibicao.push(
        line
          ? {
              codigo: 'kwh-exibicao-repetido',
              nivel: 'AVISO',
              clienteId: a.clienteId,
              texto: 'Mais de um kWh de exibição no mês: vale o primeiro lançado.',
            }
          : {
              codigo: 'kwh-exibicao-sem-consumo',
              nivel: 'AVISO',
              clienteId: a.clienteId,
              texto: 'kWh de exibição para um cliente sem cobrança no mês: não aparece.',
            },
      );
    }
  }

  const linhas = [...lines.values()]
    .sort((a, b) => compareClients(a.clienteId, b.clienteId))
    .map((line) => {
      const own = components.filter((c) => c.clienteId === line.clienteId);
      return {
        ...line,
        componentes: own,
        exato: sum(own.map((c) => c.exato)),
        centavos: own.reduce((total, c) => total + c.centavos, 0n),
      };
    });
  const totalCobrado = sum(linhas.map((l) => l.exato));
  const totalCobradoCentavos = linhas.reduce((total, l) => total + l.centavos, 0n);

  // 9. Controles e avisos (só informação; os sinais e o bloqueio do fechamento entram na E6).
  const avisos = [...avisosExibicao];
  const brl = (value) => `R$ ${formatarNumeroPtBr(toFixed(value, 2), { casas: 2 })}`;
  if (!normalizado && compare(somaPct, ONE) !== 0) {
    avisos.push({
      codigo: 'cm-soma',
      nivel: 'INFO',
      texto: `Soma do CM % = ${formatarNumeroPtBr(toFixed(mul(somaPct, HUNDRED), 2))}%: é propositado (DA-01), não se normaliza. Efeito no consumo: C × (soma − 100%) = ${brl(mul(C, sub(somaPct, ONE)))} a ${compare(somaPct, ONE) > 0 ? 'mais' : 'menos'} que a base C.`,
    });
  }

  if (params.mlFonte === 'FIXO' && positive(mlMes) && compare(mlMes, mlTarifa) !== 0) {
    avisos.push({
      codigo: 'ml-fixo',
      nivel: 'INFO',
      texto: `A tarifa usa o Mercado Livre fixo (${brl(mlTarifa)}); o Mercado Livre do mês é ${brl(mlMes)} (DA-05).`,
    });
  }

  // DA-04: a conta ENEL que entra em A (categoria com o papel CONTA_ENEL) × a soma do espelho; só mostra os dois valores.
  const enel = setup.categorias.find((c) => c.papel === 'CONTA_ENEL');
  if (enel) {
    avisos.push({
      codigo: 'enel-espelho',
      nivel: 'INFO',
      texto: `Conta ENEL em A (${enel.nome}) ${brl(costOf(enel))} × soma do espelho da fatura ${brl(fio)} (DA-04: só mostra os dois valores).`,
    });
  }
  for (const meter of meters.filter((m) => m.cobrado && isZero(m.kwh))) {
    avisos.push({ codigo: 'relogio-sem-leitura', nivel: 'AVISO', texto: `Relógio "${meter.meter.nome}" sem leitura no mês: valor zero.` });
  }

  // Revisão técnica de 07/11/2026 (2.3): valor lançado em item que não vale no mês (inativado ou fora da vigência) fica fora do
  // cálculo — antes, em silêncio. No painel é ERRO (conference-service): regravar a seção (o lançamento sai) ou zerar o valor.
  const outside = (rows, key, items, amountOf) =>
    rows.filter((row) => !items.some((item) => item.id === row[key])).filter((row) => amountOf(row).some((value) => !isZero(value)));
  const outsideSections = [
    [
      'Espelho da fatura ENEL',
      outside(entries.espelho, 'linhaId', setup.linhas, (r) => [dec(r.valor), dec(r.quantidade)]),
      (r) => dec(r.valor),
      'reais',
    ],
    ['Custos', outside(entries.custos, 'categoriaId', setup.categorias, (r) => [dec(r.valor)]), (r) => dec(r.valor), 'reais'],
    ['Relógios', outside(entries.relogios, 'relogioId', setup.relogios, (r) => [dec(r.valor)]), (r) => dec(r.valor), 'leitura'],
  ];
  for (const [section, rows, amount, unit] of outsideSections.filter(([, rows]) => rows.length > 0)) {
    const total = sum(rows.map(amount));
    const shown = unit === 'reais' ? brl(total) : `leitura somada ${formatarNumeroPtBr(toFixed(total, 4))}`;
    avisos.push({
      codigo: 'item-fora-do-cadastro',
      nivel: 'AVISO',
      secao: section,
      texto: `${section}: ${rows.length === 1 ? '1 item' : `${rows.length} itens`} fora do cadastro do mês (inativado ou fora da vigência) com valor lançado (${shown}), que ficou fora do cálculo. Regrave a seção (o lançamento sai) ou zere o valor de propósito.`,
    });
  }

  // Revisão independente da E2 (B2, B3 e sugestões): situações que o SIGA calcula em silêncio; aqui ficam como AVISO.
  const warn = (codigo, texto, extra = {}) => avisos.push({ codigo, nivel: 'AVISO', texto, ...extra });
  if (params.mlFonte === 'DO_MES' && !positive(mlMes)) {
    warn(
      'ml-do-mes-vazio',
      'A tarifa usa o Mercado Livre do mês, mas não há custo lançado na categoria Mercado Livre: a tarifa sai sem o ML.',
    );
  }

  if (!positive(tarifa)) warn('tarifa-nao-positiva', 'A tarifa do mês não é positiva: confira o espelho da fatura ENEL.');
  const inConsumos = (clientId) => entries.consumos.some((row) => row.clienteId === clientId);
  if (!isZero(manutencao85) && params.clienteBaseMenos85 && !inConsumos(params.clienteBaseMenos85)) {
    warn(
      'base-menos-85-fora',
      'O cliente da base "C − manutenção 85%" não está nos consumos do mês: a manutenção 85% não sai da base de ninguém.',
    );
  }

  if (fonte === 'REGRA') {
    for (const [clientId, label] of [
      [params.acCede, 'que cede'],
      [params.acRecebe, 'que recebe'],
    ]) {
      if (clientId && !inConsumos(clientId)) warn('ajuste-ac-fora', `O cliente ${label} no ajuste AC não está nos consumos do mês.`);
    }

    if (positive(ajusteAcKwh) && !positive(baseAj9)) {
      warn('ajuste-ac-sem-base', 'Há kWh de câmaras no ajuste AC, mas a base AJ9 do mês está vazia: o ajuste AC fica zero.');
    }
  }

  if (fonte === 'PLANILHA') {
    for (const row of entries.consumos.filter((r) => r.cmPct === null && positive(dec(r.cmKwh)))) {
      // O núcleo não conhece nomes: o serviço troca clienteId pelo nome curto ao mostrar.
      warn('cm-pct-vazio', 'CM em kWh lançado, mas o CM % da planilha está vazio: o consumo deste cliente fica zero.', {
        clienteId: row.clienteId,
      });
    }
  }

  return {
    fonteCm: fonte,
    normalizado,
    tarifa,
    tarifaSemUltrapassagem,
    fio,
    kwhFatura,
    mlMes,
    mlTarifa,
    totalFatura,
    relogios: meters.map((m) => ({
      id: m.meter.id,
      nome: m.meter.nome,
      destino: m.meter.destino,
      kwh: m.kwh,
      valor: m.valor,
      cobrado: m.cobrado,
    })),
    A,
    B,
    C,
    manutencao85,
    baseMenos85,
    vuc,
    manutencaoDesignada,
    custoTotal,
    ajusteAcKwh,
    somaPct,
    linhas,
    totalCobrado,
    totalCobradoCentavos,
    diferenca: sub(totalCobrado, custoTotal),
    avisos,
  };
}

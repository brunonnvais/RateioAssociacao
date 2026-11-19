// API da E5 — gerador e lixo orgânico (docs/planos/e5-gerador-lixo.md). Nenhuma regra aqui: tudo no núcleo; a rota confere a
// permissão antes de ler o corpo e traduz para o contrato em português. Os parâmetros (com vigência, pela fila) estão na API
// de parâmetros da E1.
//   Gerador  GET /api/gerador/meses/:mes/entradas · PUT /api/gerador/meses/:mes/entradas/(valores|ocorrencias|observacao)
//            GET /api/gerador/meses/:mes/calculo · POST /api/gerador/meses/:mes/calculo (sem fila)
//   Lixo     GET /api/lixo/meses/:mes/entradas · PUT /api/lixo/meses/:mes/entradas/(valores|pesagens|observacao)
//            GET /api/lixo/meses/:mes/calculo · POST /api/lixo/meses/:mes/calculo (sem fila)
import { formatarNumeroPtBr } from '../../shared/numero-ptbr.js';
import { fromCents, mul, ratio, toFixed } from '../core/money/rational.js';
import { createRouter, readBody, sendJson } from './route-helpers.js';

const MONTH = '(\\d{4}-(?:0[1-9]|1[0-2]))';
const re = (pattern) => new RegExp(`^${pattern}$`);
const exact = (value) => {
  const [n, d] = value.exato.split('/');
  return ratio(BigInt(n), BigInt(d));
};
// E9.3 (DA-81): valores do mês que substituem um parâmetro (diesel, pesagens), em pt-BR como foram lançados.
// Sem separador de milhar (revisão da E9.3, A1): "1.500" volta como ambíguo ao ser regravado; "1500" e "1500,5" voltam iguais.
const decimal = (value) => (value === null || value === undefined ? '' : formatarNumeroPtBr(value));
const decimals = (values) => Object.fromEntries(Object.entries(values ?? {}).map(([key, value]) => [key, decimal(value)]));
const reais = (value) => (value === null || value === undefined ? '' : formatarNumeroPtBr(value, { casas: 2 }));
const brl = (rational) => `R$ ${formatarNumeroPtBr(toFixed(rational, 2), { casas: 2 })}`;
const brlCents = (cents) => brl(fromCents(BigInt(cents)));
const number = (rational, places = 2) => formatarNumeroPtBr(toFixed(rational, places), { casas: places, milhar: true });
/** Percentual com até 4 casas, sem zeros à direita ("3%", "52,6764%"). */
const percent = (rational) => `${formatarNumeroPtBr(toFixed(rational, 4).replace(/\.?0+$/, ''))}%`;
/** Horas exatas → "h:mm" (a duração de uma ocorrência é sempre de minutos inteiros). */
const hoursText = (rational) => {
  const minutes = Number(toFixed(mul(rational, ratio(60n)), 0));
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};
const COLUNAS_LIXO = Object.freeze({
  lixo: '(A) Lixo orgânico',
  via: '(B) Distribuição da Via',
  adm: '(C) ADM',
  contrato: 'Ajuste do contrato fixo',
});
const PAPEIS_LIXO = Object.freeze({ G1G2: 'Bloco G1/G2', DIVIDIDO: 'Dividido G2/G3', CONTRATO: 'Contrato fixo' });
const componentLabel = (c, labels) => (c.componente.startsWith('ajuste:') ? 'Ajuste manual' : (labels[c.componente] ?? c.componente));

/** @param {{ geradorEntries: object, geradorCalc: object, lixoEntries: object, lixoCalc: object, authorizer: object }} deps */
export function createE5Routes({ geradorEntries, geradorCalc, lixoEntries, lixoCalc, authorizer }) {
  const photo = (foto) =>
    foto && { fotografadaEm: foto.criadoEm, hash: foto.hash, calculoVersao: foto.calculoVersao, calculoConfere: foto.calculoConfere };
  const header = (calc) => ({ versao: calc.versao, hash: calc.hash, calculadoEm: calc.criadoEm, atual: calc.atual });
  const avisos = (r) => r.avisos.map((a) => ({ nivel: a.nivel, texto: a.texto }));

  // ---------------------------------------------------------------- gerador
  async function geradorGet(_request, response, identity, month) {
    const data = await geradorEntries.get(identity, month);
    sendJson(response, 200, {
      mes: data.month,
      versao: data.version,
      podeEditar: data.canEdit,
      observacao: data.observacao ?? '',
      valores: decimals(data.valores),
      // E9.3 (revisão, M2): o parâmetro que vale quando o campo do mês fica vazio.
      padroes: decimals(await geradorCalc.monthDefaults(month)),
      ocorrencias: data.ocorrencias.map(({ queda, retorno, obs, duracaoConfirmada }) => ({
        queda,
        retorno,
        obs: obs ?? '',
        duracaoConfirmada: duracaoConfirmada === true,
      })),
    });
  }

  async function geradorSave(request, response, identity, month, section) {
    const fields = { ocorrencias: ['itens', 'versao'], valores: ['precoDiesel', 'versao'], observacao: ['texto', 'versao'] }[section];
    const body = await readBody(request, response, fields);
    const input =
      section === 'ocorrencias' ? body.itens : section === 'valores' ? { precoDiesel: body.precoDiesel } : { texto: body.texto };
    const result = await geradorEntries.save(identity, month, section, input, body.versao, response.locals.correlationId);
    sendJson(response, 200, result.unchanged ? { semMudanca: true } : { versao: result.version });
  }

  function geradorCalcBody(calc) {
    if (!calc) return null;
    const r = calc.resultado;
    return {
      ...header(calc),
      resumo: {
        valorKw: `R$ ${formatarNumeroPtBr(toFixed(exact(r.valorKw), 10))}`,
        litros: number(exact(r.totalLitros)),
        kw: number(exact(r.totalKw)),
        total: brl(exact(r.total)),
        totalCobrado: brlCents(r.totalCobradoCentavos),
        diferenca: brl(exact(r.diferenca)),
      },
      ocorrencias: r.ocorrencias.map((o) => ({
        queda: o.queda,
        retorno: o.retorno,
        horas: hoursText(exact(o.horas)),
        litros: number(exact(o.litros)),
        kw: number(exact(o.kw)),
        valor: brl(exact(o.valor)),
      })),
      linhas: r.linhas.map((line) => ({
        cliente: line.cliente,
        pct: percent(exact(line.pct)),
        litros: number(exact(line.litros)),
        kw: number(exact(line.kw)),
        total: brlCents(line.centavos),
        componentes: line.componentes.map((c) => ({
          rotulo: componentLabel(c, { gerador: 'Gerador (total × %)' }),
          valor: brlCents(c.centavos),
        })),
      })),
      avisos: avisos(r),
    };
  }

  // ---------------------------------------------------------------- lixo
  async function lixoGet(_request, response, identity, month) {
    const data = await lixoEntries.get(identity, month);
    sendJson(response, 200, {
      mes: data.month,
      versao: data.version,
      podeEditar: data.canEdit,
      observacao: data.observacao ?? '',
      valores: Object.fromEntries(Object.entries(data.valores).map(([key, value]) => [key, reais(value)])),
      pesagens: decimals(data.pesagens),
      ...(await lixoCalc.monthDefaults(month).then(({ pesagens, papeis }) => ({ padroes: decimals(pesagens), papeis }))),
    });
  }

  async function lixoSave(request, response, identity, month, section) {
    const PESAGENS = ['pesagemG12', 'pesagemClienteG2g3', 'pesagemClienteContrato', 'pesagemVia'];
    const fields = {
      valores: ['lixoG12', 'lixoG3', 'cadri', 'versao'],
      pesagens: [...PESAGENS, 'versao'],
      observacao: ['texto', 'versao'],
    }[section];
    const body = await readBody(request, response, fields);
    const input =
      section === 'valores'
        ? { lixoG12: body.lixoG12, lixoG3: body.lixoG3, cadri: body.cadri }
        : section === 'pesagens'
          ? Object.fromEntries(PESAGENS.map((key) => [key, body[key]]))
          : { texto: body.texto };
    const result = await lixoEntries.save(identity, month, section, input, body.versao, response.locals.correlationId);
    sendJson(response, 200, result.unchanged ? { semMudanca: true } : { versao: result.version });
  }

  function lixoCalcBody(calc) {
    if (!calc) return null;
    const r = calc.resultado;
    return {
      ...header(calc),
      resumo: {
        lixo: brl(exact(r.lixo)),
        taxaAdm: brl(exact(r.admValor)),
        poolAdm: brl(exact(r.pool)),
        total: brl(exact(r.total)),
        totalCobrado: brlCents(r.totalCobradoCentavos),
        diferenca: brl(exact(r.diferenca)),
        calculadoContrato: brl(exact(r.calculadoContrato)),
        excedente: brl(exact(r.excedente)),
        divisaoDividido: r.divisaoDividido && { g2: brlCents(r.divisaoDividido.g2.centavos), g3: brlCents(r.divisaoDividido.g3.centavos) },
      },
      linhas: r.linhas.map((line) => ({
        cliente: line.cliente,
        papel: line.papel ? PAPEIS_LIXO[line.papel] : 'Só ajuste manual',
        pct: line.pct ? percent(exact(line.pct)) : null,
        total: brlCents(line.centavos),
        componentes: line.componentes.map((c) => ({ rotulo: componentLabel(c, COLUNAS_LIXO), valor: brlCents(c.centavos) })),
      })),
      avisos: avisos(r),
    };
  }

  // ---------------------------------------------------------------- cálculo (os dois)
  const getCalc = (service, body) => async (_request, response, identity, month) => {
    const data = await service.get(identity, month);
    sendJson(response, 200, { podeCalcular: data.podeCalcular, calculo: body(data.calculo), foto: photo(data.foto) });
  };
  const calculate = (service, body) => async (_request, response, identity, month) => {
    sendJson(response, 200, { calculo: body(await service.calculate(identity, month, response.locals.correlationId)) });
  };

  return createRouter(
    [
      ['GET', re(`/api/gerador/meses/${MONTH}/entradas`), ['gerador', 'view'], geradorGet],
      ['PUT', re(`/api/gerador/meses/${MONTH}/entradas/(valores|ocorrencias|observacao)`), ['gerador', 'edit'], geradorSave],
      ['GET', re(`/api/gerador/meses/${MONTH}/calculo`), ['gerador', 'view'], getCalc(geradorCalc, geradorCalcBody)],
      ['POST', re(`/api/gerador/meses/${MONTH}/calculo`), ['gerador', 'edit'], calculate(geradorCalc, geradorCalcBody)],
      ['GET', re(`/api/lixo/meses/${MONTH}/entradas`), ['lixo', 'view'], lixoGet],
      ['PUT', re(`/api/lixo/meses/${MONTH}/entradas/(valores|pesagens|observacao)`), ['lixo', 'edit'], lixoSave],
      ['GET', re(`/api/lixo/meses/${MONTH}/calculo`), ['lixo', 'view'], getCalc(lixoCalc, lixoCalcBody)],
      ['POST', re(`/api/lixo/meses/${MONTH}/calculo`), ['lixo', 'edit'], calculate(lixoCalc, lixoCalcBody)],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}

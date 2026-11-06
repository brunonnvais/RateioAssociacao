// Modelo do documento ao cliente (E6, docs/planos/e6-saidas-conferencia.md, seção 3): O QUE o PDF mostra, montado no núcleo a
// partir do cálculo gravado e da foto do fechamento (puro, sem I/O). O desenho (pdfkit) fica no adapter e é o mesmo para todos
// os rateios, no modelo visual do SIGA: faixa de título, cliente com a identificação, nº de emissão, caixa do valor com o %,
// caixinhas, seções em tabela, participação e rodapé.
import { fromCents, mul, ratio, toFixed } from '../money/rational.js';
import { formatarNumeroPtBr } from '../../../shared/numero-ptbr.js';

const MESES = Object.freeze(['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']);

export const reais = (cents) => `R$ ${formatarNumeroPtBr(toFixed(fromCents(cents), 2), { casas: 2 })}`;
export const brl = (rational) => `R$ ${formatarNumeroPtBr(toFixed(rational, 2), { casas: 2 })}`;
export const pctText = (fraction, places = 2) => `${formatarNumeroPtBr(toFixed(mul(fraction, ratio(100n)), places), { casas: places })}%`;
export const numberText = (rational, places = 2) => formatarNumeroPtBr(toFixed(rational, places), { casas: places, milhar: true });
/** "2026-08" → "Ago/2026" (como o SIGA). */
export const shortMonth = (month) => `${MESES[Number(month.slice(5)) - 1]}/${month.slice(0, 4)}`;
/** DA-69: o rótulo do ajuste mostrado ao cliente; o que corrige um mês fechado diz qual ("Ajuste referente a Set/2026"). */
export const adjustmentLabel = (adjustments, component) => {
  const reference = adjustments.find((a) => a.id === component.componente.slice(7))?.mesReferencia;
  return reference ? `Ajuste referente a ${shortMonth(reference)}` : 'Ajuste do mês';
};
/** Racional gravado ({ exato: "n/d" }) → racional. */
export const exact = (value) => {
  const [n, d] = value.exato.split('/');
  return ratio(BigInt(n), BigInt(d));
};

/** Identificação do cliente no rateio pelo cadastro (UC ou CV, com vigência; nunca pela posição na lista, 16:258). */
export function identificationOf(registryEntry, tipo) {
  const code = registryEntry?.codigos?.find((c) => c.tipo === tipo)?.codigo;
  return code ? `${tipo} ${code}` : `${tipo} —`;
}

/**
 * @typedef {{ titulo: string, subtitulo: string, referencia: string, cliente: string, identificacao: string, etiqueta: string,
 *             valorRotulo: string, valor: string, percentual: string, caixas: Array<{ rotulo: string, valor: string }>,
 *             secoes: Array<{ titulo: string, colunas?: string[], linhas: string[][], total?: string[] }>,
 *             participacao?: Array<{ nome: string, pct: string, voce: boolean }>, rodape: string[], arquivo: string }} DocumentModel
 *   Sem o número: a emissão acrescenta (ou a prévia marca "PRÉVIA").
 */

/** Nome de arquivo sem acento nem espaço (como o slugify do SIGA). */
export function fileSlug(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase();
}

/** Linha do rodapé do documento emitido; na prévia, o desenhista troca pela de RODAPE_PREVIA (QA da E6, parte 1). */
export const RODAPE_EMITIDO = 'Documento gerado pelo sistema Rateio da Associação a partir do cálculo do mês fechado.';
export const RODAPE_PREVIA = 'Prévia do cálculo atual, gerada pelo sistema Rateio da Associação: sem valor de emissão.';

// O ÚNICO leitor de números do sistema (prompt, regra 6; plano 3.6), usado pelo servidor e pelo navegador
// (servido em /js/compartilhado/numero-ptbr.js). Corrige o SIGA, que tinha três leitores diferentes (achado M09): ali "1.234"
// virava 1,234 num lugar e 1234 noutro. Aqui o formato ambíguo é RECUSADO com mensagem; nunca se adivinha.
// Formato aceito: pt-BR (vírgula decimal, ponto só como separador de milhar em grupos de 3). Sem dependências: módulo puro.
// Devolve o decimal canônico em TEXTO ("1234.56"), nunca Number — o cálculo é exato (core/money).

/** Casas decimais máximas por tipo de campo. "decimal" usa as casas da definição (padrão 6). */
export const MAX_PLACES = Object.freeze({ reais: 2, kwh: 6, percentual: 15, inteiro: 0 });

const INTEGER_PLAIN = /^\d+$/;
const INTEGER_GROUPED = /^\d{1,3}(\.\d{3})+$/;

/**
 * @param {unknown} input texto digitado ou lido de planilha
 * @param {{ tipo?: 'reais'|'kwh'|'percentual'|'inteiro'|'decimal', casas?: number, negativo?: boolean }} [options]
 *   negativo: aceita valor negativo (padrão: sim; ex.: ajuste). Use false para kWh, áreas etc.
 * @returns {{ ok: true, valor: string } | { ok: false, erro: string }}
 */
export function lerNumeroPtBr(input, { tipo = 'decimal', casas, negativo = true } = {}) {
  const max = tipo === 'decimal' ? (casas ?? 6) : MAX_PLACES[tipo];
  if (max === undefined) return { ok: false, erro: 'Tipo de número desconhecido.' };
  if (typeof input !== 'string' && typeof input !== 'number') return { ok: false, erro: 'Informe um número.' };
  if (typeof input === 'number') {
    // Número vindo de planilha (célula numérica) já é exato no seu valor decimal; o texto pt-BR é o caminho normal.
    if (!Number.isFinite(input)) return { ok: false, erro: 'Número inválido.' };
    return fromCanonical(String(input).includes('e') ? input.toFixed(max) : String(input), max, tipo, negativo);
  }

  let text = input.trim().replace(/\u00a0/g, ' ');
  if (text === '') return { ok: false, erro: 'Informe um número.' };
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1).trim();
  }

  if (text.startsWith('-')) {
    if (negative) return { ok: false, erro: 'Use parênteses ou o sinal de menos, não os dois.' };
    negative = true;
    text = text.slice(1).trim();
  }

  if (tipo === 'reais') text = text.replace(/^R\$\s*/, '');
  if (tipo === 'percentual') text = text.replace(/\s*%$/, '');
  if (!/^[\d.,]+$/.test(text)) return { ok: false, erro: 'Use só números, ponto de milhar e vírgula decimal (ex.: 1.234,56).' };

  const commas = (text.match(/,/g) ?? []).length;
  if (commas > 1) return { ok: false, erro: 'Use vírgula só para os decimais (uma vírgula).' };
  let integer = text;
  let fraction = '';
  if (commas === 1) {
    [integer, fraction] = text.split(',');
    if (fraction === '' || !/^\d+$/.test(fraction)) return { ok: false, erro: 'Depois da vírgula, só dígitos (ex.: 1.234,56).' };
  } else if (/^\d+\.\d{3}$/.test(text)) {
    // "1.234" (UM ponto seguido de exatamente 3 dígitos) pode ser mil duzentos e trinta e quatro ou um vírgula dois três
    // quatro: ambíguo, recusado (achado M09). Dois ou mais pontos ("5.742.717") só podem ser milhar e são aceitos abaixo,
    // se os grupos estiverem certos (QA da E2 na tela, 30/10/2026).
    return {
      ok: false,
      // Texto pedido pelo Bruno (29/10/2026): orienta as duas formas aceitas. Exemplo fixo: a mensagem nunca repete o valor.
      erro: 'Valor ambíguo. Digite 1234 ou 1.234,00.',
    };
  } else if (/^\d+\.\d+$/.test(text)) {
    return { ok: false, erro: 'Use vírgula para os decimais (ex.: 1,5).' };
  }

  if (integer === '') return { ok: false, erro: 'Falta a parte inteira (ex.: 0,5).' };
  if (!INTEGER_PLAIN.test(integer) && !INTEGER_GROUPED.test(integer)) {
    return { ok: false, erro: 'Ponto de milhar fora do lugar: use grupos de 3 dígitos (ex.: 1.234.567,89).' };
  }

  if (fraction.length > max) {
    return {
      ok: false,
      erro: max === 0 ? 'Informe um número inteiro, sem casas decimais.' : `No máximo ${max} casas decimais para este campo.`,
    };
  }

  return fromCanonical(`${negative ? '-' : ''}${integer.replace(/\./g, '')}${fraction ? `.${fraction}` : ''}`, max, tipo, negativo);
}

/** Normaliza "-0001234.5600" → "-1234.56" e aplica as regras de casas e de sinal. */
function fromCanonical(text, max, tipo, allowNegative) {
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return { ok: false, erro: 'Número inválido.' };
  const integer = match[2].replace(/^0+(?=\d)/, '');
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  if (fraction.length > max) {
    return {
      ok: false,
      erro: max === 0 ? 'Informe um número inteiro, sem casas decimais.' : `No máximo ${max} casas decimais para este campo.`,
    };
  }

  const zero = /^0+$/.test(integer) && fraction === '';
  const negative = Boolean(match[1]) && !zero;
  if (negative && !allowNegative) return { ok: false, erro: 'Este campo não aceita valor negativo.' };
  if (tipo === 'inteiro' && fraction !== '') return { ok: false, erro: 'Informe um número inteiro, sem casas decimais.' };
  return { ok: true, valor: `${negative ? '-' : ''}${integer}${fraction ? `.${fraction}` : ''}` };
}

/**
 * Decimal canônico ("1234.56") → texto pt-BR para exibir ("1.234,56"). `casas` só COMPLETA com zeros (nunca corta: para
 * arredondar, use toFixed do core/money antes — cortar em silêncio mudaria o valor mostrado).
 * Ida e volta garantida (QA da E2, defeito 1): todo texto formatado é aceito por lerNumeroPtBr e volta ao mesmo valor. Por
 * isso o ponto de milhar só aparece quando há vírgula ("1.234,50"); o inteiro sai sem separador ("1234"), porque "1.234" é
 * ambíguo e o leitor o recusa. Valores em R$ pedem { casas: 2 } ("1.234,00").
 * { milhar: true } põe o ponto de milhar também no inteiro ("15.000"): SÓ para exibir (lista, comunicado), nunca no valor de
 * um campo editável — "15.000" é ambíguo para o leitor (QA da E4: área com milhar na lista; a edição continua "15000").
 */
export function formatarNumeroPtBr(valor, { casas, milhar = false } = {}) {
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(String(valor));
  if (!match) return String(valor);
  let fraction = match[3] ?? '';
  if (casas !== undefined && fraction.length < casas) fraction = fraction.padEnd(casas, '0');
  const integer = fraction || milhar ? match[2].replace(/\B(?=(\d{3})+(?!\d))/g, '.') : match[2];
  return `${match[1] ?? ''}${integer}${fraction ? `,${fraction}` : ''}`;
}

/** Texto pt-BR que veio da API ("15000", "27758,38") → para EXIBIR com milhar ("15.000", "27.758,38"); o resto volta igual. */
export function comMilhar(texto) {
  const lido = lerNumeroPtBr(String(texto ?? ''), { casas: 15 });
  return lido.ok ? formatarNumeroPtBr(lido.valor, { milhar: true }) : texto;
}

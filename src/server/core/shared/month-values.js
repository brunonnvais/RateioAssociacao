// E9.3 (DA-81, Bruno, 19/11/2026): "dado do mês" é lançamento na competência aberta, sem aprovação; "regra" é parâmetro com
// vigência, com aprovação. Alguns números que viviam como parâmetro são, na verdade, dado do mês (o preço do diesel, as
// pesagens do lixo): agora são lançados no mês. Este módulo lê esses campos (número pt-BR, nunca negativo) e escolhe, no
// cálculo, o valor do mês ou, se o mês não tem lançamento, o parâmetro vigente (os meses já lançados continuam iguais).
import { ValidationError } from './errors.js';
import { DEFINITION_BY_KEY } from '../parameters/definitions.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';

const blank = (raw) => raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');

/**
 * Campos do mês que substituem um parâmetro: { campo: chave do parâmetro }. Rótulo, casas e unidade vêm da definição do
 * parâmetro (uma fonte só).
 * @param {Record<string, string>} fields
 */
export function monthValueFields(fields) {
  const entries = Object.entries(fields).map(([field, key]) => {
    const definition = DEFINITION_BY_KEY.get(key);
    if (!definition) throw new Error(`Parâmetro desconhecido: ${key}`);
    return [field, Object.freeze({ key, label: definition.label, casas: definition.casas, unidade: definition.unidade ?? null })];
  });
  const map = Object.freeze(Object.fromEntries(entries));

  return Object.freeze({
    fields: map,

    /** Lê o corpo { campo: "1.234,5" | "" }: vazio = sem lançamento (null, usa o parâmetro); negativo recusado. */
    parse(input) {
      const out = {};
      for (const [field, { label, casas }] of Object.entries(map)) {
        if (blank(input?.[field])) {
          out[field] = null;
          continue;
        }

        const parsed = lerNumeroPtBr(input[field], { tipo: 'decimal', casas, negativo: false });
        if (!parsed.ok) throw new ValidationError('invalid-value', `${label}: ${parsed.erro}`, { field });
        if (parsed.valor.split('.')[0].length > 15) {
          throw new ValidationError('invalid-value', `${label}: valor grande demais.`, { field });
        }

        out[field] = parsed.valor;
      }

      return out;
    },

    /** O que a trilha mostra (só os campos lançados). */
    view(values) {
      const filled = Object.entries(map).filter(([field]) => (values?.[field] ?? null) !== null);
      if (filled.length === 0) return null;
      return Object.fromEntries(
        filled.map(([field, { label, unidade }]) => [
          label,
          `${formatarNumeroPtBr(values[field], { milhar: true })}${unidade ? ` ${unidade}` : ''}`,
        ]),
      );
    },

    /** Os campos vazios do cabeçalho do mês (null). */
    empty() {
      return Object.fromEntries(Object.keys(map).map((field) => [field, null]));
    },
  });
}

/**
 * No cálculo: para cada parâmetro que o mês pode substituir, usa o valor do mês quando há. Devolve os nomes dos parâmetros
 * que vieram do mês (só entram no hash quando existem: o hash dos meses sem lançamento não muda).
 * @param {Record<string, string|null>} params parâmetros já lidos (nome → valor), alterados no lugar
 * @param {Record<string, string|null>} values valores do mês (campo → valor)
 * @param {Record<string, string>} paramNameOfField campo do mês → nome do parâmetro no cálculo
 */
export function applyMonthValues(params, values, paramNameOfField) {
  const fromMonth = [];
  for (const [field, name] of Object.entries(paramNameOfField)) {
    if ((values?.[field] ?? null) !== null) {
      params[name] = values[field];
      fromMonth.push(name);
    }
  }

  return fromMonth;
}

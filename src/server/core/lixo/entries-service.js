// Entradas do mês do lixo (docs/regras/lixo.md, seção 2): lixo orgânico G1/G2, lixo orgânico G3 e CADRI (R$, vazio = zero;
// negativo recusado) e a observação do mês (as "premissas" do SIGA). Mecânica comum em core/shared/month-entries.js.
import { ValidationError } from '../shared/errors.js';
import { createMonthEntriesService } from '../shared/month-entries.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { monthValueFields } from '../shared/month-values.js';

// E9.3 (DA-81): as pesagens (kg, DA-55) são dado do mês, lançado na competência aberta (sem aprovação). Vazio = o parâmetro.
export const LIXO_PESAGENS_DO_MES = monthValueFields({
  pesagemG12: 'lixo.pesagem_g12',
  pesagemClienteG2g3: 'lixo.pesagem_cliente_g2g3',
  pesagemClienteContrato: 'lixo.pesagem_cliente_contrato',
  pesagemVia: 'lixo.pesagem_via',
});

export const LIXO_VALORES = Object.freeze({
  lixoG12: 'Lixo orgânico G1/G2',
  lixoG3: 'Lixo orgânico G3',
  cadri: 'CADRI (taxa anual da prefeitura)',
});
const text = (raw) => (typeof raw === 'string' ? raw.normalize('NFC').trim() : '');
const blank = (raw) => raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');

function parseValores(input) {
  const out = {};
  for (const [key, label] of Object.entries(LIXO_VALORES)) {
    if (blank(input?.[key])) {
      out[key] = null;
      continue;
    }

    const parsed = lerNumeroPtBr(input[key], { tipo: 'reais', negativo: false });
    if (!parsed.ok) throw new ValidationError('invalid-value', `${label}: ${parsed.erro}`, { field: key });
    // A coluna guarda até 40 caracteres: um valor com mais de 15 dígitos inteiros é erro de digitação (revisão da E5, B3).
    if (parsed.valor.split('.')[0].length > 15) {
      throw new ValidationError('invalid-value', `${label}: valor grande demais.`, { field: key });
    }

    out[key] = parsed.valor;
  }

  return out;
}

/** @param {{ store: object, competences: object, authorizer: object, audit: object, transaction?: Function }} deps */
export function createLixoEntriesService(deps) {
  return createMonthEntriesService({
    ...deps,
    rateio: 'LIXO',
    module: 'lixo',
    entityPrefix: 'lixo-entrada',
    sections: {
      valores: {
        label: 'Valores do mês',
        parse: parseValores,
        current: (entries) => entries.valores,
        view: (values) => {
          const filled = Object.entries(LIXO_VALORES).filter(([key]) => values[key] !== null);
          return filled.length === 0
            ? null
            : Object.fromEntries(filled.map(([key, label]) => [label, `R$ ${formatarNumeroPtBr(values[key], { casas: 2 })}`]));
        },
        header: (values) => values,
      },
      pesagens: {
        label: 'Pesagens do mês (kg)',
        parse: (input) => LIXO_PESAGENS_DO_MES.parse(input),
        current: (entries) => entries.pesagens,
        view: (values) => LIXO_PESAGENS_DO_MES.view(values),
        header: (values) => values,
      },
      observacao: {
        label: 'Observação do mês',
        parse: (input) => {
          const value = text(input?.texto);
          if (value.length > 4000) throw new ValidationError('invalid-text', 'Observação com até 4000 caracteres.', { field: 'texto' });
          return value || null;
        },
        current: (entries) => entries.observacao,
        view: (value) => (value ? { Observação: value } : null),
        header: (value) => ({ observacao: value }),
      },
    },
    shape: (header) => ({
      valores: { lixoG12: header?.lixoG12 ?? null, lixoG3: header?.lixoG3 ?? null, cadri: header?.cadri ?? null },
      pesagens: Object.fromEntries(Object.keys(LIXO_PESAGENS_DO_MES.fields).map((field) => [field, header?.[field] ?? null])),
      observacao: header?.observacao ?? null,
    }),
  });
}

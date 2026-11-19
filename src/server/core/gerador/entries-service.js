// Entradas do mês do gerador (docs/planos/e5-gerador-lixo.md, seção 1; DA-17): as ocorrências com queda e retorno em DATA e
// hora (AAAA-MM-DDTHH:MM), que entram na competência pela data da queda, e a observação do mês. Mecânica comum em
// core/shared/month-entries.js.
import { randomUUID } from 'node:crypto';
import { ValidationError } from '../shared/errors.js';
import { createMonthEntriesService } from '../shared/month-entries.js';
import { minutesOf } from './calculation.js';
import { monthValueFields } from '../shared/month-values.js';

// E9.3 (DA-81, C8): o preço do diesel é dado do mês, lançado na competência aberta (sem aprovação). Vazio = o parâmetro.
export const GERADOR_VALORES_DO_MES = monthValueFields({ precoDiesel: 'gerador.preco_diesel' });

const MAX_ROWS = 500;
const CONFIRMAR_ACIMA_DE_MINUTOS = 72 * 60; // DA-17: queda de mais de 72 h exige confirmação
// Segundos zerados (":00") são aceitos e descartados: alguns navegadores de celular os mandam no datetime-local (revisão da
// E5, B9).
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::00(?:\.0+)?)?$/;
const at = (index, campo) => `itens.${index}.${campo}`;
const text = (raw) => (typeof raw === 'string' ? raw.normalize('NFC').trim() : '');
const shown = (value) => `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)} ${value.slice(11)}`;

/** "AAAA-MM-DDTHH:MM" de um dia que existe no calendário (31/02 é recusado). */
function dateTime(raw, field, label) {
  const value = text(raw);
  const match = DATE_TIME.exec(value);
  const [year, month, day] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [];
  const real = match && new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day && month >= 1 && month <= 12;
  if (!real) throw new ValidationError('invalid-date', `${label}: informe data e hora (dd/mm/aaaa hh:mm).`, { field });
  return value.slice(0, 16);
}

function parseOcorrencias(input, month, newId) {
  if (!Array.isArray(input)) throw new ValidationError('invalid-body', 'Envie a lista de ocorrências.', { field: 'itens' });
  if (input.length > MAX_ROWS) throw new ValidationError('too-many', `No máximo ${MAX_ROWS} ocorrências no mês.`, { field: 'itens' });
  return input.map((raw, index) => {
    const queda = dateTime(raw?.queda, at(index, 'queda'), `Ocorrência ${index + 1}, queda`);
    const retorno = dateTime(raw?.retorno, at(index, 'retorno'), `Ocorrência ${index + 1}, retorno`);
    // DA-17: a ocorrência entra na competência pela data da queda.
    if (queda.slice(0, 7) !== month) {
      throw new ValidationError(
        'wrong-month',
        `Ocorrência ${index + 1}: a queda é de outro mês (entra na competência pela data da queda).`,
        {
          field: at(index, 'queda'),
        },
      );
    }

    if (minutesOf(retorno) < minutesOf(queda)) {
      throw new ValidationError('return-before-fall', `Ocorrência ${index + 1}: o retorno é antes da queda.`, {
        field: at(index, 'retorno'),
      });
    }

    // DA-17 (Bruno, 02/11/2026): acima de 72 h, a duração precisa de confirmação explícita no lançamento (além do AVISO de 24 h).
    const long = minutesOf(retorno) - minutesOf(queda) > CONFIRMAR_ACIMA_DE_MINUTOS;
    if (long && raw?.duracaoConfirmada !== true) {
      throw new ValidationError(
        'duration-unconfirmed',
        `Ocorrência ${index + 1}: a queda durou mais de 72 horas. Confira as datas e marque "Confirmo a duração".`,
        { field: at(index, 'duracaoConfirmada') },
      );
    }

    const obs = text(raw?.obs);
    if (obs.length > 200)
      throw new ValidationError('invalid-text', `Ocorrência ${index + 1}: observação com até 200 caracteres.`, { field: at(index, 'obs') });
    return { id: newId(), queda, retorno, obs: obs || null, duracaoConfirmada: long };
  });
}

/**
 * @param {{ store: object, competences: object, authorizer: object, audit: object, transaction?: Function, newId?: () => string }} deps
 */
export function createGeradorEntriesService({ newId = randomUUID, ...deps }) {
  const viewList = (rows) =>
    rows.length === 0
      ? null
      : Object.fromEntries(
          rows.map((r, i) => [
            `Ocorrência ${i + 1}`,
            `${shown(r.queda)} → ${shown(r.retorno)}${r.duracaoConfirmada ? ' (duração confirmada)' : ''}${r.obs ? ` (${r.obs})` : ''}`,
          ]),
        );
  return createMonthEntriesService({
    ...deps,
    rateio: 'GERADOR',
    module: 'gerador',
    entityPrefix: 'gerador-entrada',
    sections: {
      valores: {
        label: 'Valores do mês',
        parse: (input) => GERADOR_VALORES_DO_MES.parse(input),
        current: (entries) => entries.valores,
        view: (values) => GERADOR_VALORES_DO_MES.view(values),
        header: (values) => values,
      },
      ocorrencias: {
        label: 'Ocorrências (quedas de energia)',
        rows: true,
        parse: (input, month) => parseOcorrencias(input, month, newId),
        current: (entries) => entries.ocorrencias,
        view: viewList,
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
    shape: (header, rows) => ({
      valores: { precoDiesel: header?.precoDiesel ?? null },
      observacao: header?.observacao ?? null,
      ocorrencias: rows,
    }),
  });
}

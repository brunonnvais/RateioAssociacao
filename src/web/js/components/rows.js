// Lista de linhas repetíveis de um formulário (ex.: grupos do cliente com vigência, itens de uma tabela de divisão). Só
// apresentação: cada linha é um fieldset numerado com os campos e "Remover"; "Adicionar" cria a próxima. A regra (vigência
// sem sobreposição, soma 100%) é sempre conferida no servidor.
import { el } from '../dom.js';

let sequence = 0;

/**
 * @param {{ title: string, item: string, addLabel: string, emptyText: string, initial?: object[],
 *           fields: (values: object, prefix: string) => { nodes: Node[], read: () => object, first: HTMLElement,
 *                                                        controls?: Record<string, HTMLElement> } }} options
 *   item: nome de uma linha no singular (ex.: "Grupo"), usado na legenda ("Grupo 2") e no "Remover".
 */
export function createRows({ title, item, addLabel, emptyText, initial = [], fields }) {
  const rows = [];
  const list = el('div', { class: 'pf-rows-list' });
  const empty = el('p', { class: 'pf-muted' }, [emptyText]);
  const add = el('button', { type: 'button', class: 'pf-button pf-button--small' }, [addLabel]);
  const node = el('fieldset', { class: 'pf-rows' }, [el('legend', {}, [title]), empty, list, add]);
  // Ancora o resumo de erros do formulário: o primeiro campo da lista, ou o botão quando não há linha.
  const focusTarget = () => rows[0]?.first ?? add;

  function renumber() {
    rows.forEach((row, index) => {
      row.legend.textContent = `${item} ${index + 1}`;
      row.remove.lastChild.textContent = ` ${item.toLowerCase()} ${index + 1}`;
    });
    empty.hidden = rows.length > 0;
  }

  function append(values = {}) {
    sequence += 1;
    const prefix = `pf-linha-${sequence}`;
    const built = fields(values, prefix);
    const legend = el('legend', {});
    const remove = el('button', { type: 'button', class: 'pf-button pf-button--cancel pf-button--small' }, [
      'Remover',
      el('span', { class: 'pf-visually-hidden' }, ['']),
    ]);
    const box = el('fieldset', { class: 'pf-row' }, [legend, ...built.nodes, el('div', { class: 'pf-form-actions' }, [remove])]);
    const row = { box, legend, remove, read: built.read, first: built.first, controls: built.controls ?? {} };
    remove.addEventListener('click', () => {
      const index = rows.indexOf(row);
      rows.splice(index, 1);
      box.remove();
      renumber();
      (rows[index]?.first ?? rows[index - 1]?.first ?? add).focus();
    });
    rows.push(row);
    list.append(box);
    renumber();
    return row;
  }

  add.addEventListener('click', () => append().first.focus());
  for (const values of initial) append(values);
  renumber();

  // controlsAt: os campos da linha N na ordem ATUAL (depois de remover linhas), para marcar o campo com erro do servidor.
  return Object.freeze({
    node,
    read: () => rows.map((row) => row.read()),
    focusTarget,
    controlsAt: (index) => rows[index]?.controls ?? null,
    // C2 (E9.1): acrescenta linhas já preenchidas (ex.: "+ Repetir semanal"); a pessoa revê antes de gravar.
    addRows: (list) => list.map((values) => append(values)),
  });
}

/** Campo com rótulo (input ou select já criado), dica opcional. */
export function field(control, label, hint = null) {
  if (hint) control.setAttribute('aria-describedby', `${control.id}-dica`);
  return el('div', { class: 'pf-field' }, [
    el('label', { for: control.id }, [label]),
    ...(hint ? [el('p', { class: 'pf-field-hint', id: `${control.id}-dica` }, [hint])] : []),
    control,
  ]);
}

/** Select com as opções { valor, rotulo } e a escolhida. `placeholder` cria a primeira opção vazia. */
export function select(id, options, chosen = '', placeholder = null) {
  const node = el('select', { id });
  if (placeholder !== null) node.append(el('option', { value: '' }, [placeholder]));
  for (const option of options) {
    node.append(el('option', { value: option.valor, ...(option.valor === chosen ? { selected: '' } : {}) }, [option.rotulo]));
  }

  return node;
}

/** Mês (AAAA-MM) com o seletor do navegador. */
export const monthInput = (id, value = '') => el('input', { id, type: 'month', value: value ?? '' });

/** Mês AAAA-MM → "mm/aaaa"; vazio → "em aberto". */
export const monthText = (month) => (month ? `${month.slice(5)}/${month.slice(0, 4)}` : 'em aberto');

/** Período de vigência legível: "01/2026 a em aberto" vira "desde 01/2026". */
export const periodText = (inicio, fim) => (fim ? `${monthText(inicio)} a ${monthText(fim)}` : `desde ${monthText(inicio)}`);

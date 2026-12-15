// Aviso da dupla aprovação nas telas que gravam (base: PeopleFlow, aviso da D10). Toda gravação de usuários e perfis vira
// pedido na fila; NUNCA diz que a alteração foi aprovada.
import { el } from '../dom.js';
import { approvalRule } from './approval-rule.js';

/**
 * @param {unknown} _d10 mantido pela assinatura das telas copiadas do PeopleFlow (no Pulso o modo é sempre a fila)
 * @param {string} [detail] quem aprova nesta tela
 */
export function d10Notice(_d10, detail) {
  return el('div', { class: 'pf-d10', role: 'note', 'data-mode': 'fila-de-aprovacao' }, [
    el('strong', {}, ['Dupla aprovação: ']),
    'A alteração vai para aprovação e só vale depois de aprovada; ',
    approvalRule(),
    `. Acompanhe em "Aprovações".${detail ? ` ${detail}` : ''}`,
  ]);
}

/** A gravação sempre vira pedido na fila: o salvar nunca fica bloqueado pela tela (o servidor decide). */
export const writesBlocked = () => false;

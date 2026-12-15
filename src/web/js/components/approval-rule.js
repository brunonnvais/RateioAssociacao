// Teste do Pedro de 12/12/2026, item 15: o aviso fixo "quem pede não aprova" ficava errado na homologação com a
// autoaprovação ligada (DA-83, PULSO_HOMOLOG_AUTOAPROVACAO=1), em que quem pede também decide o próprio pedido. A frase vem
// daqui: começa com a regra de sempre e, se /api/ambiente diz que a autoaprovação está ligada, troca para a da homologação.
// Só texto: quem pode decidir continua sendo do servidor.
import { el } from '../dom.js';

export const RULE = 'quem pede não aprova';
export const SELF_APPROVAL_RULE =
  'nesta homologação a autoaprovação está ligada: quem pede também pode aprovar o próprio pedido (fica marcado na trilha)';

/** A frase da regra para o ambiente (sem resposta do ambiente: a regra de sempre). */
export const ruleText = (environment) => (environment?.autoaprovacao === true ? SELF_APPROVAL_RULE : RULE);

let environmentReady = Promise.resolve(null);

/** O app guarda aqui a resposta de /api/ambiente (a mesma promessa da faixa da homologação). */
export function rememberEnvironment(promise) {
  environmentReady = Promise.resolve(promise).catch(() => null);
  return promise;
}

/** A frase como nó de texto que se corrige quando o ambiente responde. */
export function approvalRule() {
  const node = el('span', { class: 'pf-approval-rule' }, [RULE]);
  environmentReady.then((environment) => {
    node.textContent = ruleText(environment);
  });
  return node;
}

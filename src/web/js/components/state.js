// Estados de tela padronizados (lição do protótipo): carregando, vazio, erro, negado, não encontrado.
// Componente simples em JavaScript puro, no visual do padrão da casa (opção A — F-02).
import { el } from '../dom.js';

const ROLES = { loading: 'status', empty: 'status', error: 'alert', denied: 'alert', notFound: 'alert' };
const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(tag, attributes) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  return node;
}

/** O ícone "processando" do sprite de marca do Tadeu (docs/marca/pulso-icons.svg, #ic-processando), sem redesenho. */
export const IC_PROCESSANDO = Object.freeze({ viewBox: '0 0 24 24', d: 'M12 3a9 9 0 1 0 9 9' });

/**
 * Spinner (E8.2): o #ic-processando do Tadeu girando 360° em 900 ms, linear (2,4 s com movimento reduzido), traço 1,7 e a cor
 * do texto (handoff: o ícone não carrega cor própria). Decorativo: a mensagem é o texto.
 */
export function brandSpinner() {
  const root = svg('svg', {
    class: 'pf-spinner',
    viewBox: IC_PROCESSANDO.viewBox,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.7',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  root.append(svg('path', { d: IC_PROCESSANDO.d }));
  return root;
}

/**
 * @param {'loading'|'empty'|'error'|'denied'|'notFound'} kind
 * @param {string} message
 * @param {Array<Node>} [actions] ações úteis (ex.: "Voltar ao início"); nunca "tentar novamente" sem efeito
 */
export function stateView(kind, message, actions = []) {
  const box = el('div', { class: 'pf-state', 'data-kind': kind, role: ROLES[kind] }, [el('p', {}, [message])]);
  if (kind === 'loading') {
    box.setAttribute('aria-busy', 'true');
    box.prepend(brandSpinner());
  }

  for (const action of actions) {
    box.append(action);
  }

  return box;
}

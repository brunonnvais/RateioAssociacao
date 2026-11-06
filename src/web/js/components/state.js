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

/** Spinner da marca: símbolo do Pulso (a linha de pulso) com dois arcos animados em CSS. Decorativo: a mensagem é o texto. */
export function brandSpinner() {
  const root = svg('svg', { class: 'pf-spinner', viewBox: '0 0 64 64', fill: 'none', 'aria-hidden': 'true', focusable: 'false' });
  const arc = (d, extra) => svg('path', { class: `pf-arc${extra}`, d, stroke: '#7CC4FF', 'stroke-width': '6', 'stroke-linecap': 'round' });
  root.append(
    svg('circle', { cx: '32', cy: '32', r: '14', stroke: '#FFFFFF', 'stroke-width': '5' }),
    svg('path', {
      class: 'pf-head',
      d: 'M21 33 H26 L28.5 27 L32 39 L35 24 L37.5 33 H43',
      stroke: '#F28C28',
      'stroke-width': '3',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
    arc('M48 12 C54 17 58 24 58 32', ''),
    arc('M16 52 C10 47 6 40 6 32', ' pf-arc2'),
  );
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

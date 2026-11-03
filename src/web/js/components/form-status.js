// Região ÚNICA de status de uma tela que grava (F39, F35 — QA de 09/10/2026): o aviso de sucesso que veio da tela anterior
// ("Alteração gravada…") e os erros de um envio moram no MESMO lugar. Cada novo envio limpa a região (um aviso verde antigo
// nunca fica ao lado de uma recusa nova) e só um elemento anuncia: role="status" no sucesso, role="alert" no erro.
import { el } from '../dom.js';
import { stateView } from './state.js';

/**
 * @param {{ notice?: string|Array<string|Node>|null }} [options] notice: aviso trazido da tela anterior (consumido uma vez);
 *   texto ou partes (ex.: texto e o link "ver o pedido")
 */
export function createStatusRegion({ notice = null } = {}) {
  const node = el('div', { class: 'pf-form-summary', tabindex: '-1' });
  if (notice) {
    node.append(el('div', { class: 'pf-flash', role: 'status' }, Array.isArray(notice) ? notice : [notice]));
  }

  function showError(message, actions = []) {
    node.replaceChildren(stateView('error', message, actions));
    node.focus();
  }

  return Object.freeze({
    node,

    /** Novo envio: some tudo o que estava na região (sucesso antigo ou erro anterior). */
    clear() {
      node.replaceChildren();
    },

    /** Mensagem geral (sem campo), com ações úteis opcionais (ex.: "Recarregar os dados"). */
    error: showError,

    /**
     * Todos os erros de uma vez: cada campo marcado (aria-invalid + mensagem em `#<id>-erro`), um resumo com links para
     * os campos e o foco no primeiro campo com erro. Sem campo conhecido → mensagem geral.
     * @param {{ errors: Array<{ campo: string, mensagem: string }>, inputs: Record<string, HTMLElement>,
     *           idOf: (campo: string) => string, fallback: string }} options
     */
    /** title(marcados): título do resumo, quando o padrão "Corrija os N campos" não descreve bem (ex.: regras da senha). */
    fieldErrors({ errors, inputs, idOf, fallback, title: titleOf = null }) {
      const marked = errors.filter((item) => inputs[item.campo]);
      const shown = new Set();
      for (const item of marked) {
        inputs[item.campo].setAttribute('aria-invalid', 'true');
        const error = document.getElementById(`${idOf(item.campo)}-erro`);
        // Vários erros no mesmo campo: embaixo dele fica o PRIMEIRO (QA do b5); o resumo lista todos.
        if (error && !shown.has(item.campo)) {
          shown.add(item.campo);
          error.textContent = item.mensagem;
          error.hidden = false;
        }
      }

      if (marked.length === 0) {
        showError(fallback);
        return;
      }

      const links = marked.map((item) => {
        const link = el('a', { href: `#${idOf(item.campo)}` }, [item.mensagem]);
        link.addEventListener('click', (event) => {
          event.preventDefault();
          inputs[item.campo].focus();
        });
        return el('li', {}, [link]);
      });
      const title =
        titleOf?.(marked) ?? (marked.length === 1 ? 'Corrija o campo indicado:' : `Corrija os ${marked.length} campos indicados:`);
      node.replaceChildren(
        el('div', { class: 'pf-state pf-form-errors', 'data-kind': 'error', role: 'alert' }, [el('p', {}, [title]), el('ul', {}, links)]),
      );
      inputs[marked[0].campo].focus();
    },
  });
}

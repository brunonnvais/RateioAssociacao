// E9.2 (perguntas do Pedro na homologação, 19/11/2026): dica "onde fica" no alto das telas do mês, para o que mora em outra
// tela (ex.: a exceção do mês é um ajuste da competência; o % de imposto é do cadastro do cliente). Só texto e link: nenhuma
// regra aqui.
import { el } from '../dom.js';

/**
 * @param {Array<{ text: string, href?: string, link?: string }>} items cada dica: texto e, se houver, o link para a tela
 */
export function whereHint(items) {
  return el('aside', { class: 'pf-where-hint', 'aria-label': 'Onde fica' }, [
    el(
      'ul',
      {},
      items.map(({ text, href, link }) =>
        el('li', {}, [text, ...(href ? [' ', el('a', { href, 'data-link': '' }, [link ?? 'Abrir'])] : [])]),
      ),
    ),
  ]);
}

// E9.2 (perguntas do Pedro na homologação, 19/11/2026): dica "onde fica" no alto das telas do mês, para o que mora em outra
// tela (ex.: a exceção do mês é um ajuste da competência; o % de imposto é do cadastro do cliente). Só texto e link: nenhuma
// regra aqui.
import { el } from '../dom.js';

/**
 * @param {Array<{ text: string, href?: string, link?: string, permission?: string }>} items cada dica: texto e, se houver, o
 *   link para a tela (só para quem tem a permissão de ver aquela tela; o texto aparece sempre)
 * @param {{ permissions?: string[] } | null} [user]
 */
export function whereHint(items, user = null) {
  const can = new Set(user?.permissions ?? []);
  return el('aside', { class: 'pf-where-hint', 'aria-label': 'Onde fica' }, [
    el(
      'ul',
      {},
      items.map(({ text, href, link, permission }) =>
        el('li', {}, [
          text,
          ...(href && (!permission || can.has(permission)) ? [' ', el('a', { href, 'data-link': '' }, [link ?? 'Abrir'])] : []),
        ]),
      ),
    ),
  ]);
}

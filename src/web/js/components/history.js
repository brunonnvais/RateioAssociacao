// F37 — "Histórico de alterações" de um registro (colaborador, perfil): lista semântica, a mais recente primeiro, 20 por
// vez ("Carregar mais"). Só apresentação do que o servidor devolve (rótulos, datas e login já formatados; nunca id).
import { el } from '../dom.js';
import { stateView } from './state.js';
import { requestJson } from '../api.js';

/**
 * "Histórico de alterações" do colaborador: lista semântica, a mais recente primeiro, 20 por vez ("Carregar mais").
 * Só apresentação do que o servidor devolve (rótulos, datas e login já formatados; nunca id nem chave interna).
 * @param {string} endpoint ex.: /api/colaboradores/<id>/historico
 */
export function historySection(endpoint) {
  const list = el('ol', { class: 'pf-history-list' });
  const status = el('div', { class: 'pf-history-status', 'aria-live': 'polite' });
  const more = el('button', { type: 'button', class: 'pf-button pf-button--cancel', hidden: '' }, ['Carregar mais']);
  const section = el('section', { class: 'pf-history', 'aria-labelledby': 'pf-historico-titulo' }, [
    el('h2', { id: 'pf-historico-titulo' }, ['Histórico de alterações']),
    status,
    list,
    more,
  ]);
  let page = 0;

  async function load() {
    more.disabled = true;
    status.replaceChildren(stateView('loading', 'Carregando o histórico…'));
    const { status: code, body } = await requestJson('GET', `${endpoint}?pagina=${page + 1}`);
    more.disabled = false;
    if (code !== 200) {
      const retry = el('button', { type: 'button', class: 'pf-button' }, ['Tentar novamente']);
      retry.addEventListener('click', () => load());
      status.replaceChildren(stateView('error', body?.error ?? 'Não foi possível carregar o histórico.', [retry]));
      return;
    }

    page = body.pagina;
    status.replaceChildren();
    if (body.total === 0) {
      status.replaceChildren(el('p', { class: 'pf-muted' }, ['Nenhuma alteração registrada.']));
    }

    const items = body.itens.map(historyItem);
    list.append(...items);
    more.hidden = !body.temMais;
    if (page > 1 && items[0]) {
      items[0].focus(); // "Carregar mais": o foco vai para o primeiro item novo
    }
  }

  more.addEventListener('click', () => load());
  load();
  return section;
}

/** Um item do histórico: o quê, quando, quem, aviso da D10 e as mudanças (de → para; no cadastro, valores iniciais). */
function historyItem(item) {
  const isCreation = item.mudancas.length > 0 && item.mudancas.every((change) => change.antes === null);
  const head = el('p', { class: 'pf-history-head' }, [
    el('strong', {}, [item.cargaInicial ? 'Carga inicial' : item.operacao]),
    ...(item.cargaInicial?.arquivo ? [' · arquivo ', item.cargaInicial.arquivo] : []),
    ...(item.cargaInicial?.origem ? [' · origem ', item.cargaInicial.origem] : []),
    ' · ',
    el('time', { datetime: item.quandoIso }, [item.quando]),
    ' · por ',
    item.quem,
    ...(item.aprovadoPor ? [' · aprovada por ', item.aprovadoPor] : []),
  ]);
  const changes = el('dl', { class: 'pf-history-changes' });
  for (const change of item.mudancas) {
    const value = isCreation
      ? el('dd', {}, [change.depois])
      : el('dd', { class: 'pf-history-change' }, [
          el('span', { class: 'pf-history-from' }, [el('span', { class: 'pf-history-label' }, ['de ']), change.antes]),
          el('span', { class: 'pf-history-arrow', 'aria-hidden': 'true' }, [' → ']),
          el('span', { class: 'pf-history-to' }, [el('span', { class: 'pf-history-label' }, ['para ']), change.depois]),
        ]);
    changes.append(el('dt', {}, [change.campo]), value);
  }

  return el('li', { class: 'pf-history-item', tabindex: '-1' }, [
    head,
    ...(item.aplicadaDireto
      ? [
          el('p', { class: 'pf-history-d10' }, [
            item.aplicadaPelaMigracao
              ? 'Aplicada direto pela migração, sem passar pela fila'
              : 'Aplicada direto (dupla checagem ainda não implementada)',
          ]),
        ]
      : []),
    ...(isCreation ? [el('p', { class: 'pf-history-note' }, ['Valores iniciais:'])] : []),
    item.mudancas.length > 0 ? changes : el('p', { class: 'pf-muted' }, ['Sem mudança nos campos da tela.']),
  ]);
}

// F38 — Grid padrão em JavaScript puro (plano docs/planos/f38-grid-padrao.md). Sem regra de negócio: colunas, sigilo,
// validação e limites vêm do servidor. O estado (página, tamanho, ordem, busca e filtros) fica na URL: link copiado,
// refresh e voltar/avançar reproduzem a lista (B9–B11). Resposta atrasada nunca sobrescreve a atual (B10).
// Busca e filtros de texto só aplicam com "Filtrar"/Enter (B8); filtros de lista aplicam na seleção.
// Desktop: tabela com cabeçalho classificável. Celular (≤ 768 px, CSS): cartões com rótulo em cada valor.
import { el } from '../dom.js';
import { stateView } from './state.js';
import { handleSessionSignal } from '../api.js';

const PAGE_SIZES = ['5', '10', '25'];
const LIST_PARAMS = new Set(['pagina', 'tamanho', 'ordem', 'direcao']);
const formatDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
/** Instante → "dd/mm/aaaa hh:mm:ss" (horário de Brasília), como nas outras telas. */
const formatDateTime = (iso) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
    .format(new Date(iso))
    .replace(',', '');
const count = (n) => n.toLocaleString('pt-BR');

/** Valor exibido na célula (data dd/mm/aaaa, rótulo da lista, "—" para vazio). */
function display(column, value) {
  if (value === null || value === undefined || value === '') return '—';
  if (column.tipo === 'data') return formatDate(value);
  if (column.tipo === 'datahora') return formatDateTime(value);
  if (column.tipo === 'lista') {
    const option = column.opcoes.find((item) => item.valor === value);
    // 1.1-C4.1: opção com tom (ex.: situação na Central) = marcador colorido + o texto (a cor nunca sozinha)
    return option?.tom ? el('span', { class: `pf-status pf-status--${option.tom}` }, [option.rotulo]) : (option?.rotulo ?? value);
  }
  if (column.moeda) return Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); // 1.1-F8
  return String(value);
}

/** Classe da célula: principal (título do cartão) e sem quebra para datas e listas (ex.: "08/02/2016", "Afastado"). */
const cellClass = (column) =>
  [
    column.principal ? 'pf-grid-principal' : '',
    column.semQuebra || ['data', 'datahora', 'lista', 'numero'].includes(column.tipo) ? 'pf-grid-nowrap' : '',
    column.secundaria ? 'pf-grid-secondary' : '',
  ]
    .filter(Boolean)
    .join(' ');

const hasFilters = (params) => [...params.keys()].some((key) => key === 'busca' || key.startsWith('filtro.'));

/**
 * @param {{ endpoint: string, exportEndpoint: string, label: string, singular: string, emptyText: string, filteredEmptyText?: string,
 *           primaryAction?: Node, rowAction?: (item: object) => Node }} options
 *   label/singular: nome da lista no plural e no singular (ex.: "colaboradores"/"colaborador"), no resumo e no anúncio.
 *   gender: 'm' (padrão) ou 'f' — concordância do anúncio ("1 ocorrência encontrada").
 *   primaryAction: ação principal na barra (ex.: "Novo colaborador"), já filtrada por permissão pela tela.
 *   rowAction: ação de cada linha (ex.: "Visualizar"); coluna "Ações" no desktop, botão no fim do cartão no celular.
 */
/** Chave de sessão com a última consulta da lista, para o "Voltar à lista" das telas internas manter os filtros. */
export const lastListKey = (label) => `pf:lista:${label}`;

/**
 * Faixa média do computador (a mesma em que as colunas secundárias saem): aqui, a tabela que não cabe vira cartões. Abaixo,
 * já é cartão (celular); acima, a tabela larga rola dentro da própria área, com a coluna Ações fixa (QA do b7).
 */
const MEDIUM_DESKTOP = '(min-width: 48.0625rem) and (max-width: 80rem)';

/** E9.2: tempo máximo de espera da lista (as listas respondem em menos de 1 s; a sessão do servidor tem limite próprio). */
export const GRID_TIMEOUT_MS = 20_000;

export function createGrid({
  endpoint,
  exportEndpoint,
  label,
  singular,
  emptyText,
  filteredEmptyText = 'Nenhum resultado para a busca e os filtros aplicados.',
  primaryAction = null,
  rowAction = null,
  gender = 'm',
}) {
  // Base dos ids dos campos: o nome da lista sem acento e sem espaço (ex.: "erros e avisos" → "erros-e-avisos"); um id com
  // espaço quebra o "for" dos rótulos e a volta do foco depois de ordenar.
  const idBase = label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .toLowerCase();
  const root = el('section', { class: 'pf-grid', 'aria-label': `Lista de ${label}` });
  const live = el('p', { class: 'pf-visually-hidden', 'aria-live': 'polite' });
  const notice = el('div', { class: 'pf-grid-notice' });
  const results = el('div', { class: 'pf-grid-results' });
  let toolbar = null;
  let columns = null;
  let requestId = 0;
  let controller = null;
  let focusAfterRender = null;
  let serverSort = null; // ordem que o servidor aplicou (a padrão da lista quando a URL não diz)

  const currentParams = () => new URLSearchParams(window.location.search);

  /** Muda a URL (estado da lista) e recarrega. */
  function go(params, { focus } = {}) {
    const query = params.toString();
    window.history.pushState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    focusAfterRender = focus ?? null;
    load();
  }

  function withParam(changes) {
    const params = currentParams();
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }

    return params;
  }

  function clearFilters() {
    const params = new URLSearchParams();
    for (const [key, value] of currentParams()) {
      if (LIST_PARAMS.has(key) && key !== 'pagina') params.append(key, value);
    }

    go(params, { focus: '[name="busca"]' });
  }

  // ---------- Barra: busca com lupa, filtros por coluna, CSV ----------
  function buildToolbar(canExport) {
    const params = currentParams();
    const form = el('form', { class: 'pf-grid-form', role: 'search' });
    const searchId = `${idBase}-busca`;
    const search = el('div', { class: 'pf-grid-search' }, [
      el('label', { for: searchId, class: 'pf-visually-hidden' }, [`Buscar ${label}`]),
      el('input', {
        id: searchId,
        name: 'busca',
        type: 'search',
        maxlength: '100',
        placeholder: 'Buscar',
        value: params.get('busca') ?? '',
      }),
      el('button', { type: 'submit', class: 'pf-button' }, [searchIcon(), 'Filtrar']),
    ]);

    const panelId = `${idBase}-filtros`;
    const activeFilters = [...params.keys()].filter((key) => key.startsWith('filtro.'));
    const activeCount = new Set(activeFilters.map((key) => key.split('.')[1])).size;
    const toggle = el(
      'button',
      { type: 'button', class: 'pf-button pf-button--cancel', 'aria-expanded': 'false', 'aria-controls': panelId },
      [activeCount ? `Filtros (${activeCount})` : 'Filtros'],
    );
    const panel = el('fieldset', { id: panelId, class: 'pf-grid-filters', hidden: '' }, [el('legend', {}, ['Filtros por coluna'])]);
    for (const column of columns.filter((candidate) => candidate.filtro)) {
      panel.append(filterField(column, params, form));
    }

    panel.append(
      el('div', { class: 'pf-grid-filter-actions' }, [el('button', { type: 'submit', class: 'pf-button' }, ['Filtrar']), clearButton()]),
    );
    toggle.addEventListener('click', () => {
      const open = panel.hidden;
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const next = new URLSearchParams();
      for (const [key, value] of currentParams()) {
        if (LIST_PARAMS.has(key) && key !== 'pagina') next.append(key, value);
      }

      for (const [key, value] of new FormData(form)) {
        if (String(value).trim() !== '') next.append(key, String(value).trim());
      }

      go(next);
    });

    const actions = el('div', { class: 'pf-grid-actions' }, [toggle]);
    if (primaryAction) {
      actions.prepend(primaryAction);
    }

    if (canExport) {
      const csv = el('button', { type: 'button', class: 'pf-button' }, ['CSV']);
      csv.addEventListener('click', () => exportCsv(csv));
      actions.append(csv);
    }

    form.append(search, actions, panel);
    return el('div', { class: 'pf-grid-toolbar' }, [form, mobileSort()]);
  }

  function filterField(column, params, form) {
    const id = `${idBase}-filtro-${column.chave}`;
    const name = `filtro.${column.chave}`;
    if (column.tipo === 'lista') {
      const selected = new Set(params.getAll(name));
      const group = el('fieldset', { class: 'pf-grid-filter pf-grid-filter--list' }, [el('legend', {}, [column.rotulo])]);
      // id pela posição: o valor pode ter espaço ou acento (ex.: o nome de uma etiqueta de regime, 1.1-B), que não serve em id.
      column.opcoes.forEach((option, index) => {
        const input = el('input', { type: 'checkbox', name, value: option.valor, id: `${id}-${index}` });
        input.checked = selected.has(option.valor);
        // Filtro de lista aplica na seleção (plano F38-AC-05).
        input.addEventListener('change', () => form.requestSubmit());
        group.append(el('label', { for: `${id}-${index}`, class: 'pf-grid-check' }, [input, option.rotulo]));
      });

      return group;
    }

    if (column.tipo === 'data') {
      return el('fieldset', { class: 'pf-grid-filter pf-grid-filter--date' }, [
        el('legend', {}, [column.rotulo]),
        el('label', { for: `${id}-de` }, ['De']),
        el('input', { id: `${id}-de`, name: `${name}.de`, type: 'date', value: params.get(`${name}.de`) ?? '' }),
        el('label', { for: `${id}-ate` }, ['Até']),
        el('input', { id: `${id}-ate`, name: `${name}.ate`, type: 'date', value: params.get(`${name}.ate`) ?? '' }),
      ]);
    }

    return el('div', { class: 'pf-grid-filter' }, [
      el('label', { for: id }, [column.rotulo]),
      el('input', { id, name, type: 'text', maxlength: '100', value: params.get(name) ?? '' }),
    ]);
  }

  /** Celular: ordenação por seletor (o cabeçalho da tabela não aparece nos cartões). */
  function mobileSort() {
    const params = currentParams();
    const sortSelect = el('select', { id: `${idBase}-ordem`, name: 'ordem' });
    for (const column of columns.filter((candidate) => candidate.classificavel)) {
      const option = el('option', { value: column.chave }, [column.rotulo]);
      option.selected = column.chave === (params.get('ordem') ?? serverSort?.coluna ?? columns.find((c) => c.classificavel)?.chave);
      sortSelect.append(option);
    }

    const directionSelect = el('select', { id: `${idBase}-direcao`, name: 'direcao' }, [
      el('option', { value: 'asc' }, ['Crescente']),
      el('option', { value: 'desc' }, ['Decrescente']),
    ]);
    // 1.1-A: sem direção na URL, vale a do servidor (ex.: registro das sincronizações, mais recente primeiro).
    directionSelect.value = params.get('direcao') ?? serverSort?.direcao ?? 'asc';
    const apply = (focus) => go(withParam({ ordem: sortSelect.value, direcao: directionSelect.value, pagina: null }), { focus });
    sortSelect.addEventListener('change', () => apply(`#${idBase}-ordem`));
    directionSelect.addEventListener('change', () => apply(`#${idBase}-direcao`));
    return el('div', { class: 'pf-grid-mobile-sort' }, [
      el('label', { for: `${idBase}-ordem` }, ['Ordenar por']),
      sortSelect,
      el('label', { for: `${idBase}-direcao`, class: 'pf-visually-hidden' }, ['Direção']),
      directionSelect,
    ]);
  }

  function clearButton() {
    const button = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Limpar filtros']);
    button.addEventListener('click', clearFilters);
    return button;
  }

  // ---------- Exportação CSV (F-07): colunas visíveis, filtros e ordem atuais ----------
  async function exportCsv(button) {
    const params = currentParams();
    params.delete('pagina');
    params.delete('tamanho');
    button.disabled = true;
    notice.replaceChildren();
    try {
      const response = await fetch(`${exportEndpoint}?${params}`, { credentials: 'same-origin' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        notice.replaceChildren(stateView('error', body.error ?? 'Não foi possível exportar agora. Tente novamente.'));
        return;
      }

      const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? `${label}.csv`;
      const url = URL.createObjectURL(await response.blob());
      const link = el('a', { href: url, download: name, hidden: '' });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      notice.replaceChildren(stateView('error', 'Não foi possível exportar agora. Verifique a conexão e tente novamente.'));
    } finally {
      button.disabled = false;
    }
  }

  // ---------- Resultados: tabela/cartões, paginação, estados ----------
  function renderResults(body) {
    const params = currentParams();
    if (body.total === 0) {
      const filtered = hasFilters(params);
      results.replaceChildren(stateView('empty', filtered ? filteredEmptyText : emptyText, filtered ? [clearButton()] : []));
      return;
    }

    const lastPage = Math.max(1, Math.ceil(body.total / body.tamanho));
    if (body.itens.length === 0) {
      const toLast = el('button', { type: 'button', class: 'pf-button' }, ['Ir para a última página']);
      toLast.addEventListener('click', () => go(withParam({ pagina: String(lastPage) })));
      results.replaceChildren(stateView('notFound', `A página ${body.pagina} não existe (a lista tem ${lastPage}).`, [toLast]));
      return;
    }

    const first = (body.pagina - 1) * body.tamanho + 1;
    const last = first + body.itens.length - 1;
    const summary = `${count(first)}–${count(last)} de ${count(body.total)}`;
    const table = el('table', { class: 'pf-grid-table', tabindex: '-1' }, [
      el('caption', { class: 'pf-visually-hidden' }, [`Lista de ${label}, ${summary}. Cabeçalhos ordenam a lista.`]),
      el('thead', {}, [
        el('tr', {}, [
          ...columns.map((column) => headerCell(column, body.ordem)),
          ...(rowAction ? [el('th', { scope: 'col', class: 'pf-grid-actions-head' }, ['Ações'])] : []),
        ]),
      ]),
      el(
        'tbody',
        {},
        body.itens.map((item) =>
          el('tr', {}, [
            ...columns.map((column) =>
              el('td', { 'data-label': column.rotulo, class: cellClass(column) }, [display(column, item[column.chave])]),
            ),
            ...(rowAction ? [el('td', { class: 'pf-grid-row-action' }, [rowAction(item)])] : []),
          ]),
        ),
      ),
    ]);
    results.replaceChildren(el('div', { class: 'pf-grid-table-wrap' }, [table]), pager(body, summary, lastPage));
    fitTable();
  }

  /**
   * QA da A9 (janela de ~1.060 px): na faixa média do computador, a tabela que não cabe na área — mesmo sem as colunas secundárias — vira
   * cartões, como no celular, em vez de esconder colunas atrás da coluna Ações fixa. Recalcula a cada lista e quando a
   * largura da área muda (não quando a altura muda: sem laço).
   */
  function fitTable() {
    root.classList.remove('pf-grid--cards');
    const wrap = results.querySelector('.pf-grid-table-wrap');
    if (!wrap || !window.matchMedia(MEDIUM_DESKTOP).matches) return;
    if (wrap.scrollWidth > wrap.clientWidth + 1) root.classList.add('pf-grid--cards');
  }

  function headerCell(column, sort) {
    const secondary = column.secundaria ? ' pf-grid-secondary' : '';
    if (!column.classificavel) return el('th', { scope: 'col', class: `pf-grid-th-static${secondary}` }, [column.rotulo]);
    const active = sort.coluna === column.chave;
    const next = active && sort.direcao === 'asc' ? 'desc' : 'asc';
    const button = el('button', { type: 'button', class: 'pf-grid-sort', 'data-sort': column.chave }, [
      column.rotulo,
      el('span', { 'aria-hidden': 'true', class: 'pf-grid-sort-icon' }, [active ? (sort.direcao === 'asc' ? '▲' : '▼') : '↕']),
    ]);
    button.addEventListener('click', () =>
      go(withParam({ ordem: column.chave, direcao: next, pagina: null }), { focus: `[data-sort="${column.chave}"]` }),
    );
    return el(
      'th',
      { scope: 'col', class: secondary.trim(), 'aria-sort': active ? (sort.direcao === 'asc' ? 'ascending' : 'descending') : 'none' },
      [button],
    );
  }

  function pager(body, summary, lastPage) {
    const sizeId = `${idBase}-tamanho`;
    const size = el('select', { id: sizeId });
    for (const value of PAGE_SIZES) {
      const option = el('option', { value }, [value]);
      option.selected = Number(value) === body.tamanho;
      size.append(option);
    }

    size.addEventListener('change', () => go(withParam({ tamanho: size.value, pagina: null }), { focus: `#${sizeId}` }));
    const previous = el('button', { type: 'button', class: 'pf-button pf-button--cancel', 'data-page': 'anterior' }, ['‹ Anterior']);
    const next = el('button', { type: 'button', class: 'pf-button pf-button--cancel', 'data-page': 'proxima' }, ['Próxima ›']);
    previous.disabled = body.pagina <= 1;
    next.disabled = body.pagina >= lastPage;
    previous.addEventListener('click', () => go(withParam({ pagina: String(body.pagina - 1) }), { focus: '[data-page="anterior"]' }));
    next.addEventListener('click', () => go(withParam({ pagina: String(body.pagina + 1) }), { focus: '[data-page="proxima"]' }));
    return el('nav', { class: 'pf-grid-pager', 'aria-label': 'Paginação' }, [
      el('span', { class: 'pf-grid-summary' }, [summary]),
      el('span', { class: 'pf-grid-size' }, [el('label', { for: sizeId }, ['Por página']), size]),
      el('span', { class: 'pf-grid-pages' }, [previous, el('span', {}, [`Página ${count(body.pagina)} de ${count(lastPage)}`]), next]),
    ]);
  }

  // ---------- Carga (com descarte de resposta obsoleta e lista inerte durante a recarga) ----------
  async function load() {
    const id = ++requestId;
    controller?.abort();
    controller = new AbortController();
    notice.replaceChildren();
    if (columns) {
      results.inert = true;
      results.setAttribute('aria-busy', 'true');
      notice.replaceChildren(stateView('loading', `Atualizando ${label}…`));
    } else {
      results.replaceChildren(stateView('loading', `Carregando ${label}…`));
    }

    let response;
    let body;
    // E9.2 (defeito do Pedro, 19/11/2026): a lista nunca fica em "Carregando…" para sempre. Sem resposta em
    // GRID_TIMEOUT_MS, a chamada é cancelada e a tela mostra o erro com "Tentar novamente".
    let timedOut = false;
    const request = controller;
    const timer = setTimeout(() => {
      timedOut = true;
      request.abort();
    }, GRID_TIMEOUT_MS);
    try {
      response = await fetch(`${endpoint}${window.location.search}`, {
        credentials: 'same-origin',
        signal: request.signal,
        headers: { accept: 'application/json' },
      });
      body = await response.json().catch((error) => {
        if (timedOut) throw error; // o tempo-limite estourou no meio do corpo: é demora, não resposta inválida
        return {};
      });
    } catch (error) {
      if (id !== requestId) return;
      if (error.name === 'AbortError' && !timedOut) return;
      response = null;
    } finally {
      clearTimeout(timer);
    }

    if (id !== requestId) return; // resposta de uma consulta anterior: descartada
    results.inert = false;
    results.removeAttribute('aria-busy');
    notice.replaceChildren();

    if (response?.status === 200) {
      try {
        showList(body);
      } catch (error) {
        // Resposta que a tela não consegue montar: erro claro com "Tentar novamente", nunca o carregamento sem fim.
        console.error('Lista não montada:', label, error);
        failed(`Não foi possível mostrar ${label}.`);
      }
      return;
    }

    // Sessão expirou (o app leva ao login e volta a esta lista, com os filtros) ou a senha precisa ser trocada (b5).
    if (response && handleSessionSignal(endpoint, response.status, body)) return;

    if (response?.status === 403) {
      toolbar?.remove();
      results.replaceChildren(
        stateView('denied', 'Você não tem permissão para ver esta lista.', [el('a', { href: '/', 'data-link': '' }, ['Voltar ao início'])]),
      );
      return;
    }

    if (response?.status === 400) {
      const clean = el('a', { href: window.location.pathname, 'data-link': '' }, ['Abrir a lista sem filtros']);
      results.replaceChildren(stateView('error', `Endereço da lista inválido: ${body.error ?? 'parâmetro não reconhecido.'}`, [clean]));
      return;
    }

    failed(timedOut ? `O servidor demorou para responder e ${label} não foram carregados.` : `Não foi possível carregar ${label}.`);
  }

  /** Erro da lista com "Tentar novamente" (a nova tentativa monta tudo o que a primeira não montou). */
  function failed(message) {
    const retry = el('button', { type: 'button', class: 'pf-button' }, ['Tentar novamente']);
    retry.addEventListener('click', () => load());
    results.replaceChildren(stateView('error', `${message} Verifique a conexão e tente novamente.`, [retry]));
  }

  /** Monta a lista a partir da resposta 200 (colunas e toolbar na primeira carga). */
  function showList(body) {
    if (!columns) {
      try {
        columns = body.colunas;
        serverSort = body.ordem ?? null;
        toolbar = buildToolbar(body.podeExportar);
        root.insertBefore(toolbar, notice);
      } catch (error) {
        // a próxima tentativa monta tudo de novo
        toolbar?.remove();
        toolbar = null;
        columns = null;
        throw error;
      }
    }

    try {
      window.sessionStorage.setItem(lastListKey(label), window.location.search);
    } catch {
      // armazenamento indisponível (ex.: navegação privada): o "Voltar à lista" abre a lista sem filtros
    }

    renderResults(body);
    // Concordância com o gênero do nome da lista (ex.: "1 ocorrência encontrada", "3 colaboradores encontrados").
    const found = gender === 'f' ? ['encontrada', 'encontradas'] : ['encontrado', 'encontrados'];
    live.textContent = body.total === 1 ? `1 ${singular} ${found[0]}.` : `${count(body.total)} ${label} ${found[1]}.`;
    restoreFocus();
  }

  function restoreFocus() {
    if (!focusAfterRender) return;
    const target = root.querySelector(focusAfterRender);
    focusAfterRender = null;
    if (target && !target.disabled) {
      target.focus();
    } else if (target?.closest('.pf-grid-pages')) {
      // Chegou à primeira/última página: o botão usado ficou desabilitado; o foco vai para o outro botão da paginação.
      (root.querySelector('.pf-grid-pages button:not([disabled])') ?? root.querySelector('.pf-grid-table'))?.focus();
    } else {
      root.querySelector('.pf-grid-table')?.focus();
    }
  }

  if (typeof ResizeObserver === 'function') {
    let lastWidth = 0;
    new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      if (width === lastWidth) return;
      lastWidth = width;
      fitTable();
    }).observe(root);
  }

  root.append(live, notice, results);
  load();
  return root;
}

function searchIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [name, value] of Object.entries({
    viewBox: '0 0 24 24',
    'aria-hidden': 'true',
    focusable: 'false',
    class: 'pf-grid-search-icon',
  })) {
    svg.setAttribute(name, value);
  }

  const circle = document.createElementNS(ns, 'circle');
  for (const [name, value] of Object.entries({ cx: '11', cy: '11', r: '7', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' })) {
    circle.setAttribute(name, value);
  }

  const handle = document.createElementNS(ns, 'path');
  for (const [name, value] of Object.entries({
    d: 'M20 20l-4-4',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
  })) {
    handle.setAttribute(name, value);
  }

  svg.append(circle, handle);
  return svg;
}

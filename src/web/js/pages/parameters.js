// Parâmetros com vigência (E1, plano 2.3; DA-31, DA-43, DA-44): o código só tem o catálogo (o que cada parâmetro é); os
// valores entram aqui, com vigência por mês e justificativa, e só valem depois de aprovados pelo gestor (DA-41). Lista por
// rateio com o valor vigente no mês escolhido; detalhe com todas as vigências e "Nova vigência". Tabelas de divisão
// (cliente → %) são versionadas inteiras; a soma é conferida no servidor (o leitor pt-BR é o mesmo dos dois lados).
import { el } from '../dom.js';
import { approvalRule } from '../components/approval-rule.js';
import { EXEMPLOS } from '../components/exemplos.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { createRows, field, monthInput, monthText, periodText, select } from '../components/rows.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { requestJson } from '../api.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../compartilhado/numero-ptbr.js';

const SENT = 'Enviado para aprovação. A nova vigência só vale depois de aprovada (acompanhe em "Aprovações").';
const SENT_CANCEL = 'Enviado para aprovação. A vigência só é cancelada depois de aprovada (acompanhe em "Aprovações").';
const NUMERIC = new Set(['percentual', 'reais', 'decimal', 'inteiro']);
const TYPE_LABELS = Object.freeze({
  percentual: 'Percentual (%)',
  reais: 'Valor em reais',
  decimal: 'Número decimal',
  inteiro: 'Número inteiro',
  texto: 'Texto',
  opcao: 'Opção',
  cliente: 'Cliente',
  distribuicao: 'Tabela de divisão (cliente → %)',
});
const back = () => el('a', { href: '/parametros', 'data-link': '', class: 'pf-back-link' }, ['‹ Voltar aos parâmetros']);
// Mês no horário de Brasília (no último dia do mês, à noite, o UTC já estaria no mês seguinte).
const currentMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date());

/** Exemplo do formato aceito, por tipo (a mesma regra do leitor único). */
const HINTS = Object.freeze({
  percentual: 'Em %, com vírgula decimal. Ex.: 13,5',
  reais: 'Em R$, até 2 casas. Ex.: 1.234,56',
  decimal: 'Com vírgula decimal. Ex.: 40 ou 0,85',
  inteiro: 'Número inteiro. Ex.: 12',
});

/** Confere o número no navegador com o MESMO leitor do servidor: o erro aparece antes de enviar (o servidor confere de novo). */
function checkNumber(input, error, definition) {
  input.addEventListener('blur', () => {
    if (input.value.trim() === '') return;
    // Mesma regra do servidor: negativo só quando a faixa permite.
    const negativo = definition.minimo === null || definition.minimo.startsWith('-');
    const result = lerNumeroPtBr(input.value, { tipo: definition.tipo, casas: definition.casas ?? undefined, negativo });
    if (result.ok) input.removeAttribute('aria-invalid');
    else input.setAttribute('aria-invalid', 'true');
    error.textContent = result.ok ? '' : result.erro;
    error.hidden = result.ok;
  });
}

// ------------------------------------------------------------------------------------------------------------- lista

const SENT_BATCH = 'Lote enviado para aprovação (um pedido). Os valores só valem depois de aprovados.';
/** E9.5: entra no lote o valor global (tabelas de divisão e valores por cliente continuam no detalhe). */
const batchable = (item) => item.tipo !== 'distribuicao' && item.escopo === 'global';
/** Busca sem acento e sem caixa. */
const fold = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
/** O valor guardado como o campo mostra (número em pt-BR; opção e cliente pelo valor do select). */
const editText = (item) => {
  const raw = item.ultima?.valor ?? '';
  return raw !== '' && NUMERIC.has(item.tipo) ? formatarNumeroPtBr(raw) : raw;
};

/**
 * E9.5 (pedido do Pedro, 18/11/2026): os parâmetros numa tabela por rateio, com o valor vigente, o mês de início e um
 * filtro; "Editar em lote" muda vários valores e envia UM pedido com o "de → para" de cada mudança.
 * @param {{ takeFlash: () => string|null, navigate: Function }} context
 */
export function parametersPage({ takeFlash, navigate }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const params = new URLSearchParams(window.location.search);
  const month = monthInput('pf-parametros-mes', params.get('mes') ?? currentMonth());
  const show = el('button', { type: 'submit', class: 'pf-button' }, ['Mostrar']);
  const form = el('form', { class: 'pf-inline-form', novalidate: '' }, [field(month, 'Valores vigentes no mês'), show]);
  const rateioFilter = el('select', { id: 'pf-parametros-rateio' }, [el('option', { value: '' }, ['Todos os rateios'])]);
  const search = el('input', { id: 'pf-parametros-busca', type: 'search', autocomplete: 'off' });
  const filters = el('div', { class: 'pf-inline-form' }, [field(rateioFilter, 'Rateio'), field(search, 'Buscar parâmetro')]);
  const editButton = el('button', { type: 'button', class: 'pf-button pf-button--edit', hidden: '' }, ['Editar em lote']);
  const list = el('div', {}, [stateView('loading', 'Carregando os parâmetros…')]);
  const batchPanel = el('div', { class: 'pf-block pf-batch-panel', hidden: '' });
  /** @type {Array<{ item: object, row: HTMLElement, section: HTMLElement, control: HTMLElement|null, initial: string, error: HTMLElement|null }>} */
  let rows = [];
  let editing = false;
  let clients = [];
  let clientsFailed = false;
  let lastBody = null;

  function applyFilter() {
    const wanted = rateioFilter.value;
    const text = fold(search.value.trim());
    const visibleSections = new Set();
    for (const entry of rows) {
      const show = (!wanted || entry.item.rateioRotulo === wanted) && (!text || fold(entry.item.rotulo).includes(text));
      entry.row.hidden = !show;
      if (show) visibleSections.add(entry.section);
    }

    for (const section of list.querySelectorAll('section')) section.hidden = !visibleSections.has(section);
  }

  function control(item, index) {
    const id = `pf-lote-${index}`;
    if (item.tipo === 'opcao') return select(id, item.opcoes, item.ultima?.valor ?? '', 'Escolha');
    if (item.tipo === 'cliente') return select(id, clients, item.ultima?.valor ?? '', 'Escolha o cliente');
    const input = el('input', { id, type: 'text', inputmode: NUMERIC.has(item.tipo) ? 'decimal' : 'text', value: editText(item) });
    return input;
  }

  function render(body) {
    rows = [];
    const byRateio = new Map();
    for (const item of body.itens) {
      if (!byRateio.has(item.rateioRotulo)) byRateio.set(item.rateioRotulo, []);
      byRateio.get(item.rateioRotulo).push(item);
    }

    if (rateioFilter.options.length === 1) {
      for (const rateio of byRateio.keys()) rateioFilter.append(el('option', { value: rateio }, [rateio]));
    }

    let index = 0;
    const sections = [...byRateio].map(([rateio, items]) => {
      const tbody = el('tbody');
      const section = el('section', { class: 'pf-block' }, [
        el('h2', {}, [rateio]),
        el('div', { class: 'pf-grid-table-wrap' }, [
          el('table', { class: 'pf-grid-table pf-parameters-table' }, [
            el('caption', { class: 'pf-visually-hidden' }, [`Parâmetros: ${rateio}`]),
            el('thead', {}, [
              el('tr', {}, [
                el('th', { class: 'pf-grid-th-static', scope: 'col' }, ['Parâmetro']),
                el('th', { class: 'pf-grid-th-static', scope: 'col' }, ['Valor vigente']),
                el('th', { class: 'pf-grid-th-static', scope: 'col' }, ['Início']),
                ...(editing ? [el('th', { class: 'pf-grid-th-static', scope: 'col' }, ['Novo valor'])] : []),
              ]),
            ]),
            tbody,
          ]),
        ]),
      ]);
      for (const item of items) {
        const position = index++;
        // Revisão, B3: sem a lista de clientes, o parâmetro do tipo cliente fica na tela dele.
        const editable = editing && batchable(item) && !(item.tipo === 'cliente' && clientsFailed);
        const input = editable ? control(item, position) : null;
        const error = editable ? el('p', { class: 'pf-field-error', id: `pf-lote-${position}-erro`, hidden: '' }) : null;
        if (input) {
          input.setAttribute('aria-label', `Novo valor: ${item.rotulo}`);
          input.setAttribute('aria-describedby', error.id);
          if (NUMERIC.has(item.tipo)) checkNumber(input, error, item);
        }

        const row = el('tr', {}, [
          el('td', { class: 'pf-grid-principal', 'data-label': 'Parâmetro' }, [
            el('a', { href: `/parametros/${encodeURIComponent(item.chave)}`, 'data-link': '' }, [item.rotulo]),
            ...(item.lancadoNoMes ? [monthNote(item.lancadoNoMes)] : []),
            // E9.3 (item 5): o cliente do cadastro que ocupa o papel citado no nome do parâmetro.
            ...(item.papel
              ? [
                  el('p', { class: 'pf-muted pf-role-client' }, [
                    `${item.papel.rotulo}: `,
                    el('strong', {}, [item.papel.cliente ?? 'não definido neste mês']),
                  ]),
                ]
              : []),
          ]),
          el('td', { 'data-label': 'Valor vigente', class: item.vigente ? '' : 'pf-muted' }, [currentText(item)]),
          el('td', { 'data-label': 'Início', class: 'pf-grid-nowrap' }, [item.vigente?.inicio ? monthText(item.vigente.inicio) : '—']),
          ...(editing
            ? [
                el(
                  'td',
                  { 'data-label': 'Novo valor' },
                  input
                    ? [input, error]
                    : [el('a', { href: `/parametros/${encodeURIComponent(item.chave)}`, 'data-link': '' }, ['Na tela do parâmetro'])],
                ),
              ]
            : []),
        ]);
        tbody.append(row);
        rows.push({ item, row, section, control: input, initial: input ? input.value.trim() : '', error });
      }

      return section;
    });
    list.replaceChildren(...sections);
    applyFilter();
  }

  async function load() {
    const query = month.value ? `?mes=${encodeURIComponent(month.value)}` : '';
    const { status: code, body } = await requestJson('GET', `/api/parametros${query}`);
    if (code !== 200) {
      list.replaceChildren(stateView(code === 403 ? 'denied' : 'error', body?.error ?? 'Não foi possível carregar os parâmetros.'));
      return;
    }

    month.value = body.mes;
    lastBody = body;
    editButton.hidden = !body.podeEditar || editing;
    render(body);
  }

  // ---------------------------------------------------------------- lote
  const batchStart = monthInput('pf-lote-inicio', '');
  const batchReason = el('textarea', { id: 'pf-lote-justificativa', rows: '3', maxlength: '500', placeholder: EXEMPLOS.lote });
  const review = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Revisar e enviar (um pedido)']);
  const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar a edição']);
  const reviewList = el('ul', { class: 'pf-history-changes' });
  const reviewMessage = el('div', { class: 'pf-dialog-message' });
  const send = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação']);
  const back = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Voltar e corrigir']);
  const dialog = el('dialog', { class: 'pf-dialog', 'aria-labelledby': 'pf-lote-titulo' }, [
    el('h2', { id: 'pf-lote-titulo' }, ['Enviar estas mudanças num pedido só?']),
    el('p', {}, ['Cada valor só vale depois de aprovado, a partir do mês escolhido. Confira o "de → para":']),
    reviewList,
    reviewMessage,
    el('div', { class: 'pf-dialog-actions' }, [back, send]),
  ]);
  batchPanel.append(
    el('h2', {}, ['Editar em lote']),
    el('p', { class: 'pf-muted' }, [
      'Mude os valores na coluna "Novo valor" (o filtro acima ajuda a achar). Tabelas de divisão e valores por cliente ficam na tela de cada parâmetro. Tudo vai num pedido só, com o "de → para" de cada mudança.',
    ]),
    el('div', { class: 'pf-inline-form' }, [field(batchStart, 'A partir de (mês)', 'O primeiro mês em que os valores novos valem.')]),
    field(batchReason, 'Justificativa (vale para todas as mudanças)'),
    el('div', { class: 'pf-form-actions' }, [cancel, review]),
    dialog,
  );

  const shown = (entry) => {
    const node = entry.control;
    if (node.tagName === 'SELECT') return node.selectedOptions[0]?.textContent ?? '';
    return node.value.trim();
  };
  const changed = () =>
    rows.filter((entry) => entry.control && entry.control.value.trim() !== '' && entry.control.value.trim() !== entry.initial);
  const clearErrors = () => {
    for (const entry of rows) {
      if (!entry.error) continue;
      entry.error.hidden = true;
      entry.control.removeAttribute('aria-invalid');
    }
  };

  editButton.addEventListener('click', async () => {
    status.clear();
    if (clients.length === 0 && lastBody?.itens.some((item) => item.tipo === 'cliente')) {
      const answer = await requestJson('GET', '/api/clientes/opcoes');
      clients = answer.status === 200 ? answer.body.itens.map((c) => ({ valor: c.id, rotulo: c.nome })) : [];
      clientsFailed = answer.status !== 200;
      if (clientsFailed) status.error('Não foi possível carregar os clientes: os parâmetros do tipo cliente ficam na tela de cada um.');
    }

    editing = true;
    // Revisão, M3: trocar o mês da lista no meio da edição apagaria o que foi digitado; o mês fica travado até enviar ou cancelar.
    month.disabled = true;
    show.disabled = true;
    editButton.hidden = true;
    batchPanel.hidden = false;
    batchStart.value = batchStart.value || month.value;
    render(lastBody);
    batchStart.focus();
  });

  cancel.addEventListener('click', () => {
    editing = false;
    month.disabled = false;
    show.disabled = false;
    batchPanel.hidden = true;
    editButton.hidden = !lastBody?.podeEditar;
    status.clear();
    render(lastBody);
    editButton.focus();
  });

  review.addEventListener('click', () => {
    status.clear();
    clearErrors();
    const pending = changed();
    if (pending.length === 0) {
      status.error('Mude pelo menos um valor na coluna "Novo valor" antes de enviar.');
      return;
    }

    reviewList.replaceChildren(
      ...pending.map((entry) =>
        el('li', {}, [
          el('strong', {}, [entry.item.rotulo]),
          ': de ',
          // Revisão, M4: o "de" é a última vigência (o mesmo que o aprovador vê), não o valor do mês da lista.
          entry.item.ultima ? `${entry.item.ultima.texto} (desde ${monthText(entry.item.ultima.inicio)})` : 'sem valor',
          ' para ',
          el('strong', {}, [shown(entry)]),
        ]),
      ),
    );
    reviewMessage.replaceChildren();
    dialog.showModal();
    back.focus();
  });
  back.addEventListener('click', () => dialog.close());

  send.addEventListener('click', async () => {
    if (send.disabled) return;
    send.disabled = true;
    const pending = changed();
    const { status: code, body } = await requestJson('POST', '/api/parametros/lote', {
      inicio: batchStart.value,
      justificativa: batchReason.value,
      itens: pending.map((entry) => ({ chave: entry.item.chave, valor: entry.control.value.trim() })),
    });
    send.disabled = false;
    if (code === 202) {
      dialog.close();
      navigate('/aprovacoes/minhas', { notice: SENT_BATCH });
      return;
    }

    if (code === 409 && body?.aprovacao) {
      reviewMessage.replaceChildren(
        stateView('error', body.error, [
          el('a', { href: `/aprovacoes/${encodeURIComponent(body.aprovacao)}`, 'data-link': '' }, ['Ver o pedido pendente']),
        ]),
      );
      return;
    }

    // Erro de um item: aponta a linha (o servidor diz "itens.N"); os outros erros ficam no diálogo.
    const match = /^itens\.(\d+)$/.exec(body?.campo ?? '');
    const entry = match ? pending[Number(match[1])] : null;
    if (entry) {
      dialog.close();
      // Revisão, B5: limpa o filtro para a linha com erro aparecer junto com as outras.
      rateioFilter.value = '';
      search.value = '';
      applyFilter();
      entry.error.textContent = body.error;
      entry.error.hidden = false;
      entry.control.setAttribute('aria-invalid', 'true');
      entry.control.focus();
      return;
    }

    const target = { inicio: batchStart, justificativa: batchReason }[body?.campo];
    if (target) {
      dialog.close();
      status.error(body.error);
      target.focus();
      return;
    }

    reviewMessage.replaceChildren(
      stateView('error', code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível enviar.')),
    );
  });

  rateioFilter.addEventListener('change', applyFilter);
  search.addEventListener('input', applyFilter);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const url = month.value ? `/parametros?mes=${encodeURIComponent(month.value)}` : '/parametros';
    window.history.replaceState({}, '', url); // o mês fica na URL (link copiável, voltar/avançar)
    list.replaceChildren(stateView('loading', 'Carregando os parâmetros…'));
    load();
  });
  load();

  return [
    el('h1', {}, ['Parâmetros']),
    el('p', { class: 'pf-muted' }, [
      'Percentuais, fatores, valores e tabelas de divisão de cada rateio. Cada valor vale a partir de um mês e só muda com nova vigência aprovada.',
    ]),
    status.node,
    form,
    filters,
    el('div', { class: 'pf-form-actions' }, [editButton]),
    batchPanel,
    list,
  ];
}

/** E9.3 (DA-81; revisão, M1): o valor lançado no mês ganha do parâmetro. */
function monthNote(where) {
  return el('p', { class: 'pf-muted' }, [
    `Dado do mês: o valor lançado em "${where}" (sem aprovação) vale no lugar deste parâmetro. Este valor só vale nos meses sem lançamento.`,
  ]);
}

/** O valor vigente no mês (o início fica na coluna ao lado). */
function currentText(item) {
  if (!item.vigente) return 'Sem valor neste mês';
  if (item.vigente.porCliente) return `Definido para ${item.vigente.porCliente} cliente(s)`;
  return item.vigente.texto;
}

// ------------------------------------------------------------------------------------------------------------- detalhe

function definitionDetails(data) {
  const details = el('dl', { class: 'pf-details' });
  const range = [
    data.minimo !== null ? `mínimo ${formatarNumeroPtBr(data.minimo)}` : '',
    data.maximo !== null ? `máximo ${formatarNumeroPtBr(data.maximo)}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  for (const [label, value] of [
    ['Rateio', data.rateioRotulo],
    ['Tipo', TYPE_LABELS[data.tipo] ?? data.tipo],
    ['Vale para', data.escopo === 'por-cliente' ? 'Cada cliente' : 'Todos'],
    ...(data.unidade ? [['Unidade', data.unidade]] : []),
    ...(range ? [['Faixa', range]] : []),
    ...(data.soma ? [['Soma', data.soma === 'soma-100' ? 'Precisa somar exatamente 100%' : 'Livre (conferida no rateio)']] : []),
    ...(data.origem ? [['Origem no SIGA', data.origem]] : []),
  ]) {
    details.append(el('dt', {}, [label]), el('dd', {}, [value]));
  }

  return details;
}

/** Uma vigência; `cancelControl` monta o "Cancelar vigência" (DA-48) quando o servidor diz que pode. */
function vigenciaCard(data, v, cancelControl) {
  const canceled = v.situacao === 'cancelada';
  const head = el('p', { class: 'pf-list-card-title' }, [
    el('strong', {}, [periodText(v.inicio, v.fim)]),
    ...(canceled ? [' · ', el('span', { class: 'pf-status pf-status--reprovada' }, ['Cancelada'])] : []),
  ]);
  const card = el('li', { class: `pf-card pf-list-card${canceled ? ' pf-list-card--removed' : ''}` }, [head]);
  if (data.tipo === 'distribuicao') {
    card.append(
      el(
        'ul',
        { class: 'pf-plain-list' },
        v.itens.map((item) => {
          const extras = data.extras.map((extra) => `${extra.rotulo} ${formatarNumeroPtBr(item.extras?.[extra.chave] ?? '0')}`).join(', ');
          return el('li', {}, [`${item.cliente}: ${formatarNumeroPtBr(item.percentual)}%${extras ? ` (${extras})` : ''}`]);
        }),
      ),
      el('p', {}, [`Soma: ${v.soma}%`]),
    );
  } else {
    card.append(el('p', {}, [v.cliente ? `${v.cliente}: ${v.texto}` : v.texto]));
  }

  card.append(el('p', { class: 'pf-muted' }, [`Justificativa: ${v.justificativa}`]));
  if (canceled) card.append(el('p', { class: 'pf-muted' }, [`Motivo do cancelamento: ${v.motivoCancelamento}`]));
  if (v.podeCancelar) card.append(...cancelControl(v));
  return card;
}

/** Controle do valor conforme o tipo: opção e cliente viram listas; números e texto, campo de texto. */
function valueControl(data, clients, id) {
  if (data.tipo === 'opcao') return select(id, data.opcoes, '', 'Escolha');
  if (data.tipo === 'cliente') return select(id, clients, '', 'Escolha o cliente');
  return el('input', { id, type: 'text', ...(NUMERIC.has(data.tipo) ? { inputmode: 'decimal' } : { maxlength: '120' }) });
}

function newVigenciaForm(data, clients, navigate, status) {
  const inicio = monthInput('pf-vigencia-inicio');
  const justificativa = el('textarea', { id: 'pf-vigencia-justificativa', maxlength: '500', rows: '3', placeholder: EXEMPLOS.parametro });
  const errorOf = (id) => el('p', { id: `${id}-erro`, class: 'pf-field-error', hidden: '' });
  const nodes = [];
  const inputs = { inicio, justificativa };
  let read;

  if (data.tipo === 'distribuicao') {
    const rows = createRows({
      title: 'Clientes da tabela',
      item: 'Linha',
      addLabel: 'Adicionar cliente',
      emptyText: 'Nenhum cliente na tabela.',
      initial: data.vigencias[0]?.itens.map((item) => ({ ...item, cliente: item.clienteId })) ?? [{}],
      fields: (values, prefix) => {
        const cliente = select(`${prefix}-cliente`, clients, values.cliente, 'Escolha o cliente');
        const pct = el('input', {
          id: `${prefix}-pct`,
          type: 'text',
          inputmode: 'decimal',
          value: values.percentual ? formatarNumeroPtBr(values.percentual) : '',
        });
        const extras = data.extras.map((extra) => ({
          extra,
          input: el('input', {
            id: `${prefix}-${extra.chave}`,
            type: 'text',
            inputmode: 'decimal',
            value: values.extras?.[extra.chave] ? formatarNumeroPtBr(values.extras[extra.chave]) : '',
          }),
        }));
        return {
          first: cliente,
          nodes: [field(cliente, 'Cliente'), field(pct, '%'), ...extras.map(({ extra, input }) => field(input, extra.rotulo))],
          read: () => ({
            cliente: cliente.value,
            percentual: pct.value,
            ...(extras.length ? { extras: Object.fromEntries(extras.map(({ extra, input }) => [extra.chave, input.value])) } : {}),
          }),
        };
      },
    });
    nodes.push(rows.node);
    inputs.itens = rows.focusTarget();
    read = () => ({ itens: rows.read() });
  } else {
    if (data.escopo === 'por-cliente') {
      const cliente = select('pf-vigencia-cliente', clients, '', 'Escolha o cliente');
      nodes.push(el('div', { class: 'pf-field' }, [el('label', { for: cliente.id }, ['Cliente']), cliente, errorOf(cliente.id)]));
      inputs.cliente = cliente;
    }

    const valor = valueControl(data, clients, 'pf-vigencia-valor');
    valor.setAttribute('aria-describedby', `${valor.id}-erro`);
    const error = errorOf(valor.id);
    if (NUMERIC.has(data.tipo)) checkNumber(valor, error, data);
    nodes.push(
      el('div', { class: 'pf-field' }, [
        el('label', { for: valor.id }, [data.unidade ? `Valor (${data.unidade})` : 'Valor']),
        ...(HINTS[data.tipo] ? [el('p', { class: 'pf-field-hint' }, [HINTS[data.tipo]])] : []),
        valor,
        error,
      ]),
    );
    inputs.valor = valor;
    read = () => ({ valor: valor.value, ...(inputs.cliente ? { cliente: inputs.cliente.value } : {}) });
  }

  const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação']);
  const form = el('form', { class: 'pf-form', novalidate: '', 'aria-labelledby': 'pf-vigencia-titulo' }, [
    el('h2', { id: 'pf-vigencia-titulo' }, ['Nova vigência']),
    ...nodes,
    el('div', { class: 'pf-field' }, [
      el('label', { for: inicio.id }, ['Vale a partir de (mês)']),
      el('p', { class: 'pf-field-hint' }, ['A vigência anterior termina no mês de antes. Mês já fechado do rateio não muda.']),
      inicio,
      errorOf(inicio.id),
    ]),
    el('div', { class: 'pf-field' }, [el('label', { for: justificativa.id }, ['Justificativa']), justificativa, errorOf(justificativa.id)]),
    el('p', { class: 'pf-d10', role: 'note' }, ['A nova vigência vai para aprovação do gestor; ', approvalRule(), '.']),
    el('div', { class: 'pf-form-actions' }, [save]),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    status.clear();
    save.disabled = true;
    const { status: code, body } = await requestJson('POST', `/api/parametros/${encodeURIComponent(data.chave)}/vigencias`, {
      ...read(),
      inicio: inicio.value,
      justificativa: justificativa.value,
    });
    save.disabled = false;
    if (code === 202) return navigate(`/aprovacoes/${encodeURIComponent(body.aprovacao)}`, { notice: SENT });
    if (code === 409 && body?.aprovacao) {
      return status.error(body.error, [
        el('a', { href: `/aprovacoes/${encodeURIComponent(body.aprovacao)}`, 'data-link': '' }, ['Ver o pedido pendente']),
      ]);
    }

    status.fieldErrors({
      errors: body?.erros ?? [],
      inputs,
      idOf: (campo) => inputs[campo]?.id ?? campo,
      fallback: code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível enviar.'),
    });
    return undefined;
  });
  return form;
}

/** @param {string} key @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function parameterDetailPage(key, { navigate, takeFlash }) {
  const title = el('h1', {}, ['Parâmetro']);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando o parâmetro…')]);

  (async () => {
    const { status: code, body: data } = await requestJson('GET', `/api/parametros/${encodeURIComponent(key)}`);
    if (code !== 200) {
      const kind = code === 404 ? 'notFound' : code === 403 ? 'denied' : 'error';
      body.replaceChildren(stateView(kind, data?.error ?? 'Não foi possível carregar o parâmetro.', [back()]));
      return;
    }

    title.textContent = data.rotulo;
    // DA-48: cancelar vai para a fila; aprovado, a vigência fica "cancelada" e a anterior volta a valer no período.
    const cancelControl = (v) => {
      const { button, dialog } = reasonDialog({
        id: `pf-cancelar-${v.id}`,
        // Teste do Pedro (12/12), item 11: botão no tamanho normal, com o período no nome, e a explicação ao lado.
        buttonLabel: `Cancelar vigência (${periodText(v.inicio, v.fim)})`,
        buttonClass: 'pf-button--danger',
        heading: `Cancelar a vigência ${periodText(v.inicio, v.fim)}?`,
        text: 'Vai para aprovação do gestor. Aprovado, ela deixa de valer e a vigência anterior volta a cobrir o período. Nada é apagado: fica registrada como cancelada.',
        label: 'Justificativa',
        placeholder: EXEMPLOS.cancelarVigencia,
        confirmLabel: 'Enviar para aprovação',
        onConfirm: async (justificativa) => {
          status.clear();
          const path = `/api/parametros/${encodeURIComponent(key)}/vigencias/${encodeURIComponent(v.id)}/cancelamento`;
          const { status: code, body: answer } = await requestJson('POST', path, { justificativa });
          if (code === 202) {
            navigate(`/aprovacoes/${encodeURIComponent(answer.aprovacao)}`, { notice: SENT_CANCEL });
            return null;
          }

          return code === 0 ? 'Não foi possível conectar ao servidor.' : (answer?.error ?? 'Não foi possível enviar.');
        },
      });
      return [
        el('div', { class: 'pf-cancel-block' }, [
          el('p', { class: 'pf-muted' }, [
            'Lançou esta vigência errada? Cancele-a (vai para aprovação); a vigência anterior volta a valer no período.',
          ]),
          el('div', { class: 'pf-form-actions' }, [button, dialog]),
        ]),
      ];
    };
    const needsClients = data.tipo === 'distribuicao' || data.tipo === 'cliente' || data.escopo === 'por-cliente';
    let clients = [];
    if (data.podeEditar && needsClients) {
      const answer = await requestJson('GET', '/api/clientes/opcoes');
      clients = answer.status === 200 ? answer.body.itens.map((c) => ({ valor: c.id, rotulo: c.nome })) : [];
    }

    body.replaceChildren(
      el('div', { class: 'pf-detail-actions' }, [back()]),
      ...(data.lancadoNoMes ? [monthNote(data.lancadoNoMes)] : []),
      definitionDetails(data),
      el('section', { class: 'pf-block' }, [
        el('h2', {}, ['Vigências']),
        data.vigencias.length === 0
          ? el('p', { class: 'pf-muted' }, ['Nenhuma vigência cadastrada.'])
          : el(
              'ul',
              { class: 'pf-list-cards' },
              data.vigencias.map((v) => vigenciaCard(data, v, cancelControl)),
            ),
      ]),
      ...(data.podeEditar ? [el('div', { class: 'pf-block' }, [newVigenciaForm(data, clients, navigate, status)])] : []),
    );
  })();

  return [title, status.node, body];
}

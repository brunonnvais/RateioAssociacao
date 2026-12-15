// Clientes (E1, plano 2.2; DA-30): sempre por ID, nunca por nome em texto. Lista (grid), novo, editar e detalhe com
// grupos, fiscal e códigos com vigência, aliases da planilha, contatos (dado pessoal: só com "Contatos de clientes") e o
// histórico. Toda gravação vira pedido de aprovação (o gestor decide, DA-41); a tela leva ao pedido.
import { el } from '../dom.js';
import { approvalRule } from '../components/approval-rule.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { createGrid, lastListKey } from '../components/grid.js';
import { historySection } from '../components/history.js';
import { createRows, field, monthInput, periodText, select } from '../components/rows.js';
import { requestJson } from '../api.js';
import { formatarNumeroPtBr } from '../compartilhado/numero-ptbr.js';
import { exigeCvCurto } from '../compartilhado/codigo-cliente.js';

const SENT = 'Enviado para aprovação. O cadastro só muda depois de aprovado (acompanhe em "Aprovações").';
const can = (user, permission) => (user?.permissions ?? []).includes(permission);
const clientPath = (id) => `/clientes/${encodeURIComponent(id)}`;

function listHref() {
  try {
    return `/clientes${window.sessionStorage.getItem(lastListKey('clientes')) ?? ''}`;
  } catch {
    return '/clientes';
  }
}

const back = () => el('a', { href: listHref(), 'data-link': '', class: 'pf-back-link' }, ['‹ Voltar aos clientes']);
const pendingLink = (body) =>
  body?.aprovacao
    ? [el('a', { href: `/aprovacoes/${encodeURIComponent(body.aprovacao)}`, 'data-link': '' }, ['Ver o pedido pendente'])]
    : [];

export function clientsPage({ user }) {
  return [
    el('h1', {}, ['Clientes']),
    el('p', { class: 'pf-muted' }, [
      'Os clientes da associação, identificados sempre pelo cadastro (nunca pelo nome digitado). Para ver só um grupo, filtre a coluna "Grupos".',
    ]),
    createGrid({
      endpoint: '/api/clientes',
      exportEndpoint: '/api/clientes/exportar.csv', // o botão só aparece com "clientes × exportar"
      label: 'clientes',
      singular: 'cliente',
      emptyText: 'Nenhum cliente cadastrado.',
      primaryAction: can(user, 'clients:create')
        ? el('a', { href: '/clientes/novo', 'data-link': '', class: 'pf-button pf-button--confirm' }, ['Novo cliente'])
        : null,
      rowAction: (item) =>
        el('a', { href: clientPath(item.id), 'data-link': '', class: 'pf-button pf-button--view pf-button--small' }, [
          'Visualizar',
          el('span', { class: 'pf-visually-hidden' }, [` ${item.nome}`]),
        ]),
    }),
  ];
}

// ------------------------------------------------------------------------------------------------- formulário (novo/editar)

function textInput(id, value = '', attributes = {}) {
  return el('input', { id, type: 'text', value: value ?? '', ...attributes });
}

/** Linhas de vigência: grupo; fiscal (emite NF, % de imposto); código por rateio (CV ou UC); aliases sem vigência. */
function clientRows(options, data) {
  const period = (values, prefix) => {
    const inicio = monthInput(`${prefix}-inicio`, values.inicio);
    const fim = monthInput(`${prefix}-fim`, values.fim);
    return { inicio, fim, nodes: [field(inicio, 'Início (mês)'), field(fim, 'Fim (mês, opcional)')] };
  };
  const readPeriod = (p) => ({ inicio: p.inicio.value, fim: p.fim.value || null });

  const grupos = createRows({
    title: 'Grupos (com vigência)',
    item: 'Grupo',
    addLabel: 'Adicionar grupo',
    emptyText: 'Sem grupo.',
    initial: data?.grupos ?? [],
    fields: (values, prefix) => {
      const choice = select(
        `${prefix}-grupo`,
        options.grupos.map((g) => ({ valor: g.id, rotulo: `${g.codigo} · ${g.nome}` })),
        values.grupo,
        'Escolha o grupo',
      );
      const p = period(values, prefix);
      return { first: choice, nodes: [field(choice, 'Grupo'), ...p.nodes], read: () => ({ grupo: choice.value, ...readPeriod(p) }) };
    },
  });
  const fiscal = createRows({
    title: 'Fiscal (com vigência)',
    item: 'Regra fiscal',
    addLabel: 'Adicionar regra fiscal',
    emptyText: 'Sem regra fiscal.',
    initial: data?.fiscal ?? [],
    fields: (values, prefix) => {
      const emite = el('input', { type: 'checkbox', id: `${prefix}-nf`, ...(values.emiteNf ? { checked: '' } : {}) });
      const pct = textInput(`${prefix}-imposto`, values.pctImposto ? formatarNumeroPtBr(values.pctImposto) : '', { inputmode: 'decimal' });
      const p = period(values, prefix);
      return {
        first: emite,
        nodes: [
          el('div', { class: 'pf-picker-option' }, [emite, el('label', { for: emite.id }, ['Emite nota fiscal'])]),
          field(pct, '% de imposto', 'Ex.: 14,25'),
          ...p.nodes,
        ],
        read: () => ({ emiteNf: emite.checked, pctImposto: pct.value, ...readPeriod(p) }),
      };
    },
  });
  const codigos = createRows({
    title: 'Códigos por rateio (com vigência)',
    item: 'Código',
    addLabel: 'Adicionar código',
    emptyText: 'Sem código.',
    initial: data?.codigos ?? [],
    fields: (values, prefix) => {
      const rateio = select(`${prefix}-rateio`, options.rateios, values.rateio, 'Escolha o rateio');
      const tipo = select(`${prefix}-tipo`, options.tiposCodigo, values.tipo, 'Escolha o tipo');
      const codigo = textInput(`${prefix}-codigo`, values.codigo, { maxlength: '40' });
      // NSI-37 (SIGA v39.50): CV do gerador e do lixo com no máximo 4 dígitos numéricos (o servidor também confere).
      const shortCv = () => {
        const curto = exigeCvCurto(rateio.value, tipo.value);
        codigo.setAttribute('maxlength', curto ? '4' : '40');
        codigo.setAttribute('inputmode', curto ? 'numeric' : 'text');
        if (curto) codigo.setAttribute('pattern', '\\d{1,4}');
        else codigo.removeAttribute('pattern');
      };
      rateio.addEventListener('change', shortCv);
      tipo.addEventListener('change', shortCv);
      shortCv();
      const p = period(values, prefix);
      return {
        first: rateio,
        nodes: [
          field(rateio, 'Rateio'),
          field(tipo, 'Tipo'),
          field(codigo, 'Código', 'CV do gerador e do lixo: até 4 dígitos, só números (ex.: 2192).'),
          ...p.nodes,
        ],
        read: () => ({ rateio: rateio.value, tipo: tipo.value, codigo: codigo.value, ...readPeriod(p) }),
      };
    },
  });
  const aliases = createRows({
    title: 'Nomes nas planilhas (aliases)',
    item: 'Nome',
    addLabel: 'Adicionar nome da planilha',
    emptyText: 'Sem nome de planilha.',
    initial: data?.aliases ?? [],
    fields: (values, prefix) => {
      const origem = select(`${prefix}-origem`, options.rateios, values.origem, 'Escolha a planilha');
      const texto = textInput(`${prefix}-texto`, values.texto, { maxlength: '120' });
      return {
        first: origem,
        nodes: [field(origem, 'Planilha (rateio)'), field(texto, 'Nome exatamente como aparece na planilha')],
        read: () => ({ origem: origem.value, texto: texto.value }),
      };
    },
  });
  return { grupos, fiscal, codigos, aliases };
}

/** Formulário do cliente: novo (POST) ou editar (PUT com a versão lida). */
function clientForm({ navigate, options, data = null }) {
  const status = createStatusRegion();
  const nome = textInput('pf-cliente-nome', data?.nome, { maxlength: '60', 'aria-describedby': 'pf-cliente-nome-erro' });
  const razao = textInput('pf-cliente-razaoSocial', data?.razaoSocial, {
    maxlength: '200',
    'aria-describedby': 'pf-cliente-razaoSocial-erro',
  });
  const cnpj = textInput('pf-cliente-cnpj', data?.cnpjFormatado, { maxlength: '18', 'aria-describedby': 'pf-cliente-cnpj-erro' });
  const ativo = el('input', { type: 'checkbox', id: 'pf-cliente-ativo', ...(data === null || data.ativo ? { checked: '' } : {}) });
  const rows = clientRows(options, data);
  const errorOf = (id) => el('p', { id: `${id}-erro`, class: 'pf-field-error', hidden: '' });
  const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação']);
  const cancelHref = data ? clientPath(data.id) : listHref();
  const form = el('form', { class: 'pf-form', novalidate: '' }, [
    // DA-53: o código é do sistema e nunca muda; o nome curto pode ser renomeado sem afetar cálculo.
    data
      ? el('p', { class: 'pf-d10', role: 'note' }, [`Código ${data.codigo} (dado pelo sistema, não muda).`])
      : el('p', { class: 'pf-d10', role: 'note' }, ['O código do cliente (CLI-0001…) é dado pelo sistema na aprovação.']),
    el('div', { class: 'pf-field' }, [el('label', { for: nome.id }, ['Nome curto']), nome, errorOf(nome.id)]),
    el('div', { class: 'pf-field' }, [el('label', { for: razao.id }, ['Razão social (opcional)']), razao, errorOf(razao.id)]),
    el('div', { class: 'pf-field' }, [el('label', { for: cnpj.id }, ['CNPJ (opcional)']), cnpj, errorOf(cnpj.id)]),
    ...(data ? [el('div', { class: 'pf-picker-option' }, [ativo, el('label', { for: ativo.id }, ['Ativo'])])] : []),
    rows.grupos.node,
    rows.fiscal.node,
    rows.codigos.node,
    rows.aliases.node,
    el('p', { class: 'pf-d10', role: 'note' }, ['O cadastro vai para aprovação do gestor; ', approvalRule(), '.']),
    el('div', { class: 'pf-form-actions' }, [
      el('a', { href: cancelHref, 'data-link': '', class: 'pf-button pf-button--cancel' }, ['Cancelar']),
      save,
    ]),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    status.clear();
    for (const input of form.querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
    for (const error of form.querySelectorAll('.pf-field-error')) error.hidden = true;
    save.disabled = true;
    const payload = {
      nome: nome.value,
      razaoSocial: razao.value,
      cnpj: cnpj.value,
      grupos: rows.grupos.read(),
      fiscal: rows.fiscal.read(),
      codigos: rows.codigos.read(),
      aliases: rows.aliases.read(),
      ...(data ? { ativo: ativo.checked, versao: data.versao } : {}),
    };
    const { status: code, body } = data
      ? await requestJson('PUT', clientPath(data.id).replace('/clientes', '/api/clientes'), payload)
      : await requestJson('POST', '/api/clientes', payload);
    save.disabled = false;
    if (code === 202) return navigate(`/aprovacoes/${encodeURIComponent(body.aprovacao)}`, { notice: SENT });
    if (code === 200) return navigate(cancelHref, { notice: 'Nenhuma alteração para enviar.' });
    if (code === 409) return status.error(body?.error ?? 'Não foi possível enviar agora.', pendingLink(body));
    const inputs = {
      nome,
      razaoSocial: razao,
      cnpj,
      grupos: rows.grupos.focusTarget(),
      fiscal: rows.fiscal.focusTarget(),
      codigos: rows.codigos.focusTarget(),
      aliases: rows.aliases.focusTarget(),
    };
    status.fieldErrors({
      errors: body?.erros ?? [],
      inputs,
      idOf: (campo) => inputs[campo]?.id ?? campo,
      fallback: code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível enviar.'),
    });
    return undefined;
  });

  return [status.node, form];
}

/** @param {{ user: object, navigate: Function }} context */
export function clientNewPage({ user, navigate }) {
  const title = el('h1', {}, ['Novo cliente']);
  if (!can(user, 'clients:create')) return [title, stateView('denied', 'Você não tem permissão para cadastrar clientes.', [back()])];
  const body = el('div', {}, [stateView('loading', 'Carregando o formulário…')]);
  requestJson('GET', '/api/clientes/formulario').then(({ status: code, body: options }) => {
    body.replaceChildren(
      ...(code === 200
        ? clientForm({ navigate, options })
        : [stateView('error', options?.error ?? 'Não foi possível carregar o formulário.', [back()])]),
    );
  });
  return [title, body];
}

/** @param {string} id @param {{ navigate: Function }} context */
export function clientEditPage(id, { navigate }) {
  const title = el('h1', {}, ['Editar cliente']);
  const body = el('div', {}, [stateView('loading', 'Carregando o cliente…')]);
  requestJson('GET', `/api/clientes/${encodeURIComponent(id)}`).then(({ status: code, body: data }) => {
    if (code !== 200 || !data.podeEditar) {
      const kind = code === 404 ? 'notFound' : code === 200 || code === 403 ? 'denied' : 'error';
      const message =
        code === 200 ? 'Você não tem permissão para editar clientes.' : (data?.error ?? 'Não foi possível carregar o cliente.');
      body.replaceChildren(stateView(kind, message, [back()]));
      return;
    }

    title.textContent = `Editar ${data.nome}`;
    body.replaceChildren(...clientForm({ navigate, options: data.opcoes, data }));
  });
  return [title, body];
}

// ------------------------------------------------------------------------------------------------------------- detalhe

/** Uma seção de leitura: título e uma lista de linhas (ou o texto de vazio). */
function readSection(heading, lines, emptyText) {
  return el('section', { class: 'pf-block' }, [
    el('h2', {}, [heading]),
    lines.length === 0
      ? el('p', { class: 'pf-muted' }, [emptyText])
      : el(
          'ul',
          { class: 'pf-plain-list' },
          lines.map((line) => el('li', {}, [line])),
        ),
  ]);
}

/** Contatos (dado pessoal): lista e, com "Contatos × editar", a edição completa (vai para aprovação). */
function contactsSection(data, status, navigate) {
  const section = readSection(
    'Contatos',
    data.contatos.map((c) => `${c.nome} · ${c.email}`),
    'Nenhum contato cadastrado.',
  );
  section.append(el('p', { class: 'pf-muted' }, ['Nome e e-mail são dados pessoais: só quem prepara ou consulta os comunicados vê.']));
  if (!data.podeEditarContatos) return section;

  const edit = el('button', { type: 'button', class: 'pf-button pf-button--view pf-button--small' }, ['Editar contatos']);
  section.append(edit);
  edit.addEventListener('click', () => {
    const rows = createRows({
      title: 'Contatos',
      item: 'Contato',
      addLabel: 'Adicionar contato',
      emptyText: 'Nenhum contato.',
      initial: data.contatos,
      fields: (values, prefix) => {
        const nome = textInput(`${prefix}-nome`, values.nome, { maxlength: '120' });
        const email = el('input', { id: `${prefix}-email`, type: 'email', value: values.email ?? '', maxlength: '254' });
        return {
          first: nome,
          nodes: [field(nome, 'Nome'), field(email, 'E-mail')],
          read: () => ({ nome: nome.value, email: email.value }),
        };
      },
    });
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação']);
    const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
    const form = el('form', { class: 'pf-form', novalidate: '' }, [rows.node, el('div', { class: 'pf-form-actions' }, [cancel, save])]);
    cancel.addEventListener('click', () => {
      form.replaceWith(edit);
      edit.focus();
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      status.clear();
      save.disabled = true;
      const { status: code, body } = await requestJson('PUT', `/api/clientes/${encodeURIComponent(data.id)}/contatos`, {
        contatos: rows.read(),
      });
      save.disabled = false;
      if (code === 202) return navigate(`/aprovacoes/${encodeURIComponent(body.aprovacao)}`, { notice: SENT });
      if (code === 200) return navigate(clientPath(data.id), { notice: 'Nenhuma alteração para enviar.' });
      status.error(body?.error ?? 'Não foi possível enviar agora.', pendingLink(body));
      return undefined;
    });
    edit.replaceWith(form);
    rows.focusTarget().focus();
  });
  return section;
}

/** @param {string} id @param {{ user: object, navigate: Function, takeFlash: () => string|null }} context */
export function clientDetailPage(id, { user, navigate, takeFlash }) {
  const title = el('h1', {}, ['Cliente']);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando o cliente…')]);

  requestJson('GET', `/api/clientes/${encodeURIComponent(id)}`).then(({ status: code, body: data }) => {
    if (code !== 200) {
      const kind = code === 404 ? 'notFound' : code === 403 ? 'denied' : 'error';
      body.replaceChildren(stateView(kind, data?.error ?? 'Não foi possível carregar o cliente.', [back()]));
      return;
    }

    title.textContent = data.nome;
    const rateio = new Map(data.opcoes.rateios.map((r) => [r.valor, r.rotulo]));
    const details = el('dl', { class: 'pf-details' });
    for (const [label, value] of [
      ['Código', data.codigo],
      ['Nome curto', data.nome],
      ['Razão social', data.razaoSocial || '—'],
      ['CNPJ', data.cnpjFormatado || '—'],
      ['Situação', data.ativo ? 'Ativo' : 'Inativo'],
    ]) {
      details.append(el('dt', {}, [label]), el('dd', {}, [value]));
    }

    const actions = el('div', { class: 'pf-detail-actions' }, [back()]);
    if (data.podeEditar) {
      actions.append(
        el('a', { href: `${clientPath(id)}/editar`, 'data-link': '', class: 'pf-button pf-button--view' }, ['Editar cliente']),
      );
    }

    body.replaceChildren(
      actions,
      details,
      readSection(
        'Grupos',
        data.grupos.map((g) => `${g.codigo} · ${periodText(g.inicio, g.fim)}`),
        'Sem grupo.',
      ),
      readSection(
        'Fiscal',
        data.fiscal.map(
          (f) =>
            `${f.emiteNf ? 'Emite nota fiscal' : 'Não emite nota fiscal'} · imposto ${formatarNumeroPtBr(f.pctImposto)}% · ${periodText(f.inicio, f.fim)}`,
        ),
        'Sem regra fiscal.',
      ),
      readSection(
        'Códigos por rateio',
        data.codigos.map((c) => `${rateio.get(c.rateio) ?? c.rateio} · ${c.tipo} ${c.codigo} · ${periodText(c.inicio, c.fim)}`),
        'Sem código.',
      ),
      readSection(
        'Nomes nas planilhas',
        data.aliases.map((a) => `${rateio.get(a.origem) ?? a.origem}: "${a.texto}"`),
        'Sem nome de planilha.',
      ),
      ...(data.contatos === null ? [] : [contactsSection(data, status, navigate)]),
      // O histórico é a trilha: só para quem tem "Auditoria × ver" (o servidor confere de novo).
      ...(can(user, 'audit:view') ? [historySection(`/api/clientes/${encodeURIComponent(id)}/historico`)] : []),
    );
  });

  return [title, status.node, body];
}

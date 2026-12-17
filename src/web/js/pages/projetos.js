// NSI-36 (SIGA v39.48, PROJETOS/GEP): telas da base do módulo de projetos (docs/planos/nsi36-projetos-gep.md, seção 2.1).
// Lista com filtro e busca, novo projeto e o projeto (editar, arquivar/reativar com justificativa, histórico). Só nome,
// descrição e situação: o resto do módulo aguarda o Pedro, e cada tela diz isso. Quem decide o acesso é o servidor.
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { historySection } from '../components/history.js';
import { requestJson } from '../api.js';

const BASE = '/projetos';
const api = (id = '') => `/api/projetos${id ? `/${encodeURIComponent(id)}` : ''}`;
const FIELD_IDS = Object.freeze({ nome: 'pf-projeto-nome', descricao: 'pf-projeto-descricao' });
const idOf = (campo) => FIELD_IDS[campo] ?? FIELD_IDS.nome;
const can = (user, permission) => (user?.permissions ?? []).includes(permission);
const backToList = () => el('a', { href: BASE, 'data-link': '' }, ['Voltar aos projetos']);
const when = (iso) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Aviso fixo das três telas: o módulo está em construção. */
const buildingNotice = () =>
  el('p', { class: 'pf-d10', role: 'note' }, [
    el('strong', {}, ['Módulo em construção']),
    ': por enquanto, cada projeto tem nome, descrição e situação. Etapas, prazos, responsáveis e relatórios aguardam a descrição do módulo de Projetos (GEP) do SIGA pelo Pedro.',
  ]);

/** Campo de texto (ou área de texto) com rótulo e lugar para o erro (`#<id>-erro`). */
function textField(id, label, { multiline = false, ...attributes } = {}) {
  const input = el(multiline ? 'textarea' : 'input', {
    id,
    ...(multiline ? { rows: '5' } : { type: 'text' }),
    'aria-describedby': `${id}-erro`,
    ...attributes,
  });
  const node = el('div', { class: 'pf-field' }, [
    el('label', { for: id }, [label]),
    input,
    el('p', { id: `${id}-erro`, class: 'pf-field-error', hidden: '' }),
  ]);
  return { input, node };
}

/** Resposta de erro de uma gravação: campos marcados ou mensagem geral. */
function showError(status, code, body, inputs) {
  if (code === 400 && body?.erros) {
    status.fieldErrors({ errors: body.erros, inputs, idOf, fallback: body.error ?? 'Não foi possível gravar.' });
  } else {
    status.error(code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível gravar agora.'));
  }
}

/** Lista de projetos: filtro de situação, busca pelo nome e "Novo projeto" para quem pode criar. */
export function projetosPage({ takeFlash }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const filter = el('select', { id: 'pf-projetos-situacao' }, [
    el('option', { value: 'ATIVO' }, ['Ativos']),
    el('option', { value: 'ARQUIVADO' }, ['Arquivados']),
    el('option', { value: 'TODOS' }, ['Todos']),
  ]);
  const search = el('input', { id: 'pf-projetos-busca', type: 'search', maxlength: '120', autocomplete: 'off' });
  const actions = el('p', {}, []);
  const list = el('div', { class: 'pf-block' }, [stateView('loading', 'Carregando os projetos…')]);
  let timer = null;
  let latest = 0;

  async function load() {
    clearTimeout(timer);
    const request = ++latest;
    const params = new URLSearchParams({ situacao: filter.value, busca: search.value.trim() });
    const { status: code, body } = await requestJson('GET', `${api()}?${params}`);
    if (request !== latest) return; // revisão de 17/12: uma resposta antiga não troca a lista do filtro atual
    if (code !== 200) {
      actions.replaceChildren();
      list.replaceChildren(
        stateView(code === 403 ? 'denied' : 'error', body?.error ?? 'Não foi possível carregar os projetos.', [
          el('a', { href: '/', 'data-link': '' }, ['Voltar ao início']),
        ]),
      );
      return;
    }

    actions.replaceChildren(
      ...(body.podeCriar
        ? [el('a', { href: `${BASE}/novo`, 'data-link': '', class: 'pf-button pf-button--confirm' }, ['Novo projeto'])]
        : []),
    );
    if (body.itens.length === 0) {
      list.replaceChildren(stateView('empty', 'Nenhum projeto encontrado.'));
      return;
    }

    list.replaceChildren(
      el('div', { class: 'pf-grid-table-wrap' }, [
        el('table', { class: 'pf-grid-table' }, [
          el('caption', { class: 'pf-visually-hidden' }, ['Projetos']),
          el('thead', {}, [
            el('tr', {}, [
              el('th', { scope: 'col' }, ['Projeto']),
              el('th', { scope: 'col' }, ['Situação']),
              el('th', { scope: 'col' }, ['Criado em']),
            ]),
          ]),
          el(
            'tbody',
            {},
            body.itens.map((p) =>
              el('tr', {}, [
                el('td', {}, [el('a', { href: `${BASE}/${encodeURIComponent(p.id)}`, 'data-link': '' }, [p.nome])]),
                el('td', {}, [p.situacaoRotulo]),
                el('td', {}, [when(p.criadoEm)]),
              ]),
            ),
          ),
        ]),
      ]),
    );
  }

  filter.addEventListener('change', load);
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(load, 300);
  });
  load();
  return [
    el('h1', {}, ['Projetos']),
    status.node,
    buildingNotice(),
    el('div', { class: 'pf-inline-form' }, [
      el('div', { class: 'pf-field' }, [el('label', { for: filter.id }, ['Situação']), filter]),
      el('div', { class: 'pf-field' }, [el('label', { for: search.id }, ['Buscar pelo nome']), search]),
    ]),
    actions,
    list,
  ];
}

/** Novo projeto: nome e descrição. */
export function projetoNewPage({ user, navigate }) {
  const title = el('h1', {}, ['Novo projeto']);
  if (!can(user, 'projetos:create')) return [title, stateView('denied', 'Você não tem permissão para criar projetos.', [backToList()])];
  const status = createStatusRegion();
  const nome = textField(FIELD_IDS.nome, 'Nome', { maxlength: '120', required: '' });
  const descricao = textField(FIELD_IDS.descricao, 'Descrição (opcional)', { multiline: true, maxlength: '4000' });
  const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Criar projeto']);
  const form = el('form', { class: 'pf-form', novalidate: '' }, [
    nome.node,
    descricao.node,
    el('div', { class: 'pf-form-actions' }, [
      el('a', { href: BASE, 'data-link': '', class: 'pf-button pf-button--cancel' }, ['Cancelar']),
      save,
    ]),
  ]);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    status.clear();
    save.disabled = true;
    const { status: code, body } = await requestJson('POST', api(), { nome: nome.input.value, descricao: descricao.input.value });
    save.disabled = false;
    if (code === 201) {
      navigate(`${BASE}/${encodeURIComponent(body.id)}`, { notice: 'Projeto criado.' });
      return;
    }

    showError(status, code, body, { nome: nome.input, descricao: descricao.input });
  });
  return [title, status.node, buildingNotice(), form];
}

/** O projeto: dados, editar (ativo), arquivar ou reativar com justificativa, e o histórico. */
export function projetoDetailPage(id, { user, navigate, takeFlash }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const content = el('div', {}, [stateView('loading', 'Carregando o projeto…')]);
  const here = `${BASE}/${encodeURIComponent(id)}`;

  function situationDialog(projeto) {
    const archiving = projeto.situacao === 'ATIVO';
    const { button, dialog } = reasonDialog({
      id: 'pf-projeto-justificativa',
      buttonLabel: archiving ? 'Arquivar' : 'Reativar',
      buttonClass: archiving ? 'pf-button--danger' : 'pf-button--confirm',
      heading: archiving ? 'Arquivar o projeto' : 'Reativar o projeto',
      text: archiving
        ? 'O projeto sai da lista de ativos e não pode ser alterado; nada é apagado e ele pode ser reativado.'
        : 'O projeto volta para a lista de ativos e pode ser alterado de novo.',
      label: 'Justificativa (10 a 500 caracteres)',
      confirmLabel: archiving ? 'Arquivar' : 'Reativar',
      onConfirm: async (justificativa) => {
        const { status: code, body } = await requestJson('POST', `${api(id)}/${archiving ? 'arquivar' : 'reativar'}`, {
          justificativa,
          versao: projeto.versao,
        });
        if (code === 200) {
          navigate(here, { notice: archiving ? 'Projeto arquivado.' : 'Projeto reativado.' });
          return null;
        }

        return body?.error ?? 'Não foi possível gravar agora.';
      },
    });
    return [button, dialog];
  }

  function editForm(projeto) {
    const nome = textField(FIELD_IDS.nome, 'Nome', { maxlength: '120', required: '' });
    const descricao = textField(FIELD_IDS.descricao, 'Descrição (opcional)', { multiline: true, maxlength: '4000' });
    nome.input.value = projeto.nome;
    descricao.input.value = projeto.descricao;
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Gravar alterações']);
    const form = el('form', { class: 'pf-form', novalidate: '', 'aria-labelledby': 'pf-projeto-editar-titulo' }, [
      el('h2', { id: 'pf-projeto-editar-titulo' }, ['Alterar']),
      nome.node,
      descricao.node,
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      status.clear();
      save.disabled = true;
      const { status: code, body } = await requestJson('PUT', api(id), {
        nome: nome.input.value,
        descricao: descricao.input.value,
        versao: projeto.versao,
      });
      save.disabled = false;
      if (code === 200) {
        navigate(here, { notice: body.semMudanca ? 'Nenhuma alteração para gravar.' : 'Alteração gravada.' });
        return;
      }

      showError(status, code, body, { nome: nome.input, descricao: descricao.input });
    });
    return form;
  }

  (async () => {
    const { status: code, body } = await requestJson('GET', api(id));
    if (code !== 200) {
      content.replaceChildren(
        stateView(code === 403 ? 'denied' : code === 404 ? 'notFound' : 'error', body?.error ?? 'Não foi possível carregar o projeto.', [
          backToList(),
        ]),
      );
      return;
    }

    const details = el('dl', { class: 'pf-details' }, [
      el('dt', {}, ['Situação']),
      el('dd', {}, [body.situacaoRotulo, ...(body.justificativa ? [` (${body.justificativa})`] : [])]),
      el('dt', {}, ['Descrição']),
      el('dd', { class: 'pf-pre-line' }, [body.descricao || '—']),
      el('dt', {}, ['Criado']),
      el('dd', {}, [`${when(body.criadoEm)} por ${body.criadoPor}`]),
      el('dt', {}, ['Última alteração']),
      el('dd', {}, [`${when(body.atualizadoEm)} por ${body.atualizadoPor}`]),
    ]);
    content.replaceChildren(
      el('h2', { class: 'pf-projeto-nome' }, [body.nome]),
      details,
      ...(body.podeEditar ? [el('div', { class: 'pf-form-actions' }, situationDialog(body))] : []),
      ...(body.podeEditar && body.situacao === 'ATIVO' ? [editForm(body)] : []),
      // O servidor mostra o histórico a quem edita o módulo ou tem "Auditoria × ver" (composition.js, como nos cadastros).
      ...(can(user, 'projetos:edit') || can(user, 'audit:view') ? [historySection(`${api(id)}/historico`)] : []),
    );
  })();

  return [el('h1', {}, ['Projeto']), status.node, buildingNotice(), content, el('p', {}, [backToList()])];
}

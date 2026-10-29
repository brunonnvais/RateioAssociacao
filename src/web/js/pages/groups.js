// Grupos de clientes (E1, plano 2.2): G1, G2, G3… são dado, não enum. Lista e cadastro; criar e editar viram pedido de
// aprovação (o gestor decide, DA-41) e a tela leva ao pedido.
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { requestJson } from '../api.js';

const SENT = 'Enviado para aprovação. O grupo só muda depois de aprovado (acompanhe em "Aprovações").';

/** Campo de texto com rótulo e lugar para o erro (`#<id>-erro`). */
function textField(id, label, attributes = {}) {
  const input = el('input', { id, type: 'text', 'aria-describedby': `${id}-erro`, ...attributes });
  const node = el('div', { class: 'pf-field' }, [
    el('label', { for: id }, [label]),
    input,
    el('p', { id: `${id}-erro`, class: 'pf-field-error', hidden: '' }),
  ]);
  return { input, node };
}

/** @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function groupsPage({ navigate, takeFlash }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const list = el('div', { class: 'pf-block' }, [stateView('loading', 'Carregando os grupos…')]);
  const toApproval = (id) => navigate(`/aprovacoes/${encodeURIComponent(id)}`, { notice: SENT });

  /** Resposta de uma gravação: 202 leva ao pedido; 200 "sem mudança"; o resto mostra o erro do servidor. */
  function answer(code, body, inputs, idOf) {
    if (code === 202) return toApproval(body.aprovacao);
    if (code === 200) return navigate('/grupos', { notice: 'Nenhuma alteração para enviar.' });
    const link =
      code === 409 && body?.aprovacao
        ? [el('a', { href: `/aprovacoes/${encodeURIComponent(body.aprovacao)}`, 'data-link': '' }, ['Ver o pedido pendente'])]
        : [];
    if (body?.erros && inputs) {
      status.fieldErrors({ errors: body.erros, inputs, idOf, fallback: body.error ?? 'Não foi possível enviar.' });
    } else {
      status.error(code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível enviar agora.'), link);
    }

    return undefined;
  }

  function newGroupForm() {
    const code = textField('pf-grupo-codigo', 'Código', { maxlength: '20', autocapitalize: 'characters' });
    const name = textField('pf-grupo-nome', 'Nome', { maxlength: '100' });
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação']);
    const form = el('form', { class: 'pf-form', novalidate: '', 'aria-labelledby': 'pf-grupo-novo-titulo' }, [
      el('h2', { id: 'pf-grupo-novo-titulo' }, ['Novo grupo']),
      code.node,
      name.node,
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      status.clear();
      save.disabled = true;
      const { status: result, body } = await requestJson('POST', '/api/grupos', { codigo: code.input.value, nome: name.input.value });
      save.disabled = false;
      answer(result, body, { codigo: code.input, nome: name.input }, (campo) => `pf-grupo-${campo}`);
    });
    return el('div', { class: 'pf-block' }, [form]);
  }

  /** Um grupo: código, nome e situação; com "editar", o nome e a situação viram campos. */
  function groupCard(group, canEdit) {
    const card = el('li', { class: 'pf-card pf-list-card' }, [
      el('p', { class: 'pf-list-card-title' }, [el('strong', {}, [group.codigo]), ' · ', group.nome]),
      el('p', { class: 'pf-muted' }, [group.ativo ? 'Ativo' : 'Inativo']),
    ]);
    if (!canEdit) return card;

    const edit = el('button', { type: 'button', class: 'pf-button pf-button--view pf-button--small' }, [
      'Editar',
      el('span', { class: 'pf-visually-hidden' }, [` ${group.codigo}`]),
    ]);
    card.append(edit);
    edit.addEventListener('click', () => {
      const prefix = `pf-grupo-${group.id}`;
      const name = textField(`${prefix}-nome`, `Nome do grupo ${group.codigo}`, { maxlength: '100', value: group.nome });
      const active = el('input', { type: 'checkbox', id: `${prefix}-ativo`, ...(group.ativo ? { checked: '' } : {}) });
      const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação']);
      const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
      const form = el('form', { class: 'pf-form', novalidate: '' }, [
        name.node,
        el('div', { class: 'pf-picker-option' }, [active, el('label', { for: active.id }, ['Ativo'])]),
        el('div', { class: 'pf-form-actions' }, [cancel, save]),
      ]);
      cancel.addEventListener('click', () => {
        form.replaceWith(edit);
        edit.focus();
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.disabled) return;
        status.clear();
        save.disabled = true;
        const { status: result, body } = await requestJson('PUT', `/api/grupos/${encodeURIComponent(group.id)}`, {
          nome: name.input.value,
          ativo: active.checked,
          versao: group.versao,
        });
        save.disabled = false;
        answer(result, body, { nome: name.input }, () => `${prefix}-nome`);
      });
      edit.replaceWith(form);
      name.input.focus();
    });
    return card;
  }

  async function load() {
    const { status: code, body } = await requestJson('GET', '/api/grupos');
    if (code !== 200) {
      list.replaceChildren(stateView(code === 403 ? 'denied' : 'error', body?.error ?? 'Não foi possível carregar os grupos.'));
      return;
    }

    const items =
      body.itens.length === 0
        ? [stateView('empty', 'Nenhum grupo cadastrado.')]
        : [
            el(
              'ul',
              { class: 'pf-list-cards' },
              body.itens.map((group) => groupCard(group, body.podeEditar)),
            ),
          ];
    list.replaceChildren(el('h2', {}, ['Grupos cadastrados']), ...items);
    if (body.podeCriar) list.after(newGroupForm());
  }

  load();
  return [
    el('h1', {}, ['Grupos']),
    el('p', { class: 'pf-muted' }, [
      'Os grupos (G1, G2, G3…) agrupam os clientes por galpão. Um cliente pode estar em vários grupos, cada um com a sua vigência.',
    ]),
    status.node,
    list,
  ];
}

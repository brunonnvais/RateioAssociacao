// Usuários (ADMIN; base: PeopleFlow b5). Lista (grid), novo usuário e detalhe. Criar e inativar/reativar viram pedidos de
// aprovação: a tela leva ao pedido. Sem e-mail (DA-29): aprovado, o usuário nasce sem senha e outro ADMIN gera a senha
// provisória (DA-39), mostrada UMA vez nesta tela para ser entregue à pessoa.
import { el } from '../dom.js';
import { approvalRule } from '../components/approval-rule.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { createGrid } from '../components/grid.js';
import { requestJson } from '../api.js';

const SENT = 'Enviado para aprovação. O usuário só muda depois de aprovado (acompanhe em "Aprovações").';
const can = (user, permission) => (user?.permissions ?? []).includes(permission);
const back = () => el('a', { href: '/usuarios', 'data-link': '', class: 'pf-back-link' }, ['‹ Voltar aos usuários']);
const PASSWORD_LABELS = Object.freeze({
  definitiva: 'Definitiva',
  provisoria: 'Provisória (1º acesso pendente)',
  'sem-senha': 'Sem senha: gere a senha provisória',
});

export function usersPage({ user }) {
  return [
    el('h1', {}, ['Usuários']),
    el('p', { class: 'pf-muted' }, [
      'O administrador cria o acesso de cada pessoa pelo e-mail corporativo. A criação passa por aprovação; depois, outro administrador gera a senha provisória e a entrega à pessoa.',
    ]),
    createGrid({
      endpoint: '/api/usuarios',
      label: 'usuários',
      singular: 'usuário',
      emptyText: 'Nenhum usuário cadastrado.',
      primaryAction: can(user, 'users:create')
        ? el('a', { href: '/usuarios/novo', 'data-link': '', class: 'pf-button pf-button--confirm' }, ['Novo usuário'])
        : null,
      rowAction: (item) =>
        el(
          'a',
          { href: `/usuarios/${encodeURIComponent(item.id)}`, 'data-link': '', class: 'pf-button pf-button--view pf-button--small' },
          ['Visualizar', el('span', { class: 'pf-visually-hidden' }, [` ${item.email}`])],
        ),
    }),
  ];
}

/** @param {{ user: object, navigate: Function }} context */
export function userNewPage({ user, navigate }) {
  const title = el('h1', {}, ['Novo usuário']);
  if (!can(user, 'users:create')) return [title, stateView('denied', 'Você não tem permissão para criar usuários.', [back()])];

  const status = createStatusRegion();
  const email = el('input', {
    id: 'pf-usuario-email',
    name: 'email',
    type: 'email',
    maxlength: '100',
    'aria-describedby': 'pf-usuario-email-erro',
  });
  const profiles = el('fieldset', { id: 'pf-usuario-perfis', class: 'pf-picker-results' }, [el('legend', {}, ['Perfis'])]);
  const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação']);
  const form = el('form', { class: 'pf-form', novalidate: '' }, [
    el('div', { class: 'pf-field' }, [
      el('label', { for: email.id }, ['E-mail corporativo']),
      email,
      el('p', { id: 'pf-usuario-email-erro', class: 'pf-field-error', hidden: '' }),
    ]),
    profiles,
    el('p', { class: 'pf-d10', role: 'note' }, [
      'A criação vai para aprovação de outro administrador; ',
      approvalRule(),
      '. Aprovada, o usuário ainda não entra: um administrador gera a senha provisória (vale 24 horas) e a entrega à pessoa.',
    ]),
    el('div', { class: 'pf-form-actions' }, [
      el('a', { href: '/usuarios', 'data-link': '', class: 'pf-button pf-button--cancel' }, ['Cancelar']),
      save,
    ]),
  ]);
  requestJson('GET', '/api/usuarios/perfis').then(({ status: code, body }) => {
    if (code !== 200) return;
    for (const profile of body.itens) {
      const id = `pf-perfil-${profile.id}`;
      profiles.append(
        el('div', { class: 'pf-picker-option' }, [
          el('input', { type: 'checkbox', id, value: profile.id, name: 'perfis' }),
          el('label', { for: id }, [`${profile.nome} (${profile.codigo})`]),
        ]),
      );
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    status.clear();
    save.disabled = true;
    const chosen = [...profiles.querySelectorAll('input:checked')].map((box) => box.value);
    const { status: code, body } = await requestJson('POST', '/api/usuarios', { email: email.value, perfis: chosen });
    save.disabled = false;
    if (code === 202) {
      navigate(`/aprovacoes/${encodeURIComponent(body.aprovacao)}`, { notice: SENT });
      return;
    }

    const firstProfile = profiles.querySelector('input');
    status.fieldErrors({
      errors: body?.erros ?? [],
      inputs: { email, ...(firstProfile ? { perfis: firstProfile } : {}) },
      idOf: (campo) => (campo === 'email' ? email.id : campo === 'perfis' && firstProfile ? firstProfile.id : campo),
      fallback: code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível enviar.'),
    });
  });

  return [title, status.node, form];
}

/** @param {string} id @param {{ user: object, navigate: Function, takeFlash: () => string|null }} context */
export function userDetailPage(id, { navigate, takeFlash }) {
  const title = el('h1', {}, ['Usuário']);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando o usuário…')]);
  const reload = (notice) => navigate(`/usuarios/${encodeURIComponent(id)}`, { notice });

  /**
   * DA-39: gera a senha provisória e a mostra UMA vez (some ao fechar e nunca volta). Confirmação antes: a anterior deixa de
   * valer e a sessão da pessoa cai.
   */
  function issuePasswordControls(data, passwordField) {
    const open = el('button', { type: 'button', class: 'pf-button' }, ['Gerar senha provisória']);
    const confirm = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Gerar']);
    const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
    // E9 (revisão de 07/11/2026, 1.1): quem gera confirma a própria senha; o erro aparece no diálogo, que fica aberto.
    const own = el('input', {
      id: 'pf-usuario-senha-propria',
      type: 'password',
      autocomplete: 'current-password',
      maxlength: '200',
      'aria-describedby': 'pf-usuario-senha-propria-erro',
    });
    const ownError = el('p', { id: 'pf-usuario-senha-propria-erro', class: 'pf-field-error', hidden: '' });
    const ask = el('dialog', { class: 'pf-dialog', 'aria-labelledby': 'pf-usuario-senha-titulo' }, [
      el('h2', { id: 'pf-usuario-senha-titulo' }, [`Gerar senha provisória para ${data.email}?`]),
      el('p', {}, [
        'A senha aparece uma única vez, para você entregar à pessoa (pessoalmente ou por um canal seguro). Vale 24 horas e a troca é obrigatória no primeiro acesso. A senha anterior deixa de valer. A geração fica registrada na trilha (sem a senha).',
      ]),
      el('p', {}, [
        'Como você vê a senha, pelos próximos 30 dias você não decide os pedidos feitos com o usuário dessa pessoa, e os outros administradores são avisados da geração.',
      ]),
      el('div', { class: 'pf-field' }, [el('label', { for: 'pf-usuario-senha-propria' }, ['A sua senha (para confirmar)']), own, ownError]),
      el('div', { class: 'pf-dialog-actions' }, [cancel, confirm]),
    ]);
    const showOwnError = (message) => {
      ownError.textContent = message;
      ownError.hidden = false;
      own.setAttribute('aria-invalid', 'true');
      own.focus();
    };
    const clearOwn = () => {
      own.value = '';
      ownError.textContent = '';
      ownError.hidden = true;
      own.removeAttribute('aria-invalid');
    };
    const shown = el('output', { class: 'pf-temporary-password', id: 'pf-senha-provisoria' });
    const done = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Já anotei, fechar']);
    const result = el('dialog', { class: 'pf-dialog', 'aria-labelledby': 'pf-usuario-senha-gerada' }, [
      el('h2', { id: 'pf-usuario-senha-gerada' }, ['Senha provisória gerada']),
      el('p', {}, ['Entregue esta senha à pessoa. Ela não será mostrada de novo.']),
      shown,
      el('p', { class: 'pf-muted', id: 'pf-senha-validade' }),
      el('div', { class: 'pf-dialog-actions' }, [done]),
    ]);
    open.addEventListener('click', () => {
      clearOwn();
      ask.showModal();
      own.focus();
    });
    cancel.addEventListener('click', () => ask.close());
    ask.addEventListener('close', clearOwn); // a senha digitada não fica na página
    done.addEventListener('click', () => result.close());
    // Fechou: a senha sai da página e a tela recarrega (a situação da senha muda para "Provisória").
    result.addEventListener('close', () => {
      shown.textContent = '';
      reload('Senha provisória gerada. A pessoa troca a senha no primeiro acesso.');
    });
    confirm.addEventListener('click', async () => {
      if (confirm.disabled) return;
      if (own.value === '') {
        showOwnError('Digite a sua senha para confirmar.');
        return;
      }

      confirm.disabled = true;
      status.clear();
      const { status: code, body: answer } = await requestJson('POST', `/api/usuarios/${encodeURIComponent(id)}/senha-provisoria`, {
        senhaAtual: own.value,
      });
      confirm.disabled = false;
      if (code === 400 && answer?.campo === 'senhaAtual') {
        showOwnError(answer.error ?? 'A sua senha não confere.');
        return;
      }

      ask.close();
      if (code === 200) {
        // QA da E0: a situação da senha muda já, com o diálogo ainda aberto (não espera fechar e recarregar).
        passwordField.textContent = PASSWORD_LABELS.provisoria;
        shown.textContent = answer.senhaProvisoria;
        result.querySelector('#pf-senha-validade').textContent =
          `Vale até ${new Date(answer.validade).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`;
        result.showModal();
        done.focus();
        return;
      }

      status.error(
        code === 0 ? 'Não foi possível conectar ao servidor. Nada foi gerado.' : (answer?.error ?? 'Não foi possível gerar agora.'),
      );
      open.focus();
    });
    return [open, ask, result];
  }

  async function send(method, path, payload) {
    status.clear();
    const { status: code, body: result } = await requestJson(method, path, payload);
    if (code === 202) return reload(SENT);
    if (code === 200) return reload('Nenhuma alteração para enviar.');
    const link =
      code === 409 && result?.aprovacao
        ? [el('a', { href: `/aprovacoes/${encodeURIComponent(result.aprovacao)}`, 'data-link': '' }, ['Ver o pedido pendente'])]
        : [];
    status.error(result?.error ?? 'Não foi possível enviar agora.', link);
    return undefined;
  }

  async function load() {
    const { status: code, body: data } = await requestJson('GET', `/api/usuarios/${encodeURIComponent(id)}`);
    if (code !== 200) {
      body.replaceChildren(
        stateView(code === 404 ? 'notFound' : code === 403 ? 'denied' : 'error', data?.error ?? 'Não foi possível carregar o usuário.', [
          back(),
        ]),
      );
      return;
    }

    title.textContent = data.email;
    const details = el('dl', { class: 'pf-details' });
    const passwordField = el('dd', { id: 'pf-usuario-senha-situacao' }, [PASSWORD_LABELS[data.senha] ?? '—']);
    for (const [label, value] of [
      ['E-mail', data.email],
      ['Situação', data.ativo ? 'Ativo' : 'Inativo'],
      ['Senha', passwordField],
      ['Perfis', data.perfis.map((profile) => profile.codigo).join(', ') || '—'],
    ]) {
      details.append(el('dt', {}, [label]), value instanceof Node ? value : el('dd', {}, [value]));
    }

    const actions = el('div', { class: 'pf-detail-actions' }, [back()]);
    const children = [actions, details];
    if (data.podeEditar) {
      const toggle = el('button', { type: 'button', class: `pf-button ${data.ativo ? 'pf-button--danger' : 'pf-button--confirm'}` }, [
        data.ativo ? 'Inativar usuário' : 'Reativar usuário',
      ]);
      // Confirmação em diálogo: foco em Cancelar; Esc cancela; o foco volta ao botão.
      const confirm = el('button', { type: 'button', class: `pf-button ${data.ativo ? 'pf-button--danger' : 'pf-button--confirm'}` }, [
        data.ativo ? 'Inativar' : 'Reativar',
      ]);
      const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
      const dialog = el('dialog', { class: 'pf-dialog', 'aria-labelledby': 'pf-usuario-situacao-titulo' }, [
        el('h2', { id: 'pf-usuario-situacao-titulo' }, [
          data.ativo ? `Inativar o usuário ${data.email}?` : `Reativar o usuário ${data.email}?`,
        ]),
        el('p', {}, [
          data.ativo
            ? 'Vai para aprovação. Aprovado, a pessoa não entra mais e a sessão dela cai na próxima ação.'
            : 'Vai para aprovação. Aprovado, a pessoa volta a entrar com a senha dela.',
        ]),
        el('div', { class: 'pf-dialog-actions' }, [cancel, confirm]),
      ]);
      toggle.addEventListener('click', () => {
        dialog.showModal();
        cancel.focus();
      });
      cancel.addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => toggle.focus());
      confirm.addEventListener('click', async () => {
        confirm.disabled = true;
        dialog.close();
        await send('PUT', `/api/usuarios/${encodeURIComponent(id)}/situacao`, { ativo: !data.ativo });
        confirm.disabled = false;
      });
      actions.append(toggle, dialog);
      if (data.podeGerarSenha) actions.append(...issuePasswordControls(data, passwordField));
      children.push(
        el('p', { class: 'pf-muted' }, [
          'Perfis: para incluir ou tirar a pessoa de um perfil, use "Pessoas no perfil" na tela do perfil. Inativar derruba a sessão da pessoa na próxima ação.',
        ]),
      );
    }

    body.replaceChildren(...children);
  }

  load();
  return [title, status.node, body];
}

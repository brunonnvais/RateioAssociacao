// Senha da própria pessoa (base: PeopleFlow b5): trocar (obrigatória na provisória e a cada 90 dias; ou quando quiser).
// Sem "esqueci a senha" por e-mail (DA-29). Sem regra aqui: a política é do servidor; a tela mostra as regras para ajudar
// e repete o que o servidor responder.
import { el } from '../dom.js';
import { createStatusRegion } from '../components/form-status.js';
import { requestJson } from '../api.js';

const RULES = [
  'De 12 a 200 caracteres.',
  'Pelo menos uma letra maiúscula, uma minúscula, um número e um caractere especial (ex.: ! @ # $ %).',
  'Não pode conter o seu usuário (a parte do e-mail antes do "@").',
  'Não pode ser igual a nenhuma das 5 últimas senhas.',
];

const rulesList = (id) =>
  el(
    'ul',
    { id, class: 'pf-password-rules' },
    RULES.map((rule) => el('li', {}, [rule])),
  );

/** Campo de senha com rótulo e mensagem de erro própria. */
function passwordField(id, label, autocomplete, describedBy = []) {
  const input = el('input', {
    id,
    name: id,
    type: 'password',
    autocomplete,
    maxlength: '200',
    'aria-describedby': [...describedBy, `${id}-erro`].join(' '),
  });
  const error = el('p', { id: `${id}-erro`, class: 'pf-field-error', hidden: '' });
  return { input, node: el('div', { class: 'pf-field' }, [el('label', { for: id }, [label]), input, error]) };
}

/** Erros do servidor por campo (novaSenha, senhaAtual, token) + resumo. */
function showErrors(status, body, inputs) {
  status.fieldErrors({
    errors: body?.erros ?? [],
    inputs,
    idOf: (campo) => ({ novaSenha: 'pf-senha-nova', senhaAtual: 'pf-senha-atual' })[campo] ?? campo,
    fallback: body?.error ?? 'Não foi possível salvar. Tente novamente.',
    // Vários erros do mesmo campo são regras da senha, não campos diferentes (QA do b5).
    title: (marked) =>
      marked.length > 1 && marked.every((item) => item.campo === 'novaSenha') ? `A nova senha não atende a ${marked.length} regras:` : null,
  });
}

/**
 * Trocar a senha. `user.trocaDeSenha` = 'provisoria' | 'expirada' → troca obrigatória (o servidor não deixa navegar).
 * @param {{ user: object, navigate: Function }} context
 */
export function changePasswordPage({ user, navigate }) {
  const reason = user?.trocaDeSenha ?? null;
  const intro =
    reason === 'provisoria'
      ? 'Este é o seu primeiro acesso: troque a senha provisória por uma senha sua para continuar.'
      : reason === 'expirada'
        ? 'A sua senha passou de 90 dias e precisa ser trocada para continuar (política interna da Serbom).'
        : 'Escolha uma nova senha.';
  const status = createStatusRegion();
  const current = passwordField('pf-senha-atual', reason === 'provisoria' ? 'Senha provisória' : 'Senha atual', 'current-password');
  const next = passwordField('pf-senha-nova', 'Nova senha', 'new-password', ['pf-senha-regras']);
  const confirm = passwordField('pf-senha-confirmacao', 'Repita a nova senha', 'new-password');
  const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Trocar a senha']);
  const form = el('form', { class: 'pf-form', novalidate: '' }, [
    current.node,
    next.node,
    rulesList('pf-senha-regras'),
    confirm.node,
    el('div', { class: 'pf-form-actions' }, [save]),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    status.clear();
    if (next.input.value !== confirm.input.value) {
      status.fieldErrors({
        errors: [{ campo: 'pf-senha-confirmacao', mensagem: 'A confirmação é diferente da nova senha.' }],
        inputs: { 'pf-senha-confirmacao': confirm.input },
        idOf: (campo) => campo,
        fallback: 'A confirmação é diferente da nova senha.',
      });
      return;
    }

    save.disabled = true;
    const { status: code, body } = await requestJson('POST', '/api/senha', {
      senhaAtual: current.input.value,
      novaSenha: next.input.value,
    });
    save.disabled = false;
    if (code === 204 || code === 200) {
      for (const field of [current, next, confirm]) field.input.value = '';
      navigate('/', { notice: 'Senha trocada. As outras sessões foram encerradas.', refreshUser: true });
      return;
    }

    showErrors(status, body, { senhaAtual: current.input, novaSenha: next.input });
  });

  // E9 (revisão de 07/11/2026, 1.1): quem gerou a senha provisória e quando — se a pessoa não pediu, ela avisa.
  const issued = reason === 'provisoria' && user?.senhaProvisoria ? user.senhaProvisoria : null;
  const issuedNote = issued
    ? [
        el('p', { class: 'pf-d10', role: 'note', id: 'pf-senha-gerada-por' }, [
          `A sua senha provisória foi gerada por ${issued.geradaPor} em ${new Date(issued.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Se você não pediu uma senha nova, não continue: avise o TI.`,
        ]),
      ]
    : [];
  return [
    el('h1', {}, [reason ? 'Troque a sua senha' : 'Trocar a senha']),
    el('p', reason ? { class: 'pf-d10', role: 'note' } : { class: 'pf-muted' }, [intro]),
    ...issuedNote,
    status.node,
    form,
  ];
}

/** Tela pública: pedir o link (a resposta é a mesma exista ou não o e-mail). */

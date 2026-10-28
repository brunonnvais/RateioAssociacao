// Tela de login (guia da casa, seção 7): card escuro, campos com borda #444, botão "Acessar" vermelho de identidade.
// JavaScript puro (opção A — F-02). A senha nunca é guardada nem registrada; o erro é sempre genérico (vem do servidor).
// Login pelo e-mail corporativo. Sem "Esqueci a senha" por e-mail (DA-29): o administrador gera uma provisória (DA-39).
import { el } from '../dom.js';
import { login } from '../api.js';

/** @param {{ onSuccess: () => void, notice?: string|null }} options */
export function loginPage({ onSuccess, notice = null }) {
  const loginInput = el('input', { id: 'pf-login', name: 'login', type: 'text', autocomplete: 'username', required: '', maxlength: '100' });
  const passwordInput = el('input', {
    id: 'pf-password',
    name: 'password',
    type: 'password',
    autocomplete: 'current-password',
    required: '',
    maxlength: '200',
  });
  const message = el('div', { class: 'pf-login-alert', role: 'alert', hidden: '' });
  const submit = el('button', { type: 'submit', class: 'pf-button pf-button--login' }, ['Acessar']);

  const form = el('form', { class: 'pf-login-form', novalidate: '' }, [
    el('label', { for: 'pf-login' }, ['Usuário (e-mail corporativo)']),
    loginInput,
    el('label', { for: 'pf-password' }, ['Senha']),
    passwordInput,
    message,
    submit,
  ]);

  const showMessage = (text) => {
    message.textContent = text;
    message.hidden = false;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) {
      return; // um clique = uma tentativa
    }

    if (loginInput.value.trim() === '' || passwordInput.value === '') {
      showMessage('Informe usuário e senha.');
      (loginInput.value.trim() === '' ? loginInput : passwordInput).focus();
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Entrando…';
    message.hidden = true;
    try {
      const result = await login(loginInput.value, passwordInput.value);
      if (result.ok) {
        passwordInput.value = '';
        onSuccess();
        return;
      }

      showMessage(result.message);
      passwordInput.value = '';
      passwordInput.focus();
    } catch {
      showMessage('Não foi possível conectar ao servidor. Tente novamente.');
    } finally {
      submit.disabled = false;
      submit.textContent = 'Acessar';
    }
  });

  return [
    el('section', { class: 'pf-login-card', 'aria-labelledby': 'pf-login-title' }, [
      el('p', { class: 'pf-login-brand' }, [
        el('img', {
          class: 'pf-login-logo',
          src: '/img/rateio-logo.svg',
          alt: 'Rateio da Associação',
          width: '300',
          height: '48',
        }),
      ]),
      el('h1', { id: 'pf-login-title' }, ['Entrar']),
      ...(notice ? [el('p', { class: 'pf-login-info', role: 'status' }, [notice])] : []),
      form,
      // DA-29/DA-39: sem e-mail; quem esqueceu a senha pede ao administrador uma senha provisória nova.
      el('p', { class: 'pf-login-links pf-muted' }, ['Esqueceu a senha? Peça ao administrador uma senha provisória nova.']),
    ]),
  ];
}

// Diálogo com um campo de texto obrigatório (motivo, justificativa): competência (voltar, excluir ajuste) e
// parâmetros (cancelar vigência, DA-48). O servidor confere o texto de novo; a mensagem de erro dele aparece no diálogo.
import { el } from '../dom.js';

/**
 * Diálogo com um campo de texto obrigatório (motivo ou justificativa). Foco no campo; Esc cancela; o foco volta ao botão.
 * @returns {{ button: HTMLButtonElement, dialog: HTMLDialogElement }}
 */
export function reasonDialog({ id, buttonLabel, buttonClass, heading, text, label, confirmLabel, onConfirm, placeholder = null }) {
  const button = el('button', { type: 'button', class: `pf-button ${buttonClass}` }, [buttonLabel]);
  // Teste do Pedro (12/12), item 13: um exemplo do texto esperado (o servidor continua exigindo o texto).
  const input = el('textarea', { id, maxlength: '500', rows: '3', ...(placeholder ? { placeholder } : {}) });
  const error = el('p', { id: `${id}-erro`, class: 'pf-field-error', hidden: '' });
  input.setAttribute('aria-describedby', error.id);
  const confirm = el('button', { type: 'submit', class: `pf-button ${buttonClass}` }, [confirmLabel]);
  const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
  const form = el('form', { method: 'dialog', novalidate: '' }, [
    el('h2', { id: `${id}-titulo` }, [heading]),
    el('p', {}, [text]),
    el('div', { class: 'pf-field' }, [el('label', { for: id }, [label]), input, error]),
    el('div', { class: 'pf-dialog-actions' }, [cancel, confirm]),
  ]);
  const dialog = el('dialog', { class: 'pf-dialog', 'aria-labelledby': `${id}-titulo` }, [form]);
  button.addEventListener('click', () => {
    input.value = '';
    error.hidden = true;
    dialog.showModal();
    input.focus();
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => button.focus());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (confirm.disabled) return;
    confirm.disabled = true;
    const message = await onConfirm(input.value);
    confirm.disabled = false;
    if (message) {
      error.textContent = message;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }

    dialog.close();
  });
  return { button, dialog };
}

// Teste do Pedro de 12/12/2026, item 17: o "Abrir mês" demorava sem sinal na tela e dava vontade de clicar de novo. Enquanto
// a chamada corre, o botão fica desabilitado, com aria-busy e o texto de espera; ao terminar, volta ao texto original.

/**
 * @param {{ disabled: boolean, textContent: string, dataset: Record<string, string>, setAttribute: Function, removeAttribute: Function }} button
 * @param {boolean} busy
 * @param {string} [busyLabel]
 */
export function setBusy(button, busy, busyLabel = 'Aguarde…') {
  if (busy) {
    button.dataset.label ??= button.textContent;
    button.textContent = busyLabel;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    return;
  }

  if (button.dataset.label !== undefined) button.textContent = button.dataset.label;
  delete button.dataset.label;
  button.disabled = false;
  button.removeAttribute('aria-busy');
}

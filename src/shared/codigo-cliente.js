// DA-53 (Bruno, 30/10/2026): o código próprio do cliente, gerado pelo sistema e imutável, é guardado como número (1, 2, …)
// e exibido como CLI-0001. Usado pelo servidor e pelo navegador (servido em /js/compartilhado/codigo-cliente.js).

/** 1 → "CLI-0001"; acima de 9999 o número só cresce ("CLI-12345"). Sem código → "—". */
export function formatarCodigoCliente(codigo) {
  return Number.isInteger(codigo) && codigo > 0 ? `CLI-${String(codigo).padStart(4, '0')}` : '—';
}

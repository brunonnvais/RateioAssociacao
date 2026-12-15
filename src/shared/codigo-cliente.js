// DA-53 (Bruno, 30/10/2026): o código próprio do cliente, gerado pelo sistema e imutável, é guardado como número (1, 2, …)
// e exibido como CLI-0001. Usado pelo servidor e pelo navegador (servido em /js/compartilhado/codigo-cliente.js).

/** 1 → "CLI-0001"; acima de 9999 o número só cresce ("CLI-12345"). Sem código → "—". */
export function formatarCodigoCliente(codigo) {
  return Number.isInteger(codigo) && codigo > 0 ? `CLI-${String(codigo).padStart(4, '0')}` : '—';
}

/**
 * NSI-37 (SIGA v39.50): o CV do cliente no gerador e no lixo tem no máximo 4 dígitos numéricos (o código de cobrança do
 * SIGA: 2192, 2209, …). Os outros códigos (UC do G3 e do G1+G2) seguem livres, até 40 caracteres.
 */
export const CV_CURTO_RATEIOS = Object.freeze(['GERADOR', 'LIXO']);
export const exigeCvCurto = (rateio, tipo) => tipo === 'CV' && CV_CURTO_RATEIOS.includes(rateio);
export const cvCurtoValido = (codigo) => /^\d{1,4}$/.test(String(codigo ?? ''));

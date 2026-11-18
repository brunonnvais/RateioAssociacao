// C4 (fluxo do Pedro; E9.1): "Abrir no e-mail" — monta o link mailto: com os contatos cadastrados do cliente, o assunto e o
// comunicado no corpo. O e-mail abre no programa da própria pessoa, que confere, anexa o PDF à mão e envia: o Pulso não envia
// e-mail (o envio pelo servidor depende do serviço de e-mail da TI, DA-29). Sem DOM (testável no node:test).

/**
 * Acima disto (URL inteira, já codificada), alguns programas de e-mail cortam o link: o mailto: sai só com os destinatários e
 * o assunto, e a tela oferece "Copiar comunicado" para colar o texto no corpo (Bruno, 18/11/2026).
 */
export const MAILTO_SAFE_LENGTH = 1800;

const EMAIL = /^[^\s@()<>,;:"]+@[^\s@()<>,;:"]+\.[^\s@()<>,;:"]+$/;

/**
 * @param {{ to?: string[], subject: string, body: string }} message
 * @returns {{ href: string, recipients: number, withBody: boolean }} withBody false: o corpo ficou fora (copiar e colar)
 */
export function mailtoLink({ to = [], subject, body }) {
  const recipients = [...new Set(to.map((email) => String(email ?? '').trim()).filter((email) => EMAIL.test(email)))];
  const head = `mailto:${recipients.map((email) => encodeURIComponent(email).replace(/%40/g, '@')).join(',')}?subject=${encodeURIComponent(String(subject ?? ''))}`;
  // quebras de linha como CRLF, codificadas (RFC 6068); espaço como %20, nunca "+"
  const full = `${head}&body=${encodeURIComponent(String(body ?? '').replace(/\r?\n/g, '\r\n'))}`;
  return full.length <= MAILTO_SAFE_LENGTH
    ? { href: full, recipients: recipients.length, withBody: true }
    : { href: head, recipients: recipients.length, withBody: false };
}

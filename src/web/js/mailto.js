// C4 (fluxo do Pedro; E9.1): "Abrir no e-mail" — monta o link mailto: com os contatos cadastrados do cliente, o assunto e o
// comunicado no corpo. O e-mail abre no programa da própria pessoa, que confere, anexa o PDF à mão e envia: o Pulso não envia
// e-mail (o envio pelo servidor depende do serviço de e-mail da TI, DA-29). Sem DOM (testável no node:test).

/** Acima disto, alguns programas de e-mail cortam o corpo do link: a tela avisa para conferir. */
export const MAILTO_SAFE_LENGTH = 1800;

const EMAIL = /^[^\s@()<>,;:"]+@[^\s@()<>,;:"]+\.[^\s@()<>,;:"]+$/;

/**
 * @param {{ to?: string[], subject: string, body: string }} message
 * @returns {{ href: string, recipients: number, long: boolean }}
 */
export function mailtoLink({ to = [], subject, body }) {
  const recipients = [...new Set(to.map((email) => String(email ?? '').trim()).filter((email) => EMAIL.test(email)))];
  // quebras de linha como CRLF, codificadas (RFC 6068); espaço como %20, nunca "+"
  const text = String(body ?? '').replace(/\r?\n/g, '\r\n');
  const query = `subject=${encodeURIComponent(String(subject ?? ''))}&body=${encodeURIComponent(text)}`;
  const href = `mailto:${recipients.map((email) => encodeURIComponent(email).replace(/%40/g, '@')).join(',')}?${query}`;
  return { href, recipients: recipients.length, long: href.length > MAILTO_SAFE_LENGTH };
}

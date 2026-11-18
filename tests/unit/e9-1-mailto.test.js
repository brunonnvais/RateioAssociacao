// C4 (E9.1): "Abrir no e-mail" do comunicado do ABL — link mailto: com os contatos cadastrados, assunto e corpo (RFC 6068).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAILTO_SAFE_LENGTH, mailtoLink } from '../../src/web/js/mailto.js';

test('MAIL-001 destinatários válidos e sem repetição; assunto e corpo codificados; quebra de linha em CRLF', () => {
  const mail = mailtoLink({
    to: ['contato.um@exemplo.test', ' contato.um@exemplo.test ', 'contato.dois@exemplo.test', 'inválido', null],
    subject: 'Rateio ABL 11/2026 — OPS 12 — CLI-01',
    body: 'Prezados,\nsegue o valor: R$ 1.234,56 & 50%?\nAtt.',
  });
  assert.equal(mail.recipients, 2);
  assert.equal(mail.long, false);
  assert.ok(mail.href.startsWith('mailto:contato.um@exemplo.test,contato.dois@exemplo.test?subject='));
  const url = new URL(mail.href);
  assert.equal(url.searchParams.get('subject'), 'Rateio ABL 11/2026 — OPS 12 — CLI-01');
  assert.equal(url.searchParams.get('body'), 'Prezados,\r\nsegue o valor: R$ 1.234,56 & 50%?\r\nAtt.');
  assert.equal(mail.href.includes('+'), false, 'espaço como %20, nunca "+"');
});

test('MAIL-002 sem contatos abre sem destinatário; texto longo é sinalizado', () => {
  const empty = mailtoLink({ subject: 'x', body: 'y' });
  assert.equal(empty.recipients, 0);
  assert.ok(empty.href.startsWith('mailto:?subject=x&body=y'));
  assert.equal(mailtoLink({ subject: 'x', body: 'a'.repeat(MAILTO_SAFE_LENGTH) }).long, true);
});

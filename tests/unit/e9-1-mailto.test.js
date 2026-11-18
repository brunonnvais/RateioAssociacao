// C4 (E9.1): "Abrir no e-mail" do comunicado do ABL — link mailto: com os contatos cadastrados, assunto e corpo (RFC 6068).
// Acima de ~1.800 caracteres codificados, o link leva só destinatários e assunto (a tela oferece "Copiar comunicado").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAILTO_SAFE_LENGTH, mailtoLink } from '../../src/web/js/mailto.js';

const TO = ['contato.um@exemplo.test', 'contato.dois@exemplo.test'];
const SUBJECT = 'Rateio ABL 11/2026 — OPS 12 — CLI-01';

/** O modelo do comunicado sugerido pela Facilities (guia do operador, seção 5), com os campos trocados por valores fictícios. */
function standardCommunique(descricao = 'Esgotamento da caixa de gordura do bloco fictício') {
  const guide = readFileSync(new URL('../../docs/homologacao/guia-do-operador.md', import.meta.url), 'utf8');
  const model = /```text\n([\s\S]*?)\n```/.exec(guide)[1];
  const values = {
    descricao,
    cliente: 'CLI-01',
    area: '12.345,67',
    participacao: '12,34',
    valor: '1.234,56',
    numOps: 'OPS 12',
    data: '18/11/2026',
  };
  const text = model.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]);
  assert.doesNotMatch(text, /\{\{/, 'todos os campos do modelo trocados');
  return text;
}

test('MAIL-001 destinatários válidos e sem repetição; assunto e corpo codificados; quebra de linha em CRLF', () => {
  const mail = mailtoLink({
    to: [TO[0], ` ${TO[0]} `, TO[1], 'inválido', null],
    subject: SUBJECT,
    body: 'Prezados,\nsegue o valor: R$ 1.234,56 & 50%?\nAtt.',
  });
  assert.equal(mail.recipients, 2);
  assert.equal(mail.withBody, true);
  assert.ok(mail.href.startsWith('mailto:contato.um@exemplo.test,contato.dois@exemplo.test?subject='));
  const url = new URL(mail.href);
  assert.equal(url.searchParams.get('subject'), SUBJECT);
  assert.equal(url.searchParams.get('body'), 'Prezados,\r\nsegue o valor: R$ 1.234,56 & 50%?\r\nAtt.');
  assert.equal(mail.href.includes('+'), false, 'espaço como %20, nunca "+"');
});

test('MAIL-002 sem contatos abre sem destinatário', () => {
  const empty = mailtoLink({ subject: 'x', body: 'y' });
  assert.equal(empty.recipients, 0);
  assert.equal(empty.href, 'mailto:?subject=x&body=y');
});

const encodedLength = (body) =>
  `mailto:${TO.join(',')}?subject=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`.length;

test('MAIL-003 comunicado padrão do ABL com descrição curta: cabe (≈1.700 codificado) e o corpo vai no link', () => {
  const body = standardCommunique();
  assert.ok(encodedLength(body) <= MAILTO_SAFE_LENGTH, `codificado: ${encodedLength(body)}`);
  assert.ok(encodedLength(body) > 1600, 'perto do limite: a descrição aparece duas vezes no modelo');
  const mail = mailtoLink({ to: TO, subject: SUBJECT, body });
  assert.equal(mail.withBody, true);
  assert.equal(new URL(mail.href).searchParams.get('body'), body.replace(/\n/g, '\r\n'));
});

test('MAIL-004 comunicado padrão com descrição longa passa de 1.800: o link leva só destinatários e assunto', () => {
  const body = standardCommunique(
    'Limpeza e esgotamento da caixa de gordura e da rede de esgoto do bloco fictício, com desobstrução e hidrojateamento',
  );
  assert.ok(encodedLength(body) > MAILTO_SAFE_LENGTH, `codificado: ${encodedLength(body)}`);

  const mail = mailtoLink({ to: TO, subject: SUBJECT, body });
  assert.equal(mail.withBody, false);
  assert.ok(mail.href.length <= MAILTO_SAFE_LENGTH);
  const url = new URL(mail.href);
  assert.equal(url.searchParams.get('subject'), SUBJECT);
  assert.equal(url.searchParams.has('body'), false, 'sem corpo cortado pela metade');
  assert.equal(mail.recipients, 2);
});

test('MAIL-005 o limite vale para a URL inteira: no limite entra o corpo; um caractere a mais, não', () => {
  const base = 'mailto:?subject=x&body='.length;
  assert.equal(mailtoLink({ subject: 'x', body: 'a'.repeat(MAILTO_SAFE_LENGTH - base) }).withBody, true);
  assert.equal(mailtoLink({ subject: 'x', body: 'a'.repeat(MAILTO_SAFE_LENGTH - base + 1) }).withBody, false);
});

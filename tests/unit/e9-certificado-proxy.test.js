// E9, item 9 (revisão técnica de 07/11/2026, 3.7): o proxy HTTPS do pacote não sobe com certificado autoassinado em produção.
// Os certificados do teste são gerados na hora com o openssl, numa pasta temporária (nenhum certificado nem chave no Git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { certificatePolicy, isSelfSigned } from '../../deploy/pacote-ti/imagem/certificado-politica.mjs';

const openssl = (args) => execFileSync('openssl', args, { stdio: 'pipe' });

/** Um autoassinado e um emitido por uma CA de teste (como a CA interna da empresa). */
function certificates() {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-cert-'));
  const file = (name) => join(dir, name);
  openssl([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=pulso.teste',
    '-keyout',
    file('auto.key'),
    '-out',
    file('auto.pem'),
  ]);
  openssl([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=CA de teste',
    '-keyout',
    file('ca.key'),
    '-out',
    file('ca.pem'),
  ]);
  openssl(['req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=pulso.teste', '-keyout', file('site.key'), '-out', file('site.csr')]);
  openssl([
    'x509',
    '-req',
    '-in',
    file('site.csr'),
    '-CA',
    file('ca.pem'),
    '-CAkey',
    file('ca.key'),
    '-CAcreateserial',
    '-days',
    '1',
    '-out',
    file('site.pem'),
  ]);
  return { selfSigned: readFileSync(file('auto.pem')), companySigned: readFileSync(file('site.pem')) };
}

test('E9-CERT-001 homologação: sem certificado do TI gera o autoassinado; com certificado (qualquer), usa o da pasta', () => {
  const { selfSigned } = certificates();
  assert.deepEqual(certificatePolicy({ environment: 'homologacao', ownExists: false }), { use: 'generate' });
  assert.deepEqual(certificatePolicy({ environment: 'homologacao', ownExists: true, ownCertPem: selfSigned }), { use: 'own' });
});

test('E9-CERT-002 produção: sem certificado, ou com autoassinado, ou com arquivo inválido, o proxy não sobe; com o da CA, sobe', () => {
  const { selfSigned, companySigned } = certificates();
  assert.equal(isSelfSigned(selfSigned), true);
  assert.equal(isSelfSigned(companySigned), false);
  assert.match(certificatePolicy({ environment: 'production', ownExists: false }).refuse, /Produção sem o certificado da empresa/);
  assert.match(certificatePolicy({ environment: 'production', ownExists: true, ownCertPem: selfSigned }).refuse, /é autoassinado/);
  assert.match(
    certificatePolicy({ environment: 'production', ownExists: true, ownCertPem: 'não é PEM' }).refuse,
    /não é um certificado válido/,
  );
  assert.deepEqual(certificatePolicy({ environment: 'production', ownExists: true, ownCertPem: companySigned }), { use: 'own' });
});

test('E9-CERT-003 o proxy usa a política e o compose do pacote informa o ambiente ao proxy', () => {
  const proxy = readFileSync('deploy/pacote-ti/imagem/proxy-https.mjs', 'utf8');
  assert.match(proxy, /import \{ certificatePolicy \} from '\.\/certificado-politica\.mjs'/);
  assert.match(proxy, /if \(decision\.refuse\)/);
  const compose = readFileSync('deploy/pacote-ti/docker-compose.homolog.yml', 'utf8');
  const https = compose.slice(compose.indexOf('\n  https:'), compose.indexOf('\n  copia-seguranca:'));
  // Revisão independente da E9 (7): o app e o proxy leem o MESMO ambiente (âncora x-ambiente), sem valor escrito à mão.
  assert.match(compose, /^x-ambiente: &ambiente homologacao$/m);
  assert.match(https, /PULSO_ENV: \*ambiente/);
  assert.equal((compose.match(/PULSO_ENV: /g) ?? []).length, (compose.match(/PULSO_ENV: \*ambiente/g) ?? []).length);
});

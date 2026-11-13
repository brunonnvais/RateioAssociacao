// E-SEC-1 (herdado do PeopleFlow; exceção E-SEC-1-RA) — o aviso do npm audit no body-parser neutralizado no nosso código,
// sem trocar versão (até 05/11): corpo compactado recusado com 415 e leitores de JSON com inflate: false
// (GHSA-27r3-jxmh-p828: bytes depois de um corpo compactado). O Pulso não envia e-mail (DA-29): sem nodemailer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/logger.js';

test('E-SEC1-TC-002 corpo compactado → 415 antes de qualquer rota (nada é descompactado); sem compactação, segue', async () => {
  const reached = [];
  const app = createApp({
    logger: createLogger({ sink: () => {} }),
    publicRoot: null,
    apiRoutes: [
      (request, response) => {
        reached.push(request.headers['content-encoding'] ?? 'sem');
        response.status(204).end();
      },
    ],
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/qualquer`;
  const post = (headers, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  try {
    for (const encoding of ['gzip', 'deflate', 'br', 'GZIP', 'zstd']) {
      const response = await post({ 'content-encoding': encoding }, gzipSync(Buffer.concat([Buffer.from('{"a":1}'), Buffer.alloc(64)])));
      assert.equal(response.status, 415, encoding);
      assert.equal((await response.json()).error, 'Envie os dados sem compactação (Content-Encoding não é aceito).');
    }

    assert.equal((await post({}, '{"a":1}')).status, 204);
    assert.equal((await post({ 'content-encoding': 'identity' }, '{"a":1}')).status, 204);
    assert.deepEqual(reached, ['sem', 'identity']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('E-SEC1-TC-003 todo leitor de JSON do servidor tem inflate: false (segunda barreira)', () => {
  const root = fileURLToPath(new URL('../../src/server/', import.meta.url));
  const files = readdirSync(root, { recursive: true }).filter((name) => String(name).endsWith('.js'));
  const readers = [];
  for (const name of files) {
    const source = readFileSync(join(root, String(name)), 'utf8');
    for (const match of source.matchAll(/express\.json\(\{[^}]*\}\)/g)) readers.push([String(name), match[0]]);
  }

  // login/senha, perfis, aprovações e usuários
  assert.ok(readers.length >= 4, `leitores encontrados: ${readers.length}`);
  for (const [name, call] of readers) assert.match(call, /inflate: false/, name);
});

test('E-SEC1-TC-005 npm audit com exceção: passa só antes do vencimento (05/11); aviso novo high sem exceção derruba; moderado fora da lista só avisa', async () => {
  const { advisoriesOf, evaluateAudit } = await import('../../scripts/lib/audit-exceptions.js');
  // A regra com a exceção como era (DA-40); a do arquivo saiu em 05/11/2026, com o body-parser 2.4.0 (teste abaixo).
  const exceptions = {
    'E-SEC-1-RA': {
      expires: '2026-11-05',
      reason: 'DA-40',
      advisories: [
        { package: 'body-parser', id: 'GHSA-27r3-jxmh-p828', severity: 'high' },
        { package: 'qs', id: 'GHSA-6pq8-jhm2-2vcw', severity: 'moderate' },
      ],
    },
  };
  const audit = {
    vulnerabilities: {
      'body-parser': { via: [{ url: 'https://github.com/advisories/GHSA-27r3-jxmh-p828', severity: 'high', title: 'DoS' }] },
      qs: { via: [{ url: 'https://github.com/advisories/GHSA-6pq8-jhm2-2vcw', severity: 'moderate', title: 'qs' }] },
      express: { via: ['body-parser'] }, // indireto: conta pelo pacote de origem
    },
  };
  const found = advisoriesOf(audit);
  assert.deepEqual(
    found.map((item) => item.id),
    ['GHSA-27r3-jxmh-p828', 'GHSA-6pq8-jhm2-2vcw'],
  );
  assert.equal(exceptions['E-SEC-1-RA'].expires, '2026-11-05');
  assert.deepEqual(evaluateAudit(found, exceptions, '2026-11-04').failures, []);
  assert.equal(evaluateAudit(found, exceptions, '2026-11-05').failures.length, 2); // venceu: atualizar
  const other = [{ package: 'qualquer', id: 'GHSA-xxxx-yyyy-zzzz', severity: 'critical', title: 'novo' }];
  assert.equal(evaluateAudit(other, exceptions, '2026-10-26').failures.length, 1);
  const moderate = [{ package: 'qualquer', id: 'GHSA-aaaa-bbbb-cccc', severity: 'moderate', title: 'novo' }];
  assert.deepEqual(evaluateAudit(moderate, exceptions, '2026-10-26').failures, []);
});

test('DA-40 (05/11/2026; qs 6.16.2 na E9, 13/11/2026): body-parser 2.4.0 e qs 6.16.2 com versão exata; a exceção E-SEC-1-RA saiu do arquivo', () => {
  const exceptions = JSON.parse(readFileSync(new URL('../../security/audit-exceptions.json', import.meta.url), 'utf8'));
  assert.equal(exceptions['E-SEC-1-RA'], undefined);
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.overrides['body-parser'], '2.4.0');
  assert.equal(pkg.overrides.qs, '6.16.2');
  const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'));
  assert.equal(lock.packages['node_modules/body-parser'].version, '2.4.0');
  assert.equal(lock.packages['node_modules/qs'].version, '6.16.2');
});

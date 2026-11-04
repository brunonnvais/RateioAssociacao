// Os problemas da auditoria do SIGA v39.30 que se conferem no código-fonte (docs/auditoria/siga-41-rastreabilidade.md):
// HTML montado com dado, eventos inline, alert/confirm/prompt, catch vazio, janela nova, biblioteca de CDN, protótipo
// sobrescrito, corpo JSON com __proto__ ou grande demais. Antes da E7 essas regras eram conferidas só por busca manual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { readBody, sendJson } from '../../src/server/http/route-helpers.js';
import { ValidationError } from '../../src/server/core/shared/errors.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

function listFiles(dir, extensions) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(join(dir, entry.name), extensions)
      : extensions.some((extension) => entry.name.endsWith(extension))
        ? [join(dir, entry.name)]
        : [],
  );
}

// Comentários fora: a regra vale para o código, e os comentários podem citar o que é proibido.
const code = (file) =>
  readFileSync(file, 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');

function offenders(files, pattern) {
  return files.filter((file) => pattern.test(code(file))).map((file) => relative(root, file));
}

const web = listFiles(join(root, 'src/web'), ['.js', '.html']);
const server = listFiles(join(root, 'src/server'), ['.js']);
const scripts = listFiles(join(root, 'scripts'), ['.js', '.mjs']).filter((file) => !file.includes(join('scripts', 'oraculo')));

test('SIGA-AUD-001 (C01–C04, B01) nenhum HTML montado com texto: sem innerHTML, outerHTML, insertAdjacentHTML nem document.write', () => {
  assert.ok(web.length > 10);
  assert.deepEqual(offenders([...web, ...server], /\.(inner|outer)HTML\b|insertAdjacentHTML|document\.write/), []);
});

test('SIGA-AUD-002 (C06, B08) nenhum evento inline (onclick=…) e nenhum alert/confirm/prompt no front', () => {
  // Também pelo el(): os atributos viram setAttribute, então { onclick: '…' } seria um evento inline ({ once: true } é a
  // opção do addEventListener).
  assert.deepEqual(
    offenders(web, /<[^>]*\son[a-z]+\s*=|["'`]on[a-z]+=|\.setAttribute\(\s*["']on[a-z]+|[{,]\s*["']?on(?!ce\b)[a-z]+["']?\s*:/),
    [],
  );
  assert.deepEqual(offenders(web, /(^|[^.\w])(window\.)?(alert|confirm|prompt)\s*\(/m), []);
});

test('SIGA-AUD-003 (M11) nenhum catch vazio: o que ignora um erro de propósito diz por quê, e nenhum fica numa gravação', () => {
  const files = [...web, ...server, ...scripts];
  const empty = /catch\s*(\([^)]*\))?\s*\{\s*\}/;
  assert.deepEqual(
    files.filter((file) => empty.test(readFileSync(file, 'utf8'))).map((file) => relative(root, file)),
    [],
  );
  // Os que só têm o comentário: nenhum nos serviços do núcleo nem nos adaptadores de banco (as gravações).
  const writers = files.filter((file) => /src[\\/]server[\\/](core|adapters)[\\/]/.test(file));
  assert.deepEqual(offenders(writers, empty), []);
});

test('SIGA-AUD-004 (A03, M14, B02) nenhuma biblioteca de fora nem janela nova: tudo servido pelo próprio sistema', () => {
  assert.deepEqual(offenders(web, /(src|href)\s*=\s*["']?(https?:)?\/\/|import\s[^;]*from\s*["'](https?:)?\/\/|@import\s/), []);
  assert.deepEqual(offenders(web, /window\.open\s*\(|_blank/), []);
});

test('SIGA-AUD-007 (B03) as páginas não levam metadados de outro sistema (Office, SharePoint, OneDrive)', () => {
  assert.deepEqual(offenders(web, /mso-|sharepoint|onedrive|urn:schemas-microsoft/i), []);
});

test('SIGA-AUD-005 (M15) nenhum protótipo nativo sobrescrito', () => {
  assert.deepEqual(offenders([...web, ...server], /\b[A-Z]\w*\.prototype\.\w+\s*=|Object\.prototype/), []);
});

async function withBodyRoute(run) {
  const app = express();
  app.post('/eco', async (request, response) => {
    try {
      sendJson(response, 200, await readBody(request, response, ['nome']));
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      sendJson(response, 400, { error: error.message });
    }
  });
  const httpServer = createServer(app);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${httpServer.address().port}/eco`);
  } finally {
    await new Promise((resolve) => httpServer.close(resolve));
  }
}

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

test('SIGA-AUD-006 (C05, M02, A04) o corpo só aceita os campos da rota: __proto__, constructor e campo a mais são recusados; corpo grande também', async () => {
  await withBodyRoute(async (url) => {
    const ok = await post(url, JSON.stringify({ nome: 'CLI-01' }));
    assert.deepEqual([ok.status, await ok.json()], [200, { nome: 'CLI-01' }]);

    for (const body of ['{"__proto__":{"admin":true}}', '{"constructor":{"prototype":{"admin":true}}}', '{"nome":"x","valor":1}']) {
      const response = await post(url, body);
      assert.deepEqual([response.status, (await response.json()).error], [400, 'Campo inválido.'], body);
    }

    assert.equal({}.admin, undefined);
    for (const body of ['[]', 'null', '"texto"', JSON.stringify({ nome: 'x'.repeat(70 * 1024) })]) {
      const response = await post(url, body);
      assert.deepEqual([response.status, (await response.json()).error], [400, 'Requisição inválida.'], body.slice(0, 20));
    }
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { resolvePublicPath } from '../../src/server/http/static-files.js';
import { createApp, SECURITY_HEADERS } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/logger.js';

test('caminho público não escapa da raiz (path traversal)', () => {
  const root = process.cwd();
  assert.equal(resolvePublicPath(root, '/../package.json'), resolvePublicPath(root, '/package.json'));
  assert.equal(resolvePublicPath(root, '/%2e%2e/%2e%2e/etc/passwd')?.startsWith(root), true);
  assert.equal(resolvePublicPath(root, '/%00'), null);
  assert.equal(resolvePublicPath(root, '/%E0%A4%A'), null);
});

async function withServer(run) {
  const lines = [];
  const server = createServer(createApp({ logger: createLogger({ sink: (l) => lines.push(l) }) }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base, lines);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health, cabeçalhos de segurança e página por URL', async () => {
  await withServer(async (base) => {
    const health = await fetch(`${base}/health/live`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(health.headers.get(name), value, name);
    }

    // CSP: só a própria origem, sem script/estilo inline nem eval, sem moldura; nada é guardado em cache.
    const csp = health.headers.get('content-security-policy');
    for (const directive of [
      "default-src 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ]) {
      assert.ok(csp.includes(directive), directive);
    }

    assert.ok(!/unsafe-inline|unsafe-eval/.test(csp));
    assert.deepEqual(
      [health.headers.get('x-frame-options'), health.headers.get('x-content-type-options'), health.headers.get('cache-control')],
      ['DENY', 'nosniff', 'no-store'],
    );

    for (const path of ['/', '/login', '/perfis', '/perfis/', '/aprovacoes/minhas', '/usuarios/abc-123']) {
      const page = await fetch(`${base}${path}`);
      assert.equal(page.status, 200, path);
      assert.match(await page.text(), /<html lang="pt-BR">/);
    }

    assert.equal((await fetch(`${base}/js/inexistente.js`)).status, 404);
  });
});

test('rota de página inexistente responde 404 com a página amigável, sem detalhe interno', async () => {
  await withServer(async (base) => {
    const page = await fetch(`${base}/pagina-inexistente/999`);
    assert.equal(page.status, 404);
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    const html = await page.text();
    assert.match(html, /<html lang="pt-BR">/);
    assert.ok(!/at .+\.js:\d+|Error:|stack/i.test(html));
    assert.equal((await fetch(`${base}/pagina-inexistente/999`, { method: 'HEAD' })).status, 404);
  });
});

test('recurso de API inexistente responde 404 em JSON e métodos de escrita fora das rotas são recusados', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/api/colaboradores`)).status, 404); // módulo do PeopleFlow que não existe aqui
    assert.equal((await fetch(`${base}/api/dev/relogio`)).status, 404);
    assert.equal((await fetch(`${base}/health/live`, { method: 'POST' })).status, 405);
  });
});

test('o log de acesso não contém a query string (pode carregar dado pessoal)', async () => {
  await withServer(async (base, lines) => {
    await fetch(`${base}/?cpf=12345678909&nome=Pessoa`);
    const access = lines.map((l) => JSON.parse(l)).find((e) => e.message === 'http');
    assert.equal(access.path, '/');
    assert.ok(!lines.join('\n').includes('12345678909'));
  });
});

test('Express não expõe X-Powered-By nem ETag', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/`);
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.equal(response.headers.get('etag'), null);
  });
});

test('erro inesperado: 500 genérico com correlation ID, sem detalhe interno; detalhe só no log', async () => {
  const lines = [];
  const server = createServer(createApp({ logger: createLogger({ sink: (l) => lines.push(l) }), publicRoot: null }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/`);
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.error, 'Erro inesperado.');
    assert.equal(body.correlationId, response.headers.get('x-correlation-id'));
    assert.deepEqual(Object.keys(body).sort(), ['correlationId', 'error']);
    assert.ok(lines.some((line) => line.includes('Erro não tratado') && line.includes(body.correlationId)));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('QA-E4-F2 banco fora do ar (servidor inacessível, pool esgotado): 503 com a causa dita, não "Erro inesperado"; log separado', async () => {
  const lines = [];
  const failing = (code) => (_request, _response, next) => next(Object.assign(new Error("Can't reach database server"), { code }));
  const app = createApp({
    logger: createLogger({ sink: (l) => lines.push(l) }),
    publicRoot: null,
    apiRoutes: [
      (request, response, next) => (request.path === '/api/p1001' ? failing('P1001') : failing('P2024'))(request, response, next),
    ],
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    for (const path of ['/api/p1001', '/api/p2024']) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
      assert.equal(response.status, 503, path);
      const body = await response.json();
      assert.match(body.error, /^Banco de dados indisponível no momento/);
      assert.equal(body.correlationId, response.headers.get('x-correlation-id'));
    }

    assert.ok(lines.some((line) => line.includes('Banco de dados indisponível')));
    assert.ok(!lines.some((line) => line.includes('Erro não tratado')));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('roteamento exato pelo caminho normalizado: maiúsculas e barra final contam; /api sem barra é página', async () => {
  await withServer(async (base, lines) => {
    assert.equal((await fetch(`${base}/health/live`)).status, 200);
    for (const path of ['/Health/Live', '/health/live/']) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8', path);
      assert.equal(response.status, 404, path);
    }

    assert.equal((await fetch(`${base}/api`)).headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal((await fetch(`${base}/API/x`)).headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal((await fetch(`${base}/api/x`)).headers.get('content-type'), 'application/json; charset=utf-8');

    // Caminho literal (fetch normalizaria): o caminho roteado é o mesmo registrado no log.
    const status = await new Promise((resolve, reject) => {
      const url = new URL(base);
      request({ host: url.hostname, port: url.port, path: '/api/../perfis' }, (response) => {
        response.resume();
        response.on('end', () => resolve(response.statusCode));
      })
        .on('error', reject)
        .end();
    });
    const logged = lines
      .map((l) => JSON.parse(l))
      .filter((e) => e.message === 'http')
      .at(-1);
    assert.equal(logged.path, '/perfis');
    assert.equal(status, 200);
  });
});

test('HSTS só em homologação e produção (atrás de HTTPS); /api/ambiente mostra a faixa só na homologação', async () => {
  for (const [environment, hsts, faixa] of [
    ['development', null, null],
    ['test', null, null],
    ['homologacao', 'max-age=31536000', 'HOMOLOGAÇÃO'],
    ['production', 'max-age=31536000', null],
  ]) {
    const app = createApp({ logger: createLogger({ sink: () => {} }), environmentInfo: { environment, version: 'v1' } });
    const server = createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ambiente`);
      assert.equal(response.headers.get('strict-transport-security'), hsts, environment);
      const body = await response.json();
      assert.deepEqual([body.ambiente, body.faixa], [environment, faixa], environment);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
});

test('E9.4.1 (DA-83): /api/ambiente avisa a autoaprovação da homologação só quando ela está ligada', async () => {
  for (const [selfApproval, expected] of [
    [true, true],
    [false, undefined],
  ]) {
    const app = createApp({
      logger: createLogger({ sink: () => {} }),
      environmentInfo: { environment: 'homologacao', version: 'v1', selfApproval },
    });
    const server = createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const body = await (await fetch(`http://127.0.0.1:${server.address().port}/api/ambiente`)).json();
      assert.equal(body.autoaprovacao, expected);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
});

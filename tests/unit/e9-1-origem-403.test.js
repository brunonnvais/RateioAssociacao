// E9.1 (Bruno, 17/11/2026): o log do 403 "Origem da requisição não permitida" traz a origem recebida e a esperada — só
// esquema, host e porta (nunca caminho, consulta ou credencial na URL).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuthMiddleware, originDiagnostics } from '../../src/server/http/auth-routes.js';
import { createLogger } from '../../src/server/logger.js';

const fakeRequest = (headers, method = 'POST') => ({
  method,
  get: (name) => headers[name.toLowerCase()],
  headers,
});

test('ORI-001 origem recebida só com esquema, host e porta; esperada = PULSO_PUBLIC_ORIGIN ou o mesmo host', () => {
  assert.deepEqual(
    originDiagnostics(fakeRequest({ origin: 'https://10.100.2.60:8543', host: '10.100.2.52:8543' }), 'https://10.100.2.52:8543'),
    { origemRecebida: 'https://10.100.2.60:8543', origemEsperada: 'https://10.100.2.52:8543' },
  );
  assert.deepEqual(originDiagnostics(fakeRequest({ referer: 'https://pessoa:segredo@exemplo.test:9/tela?x=1#y', host: 'a:1' }), null), {
    origemRecebida: 'https://exemplo.test:9',
    origemEsperada: '(mesmo host: a:1)',
  });
  assert.equal(originDiagnostics(fakeRequest({}), null).origemRecebida, '(ausente)');
  assert.equal(originDiagnostics(fakeRequest({ origin: 'não é url' }), null).origemRecebida, '(inválida)');
  assert.equal(originDiagnostics(fakeRequest({}), null).origemEsperada, '(sem host)');
});

test('ORI-002 o middleware registra o 403 com as duas origens, sem a sessão nem dado pessoal', async () => {
  const lines = [];
  const middleware = createAuthMiddleware({
    service: {},
    sessions: { read: () => null, verify: () => null },
    sessionState: { getSessionState: async () => null, bumpSessionVersion: async () => {} },
    describeUser: async () => null,
    logger: createLogger({ sink: (line) => lines.push(JSON.parse(line)) }),
    publicOrigin: 'https://10.100.2.52:8543',
  });
  const request = fakeRequest({ origin: 'https://10.100.2.61:8543', host: '10.100.2.52:8543' });
  request.cookies = {};
  let status = null;
  const response = {
    locals: { path: '/api/login', correlationId: 'c-1' },
    status(code) {
      status = code;
      return this;
    },
    set() {
      return this;
    },
    setHeader() {},
    type() {
      return this;
    },
    json() {
      return this;
    },
    send() {
      return this;
    },
    end() {},
  };
  await middleware(request, response, () => assert.fail('não pode seguir'));
  assert.equal(status, 403);
  const entry = lines.find((line) => line.message === 'Origem da requisição não permitida.');
  assert.ok(entry, JSON.stringify(lines));
  assert.equal(entry.level, 'warn');
  assert.equal(entry.origemRecebida, 'https://10.100.2.61:8543');
  assert.equal(entry.origemEsperada, 'https://10.100.2.52:8543');
  assert.equal(entry.correlationId, 'c-1');
});

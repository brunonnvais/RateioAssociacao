// Servidor HTTP de teste: app real, sessão real (login próprio), seed do acesso e repositórios em memória, montados como na
// composição (src/server/composition.js). Usuários FICTÍCIOS (<chave>.ficticio) com senha aleatória gerada no teste.
// Opções:
//   queue — portão da FILA de aprovação (como na composição: toda gravação vira pedido, 202). Sem ela, o portão dos testes
//           que aplica direto (só development/test), para exercitar as regras das rotas sem decidir pedidos.
//   gate  — outro portão (ex.: o que recusa tudo).
//   passwordNow — relógio das regras de senha (90 dias, validade da provisória).
//   sessionNow  — relógio das sessões (JWT: validade de 30 min e limite absoluto de 10 h).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/logger.js';
import { createJwtSessions } from '../../src/server/adapters/auth/jwt-sessions.js';
import { hashPassword } from '../../src/server/core/auth/password.js';
import { createAttemptLimiter } from '../../src/server/core/auth/attempt-limiter.js';
import { createAuthenticationService } from '../../src/server/core/auth/authentication-service.js';
import { createCurrentUserReader } from '../../src/server/core/auth/current-user.js';
import { createAccountService } from '../../src/server/core/auth/account-service.js';
import { accessAdminExecutor, createAccessAdminService } from '../../src/server/core/access/access-admin-service.js';
import { createProfileListService } from '../../src/server/core/access/profile-list.js';
import { createProfileHistoryService } from '../../src/server/core/access/profile-history.js';
import { createApprovalService } from '../../src/server/core/approvals/approval-service.js';
import { createApprovalQueueGate } from '../../src/server/core/approvals/approval-queue-gate.js';
import { createApprovalListService } from '../../src/server/core/approvals/approval-list-service.js';
import { createUserAdminService, userAdminExecutor } from '../../src/server/core/users/user-admin-service.js';
import { createMemoryCredentialStore } from '../../src/server/adapters/memory/memory-credential-store.js';
import { createMemoryApprovalStore } from '../../src/server/adapters/memory/memory-approval-store.js';
import { createUserDirectory } from '../../src/server/user-directory.js';
import { createProfileRoutes } from '../../src/server/http/profile-routes.js';
import { createApprovalRoutes } from '../../src/server/http/approval-routes.js';
import { createUserRoutes } from '../../src/server/http/user-routes.js';
import { createAccessWorld, USERS } from './access-world.js';

export async function withAppServer(
  run,
  { queue = false, gate: customGate, passwordNow = () => new Date(), sessionNow = () => new Date() } = {},
) {
  const world = await createAccessWorld();
  const credentials = world.track(createMemoryCredentialStore({ accessStore: world.store, clock: passwordNow }));
  const password = `Senha-${randomBytes(9).toString('base64url')}`;
  const hash = await hashPassword(password);
  for (const [key, user] of Object.entries(USERS)) {
    await credentials.setCredentials(user.id, `${key}.ficticio`, hash);
  }

  const users = createUserDirectory({ accessStore: world.store, credentials });
  const approvals = createApprovalService({
    store: world.track(createMemoryApprovalStore()),
    users,
    authorizer: world.authorizer,
    audit: world.audit,
    transaction: world.transaction,
  });
  const gate = customGate ?? (queue ? createApprovalQueueGate({ approvals }) : world.gate);
  const deps = { authorizer: world.authorizer, gate, audit: world.audit, transaction: world.transaction };
  const adminService = createAccessAdminService({ ...deps, store: world.store, users });
  approvals.registerExecutor('access-profiles', accessAdminExecutor(adminService));
  const accountService = createAccountService({
    credentials,
    clock: passwordNow,
    audit: world.audit,
    transaction: world.transaction,
    limiter: createAttemptLimiter({ maxAttempts: 5 }), // como na composição (revisão da E0, B2)
  });
  const userService = createUserAdminService({
    ...deps,
    accessStore: world.store,
    credentials,
    clock: passwordNow,
    confirmPassword: (identity, typed) => accountService.confirmPassword(identity, typed), // como na composição (E9, 1.1)
  });
  approvals.registerExecutor('users', userAdminExecutor(userService));

  const lines = [];
  const logger = createLogger({ sink: (line) => lines.push(line) });
  const app = createApp({
    logger,
    auth: {
      service: createAuthenticationService({
        credentials,
        accountLimiter: createAttemptLimiter({ maxAttempts: 50 }),
        originLimiter: createAttemptLimiter({ maxAttempts: 100 }),
        clock: passwordNow,
      }),
      sessions: createJwtSessions({ secret: randomBytes(32).toString('hex'), sessionMinutes: 30, maxSessionHours: 10, clock: sessionNow }),
      sessionState: credentials,
      describeUser: createCurrentUserReader({ accessStore: world.store, credentials, authorizer: world.authorizer }),
      accountService,
      passwordClock: passwordNow,
    },
    apiRoutes: [
      createProfileRoutes({
        adminService,
        listService: createProfileListService({ store: world.store, authorizer: world.authorizer }),
        historyService: createProfileHistoryService({
          audit: world.auditStore,
          store: world.store,
          authorizer: world.authorizer,
          currentLoginOf: (userId) => credentials.findLoginByUserId(userId),
        }),
        authorizer: world.authorizer,
        logger,
      }),
      createApprovalRoutes({ approvals, listService: createApprovalListService({ approvals }), logger, authorizer: world.authorizer }),
      createUserRoutes({ userService, authorizer: world.authorizer, logger }),
    ],
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const sessions = new Map();
  const sessionOf = async (key) => {
    if (!sessions.has(key)) {
      const response = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({ login: `${key}.ficticio`, password }),
      });
      assert.equal(response.status, 204, `login de ${key}.ficticio`);
      sessions.set(key, response.headers.getSetCookie()[0].split(';')[0]);
    }

    return sessions.get(key);
  };
  const get = async (path, key, options = {}) =>
    fetch(`${base}${path}`, { ...options, headers: key ? { cookie: await sessionOf(key) } : {} });
  /** Escrita com sessão, mesma origem e JSON (como a tela). */
  const send = async (method, path, key, body, headers = {}) =>
    fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', origin: base, ...(key ? { cookie: await sessionOf(key) } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
  /** Decide um pedido como `key`, na versão atual. */
  const decide = async (key, id, decisao = 'aprovar', motivo = undefined) => {
    const { versao } = await (await get(`/api/aprovacoes/${id}`, key)).json();
    return send('POST', `/api/aprovacoes/${id}/decisao`, key, { decisao, versao, ...(motivo === undefined ? {} : { motivo }) });
  };

  try {
    await run({ get, send, decide, lines, world, base, approvals, credentials, password, userService, adminService });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

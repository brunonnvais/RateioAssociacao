// Usuários e senha sobre HTTP (sessão real, fila de aprovação como na composição, repositórios em memória). E-mails FICTÍCIOS.
// Roteiro: criar pela fila sem o criador aprovar; o usuário nasce SEM senha; outro ADMIN gera a senha provisória (DA-39), que
// aparece uma vez e nunca vai para a trilha nem para o log; 1º acesso com troca obrigatória; 90 dias; validade de 24 h;
// inativar derruba a sessão.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withAppServer } from '../helpers/app-http.js';
import { USERS } from '../helpers/access-world.js';

/** Sessão de qualquer login (ex.: um usuário criado no teste). */
async function loginAs(base, login, password) {
  const response = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ login, password }),
  });
  return {
    status: response.status,
    cookie: response.headers.getSetCookie()[0]?.split(';')[0] ?? null,
    body: response.status === 204 ? null : await response.json(),
  };
}

const call = (base, cookie, method, path, body) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** Cria o usuário pela API (admin pede, admin2 aprova) e devolve o id e o pedido. */
async function createUser({ get, send, decide }, email, profileCode = 'OPERADOR') {
  const profiles = (await (await get('/api/usuarios/perfis', 'admin')).json()).itens;
  const sent = await send('POST', '/api/usuarios', 'admin', { email, perfis: [profiles.find((p) => p.codigo === profileCode).id] });
  assert.equal(sent.status, 202);
  const { aprovacao } = await sent.json();
  assert.equal((await decide('admin2', aprovacao)).status, 200);
  const id = (await (await get(`/api/usuarios?busca=${encodeURIComponent(email)}`, 'admin')).json()).itens[0].id;
  return { email, id, aprovacao };
}

/** Cria o usuário e gera a senha provisória (admin2). */
async function createUserWithTemporary(ctx, email, profileCode) {
  const user = await createUser(ctx, email, profileCode);
  const issued = await ctx.send('POST', `/api/usuarios/${user.id}/senha-provisoria`, 'admin2');
  assert.equal(issued.status, 200);
  return { ...user, temporary: (await issued.json()).senhaProvisoria };
}

/** Relógio das regras de senha que o teste avança. */
function movableClock() {
  let offsetMs = 0;
  return {
    now: () => new Date(Date.now() + offsetMs),
    advanceHours: (hours) => {
      offsetMs += hours * 3_600_000;
    },
  };
}

test('USR-TC-040 criar usuário: 202; quem criou não aprova (403); outro ADMIN aprova; nasce sem senha e não entra', async () => {
  await withAppServer(
    async ({ base, get, send, decide }) => {
      const profiles = (await (await get('/api/usuarios/perfis', 'admin')).json()).itens;
      assert.deepEqual(
        profiles.map((p) => p.codigo),
        ['ADMIN', 'APROVADOR', 'DIRETORIA', 'FINANCEIRO', 'OPERADOR'],
      );
      for (const key of ['operador', 'aprovador', 'financeiro', 'diretoria']) {
        assert.equal((await get('/api/usuarios/perfis', key)).status, 403, key); // só o ADMIN cria
        assert.equal((await send('POST', '/api/usuarios', key, { email: 'x@empresa.example', perfis: [] })).status, 403, key);
      }

      const sent = await send('POST', '/api/usuarios', 'admin', {
        email: 'Nova@Empresa.Example',
        perfis: [profiles.find((p) => p.codigo === 'FINANCEIRO').id],
      });
      assert.equal(sent.status, 202);
      const { aprovacao } = await sent.json();
      assert.equal((await (await get('/api/usuarios?busca=nova', 'admin')).json()).total, 0); // nada criado antes da aprovação
      const self = await decide('admin', aprovacao);
      assert.equal(self.status, 403);
      assert.equal((await self.json()).error, 'Quem gerou o pedido não pode aprová-lo.');
      assert.equal((await decide('admin2', aprovacao)).status, 200);
      const list = await (await get('/api/usuarios?busca=nova', 'admin')).json();
      assert.deepEqual(
        list.itens.map((item) => [item.email, item.perfis, item.senha, item.situacao]),
        [['nova@empresa.example', 'FINANCEIRO', 'sem-senha', 'ativo']],
      );
      const detail = await (await get(`/api/usuarios/${list.itens[0].id}`, 'admin')).json();
      assert.deepEqual(Object.keys(detail).sort(), ['ativo', 'email', 'id', 'perfis', 'podeEditar', 'podeGerarSenha', 'senha']);
      assert.deepEqual([detail.senha, detail.podeEditar, detail.podeGerarSenha], ['sem-senha', true, true]);
      // Sem senha, ninguém entra (nem com senha vazia).
      for (const password of ['', 'Qualquer-Senha-2026!']) {
        assert.equal((await loginAs(base, 'nova@empresa.example', password)).status, 401);
      }
    },
    { queue: true },
  );
});

test('USR-TC-041 criar usuário: e-mail inválido, e-mail repetido e perfil ausente recusados (400), todos os erros juntos', async () => {
  await withAppServer(
    async ({ get, send }) => {
      const profiles = (await (await get('/api/usuarios/perfis', 'admin')).json()).itens;
      const both = await send('POST', '/api/usuarios', 'admin', { email: 'sem arroba', perfis: [] });
      assert.equal(both.status, 400);
      assert.deepEqual(
        (await both.json()).erros.map((item) => item.campo),
        ['email', 'perfis'],
      );
      const taken = await send('POST', '/api/usuarios', 'admin', { email: 'ADMIN2.ficticio', perfis: [profiles[0].id] });
      assert.equal((await taken.json()).codigo, 'invalid-email'); // o login fictício não é e-mail
      const extra = await send('POST', '/api/usuarios', 'admin', { email: 'a@b.example', perfis: [profiles[0].id], senha: 'x' });
      assert.deepEqual([extra.status, (await extra.json()).campo], [400, 'senha']); // a senha nunca vem do cadastro
      const unknown = await send('POST', '/api/usuarios', 'admin', { email: 'a@b.example', perfis: ['perfil-inexistente'] });
      assert.equal((await unknown.json()).codigo, 'invalid-profiles');
      const text = await send('POST', '/api/usuarios', 'admin', 'x', { 'content-type': 'text/plain' });
      assert.equal(text.status, 415);
    },
    { queue: true },
  );
});

test('USR-TC-042 e-mail repetido: com pedido pendente (409) e depois de criado (400 duplicate-login)', async () => {
  await withAppServer(
    async (ctx) => {
      const { get, send } = ctx;
      const profiles = (await (await get('/api/usuarios/perfis', 'admin')).json()).itens;
      const body = { email: 'repetido@empresa.example', perfis: [profiles[0].id] };
      const sent = await send('POST', '/api/usuarios', 'admin', body);
      assert.equal(sent.status, 202);
      const { aprovacao } = await sent.json();
      const pending = await send('POST', '/api/usuarios', 'admin2', { ...body, email: 'REPETIDO@empresa.example' });
      const pendingBody = await pending.json();
      assert.deepEqual([pending.status, pendingBody.codigo, pendingBody.aprovacao], [409, 'pendente', aprovacao]); // uma por registro
      assert.equal((await ctx.decide('admin2', aprovacao)).status, 200);
      const duplicate = await send('POST', '/api/usuarios', 'admin', body);
      assert.deepEqual([duplicate.status, (await duplicate.json()).codigo], [400, 'duplicate-login']);
    },
    { queue: true },
  );
});

test('USR-TC-043 DA-39 senha provisória: outro ADMIN gera; aparece uma vez (só na resposta); vale 24 h; nunca na trilha nem no log', async () => {
  const clock = movableClock();
  await withAppServer(
    async (ctx) => {
      const { base, get, send, world, lines } = ctx;
      const user = await createUser(ctx, 'provisoria@empresa.example');
      // Só quem edita usuários gera; o próprio usuário fictício operador não.
      assert.equal((await send('POST', `/api/usuarios/${user.id}/senha-provisoria`, 'operador')).status, 403);
      const before = clock.now().getTime();
      const issued = await send('POST', `/api/usuarios/${user.id}/senha-provisoria`, 'admin');
      assert.equal(issued.status, 200);
      const body = await issued.json();
      assert.deepEqual(Object.keys(body).sort(), ['email', 'senhaProvisoria', 'validade']);
      assert.equal(body.email, 'provisoria@empresa.example');
      assert.equal(body.senhaProvisoria.length, 16);
      const validity = new Date(body.validade).getTime() - before;
      assert.ok(validity >= 24 * 3_600_000 && validity < 24 * 3_600_000 + 60_000, 'validade de 24 h');
      // Uma vez: o detalhe e a lista mostram só a situação, nunca a senha.
      const detail = await get(`/api/usuarios/${user.id}`, 'admin');
      const detailText = await detail.text();
      assert.equal(JSON.parse(detailText).senha, 'provisoria');
      assert.ok(!detailText.includes(body.senhaProvisoria));
      assert.ok(!(await (await get('/api/usuarios', 'admin')).text()).includes(body.senhaProvisoria));
      // Trilha: quem gerou, a exceção à dupla checagem e a validade; nunca a senha nem o hash.
      const trail = (await world.auditStore.list({ entityType: 'user', entityId: user.id })).filter(
        (entry) => entry.context.origin === 'issue-temporary-password',
      );
      assert.equal(trail.length, 1);
      assert.deepEqual(
        [trail[0].context.actorLogin, trail[0].context.exception, trail[0].after.passwordState],
        ['admin.ficticio', 'DA-39', 'temporary'],
      );
      assert.ok(!JSON.stringify(trail[0]).includes(body.senhaProvisoria));
      assert.ok(!/scrypt\$/.test(JSON.stringify(await world.auditStore.list({}))));
      assert.ok(!lines.join('\n').includes(body.senhaProvisoria));
      // Sem fila: nenhum pedido novo para a senha.
      assert.equal((await (await get('/api/aprovacoes/decidir', 'admin2')).json()).total, 0);
      // A provisória entra e exige a troca.
      const session = await loginAs(base, user.email, body.senhaProvisoria);
      assert.equal(session.status, 204);
      assert.equal((await (await call(base, session.cookie, 'GET', '/api/usuarios/me')).json()).trocaDeSenha, 'provisoria');
    },
    { queue: true, passwordNow: clock.now },
  );
});

test('USR-TC-044 DA-39: ninguém gera para si mesmo; usuário inativo ou inexistente recusado; nova provisória derruba a anterior e a sessão', async () => {
  await withAppServer(
    async (ctx) => {
      const { base, get, send, decide } = ctx;
      const self = await send('POST', `/api/usuarios/${USERS.admin.id}/senha-provisoria`, 'admin');
      assert.deepEqual([self.status, (await self.json()).codigo], [400, 'self-issue']);
      const selfDetail = await (await get(`/api/usuarios/${USERS.admin.id}`, 'admin')).json();
      assert.equal(selfDetail.podeGerarSenha, false); // o botão nem aparece para si mesmo
      assert.equal((await send('POST', '/api/usuarios/nao-existe/senha-provisoria', 'admin')).status, 404);

      const user = await createUserWithTemporary(ctx, 'trocada@empresa.example');
      const first = await loginAs(base, user.email, user.temporary);
      assert.equal(first.status, 204);
      const again = await send('POST', `/api/usuarios/${user.id}/senha-provisoria`, 'admin');
      const fresh = (await again.json()).senhaProvisoria;
      assert.notEqual(fresh, user.temporary);
      assert.equal((await call(base, first.cookie, 'GET', '/api/usuarios/me')).status, 401); // a sessão com a anterior caiu
      assert.equal((await loginAs(base, user.email, user.temporary)).status, 401); // a anterior deixou de valer
      assert.equal((await loginAs(base, user.email, fresh)).status, 204);

      // Inativo: precisa reativar antes de gerar.
      const off = await send('PUT', `/api/usuarios/${user.id}/situacao`, 'admin', { ativo: false });
      assert.equal(off.status, 202);
      assert.equal((await decide('admin2', (await off.json()).aprovacao)).status, 200);
      const inactive = await send('POST', `/api/usuarios/${user.id}/senha-provisoria`, 'admin');
      assert.deepEqual([inactive.status, (await inactive.json()).codigo], [400, 'inactive-user']);
      assert.equal((await (await get(`/api/usuarios/${user.id}`, 'admin')).json()).podeGerarSenha, false);
    },
    { queue: true },
  );
});

test('USR-TC-045 1º acesso: só /me, /api/senha e sair passam (403 troca-de-senha); a troca exige política e libera a navegação', async () => {
  await withAppServer(
    async (ctx) => {
      const { base } = ctx;
      const user = await createUserWithTemporary(ctx, 'primeiro@empresa.example', 'ADMIN');
      const { status, cookie } = await loginAs(base, user.email, user.temporary);
      assert.equal(status, 204);
      const me = await (await call(base, cookie, 'GET', '/api/usuarios/me')).json();
      assert.equal(me.trocaDeSenha, 'provisoria');
      for (const path of ['/api/usuarios', '/api/perfis', '/api/aprovacoes/decidir']) {
        const blocked = await call(base, cookie, 'GET', path);
        assert.equal(blocked.status, 403, path);
        assert.deepEqual(await blocked.json(), {
          error: 'Troque a sua senha para continuar.',
          codigo: 'troca-de-senha',
          motivo: 'provisoria',
        });
      }

      const weak = await call(base, cookie, 'POST', '/api/senha', { senhaAtual: user.temporary, novaSenha: 'curta' });
      assert.equal(weak.status, 400);
      assert.ok((await weak.json()).erros.length >= 2);
      const withLogin = await call(base, cookie, 'POST', '/api/senha', { senhaAtual: user.temporary, novaSenha: 'Primeiro-Acesso-26!' });
      assert.equal(withLogin.status, 400); // não pode conter a parte do e-mail antes do @
      const wrong = await call(base, cookie, 'POST', '/api/senha', { senhaAtual: 'errada', novaSenha: 'Minha-Senha-Nova-26!' });
      assert.deepEqual([wrong.status, (await wrong.json()).campo], [400, 'senhaAtual']);
      const changed = await call(base, cookie, 'POST', '/api/senha', { senhaAtual: user.temporary, novaSenha: 'Minha-Senha-Nova-26!' });
      assert.equal(changed.status, 204);
      const fresh = changed.headers.getSetCookie()[0].split(';')[0];
      assert.equal((await call(base, cookie, 'GET', '/api/usuarios/me')).status, 401); // a sessão antiga caiu
      assert.equal((await (await call(base, fresh, 'GET', '/api/usuarios/me')).json()).trocaDeSenha, null);
      assert.equal((await call(base, fresh, 'GET', '/api/usuarios')).status, 200);
      assert.equal((await loginAs(base, user.email, user.temporary)).status, 401); // a provisória não vale mais
      assert.equal((await (await ctx.get(`/api/usuarios/${user.id}`, 'admin')).json()).senha, 'definitiva');
    },
    { queue: true },
  );
});

test('USR-TC-046 provisória vencida (24 h): a senha certa responde "provisoria-vencida"; a errada continua genérica', async () => {
  const clock = movableClock();
  await withAppServer(
    async (ctx) => {
      const { base } = ctx;
      const user = await createUserWithTemporary(ctx, 'vencida@empresa.example');
      clock.advanceHours(25);
      const expired = await loginAs(base, user.email, user.temporary);
      assert.equal(expired.status, 401);
      assert.equal(expired.body.codigo, 'provisoria-vencida');
      const wrong = await loginAs(base, user.email, 'Outra-Senha-2026!');
      assert.deepEqual([wrong.status, wrong.body], [401, { error: 'Usuário ou senha inválidos.' }]);
      // Outro ADMIN gera uma nova, que vale.
      const again = await ctx.send('POST', `/api/usuarios/${user.id}/senha-provisoria`, 'admin');
      assert.equal((await loginAs(base, user.email, (await again.json()).senhaProvisoria)).status, 204);
    },
    { queue: true, passwordNow: clock.now },
  );
});

test('USR-TC-047 90 dias (L7): a sessão passa a exigir a troca; a nova senha não repete a atual', async () => {
  const clock = movableClock();
  await withAppServer(
    async (ctx) => {
      const { base } = ctx;
      const user = await createUserWithTemporary(ctx, 'noventa@empresa.example');
      const first = await loginAs(base, user.email, user.temporary);
      const changed = await call(base, first.cookie, 'POST', '/api/senha', {
        senhaAtual: user.temporary,
        novaSenha: 'Senha-Definitiva-26!',
      });
      assert.equal(changed.status, 204);
      const cookie = changed.headers.getSetCookie()[0].split(';')[0];
      assert.equal((await call(base, cookie, 'GET', '/api/aprovacoes/minhas')).status, 200);
      clock.advanceHours(91 * 24);
      const blocked = await call(base, cookie, 'GET', '/api/aprovacoes/minhas');
      assert.equal(blocked.status, 403);
      assert.equal((await blocked.json()).motivo, 'expirada');
      const same = await call(base, cookie, 'POST', '/api/senha', {
        senhaAtual: 'Senha-Definitiva-26!',
        novaSenha: 'Senha-Definitiva-26!',
      });
      assert.deepEqual([same.status, (await same.json()).codigo], [400, 'reused-password']);
      const renewed = await call(base, cookie, 'POST', '/api/senha', {
        senhaAtual: 'Senha-Definitiva-26!',
        novaSenha: 'Outra-Definitiva-26!',
      });
      assert.equal(renewed.status, 204);
      const fresh = renewed.headers.getSetCookie()[0].split(';')[0];
      assert.equal((await call(base, fresh, 'GET', '/api/aprovacoes/minhas')).status, 200);
    },
    { queue: true, passwordNow: clock.now },
  );
});

test('USR-TC-048 inativar: vira pedido; aprovado, a sessão do usuário cai na próxima requisição; ninguém inativa a si mesmo', async () => {
  await withAppServer(
    async ({ base, get, send, decide, password }) => {
      const { cookie } = await loginAs(base, 'financeiro.ficticio', password);
      const self = await send('PUT', `/api/usuarios/${USERS.admin.id}/situacao`, 'admin', { ativo: false });
      assert.deepEqual([self.status, (await self.json()).codigo], [400, 'self-deactivate']);
      const invalid = await send('PUT', `/api/usuarios/${USERS.financeiro.id}/situacao`, 'admin', { ativo: 'nao' });
      assert.deepEqual([invalid.status, (await invalid.json()).campo], [400, 'ativo']);
      const off = await send('PUT', `/api/usuarios/${USERS.financeiro.id}/situacao`, 'admin', { ativo: false });
      assert.equal(off.status, 202);
      assert.equal((await call(base, cookie, 'GET', '/api/usuarios/me')).status, 200); // ainda não aprovado
      assert.equal((await decide('admin2', (await off.json()).aprovacao)).status, 200);
      assert.equal((await call(base, cookie, 'GET', '/api/usuarios/me')).status, 401);
      assert.equal((await loginAs(base, 'financeiro.ficticio', password)).status, 401);
      const detail = await (await get(`/api/usuarios/${USERS.financeiro.id}`, 'admin')).json();
      assert.equal(detail.ativo, false);
      // Sem mudança: 200 semMudanca, sem pedido.
      const same = await send('PUT', `/api/usuarios/${USERS.financeiro.id}/situacao`, 'admin', { ativo: false });
      assert.deepEqual([same.status, (await same.json()).semMudanca], [200, true]);
    },
    { queue: true },
  );
});

test('USR-TC-049 lista e detalhe só para quem vê usuários; /api/usuarios/me continua do login', async () => {
  await withAppServer(async ({ get }) => {
    for (const key of ['operador', 'aprovador', 'financeiro', 'diretoria']) {
      assert.equal((await get('/api/usuarios', key)).status, 403, key);
      assert.equal((await get(`/api/usuarios/${USERS.admin.id}`, key)).status, 403, key);
      assert.equal((await get('/api/usuarios/me', key)).status, 200, key);
    }

    assert.equal((await get('/api/usuarios')).status, 401);
    const list = await (await get('/api/usuarios', 'admin')).json();
    assert.equal(list.total, 6);
    assert.equal(list.podeCriar, true);
    assert.equal(list.podeExportar, false);
    assert.equal((await get('/api/usuarios/nao-existe', 'admin')).status, 404);
  });
});

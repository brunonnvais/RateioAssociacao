// Fila de aprovação sobre HTTP (sessão real, seed do acesso, repositórios em memória, portão da FILA como na composição).
// Dados FICTÍCIOS. Roteiro: pendente sem mudar o dado, quem gerou não aprova (nem pela API), uma pendência por registro,
// aprovar aplica e registra os dois (quem pediu e quem aprovou), reprovar exige motivo, quem não tem relação recebe 404.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withAppServer } from '../helpers/app-http.js';
import { USERS } from '../helpers/access-world.js';

const profileIdByCode = async (get, code) =>
  (await (await get(`/api/perfis?busca=${code}`, 'admin')).json()).itens.find((item) => item.codigo === code).id;

/** O admin pede para incluir o operador no perfil APROVADOR; devolve o pedido e o perfil. */
async function requestMembership({ get, send }) {
  const profileId = await profileIdByCode(get, 'APROVADOR');
  const sent = await send('PUT', `/api/perfis/${profileId}/pessoas`, 'admin', { usuario: USERS.operador.id, incluir: true });
  assert.equal(sent.status, 202);
  return { profileId, ...(await sent.json()) };
}

test('APR-TC-040 pedido 202 sem mudar o dado; segundo pedido 409; quem gerou 403; outro ADMIN aprova e o histórico mostra os dois', async () => {
  await withAppServer(
    async (ctx) => {
      const { get, send, decide, world } = ctx;
      const pending = await requestMembership(ctx);
      assert.deepEqual(
        [pending.pendente, pending.mensagem],
        [true, 'Alteração enviada para aprovação. O cadastro só muda depois de aprovada.'],
      );
      assert.equal((await world.store.getUser(USERS.operador.id)).profileIds.includes(pending.profileId), false);

      const second = await send('PUT', `/api/perfis/${pending.profileId}/pessoas`, 'admin2', { usuario: USERS.operador.id, incluir: true });
      assert.equal(second.status, 409);
      assert.deepEqual((({ codigo, aprovacao }) => ({ codigo, aprovacao }))(await second.json()), {
        codigo: 'pendente',
        aprovacao: pending.aprovacao,
      });

      const own = await (await get(`/api/aprovacoes/${pending.aprovacao}`, 'admin')).json();
      assert.deepEqual([own.podeDecidir, own.souSolicitante, own.situacao], [false, true, 'pendente']);
      const forbidden = await send('POST', `/api/aprovacoes/${pending.aprovacao}/decisao`, 'admin', { decisao: 'aprovar', versao: 1 });
      assert.equal(forbidden.status, 403);
      assert.equal((await (await get('/api/aprovacoes/decidir', 'admin')).json()).total, 0); // nunca na lista de quem gerou

      const forAdmin2 = await (await get('/api/aprovacoes/decidir', 'admin2')).json();
      assert.equal(forAdmin2.total, 1);
      assert.deepEqual(
        [forAdmin2.itens[0].oque, forAdmin2.itens[0].operacao, forAdmin2.itens[0].solicitante, forAdmin2.itens[0].situacao],
        ['Incluir operador.ficticio no perfil APROVADOR', 'Inclusão no perfil', 'admin.ficticio', 'pendente'],
      );
      const view = await (await get(`/api/aprovacoes/${pending.aprovacao}`, 'admin2')).json();
      assert.deepEqual(view.mudancas, [{ campo: 'Pessoa', antes: '—', depois: 'operador.ficticio' }]);
      assert.deepEqual(
        view.etapas.map((etapa) => [etapa.aprovador, etapa.decisao]),
        [['Aprovação de acesso', 'Pendente']],
      );
      assert.deepEqual([view.podeDecidir, view.souSolicitante, view.versao], [true, false, 1]);

      const approved = await decide('admin2', pending.aprovacao);
      assert.equal(approved.status, 200);
      const after = await approved.json();
      assert.deepEqual([after.situacao, after.podeDecidir, after.registro], ['aprovada', false, pending.profileId]);
      assert.deepEqual(
        after.eventos.map((event) => [event.oQue, event.por]),
        [['Aprovou (Aprovação de acesso)', 'admin2.ficticio']],
      );
      assert.equal((await world.store.getUser(USERS.operador.id)).profileIds.includes(pending.profileId), true);
      const history = await (await get(`/api/perfis/${pending.profileId}/historico`, 'admin')).json();
      assert.deepEqual(
        [history.itens[0].operacao, history.itens[0].quem, history.itens[0].aprovadoPor, history.itens[0].aplicadaDireto],
        ['Pessoa incluída', 'admin.ficticio', 'admin2.ficticio', false],
      );
      const mine = await (await get('/api/aprovacoes/minhas', 'admin')).json();
      assert.deepEqual([mine.total, mine.itens[0].situacao], [1, 'aprovada']);
      // Já decidido: não se decide de novo.
      const again = await send('POST', `/api/aprovacoes/${pending.aprovacao}/decisao`, 'admin2', { decisao: 'aprovar', versao: 2 });
      assert.deepEqual([again.status, (await again.json()).codigo], [400, 'already-decided']);
    },
    { queue: true },
  );
});

test('APR-TC-041 reprovar exige motivo (400) e não muda nada; quem não tem relação com o pedido recebe 404', async () => {
  await withAppServer(
    async (ctx) => {
      const { get, send, decide, world } = ctx;
      const { aprovacao, profileId } = await requestMembership(ctx);
      for (const key of ['operador', 'aprovador', 'financeiro', 'diretoria']) {
        assert.equal((await get(`/api/aprovacoes/${aprovacao}`, key)).status, 404, key);
        assert.equal((await send('POST', `/api/aprovacoes/${aprovacao}/decisao`, key, { decisao: 'aprovar', versao: 1 })).status, 404, key);
        assert.equal((await (await get('/api/aprovacoes/decidir', key)).json()).total, 0, key);
      }

      const noReason = await decide('admin2', aprovacao, 'reprovar');
      assert.equal(noReason.status, 400);
      assert.equal((await noReason.json()).campo, 'motivo');
      const tooLong = await decide('admin2', aprovacao, 'reprovar', 'x'.repeat(501));
      assert.deepEqual([tooLong.status, (await tooLong.json()).codigo], [400, 'too-long']);
      const rejected = await (await decide('admin2', aprovacao, 'reprovar', 'Operador não aprova pedidos')).json();
      assert.deepEqual([rejected.situacao, rejected.motivo], ['reprovada', 'Operador não aprova pedidos']);
      assert.deepEqual(
        rejected.etapas.map((etapa) => [etapa.decisao, etapa.por]),
        [['Reprovada', 'admin2.ficticio']],
      );
      assert.equal((await world.store.getUser(USERS.operador.id)).profileIds.includes(profileId), false);
      // Reprovado, o registro fica livre para um pedido novo.
      assert.equal(
        (await send('PUT', `/api/perfis/${profileId}/pessoas`, 'admin', { usuario: USERS.operador.id, incluir: true })).status,
        202,
      );
    },
    { queue: true },
  );
});

test('APR-TC-042 decisão: corpo validado (decisão, versão, campos, JSON); versão velha é recusada; pedido inexistente 404', async () => {
  await withAppServer(
    async (ctx) => {
      const { send } = ctx;
      const { aprovacao } = await requestMembership(ctx);
      const path = `/api/aprovacoes/${aprovacao}/decisao`;
      const cases = [
        [{ decisao: 'talvez', versao: 1 }, 'decisao'],
        [{ decisao: 'aprovar' }, 'versao'],
        [{ decisao: 'aprovar', versao: 0 }, 'versao'],
        [{ decisao: 'aprovar', versao: 1, extra: true }, 'extra'],
      ];
      for (const [body, campo] of cases) {
        const response = await send('POST', path, 'admin2', body);
        assert.deepEqual([response.status, (await response.json()).campo], [400, campo], JSON.stringify(body));
      }

      const stale = await send('POST', path, 'admin2', { decisao: 'aprovar', versao: 7 });
      assert.deepEqual([stale.status, (await stale.json()).codigo], [400, 'stale-request']);
      assert.equal((await send('POST', path, 'admin2', 'x', { 'content-type': 'text/plain' })).status, 415);
      assert.equal((await send('POST', '/api/aprovacoes/nao-existe/decisao', 'admin2', { decisao: 'aprovar', versao: 1 })).status, 404);
      assert.equal((await ctx.get('/api/aprovacoes/nao-existe', 'admin2')).status, 404);
      assert.equal((await ctx.get(`/api/aprovacoes/${aprovacao}`)).status, 401);
    },
    { queue: true },
  );
});

test('APR-TC-043 listas e CSV: "decidir" e "minhas" no grid; exportar respeita a lista; lista desconhecida não existe', async () => {
  await withAppServer(
    async (ctx) => {
      const { get } = ctx;
      await requestMembership(ctx);
      const mine = await get('/api/aprovacoes/minhas/exportar.csv', 'admin');
      assert.equal(mine.status, 200);
      assert.match(mine.headers.get('content-disposition'), /^attachment; filename="rateio-aprovacoes-minhas-\d{4}-\d{2}-\d{2}\.csv"$/);
      const lines = Buffer.from(await mine.arrayBuffer())
        .subarray(3)
        .toString('utf8')
        .split('\r\n');
      assert.equal(lines[0], 'O quê;Operação;Pedido por;Pedido em;Aprovação;Situação');
      assert.match(lines[1], /^Incluir operador\.ficticio no perfil APROVADOR;Inclusão no perfil;admin\.ficticio;/);
      assert.equal(lines.length, 3);
      const empty = await get('/api/aprovacoes/decidir/exportar.csv', 'admin');
      assert.equal(
        Buffer.from(await empty.arrayBuffer())
          .subarray(3)
          .toString('utf8')
          .split('\r\n').length,
        2,
      ); // só o cabeçalho
      const grid = await (await get('/api/aprovacoes/decidir', 'admin2')).json();
      assert.deepEqual(
        grid.colunas.map((coluna) => coluna.chave),
        ['oque', 'operacao', 'solicitante', 'pedidoem', 'aprovacao', 'situacao'],
      );
      assert.equal(grid.podeExportar, true);
      assert.equal((await get('/api/aprovacoes/outra', 'admin')).status, 404);
    },
    { queue: true },
  );
});

test('APR-TC-044 quem decide é a permissão "Aprovações de acesso × aprovar" (dado), nunca o nome do perfil', async () => {
  await withAppServer(
    async (ctx) => {
      const { get, decide, world } = ctx;
      const { aprovacao } = await requestMembership(ctx);
      assert.equal((await get(`/api/aprovacoes/${aprovacao}`, 'diretoria')).status, 404);
      await world.store.addGrant({ profileId: world.profileIds.get('DIRETORIA'), module: 'approvals-access', action: 'approve' });
      const view = await (await get(`/api/aprovacoes/${aprovacao}`, 'diretoria')).json();
      assert.equal(view.podeDecidir, true);
      assert.equal((await decide('diretoria', aprovacao)).status, 200);
    },
    { queue: true },
  );
});

// API de perfis de acesso sobre HTTP (sessão real, seed do acesso, repositórios em memória). Dados SINTÉTICOS.
// Só quem administra perfis (no seed: ADMIN) vê e altera; os demais recebem 403. Sem `queue`, o portão dos testes aplica
// direto (só development/test) para exercitar as regras; com `queue`, como na composição, toda gravação vira pedido (202).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalRequiredGate } from '../../src/server/core/audit/change-gate.js';
import { withAppServer } from '../helpers/app-http.js';
import { USERS } from '../helpers/access-world.js';

const OTHERS = ['operador', 'aprovador', 'financeiro', 'diretoria'];

const profileIdByCode = async (get, code) =>
  (await (await get(`/api/perfis?busca=${code}`, 'admin')).json()).itens.find((item) => item.codigo === code).id;

/** Permissões marcadas no detalhe do perfil, no formato da API. */
const granted = (detail) =>
  detail.matriz.flatMap((entry) => entry.acoes.filter((item) => item.concedida).map((item) => ({ modulo: entry.modulo, acao: item.acao })));

test('PERFIS-TC-040 os 5 perfis: só o ADMIN vê e altera perfis; os demais recebem 403 (inclusive com corpo inválido)', async () => {
  await withAppServer(async ({ get, send }) => {
    assert.equal((await get('/api/perfis', 'admin')).status, 200);
    const operadorId = await profileIdByCode(get, 'OPERADOR');
    for (const key of OTHERS) {
      assert.equal((await get('/api/perfis', key)).status, 403, key);
      assert.equal((await get(`/api/perfis/${operadorId}`, key)).status, 403, key);
      assert.equal((await send('POST', '/api/perfis', key, {})).status, 403, key);
      assert.equal((await send('PUT', `/api/perfis/${operadorId}/situacao`, key, {})).status, 403, key);
      assert.equal(
        (await send('PUT', `/api/perfis/${operadorId}/permissoes`, key, 'x', { 'content-type': 'text/plain' })).status,
        403,
        key,
      );
      const me = await (await get('/api/usuarios/me', key)).json();
      assert.equal(me.permissions.includes('access-profiles:view'), false, key); // sem o item de menu
    }

    assert.equal((await get('/api/perfis')).status, 401);
  });
});

test('PERFIS-TC-041 lista no grid: 5 perfis oficiais, busca e filtro por tipo; o ADMIN pode exportar e criar', async () => {
  await withAppServer(async ({ get }) => {
    const body = await (await get('/api/perfis', 'admin')).json();
    assert.deepEqual(
      body.itens.map((item) => item.codigo),
      ['ADMIN', 'APROVADOR', 'DIRETORIA', 'FINANCEIRO', 'OPERADOR'],
    );
    assert.deepEqual([body.total, body.podeExportar, body.podeCriar], [5, true, true]);
    assert.equal(body.itens[0].tipo, 'oficial');
    assert.equal((await (await get('/api/perfis?busca=facilities', 'admin')).json()).total, 1);
    assert.equal((await (await get('/api/perfis?filtro.tipo=criado', 'admin')).json()).total, 0);
  });
});

test('PERFIS-TC-042 novo perfil: todos os erros de uma vez; nome único sem maiúsculas/espaços; detalhe com a matriz vazia', async () => {
  await withAppServer(async ({ send }) => {
    const empty = await send('POST', '/api/perfis', 'admin', { codigo: '', nome: '' });
    assert.equal(empty.status, 400);
    assert.deepEqual((await empty.json()).erros, [
      { campo: 'codigo', mensagem: 'Informe o código do perfil.' },
      { campo: 'nome', mensagem: 'Informe o nome do perfil.' },
    ]);
    const duplicate = await send('POST', '/api/perfis', 'admin', { codigo: 'OUTRO', nome: '  ADMINISTRADOR ' });
    assert.deepEqual((await duplicate.json()).erros, [{ campo: 'nome', mensagem: 'Já existe um perfil com este nome.' }]);
    const unknown = await send('POST', '/api/perfis', 'admin', { codigo: 'X1', nome: 'X', extra: 1 });
    assert.deepEqual([unknown.status, (await unknown.json()).campo], [400, 'extra']);
    const created = await send('POST', '/api/perfis', 'admin', { codigo: 'auditoria', nome: 'Auditoria interna' });
    assert.equal(created.status, 201);
    const body = await created.json();
    assert.deepEqual([body.codigo, body.ativo, body.oficial, body.podeInativar], ['AUDITORIA', true, false, true]);
    // Matriz do catálogo: acesso e trilha (E0); cadastros, parâmetros, competência, ajustes e as aprovações da E1; cadastros do G3 (E2).
    assert.deepEqual(
      body.matriz.map((entry) => [entry.modulo, entry.acoes.map((item) => item.acao)]),
      [
        ['access-profiles', ['view', 'create', 'edit', 'export']],
        ['users', ['view', 'create', 'edit']],
        ['audit', ['view']],
        ['approvals-access', ['approve']],
        ['clients', ['view', 'create', 'edit', 'export']],
        ['client-contacts', ['view', 'edit']],
        ['parameters', ['view', 'edit']],
        ['competences', ['view', 'edit']],
        ['adjustments', ['view', 'create']],
        ['g3-setup', ['view', 'edit']],
        ['g3', ['view', 'edit']],
        ['g1g2-setup', ['view', 'edit']],
        ['g1g2', ['view', 'edit']],
        ['abl-setup', ['view', 'edit']],
        ['abl', ['view', 'edit']],
        ['gerador', ['view', 'edit']],
        ['lixo', ['view', 'edit']],
        ['demonstrativos', ['view', 'edit']],
        ['projetos', ['view', 'create', 'edit']],
        ['approvals-registry', ['approve']],
        ['approvals-parameters', ['approve']],
        ['approvals-competence', ['approve']],
        ['approvals-emission', ['approve']],
      ],
    );
    assert.ok(body.matriz.flatMap((entry) => entry.acoes).every((item) => item.concedida === false));
  });
});

test('PERFIS-TC-043 efeito imediato: dar "Usuários × ver" à DIRETORIA libera a lista na mesma sessão; retirar → 403 sem novo login', async () => {
  await withAppServer(async ({ get, send }) => {
    assert.equal((await get('/api/usuarios', 'diretoria')).status, 403); // sessão da diretoria aberta
    const diretoriaId = await profileIdByCode(get, 'DIRETORIA');
    const detail = await (await get(`/api/perfis/${diretoriaId}`, 'admin')).json();
    assert.deepEqual(granted(detail), [
      { modulo: 'audit', acao: 'view' },
      { modulo: 'clients', acao: 'view' },
      { modulo: 'parameters', acao: 'view' },
      { modulo: 'competences', acao: 'view' },
      { modulo: 'adjustments', acao: 'view' },
      { modulo: 'g3-setup', acao: 'view' },
      { modulo: 'g3', acao: 'view' },
      { modulo: 'g1g2-setup', acao: 'view' },
      { modulo: 'g1g2', acao: 'view' },
      { modulo: 'abl-setup', acao: 'view' },
      { modulo: 'abl', acao: 'view' },
      { modulo: 'gerador', acao: 'view' },
      { modulo: 'lixo', acao: 'view' },
      { modulo: 'demonstrativos', acao: 'view' },
    ]);
    const withUsers = [...granted(detail), { modulo: 'users', acao: 'view' }];
    const added = await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', { permissoes: withUsers, versao: 1 });
    assert.equal(added.status, 200);
    assert.deepEqual(
      (({ semMudanca, concedidas, retiradas, versao }) => ({ semMudanca, concedidas, retiradas, versao }))(await added.json()),
      { semMudanca: false, concedidas: 1, retiradas: 0, versao: 2 },
    );
    assert.equal((await get('/api/usuarios', 'diretoria')).status, 200); // mesma sessão, sem novo login

    const same = await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', { permissoes: withUsers, versao: 2 });
    assert.deepEqual([(await same.json()).semMudanca], [true]); // salvar sem mudança não grava
    const removed = await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', { permissoes: granted(detail), versao: 2 });
    assert.equal(removed.status, 200);
    assert.equal((await get('/api/usuarios', 'diretoria')).status, 403);

    const stale = await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', { permissoes: [], versao: 1 });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).codigo, 'conflito');
    const outside = await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', {
      permissoes: [{ modulo: 'audit', acao: 'export' }],
      versao: 3,
    });
    assert.deepEqual([outside.status, (await outside.json()).codigo], [400, 'unknown-permission']); // fora da matriz
  });
});

test('PERFIS-TC-044 inativar o perfil DIRETORIA: a diretoria perde a trilha na próxima requisição; reativar devolve', async () => {
  await withAppServer(async ({ get, send }) => {
    const hasAudit = async () => (await (await get('/api/usuarios/me', 'diretoria')).json()).permissions?.includes('audit:view') === true;
    assert.equal(await hasAudit(), true);
    const diretoriaId = await profileIdByCode(get, 'DIRETORIA');
    assert.equal((await send('PUT', `/api/perfis/${diretoriaId}/situacao`, 'admin', { ativo: false, versao: 1 })).status, 200);
    assert.equal(await hasAudit(), false);
    const again = await send('PUT', `/api/perfis/${diretoriaId}/situacao`, 'admin', { ativo: false, versao: 2 });
    assert.equal((await again.json()).semMudanca, true);
    assert.equal((await send('PUT', `/api/perfis/${diretoriaId}/situacao`, 'admin', { ativo: true, versao: 2 })).status, 200);
    assert.equal(await hasAudit(), true);
  });
});

test('PERFIS-TC-045 nunca sem administrador: o ADMIN não tira de si "ver" nem "editar" perfis; ADMIN oficial não é inativado', async () => {
  await withAppServer(async ({ get, send }) => {
    const adminId = await profileIdByCode(get, 'ADMIN');
    const detail = await (await get(`/api/perfis/${adminId}`, 'admin')).json();
    for (const removed of ['view', 'edit']) {
      const keep = granted(detail).filter((item) => !(item.modulo === 'access-profiles' && item.acao === removed));
      const response = await send('PUT', `/api/perfis/${adminId}/permissoes`, 'admin', { permissoes: keep, versao: 1 });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'Pelo menos um perfil ativo precisa administrar os perfis.');
    }

    const deactivate = await send('PUT', `/api/perfis/${adminId}/situacao`, 'admin', { ativo: false, versao: 1 });
    assert.equal(deactivate.status, 400);
    assert.match((await deactivate.json()).error, /Administrador oficial não pode ser inativado/);
    assert.equal((await get('/api/perfis', 'admin')).status, 200); // o administrador continua administrando
  });
});

test('PERFIS-TC-046 portão que recusa (fora da fila): 409 explicando a dupla aprovação e nada muda', async () => {
  await withAppServer(
    async ({ get, send }) => {
      const diretoriaId = await profileIdByCode(get, 'DIRETORIA');
      const response = await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', { permissoes: [], versao: 1 });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).codigo, 'd10');
      assert.equal((await (await get(`/api/perfis/${diretoriaId}`, 'admin')).json()).versao, 1);
      assert.equal((await send('POST', '/api/perfis', 'admin', { codigo: 'NOVO', nome: 'Novo' })).status, 409);
    },
    { gate: createApprovalRequiredGate() },
  );
});

test('PERFIS-TC-047 histórico do perfil: "Permissão concedida · Usuários · ver: de Não para Sim", por admin; só com a trilha', async () => {
  await withAppServer(async ({ get, send }) => {
    const diretoriaId = await profileIdByCode(get, 'DIRETORIA');
    const current = granted(await (await get(`/api/perfis/${diretoriaId}`, 'admin')).json());
    const permissoes = [...current, { modulo: 'users', acao: 'view' }];
    await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', { permissoes, versao: 1 });
    const body = await (await get(`/api/perfis/${diretoriaId}/historico`, 'admin')).json();
    assert.equal(body.total, 1);
    assert.deepEqual((({ operacao, quem, aplicadaDireto, mudancas }) => ({ operacao, quem, aplicadaDireto, mudancas }))(body.itens[0]), {
      operacao: 'Permissão concedida',
      quem: 'admin.ficticio',
      aplicadaDireto: true,
      mudancas: [{ campo: 'Usuários · ver', antes: 'Não', depois: 'Sim' }],
    });
    // A DIRETORIA vê a trilha, mas não administra perfis.
    assert.equal((await get(`/api/perfis/${diretoriaId}/historico`, 'diretoria')).status, 403);
    assert.equal((await get(`/api/perfis/${diretoriaId}/historico?x=1`, 'admin')).status, 400);
  });
});

test('PERFIS-TC-048 CSV da lista de perfis: respeita busca e filtro; BOM, ";" e CRLF; nome pulso-perfis; só com "perfis × exportar"', async () => {
  await withAppServer(async ({ get, send }) => {
    const all = await get('/api/perfis/exportar.csv', 'admin');
    assert.equal(all.status, 200);
    assert.match(all.headers.get('content-type'), /^text\/csv; charset=utf-8/);
    assert.match(all.headers.get('content-disposition'), /^attachment; filename="pulso-perfis-\d{4}-\d{2}-\d{2}\.csv"$/);
    const bytes = Buffer.from(await all.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]); // BOM (o text() do fetch o removeria)
    const lines = bytes.subarray(3).toString('utf8').split('\r\n');
    assert.deepEqual(lines, [
      'Código;Nome;Situação;Tipo',
      'ADMIN;Administrador;Ativo;Oficial (da especificação)',
      'APROVADOR;Aprovador (gestor);Ativo;Oficial (da especificação)',
      'DIRETORIA;Diretoria (consulta);Ativo;Oficial (da especificação)',
      'FINANCEIRO;Financeiro (consulta e exporta);Ativo;Oficial (da especificação)',
      'OPERADOR;Operador (Facilities);Ativo;Oficial (da especificação)',
      '',
    ]);
    const filtered = await get('/api/perfis/exportar.csv?busca=consulta&ordem=nome&direcao=desc', 'admin');
    assert.deepEqual(
      Buffer.from(await filtered.arrayBuffer())
        .subarray(3)
        .toString('utf8')
        .split('\r\n')
        .slice(1),
      [
        'FINANCEIRO;Financeiro (consulta e exporta);Ativo;Oficial (da especificação)',
        'DIRETORIA;Diretoria (consulta);Ativo;Oficial (da especificação)',
        '',
      ],
    );
    assert.equal((await get('/api/perfis/exportar.csv?pagina=2', 'admin')).status, 400); // sem paginação no CSV

    // Sem "exportar": o botão some (podeExportar=false) e a API dá 403; quem nem vê perfis também 403.
    const adminId = await profileIdByCode(get, 'ADMIN');
    const detail = await (await get(`/api/perfis/${adminId}`, 'admin')).json();
    const withoutExport = granted(detail).filter((item) => !(item.modulo === 'access-profiles' && item.acao === 'export'));
    assert.equal(
      (await send('PUT', `/api/perfis/${adminId}/permissoes`, 'admin', { permissoes: withoutExport, versao: detail.versao })).status,
      200,
    );
    assert.equal((await (await get('/api/perfis', 'admin')).json()).podeExportar, false);
    assert.equal((await get('/api/perfis/exportar.csv', 'admin')).status, 403);
    for (const key of OTHERS) {
      assert.equal((await get('/api/perfis/exportar.csv', key)).status, 403, key);
    }
  });
});

test('PERFIS-TC-049 histórico: inativar e ativar aparecem como "Inativação" e "Ativação"; a trilha gravada não muda ao ser lida', async () => {
  await withAppServer(async ({ get, send, world }) => {
    const operadorId = await profileIdByCode(get, 'OPERADOR');
    await send('PUT', `/api/perfis/${operadorId}/situacao`, 'admin', { ativo: false, versao: 1 });
    await send('PUT', `/api/perfis/${operadorId}/situacao`, 'admin', { ativo: true, versao: 2 });
    const recorded = structuredClone(await world.auditStore.list({ entityType: 'profile', entityId: operadorId }));
    const body = await (await get(`/api/perfis/${operadorId}/historico`, 'admin')).json();
    assert.deepEqual(
      body.itens.map((item) => [item.operacao, item.mudancas]),
      [
        ['Ativação', [{ campo: 'Situação', antes: 'Inativo', depois: 'Ativo' }]],
        ['Inativação', [{ campo: 'Situação', antes: 'Ativo', depois: 'Inativo' }]],
      ],
    );
    // O nome é só da EXIBIÇÃO (mapeado na leitura): a trilha gravada continua "update" e não muda ao ser lida (append-only).
    assert.deepEqual(
      recorded.map((entry) => [entry.operation, entry.before.active, entry.after.active]),
      [
        ['update', true, false],
        ['update', false, true],
      ],
    );
    assert.deepEqual(await world.auditStore.list({ entityType: 'profile', entityId: operadorId }), recorded);
  });
});

// /grupos e /api/grupos são os grupos de CLIENTES da E1 (cobertos em tests/integration/e1-http.test.js), nunca um apelido dos
// perfis; este servidor de teste monta só as rotas de acesso, então /api/grupos não existe aqui.
test('PERFIS-TC-050 perfis se chamam "perfis" (sem apelido "grupos"); as telas são páginas do app, sem redirecionamento', async () => {
  await withAppServer(async ({ get }) => {
    assert.equal((await get('/api/grupos', 'admin')).status, 404);
    assert.equal((await get('/api/perfis', 'admin')).status, 200);
    for (const path of ['/perfis', '/perfis/novo', '/perfis/abc-123', '/grupos']) {
      assert.equal((await get(path, 'admin', { redirect: 'manual' })).status, 200, path);
    }
  });
});

test('PERFIS-TC-051 pessoas do perfil: membros e candidatos; incluir; nunca deixa a pessoa sem perfil', async () => {
  await withAppServer(async ({ get, send, world }) => {
    const aprovadorId = await profileIdByCode(get, 'APROVADOR');
    const people = await (await get(`/api/perfis/${aprovadorId}/pessoas`, 'admin')).json();
    assert.deepEqual(
      people.pessoas.map((item) => item.login),
      ['aprovador.ficticio'],
    );
    assert.ok(people.candidatos.some((item) => item.login === 'operador.ficticio'));
    assert.equal(people.podeEditar, true);
    assert.equal((await get(`/api/perfis/${aprovadorId}/pessoas`, 'operador')).status, 403);

    const add = await send('PUT', `/api/perfis/${aprovadorId}/pessoas`, 'admin', { usuario: USERS.operador.id, incluir: true });
    assert.equal(add.status, 200);
    assert.ok((await world.store.getUser(USERS.operador.id)).profileIds.includes(aprovadorId));
    const last = await send('PUT', `/api/perfis/${aprovadorId}/pessoas`, 'admin', { usuario: USERS.aprovador.id, incluir: false });
    assert.equal(last.status, 400);
    assert.equal((await last.json()).codigo, 'last-group'); // a pessoa precisa ficar em pelo menos um perfil
    const invalid = await send('PUT', `/api/perfis/${aprovadorId}/pessoas`, 'admin', { usuario: 'nao-existe', incluir: true });
    assert.deepEqual([invalid.status, (await invalid.json()).campo], [400, 'usuario']);
  });
});

test('PERFIS-TC-052 com a fila (como na composição): mudar o perfil vira pedido (202); nada muda até outro ADMIN aprovar', async () => {
  await withAppServer(
    async ({ get, send, decide }) => {
      const diretoriaId = await profileIdByCode(get, 'DIRETORIA');
      const permissoes = [
        { modulo: 'audit', acao: 'view' },
        { modulo: 'users', acao: 'view' },
      ];
      const sent = await send('PUT', `/api/perfis/${diretoriaId}/permissoes`, 'admin', { permissoes, versao: 1 });
      assert.equal(sent.status, 202);
      const { pendente, aprovacao } = await sent.json();
      assert.equal(pendente, true);
      assert.equal((await get('/api/usuarios', 'diretoria')).status, 403); // ainda não aprovado
      // Uma pendência por registro: o segundo pedido no mesmo perfil espera (409).
      const second = await send('PUT', `/api/perfis/${diretoriaId}/situacao`, 'admin', { ativo: false, versao: 1 });
      assert.deepEqual([second.status, (await second.json()).codigo], [409, 'pendente']);
      assert.equal((await decide('admin', aprovacao)).status, 403); // quem pediu não aprova
      assert.equal((await decide('admin2', aprovacao)).status, 200);
      assert.equal((await get('/api/usuarios', 'diretoria')).status, 200);
      const created = await send('POST', '/api/perfis', 'admin', { codigo: 'PORTARIA', nome: 'Portaria' });
      assert.equal(created.status, 202);
      assert.equal((await (await get('/api/perfis?busca=PORTARIA', 'admin')).json()).total, 0);
    },
    { queue: true },
  );
});

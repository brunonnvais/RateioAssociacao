// Preenche um banco de TESTE pela API de verdade com dados de todos os rateios (fixtures de aceite, só CLI-xx): gerador e lixo
// de ago/2026, G3 e ABL de set/2026, todos fechados pela fila, um ajuste, a emissão do G3 (com os PDFs guardados) e uma
// reemissão. Serve ao teste de migração sobre base preenchida (DA-50): a base de referência com "tudo um pouco".
// Ordem: todos os cadastros antes de qualquer fechamento (DA-47: vigência não começa em mês fechado).
import assert from 'node:assert/strict';
import { ptbr } from './g3-fixture.js';
import { loadG3FixtureHttp } from './g3-fixture-http.js';
import { fixtureAceite } from '../aceite/montar-g3.js';
import { fixtureGerador, fixtureLixo } from '../aceite/montar-gerador-lixo.js';
import { ablFixture } from './abl-fixture.js';
import { fixtureG1G2 } from '../aceite/montar-g1g2.js';

/**
 * @param {{ send: (method: string, path: string, who: string, body?: object) => Promise<Response>,
 *           get: (path: string, who: string) => Promise<Response>, approve: (sent: Response) => Promise<unknown>,
 *           approveAccess?: (sent: Response) => Promise<unknown> }} api
 */
export async function populateAllRateios(api) {
  const { send, get, approve } = api;
  const json = async (path) => (await get(path, 'operador')).json();
  const ok = async (method, path, body) => {
    const answer = await send(method, path, 'operador', body);
    assert.equal(answer.status, 200, `${method} ${path}: ${answer.status} ${await answer.clone().text()}`);
    return answer.json();
  };
  const ensureGroup = async (codigo) => {
    const exists = (await json('/api/grupos')).itens.find((g) => g.codigo === codigo.toLocaleUpperCase('pt-BR'));
    if (!exists) await approve(await send('POST', '/api/grupos', 'operador', { codigo, nome: `Grupo ${codigo}` }));
    return (await json('/api/grupos')).itens.find((g) => g.codigo === codigo.toLocaleUpperCase('pt-BR')).id;
  };
  const ensureClients = async (names, group, inicio, fiscalOf = () => []) => {
    const known = (await json('/api/clientes/opcoes')).itens.map((c) => c.nome);
    for (const nome of names.filter((n) => !known.includes(n))) {
      await approve(await send('POST', '/api/clientes', 'operador', { nome, grupos: [{ grupo: group, inicio }], fiscal: fiscalOf(nome) }));
    }

    const clients = (await json('/api/clientes/opcoes')).itens;
    return (code) => clients.find((c) => c.nome === code).id;
  };
  const param = async (chave, body) => approve(await send('POST', `/api/parametros/${chave}/vigencias`, 'operador', body));

  // 1. Gerador e lixo de ago/2026 (mês aberto primeiro: as competências abrem em ordem).
  const AGO = '2026-08';
  const lixo = fixtureLixo(AGO);
  const gerador = fixtureGerador(AGO);
  const e5Group = await ensureGroup('E5');
  const e5Client = await ensureClients([...new Set([...lixo.clientes, ...gerador.clientes])], e5Group, AGO);
  await ok('POST', '/api/competencias', { mes: AGO });
  const vigAgo = { inicio: AGO, justificativa: 'Base preenchida do teste de migração' };
  const value = (v) => (/^CLI-\d+$/.test(v) ? e5Client(v) : ptbr(v));
  for (const [chave, v] of Object.entries({
    ...lixo.parametros,
    'lixo.cliente_g2g3': lixo.clienteDividido,
    'lixo.cliente_contrato': lixo.clienteContrato,
  })) {
    await param(chave, { valor: value(v), ...vigAgo });
  }

  for (const [chave, v] of Object.entries(gerador.parametros)) await param(chave, { valor: value(v), ...vigAgo });
  await param('lixo.clientes', {
    itens: lixo.distribuicao.map((d) => ({
      cliente: e5Client(d.cliente),
      percentual: ptbr(d.percentual),
      extras: { ajusteAdm: ptbr(d.ajusteAdm) },
    })),
    ...vigAgo,
  });
  await param('gerador.clientes', {
    itens: gerador.distribuicao.map((d) => ({ cliente: e5Client(d.cliente), percentual: ptbr(d.percentual) })),
    ...vigAgo,
  });
  const lixoScreen = await json(`/api/lixo/meses/${AGO}/entradas`);
  await ok('PUT', `/api/lixo/meses/${AGO}/entradas/valores`, {
    lixoG12: ptbr(lixo.entradas.lixoG12),
    lixoG3: ptbr(lixo.entradas.lixoG3),
    cadri: ptbr(lixo.entradas.cadri ?? '0'),
    versao: lixoScreen.versao,
  });
  const geradorScreen = await json(`/api/gerador/meses/${AGO}/entradas`);
  await ok('PUT', `/api/gerador/meses/${AGO}/entradas/ocorrencias`, { itens: gerador.ocorrencias, versao: geradorScreen.versao });
  await ok('POST', `/api/lixo/meses/${AGO}/calculo`);
  await ok('POST', `/api/gerador/meses/${AGO}/calculo`);

  // 2. G3 de set/2026 (grupo, clientes, cadastro, parâmetros, entradas e ajustes da fixture de aceite).
  const SET = '2026-09';
  await loadG3FixtureHttp(api, fixtureAceite(SET));
  await ok('POST', `/api/g3/meses/${SET}/calculo`);

  // 3. ABL de set/2026: áreas, modelo, taxa e um lançamento.
  const abl = ablFixture();
  const vigAbl = { inicio: abl.mes, justificativa: 'Base preenchida do teste de migração' };
  const groups = {};
  for (const code of [...new Set(abl.areas.map((a) => a.grupo))]) groups[code] = await ensureGroup(code);
  const nf = new Map(abl.lancamento.participantes.filter((p) => p.emiteNf).map((p) => [p.cliente, p.pctImposto]));
  const ablClient = await ensureClients(abl.clientes, groups.G3 ?? Object.values(groups)[0], '2026-01', (nome) =>
    nf.has(nome) ? [{ emiteNf: true, pctImposto: ptbr(nf.get(nome)), inicio: '2026-01' }] : [],
  );
  for (const a of abl.areas) {
    await approve(
      await send('POST', '/api/abl/cadastros/areas', 'operador', {
        cliente: ablClient(a.cliente),
        grupo: groups[a.grupo],
        area: ptbr(a.area),
        marcadoPorPadrao: a.marcadoPorPadrao,
        ...vigAbl,
      }),
    );
  }

  await approve(
    await send('POST', '/api/abl/cadastros/modelos', 'operador', {
      nome: 'Comunicado padrão',
      texto: 'Cliente: {{cliente}} · {{participacao}}% · R$ {{valor}}',
      ordem: 1,
      ...vigAbl,
    }),
  );
  await param('abl.tx_adm_padrao', { valor: '15', ...vigAbl });
  await ok('POST', '/api/abl/lancamentos', {
    descricao: abl.lancamento.descricao,
    data: abl.lancamento.data,
    valorTotal: ptbr((Number(abl.lancamento.valorTotalCentavos) / 100).toFixed(2)),
    grupos: abl.lancamento.grupos.map((code) => groups[code]),
    participantes: abl.lancamento.participantes.map((p) => ({ cliente: ablClient(p.cliente), grupo: groups[p.grupo] })),
  });

  // 3b. G1+G2 de set/2026 (revisão da E7, M1: sem ele, as tabelas do G1+G2 ficavam vazias no teste de migração).
  const g1g2 = fixtureG1G2(SET);
  const g1 = await ensureGroup('G1');
  const g1g2Client = await ensureClients(g1g2.clientes, g1, SET);
  for (const c of g1g2.cadastro.categorias) {
    await approve(
      await send('POST', '/api/g1g2/cadastros/categorias', 'operador', {
        nome: c.nome,
        ordem: c.ordem,
        inicio: SET,
        justificativa: 'Base preenchida do teste de migração',
      }),
    );
  }

  const g1g2Screen = await json(`/api/g1g2/meses/${SET}/entradas`);
  const categoryId = (chave) =>
    g1g2Screen.custos.find((row) => row.nome === g1g2.cadastro.categorias.find((f) => f.chave === chave).nome).categoria;
  const custos = await ok('PUT', `/api/g1g2/meses/${SET}/entradas/custos`, {
    itens: g1g2.entradas.custos.map((row) => ({ categoria: categoryId(row.categoria), valor: ptbr(row.valor) })),
    versao: g1g2Screen.versao,
  });
  await ok('PUT', `/api/g1g2/meses/${SET}/entradas/consumos`, {
    itens: g1g2.entradas.consumos.map((row) => ({ cliente: g1g2Client(row.cliente), kwh: ptbr(row.kwh) })),
    versao: custos.versao,
  });
  await ok('POST', `/api/g1g2/meses/${SET}/calculo`);

  // 3c. Cliente com códigos, apelidos e contatos (fictícios) e casos de borda: um grupo inativo e uma vigência cancelada.
  const extraGroup = await ensureGroup('E7');
  await approve(
    await send('POST', '/api/clientes', 'operador', {
      nome: 'CLI-90',
      grupos: [{ grupo: extraGroup, inicio: '2026-01' }],
      codigos: [{ rateio: 'G3', tipo: 'UC', codigo: 'UC-9090', inicio: '2026-01' }],
      aliases: [{ origem: 'G3', texto: 'CLIENTE NOVENTA FICTICIO' }],
    }),
  );
  const cli90 = (await json('/api/clientes/opcoes')).itens.find((c) => c.nome === 'CLI-90').id;
  await approve(
    await send('PUT', `/api/clientes/${cli90}/contatos`, 'operador', {
      contatos: [{ nome: 'Contato Fictício', email: 'contato.ficticio@example.com' }],
    }),
  );
  const inactive = await ensureGroup('E7X');
  const inactiveVersion = (await json('/api/grupos')).itens.find((g) => g.id === inactive).versao;
  await approve(await send('PUT', `/api/grupos/${inactive}`, 'operador', { ativo: false, versao: inactiveVersion }));
  await param('conferencia.variacao_max', { valor: '25', inicio: '2026-12', justificativa: 'Vigência que será cancelada' });
  const vigencias = (await json('/api/parametros/conferencia.variacao_max')).vigencias;
  const future = vigencias.find((v) => v.inicio === '2026-12');
  await approve(
    await send('POST', `/api/parametros/conferencia.variacao_max/vigencias/${future.id}/cancelamento`, 'operador', {
      justificativa: 'Cancelada no teste de migração',
    }),
  );

  // 4. Fechamentos pela fila, emissão do G3 (PDFs guardados com hash) e uma reemissão (v2).
  for (const [month, rateio] of [
    [AGO, 'LIXO'],
    [AGO, 'GERADOR'],
    [SET, 'G3'],
    [SET, 'G1G2'],
    [SET, 'ABL'],
  ]) {
    await ok('POST', `/api/competencias/${month}/${rateio}/conferencia`);
    await approve(await send('POST', `/api/competencias/${month}/${rateio}/fechamento`, 'operador'));
  }

  await approve(await send('POST', `/api/demonstrativos/${SET}/G3/emissao`, 'operador'));
  const { documentos } = await json(`/api/demonstrativos/${SET}`);
  assert.ok(documentos.length > 0, 'a emissão do G3 guardou documentos');
  await approve(
    await send('POST', `/api/demonstrativos/arquivos/${documentos[0].id}/reemissao`, 'operador', {
      motivo: 'Segunda via (teste de migração)',
    }),
  );

  // E9 (revisão de 07/11/2026, 1.1): uma senha provisória gerada (o histórico password_issuances e users.password_issued_by com
  // dado, para o teste das migrations seguintes). Para a diretoria, que a população não usa mais.
  if (api.adminPassword) {
    const busca = await (await get('/api/usuarios?busca=diretoria.ficticio', 'admin')).json();
    const issued = await send('POST', `/api/usuarios/${busca.itens[0].id}/senha-provisoria`, 'admin', { senhaAtual: api.adminPassword });
    assert.equal(issued.status, 200, `senha provisória: ${issued.status} ${await issued.clone().text()}`);
  }

  // NSI-36 (revisão de 17/12/2026): a tabela projetos com dado, para o teste das migrations seguintes. Nenhum perfil oficial
  // tem o módulo: o ADMIN pede "Projetos × ver/criar/editar" para o OPERADOR e OUTRO ADMIN aprova (approveAccess).
  if (api.approveAccess) {
    const busca = await (await get('/api/perfis?busca=OPERADOR', 'admin')).json();
    const perfil = await (await get(`/api/perfis/${busca.itens.find((item) => item.codigo === 'OPERADOR').id}`, 'admin')).json();
    const permissoes = perfil.matriz.flatMap((entry) =>
      entry.acoes.filter((a) => a.concedida).map((a) => ({ modulo: entry.modulo, acao: a.acao })),
    );
    permissoes.push(...['view', 'create', 'edit'].map((acao) => ({ modulo: 'projetos', acao })));
    await api.approveAccess(await send('PUT', `/api/perfis/${perfil.id}/permissoes`, 'admin', { permissoes, versao: perfil.versao }));
    const criado = await send('POST', '/api/projetos', 'operador', {
      nome: 'Projeto fictício (migração)',
      descricao: 'Descrição fictícia',
    });
    assert.equal(criado.status, 201, `projeto: ${criado.status} ${await criado.clone().text()}`);
    const { id } = await criado.json();
    const justificativa = 'Justificativa fictícia (teste de migração)';
    await ok('POST', `/api/projetos/${id}/arquivar`, { justificativa, versao: 1 });
    await ok('POST', `/api/projetos/${id}/reativar`, { justificativa, versao: 2 });
    // NSI-36 (regras do SIGA v39.68): campos, uma etapa e o diário com dado (tabelas projeto_etapas e projeto_diario).
    await ok('PUT', `/api/projetos/${id}`, {
      nome: 'Projeto fictício (migração)',
      descricao: 'Descrição fictícia',
      area: 'Área fictícia',
      responsavel: 'Responsável fictício',
      prioridade: 'ALTA',
      inicioPrevisto: '2026-12-01',
      orcamentoPrevisto: '1.000,00',
      versao: 3,
    });
    await ok('PUT', `/api/projetos/${id}/etapas/0`, { pct: 100, responsavel: 'Equipe fictícia', fim: '2026-12-10', versao: 4 });
    const diario = await send('POST', `/api/projetos/${id}/diario`, 'operador', {
      tipo: 'RISCO',
      texto: 'Risco fictício',
      data: '2026-12-11',
      versao: 5,
    });
    assert.equal(diario.status, 201, `diário: ${diario.status} ${await diario.clone().text()}`);
  }
}

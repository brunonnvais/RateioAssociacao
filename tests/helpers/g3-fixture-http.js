// Carrega uma fixture de aceite do G3 pela API de verdade (servidor e MySQL): grupo e clientes, cadastro do G3 e parâmetros
// pela fila (OPERADOR pede, APROVADOR aprova), entradas do mês e ajustes. Números no pt-BR que a tela digitaria. CLI-xx.
import assert from 'node:assert/strict';
import { ptbr } from './g3-fixture.js';

/**
 * @param {{ send: (method: string, path: string, who: string, body?: object) => Promise<Response>,
 *           get: (path: string, who: string) => Promise<Response>, approve: (sent: Response) => Promise<unknown> }} api
 * @param {object} fx fixture de aceite
 */
export async function loadG3FixtureHttp({ send, get, approve }, fx) {
  const month = fx.mes;
  const queued = async (method, path, body) => {
    const sent = await send(method, path, 'operador', body);
    assert.equal(sent.status, 202, `${method} ${path}: ${sent.status}`);
    await approve(sent);
  };
  const ok = async (method, path, body) => {
    const answer = await send(method, path, 'operador', body);
    assert.equal(answer.status, 200, `${method} ${path}: ${answer.status} ${await answer.clone().text()}`);
    return answer.json();
  };

  await queued('POST', '/api/grupos', { codigo: 'G3', nome: 'Galpão G3' });
  const groups = await (await get('/api/grupos', 'operador')).json();
  const g3 = groups.itens.find((g) => g.codigo === 'G3').id;
  for (const nome of fx.clientes) await queued('POST', '/api/clientes', { nome, grupos: [{ grupo: g3, inicio: month }] });
  const clients = (await (await get('/api/clientes/opcoes', 'operador')).json()).itens;
  const clientId = (code) => clients.find((c) => c.nome === code).id;
  await ok('POST', '/api/competencias', { mes: month });

  const vig = { inicio: month, justificativa: 'Carga da fixture de aceite' };
  for (const l of fx.cadastro.linhas) {
    await queued('POST', '/api/g3/cadastros/linhas', { nome: l.nome, unidade: l.unidade, papel: l.papel, ordem: l.ordem, ...vig });
  }

  for (const c of fx.cadastro.categorias) {
    await queued('POST', '/api/g3/cadastros/categorias', { nome: c.nome, entraEmA: c.entraEmA, papel: c.papel, ordem: c.ordem, ...vig });
  }

  for (const r of fx.cadastro.relogios) {
    await queued('POST', '/api/g3/cadastros/relogios', {
      nome: r.nome,
      unidade: r.unidade,
      destino: r.destino,
      cliente: r.cliente ? clientId(r.cliente) : null,
      distribuicao: r.distribuicao ?? null,
      ordem: r.ordem,
      ...vig,
    });
  }

  const CLIENT_KEYS = new Set([
    'g3.cliente_base_menos_manutencao_85',
    'g3.cliente_manutencao_designada',
    'g3.ajuste_ac_cliente_cede',
    'g3.ajuste_ac_cliente_recebe',
  ]);
  for (const [chave, value] of Object.entries(fx.parametros)) {
    const numeric = ['g3.ml_tarifa_fixo', 'g3.fator_relogio'].includes(chave);
    const valor = CLIENT_KEYS.has(chave) ? clientId(value) : numeric ? ptbr(value) : value;
    await queued('POST', `/api/parametros/${chave}/vigencias`, { valor, ...vig });
  }

  for (const [code, value] of Object.entries(fx.alvo)) {
    await queued('POST', '/api/parametros/g3.cm_pct_alvo/vigencias', { cliente: clientId(code), valor: ptbr(value), ...vig });
  }

  for (const [chave, list] of Object.entries(fx.distribuicoes)) {
    const itens = list.map((item) => ({ cliente: clientId(item.cliente), percentual: ptbr(item.percentual) }));
    await queued('POST', `/api/parametros/${chave}/vigencias`, { itens, ...vig });
  }

  // Entradas: os ids do cadastro pela tela de entradas do mês (o que vale no mês).
  const screen = await (await get(`/api/g3/meses/${month}/entradas`, 'operador')).json();
  const idOf = (rows, key, fixtureList, chave) => rows.find((row) => row.nome === fixtureList.find((f) => f.chave === chave).nome)[key];
  let versao = screen.versao;
  const section = async (name, body) => {
    versao = (await ok('PUT', `/api/g3/meses/${month}/entradas/${name}`, { ...body, versao })).versao ?? versao;
  };
  const e = fx.entradas;
  await section('mes', {
    baseAj9: ptbr(e.mes.baseAj9),
    cmFonte: e.mes.cmFonte ?? '',
    vucKwh: ptbr(e.mes.vucKwh),
    manutencaoDesignada: ptbr(e.mes.manutencaoDesignada),
  });
  await section('espelho', {
    itens: e.espelho.map((row) => ({
      linha: idOf(screen.espelho, 'linha', fx.cadastro.linhas, row.linha),
      quantidade: ptbr(row.quantidade),
      valor: ptbr(row.valor),
    })),
  });
  await section('custos', {
    itens: e.custos.map((row) => ({
      categoria: idOf(screen.custos, 'categoria', fx.cadastro.categorias, row.categoria),
      valor: ptbr(row.valor),
    })),
  });
  await section('relogios', {
    itens: e.relogios.map((row) => ({
      relogio: idOf(screen.relogios, 'relogio', fx.cadastro.relogios, row.relogio),
      valor: ptbr(row.valor),
    })),
  });
  await section('consumos', {
    itens: e.consumos.map((row) => ({
      cliente: clientId(row.cliente),
      apoioKwh: ptbr(row.apoioKwh),
      cmKwh: ptbr(row.cmKwh),
      cmPct: ptbr(row.cmPct),
      semanas: row.semanas.map(ptbr),
    })),
  });
  await section('camaras', {
    itens: e.camaras.map((row) => ({
      cliente: clientId(row.cliente),
      codigo: row.codigo,
      kwh: ptbr(row.kwh),
      semanas: row.semanas.map(ptbr),
    })),
  });

  for (const a of fx.ajustes) {
    const cents = BigInt(a.centavos);
    const valor = `${cents / 100n},${String(cents % 100n).padStart(2, '0')}`;
    const answer = await send('POST', `/api/competencias/${month}/G3/ajustes`, 'operador', {
      cliente: clientId(a.cliente),
      tipo: 'VALOR',
      valor,
      justificativa: a.justificativa,
    });
    assert.ok([200, 201].includes(answer.status), `ajuste: ${answer.status}`);
  }

  return { clientId };
}

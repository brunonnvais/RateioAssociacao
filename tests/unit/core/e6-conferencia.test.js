// E6 — painel de conferência (docs/planos/e6-saidas-conferencia.md, seção 1; plano 3.8): sinais por rateio, ERRO bloqueando o
// fechamento, ALERTA e INFO não; mês anterior pelo calendário. Fixtures de aceite (CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadLixoFixture, loadGeradorFixture } from '../../helpers/e5-fixture.js';
import { loadG1G2Fixture } from '../../helpers/g1g2-fixture.js';
import { fixtureGerador, fixtureLixo } from '../../aceite/montar-gerador-lixo.js';
import { fixtureG1G2 } from '../../aceite/montar-g1g2.js';

const card = async (env, month, rateio, who = 'financeiro') =>
  (await env.conference.get(env.as(who), month)).rateios.find((r) => r.rateio === rateio);
const codes = (c) => c.sinais.map((s) => `${s.nivel}:${s.codigo}`);

test('E6-CONF-001 lixo: cliente com 0% é ALERTA (amarelo, como o SIGA), sem ERRO; Σ % ≠ 100 vira ERRO e bloqueia o pedido de fechamento', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { clientId } = await loadLixoFixture(env, fixtureLixo('2026-08'));
  const ok = await card(env, '2026-08', 'LIXO');
  assert.ok(codes(ok).includes('ALERTA:sem-participacao'), codes(ok).join(' '));
  assert.ok(codes(ok).includes('INFO:sem-mes-anterior'));
  assert.ok(!ok.sinais.some((s) => s.nivel === 'ERRO'));
  assert.equal(ok.luz, 'amarelo', 'ALERTA não bloqueia o fechamento (só ERRO bloqueia)');

  // Bloco G1/G2 com 96% + 5% do cliente dividido: o controle recusa o cálculo → ERRO no painel e no fechamento.
  const fx = fixtureLixo('2026-08');
  const itens = fx.distribuicao.map((d) => ({
    cliente: clientId(d.cliente),
    percentual: d.cliente === 'CLI-28' ? '4' : d.percentual.replace('.', ','),
    extras: { ajusteAdm: d.ajusteAdm },
  }));
  const { vigencias } = await env.parameters.get(operador, 'lixo.clientes');
  await env.passThrough(() =>
    env.parameters.cancelVigencia(operador, { chave: 'lixo.clientes', id: vigencias[0].id, justificativa: 'Teste' }, 'c'),
  );
  await env.passThrough(() =>
    env.parameters.proposeDistribution(operador, { chave: 'lixo.clientes', itens, inicio: '2026-08', justificativa: 'x' }, 'c'),
  );
  const bad = await card(env, '2026-08', 'LIXO');
  assert.equal(bad.luz, 'vermelho');
  assert.ok(bad.sinais.some((s) => s.nivel === 'ERRO' && /soma dos %/.test(s.texto)));
  await env.competences.sendToReview(operador, '2026-08', 'LIXO', 'c');
  await assert.rejects(env.competences.requestClose(operador, '2026-08', 'LIXO', 'c'), (error) => error.code === 'conference-errors');
});

test('E6-CONF-002 G1+G2: mês igual ao anterior (pelo calendário) e variação acima do parâmetro são ALERTA; ajuste é INFO', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  await env.g1g2Calc.calculate(operador, '2026-09', 'c');
  // Outubro com as mesmas entradas de setembro.
  await env.competences.open(operador, '2026-10', 'c');
  const sept = await env.g1g2Entries.entriesAt('2026-09');
  const ptbr = (value) => value.replace('.', ',');
  await env.g1g2Entries.save(
    operador,
    '2026-10',
    'custos',
    sept.custos.map((r) => ({ categoria: r.categoriaId, valor: ptbr(r.valor) })),
    0,
    'c',
  );
  const consumos = sept.consumos.map((r, i) => ({ cliente: r.clienteId, kwh: i === 0 ? ptbr(String(Number(r.kwh) * 2)) : ptbr(r.kwh) }));
  await env.g1g2Entries.save(operador, '2026-10', 'consumos', consumos, 1, 'c');
  await env.passThrough(() =>
    env.parameters.proposeValue(operador, { chave: 'conferencia.variacao_max', valor: '20', inicio: '2026-10', justificativa: 'x' }, 'c'),
  );
  await env.competences.addAdjustment(
    operador,
    // No cliente cujo kWh dobrou: o ajuste não deixa o total negativo (isso seria ERRO no painel).
    {
      mes: '2026-10',
      rateio: 'G1G2',
      cliente: sept.consumos[0].clienteId,
      tipo: 'VALOR',
      valor: '-10,00',
      justificativa: 'Crédito combinado',
    },
    'c',
  );
  const october = await card(env, '2026-10', 'G1G2');
  assert.ok(october.sinais.some((s) => s.codigo === 'igual-ao-anterior' && /Custos iguais aos de 09\/2026/.test(s.texto)));
  assert.ok(!october.sinais.some((s) => s.codigo === 'igual-ao-anterior' && /Consumos/.test(s.texto)), 'os consumos mudaram');
  assert.ok(october.sinais.some((s) => s.nivel === 'ALERTA' && s.codigo === 'variacao'));
  assert.ok(october.sinais.some((s) => s.nivel === 'INFO' && s.codigo === 'ajuste' && /Crédito combinado/.test(s.texto)));
  assert.equal(october.luz, 'amarelo');
  assert.deepEqual(
    october.sinais.map((s) => s.nivel),
    [...october.sinais.map((s) => s.nivel)].sort((a, b) => ['ERRO', 'ALERTA', 'INFO'].indexOf(a) - ['ERRO', 'ALERTA', 'INFO'].indexOf(b)),
    'ERRO primeiro, depois ALERTA, depois INFO',
  );
});

test('E6-CONF-003 gerador, ABL e o mês: AVISO do cálculo vira ALERTA; ABL sem lançamento é INFO; o FINANCEIRO consulta o painel', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadGeradorFixture(env, fixtureGerador('2026-08'));
  const { version } = await env.geradorEntries.entriesAt('2026-08');
  await env.geradorEntries.save(
    operador,
    '2026-08',
    'ocorrencias',
    [{ queda: '2026-08-03T08:00', retorno: '2026-08-04T09:00' }],
    version,
    'c',
  );
  const gerador = await card(env, '2026-08', 'GERADOR');
  assert.ok(codes(gerador).includes('ALERTA:queda-24h'));
  const abl = await card(env, '2026-08', 'ABL');
  assert.deepEqual(codes(abl), ['INFO:sem-lancamentos']);
  const panel = await env.conference.get(env.as('diretoria'), '2026-08');
  assert.deepEqual(
    panel.rateios.map((r) => r.rateio),
    ['G3', 'G1G2', 'ABL', 'GERADOR', 'LIXO'],
  );
});

test('QA da E6 (parte 1): rateio FECHADO mostra "Fechado" e confere pela foto; o cálculo de hoje dá no máximo um ALERTA, nunca ERRO', async () => {
  const env = await createE1World();
  await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  await env.g1g2Calc.calculate(env.as('operador'), '2026-09', 'c');
  await env.closeMonth('2026-09', 'G1G2');
  const closed = await card(env, '2026-09', 'G1G2');
  assert.equal(closed.fechado, true);
  assert.equal(closed.luz, 'verde');
  assert.ok(codes(closed).includes('INFO:fechado'), codes(closed).join(' '));

  // Algo muda por fora depois do fechamento (aqui, os consumos somem do armazenamento): o cálculo ao vivo seria recusado.
  await env.g1g2EntriesStore.replaceSection('consumos', '2026-09', []);
  const changed = await card(env, '2026-09', 'G1G2');
  assert.equal(changed.fechado, true);
  assert.ok(!changed.sinais.some((s) => s.nivel === 'ERRO'), codes(changed).join(' '));
  assert.deepEqual(
    changed.sinais.filter((s) => s.nivel === 'ALERTA').map((s) => s.codigo),
    ['mudou-depois-do-fechamento'],
  );
  assert.equal(changed.luz, 'amarelo');
});

test('QA da E6 (parte 2): gerador sem queda no mês — nada a cobrar é INFO, sem ERRO de total zero, e o mês fecha', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadGeradorFixture(env, { ...fixtureGerador('2026-08'), ocorrencias: [] });
  await env.geradorCalc.calculate(operador, '2026-08', 'c');
  const empty = await card(env, '2026-08', 'GERADOR');
  assert.ok(codes(empty).includes('INFO:sem-ocorrencias'), codes(empty).join(' '));
  assert.ok(!empty.sinais.some((s) => s.nivel === 'ERRO'), codes(empty).join(' '));
  await env.closeMonth('2026-08', 'GERADOR');
  assert.equal(await env.competences.stateOf('2026-08', 'GERADOR'), 'FECHADO');
});

test('QA da E6 (parte 2): rateio fechado SEM cálculo (versão antiga, antes da DA-54) diz isso no painel, como ALERTA', async () => {
  const env = await createE1World({ travaDoFechamento: false }); // como antes da trava: fecha sem calcular
  await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  await env.closeMonth('2026-09', 'G1G2');
  const closed = await card(env, '2026-09', 'G1G2');
  assert.equal(closed.fechado, true);
  const signal = closed.sinais.find((s) => s.codigo === 'fechado-sem-calculo');
  assert.equal(signal?.nivel, 'ALERTA', codes(closed).join(' '));
  assert.match(signal.texto, /versão antiga, anterior à trava do fechamento/);
  assert.ok(!codes(closed).includes('ALERTA:foto-nao-confere'));
});

test('QA da E6 (parte 2): ajuste do gerador — só "Valor (R$)" e só para os clientes da divisão do mês', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { clientId } = await loadGeradorFixture(env, fixtureGerador('2026-08'));
  const { ids } = await env.seedClients(1, { group: 'GX' }); // cliente fora do rateio
  const base = { mes: '2026-08', rateio: 'GERADOR', tipo: 'VALOR', valor: '10,00', justificativa: 'Fictício' };
  const detail = await env.competences.get(operador, '2026-08');
  const gerador = detail.competence.rateios.find((r) => r.rateio === 'GERADOR');
  assert.deepEqual(gerador.opcoesAjuste.tipos, ['VALOR']);
  assert.ok(gerador.opcoesAjuste.clientes.includes(clientId('CLI-26')) && !gerador.opcoesAjuste.clientes.includes(ids[0]));
  await assert.rejects(
    env.competences.addAdjustment(operador, { ...base, cliente: ids[0] }, 'c'),
    (error) => error.code === 'client-not-in-rateio',
  );
  await assert.rejects(
    env.competences.addAdjustment(operador, { ...base, cliente: clientId('CLI-26'), tipo: 'KWH_EXIBICAO', valor: '5' }, 'c'),
    (error) => error.code === 'invalid-type',
  );
  await env.competences.addAdjustment(operador, { ...base, cliente: clientId('CLI-26') }, 'c');
});

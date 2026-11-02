// E5 — achados da revisão independente (docs/auditoria/e5.md, seção 4), cada um com o cenário que falhava. Clientes CLI-xx;
// valores da fixture de ago/2026 ou inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadGeradorFixture, loadLixoFixture } from '../../helpers/e5-fixture.js';
import { calcInputGerador, calcInputLixo, fixtureGerador, fixtureLixo } from '../../aceite/montar-gerador-lixo.js';
import { calculateGerador } from '../../../src/server/core/gerador/calculation.js';
import { calculateLixo } from '../../../src/server/core/lixo/calculation.js';

const MONTH = '2026-08';
const code = (expected) => (error) => error.code === expected;
const codes = (result) => result.avisos.map((a) => a.codigo);

test('REV-E5-M1 / DA-55 (decidida): pesagem em kg, pesos como fração exata; ajustes de peso que não somam zero recusam', () => {
  const base = calcInputLixo(fixtureLixo(MONTH));
  assert.equal(calculateLixo(base).totalCobradoCentavos, 2504660n);
  assert.throws(() => calculateLixo({ ...base, params: { ...base.params, ajustePesoG12: '10.01' } }), code('calculation-blocked'));
  // Um erro de pesagem (1990 em vez de 1980) é outra pesagem, não "arredondamento": muda o resultado, sem ajuste escondido.
  const other = { ...base, params: { ...base.params, pesagemG12: '1990' } };
  assert.notEqual(calculateLixo(other).linhas.find((l) => l.clienteId === 'CLI-29').centavos, 1086302n);
  assert.equal(calculateLixo(other).totalCobradoCentavos, calculateLixo(other).totalCentavos);
});

test('REV-E5-M2 / DA-56 (decidida): total negativo de cliente RECUSA o cálculo, com o cliente e o ajuste que causou', () => {
  const base = calcInputLixo(fixtureLixo(MONTH));
  // Ajuste de ADM negativo num cliente com 0% (CLI-07), compensado no CLI-30.
  const adm = {
    ...base,
    clientes: base.clientes.map((c) =>
      c.clienteId === 'CLI-07' ? { ...c, ajusteAdm: '-30' } : c.clienteId === 'CLI-30' ? { ...c, ajusteAdm: '-15' } : c,
    ),
  };
  assert.throws(
    () => calculateLixo(adm),
    (error) =>
      error.code === 'calculation-blocked' &&
      error.message.includes('O total do mês de «cliente:CLI-07» ficaria negativo (R$ -') &&
      error.message.includes('por causa do ajuste de ADM (-30 p.p.).'),
  );
  // Ajuste de peso maior que a pesagem: peso usado negativo nos clientes G1/G2.
  const weight = {
    ...base,
    params: { ...base.params, pesagemG12: '505', pesagemDividido: '5195', ajustePesoG12: '-10', ajustePesoDividido: '10' },
  };
  assert.throws(
    () => calculateLixo(weight),
    (error) =>
      error.code === 'calculation-blocked' &&
      error.message.includes('por causa do ajuste de peso do bloco G1/G2 (-10 p.p., maior que a pesagem)'),
  );
});

test('REV-E5-M2 / DA-56 pelo serviço: a mensagem diz o nome curto do cliente (a marca vira o nome; o hash não tem nomes)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { clientId } = await loadLixoFixture(env, fixtureLixo(MONTH));
  const vig = { inicio: MONTH, justificativa: 'x' };
  const { vigencias } = await env.parameters.get(operador, 'lixo.clientes');
  assert.ok(vigencias.length > 0);
  const fx = fixtureLixo(MONTH);
  const itens = fx.distribuicao.map((d) => ({
    cliente: clientId(d.cliente),
    percentual: d.percentual.replace('.', ','),
    extras: { ajusteAdm: d.cliente === 'CLI-07' ? '-30' : d.cliente === 'CLI-30' ? '-15' : d.ajusteAdm },
  }));
  await env.passThrough(() =>
    env.parameters.cancelVigencia(operador, { chave: 'lixo.clientes', id: vigencias[0].id, justificativa: 'Corrigir ajustes' }, 'c'),
  );
  await env.passThrough(() => env.parameters.proposeDistribution(operador, { chave: 'lixo.clientes', itens, ...vig }, 'c'));
  await assert.rejects(env.lixoCalc.calculate(operador, MONTH, 'c'), (error) => {
    assert.match(error.message, /O total do mês de CLI-07 ficaria negativo/);
    assert.ok(error.details.erros.every((e) => !e.includes('«')));
    return true;
  });
});

test('REV-E5-B4 o cálculo puro também recusa valor negativo (entrada ou parâmetro)', () => {
  const base = calcInputLixo(fixtureLixo(MONTH));
  assert.throws(() => calculateLixo({ ...base, entries: { ...base.entries, cadri: '-1' } }), code('calculation-blocked'));
  assert.throws(() => calculateLixo({ ...base, params: { ...base.params, caminhao: '-5250' } }), code('calculation-blocked'));
});

test('REV-E5-B2/B6 ocorrências sobrepostas dão AVISO; a data dos avisos sai em dd/mm/aaaa', () => {
  const input = calcInputGerador(fixtureGerador(MONTH));
  input.ocorrencias = [
    { id: 'a', queda: '2026-08-03T09:00', retorno: '2026-08-04T10:00' },
    { id: 'b', queda: '2026-08-03T09:00', retorno: '2026-08-03T09:20' },
  ];
  const result = calculateGerador(input);
  assert.ok(codes(result).includes('ocorrencias-sobrepostas'));
  assert.equal(result.avisos.find((a) => a.codigo === 'queda-24h').texto, 'Ocorrência de 03/08/2026 09:00 durou 24 horas ou mais.');
});

test('REV-E5-B9/B3 horário com segundos zerados é aceito (celular); valor gigante do lixo é erro no campo, não 500', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadGeradorFixture(env, fixtureGerador(MONTH));
  const { version } = await env.geradorEntries.entriesAt(MONTH);
  await env.geradorEntries.save(
    operador,
    MONTH,
    'ocorrencias',
    [{ queda: '2026-08-03T09:00:00', retorno: '2026-08-03T09:20:00.000' }],
    version,
    'c',
  );
  assert.deepEqual(
    (await env.geradorEntries.entriesAt(MONTH)).ocorrencias.map(({ queda, retorno }) => [queda, retorno]),
    [['2026-08-03T09:00', '2026-08-03T09:20']],
  );
  const save = async (values) =>
    env.lixoEntries.save(operador, MONTH, 'valores', values, (await env.lixoEntries.entriesAt(MONTH)).version, 'c');
  await assert.rejects(
    save({ lixoG12: `1${'0'.repeat(40)},55` }),
    (error) => error.code === 'invalid-value' && error.details.field === 'lixoG12',
  );
});

test('REV-E5-lacuna lixo: regravar o mesmo valor em outra forma ("12.504,52" × "12504,52"; vazio × nada) não muda nada', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo(MONTH));
  const calc = await env.lixoCalc.calculate(operador, MONTH, 'c');
  const save = async (values) =>
    env.lixoEntries.save(operador, MONTH, 'valores', values, (await env.lixoEntries.entriesAt(MONTH)).version, 'c');
  assert.deepEqual(await save({ lixoG12: '3405,12', lixoG3: '12.504,52', cadri: '' }), { unchanged: true });
  assert.deepEqual(await save({ lixoG12: '3.405,12', lixoG3: '12504,52' }), { unchanged: true });
  assert.equal((await env.lixoCalc.get(operador, MONTH)).calculo.hash, calc.hash);
});

test('REV-E5-B7 trava na aprovação com o pedido na fila: a mensagem manda recusar o pedido antes (calcular está bloqueado)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo(MONTH));
  await env.lixoCalc.calculate(operador, MONTH, 'c');
  await env.competences.sendToReview(operador, MONTH, 'LIXO', 'c');
  const id = await env.submit(() => env.competences.requestClose(operador, MONTH, 'LIXO', 'c'));
  // Cancelar a vigência de um parâmetro (DA-48) muda as entradas com o pedido na fila (o parâmetro passa a faltar).
  const { vigencias } = await env.parameters.get(operador, 'lixo.caminhao');
  await env.passThrough(() =>
    env.parameters.cancelVigencia(operador, { chave: 'lixo.caminhao', id: vigencias[0].id, justificativa: 'Lançado por engano' }, 'c'),
  );
  await assert.rejects(env.approve(id), (error) => {
    assert.ok(['calculation-outdated', 'conference-errors'].includes(error.code), error.code); // desde a E6, o painel pega primeiro
    assert.match(error.message, /Recuse este pedido de fechamento/);
    return true;
  });
});

test('DA-17 (decidida): queda de mais de 72 h exige confirmação explícita no lançamento; até 72 h, não', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadGeradorFixture(env, fixtureGerador(MONTH));
  const save = async (itens) =>
    env.geradorEntries.save(operador, MONTH, 'ocorrencias', itens, (await env.geradorEntries.entriesAt(MONTH)).version, 'c');
  await save([{ queda: '2026-08-03T09:00', retorno: '2026-08-06T09:00' }]); // exatamente 72 h: só o AVISO de 24 h no cálculo
  await assert.rejects(save([{ queda: '2026-08-03T09:00', retorno: '2026-08-06T09:01' }]), (error) => {
    assert.equal(error.code, 'duration-unconfirmed');
    assert.equal(error.details.field, 'itens.0.duracaoConfirmada');
    return true;
  });
  await save([{ queda: '2026-08-03T09:00', retorno: '2026-08-06T09:01', duracaoConfirmada: true }]);
  assert.equal((await env.geradorEntries.entriesAt(MONTH)).ocorrencias[0].duracaoConfirmada, true);
});

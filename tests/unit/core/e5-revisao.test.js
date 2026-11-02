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

test('REV-E5-M1 pesos: folga de 0,001 p.p. (100,0051% recusado); 4 casas normalizadas com AVISO; 15 casas sem aviso (DA-55)', () => {
  const base = calcInputLixo(fixtureLixo(MONTH));
  assert.ok(!codes(calculateLixo(base)).includes('pesos-normalizados'), 'as 15 casas da fixture só diferem pelo arredondamento');
  const typo = {
    ...base,
    params: { ...base.params, pesoG12: '19.6140', pesoVia: '26.5297', pesoDividido: '36.8317', pesoContrato: '17.0297' },
  };
  assert.throws(() => calculateLixo(typo), code('calculation-blocked'));
  const four = {
    ...base,
    params: { ...base.params, pesoG12: '19.6040', pesoDividido: '36.8317', pesoContrato: '17.0297', pesoVia: '26.5347' },
  };
  assert.ok(codes(calculateLixo(four)).includes('pesos-normalizados'));
});

test('REV-E5-M2 peso usado negativo e total negativo de cliente saem como AVISO (DA-56, aberta); o SIGA calcula igual', () => {
  const base = calcInputLixo(fixtureLixo(MONTH));
  const negative = {
    ...base,
    params: { ...base.params, pesoG12: '5', ajustePesoG12: '-10', pesoDividido: '51.4356', ajustePesoDividido: '10' },
  };
  const result = calculateLixo(negative);
  assert.ok(codes(result).includes('peso-negativo'));
  assert.ok(codes(result).includes('total-negativo'));
  assert.equal(result.totalCobradoCentavos, result.totalCentavos);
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
    assert.equal(error.code, 'calculation-outdated');
    assert.match(error.message, /Recuse este pedido de fechamento/);
    return true;
  });
});

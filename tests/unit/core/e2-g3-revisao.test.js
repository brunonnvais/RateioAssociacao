// E2 — achados da revisão independente (docs/auditoria/e2.md, seção 4), cada um com o cenário que falhava. Clientes CLI-xx;
// valores da fixture de aceite de set/2026 ou inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { calculateG3 } from '../../../src/server/core/g3/calculation.js';
import { calcInput, fixtureAceite } from '../../aceite/montar-g3.js';

const code = (expected) => (error) => error.code === expected;
const avisos = (result) => result.avisos.map((a) => a.codigo);

test('REV-E2-M1 cancelar vigência não pode reabrir um papel que outro item já tem no período (409); o cálculo recusa papel duplicado', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const save = (input, options = {}) =>
    env.passThrough(() => env.g3Setup.save(operador, 'categorias', { justificativa: 'x', ...input }, options, 'c'));
  await save({ nome: 'ML A', entraEmA: true, papel: 'MERCADO_LIVRE', ordem: 1, inicio: '2026-11' });
  const [itemA] = (await env.g3Setup.list(operador, '2026-11')).categorias;
  await save({ nome: 'ML A', entraEmA: true, papel: null, ordem: 1, inicio: '2027-01' }, { id: itemA.id, version: itemA.ultimaVigenciaId });
  await save({ nome: 'ML B', entraEmA: true, papel: 'MERCADO_LIVRE', ordem: 2, inicio: '2027-01' });
  const second = (await env.g3SetupStore.listVigencias('categoria')).find((row) => row.itemId === itemA.id && row.inicio === '2027-01');
  await assert.rejects(
    env.g3Setup.cancelVigencia(operador, 'categorias', { id: second.id, justificativa: 'Errado' }, 'c'),
    code('duplicate-role'),
  );
  assert.deepEqual(
    (await env.g3Setup.setupAt('2027-01')).categorias.filter((c) => c.papel === 'MERCADO_LIVRE').map((c) => c.nome),
    ['ML B'],
    'continua um só item no papel',
  );

  // Defesa no núcleo: se o cadastro chegasse com dois itens no mesmo papel, o cálculo não escolhe "o primeiro".
  const input = calcInput(fixtureAceite('2026-09'));
  input.setup.categorias.push({ ...input.setup.categorias.find((c) => c.papel === 'MERCADO_LIVRE'), id: 'cat-dup', nome: 'ML duplicado' });
  assert.throws(
    () => calculateG3(input),
    (error) => error.code === 'calculation-blocked' && /mesmo papel \(MERCADO_LIVRE\)/.test(error.message),
  );
});

test('REV-E2-M2 a foto do fechamento leva o cadastro do cliente que valia no mês (grupo, imposto/NF, códigos do G3), fora do hash', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG3Fixture(env, fixtureAceite('2026-09'));
  const calc = await env.g3Calc.calculate(operador, '2026-09', 'c');
  await env.competences.sendToReview(operador, '2026-09', 'G3', 'c');
  await env.passThrough(() => env.competences.requestClose(operador, '2026-09', 'G3', 'c'));
  const foto = await env.g3CalcStore.latestSnapshot('2026-09', 'G3');
  assert.equal(foto.hash, calc.hash, 'o cadastro do cliente não muda o hash do cálculo');
  assert.deepEqual(
    foto.entradas.cadastroClientes.map((c) => [c.nome, c.grupos.length]).sort(),
    ['CLI-01', 'CLI-02', 'CLI-03', 'CLI-04', 'CLI-05', 'CLI-06'].map((nome) => [nome, 1]).sort(),
  );
});

test('REV-E2-B1 relógio de tabela de divisão sem leitura e sem divisão no mês não bloqueia (valor zero)', () => {
  const input = calcInput(fixtureAceite('2026-09'));
  input.entries.relogios = input.entries.relogios.filter((row) => row.relogioId !== 'rel6');
  input.params.distribuicoes['g3.vestiario'] = null;
  const result = calculateG3(input);
  assert.ok(avisos(result).includes('relogio-sem-leitura'));
});

test('REV-E2-B2/B3 avisos: ML do mês vazio, cliente da base fora dos consumos, ajuste AC sem base AJ9, CM % vazio', () => {
  const fx = fixtureAceite('2026-09');
  const ml = calcInput(fx);
  ml.params.mlFonte = 'DO_MES';
  ml.entries.custos = ml.entries.custos.filter((row) => row.categoriaId !== 'cat-2'); // Mercado Livre
  assert.ok(avisos(calculateG3(ml)).includes('ml-do-mes-vazio'));

  const base = calcInput(fx);
  base.params.clienteBaseMenos85 = 'CLI-06'; // não está nos consumos
  assert.ok(avisos(calculateG3(base)).includes('base-menos-85-fora'));

  const regra = calcInput(fx, { cmFonte: 'REGRA' });
  regra.entries.mes.baseAj9 = null;
  assert.ok(avisos(calculateG3(regra)).includes('ajuste-ac-sem-base'));

  const pct = calcInput(fx);
  pct.entries.consumos[0].cmPct = null;
  const result = calculateG3(pct);
  const aviso = result.avisos.find((a) => a.codigo === 'cm-pct-vazio');
  assert.equal(aviso.clienteId, 'CLI-01', 'o serviço troca o id pelo nome; o núcleo não conhece nomes');
});

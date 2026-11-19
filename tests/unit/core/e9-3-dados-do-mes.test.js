// E9.3 (DA-81, Bruno, 19/11/2026): dado do mês é lançamento na competência aberta, sem aprovação; a regra (parâmetro com
// vigência) continua com aprovação. O preço do diesel (C8) e as pesagens do lixo passam a ser lançados no mês; vazio = o
// parâmetro vigente, e o hash dos meses sem lançamento não muda. Clientes CLI-xx (fixtures de aceite).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadGeradorFixture, loadLixoFixture } from '../../helpers/e5-fixture.js';
import { fixtureGerador, fixtureLixo } from '../../aceite/montar-gerador-lixo.js';

const MONTH = '2026-08';
const code = (expected) => (error) => error.code === expected;
const pending = async (env) => (await env.approvalStore.list({ status: 'pending' })).length;

test('DM-001 gerador: o diesel do mês vale no lugar do parâmetro, sem pedido de aprovação; vazio = o parâmetro e o mesmo hash', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadGeradorFixture(env, fixtureGerador(MONTH));
  const base = await env.geradorCalc.calculate(operador, MONTH, 'c');
  assert.equal(base.resultado.totalCobradoCentavos, '156164');

  // Gravar a seção vazia não muda o cálculo (nem o hash): continua atual.
  const save = async (values) =>
    env.geradorEntries.save(operador, MONTH, 'valores', values, (await env.geradorEntries.entriesAt(MONTH)).version, 'c');
  const before = await pending(env);
  await save({ precoDiesel: '' });
  assert.equal((await env.geradorCalc.get(operador, MONTH)).calculo.atual, true);

  // O diesel do mês (o dobro do parâmetro da fixture) muda o total na hora, sem passar pela fila.
  const param = await env.parameters.valueAt('gerador.preco_diesel', MONTH);
  const doubled = String(Number(param) * 2).replace('.', ',');
  await save({ precoDiesel: doubled });
  assert.equal(await pending(env), before, 'nenhum pedido de aprovação novo');
  assert.equal((await env.geradorCalc.get(operador, MONTH)).calculo.atual, false);
  const monthly = await env.geradorCalc.calculate(operador, MONTH, 'c');
  assert.notEqual(monthly.resultado.totalCobradoCentavos, base.resultado.totalCobradoCentavos);
  assert.ok(BigInt(monthly.resultado.totalCobradoCentavos) > BigInt(base.resultado.totalCobradoCentavos));

  // O mesmo valor do parâmetro, lançado no mês, dá o mesmo total (só o hash registra que veio do mês).
  await save({ precoDiesel: param.replace('.', ',') });
  const same = await env.geradorCalc.calculate(operador, MONTH, 'c');
  assert.equal(same.resultado.totalCobradoCentavos, base.resultado.totalCobradoCentavos);
  assert.notEqual(same.hash, base.hash);
});

test('DM-002 gerador: diesel negativo ou texto recusado; sem parâmetro e sem lançamento, o cálculo pede "lance no mês"', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await env.competences.open(operador, MONTH, 'c');
  const save = async (values) =>
    env.geradorEntries.save(operador, MONTH, 'valores', values, (await env.geradorEntries.entriesAt(MONTH)).version, 'c');
  await assert.rejects(save({ precoDiesel: '-1' }), code('invalid-value'));
  await assert.rejects(save({ precoDiesel: 'seis' }), (error) => error.details.field === 'precoDiesel');
  await assert.rejects(env.geradorCalc.calculate(operador, MONTH, 'c'), (error) => {
    assert.equal(error.code, 'calculation-blocked');
    assert.ok(error.details.erros.some((e) => /Preço médio do diesel \(lance no mês\)/.test(e)));
    return true;
  });
  await save({ precoDiesel: '6,49' });
  assert.deepEqual((await env.geradorEntries.entriesAt(MONTH)).valores, { precoDiesel: '6.49' });
  await assert.rejects(env.geradorCalc.calculate(operador, MONTH, 'c'), (error) => {
    assert.ok(!error.details.erros.some((e) => /diesel/.test(e)), 'o diesel do mês cobre o parâmetro que falta');
    return true;
  });
});

test('DM-003 lixo: as pesagens do mês valem no lugar dos parâmetros, sem aprovação; vazias = os parâmetros e o mesmo hash', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo(MONTH));
  const base = await env.lixoCalc.calculate(operador, MONTH, 'c');
  assert.equal(base.resultado.totalCobradoCentavos, '2504660');
  const save = async (values) =>
    env.lixoEntries.save(operador, MONTH, 'pesagens', values, (await env.lixoEntries.entriesAt(MONTH)).version, 'c');
  const before = await pending(env);

  await save({ pesagemG12: '', pesagemClienteG2g3: '', pesagemClienteContrato: '', pesagemVia: '' });
  assert.equal((await env.lixoCalc.get(operador, MONTH)).calculo.atual, true);

  // As mesmas pesagens do parâmetro, lançadas no mês: o mesmo total.
  const read = async (key) => (await env.parameters.valueAt(key, MONTH)).replace('.', ',');
  const same = {
    pesagemG12: await read('lixo.pesagem_g12'),
    pesagemClienteG2g3: await read('lixo.pesagem_cliente_g2g3'),
    pesagemClienteContrato: await read('lixo.pesagem_cliente_contrato'),
    pesagemVia: await read('lixo.pesagem_via'),
  };
  await save(same);
  assert.equal(await pending(env), before, 'nenhum pedido de aprovação novo');
  const again = await env.lixoCalc.calculate(operador, MONTH, 'c');
  assert.equal(again.resultado.totalCobradoCentavos, base.resultado.totalCobradoCentavos);

  // Outra pesagem da Via muda a divisão (o total do mês continua o mesmo: a pesagem só divide).
  await save({ ...same, pesagemVia: '1' });
  const other = await env.lixoCalc.calculate(operador, MONTH, 'c');
  assert.notDeepEqual(
    other.resultado.linhas.map((l) => l.centavos),
    base.resultado.linhas.map((l) => l.centavos),
  );
  await assert.rejects(save({ ...same, pesagemVia: '-5' }), code('invalid-value'));
});

test('DM-004 o fechamento continua travando: lixo fechado recusa gravar pesagem', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo(MONTH));
  await env.lixoCalc.calculate(operador, MONTH, 'c');
  await env.competences.sendToReview(operador, MONTH, 'LIXO', 'c');
  const id = await env.submit(() => env.competences.requestClose(operador, MONTH, 'LIXO', 'c'));
  await env.approve(id);
  const { version } = await env.lixoEntries.entriesAt(MONTH);
  await assert.rejects(env.lixoEntries.save(operador, MONTH, 'pesagens', { pesagemVia: '10' }, version, 'c'), code('closed'));
});

test('PAP-001 parâmetros: o papel ("cliente com contrato fixo", "cliente dividido G2/G3") vem com o cliente do cadastro que o ocupa', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const fx = fixtureLixo(MONTH);
  await loadLixoFixture(env, fx);
  const { items } = await env.parameters.list(operador, MONTH);
  const of = (key) => items.find((item) => item.definition.key === key);
  const contrato = of('lixo.cliente_contrato').vigente.texto;
  const dividido = of('lixo.cliente_g2g3').vigente.texto;
  assert.match(contrato, /^CLI-\d+$/);
  assert.deepEqual(of('lixo.pesagem_cliente_contrato').papel, { rotulo: 'Cliente com contrato fixo', cliente: contrato });
  assert.deepEqual(of('lixo.contrato_valor').papel, { rotulo: 'Cliente com contrato fixo', cliente: contrato });
  assert.deepEqual(of('lixo.pesagem_cliente_g2g3').papel, { rotulo: 'Cliente dividido entre G2 e G3', cliente: dividido });
  assert.equal(of('lixo.pesagem_via').papel, undefined, 'sem papel, nada a mostrar');

  // Mês sem o parâmetro do papel: o papel aparece sem cliente.
  const { items: before } = await env.parameters.list(operador, '2026-01');
  assert.deepEqual(before.find((item) => item.definition.key === 'lixo.contrato_valor').papel, {
    rotulo: 'Cliente com contrato fixo',
    cliente: null,
  });
});

test('DM-005 o padrão do mês (revisão, M2 e B1): o parâmetro que vale com o campo vazio e os clientes dos papéis', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const fx = fixtureLixo(MONTH);
  await loadLixoFixture(env, fx);
  const lixo = await env.lixoCalc.monthDefaults(MONTH);
  assert.equal(lixo.pesagens.pesagemVia, await env.parameters.valueAt('lixo.pesagem_via', MONTH));
  assert.deepEqual(lixo.papeis, { pesagemClienteG2g3: fx.clienteDividido, pesagemClienteContrato: fx.clienteContrato });
  assert.deepEqual((await env.lixoCalc.monthDefaults('2026-01')).papeis, { pesagemClienteG2g3: null, pesagemClienteContrato: null });

  await loadGeradorFixture(env, fixtureGerador(MONTH));
  assert.deepEqual(await env.geradorCalc.monthDefaults(MONTH), {
    precoDiesel: await env.parameters.valueAt('gerador.preco_diesel', MONTH),
  });
  void operador;
});

// NSI-28 (SIGA v39.51): dois modelos do comunicado do ABL — "Serviço realizado" e "Serviço programado" (aviso prévio, assunto
// "COMUNICADO PRÉVIO") —, a escolha gravada no lançamento e o campo {{mesAno}} tirado da data do lançamento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';
import { assuntoDo, mesAnoDe } from '../../../src/server/core/abl/lancamentos-service.js';

const PROGRAMADO = 'Aviso: será realizado(a) {{descricao}} em {{mesAno}}. Cliente: {{cliente}} — R$ {{valor}} ({{numOps}}).';

test('NSI28-01 {{mesAno}} pela data do lançamento; assunto do aviso prévio', () => {
  assert.equal(mesAnoDe('2026-12-05'), 'dezembro/2026');
  assert.equal(mesAnoDe('2027-01-31'), 'janeiro/2027');
  assert.equal(mesAnoDe('2026-03-01'), 'março/2026');
  assert.equal(
    assuntoDo('PROGRAMADO', { mes: '2026-12', numero: 'OPS-2026-0001', cliente: 'CLI-01' }),
    'COMUNICADO PRÉVIO — OPS-2026-0001 — CLI-01',
  );
  assert.match(
    assuntoDo('REALIZADO', { mes: '2026-12', numero: 'OPS-2026-0001', cliente: 'CLI-01' }),
    /^Rateio ABL 12\/2026 — OPS-2026-0001 — CLI-01$/,
  );
});

test('NSI28-02 um modelo ativo POR TIPO; o lançamento escolhe o modelo; o padrão é "realizado"; a troca vai pela fila', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { lancamento } = await loadAblFixture(env);
  const month = (await lancamento()).data.slice(0, 7);
  const vig = { inicio: month, justificativa: 'Modelo do aviso prévio' };

  // Um segundo modelo REALIZADO ativo é recusado (DA-58); um PROGRAMADO ativo, aceito.
  await assert.rejects(
    env.ablSetup.save(operador, 'modelos', { nome: 'Outro realizado', texto: 'x {{cliente}}', ordem: 2, ...vig }, {}, 'c'),
    (e) => e.code === 'one-active-model',
  );
  await assert.rejects(
    env.ablSetup.save(operador, 'modelos', { nome: 'Tipo errado', texto: 'x', tipo: 'OUTRO', ordem: 2, ...vig }, {}, 'c'),
    (e) => e.code === 'invalid-type',
  );
  await env.passThrough(() =>
    env.ablSetup.save(operador, 'modelos', { nome: 'Aviso prévio', texto: PROGRAMADO, tipo: 'PROGRAMADO', ordem: 2, ...vig }, {}, 'c'),
  );
  await assert.rejects(
    env.ablSetup.save(operador, 'modelos', { nome: 'Outro aviso', texto: 'y', tipo: 'PROGRAMADO', ordem: 3, ...vig }, {}, 'c'),
    (e) => e.code === 'one-active-model',
  );

  // Sem escolha = realizado (o de antes).
  const realizado = await env.abl.create(operador, await lancamento(), 'c');
  await assert.rejects(env.abl.create(operador, { ...(await lancamento()), comunicadoTipo: 'X' }, 'c'), (e) => e.code === 'invalid-type');
  const programado = await env.abl.create(operador, { ...(await lancamento()), comunicadoTipo: 'PROGRAMADO' }, 'c');
  const { lancamentos } = await env.abl.list(operador, month);
  const r = lancamentos.find((l) => l.id === realizado.id);
  const p = lancamentos.find((l) => l.id === programado.id);
  assert.equal(r.comunicadoTipo, 'REALIZADO');
  assert.match(r.participantes[0].comunicado, /^Cliente: /, 'o modelo realizado da fixture');
  assert.match(r.participantes[0].assunto, /^Rateio ABL /);
  assert.equal(p.comunicadoTipo, 'PROGRAMADO');
  assert.equal(p.comunicadoRotulo, 'Serviço programado (aviso prévio)');
  const [, mesNome] = /em (\p{L}+\/\d{4})\./u.exec(p.participantes[0].comunicado) ?? [];
  assert.equal(mesNome, mesAnoDe((await lancamento()).data), '{{mesAno}} trocado');
  assert.match(p.participantes[0].assunto, /^COMUNICADO PRÉVIO — OPS-/);

  // Trocar o comunicado de um lançamento é alteração: vai pela fila (DA-53), com o "de → para" na trilha.
  const input = { ...(await lancamento()), comunicadoTipo: 'REALIZADO', justificativa: 'Serviço já feito' };
  const sent = await env.submit(() => env.abl.update(operador, programado.id, input, 1, 'c'));
  const request = await env.approvalStore.get(sent);
  assert.equal(request.payload.before.Comunicado, 'Serviço programado (aviso prévio)');
  assert.equal(request.payload.after.Comunicado, 'Serviço realizado');
});

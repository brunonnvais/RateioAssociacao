// NSI-37 (SIGA v39.50): o CV do cliente no gerador e no lixo tem no máximo 4 dígitos numéricos — no servidor (cadastro e carga
// do SIGA, que lista o que não cabe) e na tela. A UC do G3/G1+G2 continua livre (até 40 caracteres).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { cvCurtoValido, exigeCvCurto } from '../../../src/shared/codigo-cliente.js';

test('NSI37-01 a regra: só CV de gerador e lixo; 1 a 4 dígitos', () => {
  assert.equal(exigeCvCurto('GERADOR', 'CV'), true);
  assert.equal(exigeCvCurto('LIXO', 'CV'), true);
  assert.equal(exigeCvCurto('G3', 'UC'), false);
  assert.equal(exigeCvCurto('G1G2', 'CV'), false);
  for (const ok of ['1', '2192', '0042']) assert.equal(cvCurtoValido(ok), true, ok);
  for (const bad of ['', '12345', '21A2', '2 19', '-219', '21.9']) assert.equal(cvCurtoValido(bad), false, bad);
});

test('NSI37-02 cadastro do cliente: CV de 5 dígitos no gerador é recusado; UC longa no G3 continua aceita', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await env.passThrough(() => env.registry.createGroup(operador, { codigo: 'G3', nome: 'Galpão 3' }, 'c'));
  const [grupo] = await env.registryStore.listGroups();
  const base = { nome: 'CLI-77', grupos: [{ grupo: grupo.id, inicio: '2026-01' }] };
  await assert.rejects(
    env.registry.createClient(operador, { ...base, codigos: [{ rateio: 'GERADOR', tipo: 'CV', codigo: '21920', inicio: '2026-01' }] }, 'c'),
    (e) => e.code === 'invalid-cv' && /no máximo 4 dígitos/.test(e.message),
  );
  await assert.rejects(
    env.registry.createClient(operador, { ...base, codigos: [{ rateio: 'LIXO', tipo: 'CV', codigo: '22A9', inicio: '2026-01' }] }, 'c'),
    (e) => e.code === 'invalid-cv',
  );
  await env.passThrough(() =>
    env.registry.createClient(
      operador,
      {
        ...base,
        codigos: [
          { rateio: 'GERADOR', tipo: 'CV', codigo: '2192', inicio: '2026-01' },
          { rateio: 'G3', tipo: 'UC', codigo: 'UC-0000-1111-2222-3333', inicio: '2026-01' },
        ],
      },
      'c',
    ),
  );
  const client = await env.registryStore.findClientByShortName('CLI-77');
  assert.equal(client.codigos.length, 2);
});

test('NSI37-03 carga do SIGA: lista o CV do gerador/lixo que não cabe em 4 dígitos (e não grava)', async () => {
  const { readFileSync } = await import('node:fs');
  const backup = JSON.parse(readFileSync(new URL('../../fixtures/siga-backup-ficticio.json', import.meta.url), 'utf8'));
  const gerador = JSON.parse(backup.dados.gerador_meses);
  gerador['2026-09'].clientes[1].cv = '21920';
  backup.dados.gerador_meses = JSON.stringify(gerador);
  const env = await createE1World();
  const plan = await env.cargaSiga.preview(env.as('operador'), { backup, inicio: '2026-10' });
  assert.ok(
    plan.erros.some((e) => /CV de CLI-11 \(GERADOR\) "21920": no máximo 4 dígitos/.test(e)),
    plan.erros.join(' | '),
  );
});

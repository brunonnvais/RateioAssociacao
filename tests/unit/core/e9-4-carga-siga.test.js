// E9.4 (DA-82): carga inicial do SIGA a partir do backup JSON — leitura, prévia, UM pedido e a aplicação na aprovação.
// Só o backup FICTÍCIO (tests/fixtures/siga-backup-ficticio.json, clientes CLI-xx, e-mails @exemplo.test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createE1World } from '../../helpers/e1-world.js';
import { readSigaBackup, decimalText } from '../../../src/server/core/carga-siga/siga-backup.js';
import { foldName, groupCodeOf } from '../../../src/server/core/carga-siga/carga-service.js';

const BACKUP = JSON.parse(readFileSync(new URL('../../fixtures/siga-backup-ficticio.json', import.meta.url), 'utf8'));
const INICIO = '2026-10';
const code = (expected) => (error) => error.code === expected;
const clone = (value) => JSON.parse(JSON.stringify(value));
const withKey = (key, value) => {
  const copy = clone(BACKUP);
  copy.dados[key] = JSON.stringify(value);
  return copy;
};

test('CARGA-001 leitura: só backup do SIGA; nomes com as origens; o mês mais novo do gerador; frações em %; o resto ignorado', () => {
  assert.throws(() => readSigaBackup({ app: 'OUTRO', dados: {} }), /não é um backup do SIGA/);
  assert.throws(() => readSigaBackup({ app: 'SIGA', dados: { rateios_areas: '{quebrado' } }), /não é um JSON válido/);
  const read = readSigaBackup(BACKUP);
  assert.deepEqual(read.grupos, ['G1', 'G3 Fria', 'Setor Geral']);
  assert.deepEqual(read.nomes.find((n) => n.nome === 'CLI-01').origens, ['ABL']);
  assert.deepEqual(read.nomes.find((n) => n.nome === 'CLI-02').origens, ['G1G2']);
  assert.deepEqual(read.nomes.find((n) => n.nome === 'cli-02').origens, ['ABL']);
  assert.deepEqual(read.nomes.find((n) => n.nome === 'CLI-06').origens, ['G3']);
  assert.equal(read.valores.find((v) => v.chave === 'gerador.litros_hora').valor, '93.2', 'o mês mais novo (set), não ago');
  assert.equal(read.valores.find((v) => v.chave === 'gerador.depreciacao_kw').valor, '0.222325293922249');
  assert.equal(read.valores.find((v) => v.chave === 'lixo.ajuste_peso_g12').valor, '10', '0,1 × 100 sem ruído de ponto flutuante');
  assert.deepEqual(
    read.distribuicoes.find((d) => d.chave === 'g3.vestiario').itens.map((i) => i.percentual),
    ['16.57', '50.38', '33.05'],
  );
  assert.deepEqual(
    read.fiscal.find((f) => f.cliente === 'CLI-01'),
    { cliente: 'CLI-01', emiteNf: true, pctImposto: '14.25' },
    'o lançamento mais novo',
  );
  assert.equal(read.contatos.find((c) => c.cliente === 'CLI-01').contatos[1].email, 'dois@exemplo.test');
  // Teste do Pedro de 12/12 (item 7): os dois papéis do lixo têm nome fixo no código do SIGA e viram parâmetro do tipo cliente.
  assert.equal(read.valores.find((v) => v.chave === 'lixo.cliente_g2g3').cliente, 'XODO');
  assert.equal(read.valores.find((v) => v.chave === 'lixo.cliente_contrato').cliente, 'SWIFT');
  assert.ok(read.naoImportado.some((n) => /CNPJ, razão social/.test(n)));
  assert.ok(!JSON.stringify(read).includes('cloro_foto'));
  assert.equal(decimalText(0.1 * 3), '0.3');
  assert.equal(foldName(' Cliente  Á '), 'cliente a');
  assert.equal(groupCodeOf('G3 Fria'), 'G3FRIA');
});

test('CARGA-002 prévia: junta as grafias (CLI-02 ganha de cli-02), marca o que falta e não grava nada', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const before = await env.approvalStore.list({});
  const plan = await env.cargaSiga.preview(operador, { backup: BACKUP, inicio: INICIO });
  assert.deepEqual(plan.erros, []);
  const names = plan.clientes.map((c) => c.nome);
  assert.ok(names.includes('CLI-02') && !names.includes('cli-02'));
  const cli02 = plan.clientes.find((c) => c.nome === 'CLI-02');
  assert.deepEqual(cli02.aliases, [{ origem: 'ABL', texto: 'cli-02' }]);
  assert.deepEqual(cli02.grupos, ['G1']);
  assert.deepEqual(
    plan.grupos.map((g) => g.codigo),
    ['G1', 'G3FRIA', 'SETORGERAL'],
  );
  assert.equal(plan.areas.length, 5);
  assert.deepEqual(
    plan.areas.find((a) => a.cliente === 'CLI-04'),
    { cliente: 'CLI-04', grupo: 'G3FRIA', pctFixo: '10' },
  );
  assert.deepEqual(plan.clientes.find((c) => c.nome === 'CLI-10').codigos, [{ rateio: 'GERADOR', tipo: 'CV', codigo: '2191' }]);
  assert.equal(plan.valores.find((v) => v.chave === 'g3.cliente_manutencao_designada').cliente, 'CLI-06');
  assert.equal((await env.approvalStore.list({})).length, before.length, 'a prévia não cria pedido');
  assert.equal((await env.registryStore.listGroups()).length, 0);

  // O mapa troca o destino de uma grafia (ex.: juntar CLI-09 ao CLI-08).
  const merged = await env.cargaSiga.preview(operador, { backup: BACKUP, inicio: INICIO, mapa: { 'CLI-09': 'CLI-08' } });
  assert.ok(!merged.clientes.some((c) => c.nome === 'CLI-09'));
  assert.deepEqual(merged.clientes.find((c) => c.nome === 'CLI-08').aliases, [{ origem: 'G3', texto: 'CLI-09' }]);
});

test('CARGA-003 confirmar: UM pedido (cadastro e parâmetros); nada muda antes; aprovado, cria tudo pelos casos de uso, com a trilha', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const id = await env.submit(() =>
    env.cargaSiga.submit(
      operador,
      { backup: BACKUP, inicio: INICIO, justificativa: 'Carga inicial do SIGA', arquivo: 'SIGA-backup.json' },
      'c',
    ),
  );
  const pending = await env.approvalStore.list({ status: 'pending' });
  assert.equal(pending.length, 1);
  const request = await env.approvalStore.get(id);
  assert.equal(request.module, 'carga-siga');
  assert.deepEqual(
    request.payload.steps.map((s) => s.kind),
    ['cadastro', 'parametros'],
  );
  assert.equal(request.payload.after['Mês inicial das vigências'], '10/2026');
  assert.match(request.payload.after.Contatos, /^3 contato\(s\) de 2 cliente\(s\)$/);
  assert.ok(!JSON.stringify(request.payload.after).includes('@exemplo.test'), 'o resumo do aprovador não mostra e-mail');
  assert.equal((await env.registryStore.listGroups()).length, 0, 'nada muda antes da aprovação');

  // Quem pediu não aprova; o APROVADOR decide as duas etapas.
  await assert.rejects(env.approve(id, 'operador'));
  await env.approve(id);
  assert.equal((await env.approvalStore.get(id)).status, 'pending', 'falta a etapa de parâmetros');
  await env.approve(id);
  assert.equal((await env.approvalStore.get(id)).status, 'approved');

  const groups = await env.registryStore.listGroups();
  assert.deepEqual(groups.map((g) => g.code).sort(), ['G1', 'G3FRIA', 'SETORGERAL']);
  const cli01 = await env.registryStore.findClientByShortName('CLI-01');
  const full = cli01; // o cadastro gravado (grupos e regra fiscal com vigência)
  assert.deepEqual(
    full.grupos.map((g) => [groups.find((x) => x.id === g.grupoId).code, g.inicio]),
    [
      ['G1', INICIO],
      ['SETORGERAL', INICIO],
    ],
  );
  assert.deepEqual(
    full.fiscal.map((f) => [f.emiteNf, f.pctImposto, f.inicio]),
    [[true, '14.25', INICIO]],
  );
  assert.equal((await env.registryStore.getContacts(cli01.id)).length, 2);
  assert.deepEqual(await env.registryStore.findAlias('ABL', 'cli-02'), {
    clientId: (await env.registryStore.findClientByShortName('CLI-02')).id,
  });

  assert.equal(await env.parameters.valueAt('gerador.preco_diesel', INICIO), '6.9534');
  assert.equal(await env.parameters.valueAt('abl.tx_adm_padrao', INICIO), '15');
  assert.equal(await env.parameters.valueAt('g3.base_modo', INICIO), 'COMO_PLANILHA');
  assert.equal(
    await env.parameters.valueAt('g3.cliente_manutencao_designada', INICIO),
    (await env.registryStore.findClientByShortName('CLI-06')).id,
  );
  assert.equal(await env.parameters.valueAt('gerador.preco_diesel', '2026-09'), null, 'só a partir do mês inicial');
  const vestiario = await env.parameters.distributionAt('g3.vestiario', INICIO);
  assert.deepEqual(
    vestiario.map((i) => i.percentual),
    ['16.57', '50.38', '33.05'],
  );
  const lixo = await env.parameters.distributionAt('lixo.clientes', INICIO);
  assert.deepEqual(
    lixo.map((i) => i.extras.ajusteAdm),
    ['10', '-10'],
  );
  const setup = await env.ablSetup.setupAt(INICIO);
  assert.equal(setup.areas.length, 5);

  // Trilha: cada gravação aponta para o pedido.
  const entries = await env.world.audit.list({});
  const fromLoad = entries.filter((e) => e.context?.approvalRef === id);
  assert.ok(fromLoad.some((e) => e.entityType === 'client'));
  assert.ok(fromLoad.some((e) => e.entityType === 'parameter'));
  assert.ok(fromLoad.some((e) => e.entityType === 'carga-siga' && e.context.origin === 'Carga inicial do SIGA'));
});

test('CARGA-004 erros: tabela que não soma 100, mês inválido e arquivo que não é do SIGA impedem o envio', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const g3 = JSON.parse(BACKUP.dados.energia_g3_meses);
  g3[0].rs.dist.rel6['CLI-08'] = 0.3;
  const plan = await env.cargaSiga.preview(operador, { backup: withKey('energia_g3_meses', g3), inicio: INICIO });
  assert.ok(plan.erros.some((e) => /precisa dar exatamente 100%/.test(e)));
  await assert.rejects(
    env.cargaSiga.submit(operador, { backup: withKey('energia_g3_meses', g3), inicio: INICIO, justificativa: 'x' }, 'c'),
    code('plan-errors'),
  );
  await assert.rejects(env.cargaSiga.preview(operador, { backup: BACKUP, inicio: '2026-13' }), code('invalid-month'));
  await assert.rejects(env.cargaSiga.preview(operador, { backup: { app: 'X' }, inicio: INICIO }), code('invalid-backup'));
  await assert.rejects(
    env.cargaSiga.submit(operador, { backup: BACKUP, inicio: INICIO, justificativa: ' ' }, 'c'),
    code('justification-required'),
  );
  // Juntar duas grafias que estão na mesma tabela: o cliente apareceria duas vezes.
  const twice = await env.cargaSiga.preview(operador, { backup: BACKUP, inicio: INICIO, mapa: { 'CLI-07': 'CLI-06' } });
  assert.ok(twice.erros.some((e) => /aparece duas vezes/.test(e)));
  assert.equal((await env.approvalStore.list({ status: 'pending' })).length, 0);
});

test('CARGA-005 permissão: só quem cadastra cliente, contatos, parâmetros e áreas do ABL; segunda carga com cliente existente o reaproveita', async () => {
  const env = await createE1World();
  await assert.rejects(
    env.cargaSiga.preview(env.as('financeiro'), { backup: BACKUP, inicio: INICIO }),
    (error) => error.name === 'AccessDeniedError',
  );
  await env.seedClients(1);
  const plan = await env.cargaSiga.preview(env.as('operador'), { backup: BACKUP, inicio: INICIO });
  assert.equal(plan.clientes.find((c) => c.nome === 'CLI-01').existe, true);
  assert.ok(plan.grupos.length >= 3);
});

test('CARGA-006 segunda carga sobre base com dados: cliente existente não muda; parâmetro com vigência no mesmo mês vira erro na prévia', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const id = await env.submit(() =>
    env.cargaSiga.submit(operador, { backup: BACKUP, inicio: INICIO, justificativa: 'Primeira carga' }, 'c'),
  );
  await env.approve(id);
  await env.approve(id);

  const again = await env.cargaSiga.preview(operador, { backup: BACKUP, inicio: INICIO });
  assert.ok(again.clientes.every((c) => c.existe));
  assert.deepEqual(again.areas, [], 'as áreas dos clientes existentes ficam de fora');
  const cli01 = again.clientes.find((c) => c.nome === 'CLI-01');
  assert.deepEqual([cli01.fiscal, cli01.contatos, cli01.aliases, cli01.grupos], [null, [], [], []]);
  assert.ok(again.naoImportado[0].startsWith('Clientes que já existem no Pulso não mudam'));
  assert.ok(again.erros.some((e) => /Preço médio do diesel: A nova vigência precisa começar depois de 10\/2026/.test(e)));

  const later = await env.cargaSiga.preview(operador, { backup: BACKUP, inicio: '2026-11' });
  assert.deepEqual(later.erros, []);
});

test('CARGA-007 backup "sujo" (revisão, A1/M1/M2): o que a tela recusaria vira erro ou "não entra" na PRÉVIA, nunca na aprovação', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const dirty = clone(BACKUP);
  const areas = JSON.parse(dirty.dados.rateios_areas);
  areas.G1.push({ nome: 'CLI-20', percentualFixo: 150 }, { nome: 'CLI-21', percentualFixo: 0 });
  dirty.dados.rateios_areas = JSON.stringify(areas);
  const contatos = JSON.parse(dirty.dados.rateios_contatos);
  contatos['CLI-03'].push({ nome: '', email: 'semnome@exemplo.test' }, { nome: 'Sem e-mail válido', email: 'nao-e-email' });
  dirty.dados.rateios_contatos = JSON.stringify(contatos);
  const lancamentos = JSON.parse(dirty.dados.rateios_lancamentos);
  lancamentos.push({ data: '2026-10-01', clientes: [{ nome: 'CLI-03', notaFiscal: true, pctImposto: 120 }] });
  dirty.dados.rateios_lancamentos = JSON.stringify(lancamentos);
  const lixo = JSON.parse(dirty.dados.lixo_meses);
  lixo['2026-09'].admPct = 150;
  dirty.dados.lixo_meses = JSON.stringify(lixo);
  // G3: o mês mais novo sem o rs (no SIGA ele nasce sob demanda): vale o anterior que tem.
  const g3 = JSON.parse(dirty.dados.energia_g3_meses);
  g3.push({ mes: '2026-10', clientes: [{ nome: 'CLI-06' }] });
  dirty.dados.energia_g3_meses = JSON.stringify(g3);

  const plan = await env.cargaSiga.preview(operador, { backup: dirty, inicio: INICIO });
  assert.ok(plan.erros.some((e) => /CLI-20 no grupo G1: % fixo precisa ser maior que 0 e menor que 100/.test(e)));
  assert.ok(plan.erros.some((e) => /Regra fiscal de CLI-03: o % de imposto precisa ser menor que 100/.test(e)));
  assert.ok(plan.erros.some((e) => /Taxa de administração do lixo .*fora da faixa/.test(e)));
  assert.ok(plan.naoImportado.some((n) => /CLI-21 em G1: % fixo vazio ou zero/.test(n)));
  assert.equal(plan.naoImportado.filter((n) => /Contato de CLI-03 sem nome ou com e-mail inválido/.test(n)).length, 2);
  assert.equal(plan.clientes.find((c) => c.nome === 'CLI-03').contatos.length, 1);
  assert.ok(
    plan.valores.some((v) => v.chave === 'g3.vestiario' || v.chave === 'g3.base_modo'),
    'o G3 veio do mês anterior com rs',
  );
  assert.ok(plan.distribuicoes.some((d) => d.chave === 'g3.vestiario'));

  // M2: cliente existente com outro acento é o mesmo cliente (não cria outro).
  await env.passThrough(() => env.registry.createGroup(operador, { codigo: 'GX', nome: 'Grupo X' }, 'c'));
  const gx = (await env.registryStore.listGroups()).find((g) => g.code === 'GX').id;
  await env.passThrough(() =>
    env.registry.createClient(operador, { nome: 'Clíente Acento', grupos: [{ grupo: gx, inicio: '2026-01' }] }, 'c'),
  );
  const accent = clone(BACKUP);
  const g1g2 = JSON.parse(accent.dados.energia_meses);
  g1g2[0].clientes.push({ nome: 'Cliente Acento', kwh: 1 });
  accent.dados.energia_meses = JSON.stringify(g1g2);
  const again = await env.cargaSiga.preview(operador, { backup: accent, inicio: INICIO });
  const same = again.clientes.find((c) => c.variantes.some((v) => v.nome === 'Cliente Acento'));
  assert.deepEqual([same.nome, same.existe], ['Clíente Acento', true]);
});

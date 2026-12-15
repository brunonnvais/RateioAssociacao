// NSI-34 (SIGA v39.46): edição do rateio lançado — prévia do recálculo (m² de hoje, tx adm. padrão), "alterado após o
// lançamento", "a cobrar" desde o original e "m² desatualizado" — e o Setor Geral automático (soma dos grupos, só leitura,
// com aviso quando a área digitada antes não bate). A regra DA-21 (um grupo de origem por cliente) não muda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { applySetorGeral, setorGeralRule } from '../../../src/server/core/abl/setor-geral.js';

const MES = '2026-10';
const vig = { inicio: MES, justificativa: 'Cenário do NSI-34' };

test('NSI34-01 regra pura: soma das áreas, % fixo mantido, aviso do digitado que não bate, desmarcado herdado', () => {
  const groups = [
    { id: 'g-sg', code: 'SG', name: 'Setor Geral' },
    { id: 'g-a', code: 'A', name: 'Grupo A' },
    { id: 'g-b', code: 'B', name: 'Grupo B' },
  ];
  assert.equal(setorGeralRule({ grupo: null, somados: 'A,B' }, groups), null, 'sem o grupo: desligada');
  assert.equal(setorGeralRule({ grupo: 'SG', somados: '' }, groups), null, 'sem somados: desligada');
  const rule = setorGeralRule({ grupo: 'sg', somados: 'A, B, X' }, groups);
  assert.deepEqual(rule, { grupoId: 'g-sg', somados: ['g-a', 'g-b'], rotulo: 'Grupo A + Grupo B', faltando: ['X'] });

  const area = (clienteId, grupoId, areaM2, extra = {}) => ({
    id: `${clienteId}-${grupoId}`,
    clienteId,
    grupoId,
    areaM2,
    pctFixo: null,
    ...extra,
  });
  const { areas, avisos } = applySetorGeral(
    [
      area('c1', 'g-a', '100.5'),
      area('c1', 'g-b', '49.5'),
      area('c1', 'g-sg', '120'), // digitada antes: não bate com 150
      area('c2', 'g-b', '30', { marcadoPorPadrao: false }), // vacância: a linha do Setor Geral também vem desmarcada
      area('c3', 'g-sg', null, { pctFixo: '10' }), // % fixo: fica
      area('c4', 'g-sg', '80'), // digitada sem área nos somados: sai, com aviso
    ],
    rule,
  );
  const sg = (id) => areas.find((a) => a.clienteId === id && a.grupoId === 'g-sg');
  assert.equal(sg('c1').areaM2, '150');
  assert.equal(sg('c1').calculada, true);
  assert.equal(sg('c2').areaM2, '30');
  assert.equal(sg('c2').marcadoPorPadrao, false);
  assert.equal(sg('c3').pctFixo, '10');
  assert.equal(sg('c4'), undefined);
  assert.deepEqual(avisos, [
    { clienteId: 'c1', digitada: '120', soma: '150' },
    { clienteId: 'c4', digitada: '80', soma: '0' },
  ]);
  assert.equal(areas.filter((a) => a.grupoId !== 'g-sg').length, 3, 'as áreas dos outros grupos não mudam');
});

/** Grupos SG, A e B; clientes CLI-91 e CLI-92 com área em A e B; tx adm. 10%; mês aberto. */
async function scenario({ setorGeral }) {
  const env = await createE1World();
  const operador = env.as('operador');
  for (const codigo of ['SG', 'A', 'B']) {
    await env.passThrough(() => env.registry.createGroup(operador, { codigo, nome: `Grupo ${codigo}` }, 'c'));
  }

  const groups = new Map((await env.registryStore.listGroups()).map((g) => [g.code, g.id]));
  for (const nome of ['CLI-91', 'CLI-92']) {
    await env.passThrough(() =>
      env.registry.createClient(operador, { nome, grupos: [{ grupo: groups.get('A'), inicio: '2026-01' }] }, 'c'),
    );
  }

  const id = async (nome) => (await env.registryStore.findClientByShortName(nome)).id;
  const saveArea = (cliente, grupo, area) =>
    env.passThrough(() => env.ablSetup.save(operador, 'areas', { cliente, grupo: groups.get(grupo), area, ...vig }, {}, 'c'));
  await saveArea(await id('CLI-91'), 'A', '300');
  await saveArea(await id('CLI-91'), 'B', '100');
  await saveArea(await id('CLI-92'), 'A', '600');
  await saveArea(await id('CLI-92'), 'SG', '500'); // digitada antes da regra (não bate com 600)
  const param = (chave, valor) => env.passThrough(() => env.parameters.proposeValue(operador, { chave, valor, ...vig }, 'c'));
  await param('abl.tx_adm_padrao', '10');
  if (setorGeral) {
    await param('abl.setor_geral_grupo', 'SG');
    await param('abl.setor_geral_grupos_somados', 'A, B');
  }

  await env.competences.open(operador, MES, 'c');
  return { env, operador, groups, id };
}

test('NSI34-02 Setor Geral automático: candidatos com a soma (calculada), aviso, cálculo pela soma e cadastro recusa m² digitado', async () => {
  const { env, operador, groups, id } = await scenario({ setorGeral: true });
  const sg = groups.get('SG');
  const prep = await env.abl.prepare(operador, MES, [sg]);
  const c91 = prep.candidatos.find((c) => c.cliente === 'CLI-91');
  const c92 = prep.candidatos.find((c) => c.cliente === 'CLI-92');
  assert.deepEqual(c91.grupos, [{ grupoId: sg, codigo: 'SG', area: '400', pctFixo: null, calculada: true }]);
  assert.equal(c92.grupos[0].area, '600');
  assert.equal(prep.setorGeral.rotulo, 'Grupo A + Grupo B');
  assert.deepEqual(
    prep.setorGeral.avisos.map((a) => [a.cliente, a.digitada, a.soma]),
    [['CLI-92', '500', '600']],
  );

  // 1.000 m² (400 + 600): R$ 1.000,00 → 40% e 60%, com tx adm. de 10%.
  const input = {
    descricao: 'Limpeza geral',
    data: `${MES}-10`,
    valorTotal: '1.000,00',
    grupos: [sg],
    participantes: [
      { cliente: await id('CLI-91'), grupo: sg },
      { cliente: await id('CLI-92'), grupo: sg },
    ],
  };
  const { id: lancId } = await env.abl.create(operador, input, 'c');
  const [lanc] = (await env.abl.list(operador, MES)).lancamentos;
  assert.equal(lanc.id, lancId);
  assert.deepEqual(
    lanc.participantes.map((p) => [p.cliente, p.participacao, p.valorBase]),
    [
      ['CLI-91', '40,00', '400,00'],
      ['CLI-92', '60,00', '600,00'],
    ],
  );
  assert.equal(lanc.atual, true, 'confere com o cadastro (pela soma)');

  // Painel de conferência: o digitado que não bate é ALERTA.
  const signals = await env.abl.conferenceSignals(MES);
  assert.ok(signals.some((s) => s.codigo === 'setor-geral-diferente' && s.nivel === 'ALERTA' && /CLI-92/.test(s.texto)));

  // Só leitura: o cadastro recusa m² digitado no Setor Geral (o % fixo continua possível).
  await assert.rejects(
    env.ablSetup.save(operador, 'areas', { cliente: await id('CLI-91'), grupo: sg, area: '10', ...vig }, {}, 'c'),
    (e) => e.code === 'setor-geral-calculado',
  );
});

test('NSI34-03 sem os parâmetros, nada muda: a área digitada no grupo vale (como antes)', async () => {
  const { env, operador, groups } = await scenario({ setorGeral: false });
  const prep = await env.abl.prepare(operador, MES, [groups.get('SG')]);
  assert.equal(prep.setorGeral, null);
  assert.deepEqual(
    prep.candidatos.map((c) => [c.cliente, c.grupos[0].area, c.grupos[0].calculada]),
    [['CLI-92', '500', false]],
  );
});

test('NSI34-04 edição: prévia com m² de hoje e tx adm. padrão, "alterado", "a cobrar" desde o original e "m² desatualizado"', async () => {
  const { env, operador, groups, id } = await scenario({ setorGeral: false });
  const a = groups.get('A');
  const input = {
    descricao: 'Pintura',
    data: `${MES}-05`,
    valorTotal: '900,00',
    txAdm: '0',
    grupos: [a],
    participantes: [
      { cliente: await id('CLI-91'), grupo: a },
      { cliente: await id('CLI-92'), grupo: a },
    ],
  };
  const { id: lancId } = await env.abl.create(operador, input, 'c');
  let [lanc] = (await env.abl.list(operador, MES)).lancamentos;
  assert.equal(lanc.alterado, false);
  assert.equal(lanc.totalOriginal, '900,00');
  assert.equal(lanc.aCobrar, '0,00');

  // Prévia (nada gravado): valor maior e a tx adm. padrão (10%) → % e valores refeitos, diferença para hoje e "a cobrar".
  const preview = await env.abl.preview(operador, { ...input, valorTotal: '1.200,00', txAdm: '' }, lancId);
  assert.equal(preview.txAdm, '10');
  assert.equal(preview.totalFinal, '1.333,33', '1.200 ÷ (1 − 10%)');
  assert.deepEqual(
    preview.linhas.map((l) => [l.cliente, l.participacao]),
    [
      ['CLI-91', '33,33'],
      ['CLI-92', '66,67'],
    ],
  );
  assert.equal(preview.diferencaHoje, '433,33');
  assert.equal(preview.aCobrar, '433,33');
  assert.equal((await env.abl.list(operador, MES)).lancamentos[0].valorTotal, '900,00', 'a prévia não grava');
  await assert.rejects(env.abl.preview(env.as('financeiro'), input, lancId), (e) => e.name === 'AccessDeniedError');

  // A alteração aprovada: "alterado após o lançamento" e "a cobrar" = hoje − original.
  await env.passThrough(() =>
    env.abl.update(operador, lancId, { ...input, valorTotal: '1.200,00', txAdm: '', justificativa: 'Serviço maior' }, 1, 'c'),
  );
  [lanc] = (await env.abl.list(operador, MES)).lancamentos;
  assert.equal(lanc.alterado, true);
  assert.equal(lanc.totalOriginal, '900,00');
  assert.equal(lanc.aCobrar, '433,33');
  assert.ok(lanc.participantes.every((p) => p.areaDesatualizada === false));

  // Uma área cancelada depois do lançamento: a linha fica "m² desatualizado" (fora do cadastro) e o lançamento, desatualizado.
  const setup = await env.ablSetup.list(operador);
  const area92 = setup.areas.find((x) => x.clienteId === lanc.participantes[1].clienteId && x.grupoId === a);
  await env.passThrough(() =>
    env.ablSetup.cancelVigencia(operador, 'areas', { id: area92.ultimaVigenciaId, justificativa: 'Saiu do galpão' }, 'c'),
  );
  [lanc] = (await env.abl.list(operador, MES)).lancamentos;
  assert.equal(lanc.atual, false);
  assert.equal(lanc.participantes[1].areaDesatualizada, true);
  assert.equal(lanc.participantes[1].foraDoCadastro, true);
});

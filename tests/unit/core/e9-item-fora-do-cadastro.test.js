// E9, item 7 (revisão técnica de 07/11/2026, 2.3): valor lançado em item que saiu do cadastro do mês. Antes, no G3, sumia
// do cálculo sem aviso. Agora: o cálculo avisa (espelho, custos e relógios), o painel mostra ERRO no G3 e no G1+G2 (bloqueia
// o fechamento) até regravar a seção ou zerar o valor de propósito, e o pedido de inativação mostra o valor já lançado.
// Fixtures de aceite (clientes CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { loadG1G2Fixture } from '../../helpers/g1g2-fixture.js';
import { calculateG3 } from '../../../src/server/core/g3/calculation.js';
import { calcInput, fixtureAceite } from '../../aceite/montar-g3.js';
import { fixtureG1G2 } from '../../aceite/montar-g1g2.js';

const MONTH = '2026-09';
const card = async (env, month, rateio) => (await env.conference.get(env.as('financeiro'), month)).rateios.find((r) => r.rateio === rateio);
const errorsOf = (c) => c.sinais.filter((s) => s.nivel === 'ERRO');

/** Envia o pedido e devolve o id (sem aprovar), para ler o que o aprovador vê. */
async function submitted(work) {
  try {
    await work();
  } catch (error) {
    if (error.details?.requestId) return error.details.requestId;
    throw error;
  }

  throw new Error('Esperava o envio para aprovação.');
}

test('E9-G3-FORA-001 cálculo puro: espelho, custo e leitura em item fora do cadastro → aviso por seção; valor zero não avisa', () => {
  const input = calcInput(fixtureAceite(MONTH));
  const base = calculateG3(input);
  assert.ok(!base.avisos.some((a) => a.codigo === 'item-fora-do-cadastro'), 'a fixture não tem item fora do cadastro');

  const withOutside = structuredClone(input);
  withOutside.entries.espelho.push({ linhaId: 'linha-inativada', quantidade: '10', valor: '150.25' });
  withOutside.entries.custos.push({ categoriaId: 'categoria-inativada', valor: '1000' });
  withOutside.entries.relogios.push({ relogioId: 'relogio-inativado', valor: '12.5' });
  withOutside.entries.custos.push({ categoriaId: 'outra-inativada', valor: '0' }); // zerado de propósito: não avisa
  const result = calculateG3(withOutside);
  const outside = result.avisos.filter((a) => a.codigo === 'item-fora-do-cadastro');
  assert.deepEqual(
    outside.map((a) => a.secao),
    ['Espelho da fatura ENEL', 'Custos', 'Relógios'],
  );
  assert.match(outside[0].texto, /1 item fora do cadastro do mês .* \(R\$ 150,25\)/);
  assert.match(outside[1].texto, /1 item .*R\$ 1\.000,00/);
  assert.match(outside[2].texto, /leitura somada 12,5/);
  assert.match(outside[1].texto, /Regrave a seção \(o lançamento sai\) ou zere o valor de propósito/);
  assert.deepEqual(
    result.linhas.map((l) => l.centavos),
    base.linhas.map((l) => l.centavos),
    'o valor fora do cadastro continua fora do cálculo (só o aviso é novo)',
  );
});

const ptbr = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','));

/** Copia as seções de um mês para outro pela tela (serviço), no formato que a tela envia. */
async function copySections(service, operador, from, to, sections) {
  const source = await service.entriesAt(from);
  for (const [name, toInput] of Object.entries(sections)) {
    const rows = name === 'mes' ? toInput(source.mes) : source[name].map(toInput);
    await service.save(operador, to, name, rows, (await service.entriesAt(to)).version, 'c');
  }

  return source;
}

const G3_SECTIONS = {
  mes: (m) => ({
    baseAj9: ptbr(m.baseAj9),
    cmFonte: m.cmFonte ?? '',
    vucKwh: ptbr(m.vucKwh),
    manutencaoDesignada: ptbr(m.manutencaoDesignada),
  }),
  espelho: (r) => ({ linha: r.linhaId, quantidade: ptbr(r.quantidade), valor: ptbr(r.valor) }),
  custos: (r) => ({ categoria: r.categoriaId, valor: ptbr(r.valor) }),
  consumos: (r) => ({
    cliente: r.clienteId,
    apoioKwh: ptbr(r.apoioKwh),
    cmKwh: ptbr(r.cmKwh),
    cmPct: ptbr(r.cmPct),
    semanas: r.semanas.map(ptbr),
  }),
  camaras: (r) => ({ cliente: r.clienteId, codigo: r.codigo, kwh: ptbr(r.kwh), semanas: r.semanas.map(ptbr) }),
};

/** Cadastro e lançamentos desde agosto; setembro aberto com as entradas de agosto (sem as leituras de relógio). */
async function g3WithSeptemberCosts(env) {
  const operador = env.as('operador');
  await loadG3Fixture(env, fixtureAceite('2026-08'));
  await env.competences.open(operador, MONTH, 'c');
  return copySections(env.g3Entries, operador, '2026-08', MONTH, G3_SECTIONS);
}

const afterOf = async (env, id) => (await env.approvalStore.get(id)).payload.after;
const approve = async (env, id) =>
  env.approvals.approve(env.as('aprovador'), id, { version: (await env.approvalStore.get(id)).version, correlationId: 'c' });
const outsideErrors = (c) => errorsOf(c).filter((s) => ['item-fora-do-cadastro', 'custo-fora-do-cadastro'].includes(s.codigo));

test('E9-G3-FORA-002 G3: o pedido de inativação mostra o valor já lançado; aprovada, o painel dá ERRO (bloqueia o fechamento); regravar a seção resolve', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const august = await g3WithSeptemberCosts(env);
  assert.equal(outsideErrors(await card(env, MONTH, 'G3')).length, 0, 'antes da inativação, nada fora do cadastro');

  const { categorias } = await env.g3Setup.list(operador, MONTH);
  const target = categorias.find((c) => august.custos.some((row) => row.categoriaId === c.id && Number(row.valor) > 0));
  const input = { nome: target.nome, ordem: target.ordem, entraEmA: target.entraEmA, papel: target.papel, ativo: false };
  const id = await submitted(() =>
    env.g3Setup.save(
      operador,
      'categorias',
      { ...input, inicio: MONTH, justificativa: 'Categoria encerrada' },
      { id: target.id, version: target.ultimaVigenciaId },
      'c',
    ),
  );
  const after = await afterOf(env, id);
  assert.equal(after.Situação, 'Inativo');
  assert.match(after['Valor já lançado (sai do cálculo)'], /^09\/2026: R\$ [\d.]+,\d{2}$/, JSON.stringify(after));
  await approve(env, id);

  const blocked = await card(env, MONTH, 'G3');
  assert.equal(outsideErrors(blocked).length, 1, blocked.sinais.map((s) => `${s.nivel}:${s.codigo}`).join(' '));
  assert.match(outsideErrors(blocked)[0].texto, /^Custos: 1 item fora do cadastro do mês/);
  assert.equal(blocked.luz, 'vermelho', 'ERRO no painel: o fechamento fica bloqueado');

  // Regravar os custos com as categorias do mês: o lançamento da inativada sai e o ERRO some.
  const at = await env.g3Setup.setupAt(MONTH);
  const current = await env.g3Entries.entriesAt(MONTH);
  const keep = current.custos
    .filter((row) => at.categorias.some((c) => c.id === row.categoriaId))
    .map((row) => ({ categoria: row.categoriaId, valor: ptbr(row.valor) }));
  await env.g3Entries.save(operador, MONTH, 'custos', keep, current.version, 'c');
  assert.equal(outsideErrors(await card(env, MONTH, 'G3')).length, 0);
});

test('E9-G3-FORA-003 G1+G2: custo em categoria fora do cadastro também é ERRO no painel, e o pedido mostra o valor', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const AUG = '2026-08'; // a fixture do G1+G2 existe para jul/2026
  await loadG1G2Fixture(env, fixtureG1G2('2026-07'));
  await env.competences.open(operador, AUG, 'c');
  const july = await copySections(env.g1g2Entries, operador, '2026-07', AUG, {
    custos: (r) => ({ categoria: r.categoriaId, valor: ptbr(r.valor) }),
    consumos: (r) => ({ cliente: r.clienteId, kwh: ptbr(r.kwh) }),
  });
  assert.equal(outsideErrors(await card(env, AUG, 'G1G2')).length, 0);

  const { categorias } = await env.g1g2Setup.list(operador, AUG);
  const target = categorias.find((c) => july.custos.some((row) => row.categoriaId === c.id && Number(row.valor) > 0));
  const id = await submitted(() =>
    env.g1g2Setup.save(
      operador,
      'categorias',
      { nome: target.nome, ordem: target.ordem, papel: target.papel, ativo: false, inicio: AUG, justificativa: 'Encerrada' },
      { id: target.id, version: target.ultimaVigenciaId },
      'c',
    ),
  );
  assert.match((await afterOf(env, id))['Valor já lançado (sai do cálculo)'], /^08\/2026: R\$ /);
  await approve(env, id);
  const c = await card(env, AUG, 'G1G2');
  const [error] = outsideErrors(c);
  assert.equal(error?.codigo, 'custo-fora-do-cadastro', c.sinais.map((s) => `${s.nivel}:${s.codigo}`).join(' '));
  assert.match(error.texto, /Regrave os custos/);
});

test('E9-G3-FORA-004 inativar item sem nada lançado: o pedido diz "Nenhum"; alterar sem inativar não mostra o campo', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await g3WithSeptemberCosts(env); // setembro sem leituras de relógio
  const { relogios, linhas } = await env.g3Setup.list(operador, MONTH);
  const meter = relogios[0];
  const meterInput = {
    nome: meter.nome,
    ordem: meter.ordem,
    unidade: meter.unidade,
    destino: meter.destino,
    cliente: meter.clienteId,
    distribuicao: meter.distribuicao,
  };
  const off = await submitted(() =>
    env.g3Setup.save(
      operador,
      'relogios',
      { ...meterInput, ativo: false, inicio: MONTH, justificativa: 'Relógio retirado' },
      { id: meter.id, version: meter.ultimaVigenciaId },
      'c',
    ),
  );
  assert.equal((await afterOf(env, off))['Valor já lançado (sai do cálculo)'], 'Nenhum');

  const line = linhas[0];
  const reorder = await submitted(() =>
    env.g3Setup.save(
      operador,
      'linhas',
      { nome: line.nome, unidade: line.unidade, papel: line.papel, ordem: line.ordem + 1, inicio: MONTH, justificativa: 'Ordem' },
      { id: line.id, version: line.ultimaVigenciaId },
      'c',
    ),
  );
  assert.ok(!('Valor já lançado (sai do cálculo)' in (await afterOf(env, reorder))));
});

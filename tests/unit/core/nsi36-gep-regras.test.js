// NSI-36 (SIGA v39.68, PROJETOS/GEP): regras do módulo (docs/planos/nsi36-projetos-gep.md, seção 6). Dados fictícios. A
// permissão é dada no teste como o ADMIN daria pela tela (nenhum perfil oficial a recebe, GEP-B2).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GEP_ENTREGA,
  GEP_ETAPAS,
  GEP_STATUS,
  GEP_STATUS_MANUAIS,
  abertosDoDiario,
  avanco,
  conferirPesos,
  dataBR,
  diaEmSaoPaulo,
  diaMes,
  diasEntre,
  entregue,
  faseIdx,
  faseNome,
  infoProjeto,
  isIsoDate,
  pautaSemanal,
  reais,
  resumoCarteira,
  resumoMensal,
  somarDias,
  statusEtapa,
  statusFinal,
  statusSugerido,
  textoPauta,
  textoProjeto,
} from '../../../src/server/core/projetos/gep.js';
import {
  createProjetosService,
  etapasDe,
  parseCentavos,
  parseCodigo,
  porCodigo,
  proximoCodigo,
} from '../../../src/server/core/projetos/projetos-service.js';
import { createMemoryProjetosStore } from '../../../src/server/adapters/memory/memory-projetos-store.js';
import {
  AccessDeniedError,
  ConcurrencyError,
  NotFoundError,
  StateConflictError,
  ValidationError,
} from '../../../src/server/core/shared/errors.js';
import { createAccessWorld } from '../../helpers/access-world.js';
import { sequentialIds } from '../../helpers/synthetic.js';
import * as XLSX from 'xlsx';
import { createGepArquivosService } from '../../../src/server/core/projetos/gep-arquivos-service.js';
import { pctCel, planejarImportacao } from '../../../src/server/core/projetos/gep-importacao.js';
import { readWorkbook } from '../../../src/server/adapters/xlsx/read-workbook.js';
import { planilhaGepFicticia } from '../../helpers/planilha-gep-ficticia.js';

const PESOS = [5, 10, 15, 50, 10, 5, 5]; // os do SIGA v39.68:15-18 (aqui só como dado de teste)
const vazio = () => etapasDe([]);
const comPct = (...pcts) => etapasDe(pcts.map((pct, ordem) => ({ ordem, pct })));
const base = { terminoPrevisto: null, inicioPrevisto: null, statusManual: null, statusMotivo: null };
const sug = (over = {}) =>
  statusSugerido({
    projeto: base,
    etapas: vazio(),
    diario: [],
    hoje: '2026-12-30',
    ultimaAtualizacao: '2026-12-30',
    diasSemAtualizar: 15,
    ...over,
  });

test('GEP-01 catálogo: 7 etapas na ordem do SIGA, a "Entrega e encerramento" encerra, status e manuais da ficha', () => {
  assert.deepEqual(
    GEP_ETAPAS.map((e) => e.nome),
    ['Abertura', 'Diagnóstico', 'Planejamento', 'Execução', 'Testes e validação', 'Entrega e encerramento', 'Pós-implantação'],
  );
  assert.equal(GEP_ENTREGA, 5);
  assert.equal(Object.keys(GEP_STATUS).length, 7);
  assert.equal(GEP_STATUS_MANUAIS.includes('CONCLUIDO'), false);
  assert.ok(GEP_ETAPAS.every((e) => e.parametro.startsWith('projetos.peso_')));
});

test('GEP-02 pesos: todos presentes, inteiros de 0 a 100 e soma 100; senão o avanço fica sem conta e diz por quê', () => {
  assert.deepEqual(conferirPesos(PESOS.map(String)).pesos, PESOS);
  assert.match(conferirPesos([5, 10, null, 50, 10, 5, 5]).problema, /Sem peso vigente para: Planejamento/);
  assert.match(conferirPesos(undefined).problema, /Sem peso vigente/);
  assert.match(conferirPesos([5, 10, 15, 50, 10, 5, '']).problema, /Pós-implantação/);
  assert.match(conferirPesos([5, 10, 15, 50, 10, 5, '4.5']).problema, /inteiros/);
  assert.match(conferirPesos([5, 10, 15, 50, 10, 5, 101]).problema, /inteiros/);
  assert.match(conferirPesos([5, 10, 15, 50, 10, 5, 6]).problema, /somam 101/);
  assert.equal(avanco(vazio(), null), null);
});

test('GEP-03 avanço = arredonda(Σ peso × min(100, %) ÷ 100); fase = 1ª etapa abaixo de 100%; entregue até a Entrega', () => {
  assert.equal(avanco(vazio(), PESOS), 0);
  assert.equal(avanco(comPct(100, 100, 100, 50), PESOS), 55);
  // 5×25/100 = 1,25 → 1; 5×30/100 = 1,5 → 2 (meio arredonda para cima, como Math.round do SIGA)
  assert.equal(avanco(comPct(25), PESOS), 1);
  assert.equal(avanco(comPct(30), PESOS), 2);
  assert.equal(avanco(comPct(100, 100, 100, 100, 100, 100, 100), PESOS), 100);
  assert.equal(avanco(comPct(150, -5), PESOS), 5); // % fora da faixa é limitado a 0..100
  assert.equal(faseIdx(vazio()), 0);
  assert.equal(faseNome(faseIdx(comPct(100, 100, 40))), 'Planejamento');
  assert.equal(faseNome(faseIdx(comPct(100, 100, 100, 100, 100, 100, 100))), 'Concluído');
  assert.equal(entregue(comPct(100, 100, 100, 100, 100, 90)), false);
  assert.equal(entregue(comPct(100, 100, 100, 100, 100, 100)), true);
});

test('GEP-04 status da etapa (ficha, v39.68:79-86)', () => {
  const hoje = '2026-12-30';
  assert.equal(statusEtapa({ pct: 100, fim: '2026-01-01' }, hoje), 'CONCLUIDO');
  assert.equal(statusEtapa({ pct: 50, fim: '2026-12-29' }, hoje), 'ATRASADO');
  assert.equal(statusEtapa({ pct: 50, fim: '2026-12-30' }, hoje), 'EM_ANDAMENTO');
  assert.equal(statusEtapa({ pct: 0, inicio: '2026-12-29' }, hoje), 'EM_ATENCAO');
  assert.equal(statusEtapa({ pct: 0, inicio: '2026-12-30' }, hoje), 'NAO_INICIADO');
});

test('GEP-05 status sugerido na ordem do SIGA (v39.68:88-104)', () => {
  assert.deepEqual(sug({ etapas: comPct(100, 100, 100, 100, 100, 100) }), {
    status: 'CONCLUIDO',
    motivo: 'entregue · pós-implantação em acompanhamento',
  });
  assert.equal(sug({ etapas: comPct(100, 100, 100, 100, 100, 100, 100) }).motivo, 'entregue e pós-implantação confirmada');
  // atrasado: término previsto passou e etapa vencida abaixo de 100%, juntos no motivo
  const atrasado = sug({
    projeto: { ...base, terminoPrevisto: '2026-12-29' },
    etapas: etapasDe([{ ordem: 1, pct: 20, fim: '2026-12-01' }]),
  });
  assert.equal(atrasado.status, 'ATRASADO');
  assert.equal(atrasado.motivo, 'término previsto 29/12/2026 passou · Diagnóstico venceu em 01/12/2026');
  // nada começou
  assert.deepEqual(sug(), { status: 'NAO_INICIADO', motivo: 'sem atividade iniciada' });
  assert.equal(sug({ projeto: { ...base, inicioPrevisto: '2027-01-05' } }).motivo, 'início previsto 05/01/2027');
  assert.equal(sug({ projeto: { ...base, inicioPrevisto: '2026-12-01' } }).status, 'EM_ATENCAO');
  // risco/pendência em aberto (resolvido e anulado não contam)
  const diario = [
    { tipo: 'RISCO', texto: 'r', resolvidoEm: null, anuladoEm: null },
    { tipo: 'PENDENCIA', texto: 'p', resolvidoEm: '2026-12-01', anuladoEm: null },
    { tipo: 'PENDENCIA', texto: 'x', resolvidoEm: null, anuladoEm: '2026-12-02T10:00:00.000Z' },
    { tipo: 'NOTA', texto: 'n', resolvidoEm: null, anuladoEm: null },
  ];
  assert.equal(abertosDoDiario(diario).length, 1);
  assert.deepEqual(sug({ etapas: comPct(50), diario }), { status: 'EM_ATENCAO', motivo: '1 risco(s)/pendência(s) em aberto' });
  // sem atualização: mais de N dias (N = parâmetro); sem parâmetro a regra não vale
  assert.deepEqual(sug({ etapas: comPct(50), ultimaAtualizacao: '2026-12-14' }), {
    status: 'EM_ATENCAO',
    motivo: 'sem atualização há 16 dias',
  });
  assert.equal(sug({ etapas: comPct(50), ultimaAtualizacao: '2026-12-15' }).status, 'EM_ANDAMENTO');
  assert.equal(sug({ etapas: comPct(50), ultimaAtualizacao: '2026-01-01', diasSemAtualizar: null }).status, 'EM_ANDAMENTO');
  assert.deepEqual(sug({ etapas: comPct(100, 30) }), { status: 'EM_ANDAMENTO', motivo: 'fase Diagnóstico' });
});

test('GEP-06 status manual vence o sugerido, menos quando o sugerido é Concluído (v39.68:106-109)', () => {
  const entrada = (projeto, etapas) => ({
    projeto: { ...base, ...projeto },
    etapas,
    diario: [],
    hoje: '2026-12-30',
    ultimaAtualizacao: '2026-12-30',
    diasSemAtualizar: 15,
  });
  assert.deepEqual(statusFinal(entrada({ statusManual: 'BLOQUEADO', statusMotivo: 'aguardando orçamento' }, comPct(40))), {
    status: 'BLOQUEADO',
    motivo: 'aguardando orçamento',
    manual: true,
    sugerido: 'EM_ANDAMENTO',
  });
  assert.equal(statusFinal(entrada({ statusManual: 'SUSPENSO' }, comPct(40))).motivo, 'definido à mão');
  assert.equal(statusFinal(entrada({ statusManual: 'SUSPENSO' }, comPct(100, 100, 100, 100, 100, 100))).status, 'CONCLUIDO');
  const info = infoProjeto({ ...entrada({}, comPct(100, 100, 50)), pesos: PESOS });
  assert.equal(info.avanco, 23); // 5 + 10 + 15 × 50% = 22,5 → 23
  assert.equal(info.fase, 'Planejamento');
  assert.equal(info.statusRotulo, 'Em andamento');
  assert.equal(info.entregue, false);
});

test('GEP-07 datas e dinheiro: dia de Brasília, contas de dias, formatos da tela e centavos sem vírgula flutuante', () => {
  assert.equal(diaEmSaoPaulo(new Date('2026-12-31T02:30:00.000Z')), '2026-12-30');
  assert.equal(diasEntre('2026-12-01', '2027-01-01'), 31);
  assert.equal(somarDias('2026-12-28', 7), '2027-01-04');
  assert.equal(dataBR('2026-12-30'), '30/12/2026');
  assert.equal(dataBR(null), '');
  assert.equal(diaMes('2026-12-30'), '30/12');
  assert.equal(diaMes(''), '');
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('2026-02-28'), true);
  assert.equal(isIsoDate(20261230), false);
  assert.equal(reais(0), 'R$ 0,00');
  assert.equal(reais(5), 'R$ 0,05');
  assert.equal(reais(123456789), 'R$ 1.234.567,89');
  assert.equal(reais(-1050), '-R$ 10,50');
  assert.equal(parseCentavos('1.234,56', 'f', 'Orçamento'), 123456);
  assert.equal(parseCentavos('10', 'f', 'Orçamento'), 1000);
  assert.equal(parseCentavos(1234.5, 'f', 'Orçamento'), 123450);
  assert.equal(parseCentavos('', 'f', 'Orçamento'), 0);
  assert.throws(() => parseCentavos('-1', 'f', 'Orçamento'), ValidationError);
  assert.throws(() => parseCentavos('1,234', 'f', 'Orçamento'), ValidationError);
  assert.throws(
    () => parseCentavos('1000000000000000', 'f', 'Orçamento'),
    (e) => e.code === 'too-big',
  );
});

test('GEP-08 código: próximo GEP-NNN pelo maior número; ordem do SIGA (numérica), sem código no fim', () => {
  assert.equal(proximoCodigo([]), 'GEP-001');
  assert.equal(proximoCodigo([{ codigo: 'GEP-009' }, { codigo: 'gep-012' }, { codigo: 'OUTRO-99' }, { codigo: null }]), 'GEP-013');
  assert.equal(parseCodigo('  gep-7 '), 'GEP-7');
  assert.throws(() => parseCodigo(''), ValidationError);
  assert.throws(() => parseCodigo('x'.repeat(21)), ValidationError);
  const x = (id, codigo, criadoEm = '2026-12-01') => ({ projeto: { id, codigo, criadoEm } });
  const ordem = [x('a', 'GEP-10'), x('b', null, '2026-12-02'), x('c', 'GEP-2'), x('d', null, '2026-12-01'), x('e', 'GEP-2')]
    .sort(porCodigo)
    .map((i) => i.projeto.id);
  assert.deepEqual(ordem, ['c', 'e', 'a', 'd', 'b']);
});

// ------------------------------------------------------------------ serviço
async function setup({ pesos = PESOS, dias = '15', janela = '7', assinatura = null } = {}) {
  const world = await createAccessWorld();
  for (const action of ['view', 'create', 'edit']) {
    await world.store.addGrant({ profileId: world.profileIds.get('OPERADOR'), module: 'projetos', action });
  }

  await world.store.addGrant({ profileId: world.profileIds.get('DIRETORIA'), module: 'projetos', action: 'view' });
  const clock = { now: Date.parse('2026-12-30T13:00:00.000Z') };
  const store = world.track(createMemoryProjetosStore());
  const months = [];
  const projetos = createProjetosService({
    store,
    authorizer: world.authorizer,
    audit: world.audit,
    transaction: world.transaction,
    clock: () => new Date(clock.now),
    newId: sequentialIds('prj'),
    settings: async (month) => {
      months.push(month);
      return { pesos, diasSemAtualizar: dias, janela, assinatura };
    },
  });
  const trilha = async () => (await world.audit.list()).filter((e) => e.entityType === 'projeto');
  return { world, projetos, store, clock, months, trilha, operador: world.identity('operador'), diretoria: world.identity('diretoria') };
}

test('GEP-09 cadastro com os campos do SIGA: código GEP-NNN, prioridade Média por padrão, centavos, datas válidas', async () => {
  const { projetos, operador, trilha } = await setup();
  const a = await projetos.create(operador, { nome: 'Projeto fictício A' }, 'c');
  assert.equal(a.codigo, 'GEP-001');
  assert.equal(a.prioridade, 'MEDIA');
  const b = await projetos.create(
    operador,
    {
      nome: 'Projeto fictício B',
      area: 'Área fictícia',
      responsavel: 'Responsável Fictício',
      patrocinador: 'Patrocínio Fictício',
      prioridade: 'ALTA',
      inicioPrevisto: '2026-12-01',
      terminoPrevisto: '2027-03-31',
      orcamentoPrevisto: '10.000,00',
      orcamentoReal: '2.500,50',
      proximaEntrega: 'Levantamento fictício',
    },
    'c',
  );
  assert.equal(b.codigo, 'GEP-002');
  assert.equal(b.orcamentoPrevistoCentavos, 1_000_000);
  assert.equal(b.orcamentoRealCentavos, 250_050);
  const criado = (await trilha()).at(-1).after;
  assert.equal(criado['Orçamento realizado'], 'R$ 2.500,50');
  assert.equal(criado.Prioridade, 'Alta');
  assert.equal(criado['Início previsto'], '01/12/2026');
  for (const [campo, valor] of [
    ['prioridade', 'URGENTE'],
    ['inicioPrevisto', '2026-13-01'],
    ['terminoReal', '30/12/2026'],
    ['orcamentoPrevisto', 'abc'],
    ['area', 'x'.repeat(121)],
    ['proximaEntrega', 'x'.repeat(301)],
    ['responsavel', 7],
  ]) {
    await assert.rejects(
      projetos.create(operador, { nome: 'Ok', [campo]: valor }, 'c'),
      (e) => e instanceof ValidationError && e.details.field === campo,
      campo,
    );
  }
});

test('GEP-10 ficha: alterar campos com a versão lida; sem mudança não grava; DIRETORIA (só ver) não altera', async () => {
  const { projetos, operador, diretoria, trilha } = await setup();
  const a = await projetos.create(operador, { nome: 'Projeto fictício', orcamentoPrevisto: '100' }, 'c');
  const campos = { nome: 'Projeto fictício', orcamentoPrevisto: '100,00', versao: 1 };
  assert.equal((await projetos.update(operador, a.id, campos, 'c')).unchanged, true);
  const r = await projetos.update(operador, a.id, { ...campos, area: 'Área nova', prioridade: 'BAIXA' }, 'c');
  assert.equal(r.projeto.versao, 2);
  const ultima = (await trilha()).at(-1);
  assert.equal(ultima.before['Área / local'], undefined);
  assert.equal(ultima.after['Área / local'], 'Área nova');
  assert.equal(ultima.after.Prioridade, 'Baixa');
  await assert.rejects(projetos.update(operador, a.id, { ...campos, versao: 1 }, 'c'), ConcurrencyError);
  await assert.rejects(projetos.update(diretoria, a.id, { ...campos, versao: 2 }, 'c'), AccessDeniedError);
  const ficha = await projetos.get(diretoria, a.id);
  assert.equal(ficha.podeEditar, false);
  assert.equal(ficha.etapas.length, 7);
  assert.equal(ficha.info.avanco, 0);
  assert.deepEqual(ficha.pesos, PESOS);
});

test('GEP-11 etapa: concluir conclui as anteriores; virou entregue → término realizado e sem status manual; reaberto na trilha', async () => {
  const { projetos, operador, trilha, clock } = await setup();
  const a = await projetos.create(operador, { nome: 'Projeto fictício' }, 'c');
  let v = 1;
  const etapa = async (ordem, campos) => {
    const r = await projetos.setEtapa(operador, a.id, ordem, { pct: 0, ...campos, versao: v }, 'c');
    if (!r.unchanged) v = r.projeto.versao;
    return r;
  };

  await etapa(3, { pct: 50, responsavel: 'Equipe fictícia', inicio: '2026-12-01', fim: '2027-01-15', observacao: 'em curso' });
  assert.equal(
    (await etapa(3, { pct: 50, responsavel: 'Equipe fictícia', inicio: '2026-12-01', fim: '2027-01-15', observacao: 'em curso' }))
      .unchanged,
    true,
  );
  let ficha = await projetos.get(operador, a.id);
  assert.equal(ficha.etapas[3].pct, 50);
  assert.equal(ficha.etapas[0].pct, 0);
  assert.equal(ficha.info.status, 'EM_ANDAMENTO');
  assert.equal(ficha.info.avanco, 25);
  assert.equal(ficha.statusEtapas[3], 'EM_ANDAMENTO');
  assert.match((await trilha()).at(-1).after['Etapa Execução'], /^50% · resp\. Equipe fictícia · 01\/12\/2026 → 15\/01\/2027 · em curso$/);

  await projetos.setStatus(operador, a.id, { statusManual: 'BLOQUEADO', motivo: 'Aguardando material fictício', versao: v }, 'c');
  v += 1;
  assert.equal((await projetos.get(operador, a.id)).info.status, 'BLOQUEADO');

  await etapa(4, { pct: '100' }); // concluir Testes conclui Abertura..Execução
  ficha = await projetos.get(operador, a.id);
  assert.deepEqual(
    ficha.etapas.map((e) => e.pct),
    [100, 100, 100, 100, 100, 0, 0],
  );
  assert.equal(ficha.etapas[0].concluidaEm, '2026-12-30');
  assert.equal(ficha.info.status, 'BLOQUEADO');

  clock.now += 86_400_000;
  await etapa(5, { pct: 100 });
  ficha = await projetos.get(operador, a.id);
  assert.equal(ficha.info.status, 'CONCLUIDO');
  assert.equal(ficha.projeto.terminoReal, '2026-12-31');
  assert.equal(ficha.projeto.statusManual, null);
  assert.equal(ficha.etapas[0].concluidaEm, '2026-12-30'); // a data antiga fica
  assert.equal((await trilha()).at(-1).after.Evento, 'Projeto concluído (entrega e encerramento)');
  await assert.rejects(
    projetos.setStatus(operador, a.id, { statusManual: 'SUSPENSO', motivo: 'Teste fictício', versao: v }, 'c'),
    (e) => e instanceof StateConflictError && e.code === 'delivered',
  );

  await etapa(5, { pct: 90 });
  ficha = await projetos.get(operador, a.id);
  assert.equal(ficha.etapas[5].concluidaEm, null);
  assert.equal(ficha.projeto.terminoReal, '2026-12-31'); // o SIGA não limpa o término realizado ao reabrir
  assert.equal((await trilha()).at(-1).after.Evento, 'Projeto reaberto');

  await assert.rejects(etapa(7, { pct: 10 }), NotFoundError);
  await assert.rejects(etapa(1.5, { pct: 10 }), NotFoundError);
  await assert.rejects(etapa(0, { pct: 101 }), (e) => e instanceof ValidationError && e.details.field === 'pct');
  await assert.rejects(etapa(0, { pct: '1,5' }), ValidationError);
  await assert.rejects(etapa(0, { pct: 10, fim: '2026-02-31' }), (e) => e.details?.field === 'fim');
});

test('GEP-12 status manual: só as situações da ficha, com motivo obrigatório; vazio volta ao automático', async () => {
  const { projetos, operador } = await setup();
  const a = await projetos.create(operador, { nome: 'Projeto fictício' }, 'c');
  await assert.rejects(
    projetos.setStatus(operador, a.id, { statusManual: 'CONCLUIDO', motivo: 'x', versao: 1 }, 'c'),
    (e) => e instanceof ValidationError && e.details.field === 'statusManual',
  );
  await assert.rejects(
    projetos.setStatus(operador, a.id, { statusManual: 'SUSPENSO', motivo: '  ', versao: 1 }, 'c'),
    (e) => e instanceof ValidationError && e.details.field === 'motivo',
  );
  const r = await projetos.setStatus(operador, a.id, { statusManual: 'SUSPENSO', motivo: 'Parado no teste', versao: 1 }, 'c');
  assert.equal(r.projeto.versao, 2);
  assert.equal(
    (await projetos.setStatus(operador, a.id, { statusManual: 'SUSPENSO', motivo: 'Parado no teste', versao: 2 }, 'c')).unchanged,
    true,
  );
  const volta = await projetos.setStatus(operador, a.id, { statusManual: '', motivo: 'ignorado', versao: 2 }, 'c');
  assert.equal(volta.projeto.statusManual, null);
  assert.equal(volta.projeto.statusMotivo, null);
});

test('GEP-13 diário: registrar, resolver e reabrir, anular com justificativa (nada apagado); conta no status', async () => {
  const { projetos, operador, store, trilha } = await setup();
  const a = await projetos.create(operador, { nome: 'Projeto fictício' }, 'c');
  await projetos.setEtapa(operador, a.id, 0, { pct: 50, versao: 1 }, 'c');
  await assert.rejects(
    projetos.addDiario(operador, a.id, { tipo: 'OUTRO', texto: 't', versao: 2 }, 'c'),
    (e) => e.details?.field === 'tipo',
  );
  await assert.rejects(
    projetos.addDiario(operador, a.id, { tipo: 'RISCO', texto: '  ', versao: 2 }, 'c'),
    (e) => e.details?.field === 'texto',
  );
  await assert.rejects(
    projetos.addDiario(operador, a.id, { tipo: 'RISCO', texto: 't', data: '2026-02-30', versao: 2 }, 'c'),
    (e) => e.details?.field === 'data',
  );
  const { registro } = await projetos.addDiario(operador, a.id, { tipo: 'RISCO', texto: 'Risco fictício', versao: 2 }, 'c');
  assert.equal(registro.data, '2026-12-30');
  assert.deepEqual((await trilha()).at(-1).after, { 'Diário · Risco de 30/12/2026': 'Risco fictício' });
  assert.equal((await projetos.get(operador, a.id)).info.status, 'EM_ATENCAO');

  await projetos.resolverDiario(operador, a.id, registro.id, { versao: 3 }, 'c');
  assert.equal((await projetos.get(operador, a.id)).info.status, 'EM_ANDAMENTO');
  assert.equal((await trilha()).at(-1).after['Diário · Risco de 30/12/2026'], 'resolvido em 30/12/2026');
  await projetos.resolverDiario(operador, a.id, registro.id, { versao: 4 }, 'c');
  assert.equal((await trilha()).at(-1).after['Diário · Risco de 30/12/2026'], 'em aberto');

  await assert.rejects(projetos.anularDiario(operador, a.id, registro.id, { justificativa: 'curta', versao: 5 }, 'c'), ValidationError);
  await projetos.anularDiario(operador, a.id, registro.id, { justificativa: 'Registrado no projeto errado', versao: 5 }, 'c');
  const [anulado] = await store.diarioOf(a.id);
  assert.equal(anulado.motivoAnulacao, 'Registrado no projeto errado');
  assert.equal(anulado.texto, 'Risco fictício');
  assert.equal((await projetos.get(operador, a.id)).info.status, 'EM_ANDAMENTO');
  await assert.rejects(
    projetos.anularDiario(operador, a.id, registro.id, { justificativa: 'De novo no teste', versao: 6 }, 'c'),
    StateConflictError,
  );
  await assert.rejects(projetos.resolverDiario(operador, a.id, registro.id, { versao: 6 }, 'c'), StateConflictError);
  await assert.rejects(projetos.resolverDiario(operador, a.id, 'nao-existe', { versao: 6 }, 'c'), NotFoundError);
});

test('GEP-14 arquivado não muda etapa, status nem diário; versão ausente é recusada', async () => {
  const { projetos, operador } = await setup();
  const a = await projetos.create(operador, { nome: 'Projeto fictício' }, 'c');
  await projetos.archive(operador, a.id, { justificativa: 'Arquivado no teste fictício', versao: 1 }, 'c');
  await assert.rejects(projetos.setEtapa(operador, a.id, 0, { pct: 10, versao: 2 }, 'c'), StateConflictError);
  await assert.rejects(projetos.setStatus(operador, a.id, { statusManual: '', versao: 2 }, 'c'), StateConflictError);
  await assert.rejects(projetos.addDiario(operador, a.id, { tipo: 'NOTA', texto: 'n', versao: 2 }, 'c'), StateConflictError);
  await assert.rejects(projetos.setEtapa(operador, a.id, 0, { pct: 10 }, 'c'), (e) => e.details?.field === 'versao');
});

test('GEP-15 carteira: filtros do SIGA, indicadores sem os filtros, opções de responsável e área, aviso dos pesos', async () => {
  const { projetos, operador, months } = await setup();
  const p1 = await projetos.create(operador, { nome: 'Alfa fictício', responsavel: 'Resp B', area: 'Área 1', prioridade: 'ALTA' }, 'c');
  await projetos.create(operador, { nome: 'Beta fictício', responsavel: 'Resp A', area: 'Área 2' }, 'c');
  await projetos.setEtapa(operador, p1.id, 0, { pct: 100, versao: 1 }, 'c');
  const tudo = await projetos.list(operador);
  assert.equal(months.at(-1), '2026-12');
  assert.equal(tudo.hoje, '2026-12-30');
  assert.equal(tudo.resumo.total, 2);
  assert.equal(tudo.resumo.porStatus.EM_ANDAMENTO, 1);
  assert.equal(tudo.resumo.porStatus.NAO_INICIADO, 1);
  assert.equal(tudo.resumo.avancoMedio, 3); // (5 + 0) / 2 = 2,5 → 3
  assert.deepEqual(tudo.opcoes, { responsaveis: ['Resp A', 'Resp B'], areas: ['Área 1', 'Área 2'] });
  assert.equal(tudo.problemaPesos, null);
  assert.equal(tudo.podeCriar, true);
  const nomes = async (f) => (await projetos.list(operador, f)).itens.map((x) => x.projeto.nome);
  assert.deepEqual(await nomes({ status: 'EM_ANDAMENTO' }), ['Alfa fictício']);
  assert.deepEqual(await nomes({ responsavel: 'Resp A' }), ['Beta fictício']);
  assert.deepEqual(await nomes({ area: 'Área 1' }), ['Alfa fictício']);
  assert.deepEqual(await nomes({ prioridade: 'MEDIA' }), ['Beta fictício']);
  assert.deepEqual(await nomes({ busca: 'gep-002' }), ['Beta fictício']);
  const filtrado = await projetos.list(operador, { prioridade: 'ALTA' });
  assert.equal(filtrado.resumo.total, 2); // o indicador não muda com o filtro
  for (const f of [{ status: 'X' }, { prioridade: 'X' }, { busca: 'x'.repeat(121) }, { area: 5 }]) {
    await assert.rejects(projetos.list(operador, f), ValidationError);
  }

  const sem = await setup({ pesos: [null, null, null, null, null, null, null], dias: null });
  await sem.projetos.create(sem.operador, { nome: 'Gama fictício' }, 'c');
  const lista = await sem.projetos.list(sem.operador);
  assert.match(lista.problemaPesos, /Sem peso vigente/);
  assert.equal(lista.itens[0].info.avanco, null);
  assert.equal(lista.resumo.avancoMedio, null);
});

test('GEP-16 pauta semanal (v39.68:233-249): grupos, janela e dias pelos parâmetros, texto com assinatura opcional', async () => {
  const { projetos, operador, clock } = await setup({ assinatura: 'Assinatura fictícia' });
  await projetos.create(operador, { nome: 'Atrasado fictício', terminoPrevisto: '2026-12-20' }, 'c');
  const bloq = await projetos.create(operador, { nome: 'Bloqueado fictício' }, 'c');
  await projetos.setStatus(operador, bloq.id, { statusManual: 'BLOQUEADO', motivo: 'Sem material', versao: 1 }, 'c');
  const entrega = await projetos.create(operador, { nome: 'Entrega fictícia', responsavel: 'Resp X', terminoPrevisto: '2027-01-05' }, 'c');
  await projetos.setEtapa(operador, entrega.id, 2, { pct: 50, fim: '2027-01-02', versao: 1 }, 'c');
  await projetos.addDiario(operador, entrega.id, { tipo: 'PENDENCIA', texto: 'Pendência fictícia', versao: 2 }, 'c');
  const parado = await projetos.create(operador, { nome: 'Parado fictício' }, 'c');
  await projetos.setEtapa(operador, parado.id, 0, { pct: 50, versao: 1 }, 'c');
  const feito = await projetos.create(operador, { nome: 'Feito fictício' }, 'c');
  await projetos.setEtapa(operador, feito.id, 6, { pct: 100, versao: 1 }, 'c');
  clock.now += 20 * 86_400_000; // 19/01/2027: o "parado" fica sem atualização há 20 dias

  const { hoje, cfg, itens } = await projetos.carteira();
  assert.equal(hoje, '2027-01-19');
  const grupos = pautaSemanal(itens, { hoje, janela: cfg.janela, diasSemAtualizar: cfg.diasSemAtualizar });
  const por = Object.fromEntries(grupos.map((g) => [g.chave, g.itens.map((o) => `${o.x.projeto.nome}: ${o.texto}`)]));
  assert.ok(por.ATRASADOS.some((s) => s.startsWith('Atrasado fictício: término previsto 20/12/2026 passou')));
  assert.deepEqual(por.BLOQUEADOS, ['Bloqueado fictício: Sem material']);
  assert.ok(por.RISCOS.includes('Entrega fictícia: Pendência: Pendência fictícia'));
  assert.ok(por.SEM_ATUALIZACAO.some((s) => s.startsWith('Parado fictício: última em 30/12/2026')));
  assert.equal(grupos.find((g) => g.chave === 'ENTREGAS').titulo, 'Entregas nos próximos 7 dias');
  assert.ok(itens.every((x) => x.projeto.nome !== 'Feito fictício' || x.info.status === 'CONCLUIDO'));
  assert.ok(
    !Object.values(por)
      .flat()
      .some((s) => s.startsWith('Feito fictício')),
  ); // concluído com pós 100% sai

  // entregas: janela a partir de hoje (fim de etapa e término previsto)
  const cedo = pautaSemanal(itens, { hoje: '2026-12-30', janela: 7, diasSemAtualizar: 15 });
  assert.deepEqual(
    cedo.find((g) => g.chave === 'ENTREGAS').itens.map((o) => o.texto),
    ['Planejamento até 02/01 · Resp X', 'término previsto 05/01'],
  );
  assert.equal(pautaSemanal(itens, { hoje, janela: 7, diasSemAtualizar: null }).find((g) => g.chave === 'SEM_ATUALIZACAO').itens.length, 0);

  const texto = textoPauta(grupos, { hoje, assinatura: cfg.assinatura });
  assert.match(texto, /^\*Reunião semanal de projetos \(GEP\) — 19\/01\/2027\*/);
  assert.match(texto, /\*Bloqueados \/ suspensos \(1\)\*\n• GEP-002 Bloqueado fictício — Sem material/);
  assert.match(texto, /Revisar: prazos, pendências, responsáveis e decisões necessárias\.\n\nAssinatura fictícia$/);
  assert.match(
    textoPauta([{ titulo: 'Vazio', itens: [] }], { hoje, assinatura: null }),
    /\*Vazio \(0\)\*\n— nenhum\n\nRevisar: .*necessárias\.$/,
  );

  const ficha = itens.find((x) => x.projeto.nome === 'Entrega fictícia');
  assert.equal(
    textoProjeto(ficha),
    '*GEP-003 · Entrega fictícia*\nFase: Abertura · Status: Atrasado (término previsto 05/01/2027 passou · Planejamento venceu em 02/01/2027)\nAvanço: 8%\nResponsável: Resp X\nTérmino previsto: 05/01/2027\nRiscos/pendências em aberto:\n• Pendência: Pendência fictícia',
  );
  assert.equal(
    textoProjeto({
      ...ficha,
      projeto: { ...ficha.projeto, codigo: null, responsavel: null, terminoPrevisto: null, proximaEntrega: 'Próxima fictícia' },
      diario: [],
      info: { ...ficha.info, avanco: null },
    })
      .split('\n')
      .slice(0, 1)[0],
    '*sem código · Entrega fictícia*',
  );
});

test('GEP-17 resumo mensal (v39.68:450-506): concluídos e decisões do mês, acima do orçamento, riscos', async () => {
  const { projetos, operador } = await setup();
  const a = await projetos.create(operador, { nome: 'Acima fictício', orcamentoPrevisto: '100', orcamentoReal: '150' }, 'c');
  await projetos.addDiario(operador, a.id, { tipo: 'DECISAO', texto: 'Decisão fictícia', data: '2026-12-10', versao: 1 }, 'c');
  await projetos.addDiario(operador, a.id, { tipo: 'DECISAO', texto: 'Decisão antiga', data: '2026-11-10', versao: 2 }, 'c');
  await projetos.addDiario(operador, a.id, { tipo: 'RISCO', texto: 'Risco fictício', versao: 3 }, 'c');
  const b = await projetos.create(operador, { nome: 'Concluído fictício', orcamentoPrevisto: '0', orcamentoReal: '10' }, 'c');
  await projetos.setEtapa(operador, b.id, 5, { pct: 100, versao: 1 }, 'c');
  const { itens } = await projetos.carteira();
  const r = resumoMensal(itens, '2026-12');
  assert.deepEqual(
    r.concluidos.map((x) => x.projeto.nome),
    ['Concluído fictício'],
  );
  assert.deepEqual(
    r.decisoes.map((o) => o.d.texto),
    ['Decisão fictícia'],
  );
  assert.deepEqual(
    r.acimaDoOrcamento.map((x) => x.projeto.nome),
    ['Acima fictício'],
  );
  assert.deepEqual(
    r.riscos.map((o) => o.d.texto),
    ['Risco fictício'],
  );
  assert.equal(r.resumo.orcamentoRealCentavos, 16_000);
  assert.equal(resumoMensal(itens, '2027-01').concluidos.length, 0);
  assert.equal(resumoCarteira([]).avancoMedio, null);
});

// Revisão independente (30/12): importação pelas regras da ficha, % "100%" guardado como 1, dinheiro de fórmula e leitura limitada.
const linhaPortfolio = (codigo, nome, over = {}) => {
  const l = [codigo, nome, '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''];
  for (const [i, v] of Object.entries(over)) l[Number(i)] = v;
  return l;
};

test('GEP-18 células: 100% guardado como 1 vira 100; fração vira %; texto "1" é 1%; dinheiro de fórmula com resto flutuante', () => {
  assert.equal(pctCel(1).valor, 100);
  assert.equal(pctCel(0.5).valor, 50);
  assert.equal(pctCel('1').valor, 1);
  assert.equal(pctCel('100%').valor, 100);
  assert.equal(pctCel(0).valor, 0);
  const planilha = readWorkbook(
    planilhaGepFicticia({ portfolio: [linhaPortfolio('GEP-950', 'Fictício dinheiro', { 12: 1234.5, 13: 0.1 + 0.2 })], cronograma: null }),
  );
  const plano = planejarImportacao(planilha, [], '2026-12-30');
  assert.deepEqual(plano.erros, []);
  assert.equal(plano.itens[0].campos.orcamentoPrevistoCentavos, 123450);
  assert.equal(plano.itens[0].campos.orcamentoRealCentavos, 30);
});

test('GEP-19 leitura da planilha limitada: área declarada gigante não vira milhões de linhas nem de colunas', () => {
  // Arquivo pequeno com <dimension ref="A1:XFD1048576"> (o leitor antigo montava ~1 mi × 16 mil células e travava o processo).
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Código', 'Projeto']]), 'Portfólio GEP');
  const zip = XLSX.CFB.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const entrada = zip.FileIndex[zip.FullPaths.findIndex((p) => p.endsWith('worksheets/sheet1.xml'))];
  const xml = Buffer.from(entrada.content).toString('utf8');
  assert.match(xml, /<dimension ref="A1:B1"/);
  entrada.content = Buffer.from(xml.replace(/<dimension ref="[^"]*"/, '<dimension ref="A1:XFD1048576"'));
  const inicio = Date.now();
  const linhas = readWorkbook(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' })).abas['Portfólio GEP'];
  assert.ok(Date.now() - inicio < 5000);
  assert.ok(linhas.length <= 5100, `linhas: ${linhas.length}`);
  assert.ok(linhas.every((l) => l.length <= 52));
  assert.deepEqual(linhas[0].slice(0, 2), ['Código', 'Projeto']);
});

test('GEP-20 importação usa as regras da ficha: Concluído na planilha → término realizado, sem status manual, evento na trilha', async () => {
  const { world, projetos, store, operador, trilha, clock } = await setup();
  const a = await projetos.create(operador, { nome: 'Fictício bloqueado' }, 'c');
  await projetos.setStatus(operador, a.id, { statusManual: 'BLOQUEADO', motivo: 'Motivo fictício', versao: 1 }, 'c');
  const arquivos = createGepArquivosService({
    projetos,
    store,
    authorizer: world.authorizer,
    audit: world.audit,
    transaction: world.transaction,
    clock: () => new Date(clock.now),
    newId: sequentialIds('imp'),
    readWorkbook,
    renderWorkbook: () => Buffer.alloc(0),
    renderPdf: () => Buffer.alloc(0),
  });
  const enviar = (portfolio, cronograma = null) => ({
    nome: 'gep.xlsx',
    arquivo: planilhaGepFicticia({ portfolio, cronograma }).toString('base64'),
  });

  // Cronograma: Execução a 100% conclui as etapas anteriores (a ficha faz igual).
  const novo = enviar([linhaPortfolio('GEP-960', 'Fictício novo')], [['GEP-960', 'Fictício novo', 'Execução', '', '', '', '', 1, '']]);
  await arquivos.importar(operador, novo, 'c');
  const criado = (await projetos.list(operador, {})).itens.find((x) => x.projeto.codigo === 'GEP-960');
  assert.deepEqual(
    criado.etapas.map((e) => e.pct),
    [100, 100, 100, 100, 0, 0, 0],
  );

  await arquivos.importar(operador, enviar([linhaPortfolio('GEP-001', 'Fictício bloqueado', { 7: 'Concluído' })]), 'c');
  const ficha = await projetos.get(operador, a.id);
  assert.equal(ficha.projeto.terminoReal, '2026-12-30');
  assert.equal(ficha.projeto.statusManual, null);
  assert.equal(ficha.projeto.statusMotivo, null);
  assert.equal(ficha.info.status, 'CONCLUIDO');
  const ultima = (await trilha()).filter((e) => e.entityId === a.id).at(-1);
  assert.equal(ultima.after.Evento, 'Projeto concluído (entrega e encerramento)');
});

test('GEP-21 diário: só risco e pendência se marcam como resolvidos', async () => {
  const { projetos, operador, store } = await setup();
  const a = await projetos.create(operador, { nome: 'Fictício' }, 'c');
  await projetos.addDiario(operador, a.id, { tipo: 'NOTA', texto: 'Nota fictícia', versao: 1 }, 'c');
  const [nota] = await store.diarioOf(a.id);
  await assert.rejects(projetos.resolverDiario(operador, a.id, nota.id, { versao: 2 }, 'c'), StateConflictError);
});

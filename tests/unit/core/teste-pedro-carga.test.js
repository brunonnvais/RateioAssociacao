// Teste do Pedro de 12/12/2026 (NSI-231), itens 1 a 10: a carga do SIGA de ponta a ponta com um backup FICTÍCIO no formato do
// SIGA v39.45, montado a partir das fixtures de aceite (clientes CLI-xx, DA-35). Os nomes que o próprio código do SIGA fixa
// (o cliente do Relógio 3, o restaurante, o da base − 85%, os papéis do lixo) vêm de siga-formato.js, nunca escritos aqui.
// Prova: (1) o que a carga cria é o cadastro e os parâmetros das fixtures; (2) o G3 e o lixo calculados com o que a carga criou
// dão EXATAMENTE os mesmos centavos que as fixtures — que o aceite já confere contra o SIGA (R$ 0,01).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { exactFraction, pesagensDasFracoes, readSigaBackup } from '../../../src/server/core/carga-siga/siga-backup.js';
import { sugestoesDePara } from '../../../src/server/core/carga-siga/carga-service.js';
import {
  G1G2_CATEGORIAS,
  G3_BASE_MENOS_85,
  G3_CATEGORIAS,
  G3_CLIENTE_RELOGIO_3,
  G3_CLIENTE_RESTAURANTE,
  LIXO_CLIENTE_CONTRATO,
  LIXO_CLIENTE_DIVIDIDO,
  SIGA_RENOMEACOES,
} from '../../../src/server/core/carga-siga/siga-formato.js';
import { calculateG3 } from '../../../src/server/core/g3/calculation.js';
import { calculateLixo } from '../../../src/server/core/lixo/calculation.js';
import { calcInput, fixtureAceite } from '../../aceite/montar-g3.js';
import { calcInputLixo, fixtureLixo } from '../../aceite/montar-gerador-lixo.js';

const MES = '2026-09';
const SEARA = `CLI-01 ${G3_BASE_MENOS_85.source}`; // o SIGA acha o cliente da base − 85% pelo nome
/** Código da fixture → nome que o backup do SIGA usa para ele. */
const NOME = { 'CLI-01': SEARA, 'CLI-04': G3_CLIENTE_RELOGIO_3, 'CLI-06': G3_CLIENTE_RESTAURANTE };
const nome = (code) => NOME[code] ?? code;
const MODELO = 'Olá,\r\nfoi realizado(a) {{descricao}}.\r\nCliente: {{cliente}} — Valor: R$ {{valor}} — {{numOps}} ({{data}}).';

/** O backup do SIGA (só as chaves da carga) a partir das fixtures de aceite de set/2026. */
function backupDasFixtures() {
  const g3 = fixtureAceite(MES);
  const lixo = fixtureLixo('2026-08');
  const fatura = Object.fromEntries(g3.entradas.espelho.map((r) => [r.linha, [Number(r.quantidade ?? 0), Number(r.valor)]]));
  const custoG3 = Object.fromEntries(
    g3.entradas.custos.map((r) => [g3.cadastro.categorias.find((c) => c.chave === r.categoria).nome, Number(r.valor)]),
  );
  const relogio = Object.fromEntries(g3.entradas.relogios.map((r) => [r.relogio, Number(r.valor)]));
  const frac = (list) => Object.fromEntries(list.map((i) => [nome(i.cliente), Number(i.percentual) / 100]));
  const p = lixo.parametros;
  const pesagens = ['lixo.pesagem_g12', 'lixo.pesagem_cliente_g2g3', 'lixo.pesagem_cliente_contrato', 'lixo.pesagem_via'].map((k) =>
    Number(p[k]),
  );
  const total = pesagens.reduce((a, b) => a + b, 0);
  const dados = {
    rateios_areas: {
      'Setor Geral': [
        { nome: 'CLI-21 Matriz', area: 1000 },
        { nome: 'CLI-22', area: 500 },
        { nome: 'Vacância Mezanino (G3)', area: 300 },
        { nome: 'Outros', area: 50 },
      ],
      'G2 ADM': [{ nome: 'Vacância (G2 ADM)', area: 120 }],
    },
    rateios_contatos: {},
    rateios_lancamentos: [
      { numOps: 'OPS-1', data: '2026-08-01', clientes: [{ nome: 'CLI-22', notaFiscal: true, pctImposto: 14.25 }] },
      { numOps: 'OPS-2', data: '2026-09-01', clientes: [{ nome: 'CLI-22', notaFiscal: false }] },
    ],
    rateios_txadm_padrao: 15,
    rateios_imposto_padrao: '14.25',
    rateios_comunicado_template: MODELO, // texto puro, como o SIGA guarda
    energia_meses: [
      {
        mes: MES,
        clientes: [{ nome: 'CLI-21', kwh: 10 }],
        custos: Object.fromEntries(G1G2_CATEGORIAS.map(([cat], i) => [cat, 100 + i])),
      },
    ],
    energia_g3_meses: [
      {
        mes: MES,
        cmPctFonte: 'planilha',
        clientes: g3.clientes.filter((c) => c !== 'CLI-06').map((c) => ({ nome: nome(c) })),
        custos: custoG3,
        rs: {
          fatura,
          mlTarifa: Number(g3.parametros['g3.ml_tarifa_fixo']),
          mlFonte: 'fixo',
          baseModo: 'planilha',
          relogios: { r1: relogio.r1, r2: relogio.r2, rel6: relogio.rel6, fp: 40, ediva: relogio.cli06, rel3Assai: relogio.rel3Cli04 },
          manutG3: { valor: 0, cliente: SEARA },
          dist: { rel6: frac(g3.distribuicoes['g3.vestiario']), vuc: frac(g3.distribuicoes['g3.vuc']) },
          excecoes: [],
        },
      },
    ],
    gerador_meses: {},
    lixo_meses: {
      [MES]: {
        caminhao: Number(p['lixo.caminhao']),
        pragas: Number(p['lixo.pragas']),
        admPct: Number(p['lixo.adm_pct']),
        pesos: { g12: pesagens[0] / total, xodo: pesagens[1] / total, swift: pesagens[2] / total, via: pesagens[3] / total },
        ajPesos: { g12: Number(p['lixo.ajuste_peso_g12']) / 100, xodo: Number(p['lixo.ajuste_peso_cliente_g2g3']) / 100 },
        xodoPctG12: Number(p['lixo.cliente_g2g3_pct_g12']),
        swiftContrato: Number(p['lixo.contrato_valor']),
        swiftPartG12: Number(p['lixo.contrato_parte_g12']),
        xodoSplitG2: Number(p['lixo.cliente_g2g3_parte_g2']),
        xodoCv: '9001',
        swiftCv: '9002',
        clientes: lixo.distribuicao.map((d) => ({ nome: d.cliente, pct: Number(d.percentual), ajAdm: Number(d.ajusteAdm), cv: '' })),
      },
    },
  };
  return {
    app: 'SIGA',
    versao: 2,
    dados: Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])),
  };
}

test('PEDRO-01 frações do SIGA → fração exata e pesagens em kg com as mesmas proporções (item 9)', () => {
  assert.deepEqual(exactFraction(1980 / 10100), { num: 99n, den: 505n });
  assert.equal(exactFraction(Math.PI), null, 'número que não é razão de pesagens');
  assert.deepEqual(pesagensDasFracoes({ g12: 1980 / 10100, xodo: 3720 / 10100, swift: 1720 / 10100, via: 2680 / 10100 }), {
    kg: { g12: '99', xodo: '186', swift: '86', via: '134' },
    total: '505',
  });
  assert.equal(pesagensDasFracoes({ a: Math.PI, b: 0.5 }), null);
});

test('PEDRO-02 de-para sugerido (item 2): renomeações do SIGA e o mesmo nome principal; nunca dois nomes do ABL', () => {
  const [[antigo, novo]] = Object.entries(SIGA_RENOMEACOES);
  const nomes = [
    { nome: antigo.toUpperCase(), origens: ['G1G2', 'LIXO'] },
    { nome: novo, origens: ['ABL'] },
    { nome: 'CLI-21', origens: ['G1G2'] },
    { nome: 'CLI-21 Extra', origens: ['G1G2'] },
    { nome: 'CLI-21 Matriz', origens: ['ABL'] },
    { nome: 'CLI-30 A', origens: ['ABL'] },
    { nome: 'CLI-30 B', origens: ['ABL'] },
    { nome: 'CLI-30', origens: ['G3'] },
  ];
  const pares = sugestoesDePara(nomes).map((s) => [s.de, s.para]);
  assert.deepEqual(
    pares.sort(),
    [
      ['CLI-21', 'CLI-21 Matriz'],
      ['CLI-21 Extra', 'CLI-21 Matriz'],
      [antigo.toUpperCase(), novo],
    ].sort(),
  );
  assert.ok(!pares.some(([de]) => de === 'CLI-30'), 'dois candidatos no ABL: sem sugestão (decide quem carrega)');
});

test('PEDRO-03 carga de ponta a ponta: de-para obrigatório; vacância desmarcada; cadastros do G1+G2 e do G3; Ediva; papéis; pesagens; modelo; NF por lançamento', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const backup = backupDasFixtures();
  const read = readSigaBackup(backup);
  assert.ok(
    read.naoImportado.some((n) => /NF de CLI-22 varia por lançamento no SIGA \(NF 14,25%: OPS-1; sem NF: OPS-2\)/.test(n)),
    'item 10',
  );

  // Item 2: sem decidir o de-para, a prévia não deixa enviar.
  const first = await env.cargaSiga.preview(operador, { backup, inicio: MES });
  const sugestao = first.sugestoes.find((s) => s.de === 'CLI-21');
  assert.ok(sugestao, 'CLI-21 (energia) × CLI-21 Matriz (ABL)');
  assert.ok(first.erros.some((e) => /De-para: decida se "CLI-21" é o mesmo cliente que "CLI-21 Matriz"/.test(e)));
  await assert.rejects(
    env.cargaSiga.submit(operador, { backup, inicio: MES, justificativa: 'carga' }, 'c'),
    (e) => e.code === 'plan-errors',
  );

  const depara = { [sugestao.id]: true };
  const plan = await env.cargaSiga.preview(operador, { backup, inicio: MES, depara });
  assert.deepEqual(plan.erros, []);
  assert.ok(!plan.clientes.some((c) => c.nome === 'CLI-21'), 'CLI-21 foi para o CLI-21 Matriz');
  assert.ok(
    plan.clientes.some((c) => c.nome === G3_CLIENTE_RESTAURANTE),
    'item 6: o restaurante vira cliente',
  );
  assert.equal(plan.areas.find((a) => a.cliente === 'Vacância Mezanino (G3)').marcadoPorPadrao, false, 'item 1');
  assert.equal(plan.areas.find((a) => a.cliente === 'Outros').marcadoPorPadrao, false, 'item 1');
  assert.equal(plan.areas.find((a) => a.cliente === 'CLI-22').marcadoPorPadrao, undefined, 'cliente normal: marcado');
  assert.ok(plan.modelo, 'item 8');

  const id = await env.submit(() =>
    env.cargaSiga.submit(operador, { backup, inicio: MES, depara, justificativa: 'Carga de teste.' }, 'c-pedro'),
  );
  const pending = await env.approvalStore.get(id);
  assert.match(pending.payload.after['De-para aceito (mesmo cliente)'], /CLI-21 → CLI-21 Matriz/);
  await env.approve(id);
  await env.approve(id);
  assert.equal((await env.approvalStore.get(id)).status, 'approved');

  const clientes = new Map();
  for (const name of [
    ...Object.values(NOME),
    'CLI-02',
    'CLI-03',
    'CLI-05',
    'CLI-21 Matriz',
    'CLI-22',
    LIXO_CLIENTE_DIVIDIDO,
    LIXO_CLIENTE_CONTRATO,
  ]) {
    const client = await env.registryStore.findClientByShortName(name);
    assert.ok(client, `cliente ${name}`);
    clientes.set(client.id, Object.entries(NOME).find(([, n]) => n === name)?.[0] ?? name);
  }

  const code = (clientId) => clientes.get(clientId) ?? clientId;
  const cli21 = await env.registryStore.findClientByShortName('CLI-21 Matriz');
  assert.ok(
    cli21.aliases.some((a) => a.origem === 'G1G2' && a.texto === 'CLI-21'),
    'a grafia da energia vira nome na planilha',
  );

  // Item 1: no lançamento do ABL, vacância e "Outros" vêm desmarcados.
  const groups = await env.registryStore.listGroups();
  const prepared = await env.abl.prepare(
    operador,
    MES,
    groups.map((g) => g.id),
  );
  assert.equal(prepared.candidatos.find((c) => c.cliente === 'Vacância Mezanino (G3)').marcado, false);
  assert.equal(prepared.candidatos.find((c) => c.cliente === 'Vacância (G2 ADM)').marcado, false);
  assert.equal(prepared.candidatos.find((c) => c.cliente === 'CLI-22').marcado, true);

  // Item 4: as categorias do G1+G2 (a manutenção com o papel e o % padrão do nome; o máximo da DA-23).
  const g1g2 = await env.g1g2Setup.setupAt(MES);
  assert.deepEqual(
    g1g2.categorias.map((c) => c.nome),
    G1G2_CATEGORIAS.map(([cat]) => cat),
  );
  assert.equal(g1g2.categorias.filter((c) => c.papel === 'MANUTENCAO_G1G2').length, 1);
  assert.equal(await env.parameters.valueAt('g1g2.manutencao_pct_padrao', MES), '15');
  assert.equal(await env.parameters.valueAt('g1g2.manutencao_pct_maximo', MES), '25');

  // Itens 5 a 7: o cadastro do G3 e os parâmetros iguais aos da fixture.
  const fx = fixtureAceite(MES);
  const g3 = await env.g3Setup.setupAt(MES);
  assert.deepEqual(
    g3.linhas.map(({ nome, unidade, papel }) => ({ nome, unidade, papel })),
    fx.cadastro.linhas.map(({ nome, unidade, papel }) => ({ nome, unidade, papel })),
  );
  assert.deepEqual(
    g3.categorias.map(({ nome, entraEmA, papel }) => ({ nome, entraEmA, papel })),
    G3_CATEGORIAS.map(([nome, entraEmA, papel]) => ({ nome, entraEmA, papel })),
  );
  assert.deepEqual(
    g3.relogios.map((r) => [r.unidade, r.destino, r.clienteId ? code(r.clienteId) : (r.distribuicao ?? null)]),
    fx.cadastro.relogios.map((r) => [r.unidade, r.destino, r.cliente ?? r.distribuicao ?? null]),
  );
  for (const key of ['g3.ml_tarifa_fonte', 'g3.ml_tarifa_fixo', 'g3.fator_relogio', 'g3.base_modo', 'g3.cm_fonte_padrao']) {
    assert.equal(await env.parameters.valueAt(key, MES), fx.parametros[key], key);
  }

  for (const key of ['g3.cliente_base_menos_manutencao_85', 'g3.cliente_manutencao_designada']) {
    assert.equal(code(await env.parameters.valueAt(key, MES)), fx.parametros[key], key);
  }

  assert.equal(code(await env.parameters.valueAt('lixo.cliente_g2g3', MES)), LIXO_CLIENTE_DIVIDIDO);
  assert.equal(code(await env.parameters.valueAt('lixo.cliente_contrato', MES)), LIXO_CLIENTE_CONTRATO);
  const dividido = await env.registryStore.findClientByShortName(LIXO_CLIENTE_DIVIDIDO);
  assert.ok(
    dividido.codigos.some((c) => c.rateio === 'LIXO' && c.codigo === '9001'),
    'CV do cliente dividido',
  );

  // Item 8: o modelo do comunicado ativo, com o texto do backup.
  const abl = await env.ablSetup.setupAt(MES);
  assert.equal(abl.modelos.length, 1);
  assert.equal(abl.modelos[0].texto, MODELO.replace(/\r\n/g, '\n'));

  // O G3 calculado com o cadastro e os parâmetros que a carga criou = o da fixture, centavo a centavo.
  const original = calcInput(fx);
  const byName = (list, name) => list.find((item) => item.nome === name);
  const lineId = new Map(g3.linhas.map((l) => [l.id, fx.cadastro.linhas.find((f) => f.nome === l.nome).chave]));
  const catId = new Map(g3.categorias.map((c) => [c.id, fx.cadastro.categorias.find((f) => f.nome === c.nome).chave]));
  const meterKey = (r) =>
    fx.cadastro.relogios.find(
      (f) =>
        f.unidade === r.unidade &&
        f.destino === r.destino &&
        (f.cliente ?? f.distribuicao ?? null) === (r.clienteId ? code(r.clienteId) : (r.distribuicao ?? null)),
    ).chave;
  const loaded = {
    ...original,
    params: {
      ...original.params,
      mlFonte: await env.parameters.valueAt('g3.ml_tarifa_fonte', MES),
      mlFixo: await env.parameters.valueAt('g3.ml_tarifa_fixo', MES),
      fatorRelogio: await env.parameters.valueAt('g3.fator_relogio', MES),
      baseModo: await env.parameters.valueAt('g3.base_modo', MES),
      cmFontePadrao: await env.parameters.valueAt('g3.cm_fonte_padrao', MES),
      clienteBaseMenos85: code(await env.parameters.valueAt('g3.cliente_base_menos_manutencao_85', MES)),
      clienteManutencaoDesignada: code(await env.parameters.valueAt('g3.cliente_manutencao_designada', MES)),
      distribuicoes: Object.fromEntries(
        await Promise.all(
          ['g3.vestiario', 'g3.vuc'].map(async (key) => [
            key,
            (await env.parameters.distributionAt(key, MES)).map((i) => ({ clienteId: code(i.clienteId), percentual: i.percentual })),
          ]),
        ),
      ),
    },
    setup: {
      linhas: g3.linhas.map((l) => ({ ...l, id: lineId.get(l.id) })),
      categorias: g3.categorias.map((c) => ({ ...c, id: catId.get(c.id) })),
      relogios: g3.relogios.map((r) => ({ ...r, id: meterKey(r), clienteId: r.clienteId ? code(r.clienteId) : null })),
    },
  };
  assert.ok(byName(g3.relogios, 'Relógio 3'));
  const [a, b] = [calculateG3(original), calculateG3(loaded)];
  assert.equal(b.totalCobradoCentavos, a.totalCobradoCentavos);
  assert.deepEqual(
    b.linhas.map((l) => [l.clienteId, l.centavos]),
    a.linhas.map((l) => [l.clienteId, l.centavos]),
  );

  // O lixo com as pesagens que a carga criou (proporções em kg) = o da fixture (kg da balança), centavo a centavo.
  const lx = fixtureLixo('2026-08');
  const lixoOriginal = calcInputLixo(lx);
  const lixoLoaded = {
    ...lixoOriginal,
    params: {
      ...lixoOriginal.params,
      pesagemG12: await env.parameters.valueAt('lixo.pesagem_g12', MES),
      pesagemDividido: await env.parameters.valueAt('lixo.pesagem_cliente_g2g3', MES),
      pesagemContrato: await env.parameters.valueAt('lixo.pesagem_cliente_contrato', MES),
      pesagemVia: await env.parameters.valueAt('lixo.pesagem_via', MES),
    },
  };
  assert.notEqual(lixoLoaded.params.pesagemG12, lixoOriginal.params.pesagemG12, 'kg diferentes (proporção)');
  const [la, lb] = [calculateLixo(lixoOriginal), calculateLixo(lixoLoaded)];
  assert.deepEqual(
    lb.linhas.map((l) => [l.clienteId, l.centavos]),
    la.linhas.map((l) => [l.clienteId, l.centavos]),
  );
});

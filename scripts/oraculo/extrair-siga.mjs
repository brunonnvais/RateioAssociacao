// Gera o oráculo do SIGA v39.30 em tests/oraculo/ (DA-35, DA-36). Roda só na máquina que tem docs/referencia/ (fora do Git):
//   node scripts/oraculo/extrair-siga.mjs
// 1. Confere o SHA-256 dos arquivos do SIGA (a versão de referência é fixa).
// 2. Copia só as declarações de cálculo (sem seeds, telas, PDF ou dados pessoais) para tests/oraculo/siga/.
// 3. Gera as fixtures rodando o SIGA original completo num vm (seeds, patches e, no G3, o botão "Carregar da planilha").
// 4. Troca os nomes dos clientes por códigos (tabela local docs/referencia/mapa-clientes.local.json) e falha se sobrar algum.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { extractDeclarations } from './declaracoes-js.mjs';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SIGA = join(ROOT, 'docs/referencia/SIGA_v39.30_codigo-fonte/src/js');
const MAPA = join(ROOT, 'docs/referencia/mapa-clientes.local.json');
const OUT = join(ROOT, 'tests/oraculo');

/** SHA-256 dos arquivos do SIGA v39.30 (build de 21/10/2026). Outra versão exige revisar o oráculo inteiro. */
const ORIGEM = {
  '06-rateios-gerador.js': 'f255f3f785beee826ca623a3ff5568e160387b5df681254004d9c47cf21257b2',
  '07-rateios-lixo.js': '6bae12f8acd9e18a4f5bd61afe4a55d28abb3dc3d2daa3793f19b78cce374bef',
  '13-energia-g1g2.js': 'd0bf558137397d27b10e18e1eddca1ee2214d54fd598f743df42459771367a42',
  '14-energia-g3.js': '5e794c2bd485d6a59464fc127a589f54fab0321631b3d09c3ba96c6830fedef8',
  '15-energia-g3-rateio-rs.js': 'e027971559472d2fcfab993068d0a529aae60d0319b7cae6ea49a3c598e41458',
  '16-energia-g1g2-demonstrativos.js': '3864c43c24a241ee497acc13c569466bf0ed305a9fc66a96542c83f712848d4c',
  '18-rateios.js': '78d8ae283dc8292c080b8fffede69160c1e02711734baf7a18757a12261da4dd',
};

/**
 * Declarações copiadas para cada arquivo do oráculo, por arquivo de origem e na ordem de origem. São os identificadores do
 * código-fonte do SIGA; os que contêm nome de cliente aparecem aqui JÁ CODIFICADOS e são traduzidos para o nome original
 * pela tabela local (identificadores), para não haver nome de cliente no código versionado (revisão da E0, B3).
 */
const ORACULOS = {
  'g3.js': [
    [
      '14-energia-g3.js',
      [
        'energiaG3Meses',
        'ENERGIA_G3_AC_DOA',
        'energiaG3AjusteAC',
        'energiaG3CmRegra',
        'energiaG3CmSimples',
        'energiaG3CmFonte',
        'energiaG3CmOficial',
      ],
    ],
    [
      '15-energia-g3-rateio-rs.js',
      [
        'G3RS_BASE_CATS',
        'G3RS_CAT',
        'G3RS_CLI06',
        'G3RS_ENEL_LINHAS',
        'G3RS_ITENS',
        'G3RS_DEFAULT',
        'g3rsMigrarRelogios',
        'g3rsGet',
        'g3rsN',
        'g3rsEhCli01',
        'g3rsCalc',
      ],
    ],
  ],
  'g1g2.js': [['16-energia-g1g2-demonstrativos.js', ['energiaTotalCustos', 'energiaTotalKwh', 'energiaTarifa']]],
  'gerador.js': [['06-rateios-gerador.js', ['gerValorKw', 'gerHoras', 'gerCalc']]],
  'lixo.js': [['07-rateios-lixo.js', ['lixoCalc']]],
  'abl.js': [['18-rateios.js', ['valorBaseCalculado', 'clienteTemExcecaoValida', 'calcularValoresFinais']]],
};

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const ler = (arquivo) => readFileSync(join(SIGA, arquivo), 'utf8');
const escapar = (texto) => texto.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function conferirOrigem() {
  for (const [arquivo, esperado] of Object.entries(ORIGEM)) {
    const obtido = sha256(readFileSync(join(SIGA, arquivo)));
    if (obtido !== esperado) throw new Error(`${arquivo}: SHA-256 diferente do SIGA v39.30 (${obtido}).`);
  }
}

/** Contexto mínimo para rodar os scripts originais (sem DOM): armazenamento em memória e formatadores. */
function contextoSiga() {
  const store = {};
  const ctx = {
    console,
    window: { storage: { get: async (k) => (k in store ? { value: store[k] } : null), set: async (k, v) => void (store[k] = v) } },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    fmtRS: (v) => `R$ ${Number(v).toFixed(2)}`,
    fmtKwh: (v) => Number(v).toFixed(1),
    fmtNum: (v) => Number(v).toFixed(2),
    escapeHtml: (s) => String(s),
    energiaMonthLabel: (s) => s,
    sigaToast: () => {},
    sigaDataLocalISO: () => '2026-10-28',
  };
  vm.createContext(ctx);
  return ctx;
}

const clonar = (valor) => JSON.parse(JSON.stringify(valor));
/** Identificador original do SIGA a partir do codificado (tabela local; o inverso de "identificadores"). */
const original = (codificado, mapa) => Object.entries(mapa.identificadores).find(([, c]) => c === codificado)?.[0] ?? codificado;

async function fixtureG3(mapa) {
  const cli06 = original('cli06', mapa);
  const ctx = contextoSiga();
  vm.runInContext(
    `${ler('14-energia-g3.js')}\n${ler('15-energia-g3-rateio-rs.js')}\n;this.__g3 = { meses: () => energiaG3Meses, G3RS_PATCHES, G3RS_CAT, g3rsCalc,
      seed: seedEnergiaG3IfEmpty, patch: aplicarPatchEnergiaG3, patchRs: aplicarPatchEnergiaG3RS };`,
    ctx,
  );
  const g3 = ctx.__g3;
  await g3.seed();
  await g3.patch();
  await g3.patchRs();
  const saida = {};
  for (const mes of ['2026-08', '2026-09']) {
    const m = g3.meses().find((x) => x.mes === mes);
    // Botão "Carregar da planilha" (15:247-259), sem o confirm e sem redesenhar a tela: custos e rs do patch; depois os
    // custos do relógio do restaurante e do Relógio 6 regravados com o valor dos relógios arredondado a centavos.
    const p = g3.G3RS_PATCHES[mes];
    Object.entries(p.custos).forEach(([c, v]) => (m.custos[c] = v));
    m.rs = clonar(p.rs);
    const k = g3.g3rsCalc(m);
    m.custos[g3.G3RS_CAT[cli06]] = Math.round(k.it[cli06].valor * 100) / 100;
    m.custos[g3.G3RS_CAT.rel6] = Math.round(k.it.rel6.valor * 100) / 100;
    saida[mes] = clonar(m);
  }

  return saida;
}

async function fixtureG1G2() {
  const ctx = contextoSiga();
  vm.runInContext(`${ler('13-energia-g1g2.js')}\n;this.__g = { seed: seedEnergiaIfEmpty, meses: () => energiaMeses };`, ctx);
  await ctx.__g.seed();
  return Object.fromEntries(ctx.__g.meses().map((m) => [m.mes, clonar(m)]));
}

async function fixtureGeradorLixo() {
  const ctx = contextoSiga();
  vm.runInContext(
    `${ler('06-rateios-gerador.js')}\n${ler('07-rateios-lixo.js')}\n;this.__r = { ger: loadGeradorData, lixo: loadLixoData,
      gerMeses: () => gerMeses, lixoMeses: () => lixoMeses };`,
    ctx,
  );
  await ctx.__r.ger();
  await ctx.__r.lixo();
  return { gerador: clonar(ctx.__r.gerMeses()), lixo: clonar(ctx.__r.lixoMeses()) };
}

async function fixtureAbl() {
  const ctx = contextoSiga();
  // Só as áreas (seed ABL de julho/2026) e o lançamento de exemplo. Os contatos (18:86, dado pessoal) não saem daqui.
  vm.runInContext(
    `${ler('18-rateios.js')}\n;this.__a = { areas: () => rateiosAreas, lanc: () => rateiosLancamentos, seedAreas: seedRateiosAreasIfEmpty,
      seedLanc: seedRateiosLancamentosIfEmpty };`,
    ctx,
  );
  await ctx.__a.seedAreas();
  await ctx.__a.seedLanc();
  return { areas: clonar(ctx.__a.areas()), lancamentos: clonar(ctx.__a.lanc()) };
}

/** Identificadores do código com nome de cliente (ex.: chaves de objeto) trocam igual no código e nas fixtures: a lógica não muda. */
function codificar(texto, mapa) {
  let saida = texto;
  for (const [trecho, troca] of Object.entries(mapa.trechos)) saida = saida.split(trecho).join(troca);
  const identificadores = Object.keys(mapa.identificadores).sort((a, b) => b.length - a.length);
  for (const nome of identificadores) saida = saida.split(nome).join(mapa.identificadores[nome]);
  const nomes = Object.keys(mapa.nomes).sort((a, b) => b.length - a.length);
  for (const nome of nomes) {
    saida = saida.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escapar(nome)}(?![\\p{L}\\p{N}_])`, 'gu'), mapa.nomes[nome]);
  }

  return saida;
}

/** Nomes distintivos: em qualquer lugar (inclusive dentro de identificadores). Curtos (siglas): só como palavra. */
/** Codifica chaves e textos de um dado (antes de serializar: no JSON, "\n" grudaria na palavra seguinte). */
function codificarDados(valor, mapa) {
  if (typeof valor === 'string') return codificar(valor, mapa);
  if (Array.isArray(valor)) return valor.map((item) => codificarDados(item, mapa));
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [codificar(k, mapa), codificarDados(v, mapa)]));
  }

  return valor;
}

function conferirSemNomes(arquivo, texto, mapa) {
  const padroes = [
    ...mapa.verificarTrecho.map((termo) => new RegExp(escapar(termo), 'giu')),
    ...mapa.verificarPalavra.map((termo) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapar(termo)}(?![\\p{L}\\p{N}_])`, 'giu')),
  ];
  const linhas = texto.split('\n');
  const sobras = [];
  for (const padrao of padroes) {
    for (const achado of texto.matchAll(padrao)) {
      const n = texto.slice(0, achado.index).split('\n').length;
      sobras.push(`  ${arquivo}:${n} "${achado[0]}": ${linhas[n - 1].trim().slice(0, 140)}`);
    }
  }

  if (sobras.length) throw new Error(`Sobraram nomes de clientes (inclua na tabela local):\n${sobras.join('\n')}`);
}

async function main() {
  conferirOrigem();
  const mapa = JSON.parse(readFileSync(MAPA, 'utf8'));
  mkdirSync(join(OUT, 'siga'), { recursive: true });
  mkdirSync(join(OUT, 'fixtures'), { recursive: true });
  const manifesto = { origem: 'SIGA v39.30 (build 21/10/2026)', sha256: ORIGEM, oraculos: {}, fixtures: [] };

  for (const [destino, partes] of Object.entries(ORACULOS)) {
    const blocos = [];
    const exportados = [];
    manifesto.oraculos[destino] = [];
    for (const [arquivo, nomes] of partes) {
      for (const d of extractDeclarations(
        ler(arquivo),
        nomes.map((nome) => original(nome, mapa)),
      )) {
        blocos.push(`// ${arquivo}:${d.line}\n${d.code}`);
        exportados.push(d.name);
        manifesto.oraculos[destino].push(`${d.name} (${arquivo}:${d.line})`);
      }
    }

    const cabecalho =
      `// GERADO por scripts/oraculo/extrair-siga.mjs — não editar. Declarações de cálculo do SIGA v39.30 copiadas sem\n` +
      `// alteração de lógica; nomes de clientes trocados por códigos (DA-35). Script (não módulo): carregado num vm.\n` +
      `/* eslint-disable */\n`;
    const exportar = `\n;this.__oraculo = { ${exportados.join(', ')} };\n`;
    const texto = codificar(cabecalho + blocos.join('\n\n') + exportar, mapa);
    conferirSemNomes(destino, texto, mapa);
    writeFileSync(join(OUT, 'siga', destino), texto);
  }

  const { gerador, lixo } = await fixtureGeradorLixo();
  const fixtures = {
    'g3.json': await fixtureG3(mapa),
    'g1g2.json': await fixtureG1G2(),
    'gerador.json': gerador,
    'lixo.json': lixo,
    'abl.json': await fixtureAbl(),
  };
  for (const [arquivo, dados] of Object.entries(fixtures)) {
    const texto = `${JSON.stringify(codificarDados(dados, mapa), null, 1)}\n`;
    conferirSemNomes(arquivo, texto, mapa);
    writeFileSync(join(OUT, 'fixtures', arquivo), texto);
    manifesto.fixtures.push(arquivo);
  }

  const textoManifesto = `${JSON.stringify(codificarDados(manifesto, mapa), null, 2)}\n`;
  conferirSemNomes('MANIFESTO.json', textoManifesto, mapa);
  writeFileSync(join(OUT, 'siga', 'MANIFESTO.json'), textoManifesto);
  console.log('Oráculo gerado em tests/oraculo/.');
}

await main();

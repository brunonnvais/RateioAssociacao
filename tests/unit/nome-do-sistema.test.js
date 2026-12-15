// E8 (Tadeu, 06/11/2026): o sistema se chama Pulso. Falha se sobrar "Rateio da Associação" como NOME DO SISTEMA ou um
// identificador técnico antigo em qualquer arquivo versionado (inclusive o texto dos guias .docx). O rateio da associação como
// FUNÇÃO continua: escrito com "associação" em minúsculas, ou pelo nome de cada rateio ("Rateio de energia elétrica — G3",
// "Rateio-Energia-G1G2-…xlsx").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { APP_NAME } from '../../src/web/js/routes.js';
import { RODAPE_EMITIDO, RODAPE_PREVIA } from '../../src/server/core/documents/document-model.js';

/** O nome antigo em qualquer grafia (com ou sem acento, maiúsculas, quebrado em linhas); a função tem "associação" minúscula. */
const OLD_NAME = /Rateio\s+da\s+(Associa[cç][aã]o)/gi;
const isSystemName = (text) => [...text.matchAll(OLD_NAME)].some((match) => match[1][0] === match[1][0].toUpperCase());

/** Registros históricos: contam o que foi feito, com o nome da época (docs/planos/e8-pulso.md, seção 1). */
const HISTORY = [
  [/^prisma\/migrations\/20261028150000_e0_base\/migration\.sql$/, 'migration da E0, já aplicada: o Prisma confere o checksum'],
  [/^docs\/auditoria\/e[0-7](\.\d)?\.md$/, 'Trilha A–K das entregas E0–E7.2'],
  [/^docs\/planos\/e[0-7]/, 'planos das entregas E0–E7.2'],
  [/^docs\/planos\/e8(\.1)?-pulso(-tar)?\.md$/, 'os planos da E8 e da E8.1 citam os nomes antigos'],
  [/^docs\/auditoria\/e8(\.1)?\.md$/, 'as Trilhas da E8 e da E8.1 citam os nomes antigos (achados e varredura)'],
  [/^docs\/qa\//, 'roteiros e capturas do QA das entregas E0–E6'],
  [/^docs\/marca\/PULSO-HANDOFF\.md$/, 'handoff de marca do Tadeu (original, 04/11/2026, não se edita)'],
  [/^docs\/planos\/e8\.2-marca-tadeu\.md$/, 'o plano da E8.2 cita o desenho da E8'],
  [/^tests\/unit\/nome-do-sistema\.test\.js$/, 'este teste'],
];
const BINARY = /\.(png|jpe?g|xlsx|pdf|ico|woff2?)$/i;

/** Texto de um .docx: o XML do corpo e o das propriedades (entradas do zip com deflate ou sem compressão). */
function docxText(buffer) {
  const parts = [];
  for (let at = buffer.indexOf('PK\u0003\u0004'); at >= 0; at = buffer.indexOf('PK\u0003\u0004', at + 4)) {
    const method = buffer.readUInt16LE(at + 8);
    const size = buffer.readUInt32LE(at + 18);
    const nameLength = buffer.readUInt16LE(at + 26);
    const extra = buffer.readUInt16LE(at + 28);
    const name = buffer.toString('utf8', at + 30, at + 30 + nameLength);
    const data = buffer.subarray(at + 30 + nameLength + extra, at + 30 + nameLength + extra + size);
    // Um parágrafo por linha: sem isso, o fim de um ("…rateio.") colava no começo do outro ("Se…") e parecia nome de arquivo.
    if (/\.xml$/.test(name)) {
      parts.push(
        (method === 8 ? inflateRawSync(data) : data)
          .toString('utf8')
          .replace(/<\/w:p>/g, '\n')
          .replace(/<[^>]+>/g, ''),
      );
    }
  }

  return parts.join('\n');
}

const tracked = () =>
  execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter((file) => file && !BINARY.test(file) && !HISTORY.some(([pattern]) => pattern.test(file)));
const textOf = (file) => (file.endsWith('.docx') ? docxText(readFileSync(file)) : readFileSync(file, 'utf8'));

test('E8-NOME-001 nenhum arquivo versionado (nem o texto dos .docx) usa "Rateio da Associação" como nome do sistema', () => {
  const found = tracked().filter((file) => isSystemName(textOf(file)));
  assert.deepEqual(found, [], `sobrou o nome antigo em: ${found.join(', ')}`);
});

test('E8-NOME-001b a regra separa o nome do sistema da função', () => {
  for (const text of ['Rateio da Associação', 'RATEIO DA ASSOCIAÇÃO', 'Rateio da Associacao', 'Rateio da\n  Associação']) {
    assert.ok(isSystemName(text), text);
  }

  for (const text of ['o rateio da associação de set/2026', 'Rateio da associação: os 5 rateios', 'Rateio de energia elétrica — G3']) {
    assert.ok(!isSystemName(text), text);
  }
});

test('E8-NOME-002 nenhum identificador técnico antigo (RA_, ra_*, rateio-*, cookie, pastas, CSV)', () => {
  const OLD = [
    [/(?<![A-Z0-9_])RA_[A-Z]/, 'chave de configuração RA_ (também grudada, como "\\nRA_")'],
    [/ra_(test|it_|e2e|homolog|app\b|migracao|backup|session)/, 'banco, conta ou cookie ra_* (também grudado, como -ura_app)'],
    [/ra\\_test/, 'grant ra\\_test'],
    [/\bra_[([]/, 'padrão de regex ra_(…)'],
    [/\brateio_(dev|test)\b/, 'banco rateio_dev/rateio_test'],
    [/rateio-mysql|rateio-homolog|Rateio-homologacao|\/opt\/rateio|rateio-associacao|rateio-(logo|icone)\.svg/, 'nome técnico rateio-*'],
    [/\bra-(pacote|maquina|migracoes)/, 'pasta temporária ou projeto ra-*'],
    [/`rateio-\$\{|rateio-(perfis|aprovacoes)-/, 'prefixo do sistema no nome do CSV'],
    [/Guia-(do-operador|de-instalacao)-Rateio/, 'guia .docx com o nome antigo'],
  ];
  const self = /^tests\/unit\/nome-do-sistema\.test\.js$/;
  const found = [];
  for (const file of tracked().filter((f) => !self.test(f))) {
    const text = textOf(file);
    for (const [pattern, label] of OLD) if (pattern.test(text)) found.push(`${file} (${label})`);
  }

  assert.deepEqual(found, []);
});

// E8.1 (Bruno, 06/11/2026): "rateio" num NOME de arquivo, pasta, imagem, container, volume ou serviço do compose falha; o
// rateio como função, no texto corrido, passa. A pasta local e o repositório (RateioAssociacao) ficam por decisão do Bruno.
const KEPT_NAME = /RateioAssociacao/gi;
const hasOldName = (name) => /rateio/i.test(name.replace(KEPT_NAME, ''));

/** Trechos com cara de caminho ou nome de arquivo: têm "/" ou "\", ou terminam numa extensão de arquivo. */
export function pathLikeNames(text) {
  const tokens = text.match(/[^\s`'"()<>|*,;[\]]+/g) ?? [];

  return tokens.map((token) => token.replace(/[.:]+$/, '')).filter((token) => /[\\/]/.test(token) || /\.[a-z][a-z0-9]{1,4}$/i.test(token));
}

/** Nomes que o compose dá: projeto, serviços, imagens, containers, volumes e redes (YAML simples, por indentação). */
export function composeNames(yaml) {
  const names = [];
  let section = null;
  for (const line of yaml.split('\n')) {
    const top = /^([A-Za-z][\w-]*):\s*(.*?)\s*$/.exec(line);
    if (top) {
      section = top[1];
      if (section === 'name' || section.startsWith('x-')) names.push(top[2]);
      continue;
    }

    const key = /^ {2}([\w.-]+):\s*$/.exec(line);
    if (key && ['services', 'volumes', 'networks'].includes(section)) names.push(key[1]);
    const value = /^\s+(?:image|container_name|hostname):\s*(\S+)/.exec(line);
    if (value) names.push(value[1]);
    const volume = /^\s+-\s+([\w.-]+):\//.exec(line);
    if (volume) names.push(volume[1]);
  }

  return names.filter(Boolean);
}

const GUIDES = (file) => /^docs\/homologacao\/[^/]+\.(md|docx)$/.test(file) || file === 'README.md';
const PACKAGE_SOURCES = (file) => /^deploy\/pacote-ti\//.test(file) || file === 'Dockerfile';
const PACKAGE_SCRIPTS = ['scripts/montar-pacote-ti.js', 'scripts/testar-pacote-ti.js'];
const COMPOSE_FILES = ['deploy/pacote-ti/docker-compose.homolog.yml', 'docker-compose.yml'];

test('E8-NOME-004 nenhum nome de arquivo ou pasta com "rateio" nos roteiros, guias, pacote e montador', () => {
  const all = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const found = [];
  for (const file of all.filter(GUIDES)) {
    for (const name of pathLikeNames(textOf(file))) if (hasOldName(name)) found.push(`${file}: ${name}`);
  }

  for (const file of all.filter(PACKAGE_SOURCES)) if (hasOldName(file)) found.push(`arquivo do pacote: ${file}`);
  for (const file of PACKAGE_SCRIPTS) {
    for (const [, literal] of readFileSync(file, 'utf8').matchAll(/['"`]([^'"`\n]*)['"`]/g)) {
      if (hasOldName(literal)) found.push(`${file}: '${literal}'`);
    }
  }

  assert.deepEqual([...new Set(found)], []);
});

test('E8-NOME-005 o compose não tem "rateio" no projeto, serviços, imagens, containers, volumes ou redes', () => {
  const found = COMPOSE_FILES.flatMap((file) =>
    composeNames(readFileSync(file, 'utf8'))
      .filter(hasOldName)
      .map((name) => `${file}: ${name}`),
  );
  assert.deepEqual(found, []);
});

test('E8-NOME-004b a regra pega nome de arquivo e deixa passar a função no texto', () => {
  assert.ok(pathLikeNames('docker load -i imagens\\rateio.tar').some(hasOldName));
  assert.ok(pathLikeNames('| `imagens/rateio.tar` e o banco |').some(hasOldName));
  assert.ok(pathLikeNames('copie para D:\\copias\\rateio-ago').some(hasOldName));
  assert.ok(!pathLikeNames('O rateio da associação de set/2026 é emitido pelo operador.').some(hasOldName));
  assert.ok(!pathLikeNames('Rateio de energia elétrica — G3. Os rateios do mês.').some(hasOldName));
  assert.ok(!pathLikeNames('cd C:\\Projetos\\RateioAssociacao').some(hasOldName), 'a pasta fica (Bruno, 06/11)');
  assert.deepEqual(
    composeNames('name: x\nservices:\n  rateio-app:\n    image: rateio-homolog:1\n    volumes:\n      - rateio-dados:/d\n'),
    ['x', 'rateio-app', 'rateio-homolog:1', 'rateio-dados'],
  );
});

test('E8-NOME-003 a tela, o PDF, o Excel, o CSV, o pacote e a configuração dizem Pulso', async () => {
  const { csvFileName } = await import('../../src/server/core/grid/csv.js');
  assert.equal(APP_NAME, 'Pulso');
  assert.match(readFileSync('src/web/index.html', 'utf8'), /<title>Pulso<\/title>/);
  assert.ok(RODAPE_EMITIDO.includes('sistema Pulso') && RODAPE_PREVIA.includes('sistema Pulso'));
  assert.match(readFileSync('src/server/core/spreadsheets/builders.js', 'utf8'), /sistema Pulso/);
  assert.match(csvFileName('perfis', new Date('2026-11-06T12:00:00Z')), /^pulso-perfis-/);
  const compose = readFileSync('deploy/pacote-ti/docker-compose.homolog.yml', 'utf8');
  assert.match(compose, /^name: pulso-homologacao$/m);
  assert.match(compose, /-upulso_app /, 'o healthcheck do MySQL usa a conta do app que o init cria');
  assert.match(readFileSync('deploy/pacote-ti/mysql-init/01-pulso-homolog.sh', 'utf8'), /'pulso_app'@'%'/);
  assert.match(readFileSync('.env.example', 'utf8'), /^PULSO_ENV=/m);
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).name, 'pulso');
});

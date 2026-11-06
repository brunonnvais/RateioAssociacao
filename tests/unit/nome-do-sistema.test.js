// E8 (Tadeu, 06/11/2026): o sistema se chama Pulso. Falha se sobrar "Rateio da Associação" como NOME DO SISTEMA (com
// maiúsculas) ou um identificador técnico antigo em qualquer arquivo versionado. O rateio da associação como FUNÇÃO continua
// (escrito em minúsculas, ou pelo nome de cada rateio: "Rateio de energia elétrica — G3", "Rateio-Energia-G1G2-…xlsx").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { APP_NAME } from '../../src/web/js/routes.js';
import { RODAPE_EMITIDO, RODAPE_PREVIA } from '../../src/server/core/documents/document-model.js';

const OLD_NAME = 'Rateio da Associação';

/** Registros históricos: contam o que foi feito, com o nome da época (docs/planos/e8-pulso.md, seção 1). */
const HISTORY = [
  [/^prisma\/migrations\//, 'migration já aplicada: o Prisma confere o checksum'],
  [/^docs\/auditoria\/e[0-7](\.\d)?\.md$/, 'Trilha A–K das entregas E0–E7.2'],
  [/^docs\/planos\/e[0-7]/, 'planos das entregas E0–E7.2'],
  [/^docs\/planos\/e8-pulso\.md$/, 'o plano desta entrega cita o nome antigo'],
  [/^docs\/qa\//, 'roteiros e capturas do QA das entregas E0–E6'],
  [/^tests\/unit\/nome-do-sistema\.test\.js$/, 'este teste'],
];
const BINARY = /\.(png|jpe?g|docx|xlsx|pdf|ico|woff2?)$/i;

const tracked = () =>
  execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter((file) => file && !BINARY.test(file) && !HISTORY.some(([pattern]) => pattern.test(file)));

test('E8-NOME-001 nenhum arquivo versionado usa "Rateio da Associação" como nome do sistema (fora os registros históricos)', () => {
  const found = tracked().filter((file) => readFileSync(file, 'utf8').includes(OLD_NAME));
  assert.deepEqual(found, [], `sobrou "${OLD_NAME}" em: ${found.join(', ')}`);
});

test('E8-NOME-002 nenhum identificador técnico antigo (RA_, ra_*, rateio-mysql, rateio-homolog, Rateio-homologacao, cookie)', () => {
  const OLD = [
    [/\bRA_[A-Z]/, 'chave de configuração RA_'],
    [/\bra_(test|it|e2e|homolog|app|migracao|backup|session)/, 'banco, conta ou cookie ra_*'],
    [/ra\\_test/, 'grant ra\\_test'],
    [/\bra_[([]/, 'padrão de regex ra_(…)'],
    [/\brateio_(dev|test)\b/, 'banco rateio_dev/rateio_test'],
    [/rateio-mysql|rateio-homolog|Rateio-homologacao|\/opt\/rateio|rateio-associacao|rateio-(logo|icone)\.svg/, 'nome técnico rateio-*'],
    [/Guia-(do-operador|de-instalacao)-Rateio/, 'guia .docx com o nome antigo'],
  ];
  const self = /^tests\/unit\/nome-do-sistema\.test\.js$/;
  const found = [];
  for (const file of tracked().filter((f) => !self.test(f))) {
    const text = readFileSync(file, 'utf8');
    for (const [pattern, label] of OLD) if (pattern.test(text)) found.push(`${file} (${label})`);
  }
  assert.deepEqual(found, []);
});

test('E8-NOME-003 a tela, o PDF, o Excel, o pacote e a configuração dizem Pulso', () => {
  assert.equal(APP_NAME, 'Pulso');
  assert.match(readFileSync('src/web/index.html', 'utf8'), /<title>Pulso<\/title>/);
  assert.ok(RODAPE_EMITIDO.includes('sistema Pulso') && RODAPE_PREVIA.includes('sistema Pulso'));
  assert.match(readFileSync('src/server/core/spreadsheets/builders.js', 'utf8'), /sistema Pulso/);
  assert.match(readFileSync('deploy/pacote-ti/docker-compose.homolog.yml', 'utf8'), /^name: pulso-homologacao$/m);
  assert.match(readFileSync('.env.example', 'utf8'), /^PULSO_ENV=/m);
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).name, 'pulso');
});

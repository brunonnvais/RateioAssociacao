// E8.2 (Bruno, 06/11/2026): "as logos precisam ser as que o Tadeu mandou, não pode se basear e criar uma". O logo, o ícone da
// aba e o spinner do sistema saem do pacote de marca do Tadeu (docs/marca/, sem edição), sem redesenho.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildBrand, symbolOf, tokenOf } from '../../scripts/gerar-marca.js';
import { IC_PROCESSANDO } from '../../src/web/js/components/state.js';

const marca = readFileSync('docs/marca/pulso-logo.svg', 'utf8');
const icons = readFileSync('docs/marca/pulso-icons.svg', 'utf8');
const tokens = readFileSync('docs/marca/pulso-tokens.css', 'utf8');
const logo = readFileSync('src/web/img/pulso-logo.svg', 'utf8');
const icone = readFileSync('src/web/img/pulso-icone.svg', 'utf8');
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

test('E82-MARCA-001 os arquivos do sistema são exatamente o que o gerador produz da marca do Tadeu (nada editado à mão)', () => {
  for (const [path, content] of Object.entries(buildBrand())) {
    assert.equal(readFileSync(path, 'utf8'), content, `${path} difere do gerado: rode "npm run marca:gerar"`);
  }
});

test('E82-MARCA-002 o logo do sistema é o #logo-negativo do Tadeu: símbolo, cores e o texto PULSO em Saira 700', () => {
  const negativo = symbolOf(marca, 'logo-negativo');
  assert.ok(logo.includes(`viewBox="${negativo.viewBox}"`));
  assert.ok(logo.includes(negativo.body), 'o corpo do símbolo entra sem nenhuma mudança');
  assert.match(negativo.body, /points="8,32 22,32 30,14 43,50 51,32 70,32"/);
  assert.match(negativo.body, />PULSO<\/text>/);
  assert.match(negativo.body, /font-family="Saira, sans-serif"[\s\S]*font-weight="700" letter-spacing="6.6"/);
  assert.match(logo, /@font-face\{font-family:'Saira';font-style:normal;font-weight:700;/);
});

test('E82-MARCA-003 a fonte embutida é a Saira 700 do pacote @fontsource/saira 5.3.0, com a licença OFL ao lado', () => {
  const font = readFileSync('src/web/fonts/saira-latin-700-normal.woff2');
  assert.equal(sha256(font), '07eb78fecb9cbc519e08a727d438389b2983a140a4d8651d000141ec55b8bacf');
  assert.ok(logo.includes(font.toString('base64')));
  assert.match(readFileSync('src/web/fonts/OFL-Saira.txt', 'utf8'), /The Saira Project Authors[\s\S]*SIL Open Font License, Version 1\.1/);
});

test('E82-MARCA-004 o ícone da aba é o #logo-favicon do Tadeu, na cor --pulso-azul-600 dos tokens dele', () => {
  const favicon = symbolOf(marca, 'logo-favicon');
  assert.ok(icone.includes(favicon.body));
  assert.ok(icone.includes(`viewBox="${favicon.viewBox}"`));
  assert.ok(icone.includes(`color="${tokenOf(tokens, '--pulso-azul-600')}"`));
  assert.equal(tokenOf(tokens, '--pulso-azul-600'), '#1D4E9B');
});

test('E82-MARCA-005 o spinner é o #ic-processando do sprite do Tadeu, sem cor própria', () => {
  assert.ok(icons.includes(`<symbol id="ic-processando" viewBox="${IC_PROCESSANDO.viewBox}"><path d="${IC_PROCESSANDO.d}"/></symbol>`));
  const state = readFileSync('src/web/js/components/state.js', 'utf8');
  assert.match(state, /stroke: 'currentColor'/);
  const css = readFileSync('src/web/css/base.css', 'utf8');
  assert.match(css, /\.pf-spinner \{[^}]*animation: pf-girar 900ms linear infinite;/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.pf-spinner \{\s*animation-duration: 2\.4s;/);
});

test('E82-MARCA-006 nenhum vestígio do desenho da E8 (círculo, laranja, azul-claro, Sora no logo)', () => {
  for (const file of ['src/web/img/pulso-logo.svg', 'src/web/img/pulso-icone.svg', 'src/web/js/components/state.js']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /#F28C28|#7CC4FF|--pf-brand-signal|--pf-brand-steel/i, file);
  }

  // O azul-claro #7CC4FF continua nos tokens como cor de TEXTO de destaque (paleta "Pátio", 30/10), não como marca.
  assert.doesNotMatch(readFileSync('src/web/css/tokens.css', 'utf8'), /--pf-brand-signal|--pf-brand-steel/);

  // Só os elementos do símbolo do Tadeu (e a fonte em <defs>): nada desenhado a mais.
  const elements = (svg) => [...new Set([...svg.matchAll(/<([a-z]+)[\s>/]/g)].map((match) => match[1]))].sort();
  assert.deepEqual(elements(logo), ['circle', 'defs', 'polyline', 'style', 'svg', 'text']);
  assert.deepEqual(elements(icone), ['polyline', 'svg']);
  assert.doesNotMatch(logo, /Sora/);
  assert.ok(!/<symbol id="logo-[a-z]+"[^>]*>[\s\S]*?<circle[^>]*r="(1[4-9]|2\d)"/.test(marca), 'o símbolo do Tadeu não tem moldura');
});

// Revisão da E8.2 (M2): o gerador e os testes leem docs/marca/; se o original mudar, tudo seguiria verde. Os 4 arquivos ficam
// presos ao que o Tadeu entregou (baixados em 05/11/2026). Uma versão nova dele entra trocando o arquivo E o hash, com registro.
const ORIGINAIS = {
  'docs/marca/PULSO-HANDOFF.md': 'c2ba7c8afb2ed2a5c3fbf12d85b8bb37495cab75e23375f609b36a0c145dfcf2',
  'docs/marca/pulso-icons.svg': '94d58272f384db96c6af73fc7e7614fd4428d29ced062ce74839d589c703cb8e',
  'docs/marca/pulso-logo.svg': 'ed13d15b0c7d2b455eb9f798a1cfd0fa4b564ff7098423273e618b7331a62e58',
  'docs/marca/pulso-tokens.css': 'c8a383fabeb78c509308066d21a10283c22ec9aa0fd1a822af4b040a5a7489b0',
};

test('E82-MARCA-008 os 4 arquivos de marca são os que o Tadeu entregou, sem nenhuma edição (SHA-256)', () => {
  for (const [path, hash] of Object.entries(ORIGINAIS)) assert.equal(sha256(readFileSync(path)), hash, path);
});

test('E82-MARCA-007 o pacote de marca do Tadeu está completo em docs/marca/', () => {
  const handoff = readFileSync('docs/marca/PULSO-HANDOFF.md', 'utf8');
  assert.match(handoff, /Material Desenvolvido por Antonio Tadeu/);
  for (const id of ['logo-simbolo', 'logo-horizontal', 'logo-negativo', 'logo-mono', 'logo-favicon']) symbolOf(marca, id);
  // O cabeçalho do sprite diz "46 símbolos", mas o inventório do handoff (14 + 16 + 10 + 8) e o arquivo têm 48.
  assert.equal((icons.match(/<symbol id="ic-/g) ?? []).length, 48);
});

// E8.2: gera o logo e o ícone da aba do sistema A PARTIR do pacote de marca do Tadeu (docs/marca/, sem edição). Só copia o
// símbolo, as cores e o texto como estão e junta a fonte do logotipo (Saira 700, que o handoff exige: "não substituir por outra
// fonte"; num <img> o SVG não enxerga as fontes da página). Nada é redesenhado.
//   npm run marca:gerar      grava src/web/img/pulso-logo.svg e pulso-icone.svg
// O teste tests/unit/marca-pulso.test.js confere que os arquivos do sistema são exatamente o que este gerador produz.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path, encoding = 'utf8') => readFileSync(`${root}${path}`, encoding);

/** Um <symbol> do arquivo de marca: o viewBox e o conteúdo, sem tocar em nada. */
export function symbolOf(svg, id) {
  const match = new RegExp(`<symbol id="${id}" viewBox="([^"]+)">([\\s\\S]*?)</symbol>`).exec(svg);
  if (!match) throw new Error(`O símbolo #${id} não está no arquivo de marca.`);

  return { viewBox: match[1], body: match[2].trim() };
}

/** O valor de um token do pulso-tokens.css (ex.: --pulso-azul-600). */
export function tokenOf(css, name) {
  const match = new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{3,8})`).exec(css);
  if (!match) throw new Error(`O token ${name} não está no pulso-tokens.css.`);

  return match[1];
}

const HEADER = (origin) =>
  `<!-- Gerado por scripts/gerar-marca.js a partir de docs/marca/pulso-logo.svg (${origin}), pacote de marca do Tadeu ` +
  `(v1.0, 04/11/2026). Não editar: rode "npm run marca:gerar". -->`;

/** Os arquivos do sistema, gerados da marca do Tadeu. */
export function buildBrand() {
  const marca = read('docs/marca/pulso-logo.svg');
  const tokens = read('docs/marca/pulso-tokens.css');
  const font = readFileSync(`${root}src/web/fonts/saira-latin-700-normal.woff2`).toString('base64');

  // A interface é escura: versão negativa ("aplicar somente sobre fundo sólido escuro").
  const negativo = symbolOf(marca, 'logo-negativo');
  const logo = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    HEADER('#logo-negativo; fonte Saira 700, SIL OFL 1.1, src/web/fonts/OFL-Saira.txt'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${negativo.viewBox}" role="img" aria-label="PULSO">`,
    `  <defs><style>@font-face{font-family:'Saira';font-style:normal;font-weight:700;` +
      `src:url(data:font/woff2;base64,${font}) format('woff2')}</style></defs>`,
    `  ${negativo.body}`,
    '</svg>',
    '',
  ].join('\n');

  // Abaixo de 32 px, o handoff manda usar #logo-favicon (herda currentColor): a cor é a da ação primária dos tokens.
  const favicon = symbolOf(marca, 'logo-favicon');
  const icone = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    HEADER('#logo-favicon; cor --pulso-azul-600 de docs/marca/pulso-tokens.css'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${favicon.viewBox}" color="${tokenOf(tokens, '--pulso-azul-600')}">`,
    `  ${favicon.body}`,
    '</svg>',
    '',
  ].join('\n');

  return { 'src/web/img/pulso-logo.svg': logo, 'src/web/img/pulso-icone.svg': icone };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const [path, content] of Object.entries(buildBrand())) {
    writeFileSync(`${root}${path}`, content);
    console.log(`${path} gerado da marca do Tadeu.`);
  }
}

// E9.0.2: o que a imagem do pacote recebe (pelas linhas COPY do Dockerfile) e se todo import relativo dos arquivos JavaScript
// copiados aponta para um arquivo que também está na imagem. Origem: na checkpoint/e9.0.1-approved, criar-primeiro-admin.js
// importava scripts/lib/qa-credentials.js, que o Dockerfile não copia — o comando do servidor parava antes de começar.
import { readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

/** Marca de um import dinâmico que só roda em desenvolvimento (fica fora da imagem de propósito). */
export const DEV_ONLY_MARK = 'pulso:somente-dev';
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\1/g;

/** Linhas COPY do Dockerfile (só as do repositório): [{ source, target }] com caminhos posix, alvo relativo a /app. */
export function dockerCopies(dockerfile) {
  const copies = [];
  for (const line of dockerfile.split(/\r?\n/)) {
    const match = /^COPY\s+(?!--from)(.+)$/.exec(line.trim());
    if (!match) continue;
    const parts = match[1].trim().split(/\s+/);
    const target = parts.pop().replace(/^\.\//, '').replace(/\/$/, '');
    for (const source of parts) copies.push({ source: source.replace(/^\.\//, '').replace(/\/$/, ''), target, many: parts.length > 1 });
  }

  return copies;
}

/**
 * Mapa caminho-na-imagem → caminho-no-repositório de todos os arquivos que a imagem recebe.
 * @param {string} root raiz do repositório
 * @param {string} dockerfile texto do Dockerfile
 */
export function imageFiles(root, dockerfile) {
  const files = new Map();
  const walk = (repoPath, imagePath) => {
    const full = join(root, repoPath);
    if (statSync(full).isDirectory()) {
      for (const name of readdirSync(full)) walk(posix.join(repoPath, name), posix.join(imagePath, name));
    } else {
      files.set(imagePath, repoPath);
    }
  };
  for (const { source, target, many } of dockerCopies(dockerfile)) {
    const isDir = statSync(join(root, source)).isDirectory();
    // "COPY a b ./" e "COPY arquivo ./dir/" põem o arquivo dentro do alvo; "COPY dir ./alvo" põe o conteúdo do dir no alvo
    const imagePath = !isDir && (many || target === '' || target === '.') ? posix.join(target, posix.basename(source)) : target;
    walk(source, imagePath.replace(/^\.$/, ''));
  }

  return files;
}

/**
 * Imports relativos que, na imagem, apontam para um arquivo que ela não tem. Imports dinâmicos com a marca DEV_ONLY_MARK na
 * mesma linha são ignorados (ramo de desenvolvimento).
 * @param {Map<string, string>} files imagem → repositório
 * @param {(repoPath: string) => string} read conteúdo de um arquivo do repositório
 * @param {Array<{ from: string, to: string }>} [aliases] endereços que o servidor serve de outra pasta (ex.: os módulos do
 *   navegador em /js/compartilhado/ vêm de src/shared — src/server/http/static-files.js)
 * @returns {string[]} problemas legíveis
 */
export function missingImageImports(files, read, aliases = []) {
  const problems = [];
  for (const [imagePath, repoPath] of files) {
    if (!/\.(m?js|cjs)$/.test(imagePath)) continue;
    const lines = read(repoPath).split(/\r?\n/);
    for (const line of lines) {
      for (const match of line.matchAll(IMPORT)) {
        const dynamic = match[0].includes('('); // import('…'); o estático nunca é dispensado
        if (dynamic && line.includes(DEV_ONLY_MARK)) continue;
        const resolved = posix.normalize(posix.join(posix.dirname(imagePath), match[2]));
        const alias = aliases.find(({ from }) => resolved.startsWith(from));
        const wanted = alias ? alias.to + resolved.slice(alias.from.length) : resolved;
        if (!files.has(wanted)) problems.push(`${repoPath} importa ${match[2]} → /app/${wanted}, que a imagem não recebe`);
      }
    }
  }

  return problems;
}

const ENTRY = /['"]((?:scripts|src|pacote)\/[^'"\s]+\.m?js)['"]/g;

/**
 * Revisão da E9.0.2 (M1): arquivos chamados por CAMINHO EM TEXTO — command/entrypoint do compose, CMD do Dockerfile e os
 * spawn dos lançadores (ex.: pacote/migrar.mjs → scripts/db-migrate.js). O regex de import não os vê.
 * @param {string[]} texts textos onde procurar (compose, Dockerfile, lançadores)
 * @returns {string[]} caminhos na imagem (relativos a /app), sem repetição
 */
export function entryPoints(texts) {
  return [...new Set(texts.flatMap((text) => [...text.matchAll(ENTRY)].map((match) => match[1])))].sort();
}

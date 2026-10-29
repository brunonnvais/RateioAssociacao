// Entrega dos arquivos do front-end (JavaScript puro + CSS), sem framework.
// Protegido contra path traversal; rotas de página sem extensão recebem o index.html (navegação por URL).
// A mesma tabela de rotas do front-end decide o status: página desconhecida recebe o index.html com 404.
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRoute } from '../../web/js/routes.js';

const SHARED_PREFIX = '/js/compartilhado/';
const SHARED_ROOT = fileURLToPath(new URL('../../shared/', import.meta.url));

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/**
 * Resolve o caminho pedido dentro da raiz pública. Retorna null se escapar da raiz.
 * @param {string} root
 * @param {string} urlPath
 */
export function resolvePublicPath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }

  if (decoded.includes('\0')) {
    return null;
  }

  const base = resolve(root);
  const candidate = resolve(join(base, normalize(decoded)));
  return candidate === base || candidate.startsWith(base + sep) ? candidate : null;
}

/**
 * Página (sem extensão) → index.html (404 se a rota não existe); arquivo com extensão → o próprio arquivo, se existir.
 * 1.1-C: o código do centro de custo tem pontos (/gestores-centro-custo/01.02.01.01): o que não é extensão de arquivo
 * estático e é rota de página conhecida também recebe o index.html.
 */
export async function serveStatic(root, urlPath) {
  // Módulos compartilhados com o servidor (src/shared; ex.: o leitor único de números pt-BR, plano 3.6).
  if (urlPath.startsWith(SHARED_PREFIX)) {
    const shared = resolvePublicPath(SHARED_ROOT, urlPath.slice(SHARED_PREFIX.length));
    if (!shared || extname(shared) !== '.js') return { status: 404 };
    try {
      return { status: 200, body: await readFile(shared), contentType: CONTENT_TYPES['.js'] };
    } catch {
      return { status: 404 };
    }
  }

  const extension = extname(urlPath);
  const isPageRoute = extension === '' || (!Object.hasOwn(CONTENT_TYPES, extension) && resolveRoute(urlPath).page !== 'notFound');
  const target = isPageRoute ? join(resolve(root), 'index.html') : resolvePublicPath(root, urlPath);
  if (!target) {
    return { status: 400 };
  }

  try {
    const info = await stat(target);
    if (!info.isFile()) {
      return { status: 404 };
    }

    const status = isPageRoute && resolveRoute(urlPath).page === 'notFound' ? 404 : 200;
    return { status, body: await readFile(target), contentType: CONTENT_TYPES[extname(target)] ?? 'application/octet-stream' };
  } catch {
    return { status: 404 };
  }
}

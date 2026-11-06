// Destino da cópia do repositório (scripts/copia-repositorio.js). Pasta temporária NÃO serve: o Windows e as ferramentas
// limpam o AppData\Local\Temp, e a cópia sumiria sem aviso (pedido do Bruno, 29/10/2026, depois de achar o destino numa
// pasta temporária de uma sessão do Claude).
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';

const fold = (path) => resolve(path).replaceAll('/', sep).toLowerCase();
const inside = (path, folder) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/**
 * A pasta fica dentro de uma pasta temporária? (AppData\Local\Temp, o tmpdir do sistema, TEMP e TMP)
 * @param {string} folder destino já informado
 * @param {{ env?: Record<string, string|undefined>, systemTemp?: string }} [options]
 */
export function isTemporaryFolder(folder, { env = process.env, systemTemp = tmpdir() } = {}) {
  const target = fold(folder);
  if (/[\\/]appdata[\\/]local[\\/]temp([\\/]|$)/i.test(target)) return true;
  return [systemTemp, env.TEMP, env.TMP]
    .filter((path) => typeof path === 'string' && path.trim() !== '')
    .some((path) => inside(target, fold(path)));
}

export const TEMPORARY_FOLDER_MESSAGE =
  'O destino da cópia (PULSO_COPIA_REPOSITORIO_DESTINO) está numa pasta temporária (AppData\\Local\\Temp ou TEMP/TMP), que o ' +
  'Windows pode apagar a qualquer momento. Use uma pasta do OneDrive corporativo ou de rede da TI e rode de novo.';

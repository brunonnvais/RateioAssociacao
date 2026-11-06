// Logo do cabeçalho dos PDFs ao cliente (E6, aprovação: por enquanto o logo do SIGA, trocável). O arquivo padrão é
// src/server/assets/logo-documentos.png; PULSO_LOGO_DOCUMENTOS (opcional) aponta outro PNG ou JPEG. Lido uma vez, na subida: um
// arquivo que não seja imagem para a subida com a causa, em vez de sair um PDF quebrado depois.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_LOGO = fileURLToPath(new URL('../../assets/logo-documentos.png', import.meta.url));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

/** @param {string|null} [path] @returns {Buffer} */
export function loadDocumentLogo(path = null) {
  const file = path || DEFAULT_LOGO;
  const content = readFileSync(file);
  if (!content.subarray(0, 4).equals(PNG) && !content.subarray(0, 3).equals(JPEG)) {
    throw new Error('PULSO_LOGO_DOCUMENTOS: o logo dos documentos precisa ser PNG ou JPEG.');
  }

  return content;
}

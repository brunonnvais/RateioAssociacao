// Gera os guias em .docx a partir do texto-fonte em Markdown (E7; pedido do Bruno: o .docx sai do Markdown com um comando, para
// não desatualizar). O teste tests/unit/guias-docx.test.js falha se um .md mudar sem o .docx ser gerado de novo.
// Uso: npm run guias:docx
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { markdownToDocx } from './lib/docx-simples.js';

const docs = fileURLToPath(new URL('../docs/homologacao/', import.meta.url));

/** Texto-fonte → documento gerado (o pacote do TI leva o guia de instalação). */
export const GUIAS = Object.freeze([
  { fonte: 'roteiro-de-subida.md', docx: 'Guia-de-instalacao-Pulso-TI.docx' },
  { fonte: 'guia-do-operador.md', docx: 'Guia-do-operador-Pulso.docx' },
  // E9.1 (Bruno, 18/11/2026): o guia do Pedro, com os prints do localhost (dados fictícios) em guia-do-pedro/
  { fonte: 'guia-do-pedro.md', docx: 'Guia-do-Pedro-Pulso.docx' },
]);

// As imagens (`![legenda](arquivo.png)`) são lidas da pasta docs/homologacao/; os guias sem imagem saem como antes.
export const generate = (fonte) =>
  markdownToDocx(readFileSync(join(docs, fonte), 'utf8'), { readImage: (file) => readFileSync(join(docs, file)) });

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const { fonte, docx } of GUIAS) {
    writeFileSync(join(docs, docx), generate(fonte));
    console.log(`${fonte} → ${docx}`);
  }
}

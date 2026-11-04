// E7 — os guias em .docx saem do Markdown (npm run guias:docx): o arquivo no repositório é igual ao gerado agora; se o .md
// mudou e o .docx não foi gerado de novo, este teste falha. E o .docx é um zip válido com o texto do guia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { GUIAS, generate } from '../../scripts/gerar-guias-docx.js';

const docs = fileURLToPath(new URL('../../docs/homologacao/', import.meta.url));

/** Os arquivos de dentro do zip (nome → texto), lendo o diretório central. */
function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let n = 0; n < count; n += 1) {
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    files[name] = inflateRawSync(buffer.subarray(start, start + size)).toString('utf8');
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }

  return files;
}

for (const { fonte, docx } of GUIAS) {
  test(`E7-GUIA ${docx}: igual ao gerado de ${fonte} (rode "npm run guias:docx" depois de mudar o texto)`, () => {
    const fresh = generate(fonte);
    assert.ok(readFileSync(`${docs}${docx}`).equals(fresh), `${docx} está desatualizado: rode npm run guias:docx`);
    const files = unzip(fresh);
    for (const part of ['[Content_Types].xml', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml']) assert.ok(files[part], part);
    const firstHeading = /^#\s+(.*)$/m.exec(readFileSync(`${docs}${fonte}`, 'utf8'))[1];
    assert.ok(files['word/document.xml'].includes(firstHeading.replace(/&/g, '&amp;')), 'o título do guia está no documento');
  });
}

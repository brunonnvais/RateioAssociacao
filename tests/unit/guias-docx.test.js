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

test('DOCX-IMG-001 (E9.1, guia do Pedro) imagem PNG entra no .docx com a legenda; sem imagem, nada muda', async () => {
  const { markdownToDocx } = await import('../../scripts/lib/docx-simples.js');
  const { inflateRawSync } = await import('node:zlib');
  // PNG mínimo de 2×1 (só o cabeçalho importa para o tamanho)
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000002000000010806000000f478d4fa0000000d49444154789c63f8cfc0f01f0005fe02fea7c6b6e70000000049454e44ae426082',
    'hex',
  );
  const files = (buffer) => {
    const out = new Map();
    for (let at = 0; buffer.readUInt32LE(at) === 0x04034b50;) {
      const size = buffer.readUInt32LE(at + 18);
      const nameLength = buffer.readUInt16LE(at + 26);
      const name = buffer.toString('utf8', at + 30, at + 30 + nameLength);
      out.set(name, inflateRawSync(buffer.subarray(at + 30 + nameLength, at + 30 + nameLength + size)));
      at += 30 + nameLength + size;
    }
    return out;
  };
  const withImage = files(markdownToDocx('# T\n\n![Tela de entrada](x.png)\n', { readImage: () => png }));
  assert.deepEqual(withImage.get('word/media/imagem1.png'), png);
  const document = withImage.get('word/document.xml').toString('utf8');
  assert.match(document, /<a:blip r:embed="rIdImg1"\/>/);
  assert.match(document, /descr="Tela de entrada"/);
  assert.match(document, /<wp:extent cx="19050" cy="9525"\/>/, '2×1 px a 96 ppp');
  assert.match(withImage.get('word/_rels/document.xml.rels').toString('utf8'), /Target="media\/imagem1.png"/);
  assert.match(withImage.get('[Content_Types].xml').toString('utf8'), /Extension="png"/);
  assert.match(withImage.get('word/styles.xml').toString('utf8'), /w:styleId="Legenda"/);
  // sem imagem: o mesmo .docx com e sem o leitor de imagens
  assert.deepEqual(markdownToDocx('# T\n\ntexto\n', { readImage: () => png }), markdownToDocx('# T\n\ntexto\n'));
  assert.throws(() => markdownToDocx('![x](y.jpg)\n', { readImage: () => Buffer.from('não é png') }), /só PNG/);
});

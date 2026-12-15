// NSI-35 (SIGA v39.47): marca discreta da versão em todos os relatórios — "P" + a versão do Pulso. PDF: cinza-claro, minúscula,
// no canto inferior direito de cada página e nas propriedades (palavras-chave). Excel: nas propriedades (marcas) e no rodapé
// de impressão de cada aba.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createE1World } from '../../helpers/e1-world.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';
import { pdfText } from '../../helpers/pdf-text.js';
import { renderDocumentPdf } from '../../../src/server/adapters/pdf/document-pdf.js';
import { renderWorkbook } from '../../../src/server/adapters/xlsx/workbook.js';
import { createDocumentBuilders } from '../../../src/server/core/documents/builders.js';

const MARCA = 'P 2026.12.15-1';

/** Uma string do dicionário de informações do PDF (o pdfkit grava cada valor como objeto indireto, texto ou hexadecimal). */
function pdfInfo(pdf, key) {
  const source = pdf.toString('latin1');
  const ref = new RegExp(`/${key} (\\d+) 0 R`).exec(source);
  if (!ref) return null;
  const body = new RegExp(`(?:^|\\n)${ref[1]} 0 obj\\s*([\\s\\S]*?)\\s*endobj`).exec(source)?.[1] ?? '';
  const literal = /^\((.*)\)$/s.exec(body);
  if (literal) return literal[1];
  const hex = /^<([0-9a-fA-F]+)>$/.exec(body);
  if (!hex) return body;
  const bytes = Buffer.from(hex[1], 'hex');
  return bytes[0] === 0xfe && bytes[1] === 0xff ? Buffer.from(bytes.subarray(2)).swap16().toString('utf16le') : bytes.toString('latin1');
}

test('NSI35-01 PDF: a marca da versão no rodapé (cinza-claro, pequena, à direita) e nas palavras-chave; sem marca, nada', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { lancamento } = await loadAblFixture(env);
  const vig = { inicio: '2026-09', justificativa: 'Dados do emissor' };
  for (const [chave, valor] of [
    ['emissor.razao_social', 'Associação Fictícia de Teste'],
    ['emissor.endereco', 'Rua de Teste, 100'],
    ['emissor.contato', '(11) 0000-0000'],
  ]) {
    await env.passThrough(() => env.parameters.proposeValue(operador, { chave, valor, ...vig }, 'c'));
  }

  await env.abl.create(operador, await lancamento(), 'c');
  const builders = createDocumentBuilders({
    clients: env.registryStore,
    setups: { G1G2: env.g1g2Setup },
    competences: env.competences,
    parameters: env.parameters,
    abl: env.abl,
  });
  const [document] = await builders.ABL({ month: '2026-09' });

  const marked = await renderDocumentPdf(document.model, { preview: true, compress: false, marca: MARCA });
  const text = pdfText(marked);
  assert.ok(text.split('\n').includes(MARCA), 'a marca é uma linha própria do PDF');
  assert.match(marked.toString('latin1'), /0\.78431\d* 0\.80392\d* 0\.82745\d* (rg|scn)/, 'cinza-claro (#C8CDD3)');
  assert.equal(pdfInfo(marked, 'Keywords'), `Pulso ${MARCA}`);

  const plain = await renderDocumentPdf(document.model, { preview: true, compress: false });
  assert.ok(!pdfText(plain).includes(MARCA));
  assert.equal(pdfInfo(plain, 'Keywords'), null);
});

test('NSI35-02 Excel: a marca nas propriedades (marcas) e no rodapé de impressão de cada aba; abre normalmente', () => {
  const model = {
    abas: [
      {
        nome: 'Resumo',
        linhas: [
          ['Cliente', 'Valor'],
          ['CLI-01', 10.5],
        ],
      },
      { nome: 'Relatório de Conferência', linhas: [['Total', { f: 'B2', v: 10.5 }]] },
    ],
  };
  const buffer = renderWorkbook(model, { marca: MARCA });
  const book = XLSX.read(buffer, { type: 'buffer' });
  assert.equal(book.Props.Keywords, `Pulso ${MARCA}`);
  assert.deepEqual(book.SheetNames, ['Resumo', 'Relatório de Conferência']);
  assert.equal(book.Sheets.Resumo.B2.v, 10.5, 'os dados continuam lá');
  const zip = XLSX.CFB.read(buffer, { type: 'buffer' });
  const sheets = zip.FileIndex.filter((e) => /^sheet\d+\.xml$/.test(e.name));
  assert.equal(sheets.length, 2);
  for (const sheet of sheets) {
    const xml = Buffer.from(sheet.content).toString('utf8');
    assert.ok(xml.includes(`<headerFooter><oddFooter>&amp;R&amp;6Pulso ${MARCA}</oddFooter></headerFooter>`), sheet.name);
    assert.ok(xml.indexOf('<headerFooter>') < xml.indexOf('</worksheet>'));
  }

  const plain = XLSX.CFB.read(renderWorkbook(model), { type: 'buffer' });
  assert.ok(plain.FileIndex.every((e) => !e.content || !Buffer.from(e.content).toString('utf8').includes('<headerFooter>')));
});

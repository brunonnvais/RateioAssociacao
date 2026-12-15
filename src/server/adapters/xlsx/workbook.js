// Escrita do Excel interno (E6; ADR 0005: SheetJS CE 0.20.3): recebe o modelo da planilha montado no núcleo (core/spreadsheets) e
// só escreve. Célula: texto, número, ou { f: 'B3*C3', v: 12.5, z: '#,##0.00' } — a fórmula viva com o valor já calculado (o
// SheetJS não calcula; o valor faz a planilha abrir certa em qualquer leitor).
import * as XLSX from 'xlsx';

const xmlText = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * NSI-35: o rodapé de impressão com a marca da versão, à direita, pequeno (o SheetJS CE não escreve headerFooter; a marca
 * entra no XML de cada aba, no lugar que o formato manda: depois das margens, antes das quebras e dos erros ignorados).
 */
function withPrintFooter(buffer, marca) {
  const zip = XLSX.CFB.read(buffer, { type: 'buffer' });
  // No rodapé do Excel, "&" é comando (&R = à direita, &6 = tamanho 6): o "&" do texto vira "&&"; depois, escape do XML.
  const footer = `<headerFooter><oddFooter>${xmlText(`&R&6Pulso ${marca.replace(/&/g, '&&')}`)}</oddFooter></headerFooter>`;
  for (const entry of zip.FileIndex) {
    if (!/^sheet\d+\.xml$/.test(entry.name) || !entry.content) continue;
    const xml = Buffer.from(entry.content).toString('utf8');
    if (xml.includes('<headerFooter')) continue;
    const at = xml.search(
      /<(rowBreaks|colBreaks|customProperties|cellWatches|ignoredErrors|smartTags|drawing|legacyDrawing|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b|<\/worksheet>/,
    );
    entry.content = Buffer.from(`${xml.slice(0, at)}${footer}${xml.slice(at)}`, 'utf8');
  }

  return Buffer.from(XLSX.CFB.write(zip, { fileType: 'zip', type: 'buffer', compression: true }));
}

/**
 * @param {{ abas: Array<{ nome: string, larguras?: number[], linhas: Array<Array<string|number|null|{ f?: string, v?: number|string, z?: string }>> }> }} model
 * @param {{ marca?: string|null }} [options] NSI-35 (SIGA v39.47): a marca da versão ("P" + versão do Pulso) nas propriedades
 *   (marcas/palavras-chave) e no rodapé de impressão de cada aba.
 * @returns {Buffer}
 */
export function renderWorkbook(model, { marca = null } = {}) {
  const workbook = XLSX.utils.book_new();
  workbook.Props = { Author: 'Pulso', ...(marca ? { Keywords: `Pulso ${marca}` } : {}) };
  for (const sheet of model.abas) {
    const worksheet = {};
    let maxColumn = 0;
    sheet.linhas.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (cell === null || cell === undefined || cell === '') return;
        const address = XLSX.utils.encode_cell({ r, c });
        if (typeof cell === 'number') worksheet[address] = { t: 'n', v: cell, z: '#,##0.00' };
        else if (typeof cell === 'string') worksheet[address] = { t: 's', v: cell };
        else {
          const value = cell.v ?? 0;
          worksheet[address] = {
            t: typeof value === 'number' ? 'n' : 's',
            v: value,
            ...(cell.f ? { f: cell.f } : {}),
            z: cell.z ?? '#,##0.00',
          };
        }

        maxColumn = Math.max(maxColumn, c);
      });
    });
    worksheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, sheet.linhas.length - 1), c: maxColumn } });
    worksheet['!cols'] = (sheet.larguras ?? []).map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.nome.slice(0, 31));
  }

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx', compression: true });
  return marca ? withPrintFooter(buffer, marca) : buffer;
}

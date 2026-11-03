// Escrita do Excel interno (E6; ADR 0005: SheetJS CE 0.20.3): recebe o modelo da planilha montado no núcleo (core/spreadsheets) e
// só escreve. Célula: texto, número, ou { f: 'B3*C3', v: 12.5, z: '#,##0.00' } — a fórmula viva com o valor já calculado (o
// SheetJS não calcula; o valor faz a planilha abrir certa em qualquer leitor).
import * as XLSX from 'xlsx';

/**
 * @param {{ abas: Array<{ nome: string, larguras?: number[], linhas: Array<Array<string|number|null|{ f?: string, v?: number|string, z?: string }>> }> }} model
 * @returns {Buffer}
 */
export function renderWorkbook(model) {
  const workbook = XLSX.utils.book_new();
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

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx', compression: true });
}

// Leitura de planilha enviada pela tela (NSI-36, importação da planilha GEP; SheetJS CE 0.20.3, ADR 0005). Só lê: devolve os
// nomes das abas e as linhas de células cruas (números de série nas datas: a regra decide o que é data). Fórmulas não são
// avaliadas (vale o valor guardado no arquivo); nenhum conteúdo do arquivo é executado.
import * as XLSX from 'xlsx';

/**
 * @param {Buffer} buffer o arquivo .xlsx/.xlsm/.xls
 * @returns {{ nomes: string[], abas: Record<string, unknown[][]> }}
 */
export function readWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: false, cellHTML: false, sheetStubs: false });
  const abas = {};
  for (const nome of workbook.SheetNames) {
    abas[nome] = XLSX.utils.sheet_to_json(workbook.Sheets[nome], { header: 1, defval: '', raw: true, blankrows: true });
  }

  return { nomes: [...workbook.SheetNames], abas };
}

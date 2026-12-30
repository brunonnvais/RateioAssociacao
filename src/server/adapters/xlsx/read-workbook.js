// Leitura de planilha enviada pela tela (NSI-36, importação da planilha GEP; SheetJS CE 0.20.3, ADR 0005). Só lê: devolve os
// nomes das abas e as linhas de células cruas (números de série nas datas: a regra decide o que é data). Fórmulas não são
// avaliadas (vale o valor guardado no arquivo); nenhum conteúdo do arquivo é executado.
import * as XLSX from 'xlsx';

// Limite de leitura (contra planilha com área declarada gigante): poucas linhas além do limite da importação, para a regra
// ainda ver que passou e dizer; colunas até AZ (o layout GEP usa 17).
const LINHAS = 5100;
const ULTIMA_COLUNA = 51;

/**
 * @param {Buffer} buffer o arquivo .xlsx/.xlsm/.xls
 * @returns {{ nomes: string[], abas: Record<string, unknown[][]> }}
 */
export function readWorkbook(buffer) {
  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    sheetStubs: false,
    sheetRows: LINHAS,
  });
  const abas = {};
  for (const nome of workbook.SheetNames) {
    const sheet = workbook.Sheets[nome];
    if (!sheet?.['!ref']) {
      abas[nome] = [];
      continue;
    }

    const area = XLSX.utils.decode_range(sheet['!ref']);
    area.e.c = Math.min(area.e.c, ULTIMA_COLUNA);
    area.e.r = Math.min(area.e.r, LINHAS - 1);
    abas[nome] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: true, range: area });
  }

  return { nomes: [...workbook.SheetNames], abas };
}

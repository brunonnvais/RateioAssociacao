// Texto de um PDF do pdfkit gerado SEM compressão (só nos testes; ADR 0005): junta as strings dos operadores de texto (TJ/Tj),
// em hexadecimal na codificação WinAnsi das fontes padrão. Basta para conferir o que o documento diz — e o que não pode dizer
// (o nome de outro cliente).

const WIN_ANSI_EXTRA = Object.freeze({ 0x80: '€', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—' });

const decodeHex = (hex) =>
  hex
    .match(/../g)
    .map((pair) => {
      const code = Number.parseInt(pair, 16);
      return WIN_ANSI_EXTRA[code] ?? String.fromCharCode(code);
    })
    .join('');

/** @param {Buffer} pdf @returns {string[]} um item por operação de texto (uma linha do desenho, em geral) */
export function pdfTextRuns(pdf) {
  const source = pdf.toString('latin1');
  const runs = [];
  for (const [, body] of source.matchAll(/\[((?:<[0-9a-fA-F]*>\s*-?[\d.]*\s*)+)\]\s*TJ/g)) {
    runs.push([...body.matchAll(/<([0-9a-fA-F]*)>/g)].map(([, hex]) => (hex ? decodeHex(hex) : '')).join(''));
  }

  for (const [, hex] of source.matchAll(/<([0-9a-fA-F]+)>\s*Tj/g)) runs.push(decodeHex(hex));
  return runs;
}

/** Todo o texto do PDF numa string (as operações separadas por quebra de linha). */
export const pdfText = (pdf) => pdfTextRuns(pdf).join('\n');

/** Quantas páginas o PDF tem (os objetos de página; o documento ao cliente tem sempre uma). */
export const pdfPages = (pdf) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

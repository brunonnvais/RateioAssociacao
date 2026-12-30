// Resumo mensal do GEP em PDF (NSI-36; desenho do SIGA v39.68:450-506): A4 paisagem, faixa de título, indicadores, a tabela da
// carteira e os blocos de destaque, com quebra de página repetindo o cabeçalho. Recebe o modelo pronto do núcleo
// (core/projetos/gep-saidas.js) e só desenha. Fontes padrão do PDF (Helvetica): o que não existe no WinAnsi vira equivalente.
import PDFDocument from 'pdfkit';

const PAGE = Object.freeze({ width: 841.89, height: 595.28, margin: 34 });
const COLORS = Object.freeze({
  band: '#17365D',
  head: '#1F4E78',
  zebra: '#F4F6F9',
  box: '#F7F8FA',
  rule: '#D2D2D2',
  block: '#EEEEEE',
  accent: '#C2558A',
});
const FALLBACK = Object.freeze({ '−': '-', '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≈': '~', '•': '-' });
const safe = (text) => String(text ?? '').replace(/[−→←≥≤≈•]/g, (ch) => FALLBACK[ch]);
/** Larguras das colunas em proporção (as do SIGA, em mm). */
const COLS = [18, 78, 32, 30, 24, 16, 22, 22, 22];

/**
 * @param {ReturnType<import('../../core/projetos/gep-saidas.js').modeloResumoMensal>} model
 * @param {{ compress?: boolean, marca?: string|null }} [options] compress: false nos testes (texto legível)
 * @returns {Promise<Buffer>}
 */
export function renderGepResumoPdf(model, { compress = true, marca = null } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margins: { top: PAGE.margin, left: PAGE.margin, right: PAGE.margin, bottom: 0 },
      compress,
      bufferPages: true,
      info: { Title: safe(model.titulo), Author: 'Pulso', ...(marca ? { Keywords: `Pulso ${marca}` } : {}) },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const inner = PAGE.width - PAGE.margin * 2;
    const total = COLS.reduce((s, w) => s + w, 0);
    const widths = COLS.map((w) => (w / total) * inner);
    const bottom = PAGE.height - 24;
    let y = 0;

    const header = () => {
      doc.rect(0, 0, PAGE.width, 56).fill(COLORS.band);
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(15)
        .text(safe(model.titulo), PAGE.margin, 16, { width: inner, lineBreak: false });
      doc
        .fillColor('#F2C6DB')
        .font('Helvetica')
        .fontSize(9)
        .text(safe(model.subtitulo), PAGE.margin, 36, { width: inner, lineBreak: false });
      doc.fillColor('#141414');
      y = 70;
    };
    const breakIf = (h) => {
      if (y + h <= bottom) return false;
      doc.addPage();
      header();
      return true;
    };
    const tableHead = () => {
      doc.rect(PAGE.margin, y, inner, 16).fill(COLORS.head);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      let x = PAGE.margin + 4;
      model.colunas.forEach((t, i) => {
        doc.text(safe(t), x, y + 4, { width: widths[i] - 6, lineBreak: false });
        x += widths[i];
      });
      doc.fillColor('#141414').font('Helvetica');
      y += 16;
    };

    header();
    // indicadores
    const gap = 8;
    const kw = (inner - gap * (model.indicadores.length - 1)) / model.indicadores.length;
    model.indicadores.forEach((k, i) => {
      const x = PAGE.margin + i * (kw + gap);
      doc.rect(x, y, kw, 44).fillAndStroke(COLORS.box, COLORS.rule);
      doc.rect(x, y, 4, 44).fill(COLORS.band);
      doc
        .fillColor('#5A5A5A')
        .font('Helvetica')
        .fontSize(7)
        .text(safe(k.rotulo.toUpperCase()), x + 10, y + 8, { width: kw - 14, lineBreak: false });
      doc
        .fillColor('#141414')
        .font('Helvetica-Bold')
        .fontSize(16)
        .text(safe(k.valor), x + 10, y + 20, { width: kw - 14, lineBreak: false });
    });
    y += 54;
    doc.font('Helvetica').fontSize(9).fillColor('#3C3C3C').text(safe(model.orcamento), PAGE.margin, y, { width: inner });
    y += 16;
    // tabela
    tableHead();
    model.linhas.forEach((linha, k) => {
      doc.font('Helvetica').fontSize(8);
      const h = Math.max(15, doc.heightOfString(safe(linha[1]), { width: widths[1] - 6 }) + 6);
      if (breakIf(h)) tableHead();
      if (k % 2) doc.rect(PAGE.margin, y, inner, h).fill(COLORS.zebra);
      doc.fillColor('#141414').font('Helvetica').fontSize(8);
      let x = PAGE.margin + 4;
      linha.forEach((t, i) => {
        doc
          .font(i === 4 ? 'Helvetica-Bold' : 'Helvetica')
          .text(safe(t), x, y + 4, { width: widths[i] - 6, ...(i === 1 ? {} : { lineBreak: false }) });
        x += widths[i];
      });
      y += h;
    });
    // destaques
    y += 10;
    for (const bloco of model.blocos) {
      breakIf(40);
      doc.rect(PAGE.margin, y, inner, 16).fill(COLORS.block);
      doc.rect(PAGE.margin, y, 4, 16).fill(COLORS.accent);
      doc
        .fillColor('#141414')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(safe(`${bloco.titulo} (${bloco.itens.length})`), PAGE.margin + 10, y + 4, {
          width: inner - 14,
          lineBreak: false,
        });
      y += 20;
      doc.font('Helvetica').fontSize(8.5).fillColor('#323232');
      for (const item of bloco.itens.length ? bloco.itens : ['nada no período']) {
        const texto = safe(`- ${item}`);
        const h = doc.heightOfString(texto, { width: inner - 12 });
        breakIf(h);
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#323232')
          .text(texto, PAGE.margin + 8, y, { width: inner - 12 });
        y += h + 2;
      }

      y += 6;
    }

    if (marca) {
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        doc
          .fillColor('#C8CDD3')
          .font('Helvetica')
          .fontSize(5)
          .text(marca, PAGE.width - PAGE.margin - 120, PAGE.height - 10, {
            width: 120,
            align: 'right',
            lineBreak: false,
          });
      }
    }

    doc.end();
  });
}

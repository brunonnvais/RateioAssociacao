// Desenho do documento ao cliente em PDF (E6; ADR 0005): A4 retrato, uma página, no modelo visual do SIGA — faixa de título,
// cliente com a identificação, nº de emissão, caixa do valor com o %, caixinhas, seções em tabela, participação e rodapé.
// Recebe o modelo pronto do núcleo (core/documents) e só desenha. Fontes padrão do PDF (Helvetica): nada de arquivo de fonte.
import PDFDocument from 'pdfkit';

const PAGE = Object.freeze({ width: 595.28, height: 841.89, margin: 40 });
const COLORS = Object.freeze({ band: '#0F1B2D', accent: '#F28C28', box: '#EAF4FF', line: '#3A5578', text: '#111111', muted: '#555555' });

/**
 * @param {import('../../core/documents/document-model.js').DocumentModel} model
 * @param {{ numero?: string|null, versao?: number, preview?: boolean, compress?: boolean, emitidoEm?: Date }} options
 *   preview: marca "PRÉVIA — sem valor de emissão" e não mostra número; compress: false nos testes (texto legível).
 * @returns {Promise<Buffer>}
 */
export function renderDocumentPdf(model, { numero = null, versao = 1, preview = false, compress = true, emitidoEm = new Date() } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: PAGE.margin,
      compress,
      info: { Title: `${model.titulo} — ${model.cliente}`, Author: 'Rateio da Associação', CreationDate: emitidoEm },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const inner = PAGE.width - PAGE.margin * 2;
    const issue = preview ? 'PRÉVIA — sem valor de emissão' : `Nº emissão ${numero}${versao > 1 ? `/v${versao}` : ''}`;

    // Faixa de título.
    doc.rect(0, 0, PAGE.width, 78).fill(COLORS.band);
    doc.polygon([PAGE.width - 90, 0], [PAGE.width, 0], [PAGE.width, 78]).fill(COLORS.accent);
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(model.titulo, PAGE.margin, 22, { width: inner - 120 });
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(model.subtitulo, PAGE.margin, 44, { width: inner - 120 });
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .text(model.referencia, PAGE.width - 190, 26, { width: 100, align: 'right' });
    doc
      .font('Helvetica')
      .fontSize(8)
      .text('Referência', PAGE.width - 190, 44, { width: 100, align: 'right' });

    // Cliente, identificação e nº de emissão.
    let y = 96;
    doc
      .fillColor(COLORS.text)
      .font('Helvetica-Bold')
      .fontSize(14)
      .text(model.cliente, PAGE.margin, y, { width: inner - 130 });
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLORS.muted)
      .text(model.etiqueta, PAGE.margin + inner - 130, y + 3, { width: 130, align: 'right' });
    y = doc.y + 2;
    doc.fillColor(COLORS.muted).fontSize(9).text(`${model.identificacao} · Centro Logístico VSA Anhanguera`, PAGE.margin, y);
    y = doc.y + 2;
    doc
      .fillColor(preview ? COLORS.accent : COLORS.text)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(issue, PAGE.margin, y);

    // Caixa do valor.
    y = doc.y + 10;
    doc.roundedRect(PAGE.margin, y, inner, 58, 6).fill(COLORS.box);
    doc
      .fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(9)
      .text(model.valorRotulo, PAGE.margin + 14, y + 10);
    doc
      .fillColor(COLORS.text)
      .font('Helvetica-Bold')
      .fontSize(20)
      .text(model.valor, PAGE.margin + 14, y + 24);
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(model.percentual, PAGE.margin + inner / 2, y + 26, { width: inner / 2 - 14, align: 'right' });
    y += 70;

    // Caixinhas.
    if (model.caixas.length > 0) {
      const width = (inner - 8 * (model.caixas.length - 1)) / model.caixas.length;
      model.caixas.forEach((box, index) => {
        const x = PAGE.margin + index * (width + 8);
        doc.roundedRect(x, y, width, 38, 4).lineWidth(0.6).stroke(COLORS.line);
        doc
          .fillColor(COLORS.muted)
          .font('Helvetica')
          .fontSize(7.5)
          .text(box.rotulo, x + 8, y + 6, { width: width - 16 });
        doc
          .fillColor(COLORS.text)
          .font('Helvetica-Bold')
          .fontSize(11)
          .text(box.valor, x + 8, y + 19, { width: width - 16 });
      });
      y += 50;
    }

    // Seções em tabela (primeira coluna à esquerda; as demais à direita).
    const sections = [...model.secoes];
    if (model.participacao?.length) {
      sections.push({
        titulo: 'Participação no rateio',
        colunas: ['Participante', '%'],
        linhas: model.participacao.map((p) => [p.voce ? `${p.nome} (você)` : p.nome, p.pct]),
      });
    }

    for (const section of sections) {
      doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10).text(section.titulo.toUpperCase(), PAGE.margin, y);
      y = doc.y + 4;
      const columns = section.colunas?.length ?? section.linhas[0]?.length ?? 1;
      const first = columns > 2 ? inner * 0.4 : inner * 0.7;
      const rest = columns > 1 ? (inner - first) / (columns - 1) : 0;
      const row = (cells, bold = false, size = 8.5) => {
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(size)
          .fillColor(COLORS.text);
        const top = y;
        let height = 0;
        cells.forEach((cell, index) => {
          const x = index === 0 ? PAGE.margin : PAGE.margin + first + (index - 1) * rest;
          const width = index === 0 ? first - 6 : rest;
          doc.text(String(cell ?? ''), x, top, { width, align: index === 0 ? 'left' : 'right' });
          height = Math.max(height, doc.y - top);
        });
        y = top + height + 2;
      };
      if (section.colunas) {
        doc.fillColor(COLORS.muted);
        row(section.colunas, true, 7.5);
        doc
          .moveTo(PAGE.margin, y)
          .lineTo(PAGE.margin + inner, y)
          .lineWidth(0.4)
          .stroke(COLORS.line);
        y += 2;
      }

      section.linhas.forEach((cells) => row(cells));
      if (section.total) {
        doc
          .moveTo(PAGE.margin, y)
          .lineTo(PAGE.margin + inner, y)
          .lineWidth(0.4)
          .stroke(COLORS.line);
        y += 2;
        row(section.total, true);
      }

      y += 10;
    }

    // Prévia: marca d'água.
    if (preview) {
      doc.save().rotate(-35, { origin: [PAGE.width / 2, PAGE.height / 2] });
      doc
        .fillColor(COLORS.accent)
        .opacity(0.18)
        .font('Helvetica-Bold')
        .fontSize(60)
        .text('PRÉVIA', 0, PAGE.height / 2 - 30, { width: PAGE.width, align: 'center' });
      doc.restore().opacity(1);
    }

    // Rodapé.
    const footerTop = PAGE.height - PAGE.margin - 34;
    doc
      .moveTo(PAGE.margin, footerTop - 6)
      .lineTo(PAGE.margin + inner, footerTop - 6)
      .lineWidth(0.4)
      .stroke(COLORS.line);
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5);
    let footerY = footerTop;
    for (const text of model.rodape) {
      doc.text(text, PAGE.margin, footerY, { width: inner, lineBreak: false });
      footerY += 10;
    }

    doc.text(`${model.identificacao} · ${issue} · Página 1 de 1`, PAGE.margin, footerY, { width: inner, align: 'right', lineBreak: false });
    doc.end();
  });
}

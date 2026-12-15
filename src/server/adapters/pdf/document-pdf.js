// Desenho do documento ao cliente em PDF (E6; ADR 0005): A4 retrato, uma página, no modelo visual do SIGA — faixa de título,
// cliente com a identificação, nº de emissão, caixa do valor com o %, caixinhas, seções em tabela, participação e rodapé. O
// orçamento do ABL tem desenho próprio, o do modelo OPS do SIGA (DA-61).
// Recebe o modelo pronto do núcleo (core/documents) e só desenha. Fontes padrão do PDF (Helvetica): nada de arquivo de fonte.
import PDFDocument from 'pdfkit';
import { RODAPE_EMITIDO, RODAPE_PREVIA } from '../../core/documents/document-model.js';

const PAGE = Object.freeze({ width: 595.28, height: 841.89, margin: 40 });
const COLORS = Object.freeze({ band: '#0F1B2D', accent: '#F28C28', box: '#EAF4FF', line: '#3A5578', text: '#111111', muted: '#555555' });
/** Cores do orçamento do ABL (modelo OPS do SIGA, DA-61): página branca, cabeçalho da tabela cinza e o nº OPS em destaque. */
const ORCAMENTO_COLORS = Object.freeze({ ops: '#7B5EA7', rule: '#D9DCE1', head: '#F4F5F7', text: '#1F2329', muted: '#5F6670' });
/**
 * As fontes padrão do PDF usam a codificação WinAnsi: o que não existe nela some do documento. Os poucos símbolos que os modelos
 * usam e que ficam de fora viram um equivalente que existe (o teste de texto do PDF pegaria o sumiço).
 */
const WIN_ANSI_FALLBACK = Object.freeze({ '−': '-', '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≈': '~' });
const pdfSafe = (text) => String(text ?? '').replace(/[−→←≥≤≈]/g, (ch) => WIN_ANSI_FALLBACK[ch]);
/** O modelo inteiro com os textos já trocados (só strings; números, booleanos e a estrutura ficam iguais). */
const sanitized = (value) =>
  typeof value === 'string'
    ? pdfSafe(value)
    : Array.isArray(value)
      ? value.map(sanitized)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitized(item)]))
        : value;

/** Marca d'água da prévia. */
function watermark(doc) {
  doc.save().rotate(-35, { origin: [PAGE.width / 2, PAGE.height / 2] });
  doc
    .fillColor(COLORS.accent)
    .opacity(0.18)
    .font('Helvetica-Bold')
    .fontSize(60)
    .text('PRÉVIA', 0, PAGE.height / 2 - 30, { width: PAGE.width, align: 'center' });
  doc.restore().opacity(1);
}

/**
 * Orçamento do ABL no modelo OPS do SIGA (DA-61, 05/11/2026): título e nº OPS, emissor, data de emissão, destinatário, tabela
 * do serviço, total, prazo, a frase da % de participação e a assinatura. O nº de emissão do sistema fica no rodapé. Com o
 * logo (DA-60: o cabeçalho de todos os PDFs), ele vai à esquerda do título.
 */
function drawOrcamento(doc, model, { issue, preview, emitidoEm, logo }) {
  const inner = PAGE.width - PAGE.margin * 2;
  const left = PAGE.margin;
  const c = ORCAMENTO_COLORS;
  const rule = (y, color = c.rule, width = 0.6) =>
    doc
      .moveTo(left, y)
      .lineTo(left + inner, y)
      .lineWidth(width)
      .stroke(color);
  const issued = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(emitidoEm);

  let titleX = left;
  if (logo) {
    doc.image(logo, left, 36, { fit: [96, 30], align: 'left', valign: 'center' });
    titleX = left + 106;
  }

  doc
    .fillColor(c.text)
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(model.titulo, titleX, 44, { width: inner - 130 - (titleX - left), lineBreak: false, ellipsis: true });
  doc
    .fillColor(c.ops)
    .font('Helvetica')
    .fontSize(10)
    .text(model.etiqueta, left + inner - 130, 49, { width: 130, align: 'right' });
  rule(72);

  let y = 86;
  const [razao, ...linhas] = model.orcamento.emissor;
  doc.fillColor(c.text).font('Helvetica-Bold').fontSize(10).text(razao, left, y, { width: inner });
  doc.fillColor(c.muted).font('Helvetica').fontSize(8.5);
  for (const line of linhas) doc.text(line, left, doc.y + 1, { width: inner });
  doc.text(`Data de Emissão: ${issued}`, left, doc.y + 8, { width: inner });
  y = doc.y + 14;
  rule(y);

  y += 14;
  doc.fillColor(c.muted).font('Helvetica-Bold').fontSize(8.5).text('DESTINATÁRIO', left, y);
  doc
    .fillColor(c.text)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text(model.cliente, left, doc.y + 2, { width: inner });
  doc
    .fillColor(c.muted)
    .font('Helvetica')
    .fontSize(8.5)
    .text(model.orcamento.destinatario, left, doc.y + 2, { width: inner });

  // Tabela do serviço: descrição (quebra linha se longa), qtde, unidade e total.
  const section = model.secoes[0];
  const widths = [inner - 230, 60, 60, 110];
  const offsets = widths.map((_, index) => widths.slice(0, index).reduce((t, w) => t + w, 0));
  const align = ['left', 'left', 'left', 'right'];
  y = doc.y + 22;
  doc.rect(left, y, inner, 22).fill(c.head);
  doc.fillColor(c.muted).font('Helvetica-Bold').fontSize(8);
  section.colunas.forEach((label, index) =>
    doc.text(label.toUpperCase(), left + offsets[index] + 8, y + 7, { width: widths[index] - 16, align: align[index], lineBreak: false }),
  );
  y += 30;
  for (const cells of section.linhas) {
    doc.font('Helvetica').fontSize(9);
    const height = Math.max(12, doc.heightOfString(String(cells[0]), { width: widths[0] - 16 }));
    cells.forEach((cell, index) => {
      doc
        .fillColor(c.text)
        .font(index === 3 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .text(String(cell), left + offsets[index] + 8, y, { width: widths[index] - 16, align: align[index] });
    });
    y += height + 8;
  }

  y += 14;
  rule(y, c.text, 1.2);
  y += 12;
  doc
    .fillColor(c.text)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text(section.total[0], left, y, { width: inner / 2 });
  doc.text(section.total[3], left + inner / 2, y, { width: inner / 2, align: 'right' });
  y = doc.y + 16;
  doc.fillColor(c.muted).font('Helvetica').fontSize(8.5).text(model.orcamento.prazo, left, y, { width: inner });
  doc.text(model.orcamento.frase, left, doc.y + 2, { width: inner });

  y = doc.y + 64;
  doc
    .moveTo(left, y)
    .lineTo(left + 250, y)
    .lineWidth(0.6)
    .stroke(c.rule);
  doc
    .fillColor(c.muted)
    .font('Helvetica')
    .fontSize(8.5)
    .text(model.orcamento.assinatura, left, y + 6);

  if (preview) watermark(doc);

  const footerTop = PAGE.height - PAGE.margin - 24;
  doc.fillColor(c.muted).font('Helvetica').fontSize(7.5);
  let footerY = footerTop;
  for (const line of model.rodape) {
    doc.text(line, left, footerY, { width: inner, lineBreak: false });
    footerY += 10;
  }

  doc.text(`${model.etiqueta} · ${issue} · Página 1 de 1`, left, footerY, { width: inner, align: 'right', lineBreak: false });
}

/**
 * @param {import('../../core/documents/document-model.js').DocumentModel} model
 * @param {{ numero?: string|null, versao?: number, preview?: boolean, compress?: boolean, emitidoEm?: Date, logo?: Buffer|null }} options
 *   preview: marca "PRÉVIA — sem valor de emissão" e não mostra número; compress: false nos testes (texto legível);
 *   logo: PNG ou JPEG do cabeçalho (adapters/pdf/document-logo.js), ou null.
 *   marca: NSI-35 (SIGA v39.47) — a marca discreta da versão ("P" + versão do Pulso), em cinza-claro e minúscula no canto
 *   inferior direito de cada página e nas propriedades (palavras-chave); null = sem marca.
 * @returns {Promise<Buffer>}
 */
export function renderDocumentPdf(
  rawModel,
  { numero = null, versao = 1, preview = false, compress = true, emitidoEm = new Date(), logo = null, marca = null } = {},
) {
  const model = sanitized(rawModel);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: PAGE.margin, left: PAGE.margin, right: PAGE.margin, bottom: 0 }, // sem página nova: o conteúdo é medido para caber
      compress,
      bufferPages: true, // NSI-35: a marca da versão vai em cada página, no fim
      info: {
        Title: `${model.titulo} — ${model.cliente}`,
        Author: 'Pulso',
        CreationDate: emitidoEm,
        ...(marca ? { Keywords: `Pulso ${marca}` } : {}),
      },
    });
    const end = () => {
      if (marca) stampMark(doc, marca);
      doc.end();
    };
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const inner = PAGE.width - PAGE.margin * 2;
    const issue = preview ? 'PRÉVIA — sem valor de emissão' : `Nº emissão ${numero}${versao > 1 ? `/v${versao}` : ''}`;
    if (model.orcamento) {
      drawOrcamento(doc, model, { issue, preview, emitidoEm, logo });
      end();
      return;
    }

    // Faixa de título; com logo, ele vai numa placa branca à esquerda (a faixa é escura) e o título encolhe para caber numa linha.
    doc.rect(0, 0, PAGE.width, 78).fill(COLORS.band);
    doc.polygon([PAGE.width - 90, 0], [PAGE.width, 0], [PAGE.width, 78]).fill(COLORS.accent);
    let titleX = PAGE.margin;
    if (logo) {
      doc.roundedRect(PAGE.margin - 10, 11, 140, 56, 4).fill('#FFFFFF');
      doc.image(logo, PAGE.margin - 2, 15, { fit: [124, 48], align: 'center', valign: 'center' });
      titleX = PAGE.margin + 142;
    }

    const titleWidth = inner - 120 - (titleX - PAGE.margin);
    let titleSize = 15;
    doc.font('Helvetica-Bold');
    while (titleSize > 10 && doc.fontSize(titleSize).widthOfString(model.titulo) > titleWidth) titleSize -= 0.5;
    doc.fillColor('#FFFFFF').fontSize(titleSize).text(model.titulo, titleX, 22, { width: titleWidth, lineBreak: false, ellipsis: true });
    doc.font('Helvetica').fontSize(9).text(model.subtitulo, titleX, 44, { width: titleWidth });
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

    // Seções em tabela (primeira coluna à esquerda; as demais à direita). Seção com coluna "esquerda" seguida de uma "direita"
    // fica lado a lado (como o resumo e as câmaras do G3 no SIGA). Uma linha por célula (corta com "…"), e a fonte das linhas
    // encolhe até tudo caber na página (o SIGA faz o mesmo): o documento é sempre de UMA página A4.
    const sections = [...model.secoes];
    if (model.participacao?.length) {
      sections.push({
        titulo: 'Participação no rateio',
        colunas: ['Participante', '%'],
        linhas: model.participacao.map((p) => [p.voce ? `${p.nome} (você)` : p.nome, p.pct]),
      });
    }

    const blocks = [];
    for (let i = 0; i < sections.length; i += 1) {
      if (sections[i].coluna === 'esquerda' && sections[i + 1]?.coluna === 'direita') {
        blocks.push([sections[i], sections[i + 1]]);
        i += 1;
      } else blocks.push([sections[i]]);
    }

    const footerTop = PAGE.height - PAGE.margin - 34;
    const available = footerTop - 12 - y;
    const heightOf = (section, size) => {
      const rowHeight = size * 1.3;
      return 15 + (section.colunas ? rowHeight + 3 : 0) + section.linhas.length * rowHeight + (section.total ? rowHeight + 3 : 0) + 8;
    };
    const totalHeight = (size) => blocks.reduce((t, block) => t + Math.max(...block.map((section) => heightOf(section, size))), 0);
    let size = 8.5;
    while (size > 4.5 && totalHeight(size) > available) size -= 0.25;
    const rowHeight = size * 1.3;

    const drawSection = (section, left, width, top) => {
      let cursor = top;
      doc
        .fillColor(COLORS.text)
        .font('Helvetica-Bold')
        .fontSize(Math.min(10, size + 1.5))
        .text(section.titulo.toUpperCase(), left, cursor, { width, lineBreak: false });
      cursor += 15;
      // Largura das colunas de número pelo texto mais largo de cada uma (em negrito, o pior caso); a descrição (a primeira) fica
      // com o resto, nunca menos de 30% — o texto dela, se longo, termina em reticências. Só se os números não couberem nem
      // assim é que eles encolhem, na mesma proporção.
      const columns = section.colunas?.length ?? section.linhas[0]?.length ?? 1;
      const allRows = [...(section.colunas ? [section.colunas] : []), ...section.linhas, ...(section.total ? [section.total] : [])];
      doc.font('Helvetica-Bold').fontSize(size);
      const numbers = Array.from(
        { length: columns - 1 },
        (_, index) => Math.max(...allRows.map((cells) => doc.widthOfString(String(cells[index + 1] ?? '')))) + 6,
      );
      const numbersWidth = numbers.reduce((t, w) => t + w, 0);
      const room = width - (columns > 1 ? width * 0.3 : 0);
      const scale = numbersWidth > room ? room / numbersWidth : 1;
      const widths = [width - numbersWidth * scale, ...numbers.map((w) => w * scale)];
      const offsets = widths.map((_, index) => widths.slice(0, index).reduce((t, w) => t + w, 0));
      const row = (cells, bold = false, color = COLORS.text) => {
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(size)
          .fillColor(color);
        cells.forEach((cell, index) => {
          const x = left + offsets[index];
          const cellWidth = index === 0 ? widths[0] - 4 : widths[index];
          doc.text(String(cell ?? ''), x, cursor, {
            width: cellWidth,
            height: rowHeight,
            align: index === 0 ? 'left' : 'right',
            lineBreak: false,
            ellipsis: true,
          });
        });
        cursor += rowHeight;
      };
      const rule = () => {
        doc
          .moveTo(left, cursor)
          .lineTo(left + width, cursor)
          .lineWidth(0.4)
          .stroke(COLORS.line);
        cursor += 3;
      };
      if (section.colunas) {
        row(section.colunas, true, COLORS.muted);
        rule();
      }

      section.linhas.forEach((cells) => row(cells));
      if (section.total) {
        rule();
        row(section.total, true);
      }

      return cursor + 8;
    };

    for (const block of blocks) {
      if (block.length === 1) {
        y = drawSection(block[0], PAGE.margin, inner, y);
      } else {
        const gap = 14;
        const leftWidth = (inner - gap) * 0.44;
        const ends = [
          drawSection(block[0], PAGE.margin, leftWidth, y),
          drawSection(block[1], PAGE.margin + leftWidth + gap, inner - leftWidth - gap, y),
        ];
        y = Math.max(...ends);
      }
    }

    // Prévia: marca d'água.
    if (preview) watermark(doc);

    // Rodapé.
    doc
      .moveTo(PAGE.margin, footerTop - 6)
      .lineTo(PAGE.margin + inner, footerTop - 6)
      .lineWidth(0.4)
      .stroke(COLORS.line);
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5);
    let footerY = footerTop;
    for (const line of model.rodape) {
      const text = preview && line === RODAPE_EMITIDO ? RODAPE_PREVIA : line; // a prévia não diz "mês fechado"
      doc.text(text, PAGE.margin, footerY, { width: inner, lineBreak: false });
      footerY += 10;
    }

    doc.text(`${model.identificacao} · ${issue} · Página 1 de 1`, PAGE.margin, footerY, { width: inner, align: 'right', lineBreak: false });
    end();
  });
}

/** NSI-35: a marca da versão, cinza-claro e minúscula, no canto inferior direito de cada página. */
function stampMark(doc, marca) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc
      .fillColor('#C8CDD3')
      .font('Helvetica')
      .fontSize(5)
      .text(marca, PAGE.width - PAGE.margin - 120, PAGE.height - 10, { width: 120, align: 'right', lineBreak: false });
  }
}

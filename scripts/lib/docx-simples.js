// Markdown → .docx sem dependência nova (E7: os guias do TI e do operador saem do texto-fonte em Markdown do repositório, com
// um comando, para não desatualizar). Um .docx é um zip de XML (Office Open XML); o zip sai do zlib do próprio Node.
// Cobre o Markdown que os guias usam: títulos (#, ##, ###), parágrafos, listas com marcador e numeradas (dois níveis), tabelas,
// citação (>), blocos de comando (```), **negrito** e `código`. O que não cobrir aparece como texto (sem sumir).
import { deflateRawSync } from 'node:zlib';

// ------------------------------------------------------------------------------------------------------------------- zip
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** @param {Array<{ name: string, data: string|Buffer }>} files @returns {Buffer} */
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8');
    const packed = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versão necessária
    local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(0x00210000, 10); // data fixa (01/01/1980): o arquivo gerado não muda sem mudança no texto
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(0x00210000, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// -------------------------------------------------------------------------------------------------------------- Markdown
const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Texto com **negrito** e `código` → trechos do Word (o negrito pode ter `código` dentro). */
function runs(text, bold = false) {
  const out = [];
  for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**')) out.push(runs(part.slice(2, -2), true));
    else if (part.startsWith('`') && part.endsWith('`')) out.push(run(part.slice(1, -1), { bold, code: true }));
    else out.push(run(part.replace(/\\([*`_|])/g, '$1'), { bold }));
  }

  return out.join('');
}

function run(text, { bold = false, code = false } = {}) {
  // A ordem do esquema (revisão da E7, B6): rFonts, depois b, depois shd.
  const props = [
    code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '',
    bold ? '<w:b/>' : '',
    code ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF1F5"/>' : '',
  ].join('');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
}

const paragraph = (content, { style = null, numId = null, level = 0, keepNext = false } = {}) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${keepNext ? '<w:keepNext/>' : ''}${
    numId ? `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>` : ''
  }</w:pPr>${content}</w:p>`;

/** A grade das colunas, que o esquema pede (revisão da E7, B6): a largura útil da página A4 (twips) dividida pelas colunas. */
function gridOf(rows) {
  const columns = Math.max(1, rows[0]?.length ?? 1);
  return `<w:tblGrid>${`<w:gridCol w:w="${Math.floor(9638 / columns)}"/>`.repeat(columns)}</w:tblGrid>`;
}

function table(rows) {
  const cells = (row, header) =>
    `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${row
      .map(
        (cell) =>
          `<w:tc><w:tcPr>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="DCE6F2"/>' : ''}</w:tcPr>${paragraph(
            header ? run(cell.replace(/\*\*/g, ''), { bold: true }) : runs(cell),
            { style: 'Tabela' },
          )}</w:tc>`,
      )
      .join('')}</w:tr>`;
  const border =
    '<w:top w:val="single" w:sz="4" w:color="A6B3C4"/><w:left w:val="single" w:sz="4" w:color="A6B3C4"/>' +
    '<w:bottom w:val="single" w:sz="4" w:color="A6B3C4"/><w:right w:val="single" w:sz="4" w:color="A6B3C4"/>' +
    '<w:insideH w:val="single" w:sz="4" w:color="A6B3C4"/><w:insideV w:val="single" w:sz="4" w:color="A6B3C4"/>';
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${border}</w:tblBorders>` +
    `<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    gridOf(rows) +
    `${rows.map((row, index) => cells(row, index === 0)).join('')}</w:tbl>${paragraph('')}`
  );
}

const splitRow = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

/**
 * @param {string} markdown
 * @returns {{ body: string, title: string, numbering: Array<'bullet'|'decimal'> }}
 */
function convert(markdown, readImage = null) {
  // A linha de continuação de uma citação ("> " e um recuo) junta-se à anterior: é o mesmo item, não um parágrafo novo.
  const lines = [];
  for (const raw of markdown.replace(/\r\n/g, '\n').split('\n')) {
    if (/^>\s{2,}\S/.test(raw) && /^>\s?\S/.test(lines.at(-1) ?? '')) lines[lines.length - 1] += ` ${raw.replace(/^>\s+/, '')}`;
    else lines.push(raw);
  }

  const out = [];
  const images = []; // E9.1 (guia do Pedro): cada `![legenda](arquivo.png)` sozinho na linha, na ordem do texto
  // numId - 1 → { kind, childKind }: cada lista tem a própria definição, com o nível 0 e o nível 1 (o marcador dos itens
  // recuados) juntos. Uma lista à parte no nível 1 fazia o Word recomeçar a numeração do nível 0 (revisão da E7).
  const numbering = [];
  let title = '';
  let list = null; // { kind, numId } da lista do nível 0
  const listId = (kind) => {
    if (list?.kind === kind) return list.numId;
    numbering.push({ kind, childKind: null });
    list = { kind, numId: numbering.length };
    return list.numId;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*$/.test(line)) {
      // linha em branco não encerra a lista quando o próximo item continua nela
      const next = lines.slice(i + 1).find((l) => !/^\s*$/.test(l)) ?? '';
      if (!/^\s*([-*]|\d+\.)\s/.test(next) && !/^\s{2,}\S/.test(next)) list = null;
      continue;
    }

    const fence = /^(\s*)```/.exec(line);
    if (fence) {
      const indent = fence[1].length;
      const code = [];
      for (i += 1; i < lines.length && !/^\s*```/.test(lines[i]); i += 1) code.push(lines[i].slice(indent));
      // a última linha do bloco com espaço depois (o texto seguinte não encosta no comando)
      code.forEach((c, index) => out.push(paragraph(run(c || ' '), { style: index === code.length - 1 ? 'ComandoFim' : 'Comando' })));
      continue;
    }

    const image = readImage ? /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(line) : null;
    if (image) {
      list = null;
      images.push(pngImage(readImage(image[2]), images.length + 1));
      out.push(drawing(images.at(-1), image[1]));
      if (image[1]) out.push(paragraph(runs(image[1]), { style: 'Legenda' }));
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      list = null;
      const level = heading[1].length;
      if (level === 1 && !title) title = heading[2];
      out.push(paragraph(runs(heading[2]), { style: ['Titulo', 'Titulo1', 'Titulo2'][level - 1], keepNext: true }));
      continue;
    }

    if (/^\s*\|/.test(line)) {
      list = null;
      const rows = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]); i += 1) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(splitRow(lines[i]));
      }

      i -= 1;
      out.push(table(rows));
      continue;
    }

    if (/^>/.test(line)) {
      list = null;
      const text = line.replace(/^>\s?/, '');
      if (text.trim()) out.push(paragraph(runs(text), { style: 'Citacao' }));
      continue;
    }

    const item = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (item) {
      const level = item[1].length >= 2 ? 1 : 0;
      const kind = /\d/.test(item[2]) ? 'decimal' : 'bullet';
      let text = item[3];
      // linhas seguintes recuadas (continuação do item, sem novo marcador)
      while (
        i + 1 < lines.length &&
        /^\s{2,}\S/.test(lines[i + 1]) &&
        !/^\s*([-*]|\d+\.)\s/.test(lines[i + 1]) &&
        !/^\s*```/.test(lines[i + 1])
      ) {
        i += 1;
        text += ` ${lines[i].trim()}`;
      }

      // Item recuado: na mesma lista do item de cima, no nível 1, com o marcador do primeiro item recuado dela.
      const numId = level === 0 || !list ? listId(kind) : list.numId;
      if (level === 1) numbering[numId - 1].childKind ??= kind;
      out.push(paragraph(runs(text), { numId, level }));
      continue;
    }

    // parágrafo: junta as linhas seguidas. Recuado dentro de uma lista, é parte do item (a numeração continua).
    const inItem = list !== null && /^\s{2,}\S/.test(line);
    if (!inItem) list = null;
    let text = line.trim();
    while (i + 1 < lines.length && /\S/.test(lines[i + 1]) && !/^(#|>|\s*\||\s*([-*]|\d+\.)\s|\s*```)/.test(lines[i + 1])) {
      i += 1;
      text += ` ${lines[i].trim()}`;
    }

    out.push(paragraph(runs(text), { style: inItem ? 'Recuo' : null }));
  }

  return { body: out.join(''), title, numbering, images };
}

// --------------------------------------------------------------------------------------------------------------- imagens
/** Largura útil da página A4 com as margens (9638 twips = 6,69 pol.), em EMU (914400 por polegada). */
const MAX_WIDTH_EMU = Math.floor((9638 / 1440) * 914400);
const EMU_PER_PIXEL = 9525; // 96 pontos por polegada

/** PNG → { data, cx, cy, id }: tamanho pelo cabeçalho IHDR, reduzido para caber na largura da página. */
function pngImage(data, id) {
  if (!Buffer.isBuffer(data) || data.readUInt32BE(0) !== 0x89504e47 || data.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Imagem do guia: só PNG.');
  }

  const width = data.readUInt32BE(16) * EMU_PER_PIXEL;
  const height = data.readUInt32BE(20) * EMU_PER_PIXEL;
  const scale = Math.min(1, MAX_WIDTH_EMU / width);
  return { data, id, cx: Math.round(width * scale), cy: Math.round(height * scale) };
}

/** A imagem centrada, em linha com o texto (DrawingML), com o texto alternativo = a legenda. */
function drawing({ id, cx, cy }, description) {
  const pic =
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="imagem${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rIdImg${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
  return (
    `<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Imagem ${id}" descr="${xml(description)}"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${pic}</a:graphicData></a:graphic>` +
    `</wp:inline></w:drawing></w:r></w:p>`
  );
}

// ------------------------------------------------------------------------------------------------------------ partes do Word
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Titulo"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:color w:val="0F1B2D"/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Titulo1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Titulo2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="24"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Comando"><w:name w:val="Comando"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="EEF1F5"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ComandoFim"><w:name w:val="Comando (fim)"/><w:basedOn w:val="Comando"/><w:pPr><w:spacing w:after="160"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Recuo"><w:name w:val="Recuo de lista"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Citacao"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="F28C28"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="FFF4E8"/><w:ind w:left="240"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Tabela"><w:name w:val="Tabela"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>`;

/** Legenda das imagens (só nos documentos com imagem). */
const CAPTION_STYLE =
  '<w:style w:type="paragraph" w:styleId="Legenda"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="200"/></w:pPr><w:rPr><w:i/><w:color w:val="4A5568"/><w:sz w:val="18"/></w:rPr></w:style>';

function numberingXml(lists) {
  const level = (ilvl, kind) =>
    `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="${kind === 'bullet' ? 'bullet' : ilvl === 0 ? 'decimal' : 'lowerLetter'}"/>` +
    `<w:lvlText w:val="${kind === 'bullet' ? (ilvl === 0 ? '•' : '–') : ilvl === 0 ? '%1.' : '%2)'}"/><w:lvlJc w:val="left"/>` +
    `<w:pPr><w:ind w:left="${360 + ilvl * 360}" w:hanging="360"/></w:pPr></w:lvl>`;
  // Uma definição por lista (o nível 1 recomeça sozinho a cada item do nível 0), e cada lista recomeça em 1.
  const abstracts = lists
    .map(
      ({ kind, childKind }, index) =>
        `<w:abstractNum w:abstractNumId="${index}">${level(0, kind)}${level(1, childKind ?? kind)}</w:abstractNum>`,
    )
    .join('');
  const nums = lists.map((_, index) => `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="${index}"/></w:num>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W}>${abstracts}${nums}</w:numbering>`;
}

/**
 * @param {string} markdown texto-fonte
 * @returns {Buffer} o .docx
 */
export function markdownToDocx(markdown, { readImage = null } = {}) {
  const { body, title, numbering, images } = convert(markdown, readImage);
  // Sem imagem, o .docx sai igual ao de antes (byte a byte): os guias sem imagem não mudam.
  const withImages = images.length > 0;
  const imageType = withImages ? '<Default Extension="png" ContentType="image/png"/>' : '';
  const imageRels = images
    .map(
      ({ id }) =>
        `<Relationship Id="rIdImg${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/imagem${id}.png"/>`,
    )
    .join('');
  const rootNs = withImages
    ? `${W} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"`
    : W;
  const page =
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>';
  return zip([
    {
      name: '[Content_Types].xml',
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        imageType +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    },
    {
      name: 'docProps/core.xml',
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
        `<dc:title>${xml(title)}</dc:title><dc:creator>Pulso</dc:creator><dc:language>pt-BR</dc:language></cp:coreProperties>`,
    },
    {
      name: 'word/_rels/document.xml.rels',
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
        imageRels +
        '</Relationships>',
    },
    { name: 'word/styles.xml', data: withImages ? STYLES.replace('</w:styles>', `${CAPTION_STYLE}</w:styles>`) : STYLES },
    { name: 'word/numbering.xml', data: numberingXml(numbering) },
    {
      name: 'word/document.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${rootNs}><w:body>${body}${page}</w:body></w:document>`,
    },
    ...images.map(({ id, data }) => ({ name: `word/media/imagem${id}.png`, data })),
  ]);
}

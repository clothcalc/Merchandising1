import type { CsvValue } from '../csv';

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colName(index: number): string {
  let value = index + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function sheetXml(rows: CsvValue[][]): string {
  const maxCols = rows.reduce((max, row) => Math.max(max, row.length), 1);
  const rowXml = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((raw, colIndex) => {
          const reference = colName(colIndex) + (rowIndex + 1);
          if (raw === null || raw === undefined) return '';
          if (typeof raw === 'number' && Number.isFinite(raw)) {
            return '<c r="' + reference + '"><v>' + raw + '</v></c>';
          }
          let text: string;
          if (raw instanceof Date) text = raw.toISOString();
          else if (typeof raw === 'boolean') text = raw ? 'TRUE' : 'FALSE';
          else text = String(raw);
          return (
            '<c r="' + reference + '" t="inlineStr"><is><t xml:space="preserve">' +
            xmlEscape(text) + '</t></is></c>'
          );
        })
        .join('');
      return '<row r="' + (rowIndex + 1) + '">' + cells + '</row>';
    })
    .join('');
  const dimension = 'A1:' + colName(maxCols - 1) + Math.max(rows.length, 1);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<dimension ref="' + dimension + '"/>' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    '<sheetData>' + rowXml + '</sheetData>' +
    '</worksheet>'
  );
}

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      crcTable[index] = value >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = crcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function writeU32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

function zipStore(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const encoded = files.map((file) => ({ name: encoder.encode(file.name), data: encoder.encode(file.content) }));
  let totalSize = 0;
  const localParts = encoded.map((file) => {
    const header = new Uint8Array(30 + file.name.length);
    const view = new DataView(header.buffer);
    writeU32(view, 0, 0x04034b50);
    writeU16(view, 4, 20);
    writeU16(view, 6, 0x0800);
    writeU16(view, 8, 0);
    writeU16(view, 10, 0);
    writeU16(view, 12, 0x21);
    writeU32(view, 14, crc32(file.data));
    writeU32(view, 18, file.data.length);
    writeU32(view, 22, file.data.length);
    writeU16(view, 26, file.name.length);
    writeU16(view, 28, 0);
    header.set(file.name, 30);
    totalSize += header.length + file.data.length;
    return { header, data: file.data, name: file.name };
  });
  const centralParts = localParts.map((file, index) => {
    const offset = localParts.slice(0, index).reduce((sum, item) => sum + item.header.length + item.data.length, 0);
    const header = new Uint8Array(46 + file.name.length);
    const view = new DataView(header.buffer);
    writeU32(view, 0, 0x02014b50);
    writeU16(view, 4, 20);
    writeU16(view, 6, 20);
    writeU16(view, 8, 0x0800);
    writeU16(view, 10, 0);
    writeU16(view, 12, 0);
    writeU16(view, 14, 0x21);
    writeU32(view, 16, crc32(file.data));
    writeU32(view, 20, file.data.length);
    writeU32(view, 24, file.data.length);
    writeU16(view, 28, file.name.length);
    writeU16(view, 30, 0);
    writeU16(view, 32, 0);
    writeU16(view, 34, 0);
    writeU16(view, 36, 0);
    writeU32(view, 38, 0);
    writeU32(view, 42, offset);
    header.set(file.name, 46);
    return header;
  });
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  writeU32(endView, 0, 0x06054b50);
  writeU16(endView, 4, 0);
  writeU16(endView, 6, 0);
  writeU16(endView, 8, centralParts.length);
  writeU16(endView, 10, centralParts.length);
  writeU32(endView, 12, centralSize);
  writeU32(endView, 16, totalSize);
  writeU16(endView, 20, 0);
  const output = new Uint8Array(totalSize + centralSize + end.length);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part.header, cursor);
    cursor += part.header.length;
    output.set(part.data, cursor);
    cursor += part.data.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(end, cursor);
  return output;
}

export function buildXlsx(rows: CsvValue[][], sheetName = 'Sheet1'): Uint8Array {
  const safeSheetName = (sheetName.replace(/[\\/*?:[\]]/g, ' ').trim() || 'Sheet1').slice(0, 31);
  const files = [
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '</Types>'
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="' + xmlEscape(safeSheetName) + '" sheetId="1" r:id="rId1"/></sheets>' +
        '</workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '</Relationships>'
    },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml(rows) }
  ];
  return zipStore(files);
}

export type StyledXlsxCellStyle =
  | 'default'
  | 'title'
  | 'subtitle'
  | 'header'
  | 'section'
  | 'text'
  | 'money'
  | 'money3'
  | 'subtotal'
  | 'subtotalMoney'
  | 'subtotalMoney3'
  | 'total'
  | 'totalMoney'
  | 'totalMoney3';

export type StyledXlsxCell = {
  value: string | number | null;
  style?: StyledXlsxCellStyle;
};

export type StyledXlsxRow = {
  cells: StyledXlsxCell[];
  height?: number;
};

export type StyledXlsxOptions = {
  sheetName: string;
  columnWidths: number[];
  rows: StyledXlsxRow[];
  merges?: string[];
};

const STYLED_XLSX_STYLE_IDS: Record<StyledXlsxCellStyle, number> = {
  default: 0,
  title: 1,
  subtitle: 2,
  header: 3,
  section: 4,
  text: 5,
  money: 6,
  subtotal: 7,
  subtotalMoney: 8,
  total: 9,
  totalMoney: 10,
  money3: 11,
  subtotalMoney3: 12,
  totalMoney3: 13
};

const STYLED_XLSX_STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.000"/></numFmts>' +
  '<fonts count="6">' +
  '<font><sz val="10"/><color rgb="FF181C19"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="16"/><color rgb="FF181C19"/><name val="Calibri"/></font>' +
  '<font><sz val="9"/><color rgb="FF656B61"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="10"/><color rgb="FF181C19"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '</fonts>' +
  '<fills count="5">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF181C19"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF5F1E7"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFDC4B2B"/><bgColor indexed="64"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="2">' +
  '<border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left style="thin"><color rgb="FFD8D0C0"/></left><right style="thin"><color rgb="FFD8D0C0"/></right><top style="thin"><color rgb="FFD8D0C0"/></top><bottom style="thin"><color rgb="FFD8D0C0"/></bottom><diagonal/></border>' +
  '</borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="14">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="164" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="164" fontId="5" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
  '<xf numFmtId="165" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
  '<xf numFmtId="165" fontId="5" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

function styledSheetXml(options: StyledXlsxOptions): string {
  const maxCols = options.rows.reduce((max, row) => Math.max(max, row.cells.length), 1);
  const rowXml = options.rows
    .map((row, rowIndex) => {
      const cells = row.cells
        .map((cell, colIndex) => {
          const reference = colName(colIndex) + (rowIndex + 1);
          const styleId = STYLED_XLSX_STYLE_IDS[cell.style ?? 'default'];
          if (cell.value === null || cell.value === undefined || cell.value === '') {
            return '<c r="' + reference + '" s="' + styleId + '"/>';
          }
          if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return '<c r="' + reference + '" s="' + styleId + '"><v>' + cell.value + '</v></c>';
          }
          return (
            '<c r="' + reference + '" s="' + styleId + '" t="inlineStr"><is><t xml:space="preserve">' +
            xmlEscape(String(cell.value)) + '</t></is></c>'
          );
        })
        .join('');
      const height = row.height ? ' ht="' + row.height + '" customHeight="1"' : '';
      return '<row r="' + (rowIndex + 1) + '"' + height + '>' + cells + '</row>';
    })
    .join('');
  const cols = options.columnWidths.length
    ? '<cols>' +
      options.columnWidths
        .map((width, index) => '<col min="' + (index + 1) + '" max="' + (index + 1) + '" width="' + width + '" customWidth="1"/>')
        .join('') +
      '</cols>'
    : '';
  const merges = options.merges?.length
    ? '<mergeCells count="' + options.merges.length + '">' +
      options.merges.map((ref) => '<mergeCell ref="' + ref + '"/>').join('') +
      '</mergeCells>'
    : '';
  const dimension = 'A1:' + colName(maxCols - 1) + Math.max(options.rows.length, 1);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<dimension ref="' + dimension + '"/>' +
    '<sheetViews><sheetView workbookViewId="0"/></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="16"/>' +
    cols +
    '<sheetData>' + rowXml + '</sheetData>' +
    merges +
    '<pageSetup orientation="landscape" fitToWidth="1"/>' +
    '</worksheet>'
  );
}

export function buildStyledXlsx(options: StyledXlsxOptions): Uint8Array {
  const safeSheetName = (options.sheetName.replace(/[\\/*?:[\]]/g, ' ').trim() || 'Sheet1').slice(0, 31);
  const files = [
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>'
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="' + xmlEscape(safeSheetName) + '" sheetId="1" r:id="rId1"/></sheets>' +
        '</workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>'
    },
    { name: 'xl/styles.xml', content: STYLED_XLSX_STYLES_XML },
    { name: 'xl/worksheets/sheet1.xml', content: styledSheetXml(options) }
  ];
  return zipStore(files);
}

export function styledXlsxResponse(filename: string, options: StyledXlsxOptions): Response {
  const body = buildStyledXlsx(options);
  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="' + filename.replace(/[^A-Za-z0-9._-]/g, '_') + '"',
      'Cache-Control': 'no-store'
    }
  });
}

export function xlsxResponse(filename: string, rows: CsvValue[][], sheetName = 'Sheet1'): Response {
  const body = buildXlsx(rows, sheetName);
  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="' + filename.replace(/[^A-Za-z0-9._-]/g, '_') + '"',
      'Cache-Control': 'no-store'
    }
  });
}

function pdfEscape(text: string): string {
  let output = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 92 || code === 40 || code === 41) output += '\\' + text.charAt(index);
    else if (code < 32) output += ' ';
    else if (code > 126) output += '?';
    else output += text.charAt(index);
  }
  return output;
}

export function buildPdf(title: string, lines: string[]): Uint8Array {
  const linesPerPage = 48;
  const wrapped: string[] = [];
  for (const line of lines.length > 0 ? lines : ['']) {
    const clean = line.replace(/\t/g, '  ');
    if (clean.length <= 100) {
      wrapped.push(clean);
    } else {
      for (let offset = 0; offset < clean.length; offset += 100) {
        wrapped.push(clean.slice(offset, offset + 100));
      }
    }
  }
  const pages: string[][] = [];
  for (let index = 0; index < wrapped.length; index += linesPerPage) {
    pages.push(wrapped.slice(index, index + linesPerPage));
  }
  if (pages.length === 0) pages.push(['']);
  if (pages.length > 500) {
    throw new Error('The PDF export is too large for this record.');
  }

  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  const pageObjectIds = pages.map((_, index) => 4 + index * 2);
  objects.push('<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pageObjectIds.map((id) => id + ' 0 R').join(' ') + '] >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((pageLines, index) => {
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
        contentId + ' 0 R >>'
    );
    const header = 'GMMS - ' + title.slice(0, 90);
    const body = [
      'BT /F1 13 Tf 50 800 Td (' + pdfEscape(header) + ') Tj',
      '/F1 9 Tf 0 -16 Td 12 TL'
    ];
    for (const line of pageLines) {
      body.push('(' + pdfEscape(line) + ') Tj T*');
    }
    body.push('ET');
    const stream = body.join('\n');
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += (index + 1) + ' 0 obj\n' + body + '\nendobj\n';
  });
  const xrefOffset = pdf.length;
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let index = 1; index < offsets.length; index += 1) {
    pdf += String(offsets[index]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf +=
    'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' +
    xrefOffset + '\n%%EOF\n';
  const bytes = new Uint8Array(pdf.length);
  for (let index = 0; index < pdf.length; index += 1) bytes[index] = pdf.charCodeAt(index) & 0xff;
  return bytes;
}

export function pdfResponse(filename: string, title: string, lines: string[]): Response {
  const body = buildPdf(title, lines);
  return pdfResult(filename, body);
}

function pdfResult(filename: string, body: Uint8Array): Response {
  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="' + filename.replace(/[^A-Za-z0-9._-]/g, '_') + '"',
      'Cache-Control': 'no-store'
    }
  });
}

// ---------------------------------------------------------------------------
// Multi-column table PDF renderer (reports and exports)
// ---------------------------------------------------------------------------

export type PdfColumn = { header: string; width: number; align?: 'left' | 'right' };
export type PdfOrientation = 'portrait' | 'landscape';

export type PdfTableOptions = {
  title: string;
  subtitle?: string[];
  columns: PdfColumn[];
  rows: string[][];
  footer?: string[];
  orientation?: PdfOrientation;
  generatedAt?: Date;
};

const PDF_APPROX_CHAR_WIDTH = 0.52;

function pdfTextWidth(text: string, size: number): number {
  return text.length * size * PDF_APPROX_CHAR_WIDTH;
}

function pdfClip(text: string, width: number, size: number): string {
  if (pdfTextWidth(text, size) <= width) return text;
  let result = text;
  while (result.length > 1 && pdfTextWidth(result + '...', size) > width) {
    result = result.slice(0, -1);
  }
  return result + '...';
}

function pdfWrapCell(text: string, width: number, size: number): string[] {
  const maxChars = Math.max(1, Math.floor(width / (size * PDF_APPROX_CHAR_WIDTH)));
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = '';
  for (const rawWord of words) {
    let word = rawWord;
    while (word.length > maxChars) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, maxChars));
      word = word.slice(maxChars);
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= maxChars) line += ' ' + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 12);
}

function pdfText(x: number, y: number, size: number, text: string, bold = false): string {
  return (
    'BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf 1 0 0 1 ' +
    x.toFixed(2) + ' ' + y.toFixed(2) + ' Tm (' + pdfEscape(text) + ') Tj ET'
  );
}

function pdfRule(x1: number, y1: number, x2: number, y2: number, gray = 0.82): string {
  return gray + ' ' + gray + ' ' + gray + ' RG 0.6 w ' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' m ' + x2.toFixed(2) + ' ' + y2.toFixed(2) + ' l S';
}

function pdfFill(x: number, y: number, width: number, height: number, gray: number): string {
  return gray + ' ' + gray + ' ' + gray + ' rg ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' ' + width.toFixed(2) + ' ' + height.toFixed(2) + ' re f';
}

/**
 * Builds an A4 table PDF with a title, filter summary, repeated column header
 * and page footers. All drawing is hand-rolled (no PDF dependency) so it runs
 * inside the Cloudflare Workers CPU budget.
 */
export function buildTablePdf(options: PdfTableOptions): Uint8Array {
  const landscape = (options.orientation ?? 'landscape') === 'landscape';
  const pageWidth = landscape ? 842 : 595;
  const pageHeight = landscape ? 595 : 842;
  const margin = 34;
  const contentWidth = pageWidth - margin * 2;
  const bodySize = 7.6;
  const lineHeight = 9.4;
  const cellPadX = 3.5;
  const cellPadY = 3;
  const headerHeight = 15;
  const bottomLimit = margin + 26;

  const widthTotal = options.columns.reduce((total, column) => total + Math.max(column.width, 0.5), 0);
  const widths = options.columns.map((column) => (Math.max(column.width, 0.5) / widthTotal) * contentWidth);
  const offsets: number[] = [];
  let cursor = margin;
  for (const width of widths) {
    offsets.push(cursor);
    cursor += width;
  }

  const pages: string[][] = [];
  let current: string[] = [];
  let y = pageHeight - margin;

  const startPage = (first: boolean) => {
    current = [];
    y = pageHeight - margin;
    if (first) {
      current.push(pdfText(margin, y - 4, 15, pdfClip(options.title, contentWidth, 15), true));
      y -= 22;
      for (const line of options.subtitle ?? []) {
        current.push(pdfText(margin, y - 2, 8.2, pdfClip(line, contentWidth, 8.2)));
        y -= 11.5;
      }
      const stamp = 'Generated ' + (options.generatedAt ?? new Date()).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      current.push(pdfText(margin, y - 2, 7.6, stamp));
      y -= 14;
    } else {
      current.push(pdfText(margin, y - 4, 10.5, pdfClip(options.title + ' (continued)', contentWidth, 10.5), true));
      y -= 18;
    }
    return y;
  };

  const drawHeader = () => {
    current.push(pdfFill(margin, y - headerHeight, contentWidth, headerHeight, 0.92));
    for (let index = 0; index < options.columns.length; index += 1) {
      const column = options.columns[index];
      const alignRight = column.align === 'right';
      const text = pdfClip(column.header, widths[index] - cellPadX * 2, 7.6);
      const textX = alignRight
        ? offsets[index] + widths[index] - cellPadX - pdfTextWidth(text, 7.6)
        : offsets[index] + cellPadX;
      current.push(pdfText(textX, y - headerHeight + 4.6, 7.6, text, true));
    }
    current.push(pdfRule(margin, y, margin + contentWidth, y, 0.7));
    current.push(pdfRule(margin, y - headerHeight, margin + contentWidth, y - headerHeight, 0.7));
    y -= headerHeight;
  };

  startPage(true);
  drawHeader();

  const pushRow = (row: string[]) => {
    const cells = options.columns.map((_, index) => pdfWrapCell(String(row[index] ?? ''), widths[index] - cellPadX * 2, bodySize));
    const lines = Math.max(1, ...cells.map((cell) => cell.length));
    const rowHeight = lines * lineHeight + cellPadY * 2;
    if (y - rowHeight < bottomLimit) {
      current.push(pdfRule(margin, bottomLimit - 8, margin + contentWidth, bottomLimit - 8, 0.7));
      pages.push(current);
      startPage(false);
      drawHeader();
    }
    for (let index = 0; index < cells.length; index += 1) {
      const column = options.columns[index];
      const alignRight = column.align === 'right';
      cells[index].forEach((line, lineIndex) => {
        const textX = alignRight
          ? offsets[index] + widths[index] - cellPadX - pdfTextWidth(line, bodySize)
          : offsets[index] + cellPadX;
        current.push(pdfText(textX, y - cellPadY - 6.4 - lineIndex * lineHeight, bodySize, line));
      });
    }
    y -= rowHeight;
    current.push(pdfRule(margin, y, margin + contentWidth, y));
  };

  if (options.rows.length === 0) {
    y -= 18;
    current.push(pdfText(margin + 2, y, 8.6, 'No records match the selected filters.'));
    y -= 10;
  }
  for (const row of options.rows) pushRow(row);

  const footerLines = options.footer ?? [];
  if (footerLines.length > 0) {
    y -= 6;
    for (const line of footerLines) {
      if (y - 12 < bottomLimit) {
        pages.push(current);
        startPage(false);
      }
      current.push(pdfText(margin, y, 7.8, pdfClip(line, contentWidth, 7.8), true));
      y -= 11.5;
    }
  }
  pages.push(current);

  if (pages.length > 400) {
    throw new Error('The PDF export is too large for this report. Narrow the filters and try again.');
  }

  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageObjectIds: number[] = [];
  pages.forEach((ops, index) => {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    pageObjectIds.push(pageId);
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageWidth + ' ' + pageHeight +
        '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentId + ' 0 R >>'
    );
    const pageOps = ops.slice();
    pageOps.push(pdfRule(margin, margin + 14, margin + contentWidth, margin + 14, 0.85));
    pageOps.push(
      pdfText(
        margin,
        margin + 4,
        7.2,
        (options.subtitle?.[0] ?? options.title).slice(0, 110)
      )
    );
    const pageLabel = 'Page ' + (index + 1) + ' of ' + pages.length;
    pageOps.push(
      pdfText(margin + contentWidth - pdfTextWidth(pageLabel, 7.2), margin + 4, 7.2, pageLabel)
    );
    const stream = pageOps.join('\n');
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  });
  objects[1] = '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pageObjectIds.map((id) => id + ' 0 R').join(' ') + '] >>';

  return pdfSerialize(objects);
}

function pdfSerialize(objects: string[]): Uint8Array {
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += (index + 1) + ' 0 obj\n' + body + '\nendobj\n';
  });
  const xrefOffset = pdf.length;
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let index = 1; index < offsets.length; index += 1) {
    pdf += String(offsets[index]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf +=
    'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' +
    xrefOffset + '\n%%EOF\n';
  const bytes = new Uint8Array(pdf.length);
  for (let index = 0; index < pdf.length; index += 1) bytes[index] = pdf.charCodeAt(index) & 0xff;
  return bytes;
}

export function pdfTableResponse(filename: string, options: PdfTableOptions): Response {
  return pdfResult(filename, buildTablePdf(options));
}

export function htmlResponse(title: string, body: string): Response {
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"/>' +
      '<meta name="viewport" content="width=device-width, initial-scale=1"/>' +
      '<title>' + xmlEscape(title) + '</title>' +
      '<style>body{font-family:Arial,Helvetica,sans-serif;margin:32px;color:#1f2933;line-height:1.45}' +
      'h1{font-size:22px;margin:0 0 6px}h2{font-size:16px;margin:24px 0 8px}' +
      'table{border-collapse:collapse;width:100%;margin:12px 0;font-size:12px}' +
      'th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;vertical-align:top}' +
      'th{background:#f1f5f9}.meta{color:#64748b;font-size:12px}' +
      '@media print{body{margin:12mm}}</style></head><body>' +
      body + '</body></html>',
    {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    }
  );
}

export { xmlEscape };

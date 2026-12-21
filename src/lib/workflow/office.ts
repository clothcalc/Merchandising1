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
  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="' + filename.replace(/[^A-Za-z0-9._-]/g, '_') + '"',
      'Cache-Control': 'no-store'
    }
  });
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

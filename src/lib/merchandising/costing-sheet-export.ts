import type { PdfTableOptions, StyledXlsxOptions, StyledXlsxRow } from '../workflow/office';
import {
  formatCompact,
  formatFixed,
  type CostingComputation,
  type CostingSheetState
} from './costing-sheet';

function metaParts(sheet: CostingSheetState): string[] {
  const { meta } = sheet;
  const parts: string[] = [];
  if (meta.styleName.trim()) parts.push('Style: ' + meta.styleName.trim());
  if (meta.styleNo.trim()) parts.push('Style no: ' + meta.styleNo.trim());
  if (meta.buyerName.trim()) parts.push('Buyer: ' + meta.buyerName.trim());
  if (meta.orderQty > 0) parts.push('Order qty: ' + formatCompact(meta.orderQty) + ' pcs');
  parts.push('Currency: ' + (meta.currency || 'USD'));
  if (meta.date.trim()) parts.push('Date: ' + meta.date.trim());
  if (meta.merchandiser.trim()) parts.push('Merchandiser: ' + meta.merchandiser.trim());
  return parts;
}

function safeStem(sheet: CostingSheetState): string {
  const candidate = (sheet.meta.styleNo || sheet.meta.styleName || 'costing').trim().toLowerCase();
  const slug = candidate.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'costing';
  return 'gmms-fob-costing-' + slug + '-' + new Date().toISOString().slice(0, 10);
}

export function costingExportFilename(sheet: CostingSheetState, format: 'xlsx' | 'pdf'): string {
  return safeStem(sheet) + '.' + format;
}

/**
 * Builds the styled workbook layout used by the Excel export so the live
 * on-screen table and the downloaded sheet share the same row structure.
 */
export function buildCostingXlsxOptions(
  sheet: CostingSheetState,
  computation: CostingComputation
): StyledXlsxOptions {
  const rows: StyledXlsxRow[] = [];
  const merges: string[] = [];
  let rowNumber = 0;

  const push = (cells: StyledXlsxRow['cells'], height?: number, merge?: string) => {
    rowNumber += 1;
    rows.push({ cells, height });
    if (merge) merges.push(merge.replace(/\{r\}/g, String(rowNumber)));
  };

  const title = 'FOB COSTING SHEET - ' + (sheet.meta.styleName.trim() || 'Untitled style');
  push([{ value: title, style: 'title' }], 26, 'A{r}:F{r}');

  const meta = metaParts(sheet).join(' | ');
  push([{ value: meta, style: 'subtitle' }], 18, 'A{r}:F{r}');

  if (sheet.meta.notes.trim()) {
    push([{ value: 'Notes: ' + sheet.meta.notes.trim(), style: 'subtitle' }], 18, 'A{r}:F{r}');
  }

  push(
    [
      { value: 'Cost Component', style: 'header' },
      { value: 'Consumption or Basis', style: 'header' },
      { value: 'Wastage %', style: 'header' },
      { value: 'Unit Price', style: 'header' },
      { value: 'Cost per Dozen', style: 'header' },
      { value: 'Cost per Piece', style: 'header' }
    ],
    22
  );

  for (const section of computation.sections) {
    push([{ value: section.title, style: 'section' }], 20, 'A{r}:F{r}');
    if (section.lines.length === 0) {
      push(
        [
          { value: 'No items', style: 'text' },
          { value: '', style: 'text' },
          { value: '', style: 'text' },
          { value: '', style: 'text' },
          { value: null, style: 'money' },
          { value: null, style: 'money3' }
        ],
        17
      );
    }
    for (const line of section.lines) {
      push(
        [
          { value: line.name, style: 'text' },
          { value: line.consumptionText, style: 'text' },
          { value: line.wastageText, style: 'text' },
          { value: line.unitPriceText, style: 'text' },
          { value: line.costDozen, style: 'money' },
          { value: line.costPc, style: 'money3' }
        ],
        17
      );
    }
    const subtotalLabel =
      section.key === 'commercial'
        ? 'Sub-Total: Commercial, Testing & Margin'
        : 'Sub-Total: ' + section.title.replace(/^[A-E]\.\s*/, '');
    push(
      [
        { value: subtotalLabel, style: 'subtotal' },
        { value: '', style: 'subtotal' },
        { value: '', style: 'subtotal' },
        { value: '', style: 'subtotal' },
        { value: section.subtotalDozen, style: 'subtotalMoney' },
        { value: section.subtotalPc, style: 'subtotalMoney3' }
      ],
      19,
      'A{r}:D{r}'
    );
  }

  push(
    [
      { value: 'TOTAL FOB PRICE', style: 'total' },
      { value: '', style: 'total' },
      { value: '', style: 'total' },
      { value: '', style: 'total' },
      { value: computation.totalFobDozen, style: 'totalMoney' },
      { value: computation.totalFobPc, style: 'totalMoney3' }
    ],
    23,
    'A{r}:D{r}'
  );

  if (computation.orderQty > 0) {
    push(
      [
        {
          value:
            'Order value: ' +
            computation.currency +
            ' ' +
            formatFixed(computation.totalOrderValue, 2) +
            ' for ' +
            formatCompact(computation.orderQty) +
            ' pcs at ' +
            computation.currency +
            ' ' +
            formatFixed(computation.totalFobPc, 3) +
            ' / pc',
          style: 'subtitle'
        }
      ],
      18,
      'A{r}:F{r}'
    );
  }

  return {
    sheetName: 'FOB Costing',
    columnWidths: [44, 26, 18, 17, 16, 16],
    rows,
    merges
  };
}

export function buildCostingPdfOptions(
  sheet: CostingSheetState,
  computation: CostingComputation
): PdfTableOptions {
  const rows: string[][] = [];
  for (const section of computation.sections) {
    rows.push([section.title, '', '', '', '', '']);
    if (section.lines.length === 0) {
      rows.push(['No items', '', '', '', '', '']);
    }
    for (const line of section.lines) {
      rows.push([
        line.name,
        line.consumptionText,
        line.wastageText,
        line.unitPriceText,
        formatFixed(line.costDozen, 2),
        formatFixed(line.costPc, 3)
      ]);
    }
    const subtotalLabel =
      section.key === 'commercial'
        ? 'Sub-Total: Commercial, Testing & Margin'
        : 'Sub-Total: ' + section.title.replace(/^[A-E]\.\s*/, '');
    rows.push([
      subtotalLabel,
      '',
      '',
      '',
      formatFixed(section.subtotalDozen, 2),
      formatFixed(section.subtotalPc, 3)
    ]);
  }
  rows.push([
    'TOTAL FOB PRICE',
    '',
    '',
    '',
    formatFixed(computation.totalFobDozen, 2),
    formatFixed(computation.totalFobPc, 3)
  ]);

  const footer: string[] = [
    'Total FOB: ' +
      computation.currency +
      ' ' +
      formatFixed(computation.totalFobDozen, 2) +
      ' / dozen  |  ' +
      computation.currency +
      ' ' +
      formatFixed(computation.totalFobPc, 3) +
      ' / piece'
  ];
  if (computation.orderQty > 0) {
    footer.push(
      'Order value: ' +
        computation.currency +
        ' ' +
        formatFixed(computation.totalOrderValue, 2) +
        ' for ' +
        formatCompact(computation.orderQty) +
        ' pcs'
    );
  }
  if (sheet.meta.notes.trim()) footer.push('Notes: ' + sheet.meta.notes.trim());
  footer.push('Generated by GMMS');

  return {
    title: 'FOB Costing Sheet - ' + (sheet.meta.styleName.trim() || 'Untitled style'),
    subtitle: metaParts(sheet),
    columns: [
      { header: 'Cost Component', width: 2.7 },
      { header: 'Consumption or Basis', width: 1.75 },
      { header: 'Wastage %', width: 1.15, align: 'right' },
      { header: 'Unit Price', width: 1.35, align: 'right' },
      { header: 'Cost per Dozen', width: 1.25, align: 'right' },
      { header: 'Cost per Piece', width: 1.25, align: 'right' }
    ],
    rows,
    footer,
    orientation: 'landscape',
    generatedAt: new Date()
  };
}

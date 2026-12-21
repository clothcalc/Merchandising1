import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { csvResponse, type CsvValue } from '@/lib/csv';
import { formatAmount } from '@/lib/workflow/shared';
import { getCostingSheet, listCostingSheets } from '@/lib/workflow/costing';
import { pdfResponse, xlsxResponse } from '@/lib/workflow/office';

export const dynamic = 'force-dynamic';

function iso(value: Date | string | null | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const { workspaceId } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    await requireWorkspaceAccess(session.userId, workspaceId, {
      permission: 'costing.export',
      feature: 'module.costing',
      mode: 'read'
    });
    const url = new URL(request.url);
    const sheetId = url.searchParams.get('sheetId');
    const versionId = url.searchParams.get('versionId');
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    const date = new Date().toISOString().slice(0, 10);

    if (sheetId) {
      const sheet = await getCostingSheet(session.userId, workspaceId, sheetId);
      const version = versionId
        ? sheet.versions.find((item) => item.id === versionId)
        : sheet.versions.find((item) => item.versionNo === sheet.currentVersionNo) ?? sheet.versions[0];
      if (!version) return new Response('Costing version not found.', { status: 404 });
      const rows: CsvValue[][] = [
        ['Field', 'Value'],
        ['Costing sheet', sheet.title],
        ['Inquiry', sheet.inquiry.reference],
        ['Buyer', sheet.inquiry.buyer.name],
        ['Style number', sheet.inquiry.styleNo],
        ['Description', sheet.inquiry.description],
        ['Product category', sheet.inquiry.category?.name ?? 'General'],
        ['Costing template', sheet.template?.name ?? 'Copied lines'],
        ['Version', 'v' + version.versionNo],
        ['Status', version.status],
        ['Currency', version.currency],
        ['Quantity', version.quantity?.toString() ?? ''],
        ['Buyer target price', formatAmount(version.buyerTargetPrice)],
        ['Factory target price', formatAmount(version.factoryTargetPrice)],
        [],
        ['Category', 'Label', 'Consumption', 'Unit', 'Unit cost', 'Amount', 'Included', 'Notes'],
        ...version.lines.map((line): CsvValue[] => [
          line.category,
          line.label,
          formatAmount(line.consumption),
          line.unit ?? '',
          formatAmount(line.unitCost),
          formatAmount(line.amount),
          line.isIncluded ? 'Yes' : 'No',
          line.notes ?? ''
        ]),
        [],
        ['Subtotal', formatAmount(version.subtotal)],
        ['Service charge', formatAmount(version.serviceCharge)],
        ['Profit margin %', formatAmount(version.profitMarginPercent)],
        ['Commission %', formatAmount(version.commissionPercent)],
        ['Final FOB', formatAmount(version.finalFob)],
        ['Approved at', iso(version.approvedAt)],
        ['Decision note', version.decisionNote ?? ''],
        ['Remarks', version.remarks ?? '']
      ];
      const stem = 'gmms-costing-' + sheet.inquiry.reference.replace(/[^A-Za-z0-9_-]/g, '_') + '-v' + version.versionNo;
      if (format === 'pdf') {
        const lines: string[] = [
          'Costing sheet: ' + sheet.title,
          'Inquiry: ' + sheet.inquiry.reference + ' | Buyer: ' + sheet.inquiry.buyer.name,
          'Style: ' + sheet.inquiry.styleNo + ' | Category: ' + (sheet.inquiry.category?.name ?? 'General'),
          'Version v' + version.versionNo + ' | Status: ' + version.status + ' | Currency: ' + version.currency + ' | Qty: ' + (version.quantity?.toString() ?? '-'),
          'Buyer target: ' + formatAmount(version.buyerTargetPrice) + ' | Factory target: ' + formatAmount(version.factoryTargetPrice),
          '--------------------------------------------------------------------------',
          'Category / Label / Consumption / Unit / Unit cost / Amount / Included'
        ];
        for (const line of version.lines) {
          lines.push(
            line.category + ' | ' + line.label + ' | ' + formatAmount(line.consumption) + ' | ' +
              (line.unit ?? '-') + ' | ' + formatAmount(line.unitCost) + ' | ' + formatAmount(line.amount) +
              ' | ' + (line.isIncluded ? 'Yes' : 'No')
          );
        }
        lines.push('--------------------------------------------------------------------------');
        lines.push('Subtotal: ' + formatAmount(version.subtotal));
        lines.push('Service charge: ' + formatAmount(version.serviceCharge) + ' | Margin %: ' + formatAmount(version.profitMarginPercent) + ' | Commission %: ' + formatAmount(version.commissionPercent));
        lines.push('FINAL FOB: ' + formatAmount(version.finalFob) + ' ' + version.currency);
        if (version.approvedAt) lines.push('Approved at: ' + iso(version.approvedAt));
        if (version.decisionNote) lines.push('Decision note: ' + version.decisionNote);
        if (version.remarks) lines.push('Remarks: ' + version.remarks);
        return pdfResponse(stem + '.pdf', 'Costing v' + version.versionNo + ' - ' + sheet.inquiry.reference, lines);
      }
      if (format === 'xlsx') return xlsxResponse(stem + '.xlsx', rows, 'Costing v' + version.versionNo);
      return csvResponse(stem + '.csv', rows);
    }

    const sheets = await listCostingSheets(session.userId, workspaceId);
    const rows: CsvValue[][] = [
      ['Sheet', 'Inquiry', 'Buyer', 'Style number', 'Template', 'Currency', 'Current version', 'Final FOB (current)', 'Status (current)', 'Updated at']
    ];
    for (const sheet of sheets) {
      const current = sheet.versions.find((version) => version.versionNo === sheet.currentVersionNo) ?? sheet.versions[0];
      rows.push([
        sheet.title,
        sheet.inquiry.reference,
        sheet.inquiry.buyer.name,
        sheet.inquiry.styleNo,
        sheet.template?.name ?? 'Copied lines',
        current?.currency ?? '',
        current ? 'v' + current.versionNo : '',
        current ? formatAmount(current.finalFob) : '',
        current?.status ?? '',
        sheet.updatedAt
      ]);
    }
    if (format === 'xlsx') return xlsxResponse('gmms-costing-sheets-' + date + '.xlsx', rows, 'Costing sheets');
    return csvResponse('gmms-costing-sheets-' + date + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Costing export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { csvResponse, type CsvValue } from '@/lib/csv';
import { formatAmount } from '@/lib/workflow/shared';
import { listQuotations } from '@/lib/workflow/quotations';
import { pdfResponse, xlsxResponse } from '@/lib/workflow/office';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const { workspaceId } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    await requireWorkspaceAccess(session.userId, workspaceId, {
      permission: 'quotation.export',
      feature: 'module.quotation',
      mode: 'read'
    });
    const url = new URL(request.url);
    const search = url.searchParams.get('search') ?? '';
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    const rows: CsvValue[][] = [
      ['Reference', 'Inquiry', 'Buyer', 'Style number', 'Version', 'Quantity', 'Unit price', 'Currency', 'Validity date', 'Status', 'Approved at', 'Updated at']
    ];
    for (let page = 1; page <= 1000; page += 1) {
      const result = await listQuotations(session.userId, workspaceId, { search, page, pageSize: 100 });
      for (const item of result.items) {
        const version = item.versions[0];
        rows.push([
          item.reference,
          item.inquiry.reference,
          item.buyer.name,
          item.inquiry.styleNo,
          version ? 'v' + version.versionNo : '',
          version?.quantity?.toString() ?? '',
          version ? formatAmount(version.unitPrice) : '',
          version?.currency ?? '',
          version?.validityDate ? version.validityDate.toISOString().slice(0, 10) : '',
          version?.status ?? '',
          version?.approvedAt ? version.approvedAt.toISOString().slice(0, 10) : '',
          item.updatedAt
        ]);
      }
      if (page * result.pageSize >= result.total || result.items.length === 0) break;
    }
    const date = new Date().toISOString().slice(0, 10);
    if (format === 'xlsx') return xlsxResponse('gmms-quotations-' + date + '.xlsx', rows, 'Quotations');
    if (format === 'pdf') {
      const lines = rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join(' | '));
      return pdfResponse('gmms-quotations-' + date + '.pdf', 'Quotations', lines);
    }
    return csvResponse('gmms-quotations-' + date + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Quotation export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

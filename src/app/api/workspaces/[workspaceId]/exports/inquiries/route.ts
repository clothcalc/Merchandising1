import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { csvResponse, type CsvValue } from '@/lib/csv';
import { xlsxResponse } from '@/lib/workflow/office';
import { listInquiries } from '@/lib/workflow/inquiries';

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
      permission: 'inquiry.export',
      feature: 'module.inquiry',
      mode: 'read'
    });
    const url = new URL(request.url);
    const search = url.searchParams.get('search') ?? '';
    const status = url.searchParams.get('status') ?? 'ALL';
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    const rows: CsvValue[][] = [
      ['Reference', 'Buyer code', 'Buyer', 'Style number', 'Description', 'Category', 'Quantity', 'Target FOB', 'Currency', 'Target delivery', 'Status', 'Priority', 'Created at', 'Updated at']
    ];
    for (let page = 1; page <= 1000; page += 1) {
      const result = await listInquiries(session.userId, workspaceId, { search, status, page, pageSize: 100 });
      for (const item of result.items) {
        rows.push([
          item.reference,
          item.buyer.code,
          item.buyer.name,
          item.styleNo,
          item.description,
          item.category?.name ?? '',
          item.quantity.toString(),
          item.targetFob?.toString() ?? '',
          item.currency,
          item.targetDeliveryDate,
          item.status,
          item.priority,
          item.createdAt,
          item.updatedAt
        ]);
      }
      if (page * result.pageSize >= result.total || result.items.length === 0) break;
    }
    const date = new Date().toISOString().slice(0, 10);
    if (format === 'xlsx') return xlsxResponse('gmms-inquiries-' + date + '.xlsx', rows, 'Inquiries');
    return csvResponse('gmms-inquiries-' + date + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Inquiry export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

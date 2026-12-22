import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { csvResponse, type CsvValue } from '@/lib/csv';
import { pdfResponse, xlsxResponse } from '@/lib/workflow/office';
import { listSamples } from '@/lib/workflow/samples';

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
      permission: 'sample.export',
      feature: 'module.samples',
      mode: 'read'
    });
    const url = new URL(request.url);
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    const rows: CsvValue[][] = [
      ['Sample number', 'Title', 'Order', 'Buyer', 'Production order', 'Category', 'Status', 'Due state', 'Due date', 'Overdue days', 'Revision', 'Approval', 'Approval status']
    ];
    const list = await listSamples(session.userId, workspaceId, {
      search: url.searchParams.get('search') ?? null,
      category: url.searchParams.get('category') ?? null,
      status: url.searchParams.get('status') ?? null,
      limit: 1000
    });
    for (const item of list.items) {
      rows.push([
        item.sampleNo,
        item.title,
        item.order.orderNo,
        item.order.buyer.name,
        item.productionOrder?.productionOrderNo ?? '',
        item.category,
        item.status,
        item.derivedStatus,
        item.latestRevision?.dueDate ? item.latestRevision.dueDate.toISOString().slice(0, 10) : '',
        item.overdueDays,
        item.currentRevisionNo,
        item.latestRevision?.approvalRequest?.approvalNo ?? '',
        item.latestRevision?.approvalRequest?.status ?? ''
      ]);
    }
    const date = new Date().toISOString().slice(0, 10);
    if (format === 'xlsx') return xlsxResponse('gmms-samples-' + date + '.xlsx', rows, 'Samples');
    if (format === 'pdf') {
      const lines = rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join(' | '));
      return pdfResponse('gmms-samples-' + date + '.pdf', 'Samples', lines);
    }
    return csvResponse('gmms-samples-' + date + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Sample export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { csvResponse, type CsvValue } from '@/lib/csv';
import { pdfResponse, xlsxResponse } from '@/lib/workflow/office';
import { listApprovalRequests } from '@/lib/workflow/approvals';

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
      permission: 'approval.export',
      mode: 'read'
    });
    const url = new URL(request.url);
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    const rows: CsvValue[][] = [
      ['Approval number', 'Title', 'Type', 'Status', 'Order', 'Buyer', 'Production order', 'Factory', 'Deadline', 'Overdue days', 'Buyer comments', 'Rejection reason']
    ];
    for (let page = 1; page <= 50; page += 1) {
      const list = await listApprovalRequests(session.userId, workspaceId, {
        search: url.searchParams.get('search') ?? null,
        status: url.searchParams.get('status') ?? null,
        type: url.searchParams.get('type') ?? null,
        page,
        pageSize: 100
      });
      for (const item of list.items) {
        rows.push([
          item.approvalNo,
          item.title,
          item.type,
          item.status,
          item.order.orderNo,
          item.order.buyer.name,
          item.productionOrder?.productionOrderNo ?? '',
          item.productionOrder?.factory.name ?? '',
          item.deadlineString ?? '',
          item.timeline.overdueDays,
          item.buyerComments ?? '',
          item.rejectionReason ?? ''
        ]);
      }
      if (page * list.pageSize >= list.total || list.items.length === 0) break;
    }
    const date = new Date().toISOString().slice(0, 10);
    if (format === 'xlsx') return xlsxResponse('gmms-approvals-' + date + '.xlsx', rows, 'Approvals');
    if (format === 'pdf') {
      const lines = rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join(' | '));
      return pdfResponse('gmms-approvals-' + date + '.pdf', 'Buyer approvals', lines);
    }
    return csvResponse('gmms-approvals-' + date + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Approval export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

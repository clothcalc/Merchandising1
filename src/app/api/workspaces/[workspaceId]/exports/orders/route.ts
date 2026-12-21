import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { csvResponse, type CsvValue } from '@/lib/csv';
import { formatAmount } from '@/lib/workflow/shared';
import { listOrders } from '@/lib/workflow/orders';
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
      permission: 'order.export',
      feature: 'module.orders',
      mode: 'read'
    });
    const url = new URL(request.url);
    const search = url.searchParams.get('search') ?? '';
    const status = url.searchParams.get('status') ?? 'ALL';
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    const rows: CsvValue[][] = [
      ['Order number', 'Buyer', 'Buyer PO', 'Style number', 'Category', 'Quantity', 'Unit price', 'Order value', 'Currency', 'Delivery date', 'Shipment date', 'Status', 'Production orders', 'Updated at']
    ];
    for (let page = 1; page <= 1000; page += 1) {
      const result = await listOrders(session.userId, workspaceId, { search, status, page, pageSize: 100 });
      for (const item of result.items) {
        rows.push([
          item.orderNo,
          item.buyer.name,
          item.buyerPoNo ?? '',
          item.styleNo ?? '',
          item.category?.name ?? '',
          item.quantity.toString(),
          formatAmount(item.unitPrice),
          formatAmount(item.orderValue),
          item.currency,
          item.deliveryDate ? item.deliveryDate.toISOString().slice(0, 10) : '',
          item.shipmentDate ? item.shipmentDate.toISOString().slice(0, 10) : '',
          item.status,
          item.productionOrders.map((productionOrder) => productionOrder.productionOrderNo).join('; '),
          item.updatedAt
        ]);
      }
      if (page * result.pageSize >= result.total || result.items.length === 0) break;
    }
    const date = new Date().toISOString().slice(0, 10);
    if (format === 'xlsx') return xlsxResponse('gmms-orders-' + date + '.xlsx', rows, 'Orders');
    if (format === 'pdf') {
      const lines = rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join(' | '));
      return pdfResponse('gmms-orders-' + date + '.pdf', 'Orders', lines);
    }
    return csvResponse('gmms-orders-' + date + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Order export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

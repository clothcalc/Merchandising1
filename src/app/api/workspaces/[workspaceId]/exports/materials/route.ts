import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { csvResponse, type CsvValue } from '@/lib/csv';
import { pdfResponse, xlsxResponse } from '@/lib/workflow/office';
import { listFabricBookings, listLabDips, listTrimBookings } from '@/lib/workflow/materials';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const { workspaceId } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    const url = new URL(request.url);
    const type = (url.searchParams.get('type') ?? 'fabric').toLowerCase().replace(/-/g, '_');
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    const date = new Date().toISOString().slice(0, 10);
    let rows: CsvValue[][];
    let title: string;
    let filename: string;
    if (type === 'trims' || type === 'trim') {
      await requireWorkspaceAccess(session.userId, workspaceId, {
        permission: 'trim_booking.export',
        feature: 'module.materials',
        mode: 'read'
      });
      title = 'Trims';
      filename = 'gmms-trims-' + date;
      rows = [
        ['Trim booking', 'Item', 'Category', 'Order', 'Buyer', 'Production order', 'Factory', 'Supplier', 'Required', 'Unit', 'Received', 'Accepted', 'Rejected', 'Shortage', 'Status', 'Required in-house', 'In-house']
      ];
      const list = await listTrimBookings(session.userId, workspaceId, {
        search: url.searchParams.get('search') ?? null,
        status: url.searchParams.get('status') ?? null,
        limit: 1000
      });
      for (const item of list.items) {
        rows.push([
          item.trimBookingNo,
          item.itemName,
          item.trimCategory,
          item.order.orderNo,
          item.order.buyer.name,
          item.productionOrder.productionOrderNo,
          item.productionOrder.factory.name,
          item.supplier?.name ?? '',
          item.reconciliation.requiredQuantity,
          item.unit,
          item.reconciliation.totalReceived,
          item.reconciliation.totalAccepted,
          item.reconciliation.totalRejected,
          item.reconciliation.shortageQuantity,
          item.derivedStatus,
          item.requiredInHouseDate ? item.requiredInHouseDate.toISOString().slice(0, 10) : '',
          item.inHouseDate ? item.inHouseDate.toISOString().slice(0, 10) : ''
        ]);
      }
    } else if (type === 'lab_dips' || type === 'lab_dip') {
      await requireWorkspaceAccess(session.userId, workspaceId, {
        permission: 'lab_dip.export',
        feature: 'module.materials',
        mode: 'read'
      });
      title = 'Lab dips';
      filename = 'gmms-lab-dips-' + date;
      rows = [
        ['Lab dip', 'Color', 'Color code', 'Order', 'Buyer', 'Production order', 'Factory', 'Fabric booking', 'Supplier', 'Rounds', 'Status', 'Target date', 'Deadline']
      ];
      const list = await listLabDips(session.userId, workspaceId, {
        search: url.searchParams.get('search') ?? null,
        status: url.searchParams.get('status') ?? null,
        limit: 1000
      });
      for (const item of list.items) {
        rows.push([
          item.labDipNo,
          item.colorName,
          item.colorCode ?? '',
          item.order.orderNo,
          item.order.buyer.name,
          item.productionOrder?.productionOrderNo ?? '',
          item.productionOrder?.factory.name ?? '',
          item.fabricBooking?.fabricBookingNo ?? '',
          item.supplier?.name ?? '',
          item.currentRoundNo,
          item.status,
          item.targetDate ? item.targetDate.toISOString().slice(0, 10) : '',
          item.deadlineString ?? ''
        ]);
      }
    } else {
      await requireWorkspaceAccess(session.userId, workspaceId, {
        permission: 'fabric_booking.export',
        feature: 'module.materials',
        mode: 'read'
      });
      title = 'Fabric bookings';
      filename = 'gmms-fabric-' + date;
      rows = [
        ['Fabric booking', 'Fabric', 'Composition', 'Construction', 'GSM', 'Color', 'Order', 'Buyer', 'Production order', 'Factory', 'Supplier', 'Required', 'Unit', 'Received', 'Accepted', 'Rejected', 'Shortage', 'Status', 'In-house due', 'In-house']
      ];
      const list = await listFabricBookings(session.userId, workspaceId, {
        search: url.searchParams.get('search') ?? null,
        status: url.searchParams.get('status') ?? null,
        limit: 1000
      });
      for (const item of list.items) {
        rows.push([
          item.fabricBookingNo,
          item.fabricName,
          item.composition ?? '',
          item.construction ?? '',
          item.gsm ? Number(item.gsm) : '',
          item.color ?? '',
          item.order.orderNo,
          item.order.buyer.name,
          item.productionOrder.productionOrderNo,
          item.productionOrder.factory.name,
          item.supplier?.name ?? '',
          item.reconciliation.requiredQuantity,
          item.unit,
          item.reconciliation.totalReceived,
          item.reconciliation.totalAccepted,
          item.reconciliation.totalRejected,
          item.reconciliation.shortageQuantity,
          item.derivedStatus,
          item.requiredInHouseDate ? item.requiredInHouseDate.toISOString().slice(0, 10) : '',
          item.inHouseDate ? item.inHouseDate.toISOString().slice(0, 10) : ''
        ]);
      }
    }
    if (format === 'xlsx') return xlsxResponse(filename + '.xlsx', rows, title);
    if (format === 'pdf') {
      const lines = rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join(' | '));
      return pdfResponse(filename + '.pdf', title, lines);
    }
    return csvResponse(filename + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Materials export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

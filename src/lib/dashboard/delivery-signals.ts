import type { WorkspaceAccess } from '../auth/access';
import { withTenant } from '../prisma';
import { dateOnlyString, todayInTimeZone } from '../workflow/tna-calc';
import { asDate, asNumber, runSqlBatch, sqlDate, type SqlStatement } from '../db/sql-batch';

/**
 * Delivery and risk signals shown on the dashboard. These use the same
 * definitions as the Phase 7 delivery reports ("on-time" compares the
 * contractual delivery date with the first confirmed shipment date) so the
 * dashboard, the reports page and the exports can never disagree.
 */

const OPEN_ORDER_STATUSES = ['CONFIRMED', 'ON_HOLD', 'IN_PRODUCTION', 'READY_TO_SHIP', 'PARTIALLY_SHIPPED'];
const CLOSED_ACTIVITY_STATUSES = ['COMPLETED', 'SKIPPED'];
const PENDING_APPROVAL_STATUSES = ['PENDING', 'DRAFT_REQUEST'];
const ON_TIME_WINDOW_DAYS = 90;

export type DeliverySignalOrder = {
  orderId: string;
  orderNo: string;
  buyerName: string;
  dueDate: string | null;
  shippedDate: string | null;
  overdueDays: number;
  orderedQuantity: number;
  shippedQuantity: number;
};

export type DeliverySignalActivity = {
  activityId: string;
  orderId: string;
  orderNo: string;
  name: string;
  department: string;
  effectiveDate: string | null;
  overdueDays: number;
};

export type DeliverySignals = {
  today: string;
  onTimePercent: number;
  onTimeMeasured: number;
  onTimeLate: number;
  delayedOrderCount: number;
  delayedOrders: DeliverySignalOrder[];
  overdueActivityCount: number;
  overdueActivities: DeliverySignalActivity[];
  pendingApprovalCount: number;
  pendingApprovalOverdueCount: number;
};

function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(to + 'T00:00:00.000Z') - Date.parse(from + 'T00:00:00.000Z')) / 86400000
  );
}

function round(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function sqlList(values: string[]): string {
  return values.map((value) => "'" + value.replace(/'/g, "''") + "'").join(', ');
}

/**
 * Reads only what the signals need. All five reads are sent to D1 in one batch
 * so the whole group costs a single round trip.
 */
export async function getDeliverySignals(access: WorkspaceAccess): Promise<DeliverySignals> {
  const today = todayInTimeZone(access.workspace.timezone);
  const windowStart = (() => {
    const date = new Date(today + 'T00:00:00.000Z');
    date.setUTCDate(date.getUTCDate() - ON_TIME_WINDOW_DAYS);
    return date.toISOString().slice(0, 10);
  })();
  const todayDate = new Date(today + 'T00:00:00.000Z');
  const todayText = sqlDate(todayDate);
  const windowStartText = sqlDate(new Date(windowStart + 'T00:00:00.000Z'));
  const workspaceId = access.workspace.id;

  const openStatuses = sqlList(OPEN_ORDER_STATUSES);
  const closedStatuses = sqlList(CLOSED_ACTIVITY_STATUSES);
  const pendingStatuses = sqlList(PENDING_APPROVAL_STATUSES);

  const statements: SqlStatement[] = [
    {
      key: 'delayedOrders',
      sql:
        'SELECT o.id AS "id", o.order_no AS "orderNo", o.delivery_date AS "deliveryDate", o.quantity AS "quantity", b.name AS "buyerName", ' +
        "COALESCE((SELECT SUM(a.shipped_quantity) FROM shipment_allocations a JOIN shipments s ON s.id = a.shipment_id WHERE s.order_id = o.id AND s.workspace_id = o.workspace_id AND s.status != 'CANCELLED' AND s.cancelled_at IS NULL), 0) AS \"shippedQuantity\" " +
        'FROM orders o JOIN buyers b ON b.id = o.buyer_id ' +
        'WHERE o.workspace_id = ? AND o.status IN (' + openStatuses + ') AND o.delivery_date < ? ' +
        'ORDER BY o.delivery_date ASC LIMIT 200',
      params: [workspaceId, todayText]
    },
    {
      key: 'shippedOrders',
      sql:
        'SELECT o.id AS "id", o.delivery_date AS "deliveryDate", ' +
        "(SELECT MIN(s.actual_shipment_date) FROM shipments s WHERE s.order_id = o.id AND s.workspace_id = o.workspace_id AND s.status != 'CANCELLED' AND s.cancelled_at IS NULL AND s.actual_shipment_date IS NOT NULL) AS \"firstShipmentDate\" " +
        'FROM orders o WHERE o.workspace_id = ? AND EXISTS (' +
        "SELECT 1 FROM shipments s2 WHERE s2.order_id = o.id AND s2.workspace_id = o.workspace_id AND s2.status != 'CANCELLED' AND s2.cancelled_at IS NULL AND s2.actual_shipment_date >= ?" +
        ') LIMIT 1000',
      params: [workspaceId, windowStartText]
    },
    {
      key: 'overdueActivities',
      sql:
        'SELECT a.id AS "id", a.order_id AS "orderId", a.name AS "name", a.department AS "department", a.planned_date AS "plannedDate", a.revised_date AS "revisedDate", o.order_no AS "orderNo" ' +
        'FROM tna_activities a JOIN orders o ON o.id = a.order_id ' +
        'WHERE a.workspace_id = ? AND a.status NOT IN (' + closedStatuses + ') ' +
        'AND (a.revised_date < ? OR (a.revised_date IS NULL AND a.planned_date < ?)) ' +
        'ORDER BY a.planned_date ASC LIMIT 200',
      params: [workspaceId, todayText, todayText]
    },
    {
      key: 'overdueActivityCount',
      sql:
        'SELECT COUNT(*) AS "count" FROM tna_activities a ' +
        'WHERE a.workspace_id = ? AND a.status NOT IN (' + closedStatuses + ') ' +
        'AND (a.revised_date < ? OR (a.revised_date IS NULL AND a.planned_date < ?))',
      params: [workspaceId, todayText, todayText]
    },
    {
      key: 'pendingApprovalCounts',
      sql:
        'SELECT COUNT(*) AS "total", COALESCE(SUM(CASE WHEN deadline < ? THEN 1 ELSE 0 END), 0) AS "overdue" ' +
        'FROM approval_requests WHERE workspace_id = ? AND status IN (' + pendingStatuses + ')',
      params: [todayText, workspaceId]
    }
  ];

  return withTenant(workspaceId, access.userId, async (tx) => {
    const results = await runSqlBatch(tx, statements);
    const delayedRows = results.delayedOrders ?? [];
    const shippedRows = results.shippedOrders ?? [];
    const overdueRows = results.overdueActivities ?? [];
    const overdueCount = asNumber((results.overdueActivityCount ?? [])[0]?.count);
    const approvalCounts = (results.pendingApprovalCounts ?? [])[0] ?? {};
    const pendingApprovalCount = asNumber(approvalCounts.total);
    const pendingOverdueCount = asNumber(approvalCounts.overdue);

    const delayedOrders: DeliverySignalOrder[] = [];
    for (const row of delayedRows) {
      const orderedQuantity = asNumber(row.quantity);
      const shippedQuantity = round(asNumber(row.shippedQuantity));
      // A partially shipped order only counts as delayed while it still has an
      // unshipped balance; otherwise it would be reported forever.
      if (orderedQuantity > 0 && shippedQuantity + 0.00005 >= orderedQuantity) continue;
      if (orderedQuantity <= 0 && shippedQuantity > 0) continue;
      const dueDate = dateOnlyString(asDate(row.deliveryDate));
      delayedOrders.push({
        orderId: String(row.id),
        orderNo: String(row.orderNo),
        buyerName: String(row.buyerName),
        dueDate,
        shippedDate: null,
        overdueDays: dueDate ? daysBetween(dueDate, today) : 0,
        orderedQuantity,
        shippedQuantity
      });
    }
    delayedOrders.sort((a, b) => b.overdueDays - a.overdueDays);

    let measured = 0;
    let onTime = 0;
    let late = 0;
    for (const row of shippedRows) {
      const dueDate = dateOnlyString(asDate(row.deliveryDate));
      if (!dueDate) continue;
      const first = dateOnlyString(asDate(row.firstShipmentDate));
      if (!first) continue;
      measured += 1;
      if (daysBetween(dueDate, first) <= 0) onTime += 1;
      else late += 1;
    }

    const overdueActivities: DeliverySignalActivity[] = overdueRows
      .map((row) => {
        const effectiveDate =
          dateOnlyString(asDate(row.revisedDate)) ?? dateOnlyString(asDate(row.plannedDate));
        return {
          activityId: String(row.id),
          orderId: String(row.orderId),
          orderNo: String(row.orderNo),
          name: String(row.name),
          department: String(row.department),
          effectiveDate,
          overdueDays: effectiveDate ? daysBetween(effectiveDate, today) : 0
        };
      })
      .filter((row) => row.overdueDays > 0)
      .sort((a, b) => b.overdueDays - a.overdueDays);

    return {
      today,
      onTimePercent: measured > 0 ? Math.round((onTime / measured) * 10000) / 100 : 0,
      onTimeMeasured: measured,
      onTimeLate: late,
      delayedOrderCount: delayedOrders.length,
      delayedOrders: delayedOrders.slice(0, 5),
      overdueActivityCount: overdueCount,
      overdueActivities: overdueActivities.slice(0, 5),
      pendingApprovalCount,
      pendingApprovalOverdueCount: pendingOverdueCount
    };
  });
}

/**
 * Only exposes the signals when the workspace can actually reach the reports
 * and order pages they link to.
 */
export async function getDeliverySignalsIfAllowed(access: WorkspaceAccess): Promise<DeliverySignals | null> {
  const features = access.entitlement.features;
  const allowed =
    access.permissions.has('order.read') &&
    (features['module.orders']?.enabled === true || features['module.reports']?.enabled === true);
  if (!allowed) return null;
  return getDeliverySignals(access);
}

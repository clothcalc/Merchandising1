import type { WorkspaceAccess } from '../auth/access';
import { getAppPrisma, withTenant } from '../prisma';
import { dateOnlyString, todayInTimeZone } from '../workflow/tna-calc';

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

/**
 * Reads only what the signals need. Deliberately a narrow query set so the
 * dashboard stays fast even for a workspace with a long order ledger.
 */
export async function getDeliverySignals(access: WorkspaceAccess): Promise<DeliverySignals> {
  const today = todayInTimeZone(access.workspace.timezone);
  const windowStart = (() => {
    const date = new Date(today + 'T00:00:00.000Z');
    date.setUTCDate(date.getUTCDate() - ON_TIME_WINDOW_DAYS);
    return date.toISOString().slice(0, 10);
  })();
  const todayDate = new Date(today + 'T00:00:00.000Z');

  return withTenant(access.workspace.id, access.userId, async (tx) => {
    const [delayedRows, shippedRows, overdueRows, overdueCount, pendingApprovalCount, pendingOverdueCount] =
      await Promise.all([
        tx.order.findMany({
          where: {
            workspaceId: access.workspace.id,
            status: { in: OPEN_ORDER_STATUSES },
            deliveryDate: { lt: todayDate }
          },
          select: {
            id: true,
            orderNo: true,
            deliveryDate: true,
            quantity: true,
            buyer: { select: { name: true } },
            shipments: {
              where: { status: { not: 'CANCELLED' }, cancelledAt: null },
              select: { allocations: { select: { shippedQuantity: true } } }
            }
          },
          orderBy: [{ deliveryDate: 'asc' }],
          take: 200
        }),
        tx.order.findMany({
          where: {
            workspaceId: access.workspace.id,
            shipments: {
              some: {
                status: { not: 'CANCELLED' },
                cancelledAt: null,
                actualShipmentDate: { gte: new Date(windowStart + 'T00:00:00.000Z') }
              }
            }
          },
          select: {
            id: true,
            deliveryDate: true,
            shipments: {
              where: { status: { not: 'CANCELLED' }, cancelledAt: null },
              select: { actualShipmentDate: true }
            }
          },
          take: 1000
        }),
        tx.tnaActivity.findMany({
          where: {
            workspaceId: access.workspace.id,
            status: { notIn: CLOSED_ACTIVITY_STATUSES as never },
            OR: [{ revisedDate: { lt: todayDate } }, { revisedDate: null, plannedDate: { lt: todayDate } }]
          },
          select: {
            id: true,
            orderId: true,
            name: true,
            department: true,
            plannedDate: true,
            revisedDate: true,
            status: true,
            order: { select: { orderNo: true } }
          },
          orderBy: [{ plannedDate: 'asc' }],
          take: 200
        }),
        tx.tnaActivity.count({
          where: {
            workspaceId: access.workspace.id,
            status: { notIn: CLOSED_ACTIVITY_STATUSES as never },
            OR: [{ revisedDate: { lt: todayDate } }, { revisedDate: null, plannedDate: { lt: todayDate } }]
          }
        }),
        tx.approvalRequest.count({
          where: { workspaceId: access.workspace.id, status: { in: PENDING_APPROVAL_STATUSES as never } }
        }),
        tx.approvalRequest.count({
          where: {
            workspaceId: access.workspace.id,
            status: { in: PENDING_APPROVAL_STATUSES as never },
            deadline: { lt: todayDate }
          }
        })
      ]);

    const delayedOrders: DeliverySignalOrder[] = [];
    for (const row of delayedRows) {
      const orderedQuantity = Number(row.quantity.toString());
      const shippedQuantity = round(
        row.shipments.reduce(
          (total, shipment) =>
            total + shipment.allocations.reduce((sum, allocation) => sum + Number(allocation.shippedQuantity.toString()), 0),
          0
        )
      );
      // A partially shipped order only counts as delayed while it still has an
      // unshipped balance; otherwise it would be reported forever.
      if (orderedQuantity > 0 && shippedQuantity + 0.00005 >= orderedQuantity) continue;
      if (orderedQuantity <= 0 && shippedQuantity > 0) continue;
      const dueDate = dateOnlyString(row.deliveryDate);
      delayedOrders.push({
        orderId: row.id,
        orderNo: row.orderNo,
        buyerName: row.buyer.name,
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
      const dueDate = dateOnlyString(row.deliveryDate);
      if (!dueDate) continue;
      const dates = row.shipments
        .map((shipment) => dateOnlyString(shipment.actualShipmentDate))
        .filter((value): value is string => Boolean(value))
        .sort();
      const first = dates[0];
      if (!first) continue;
      measured += 1;
      if (daysBetween(dueDate, first) <= 0) onTime += 1;
      else late += 1;
    }

    const overdueActivities: DeliverySignalActivity[] = overdueRows
      .map((row) => {
        const effectiveDate = dateOnlyString(row.revisedDate) ?? dateOnlyString(row.plannedDate);
        return {
          activityId: row.id,
          orderId: row.orderId,
          orderNo: row.order.orderNo,
          name: row.name,
          department: row.department,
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

void getAppPrisma;

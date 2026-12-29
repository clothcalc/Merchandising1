import type { ApprovalRequestStatus, ApprovalType, Prisma, SampleCategory } from 'gmms-prisma-sqlite';
import {
  approvalDeadlineHint,
  approvalTypeToTnaCode,
  computeDeliveryReconciliation,
  sampleCategoryToTnaCode
} from './materials-calc';
import { logWorkflowEvent } from './shared';

type Tx = Prisma.TransactionClient;

export type Phase4TnaAlert = {
  id: string;
  orderId: string;
  productionOrderId: string | null;
  code: string;
  type: 'APPROVAL' | 'MATERIAL';
  severity: 'WARNING' | 'CRITICAL';
  sourceType: 'APPROVAL_REQUEST' | 'FABRIC_BOOKING' | 'TRIM_BOOKING';
  sourceId: string;
  sourceLabel: string;
  message: string;
};

export function phase4AlertMatches(
  alert: Phase4TnaAlert,
  item: { orderId: string; productionOrderId: string; code: string }
): boolean {
  if (alert.orderId !== item.orderId) return false;
  if (alert.productionOrderId && alert.productionOrderId !== item.productionOrderId) return false;
  return alert.code === item.code;
}

export async function getPhase4TnaAlerts(
  tx: Tx,
  workspaceId: string,
  today: string
): Promise<Phase4TnaAlert[]> {
  const [approvals, fabricBookings, trimBookings] = await Promise.all([
    tx.approvalRequest.findMany({
      where: {
        workspaceId,
        status: { in: ['PENDING', 'REJECTED'] }
      },
      include: {
        sample: { select: { category: true } }
      }
    }),
    tx.fabricBooking.findMany({
      where: { workspaceId, status: { not: 'CANCELLED' } },
      include: { deliveries: true }
    }),
    tx.trimBooking.findMany({
      where: { workspaceId, status: { not: 'CANCELLED' } },
      include: { deliveries: true }
    })
  ]);

  const alerts: Phase4TnaAlert[] = [];
  for (const request of approvals) {
    const code =
      request.type === 'OTHER' && request.sample
        ? sampleCategoryToTnaCode(request.sample.category)
        : approvalTypeToTnaCode(request.type as ApprovalType);
    if (!code) continue;
    const dueState = approvalDeadlineHint(request.status, request.deadline, today);
    if (request.status === 'PENDING') {
      alerts.push({
        id: 'approval-' + request.id,
        orderId: request.orderId,
        productionOrderId: request.productionOrderId,
        code,
        type: 'APPROVAL',
        severity: dueState.overdueDays > 0 ? 'CRITICAL' : 'WARNING',
        sourceType: 'APPROVAL_REQUEST',
        sourceId: request.id,
        sourceLabel: request.approvalNo,
        message:
          dueState.overdueDays > 0
            ? 'Buyer approval ' + request.approvalNo + ' overdue by ' + dueState.overdueDays +
              ' day(s): ' + request.title
            : 'Awaiting buyer approval: ' + request.title +
              (dueState.dueDate ? ' (due ' + dueState.dueDate + ')' : '')
      });
    } else if (request.status === 'REJECTED') {
      alerts.push({
        id: 'approval-' + request.id,
        orderId: request.orderId,
        productionOrderId: request.productionOrderId,
        code,
        type: 'APPROVAL',
        severity: 'CRITICAL',
        sourceType: 'APPROVAL_REQUEST',
        sourceId: request.id,
        sourceLabel: request.approvalNo,
        message:
          'Buyer rejected ' + request.title +
          (request.rejectionReason ? ': ' + request.rejectionReason : '')
      });
    }
  }

  for (const booking of fabricBookings) {
    const reconciliation = computeDeliveryReconciliation(booking.requiredQuantity, booking.deliveries);
    if (!reconciliation.hasShortage) continue;
    const overdue = booking.requiredInHouseDate
      ? booking.requiredInHouseDate.toISOString().slice(0, 10) < today
      : false;
    alerts.push({
      id: 'fabric-' + booking.id,
      orderId: booking.orderId,
      productionOrderId: booking.productionOrderId,
      code: 'BULK_FABRIC_IN_HOUSE',
      type: 'MATERIAL',
      severity: overdue ? 'CRITICAL' : 'WARNING',
      sourceType: 'FABRIC_BOOKING',
      sourceId: booking.id,
      sourceLabel: booking.fabricBookingNo,
      message:
        'Fabric shortage on ' + booking.fabricBookingNo + ' (' + booking.fabricName + '): ' +
        reconciliation.shortageQuantity + ' ' + booking.unit + ' short (' +
        reconciliation.totalAccepted + ' of ' + reconciliation.requiredQuantity + ' accepted)'
    });
  }

  for (const booking of trimBookings) {
    const reconciliation = computeDeliveryReconciliation(booking.requiredQuantity, booking.deliveries);
    if (!reconciliation.hasShortage) continue;
    const overdue = booking.requiredInHouseDate
      ? booking.requiredInHouseDate.toISOString().slice(0, 10) < today
      : false;
    alerts.push({
      id: 'trim-' + booking.id,
      orderId: booking.orderId,
      productionOrderId: booking.productionOrderId,
      code: 'BULK_TRIMS_IN_HOUSE',
      type: 'MATERIAL',
      severity: overdue ? 'CRITICAL' : 'WARNING',
      sourceType: 'TRIM_BOOKING',
      sourceId: booking.id,
      sourceLabel: booking.trimBookingNo,
      message:
        'Trim shortage on ' + booking.trimBookingNo + ' (' + booking.itemName + '): ' +
        reconciliation.shortageQuantity + ' ' + booking.unit + ' short (' +
        reconciliation.totalAccepted + ' of ' + reconciliation.requiredQuantity + ' accepted)'
    });
  }

  return alerts;
}

export async function syncApprovalToTnaInTx(
  tx: Tx,
  params: {
    workspaceId: string;
    actorUserId: string;
    orderId: string;
    productionOrderId: string | null;
    type: ApprovalType;
    sampleCategory?: SampleCategory | null;
    status: ApprovalRequestStatus;
    title: string;
    deadline?: Date | string | null;
    rejectionReason?: string | null;
    today: string;
  }
): Promise<{ activityId: string; code: string } | null> {
  const code =
    params.type === 'OTHER' && params.sampleCategory
      ? sampleCategoryToTnaCode(params.sampleCategory)
      : approvalTypeToTnaCode(params.type);
  if (!code) return null;
  const tnaCode = code.toUpperCase();
  const activity = await tx.tnaActivity.findFirst({
    where: {
      workspaceId: params.workspaceId,
      orderId: params.orderId,
      ...(params.productionOrderId ? { productionOrderId: params.productionOrderId } : {}),
      code: tnaCode
    },
    include: { order: { select: { orderNo: true, sourceInquiryId: true } }, productionOrder: { select: { productionOrderNo: true } } }
  });
  if (!activity) return null;

  const update: Prisma.TnaActivityUpdateInput = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const track = (field: string, previous: unknown, next: unknown) => {
    before[field] = previous;
    after[field] = next;
  };

  const nextApprovalState =
    params.status === 'APPROVED' || params.status === 'WAIVED'
      ? 'APPROVED'
      : params.status === 'PENDING'
        ? 'SUBMITTED'
        : params.status === 'REJECTED' || params.status === 'EXPIRED'
          ? 'REJECTED'
          : activity.buyerApprovalState;

  if (nextApprovalState !== activity.buyerApprovalState) {
    update.buyerApprovalState = nextApprovalState;
    track('buyerApprovalState', activity.buyerApprovalState, nextApprovalState);
  }

  if (params.status === 'APPROVED' || params.status === 'WAIVED') {
    if (activity.status !== 'COMPLETED' && activity.status !== 'SKIPPED') {
      update.status = 'COMPLETED';
      track('status', activity.status, 'COMPLETED');
    }
    if (!activity.actualDate && activity.status !== 'COMPLETED') {
      update.actualDate = new Date(params.today + 'T00:00:00.000Z');
      track('actualDate', null, params.today);
    }
  } else if (params.status === 'REJECTED' || params.status === 'EXPIRED') {
    const reason =
      params.status === 'EXPIRED'
        ? 'Buyer approval expired: ' + params.title
        : 'Buyer rejected ' + params.title + (params.rejectionReason ? ': ' + params.rejectionReason : '');
    if (activity.delayReason !== reason) {
      update.delayReason = reason;
      track('delayReason', activity.delayReason, reason);
    }
    if (activity.status === 'COMPLETED') {
      update.status = 'IN_PROGRESS';
      track('status', activity.status, 'IN_PROGRESS');
    }
  } else if (params.status === 'PENDING') {
    const deadline = params.deadline
      ? typeof params.deadline === 'string'
        ? params.deadline.slice(0, 10)
        : params.deadline.toISOString().slice(0, 10)
      : null;
    const reason = 'Awaiting buyer approval: ' + params.title + (deadline ? ' (deadline ' + deadline + ')' : '');
    if (activity.delayReason !== reason && (!activity.delayReason || activity.delayReason.startsWith('Awaiting buyer approval'))) {
      update.delayReason = reason;
      track('delayReason', activity.delayReason, reason);
    }
  }

  if (Object.keys(update).length === 0) return { activityId: activity.id, code: tnaCode };
  const updated = await tx.tnaActivity.update({ where: { id: activity.id }, data: update });
  await tx.tnaActivityChange.create({
    data: {
      workspaceId: params.workspaceId,
      activityId: activity.id,
      changedBy: params.actorUserId,
      changeType: 'APPROVAL_SYNC',
      beforeData: before as Prisma.InputJsonValue,
      afterData: after as Prisma.InputJsonValue,
      note: 'Synced from approval request (' + params.status + ')'
    }
  });
  await logWorkflowEvent(tx, {
    workspaceId: params.workspaceId,
    actorUserId: params.actorUserId,
    action: 'workflow.tna_activity_approval_synced',
    eventType: 'TNA_ACTIVITY_APPROVAL_SYNCED',
    title: updated.name + ' approval state synced',
    summary:
      activity.productionOrder.productionOrderNo + ' / ' + activity.order.orderNo + ': ' +
      nextApprovalState + ' (' + params.status + ')',
    inquiryId: activity.order.sourceInquiryId,
    orderId: activity.orderId,
    productionOrderId: activity.productionOrderId,
    entityType: 'TNA_ACTIVITY',
    entityId: activity.id,
    beforeData: before,
    afterData: after
  });
  return { activityId: activity.id, code: tnaCode };
}

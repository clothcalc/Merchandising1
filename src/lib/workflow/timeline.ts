import { withTenant } from '../prisma';
import { NotFoundError } from '../errors';
import { requireUuid } from '../team/shared';
import { requireWorkflowAccess } from './shared';

export async function listOrderTimeline(
  userId: string,
  workspaceId: string,
  orderId: string,
  limit = 200
) {
  requireUuid(orderId, 'The order could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'order.read', feature: 'module.orders' });
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, workspaceId },
      include: { productionOrders: { select: { id: true } } }
    });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    const productionIds = order.productionOrders.map((item) => item.id);
    return tx.timelineEvent.findMany({
      where: {
        workspaceId,
        OR: [
          { orderId: order.id },
          ...(productionIds.length > 0 ? [{ productionOrderId: { in: productionIds } }] : [])
        ]
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 500)
    });
  });
}

export async function listInquiryTimeline(
  userId: string,
  workspaceId: string,
  inquiryId: string,
  limit = 200
) {
  requireUuid(inquiryId, 'The inquiry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'inquiry.read', feature: 'module.inquiry' });
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({
      where: { id: inquiryId, workspaceId },
      select: { id: true }
    });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    const orders = await tx.order.findMany({
      where: { workspaceId, sourceInquiryId: inquiry.id },
      select: { id: true }
    });
    const orderIds = orders.map((order) => order.id);
    const productionOrders = orderIds.length
      ? await tx.productionOrder.findMany({
          where: { workspaceId, orderId: { in: orderIds } },
          select: { id: true }
        })
      : [];
    return tx.timelineEvent.findMany({
      where: {
        workspaceId,
        OR: [
          { inquiryId: inquiry.id },
          ...(orderIds.length ? [{ orderId: { in: orderIds } }] : []),
          ...(productionOrders.length ? [{ productionOrderId: { in: productionOrders.map((item) => item.id) } }] : [])
        ]
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 500)
    });
  });
}

export async function listShipmentTimeline(
  userId: string,
  workspaceId: string,
  shipmentId: string,
  limit = 100
) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'shipment.read', feature: 'module.shipment' });
  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      select: { id: true, orderId: true }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    return tx.timelineEvent.findMany({
      where: {
        workspaceId,
        OR: [
          { entityType: 'SHIPMENT', entityId: shipment.id },
          { orderId: shipment.orderId, entityType: 'SHIPMENT_EXCEPTION' }
        ]
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 300)
    });
  });
}

export async function listCommercialInvoiceTimeline(
  userId: string,
  workspaceId: string,
  invoiceId: string,
  limit = 100
) {
  requireUuid(invoiceId, 'The commercial invoice could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'commercial_invoice.read', feature: 'module.shipment' });
  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: invoiceId, workspaceId },
      select: { id: true, receipts: { select: { id: true } } }
    });
    if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
    const entityIds = [invoice.id, ...invoice.receipts.map((receipt) => receipt.id)];
    return tx.timelineEvent.findMany({
      where: {
        workspaceId,
        entityType: { in: ['COMMERCIAL_INVOICE', 'PAYMENT_RECEIPT'] },
        entityId: { in: entityIds }
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 300)
    });
  });
}

export async function listRecentTimeline(userId: string, workspaceId: string, limit = 12) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'order.read', feature: 'module.orders' });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.timelineEvent.findMany({
      where: { workspaceId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 50)
    })
  );
}

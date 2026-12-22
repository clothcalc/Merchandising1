import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { AppError, ConflictError, NotFoundError, SubscriptionAccessError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { isUniqueViolation, optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  assertTransition,
  currencyField,
  logWorkflowEvent,
  nextReference,
  optionalCurrencyField,
  optionalDateField,
  optionalNumber,
  requiredNumber,
  requireWorkflowAccess,
  round4,
  toDecimal,
  type WorkspaceMode
} from './shared';
import { generateTnaPlanInTx, regenerateTnaPlanInTx } from './tna';

export const ORDER_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'ON_HOLD',
  'IN_PRODUCTION',
  'READY_TO_SHIP',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'COMPLETED',
  'CANCELLED'
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  DRAFT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['ON_HOLD', 'IN_PRODUCTION', 'CANCELLED'],
  ON_HOLD: ['CONFIRMED', 'IN_PRODUCTION', 'CANCELLED'],
  IN_PRODUCTION: ['ON_HOLD', 'READY_TO_SHIP', 'CANCELLED'],
  READY_TO_SHIP: ['ON_HOLD', 'PARTIALLY_SHIPPED', 'SHIPPED'],
  PARTIALLY_SHIPPED: ['SHIPPED'],
  SHIPPED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: []
};

const MANUAL_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  DRAFT: [],
  CONFIRMED: ['ON_HOLD', 'IN_PRODUCTION'],
  ON_HOLD: ['CONFIRMED', 'IN_PRODUCTION'],
  IN_PRODUCTION: ['ON_HOLD', 'READY_TO_SHIP'],
  READY_TO_SHIP: ['ON_HOLD'],
  PARTIALLY_SHIPPED: [],
  SHIPPED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: []
};

export const ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = [
  'CONFIRMED',
  'ON_HOLD',
  'IN_PRODUCTION',
  'READY_TO_SHIP',
  'PARTIALLY_SHIPPED',
  'SHIPPED'
];

export const PRODUCTION_ORDER_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;

const PRODUCTION_TRANSITIONS: Record<string, readonly string[]> = {
  PLANNED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: []
};

function activeOrderLimit(access: Awaited<ReturnType<typeof requireWorkflowAccess>>): number | null {
  const quota = access.entitlement.features['orders.active.max'];
  if (!quota || !quota.enabled || quota.limitValue === null) return null;
  return quota.limitValue;
}

async function assertActiveOrderCapacity(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  access: Awaited<ReturnType<typeof requireWorkflowAccess>>,
  excludeOrderId?: string
): Promise<void> {
  const limit = activeOrderLimit(access);
  if (limit === null) return;
  const activeCount = await tx.order.count({
    where: {
      workspaceId,
      status: { in: ACTIVE_ORDER_STATUSES as unknown as string[] },
      ...(excludeOrderId ? { id: { not: excludeOrderId } } : {})
    }
  });
  if (activeCount >= limit) {
    throw new SubscriptionAccessError(
      'Your plan allows up to ' + limit + ' active order' + (limit === 1 ? '' : 's') + '. ' +
        'Close or complete an existing order, or upgrade the workspace plan, before confirming another order.',
      'ACTIVE_ORDER_LIMIT_REACHED'
    );
  }
}

function parseOrderUpdate(input: OrderUpdateInput) {
  const parsed = orderUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

export type OrderUpdateInput = {
  buyerPoNo?: string | null;
  styleNo?: string | null;
  styleName?: string | null;
  description?: string | null;
  categoryId?: string | null;
  deliveryDate?: Date | string | null;
  shipmentDate?: Date | string | null;
  paymentTerms?: string | null;
  incoterms?: string | null;
  assignedMerchandiserId?: string;
  quantity?: number | string;
  unitPrice?: number | string;
  currency?: string;
  reason?: string | null;
};

const orderUpdateSchema = z.object({
  buyerPoNo: optionalText(120, 'Buyer PO number'),
  styleNo: optionalText(80, 'Style number'),
  styleName: optionalText(200, 'Style name'),
  description: optionalText(5000, 'Description'),
  categoryId: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.string().uuid('Select a valid product category.').nullable().optional()
  ),
  deliveryDate: optionalDateField.optional(),
  shipmentDate: optionalDateField.optional(),
  paymentTerms: optionalText(200, 'Payment terms'),
  incoterms: optionalText(80, 'Incoterms'),
  assignedMerchandiserId: z.string().uuid('Select an active workspace member.').optional(),
  quantity: optionalNumber('Quantity', { positive: true, max: 999999999999 }).optional(),
  unitPrice: optionalNumber('Unit price', { min: 0, max: 999999999999 }).optional(),
  currency: currencyField.optional(),
  reason: optionalText(1000, 'Revision reason')
});

const breakdownRowSchema = z.object({
  color: z.string().trim().max(80).default(''),
  size: z.string().trim().max(80).default(''),
  quantity: requiredNumber('Breakdown quantity', { positive: true, max: 999999999999 })
});

const breakdownSchema = z.object({
  rows: z.array(breakdownRowSchema).max(500, 'A breakdown can contain at most 500 color/size rows.')
});

export type OrderBreakdownInput = {
  rows: Array<{ color?: string | null; size?: string | null; quantity: number | string }>;
};

export async function listOrders(
  userId: string,
  workspaceId: string,
  input?: {
    search?: string | null;
    status?: string | null;
    buyerId?: string | null;
    page?: number | string | null;
    pageSize?: number | string | null;
  }
) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'order.read', feature: 'module.orders' });
  if (input?.buyerId) requireUuid(input.buyerId, 'The buyer could not be found.');
  const search = (input?.search ?? '').trim().slice(0, 100);
  const statusRaw = (input?.status ?? 'ALL').toUpperCase();
  const status =
    statusRaw === 'ALL' || !(ORDER_STATUSES as readonly string[]).includes(statusRaw)
      ? null
      : (statusRaw as OrderStatus);
  const rawPage = Number(input?.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(input?.pageSize ?? 25);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.floor(rawPageSize), 1), 100) : 25;
  return withTenant(workspaceId, userId, async (tx) => {
    const where: Prisma.OrderWhereInput = {
      workspaceId,
      ...(status ? { status } : {}),
      ...(input?.buyerId ? { buyerId: input.buyerId } : {}),
      ...(search
        ? {
            OR: [
              { orderNo: { contains: search, mode: 'insensitive' } },
              { buyerPoNo: { contains: search, mode: 'insensitive' } },
              { styleNo: { contains: search, mode: 'insensitive' } },
              { buyer: { name: { contains: search, mode: 'insensitive' } } },
              { buyer: { code: { contains: search, mode: 'insensitive' } } }
            ]
          }
        : {})
    };
    const total = await tx.order.count({ where });
    const clampedPage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    const items = await tx.order.findMany({
      where,
      include: {
        buyer: { select: { id: true, code: true, name: true } },
        category: { select: { id: true, code: true, name: true } },
        productionOrders: { select: { id: true, productionOrderNo: true, factoryId: true, quantity: true, status: true } }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (clampedPage - 1) * pageSize,
      take: pageSize
    });
    return { items, total, page: clampedPage, pageSize, search, status };
  });
}

export async function getOrder(userId: string, workspaceId: string, orderId: string) {
  requireUuid(orderId, 'The order could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'order.read', feature: 'module.orders' });
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, workspaceId },
      include: {
        buyer: {
          select: { id: true, code: true, name: true, countryCode: true, paymentTerms: true, incoterms: true }
        },
        category: true,
        style: true,
        sourceQuotationVersion: {
          include: {
            quotation: { select: { id: true, reference: true, inquiryId: true, currentVersionNo: true } },
            sourceCostingVersion: { select: { id: true, versionNo: true, finalFob: true, currency: true, status: true } }
          }
        },
        revisions: { orderBy: [{ revisionNo: 'desc' }, { createdAt: 'desc' }] },
        breakdowns: { orderBy: [{ color: 'asc' }, { size: 'asc' }] },
        productionOrders: {
          include: {
            factory: { select: { id: true, code: true, name: true, countryCode: true, auditStatus: true, complianceStatus: true } },
            sourceFactoryQuotationVersion: {
              select: {
                id: true,
                versionNo: true,
                fobPrice: true,
                currency: true,
                leadTimeDays: true,
                factoryQuotation: { select: { id: true, reference: true } }
              }
            }
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
        }
      }
    });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    const productionIds = order.productionOrders.map((productionOrder) => productionOrder.id);
    const timeline = await tx.timelineEvent.findMany({
      where: {
        workspaceId,
        OR: [
          { orderId: order.id },
          ...(productionIds.length > 0 ? [{ productionOrderId: { in: productionIds } }] : [])
        ]
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: 200
    });
    return { ...order, timeline };
  });
}

export async function updateOrder(
  userId: string,
  workspaceId: string,
  orderId: string,
  input: OrderUpdateInput
): Promise<{ id: string; changedFields: string[]; revisionNo: number | null }> {
  requireUuid(orderId, 'The order could not be found.');
  const data = parseOrderUpdate(input);
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'order.update.operational',
    feature: 'module.orders',
    mode: 'write'
  });
  const commercialKeys: Array<keyof OrderUpdateInput> = ['quantity', 'unitPrice', 'currency'];
  const touchesCommercial = commercialKeys.some((key) => data[key] !== undefined);
  if (touchesCommercial) {
    if (!access.permissions.has('order.update.commercial')) {
      throw new AppError('FORBIDDEN', 'You do not have permission to edit commercial order fields.', { httpStatus: 403 });
    }
  }
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, workspaceId } });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    if (order.status === 'CANCELLED' || order.status === 'COMPLETED') {
      throw new ConflictError('A cancelled or completed order cannot be edited.', 'ORDER_CLOSED');
    }
    if (touchesCommercial && (order.status === 'SHIPPED' || order.status === 'PARTIALLY_SHIPPED')) {
      throw new ConflictError('Commercial fields cannot be changed after shipment has started.', 'ORDER_SHIPPED');
    }
    if (data.assignedMerchandiserId) {
      const membership = await tx.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: data.assignedMerchandiserId } },
        select: { status: true }
      });
      if (!membership || membership.status !== 'ACTIVE') {
        throw new ValidationError('Select an active workspace member.', {
          assignedMerchandiserId: 'Assigned merchandiser must be an active member.'
        });
      }
    }
    if (data.categoryId) {
      const category = await tx.productCategory.findFirst({
        where: { id: data.categoryId, workspaceId, isActive: true },
        select: { id: true }
      });
      if (!category) {
        throw new ValidationError('Select an active product category.', { categoryId: 'Category not found.' });
      }
    }

    const changes: Array<{ field: string; previous: string | null; next: string | null }> = [];
    const track = (field: string, previous: string | null, next: string | null) => {
      if ((previous ?? '') === (next ?? '')) return;
      changes.push({ field, previous, next });
    };

    const update: Prisma.OrderUncheckedUpdateInput = {};
    if (data.buyerPoNo !== undefined) {
      track('buyerPoNo', order.buyerPoNo, data.buyerPoNo);
      update.buyerPoNo = data.buyerPoNo;
    }
    if (data.styleNo !== undefined) {
      const next = data.styleNo?.toUpperCase() ?? null;
      track('styleNo', order.styleNo, next);
      update.styleNo = next;
    }
    if (data.styleName !== undefined) {
      track('styleName', order.styleName, data.styleName);
      update.styleName = data.styleName;
    }
    if (data.description !== undefined) {
      track('description', order.description, data.description);
      update.description = data.description;
    }
    if (data.categoryId !== undefined) {
      track('categoryId', order.categoryId, data.categoryId);
      update.categoryId = data.categoryId;
    }
    if (data.deliveryDate !== undefined) {
      track('deliveryDate', order.deliveryDate?.toISOString().slice(0, 10) ?? null, data.deliveryDate?.toISOString().slice(0, 10) ?? null);
      update.deliveryDate = data.deliveryDate;
    }
    if (data.shipmentDate !== undefined) {
      track('shipmentDate', order.shipmentDate?.toISOString().slice(0, 10) ?? null, data.shipmentDate?.toISOString().slice(0, 10) ?? null);
      update.shipmentDate = data.shipmentDate;
    }
    if (data.paymentTerms !== undefined) {
      track('paymentTerms', order.paymentTerms, data.paymentTerms);
      update.paymentTerms = data.paymentTerms;
    }
    if (data.incoterms !== undefined) {
      track('incoterms', order.incoterms, data.incoterms);
      update.incoterms = data.incoterms;
    }
    if (data.assignedMerchandiserId !== undefined) {
      track('assignedMerchandiserId', order.assignedMerchandiserId, data.assignedMerchandiserId);
      update.assignedMerchandiserId = data.assignedMerchandiserId;
    }
    let nextQuantity = order.quantity;
    if (data.quantity !== undefined && data.quantity !== null) {
      nextQuantity = toDecimal(data.quantity);
      track('quantity', order.quantity.toString(), nextQuantity.toString());
      update.quantity = nextQuantity;
    }
    let nextUnitPrice = order.unitPrice;
    if (data.unitPrice !== undefined && data.unitPrice !== null) {
      nextUnitPrice = toDecimal(data.unitPrice);
      track('unitPrice', order.unitPrice?.toString() ?? null, nextUnitPrice.toString());
      update.unitPrice = nextUnitPrice;
    }
    if (data.currency !== undefined) {
      track('currency', order.currency, data.currency);
      update.currency = data.currency;
    }
    if (changes.length === 0) {
      return { id: order.id, changedFields: [], revisionNo: null };
    }
    const orderValue = nextUnitPrice ? round4(nextQuantity.times(nextUnitPrice)) : order.orderValue;
    if (orderValue !== order.orderValue) {
      update.orderValue = orderValue;
    }
    await tx.order.update({ where: { id: order.id }, data: update });
    const latest = await tx.orderRevision.findFirst({
      where: { orderId: order.id },
      orderBy: { revisionNo: 'desc' },
      select: { revisionNo: true }
    });
    const revisionNo = (latest?.revisionNo ?? 0) + 1;
    for (const change of changes) {
      await tx.orderRevision.create({
        data: {
          workspaceId,
          orderId: order.id,
          revisionNo,
          changeType: 'FIELD_CHANGE',
          fieldName: change.field,
          previousValue: change.previous,
          newValue: change.next,
          reason: data.reason,
          createdBy: userId
        }
      });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.order_updated',
      eventType: 'ORDER_REVISED',
      title: 'Order ' + order.orderNo + ' revised (rev ' + revisionNo + ')',
      summary: changes.map((change) => change.field).join(', ') + (data.reason ? ' — ' + data.reason : ''),
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      entityType: 'ORDER',
      entityId: order.id,
      beforeData: Object.fromEntries(changes.map((change) => [change.field, change.previous])),
      afterData: Object.fromEntries(changes.map((change) => [change.field, change.next]))
    });
    return { id: order.id, changedFields: changes.map((change) => change.field), revisionNo };
  });
}

export async function setOrderBreakdowns(
  userId: string,
  workspaceId: string,
  orderId: string,
  input: OrderBreakdownInput
): Promise<{ id: string; rowCount: number; totalQuantity: string }> {
  requireUuid(orderId, 'The order could not be found.');
  const parsed = breakdownSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'order.update.operational',
    feature: 'module.orders',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, workspaceId } });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    if (order.status === 'CANCELLED' || order.status === 'COMPLETED' || order.status === 'SHIPPED') {
      throw new ConflictError('Breakdowns cannot be changed for a closed or shipped order.', 'ORDER_CLOSED');
    }
    const seen = new Set<string>();
    const rows = parsed.data.rows.map((row) => {
      const color = (row.color ?? '').trim();
      const size = (row.size ?? '').trim();
      const key = color.toLowerCase() + '|' + size.toLowerCase();
      if (seen.has(key)) {
        throw new ValidationError('Each color/size combination must be unique.', {
          rows: 'Duplicate breakdown row: ' + (color || '—') + ' / ' + (size || '—')
        });
      }
      seen.add(key);
      return { color, size, quantity: toDecimal(row.quantity) };
    });
    const total = round4(rows.reduce((sum, row) => sum.plus(row.quantity), new Prisma.Decimal(0)));
    if (rows.length > 0 && !total.equals(order.quantity)) {
      throw new ConflictError(
        'Breakdown total ' + total.toString() + ' does not match order quantity ' + order.quantity.toString() + '.',
        'BREAKDOWN_QUANTITY_MISMATCH',
        { rows: 'The color/size quantities must add up to the order quantity.' }
      );
    }
    await tx.orderBreakdown.deleteMany({ where: { workspaceId, orderId: order.id } });
    for (const row of rows) {
      await tx.orderBreakdown.create({
        data: {
          workspaceId,
          orderId: order.id,
          color: row.color,
          size: row.size,
          quantity: row.quantity
        }
      });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.order_breakdown_updated',
      eventType: 'ORDER_BREAKDOWN_UPDATED',
      title: 'Order ' + order.orderNo + ' color/size breakdown updated',
      summary: rows.length + ' rows totalling ' + total.toString(),
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      entityType: 'ORDER',
      entityId: order.id,
      afterData: { rows: rows.length, totalQuantity: total.toString() }
    });
    return { id: order.id, rowCount: rows.length, totalQuantity: total.toString() };
  });
}

export async function confirmOrder(
  userId: string,
  workspaceId: string,
  orderId: string,
  input?: { orderConfirmationDate?: Date | string | null; revisionReason?: string | null }
): Promise<{ id: string; orderNo: string; status: OrderStatus; productionOrderId: string | null; productionOrderNo: string | null }> {
  requireUuid(orderId, 'The order could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'order.approve',
    feature: 'module.orders',
    mode: 'newOrder'
  });
  const confirmationDate = input?.orderConfirmationDate
    ? new Date(input.orderConfirmationDate)
    : new Date();
  if (Number.isNaN(confirmationDate.getTime())) {
    throw new ValidationError('Enter a valid confirmation date.', {
      orderConfirmationDate: 'Enter a valid date.'
    });
  }
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, workspaceId },
      include: {
        buyer: { select: { id: true, name: true, status: true } },
        sourceQuotationVersion: {
          include: {
            sourceCostingVersion: { select: { id: true, factoryTargetPrice: true, subtotal: true, currency: true } }
          }
        }
      }
    });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    assertTransition(order.status, 'CONFIRMED', ORDER_TRANSITIONS, 'Order');
    await assertActiveOrderCapacity(tx, workspaceId, access, order.id);

    const confirmedAt = new Date();
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: 'CONFIRMED',
        orderConfirmationDate: confirmationDate,
        ...(order.orderValue === null && order.unitPrice ? { orderValue: round4(order.quantity.times(order.unitPrice)) } : {})
      }
    });

    let productionOrderId: string | null = null;
    let productionOrderNo: string | null = null;
    if (access.workspace.mode === 'FACTORY') {
      const ownFactory = await tx.factory.findFirst({
        where: { workspaceId, status: 'ACTIVE', isOwnFactory: true },
        orderBy: { createdAt: 'asc' }
      });
      const factory =
        ownFactory ??
        (await tx.factory.findFirst({
          where: { workspaceId, status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' }
        }));
      if (!factory) {
        throw new ConflictError(
          'Add an active factory (preferably marked as your own production unit) before confirming an order.',
          'NO_FACTORY_AVAILABLE'
        );
      }
      productionOrderNo = await nextReference(tx, workspaceId, 'production_order', 'PRD');
      const factoryUnitPrice = order.sourceQuotationVersion?.sourceCostingVersion?.factoryTargetPrice ?? null;
      const productionOrder = await tx.productionOrder.create({
        data: {
          workspaceId,
          orderId: order.id,
          productionOrderNo,
          factoryId: factory.id,
          factoryPoNo: null,
          factoryStyleNo: order.styleNo,
          quantity: order.quantity,
          unitPrice: factoryUnitPrice,
          currency: order.currency,
          deliveryDate: order.deliveryDate,
          shipmentDate: order.shipmentDate,
          status: 'PLANNED',
          assignedMerchandiserId: order.assignedMerchandiserId,
          createdBy: userId
        }
      });
      productionOrderId = productionOrder.id;
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.production_order_created',
        eventType: 'PRODUCTION_ORDER_CREATED',
        title: 'Production order ' + productionOrder.productionOrderNo + ' created',
        summary: factory.name + ' — quantity ' + order.quantity.toString(),
        inquiryId: order.sourceInquiryId,
        orderId: order.id,
        productionOrderId: productionOrder.id,
        entityType: 'PRODUCTION_ORDER',
        entityId: productionOrder.id,
        afterData: {
          productionOrderNo: productionOrder.productionOrderNo,
          factoryId: factory.id,
          isOwnFactory: factory.isOwnFactory,
          quantity: productionOrder.quantity.toString(),
          status: productionOrder.status,
          automatic: true
        }
      });
      await generateTnaPlanInTx(tx, {
        workspaceId,
        orderId: order.id,
        productionOrderId: productionOrder.id,
        actorUserId: userId,
        timeZone: access.workspace.timezone
      });
    }

    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.order_confirmed',
      eventType: 'ORDER_CONFIRMED',
      title: 'Order ' + order.orderNo + ' confirmed',
      summary:
        order.buyer.name + ' — ' + order.quantity.toString() + ' pcs, value ' +
        (order.unitPrice ? round4(order.quantity.times(order.unitPrice)).toString() : order.orderValue?.toString() ?? '—') +
        ' ' + order.currency,
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      productionOrderId,
      entityType: 'ORDER',
      entityId: order.id,
      beforeData: { status: order.status },
      afterData: {
        status: 'CONFIRMED',
        orderConfirmationDate: confirmationDate,
        confirmedBy: userId,
        productionOrderId,
        automaticProductionOrder: access.workspace.mode === 'FACTORY'
      }
    });

    return {
      id: order.id,
      orderNo: order.orderNo,
      status: 'CONFIRMED',
      productionOrderId,
      productionOrderNo
    };
  });
}

export async function changeOrderStatus(
  userId: string,
  workspaceId: string,
  orderId: string,
  input: { status: string; note?: string | null }
): Promise<{ id: string; status: OrderStatus }> {
  requireUuid(orderId, 'The order could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'order.update.operational',
    feature: 'module.orders',
    mode: 'write'
  });
  const statusRaw = String(input.status ?? '').toUpperCase();
  if (!(ORDER_STATUSES as readonly string[]).includes(statusRaw)) {
    throw new ValidationError('Choose a valid order status.', { status: 'Select a valid status.' });
  }
  const to = statusRaw as OrderStatus;
  const note = (input.note ?? '').trim().slice(0, 500);
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, workspaceId } });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    const from = order.status as OrderStatus;
    if (from === to) return { id: order.id, status: from };
    if (to === 'CONFIRMED' || to === 'CANCELLED' || to === 'PARTIALLY_SHIPPED' || to === 'SHIPPED') {
      throw new ConflictError(
        'This order status is set by order confirmation, cancellation or shipment records, not by a manual status change.',
        'INVALID_STATUS_TRANSITION'
      );
    }
    assertTransition(from, to, MANUAL_STATUS_TRANSITIONS, 'Order');
    await tx.order.update({ where: { id: order.id }, data: { status: to } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.order_status_changed',
      eventType: 'ORDER_STATUS_CHANGED',
      title: 'Order ' + order.orderNo + ' ' + from + ' → ' + to,
      summary: note || 'Order status updated',
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      entityType: 'ORDER',
      entityId: order.id,
      beforeData: { status: from },
      afterData: { status: to, note }
    });
    return { id: order.id, status: to };
  });
}

export async function cancelOrder(
  userId: string,
  workspaceId: string,
  orderId: string,
  input: { reason: string }
): Promise<{ id: string; status: OrderStatus }> {
  requireUuid(orderId, 'The order could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'order.cancel',
    feature: 'module.orders',
    mode: 'write'
  });
  const reason = String(input.reason ?? '').trim();
  if (!reason) {
    throw new ValidationError('Enter a reason for cancelling the order.', { reason: 'Cancellation reason is required.' });
  }
  if (reason.length > 2000) {
    throw new ValidationError('Cancellation reason is too long.', { reason: 'Use at most 2000 characters.' });
  }
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, workspaceId } });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    assertTransition(order.status, 'CANCELLED', ORDER_TRANSITIONS, 'Order');
    await tx.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.order_cancelled',
      eventType: 'ORDER_CANCELLED',
      title: 'Order ' + order.orderNo + ' cancelled',
      summary: reason,
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      entityType: 'ORDER',
      entityId: order.id,
      beforeData: { status: order.status },
      afterData: { status: 'CANCELLED', reason }
    });
    return { id: order.id, status: 'CANCELLED' };
  });
}

// ---------------------------------------------------------------------------
// Production orders and factory allocation
// ---------------------------------------------------------------------------

export type ProductionOrderAllocationInput = {
  factoryId: string;
  quantity: number | string;
  factoryPoNo?: string | null;
  factoryStyleNo?: string | null;
  unitPrice?: number | string | null;
  currency?: string | null;
  deliveryDate?: Date | string | null;
  shipmentDate?: Date | string | null;
  sourceFactoryQuotationVersionId?: string | null;
  assignedMerchandiserId?: string | null;
};

const allocationSchema = z.object({
  factoryId: z.string().uuid('Select a factory.'),
  quantity: requiredNumber('Allocation quantity', { positive: true, max: 999999999999 }),
  factoryPoNo: optionalText(120, 'Factory PO number'),
  factoryStyleNo: optionalText(80, 'Factory style number'),
  unitPrice: optionalNumber('Factory unit price', { min: 0, max: 999999999999 }),
  currency: optionalCurrencyField,
  deliveryDate: optionalDateField,
  shipmentDate: optionalDateField,
  sourceFactoryQuotationVersionId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid factory quotation version.').nullable()
  ),
  assignedMerchandiserId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select an active workspace member.').nullable()
  )
});

export async function allocateProductionOrder(
  userId: string,
  workspaceId: string,
  orderId: string,
  input: ProductionOrderAllocationInput
) {
  requireUuid(orderId, 'The order could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'production_order.allocate',
    feature: 'module.orders',
    mode: 'newOrder',
    workspaceMode: 'BUYING_HOUSE'
  });
  const parsed = allocationSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  const quantity = toDecimal(data.quantity);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, workspaceId },
        include: { buyer: { select: { name: true } } }
      });
      if (!order) throw new NotFoundError('The order could not be found in this workspace.');
      if (order.status === 'DRAFT') {
        throw new ConflictError('Confirm the buyer order before allocating production to factories.', 'ORDER_NOT_CONFIRMED');
      }
      if (order.status === 'CANCELLED' || order.status === 'COMPLETED') {
        throw new ConflictError('A cancelled or completed order cannot receive new allocations.', 'ORDER_CLOSED');
      }
      const factory = await tx.factory.findFirst({ where: { id: data.factoryId, workspaceId } });
      if (!factory) {
        throw new ValidationError('Select a factory from this workspace.', { factoryId: 'Factory not found in this workspace.' });
      }
      if (factory.status !== 'ACTIVE') {
        throw new ConflictError('Choose an active factory for allocation.', 'CRM_PARENT_ARCHIVED');
      }
      if (data.assignedMerchandiserId) {
        const membership = await tx.workspaceMembership.findUnique({
          where: { workspaceId_userId: { workspaceId, userId: data.assignedMerchandiserId } },
          select: { status: true }
        });
        if (!membership || membership.status !== 'ACTIVE') {
          throw new ValidationError('Select an active workspace member.', {
            assignedMerchandiserId: 'Assigned merchandiser must be an active member.'
          });
        }
      }
      let sourceFactoryVersionId: string | null = null;
      if (data.sourceFactoryQuotationVersionId) {
        const source = await tx.factoryQuotationVersion.findFirst({
          where: { id: data.sourceFactoryQuotationVersionId, workspaceId },
          include: {
            factoryQuotation: {
              select: { id: true, inquiryId: true, factoryId: true, reference: true }
            }
          }
        });
        if (!source) {
          throw new ValidationError('Select a factory quotation version from this workspace.', {
            sourceFactoryQuotationVersionId: 'Factory quotation version not found.'
          });
        }
        if (source.factoryQuotation.factoryId !== factory.id) {
          throw new ValidationError('The factory quotation belongs to a different factory.', {
            sourceFactoryQuotationVersionId: 'Choose a quotation for the selected factory.'
          });
        }
        if (order.sourceInquiryId && source.factoryQuotation.inquiryId !== order.sourceInquiryId) {
          throw new ValidationError('The factory quotation belongs to a different inquiry.', {
            sourceFactoryQuotationVersionId: 'Choose a quotation for this order’s inquiry.'
          });
        }
        sourceFactoryVersionId = source.id;
      }

      const existing = await tx.productionOrder.findMany({
        where: { workspaceId, orderId: order.id, status: { not: 'CANCELLED' } },
        select: { quantity: true }
      });
      const allocated = existing.reduce((sum, row) => sum.plus(row.quantity), new Prisma.Decimal(0));
      const totalAfter = allocated.plus(quantity);
      if (totalAfter.greaterThan(order.quantity)) {
        throw new ConflictError(
          'Allocation exceeds the order quantity. Ordered ' + order.quantity.toString() + ', already allocated ' +
            allocated.toString() + ', requested ' + quantity.toString() + '.',
          'ALLOCATION_EXCEEDS_ORDER',
          { quantity: 'Maximum allocatable quantity is ' + round4(order.quantity.minus(allocated)).toString() + '.' }
        );
      }
      const productionOrderNo = await nextReference(tx, workspaceId, 'production_order', 'PRD');
      const defaultFactoryPoNo = data.factoryPoNo ?? (await nextReference(tx, workspaceId, 'factory_po', 'FPO'));
      const currency = data.currency ?? order.currency;
      const productionOrder = await tx.productionOrder.create({
        data: {
          workspaceId,
          orderId: order.id,
          productionOrderNo,
          factoryId: factory.id,
          factoryPoNo: defaultFactoryPoNo,
          factoryStyleNo: data.factoryStyleNo ?? order.styleNo,
          quantity,
          unitPrice: data.unitPrice === null || data.unitPrice === undefined ? null : toDecimal(data.unitPrice),
          currency,
          deliveryDate: data.deliveryDate ?? order.deliveryDate,
          shipmentDate: data.shipmentDate ?? order.shipmentDate,
          status: 'PLANNED',
          sourceFactoryQuotationVersionId: sourceFactoryVersionId,
          assignedMerchandiserId: data.assignedMerchandiserId ?? order.assignedMerchandiserId,
          createdBy: userId
        }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.production_order_allocated',
        eventType: 'FACTORY_ALLOCATED',
        title: 'Order ' + order.orderNo + ' allocated to ' + factory.name,
        summary: 'Production order ' + productionOrder.productionOrderNo + ' — ' + quantity.toString() + ' pcs, total allocated ' + totalAfter.toString() + ' of ' + order.quantity.toString(),
        inquiryId: order.sourceInquiryId,
        orderId: order.id,
        productionOrderId: productionOrder.id,
        entityType: 'PRODUCTION_ORDER',
        entityId: productionOrder.id,
        afterData: {
          productionOrderId: productionOrder.id,
          productionOrderNo: productionOrder.productionOrderNo,
          factoryId: factory.id,
          factoryPoNo: productionOrder.factoryPoNo,
          quantity: quantity.toString(),
          totalAllocated: totalAfter.toString(),
          orderQuantity: order.quantity.toString(),
          sourceFactoryQuotationVersionId: sourceFactoryVersionId,
          mode: access.workspace.mode as WorkspaceMode
        }
      });
      await generateTnaPlanInTx(tx, {
        workspaceId,
        orderId: order.id,
        productionOrderId: productionOrder.id,
        actorUserId: userId,
        timeZone: access.workspace.timezone
      });
      return productionOrder;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('The production order reference was already used. Please retry.', 'PRODUCTION_ORDER_CONFLICT');
    }
    throw error;
  }
}

export async function updateProductionOrder(
  userId: string,
  workspaceId: string,
  productionOrderId: string,
  input: {
    factoryPoNo?: string | null;
    factoryStyleNo?: string | null;
    unitPrice?: number | string | null;
    currency?: string | null;
    deliveryDate?: Date | string | null;
    shipmentDate?: Date | string | null;
    status?: string | null;
  }
) {
  requireUuid(productionOrderId, 'The production order could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'production_order.update',
    feature: 'module.orders',
    mode: 'write',
    workspaceMode: 'BUYING_HOUSE'
  });
  const parsed = z
    .object({
      factoryPoNo: optionalText(120, 'Factory PO number'),
      factoryStyleNo: optionalText(80, 'Factory style number'),
      unitPrice: optionalNumber('Factory unit price', { min: 0, max: 999999999999 }).optional(),
      currency: optionalCurrencyField,
      deliveryDate: optionalDateField,
      shipmentDate: optionalDateField,
      status: z.preprocess(
        (value) => (value === '' || value === undefined ? undefined : String(value).toUpperCase()),
        z.enum(PRODUCTION_ORDER_STATUSES).optional()
      )
    })
    .safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const productionOrder = await tx.productionOrder.findFirst({
      where: { id: productionOrderId, workspaceId },
      include: { order: { select: { id: true, orderNo: true, sourceInquiryId: true } } }
    });
    if (!productionOrder) throw new NotFoundError('The production order could not be found in this workspace.');
    const update: Prisma.ProductionOrderUpdateInput = {};
    if (data.factoryPoNo !== undefined) update.factoryPoNo = data.factoryPoNo;
    if (data.factoryStyleNo !== undefined) update.factoryStyleNo = data.factoryStyleNo;
    if (data.unitPrice !== undefined) update.unitPrice = data.unitPrice === null ? null : toDecimal(data.unitPrice);
    if (data.currency !== undefined) update.currency = data.currency;
    if (data.deliveryDate !== undefined) update.deliveryDate = data.deliveryDate;
    if (data.shipmentDate !== undefined) update.shipmentDate = data.shipmentDate;
    let statusChanged = false;
    if (data.status && data.status !== productionOrder.status) {
      if (!access.permissions.has('production_order.close') && (data.status === 'CANCELLED' || data.status === 'COMPLETED')) {
        throw new AppError('FORBIDDEN', 'You do not have permission to close or cancel a production order.', { httpStatus: 403 });
      }
      assertTransition(productionOrder.status, data.status, PRODUCTION_TRANSITIONS, 'Production order');
      update.status = data.status;
      statusChanged = true;
    }
    const updated = await tx.productionOrder.update({ where: { id: productionOrder.id }, data: update });
    const scheduleChanged =
      updated.shipmentDate?.getTime() !== productionOrder.shipmentDate?.getTime() ||
      updated.deliveryDate?.getTime() !== productionOrder.deliveryDate?.getTime();
    if (scheduleChanged) {
      await regenerateTnaPlanInTx(tx, {
        workspaceId,
        productionOrderId: productionOrder.id,
        actorUserId: userId,
        timeZone: access.workspace.timezone
      });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.production_order_updated',
      eventType: statusChanged ? 'PRODUCTION_ORDER_STATUS_CHANGED' : 'PRODUCTION_ORDER_UPDATED',
      title: 'Production order ' + productionOrder.productionOrderNo + ' updated' + (statusChanged ? ' to ' + updated.status : ''),
      summary: 'Factory PO ' + (updated.factoryPoNo ?? '—') + ', quantity ' + updated.quantity.toString(),
      inquiryId: productionOrder.order.sourceInquiryId,
      orderId: productionOrder.orderId,
      productionOrderId: productionOrder.id,
      entityType: 'PRODUCTION_ORDER',
      entityId: productionOrder.id,
      beforeData: { status: productionOrder.status, factoryPoNo: productionOrder.factoryPoNo, deliveryDate: productionOrder.deliveryDate },
      afterData: { status: updated.status, factoryPoNo: updated.factoryPoNo, deliveryDate: updated.deliveryDate }
    });
    return updated;
  });
}

export async function listProductionOrders(userId: string, workspaceId: string, orderId?: string | null) {
  if (orderId) requireUuid(orderId, 'The order could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'production_order.read',
    feature: 'module.orders'
  });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.productionOrder.findMany({
      where: { workspaceId, ...(orderId ? { orderId } : {}) },
      include: {
        order: { select: { id: true, orderNo: true, buyerPoNo: true, status: true } },
        factory: { select: { id: true, code: true, name: true, countryCode: true } },
        sourceFactoryQuotationVersion: {
          select: { id: true, versionNo: true, fobPrice: true, currency: true, leadTimeDays: true }
        }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
    })
  );
}

export async function getOrderActiveUsage(userId: string, workspaceId: string) {
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'order.read',
    feature: 'module.orders'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const active = await tx.order.count({
      where: { workspaceId, status: { in: ACTIVE_ORDER_STATUSES as unknown as string[] } }
    });
    const quota = access.entitlement.features['orders.active.max'];
    return {
      active,
      limit: quota?.enabled ? quota.limitValue : null,
      planCode: access.entitlement.plan?.code ?? null,
      planName: access.entitlement.plan?.name ?? null,
      subscriptionStatus: access.entitlement.access.subscriptionStatus
    };
  });
}

export function orderStatusLabel(status: string): string {
  return status
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export { requiredText };

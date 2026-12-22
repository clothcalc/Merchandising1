import { Prisma, type LabDipStatus, type MaterialBookingStatus, type MaterialProcessStatus, type TrimCategory } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  logWorkflowEvent,
  nextReference,
  optionalDateField,
  optionalNumber,
  requiredNumber,
  requireWorkflowAccess
} from './shared';
import {
  approvalDeadlineHint,
  computeDeliveryReconciliation,
  computeMaterialBookingStatus,
  toQuantityNumber
} from './materials-calc';
import { todayInTimeZone, addDaysToDateString } from './tna-calc';
import {
  createApprovalRequestInTx,
  submitApprovalRequestInTx
} from './approvals';

type Tx = Prisma.TransactionClient;

export const MATERIAL_PROCESS_STATUSES: MaterialProcessStatus[] = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'PASSED',
  'FAILED',
  'WAIVED'
];

export const MATERIAL_BOOKING_STATUSES: MaterialBookingStatus[] = [
  'PLANNED',
  'BOOKED',
  'IN_PRODUCTION',
  'IN_TRANSIT',
  'PARTIAL_DELIVERED',
  'DELIVERED',
  'SHORT',
  'CANCELLED'
];

export const TRIM_CATEGORIES: TrimCategory[] = [
  'ZIPPER',
  'BUTTON',
  'ELASTIC',
  'LABEL',
  'THREAD',
  'POLYBAG',
  'CARTON',
  'HANGTAG',
  'DRAWCORD',
  'BUCKLE',
  'GUM_TAPE',
  'PP_BELT',
  'ROPE',
  'OTHER'
];

export const LAB_DIP_STATUSES: LabDipStatus[] = [
  'PENDING',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'REVISION_REQUESTED',
  'CANCELLED'
];

function optionalUuid() {
  return z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value === null ? null : value),
    z.string().uuid('Select a valid record.').nullable().optional()
  );
}

function normalizeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

function dateString(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export async function requireMaterialsAccess(
  userId: string,
  workspaceId: string,
  permission: string,
  mode: 'read' | 'write' = 'read'
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  return requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: 'module.materials',
    mode
  });
}

async function loadProductionReference(tx: Tx, workspaceId: string, productionOrderId: string) {
  const production = await tx.productionOrder.findFirst({
    where: { id: productionOrderId, workspaceId },
    select: {
      id: true,
      productionOrderNo: true,
      orderId: true,
      assignedMerchandiserId: true,
      order: { select: { orderNo: true, sourceInquiryId: true, assignedMerchandiserId: true } }
    }
  });
  if (!production) throw new NotFoundError('The production order could not be found in this workspace.');
  return production;
}

async function validateSupplier(tx: Tx, workspaceId: string, supplierId: string | null | undefined) {
  if (!supplierId) return null;
  const supplier = await tx.supplier.findFirst({
    where: { id: supplierId, workspaceId },
    select: { id: true, name: true }
  });
  if (!supplier) throw new ValidationError('Select a supplier from this workspace.', { supplierId: 'Supplier not found.' });
  return supplier.id;
}

async function validateResponsible(tx: Tx, workspaceId: string, responsibleUserId: string | null | undefined) {
  if (!responsibleUserId) return null;
  const member = await tx.workspaceMembership.findFirst({
    where: { workspaceId, userId: responsibleUserId, status: 'ACTIVE' },
    select: { id: true }
  });
  if (!member) {
    throw new ValidationError('Select an active workspace member as responsible.', {
      responsibleUserId: 'Member not found in this workspace.'
    });
  }
  return responsibleUserId;
}

async function workspaceToday(tx: Tx, workspaceId: string): Promise<string> {
  const timeZone =
    (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
  return todayInTimeZone(timeZone);
}

// ---------------------------------------------------------------------------
// Fabric bookings
// ---------------------------------------------------------------------------

const fabricCreateSchema = z.object({
  productionOrderId: z.string().uuid('Select a production order.'),
  supplierId: optionalUuid(),
  fabricName: requiredText(200, 'Fabric name'),
  composition: optionalText(200, 'Composition'),
  construction: optionalText(200, 'Construction'),
  gsm: optionalNumber('GSM', { min: 0, max: 100000 }),
  color: optionalText(160, 'Color'),
  consumptionPerPiece: optionalNumber('Consumption per piece', { min: 0, max: 100000 }),
  requiredQuantity: requiredNumber('Required quantity', { positive: true, max: 999999999 }),
  unit: requiredText(30, 'Unit'),
  bookingDate: optionalDateField,
  requiredInHouseDate: optionalDateField,
  labDipRequired: z.boolean().optional(),
  bulkDyeingStatus: z.enum(MATERIAL_PROCESS_STATUSES as [MaterialProcessStatus, ...MaterialProcessStatus[]]).optional(),
  testingStatus: z.enum(MATERIAL_PROCESS_STATUSES as [MaterialProcessStatus, ...MaterialProcessStatus[]]).optional(),
  testingDate: optionalDateField,
  inspectionStatus: z.enum(MATERIAL_PROCESS_STATUSES as [MaterialProcessStatus, ...MaterialProcessStatus[]]).optional(),
  inspectionDate: optionalDateField,
  inHouseDate: optionalDateField,
  responsibleUserId: optionalUuid(),
  remarks: optionalText(4000, 'Remarks')
});

export type FabricBookingInput = z.input<typeof fabricCreateSchema>;

const fabricUpdateSchema = fabricCreateSchema
  .omit({ productionOrderId: true })
  .partial()
  .extend({
    status: z.enum(MATERIAL_BOOKING_STATUSES as [MaterialBookingStatus, ...MaterialBookingStatus[]]).optional()
  });

export type FabricBookingUpdateInput = z.input<typeof fabricUpdateSchema>;

const deliverySchema = z.object({
  deliveryDate: optionalDateField,
  receivedQuantity: requiredNumber('Received quantity', { positive: true, max: 999999999 }),
  acceptedQuantity: requiredNumber('Accepted quantity', { min: 0, max: 999999999 }),
  rejectedQuantity: requiredNumber('Rejected quantity', { min: 0, max: 999999999 }),
  referenceNo: optionalText(120, 'Reference number'),
  rejectedReason: optionalText(1000, 'Rejected reason'),
  remarks: optionalText(1000, 'Remarks')
});

export type MaterialDeliveryInput = z.input<typeof deliverySchema>;

function validateDeliveryQuantities(input: {
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  rejectedReason?: string | null;
}) {
  const received = toQuantityNumber(input.receivedQuantity);
  const accepted = toQuantityNumber(input.acceptedQuantity);
  const rejected = toQuantityNumber(input.rejectedQuantity);
  if (Math.abs(accepted + rejected - received) > 0.0001) {
    throw new ValidationError('Accepted and rejected quantities must add up to the received quantity.', {
      receivedQuantity: 'Accepted plus rejected must equal received quantity.'
    });
  }
  if (rejected > 0 && !input.rejectedReason) {
    throw new ValidationError('Enter a reason for rejected quantity.', {
      rejectedReason: 'Rejected reason is required when rejected quantity is greater than zero.'
    });
  }
  return { received, accepted, rejected };
}

export async function createFabricBooking(userId: string, workspaceId: string, input: FabricBookingInput) {
  await requireMaterialsAccess(userId, workspaceId, 'fabric_booking.create', 'write');
  const parsed = fabricCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const production = await loadProductionReference(tx, workspaceId, data.productionOrderId);
    await validateSupplier(tx, workspaceId, data.supplierId);
    await validateResponsible(tx, workspaceId, data.responsibleUserId);
    const bookingNo = await nextReference(tx, workspaceId, 'fabric_booking', 'FAB');
    const booking = await tx.fabricBooking.create({
      data: {
        workspaceId,
        fabricBookingNo: bookingNo,
        orderId: production.orderId,
        productionOrderId: production.id,
        supplierId: data.supplierId ?? null,
        fabricName: data.fabricName,
        composition: data.composition ?? null,
        construction: data.construction ?? null,
        gsm: data.gsm === null || data.gsm === undefined ? null : new Prisma.Decimal(data.gsm),
        color: data.color ?? null,
        consumptionPerPiece:
          data.consumptionPerPiece === null || data.consumptionPerPiece === undefined
            ? null
            : new Prisma.Decimal(data.consumptionPerPiece),
        requiredQuantity: new Prisma.Decimal(data.requiredQuantity),
        unit: data.unit,
        bookingDate: normalizeDate(data.bookingDate),
        requiredInHouseDate: normalizeDate(data.requiredInHouseDate),
        labDipRequired: data.labDipRequired ?? false,
        bulkDyeingStatus: data.bulkDyeingStatus ?? 'NOT_STARTED',
        testingStatus: data.testingStatus ?? 'NOT_STARTED',
        testingDate: normalizeDate(data.testingDate),
        inspectionStatus: data.inspectionStatus ?? 'NOT_STARTED',
        inspectionDate: normalizeDate(data.inspectionDate),
        inHouseDate: normalizeDate(data.inHouseDate),
        status: 'PLANNED',
        responsibleUserId: data.responsibleUserId ?? production.assignedMerchandiserId ?? production.order.assignedMerchandiserId,
        remarks: data.remarks ?? null,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.fabric_booking_created',
      eventType: 'FABRIC_BOOKING_CREATED',
      title: 'Fabric booking created: ' + booking.fabricName,
      summary:
        booking.fabricBookingNo + ' - required ' + data.requiredQuantity + ' ' + data.unit +
        (data.requiredInHouseDate ? ' - required in-house ' + dateString(normalizeDate(data.requiredInHouseDate)) : ''),
      inquiryId: production.order.sourceInquiryId,
      orderId: production.orderId,
      productionOrderId: production.id,
      entityType: 'FABRIC_BOOKING',
      entityId: booking.id,
      afterData: {
        fabricBookingNo: booking.fabricBookingNo,
        fabricName: booking.fabricName,
        requiredQuantity: data.requiredQuantity,
        unit: booking.unit
      }
    });
    return { id: booking.id, fabricBookingNo: booking.fabricBookingNo };
  });
}

export async function updateFabricBooking(
  userId: string,
  workspaceId: string,
  bookingId: string,
  input: FabricBookingUpdateInput
) {
  requireUuid(bookingId, 'The fabric booking could not be found.');
  await requireMaterialsAccess(userId, workspaceId, 'fabric_booking.update', 'write');
  const parsed = fabricUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const booking = await tx.fabricBooking.findFirst({
      where: { id: bookingId, workspaceId },
      include: {
        deliveries: true,
        order: { select: { sourceInquiryId: true } },
        productionOrder: { select: { assignedMerchandiserId: true, order: { select: { assignedMerchandiserId: true } } } }
      }
    });
    if (!booking) throw new NotFoundError('The fabric booking could not be found in this workspace.');
    if (data.supplierId !== undefined) await validateSupplier(tx, workspaceId, data.supplierId);
    if (data.responsibleUserId !== undefined) await validateResponsible(tx, workspaceId, data.responsibleUserId);
    const today = await workspaceToday(tx, workspaceId);
    const update: Prisma.FabricBookingUncheckedUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changed: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changed.push(field);
    };
    if (data.supplierId !== undefined && (data.supplierId ?? null) !== booking.supplierId) {
      update.supplierId = data.supplierId ?? null;
      track('supplierId', booking.supplierId, data.supplierId ?? null);
    }
    if (data.fabricName !== undefined && data.fabricName !== booking.fabricName) {
      update.fabricName = data.fabricName;
      track('fabricName', booking.fabricName, data.fabricName);
    }
    if (data.composition !== undefined && (data.composition ?? null) !== booking.composition) {
      update.composition = data.composition ?? null;
      track('composition', booking.composition, data.composition ?? null);
    }
    if (data.construction !== undefined && (data.construction ?? null) !== booking.construction) {
      update.construction = data.construction ?? null;
      track('construction', booking.construction, data.construction ?? null);
    }
    if (data.color !== undefined && (data.color ?? null) !== booking.color) {
      update.color = data.color ?? null;
      track('color', booking.color, data.color ?? null);
    }
    if (data.unit !== undefined && data.unit !== booking.unit) {
      update.unit = data.unit;
      track('unit', booking.unit, data.unit);
    }
    if (data.remarks !== undefined && (data.remarks ?? null) !== booking.remarks) {
      update.remarks = data.remarks ?? null;
      track('remarks', booking.remarks, data.remarks ?? null);
    }
    if (data.gsm !== undefined) {
      const next = data.gsm === null || data.gsm === undefined ? null : new Prisma.Decimal(data.gsm);
      if ((booking.gsm ? Number(booking.gsm.toString()) : null) !== (next ? Number(next.toString()) : null)) {
        update.gsm = next;
        track('gsm', booking.gsm ? booking.gsm.toString() : null, next ? next.toString() : null);
      }
    }
    if (data.consumptionPerPiece !== undefined) {
      const next = data.consumptionPerPiece === null || data.consumptionPerPiece === undefined ? null : new Prisma.Decimal(data.consumptionPerPiece);
      if ((booking.consumptionPerPiece ? Number(booking.consumptionPerPiece.toString()) : null) !== (next ? Number(next.toString()) : null)) {
        update.consumptionPerPiece = next;
        track('consumptionPerPiece', booking.consumptionPerPiece ? booking.consumptionPerPiece.toString() : null, next ? next.toString() : null);
      }
    }
    if (data.requiredQuantity !== undefined) {
      const next = new Prisma.Decimal(data.requiredQuantity);
      if (booking.requiredQuantity.toString() !== next.toString()) {
        update.requiredQuantity = next;
        track('requiredQuantity', booking.requiredQuantity.toString(), next.toString());
      }
    }
    for (const field of ['bookingDate', 'requiredInHouseDate', 'testingDate', 'inspectionDate', 'inHouseDate'] as const) {
      if (data[field] !== undefined) {
        const next = normalizeDate(data[field]);
        if (dateString(booking[field]) !== dateString(next)) {
          update[field] = next;
          track(field, dateString(booking[field]), dateString(next));
        }
      }
    }
    if (data.labDipRequired !== undefined && data.labDipRequired !== booking.labDipRequired) {
      update.labDipRequired = data.labDipRequired;
      track('labDipRequired', booking.labDipRequired, data.labDipRequired);
    }
    for (const field of ['bulkDyeingStatus', 'testingStatus', 'inspectionStatus'] as const) {
      if (data[field] !== undefined && data[field] !== booking[field]) {
        update[field] = data[field];
        track(field, booking[field], data[field]);
      }
    }
    if (data.responsibleUserId !== undefined && (data.responsibleUserId ?? null) !== booking.responsibleUserId) {
      update.responsibleUserId = data.responsibleUserId ?? null;
      track('responsibleUserId', booking.responsibleUserId, data.responsibleUserId ?? null);
    }
    const nextRequired = data.requiredQuantity !== undefined ? data.requiredQuantity : Number(booking.requiredQuantity.toString());
    const nextDue =
      data.requiredInHouseDate !== undefined ? normalizeDate(data.requiredInHouseDate) : booking.requiredInHouseDate;
    const baseStatus: MaterialBookingStatus =
      data.status ??
      (booking.status === 'CANCELLED'
        ? 'CANCELLED'
        : ['PARTIAL_DELIVERED', 'DELIVERED', 'SHORT'].includes(booking.status)
          ? 'BOOKED'
          : booking.status);
    const nextStatus = computeMaterialBookingStatus(baseStatus, nextRequired, booking.deliveries, {
      today,
      requiredInHouseDate: nextDue
    });
    if (nextStatus !== booking.status) {
      update.status = nextStatus;
      track('status', booking.status, nextStatus);
    }
    if (changed.length === 0) return booking;
    const updated = await tx.fabricBooking.update({ where: { id: booking.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.fabric_booking_updated',
      eventType: 'FABRIC_BOOKING_UPDATED',
      title: 'Fabric booking updated: ' + updated.fabricName,
      summary: updated.fabricBookingNo + ': ' + changed.join(', '),
      inquiryId: booking.order.sourceInquiryId,
      orderId: updated.orderId,
      productionOrderId: updated.productionOrderId,
      entityType: 'FABRIC_BOOKING',
      entityId: updated.id,
      beforeData: before,
      afterData: after
    });
    return updated;
  });
}

export type FabricBookingView = Awaited<ReturnType<typeof getFabricBooking>>;

function decorateFabricBooking<T extends { requiredQuantity: Prisma.Decimal | number; deliveries: Array<{ receivedQuantity: Prisma.Decimal | number; acceptedQuantity: Prisma.Decimal | number; rejectedQuantity: Prisma.Decimal | number; deliveryDate: Date | string }>; requiredInHouseDate: Date | null; status: MaterialBookingStatus }>(
  booking: T,
  today: string
) {
  const reconciliation = computeDeliveryReconciliation(booking.requiredQuantity, booking.deliveries);
  const baseStatus: MaterialBookingStatus =
    booking.status === 'CANCELLED'
      ? 'CANCELLED'
      : reconciliation.deliveryCount > 0
        ? 'BOOKED'
        : booking.status;
  const derivedStatus = computeMaterialBookingStatus(baseStatus, booking.requiredQuantity, booking.deliveries, {
    today,
    requiredInHouseDate: booking.requiredInHouseDate
  });
  const due = dateString(booking.requiredInHouseDate);
  const isOverdue = !!due && due < today && derivedStatus !== 'DELIVERED' && derivedStatus !== 'CANCELLED';
  return {
    ...booking,
    reconciliation,
    derivedStatus,
    isOverdue,
    requiredQuantity: toQuantityNumber(booking.requiredQuantity),
    deliveries: booking.deliveries.map((delivery) => ({
      ...delivery,
      receivedQuantity: toQuantityNumber(delivery.receivedQuantity),
      acceptedQuantity: toQuantityNumber(delivery.acceptedQuantity),
      rejectedQuantity: toQuantityNumber(delivery.rejectedQuantity)
    }))
  };
}

export async function recordFabricDelivery(
  userId: string,
  workspaceId: string,
  bookingId: string,
  input: MaterialDeliveryInput
) {
  requireUuid(bookingId, 'The fabric booking could not be found.');
  await requireMaterialsAccess(userId, workspaceId, 'fabric_booking.update', 'write');
  const parsed = deliverySchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const quantities = validateDeliveryQuantities({
    receivedQuantity: data.receivedQuantity,
    acceptedQuantity: data.acceptedQuantity,
    rejectedQuantity: data.rejectedQuantity,
    rejectedReason: data.rejectedReason
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const booking = await tx.fabricBooking.findFirst({
      where: { id: bookingId, workspaceId },
      include: {
        deliveries: true,
        order: { select: { sourceInquiryId: true, orderNo: true } },
        productionOrder: { select: { productionOrderNo: true } }
      }
    });
    if (!booking) throw new NotFoundError('The fabric booking could not be found in this workspace.');
    if (booking.status === 'CANCELLED') {
      throw new ConflictError('A cancelled fabric booking cannot receive deliveries.', 'MATERIAL_BOOKING_CANCELLED');
    }
    const today = await workspaceToday(tx, workspaceId);
    const deliveryDate = normalizeDate(data.deliveryDate) ?? new Date(today + 'T00:00:00.000Z');
    const delivery = await tx.fabricDelivery.create({
      data: {
        workspaceId,
        fabricBookingId: booking.id,
        deliveryDate,
        receivedQuantity: new Prisma.Decimal(quantities.received),
        acceptedQuantity: new Prisma.Decimal(quantities.accepted),
        rejectedQuantity: new Prisma.Decimal(quantities.rejected),
        referenceNo: data.referenceNo ?? null,
        rejectedReason: data.rejectedReason ?? null,
        remarks: data.remarks ?? null,
        recordedBy: userId
      }
    });
    const deliveries = [...booking.deliveries, delivery];
    const nextStatus = computeMaterialBookingStatus('BOOKED', booking.requiredQuantity, deliveries, {
      today,
      requiredInHouseDate: booking.requiredInHouseDate
    });
    const reconciliation = computeDeliveryReconciliation(booking.requiredQuantity, deliveries);
    const inHouseDate =
      quantities.accepted > 0 && !booking.inHouseDate
        ? deliveryDate
        : booking.inHouseDate;
    await tx.fabricBooking.update({
      where: { id: booking.id },
      data: { status: nextStatus, inHouseDate }
    });
    if (quantities.accepted > 0 && (!inHouseDate || deliveryDate > inHouseDate)) {
      await tx.fabricBooking.update({ where: { id: booking.id }, data: { inHouseDate: deliveryDate } });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.fabric_delivery_recorded',
      eventType: 'FABRIC_DELIVERY_RECORDED',
      title: 'Fabric delivery recorded: ' + booking.fabricName,
      summary:
        booking.fabricBookingNo + ' - received ' + quantities.received + ' / accepted ' + quantities.accepted +
        ' / rejected ' + quantities.rejected + ' - shortage ' + reconciliation.shortageQuantity,
      inquiryId: booking.order.sourceInquiryId,
      orderId: booking.orderId,
      productionOrderId: booking.productionOrderId,
      entityType: 'FABRIC_BOOKING',
      entityId: booking.id,
      afterData: {
        deliveryId: delivery.id,
        receivedQuantity: quantities.received,
        acceptedQuantity: quantities.accepted,
        rejectedQuantity: quantities.rejected,
        shortageQuantity: reconciliation.shortageQuantity,
        status: nextStatus
      }
    });
    return {
      id: delivery.id,
      bookingId: booking.id,
      status: nextStatus,
      reconciliation,
      deliveryDate: deliveryDate.toISOString().slice(0, 10)
    };
  });
}

export async function getFabricBooking(userId: string, workspaceId: string, bookingId: string) {
  requireUuid(bookingId, 'The fabric booking could not be found.');
  const access = await requireMaterialsAccess(userId, workspaceId, 'fabric_booking.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const booking = await tx.fabricBooking.findFirst({
      where: { id: bookingId, workspaceId },
      include: {
        order: { select: { id: true, orderNo: true, buyerPoNo: true, sourceInquiryId: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        supplier: { select: { id: true, code: true, name: true } },
        deliveries: { orderBy: [{ deliveryDate: 'asc' }, { createdAt: 'asc' }] },
        labDips: {
          orderBy: { createdAt: 'desc' },
          include: {
            rounds: { orderBy: { roundNo: 'desc' }, include: { approvalRequest: { select: { id: true, approvalNo: true, status: true, deadline: true } } } }
          }
        },
        approvalRequest: { select: { id: true, approvalNo: true, status: true, deadline: true } }
      }
    });
    if (!booking) throw new NotFoundError('The fabric booking could not be found in this workspace.');
    const decorated = decorateFabricBooking(booking, today);
    const memberIds = Array.from(
      new Set([booking.responsibleUserId, booking.createdBy].filter((value): value is string => Boolean(value)))
    );
    const users = memberIds.length
      ? await tx.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, name: true } })
      : [];
    const names = new Map(users.map((user) => [user.id, user.name]));
    return {
      ...decorated,
      today,
      responsibleName: booking.responsibleUserId ? names.get(booking.responsibleUserId) ?? null : null,
      createdByName: booking.createdBy ? names.get(booking.createdBy) ?? null : null,
      latestLabDipStatus: booking.labDips[0]?.status ?? null
    };
  });
}

export async function listFabricBookings(
  userId: string,
  workspaceId: string,
  filters: {
    orderId?: string | null;
    productionOrderId?: string | null;
    status?: string | null;
    supplierId?: string | null;
    shortageOnly?: boolean;
    search?: string | null;
    limit?: number;
  } = {}
) {
  const access = await requireMaterialsAccess(userId, workspaceId, 'fabric_booking.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  if (filters.supplierId) requireUuid(filters.supplierId, 'The supplier could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (MATERIAL_BOOKING_STATUSES as string[]).includes(statusRaw) ? statusRaw : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 1000);
  return withTenant(workspaceId, userId, async (tx) => {
    const bookings = await tx.fabricBooking.findMany({
      where: {
        workspaceId,
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(status ? { status: status as MaterialBookingStatus } : {}),
        ...(search
          ? {
              OR: [
                { fabricBookingNo: { contains: search, mode: 'insensitive' } },
                { fabricName: { contains: search, mode: 'insensitive' } },
                { composition: { contains: search, mode: 'insensitive' } },
                { color: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { productionOrder: { productionOrderNo: { contains: search, mode: 'insensitive' } } }
              ]
            }
          : {})
      },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        supplier: { select: { id: true, code: true, name: true } },
        deliveries: { orderBy: [{ deliveryDate: 'asc' }, { createdAt: 'asc' }] },
        approvalRequest: { select: { id: true, approvalNo: true, status: true, deadline: true } }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    let items = bookings.map((booking) => decorateFabricBooking(booking, today));
    if (status) items = items.filter((item) => item.derivedStatus === status);
    if (filters.shortageOnly) items = items.filter((item) => item.reconciliation.hasShortage);
    return {
      today,
      items,
      total: items.length,
      summary: {
        total: items.length,
        shortage: items.filter((item) => item.reconciliation.hasShortage).length,
        partial: items.filter((item) => item.derivedStatus === 'PARTIAL_DELIVERED').length,
        delivered: items.filter((item) => item.derivedStatus === 'DELIVERED').length,
        overdue: items.filter((item) => item.isOverdue).length,
        delayed: items.filter((item) => item.isOverdue && item.reconciliation.hasShortage).length
      }
    };
  });
}

// ---------------------------------------------------------------------------
// Trim bookings
// ---------------------------------------------------------------------------

const trimCreateSchema = z.object({
  productionOrderId: z.string().uuid('Select a production order.'),
  supplierId: optionalUuid(),
  trimCategory: z.enum(TRIM_CATEGORIES as [TrimCategory, ...TrimCategory[]]),
  itemName: requiredText(200, 'Trim item name'),
  description: optionalText(2000, 'Description'),
  requiredQuantity: requiredNumber('Required quantity', { positive: true, max: 999999999 }),
  unit: requiredText(30, 'Unit'),
  bookingDate: optionalDateField,
  requiredInHouseDate: optionalDateField,
  productionStatus: z.enum(MATERIAL_PROCESS_STATUSES as [MaterialProcessStatus, ...MaterialProcessStatus[]]).optional(),
  inspectionStatus: z.enum(MATERIAL_PROCESS_STATUSES as [MaterialProcessStatus, ...MaterialProcessStatus[]]).optional(),
  inspectionDate: optionalDateField,
  inHouseDate: optionalDateField,
  responsibleUserId: optionalUuid(),
  remarks: optionalText(4000, 'Remarks')
});

export type TrimBookingInput = z.input<typeof trimCreateSchema>;

const trimUpdateSchema = trimCreateSchema
  .omit({ productionOrderId: true })
  .partial()
  .extend({
    status: z.enum(MATERIAL_BOOKING_STATUSES as [MaterialBookingStatus, ...MaterialBookingStatus[]]).optional()
  });

export type TrimBookingUpdateInput = z.input<typeof trimUpdateSchema>;

export async function createTrimBooking(userId: string, workspaceId: string, input: TrimBookingInput) {
  await requireMaterialsAccess(userId, workspaceId, 'trim_booking.create', 'write');
  const parsed = trimCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const production = await loadProductionReference(tx, workspaceId, data.productionOrderId);
    await validateSupplier(tx, workspaceId, data.supplierId);
    await validateResponsible(tx, workspaceId, data.responsibleUserId);
    const bookingNo = await nextReference(tx, workspaceId, 'trim_booking', 'TRM');
    const booking = await tx.trimBooking.create({
      data: {
        workspaceId,
        trimBookingNo: bookingNo,
        orderId: production.orderId,
        productionOrderId: production.id,
        supplierId: data.supplierId ?? null,
        trimCategory: data.trimCategory,
        itemName: data.itemName,
        description: data.description ?? null,
        requiredQuantity: new Prisma.Decimal(data.requiredQuantity),
        unit: data.unit,
        bookingDate: normalizeDate(data.bookingDate),
        requiredInHouseDate: normalizeDate(data.requiredInHouseDate),
        productionStatus: data.productionStatus ?? 'NOT_STARTED',
        inspectionStatus: data.inspectionStatus ?? 'NOT_STARTED',
        inspectionDate: normalizeDate(data.inspectionDate),
        inHouseDate: normalizeDate(data.inHouseDate),
        status: 'PLANNED',
        responsibleUserId: data.responsibleUserId ?? production.assignedMerchandiserId ?? production.order.assignedMerchandiserId,
        remarks: data.remarks ?? null,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.trim_booking_created',
      eventType: 'TRIM_BOOKING_CREATED',
      title: 'Trim booking created: ' + booking.itemName,
      summary:
        booking.trimBookingNo + ' - required ' + data.requiredQuantity + ' ' + data.unit +
        (data.requiredInHouseDate ? ' - required in-house ' + dateString(normalizeDate(data.requiredInHouseDate)) : ''),
      inquiryId: production.order.sourceInquiryId,
      orderId: production.orderId,
      productionOrderId: production.id,
      entityType: 'TRIM_BOOKING',
      entityId: booking.id,
      afterData: {
        trimBookingNo: booking.trimBookingNo,
        itemName: booking.itemName,
        trimCategory: booking.trimCategory,
        requiredQuantity: data.requiredQuantity,
        unit: booking.unit
      }
    });
    return { id: booking.id, trimBookingNo: booking.trimBookingNo };
  });
}

export async function updateTrimBooking(
  userId: string,
  workspaceId: string,
  bookingId: string,
  input: TrimBookingUpdateInput
) {
  requireUuid(bookingId, 'The trim booking could not be found.');
  await requireMaterialsAccess(userId, workspaceId, 'trim_booking.update', 'write');
  const parsed = trimUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const booking = await tx.trimBooking.findFirst({
      where: { id: bookingId, workspaceId },
      include: { deliveries: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!booking) throw new NotFoundError('The trim booking could not be found in this workspace.');
    if (data.supplierId !== undefined) await validateSupplier(tx, workspaceId, data.supplierId);
    if (data.responsibleUserId !== undefined) await validateResponsible(tx, workspaceId, data.responsibleUserId);
    const today = await workspaceToday(tx, workspaceId);
    const update: Prisma.TrimBookingUncheckedUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changed: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changed.push(field);
    };
    if (data.supplierId !== undefined && (data.supplierId ?? null) !== booking.supplierId) {
      update.supplierId = data.supplierId ?? null;
      track('supplierId', booking.supplierId, data.supplierId ?? null);
    }
    if (data.itemName !== undefined && data.itemName !== booking.itemName) {
      update.itemName = data.itemName;
      track('itemName', booking.itemName, data.itemName);
    }
    if (data.description !== undefined && (data.description ?? null) !== booking.description) {
      update.description = data.description ?? null;
      track('description', booking.description, data.description ?? null);
    }
    if (data.unit !== undefined && data.unit !== booking.unit) {
      update.unit = data.unit;
      track('unit', booking.unit, data.unit);
    }
    if (data.remarks !== undefined && (data.remarks ?? null) !== booking.remarks) {
      update.remarks = data.remarks ?? null;
      track('remarks', booking.remarks, data.remarks ?? null);
    }
    if (data.trimCategory !== undefined && data.trimCategory !== booking.trimCategory) {
      update.trimCategory = data.trimCategory;
      track('trimCategory', booking.trimCategory, data.trimCategory);
    }
    if (data.requiredQuantity !== undefined) {
      const next = new Prisma.Decimal(data.requiredQuantity);
      if (booking.requiredQuantity.toString() !== next.toString()) {
        update.requiredQuantity = next;
        track('requiredQuantity', booking.requiredQuantity.toString(), next.toString());
      }
    }
    for (const field of ['bookingDate', 'requiredInHouseDate', 'inspectionDate', 'inHouseDate'] as const) {
      if (data[field] !== undefined) {
        const next = normalizeDate(data[field]);
        if (dateString(booking[field]) !== dateString(next)) {
          update[field] = next;
          track(field, dateString(booking[field]), dateString(next));
        }
      }
    }
    for (const field of ['productionStatus', 'inspectionStatus'] as const) {
      if (data[field] !== undefined && data[field] !== booking[field]) {
        update[field] = data[field];
        track(field, booking[field], data[field]);
      }
    }
    if (data.responsibleUserId !== undefined && (data.responsibleUserId ?? null) !== booking.responsibleUserId) {
      update.responsibleUserId = data.responsibleUserId ?? null;
      track('responsibleUserId', booking.responsibleUserId, data.responsibleUserId ?? null);
    }
    const nextRequired = data.requiredQuantity !== undefined ? data.requiredQuantity : Number(booking.requiredQuantity.toString());
    const nextDue =
      data.requiredInHouseDate !== undefined ? normalizeDate(data.requiredInHouseDate) : booking.requiredInHouseDate;
    const baseStatus: MaterialBookingStatus =
      data.status ??
      (booking.status === 'CANCELLED'
        ? 'CANCELLED'
        : ['PARTIAL_DELIVERED', 'DELIVERED', 'SHORT'].includes(booking.status)
          ? 'BOOKED'
          : booking.status);
    const nextStatus = computeMaterialBookingStatus(baseStatus, nextRequired, booking.deliveries, {
      today,
      requiredInHouseDate: nextDue
    });
    if (nextStatus !== booking.status) {
      update.status = nextStatus;
      track('status', booking.status, nextStatus);
    }
    if (changed.length === 0) return booking;
    const updated = await tx.trimBooking.update({ where: { id: booking.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.trim_booking_updated',
      eventType: 'TRIM_BOOKING_UPDATED',
      title: 'Trim booking updated: ' + updated.itemName,
      summary: updated.trimBookingNo + ': ' + changed.join(', '),
      inquiryId: booking.order.sourceInquiryId,
      orderId: updated.orderId,
      productionOrderId: updated.productionOrderId,
      entityType: 'TRIM_BOOKING',
      entityId: updated.id,
      beforeData: before,
      afterData: after
    });
    return updated;
  });
}

function decorateTrimBooking<T extends { requiredQuantity: Prisma.Decimal | number; deliveries: Array<{ receivedQuantity: Prisma.Decimal | number; acceptedQuantity: Prisma.Decimal | number; rejectedQuantity: Prisma.Decimal | number; deliveryDate: Date | string }>; requiredInHouseDate: Date | null; status: MaterialBookingStatus }>(
  booking: T,
  today: string
) {
  const reconciliation = computeDeliveryReconciliation(booking.requiredQuantity, booking.deliveries);
  const baseStatus: MaterialBookingStatus =
    booking.status === 'CANCELLED'
      ? 'CANCELLED'
      : reconciliation.deliveryCount > 0
        ? 'BOOKED'
        : booking.status;
  const derivedStatus = computeMaterialBookingStatus(baseStatus, booking.requiredQuantity, booking.deliveries, {
    today,
    requiredInHouseDate: booking.requiredInHouseDate
  });
  const due = dateString(booking.requiredInHouseDate);
  const isOverdue = !!due && due < today && derivedStatus !== 'DELIVERED' && derivedStatus !== 'CANCELLED';
  return {
    ...booking,
    reconciliation,
    derivedStatus,
    isOverdue,
    requiredQuantity: toQuantityNumber(booking.requiredQuantity),
    deliveries: booking.deliveries.map((delivery) => ({
      ...delivery,
      receivedQuantity: toQuantityNumber(delivery.receivedQuantity),
      acceptedQuantity: toQuantityNumber(delivery.acceptedQuantity),
      rejectedQuantity: toQuantityNumber(delivery.rejectedQuantity)
    }))
  };
}

export async function recordTrimDelivery(
  userId: string,
  workspaceId: string,
  bookingId: string,
  input: MaterialDeliveryInput
) {
  requireUuid(bookingId, 'The trim booking could not be found.');
  await requireMaterialsAccess(userId, workspaceId, 'trim_booking.update', 'write');
  const parsed = deliverySchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const quantities = validateDeliveryQuantities({
    receivedQuantity: data.receivedQuantity,
    acceptedQuantity: data.acceptedQuantity,
    rejectedQuantity: data.rejectedQuantity,
    rejectedReason: data.rejectedReason
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const booking = await tx.trimBooking.findFirst({
      where: { id: bookingId, workspaceId },
      include: {
        deliveries: true,
        order: { select: { sourceInquiryId: true, orderNo: true } },
        productionOrder: { select: { productionOrderNo: true } }
      }
    });
    if (!booking) throw new NotFoundError('The trim booking could not be found in this workspace.');
    if (booking.status === 'CANCELLED') {
      throw new ConflictError('A cancelled trim booking cannot receive deliveries.', 'MATERIAL_BOOKING_CANCELLED');
    }
    const today = await workspaceToday(tx, workspaceId);
    const deliveryDate = normalizeDate(data.deliveryDate) ?? new Date(today + 'T00:00:00.000Z');
    const delivery = await tx.trimDelivery.create({
      data: {
        workspaceId,
        trimBookingId: booking.id,
        deliveryDate,
        receivedQuantity: new Prisma.Decimal(quantities.received),
        acceptedQuantity: new Prisma.Decimal(quantities.accepted),
        rejectedQuantity: new Prisma.Decimal(quantities.rejected),
        referenceNo: data.referenceNo ?? null,
        rejectedReason: data.rejectedReason ?? null,
        remarks: data.remarks ?? null,
        recordedBy: userId
      }
    });
    const deliveries = [...booking.deliveries, delivery];
    const nextStatus = computeMaterialBookingStatus('BOOKED', booking.requiredQuantity, deliveries, {
      today,
      requiredInHouseDate: booking.requiredInHouseDate
    });
    const reconciliation = computeDeliveryReconciliation(booking.requiredQuantity, deliveries);
    let inHouseDate = booking.inHouseDate;
    if (quantities.accepted > 0 && (!inHouseDate || deliveryDate > inHouseDate)) inHouseDate = deliveryDate;
    await tx.trimBooking.update({
      where: { id: booking.id },
      data: { status: nextStatus, inHouseDate }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.trim_delivery_recorded',
      eventType: 'TRIM_DELIVERY_RECORDED',
      title: 'Trim delivery recorded: ' + booking.itemName,
      summary:
        booking.trimBookingNo + ' - received ' + quantities.received + ' / accepted ' + quantities.accepted +
        ' / rejected ' + quantities.rejected + ' - shortage ' + reconciliation.shortageQuantity,
      inquiryId: booking.order.sourceInquiryId,
      orderId: booking.orderId,
      productionOrderId: booking.productionOrderId,
      entityType: 'TRIM_BOOKING',
      entityId: booking.id,
      afterData: {
        deliveryId: delivery.id,
        receivedQuantity: quantities.received,
        acceptedQuantity: quantities.accepted,
        rejectedQuantity: quantities.rejected,
        shortageQuantity: reconciliation.shortageQuantity,
        status: nextStatus
      }
    });
    return {
      id: delivery.id,
      bookingId: booking.id,
      status: nextStatus,
      reconciliation,
      deliveryDate: deliveryDate.toISOString().slice(0, 10)
    };
  });
}

export async function getTrimBooking(userId: string, workspaceId: string, bookingId: string) {
  requireUuid(bookingId, 'The trim booking could not be found.');
  const access = await requireMaterialsAccess(userId, workspaceId, 'trim_booking.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const booking = await tx.trimBooking.findFirst({
      where: { id: bookingId, workspaceId },
      include: {
        order: { select: { id: true, orderNo: true, buyerPoNo: true, sourceInquiryId: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        supplier: { select: { id: true, code: true, name: true } },
        deliveries: { orderBy: [{ deliveryDate: 'asc' }, { createdAt: 'asc' }] },
        approvalRequest: { select: { id: true, approvalNo: true, status: true, deadline: true } }
      }
    });
    if (!booking) throw new NotFoundError('The trim booking could not be found in this workspace.');
    const decorated = decorateTrimBooking(booking, today);
    const memberIds = Array.from(
      new Set([booking.responsibleUserId, booking.createdBy].filter((value): value is string => Boolean(value)))
    );
    const users = memberIds.length
      ? await tx.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, name: true } })
      : [];
    const names = new Map(users.map((user) => [user.id, user.name]));
    return {
      ...decorated,
      today,
      responsibleName: booking.responsibleUserId ? names.get(booking.responsibleUserId) ?? null : null,
      createdByName: booking.createdBy ? names.get(booking.createdBy) ?? null : null
    };
  });
}

export async function listTrimBookings(
  userId: string,
  workspaceId: string,
  filters: {
    orderId?: string | null;
    productionOrderId?: string | null;
    status?: string | null;
    supplierId?: string | null;
    trimCategory?: string | null;
    shortageOnly?: boolean;
    search?: string | null;
    limit?: number;
  } = {}
) {
  const access = await requireMaterialsAccess(userId, workspaceId, 'trim_booking.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  if (filters.supplierId) requireUuid(filters.supplierId, 'The supplier could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (MATERIAL_BOOKING_STATUSES as string[]).includes(statusRaw) ? statusRaw : null;
  const categoryRaw = (filters.trimCategory ?? '').toUpperCase();
  const trimCategory = (TRIM_CATEGORIES as string[]).includes(categoryRaw) ? (categoryRaw as TrimCategory) : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 1000);
  return withTenant(workspaceId, userId, async (tx) => {
    const bookings = await tx.trimBooking.findMany({
      where: {
        workspaceId,
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(trimCategory ? { trimCategory } : {}),
        ...(status ? { status: status as MaterialBookingStatus } : {}),
        ...(search
          ? {
              OR: [
                { trimBookingNo: { contains: search, mode: 'insensitive' } },
                { itemName: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { productionOrder: { productionOrderNo: { contains: search, mode: 'insensitive' } } }
              ]
            }
          : {})
      },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        supplier: { select: { id: true, code: true, name: true } },
        deliveries: { orderBy: [{ deliveryDate: 'asc' }, { createdAt: 'asc' }] },
        approvalRequest: { select: { id: true, approvalNo: true, status: true, deadline: true } }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    let items = bookings.map((booking) => decorateTrimBooking(booking, today));
    if (status) items = items.filter((item) => item.derivedStatus === status);
    if (filters.shortageOnly) items = items.filter((item) => item.reconciliation.hasShortage);
    return {
      today,
      items,
      total: items.length,
      summary: {
        total: items.length,
        shortage: items.filter((item) => item.reconciliation.hasShortage).length,
        partial: items.filter((item) => item.derivedStatus === 'PARTIAL_DELIVERED').length,
        delivered: items.filter((item) => item.derivedStatus === 'DELIVERED').length,
        overdue: items.filter((item) => item.isOverdue).length,
        delayed: items.filter((item) => item.isOverdue && item.reconciliation.hasShortage).length
      }
    };
  });
}

// ---------------------------------------------------------------------------
// Lab dips
// ---------------------------------------------------------------------------

const labDipCreateSchema = z.object({
  productionOrderId: z.string().uuid('Select a production order.'),
  fabricBookingId: optionalUuid(),
  supplierId: optionalUuid(),
  colorName: requiredText(160, 'Color name'),
  colorCode: optionalText(80, 'Color code'),
  targetDate: optionalDateField,
  responsibleUserId: optionalUuid(),
  remarks: optionalText(2000, 'Remarks')
});

export type LabDipInput = z.input<typeof labDipCreateSchema>;

const labDipUpdateSchema = labDipCreateSchema.omit({ productionOrderId: true }).partial();

export type LabDipUpdateInput = z.input<typeof labDipUpdateSchema>;

const labDipRoundSchema = z.object({
  submittedDate: optionalDateField,
  deadline: optionalDateField,
  notes: optionalText(2000, 'Submission note')
});

export type LabDipRoundInput = z.input<typeof labDipRoundSchema>;

export async function createLabDip(userId: string, workspaceId: string, input: LabDipInput) {
  await requireMaterialsAccess(userId, workspaceId, 'lab_dip.create', 'write');
  const parsed = labDipCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const production = await loadProductionReference(tx, workspaceId, data.productionOrderId);
    await validateSupplier(tx, workspaceId, data.supplierId);
    await validateResponsible(tx, workspaceId, data.responsibleUserId);
    if (data.fabricBookingId) {
      const booking = await tx.fabricBooking.findFirst({
        where: { id: data.fabricBookingId, workspaceId, productionOrderId: production.id },
        select: { id: true }
      });
      if (!booking) {
        throw new ValidationError('Select a fabric booking for this production order.', {
          fabricBookingId: 'Fabric booking not found for this production order.'
        });
      }
    }
    const labDipNo = await nextReference(tx, workspaceId, 'lab_dip', 'LDP');
    const labDip = await tx.labDip.create({
      data: {
        workspaceId,
        labDipNo,
        orderId: production.orderId,
        productionOrderId: production.id,
        fabricBookingId: data.fabricBookingId ?? null,
        supplierId: data.supplierId ?? null,
        colorName: data.colorName,
        colorCode: data.colorCode ?? null,
        targetDate: normalizeDate(data.targetDate),
        status: 'PENDING',
        currentRoundNo: 0,
        responsibleUserId: data.responsibleUserId ?? production.assignedMerchandiserId ?? production.order.assignedMerchandiserId,
        remarks: data.remarks ?? null,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.lab_dip_created',
      eventType: 'LAB_DIP_CREATED',
      title: 'Lab dip created: ' + labDip.colorName,
      summary: labDip.labDipNo + (data.targetDate ? ' - target ' + dateString(normalizeDate(data.targetDate)) : ''),
      inquiryId: production.order.sourceInquiryId,
      orderId: production.orderId,
      productionOrderId: production.id,
      entityType: 'LAB_DIP',
      entityId: labDip.id,
      afterData: { labDipNo: labDip.labDipNo, colorName: labDip.colorName, colorCode: labDip.colorCode }
    });
    return { id: labDip.id, labDipNo: labDip.labDipNo };
  });
}

export async function updateLabDip(
  userId: string,
  workspaceId: string,
  labDipId: string,
  input: LabDipUpdateInput
) {
  requireUuid(labDipId, 'The lab dip could not be found.');
  await requireMaterialsAccess(userId, workspaceId, 'lab_dip.update', 'write');
  const parsed = labDipUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const labDip = await tx.labDip.findFirst({
      where: { id: labDipId, workspaceId },
      include: { order: { select: { sourceInquiryId: true } } }
    });
    if (!labDip) throw new NotFoundError('The lab dip could not be found in this workspace.');
    if (labDip.status === 'CANCELLED') {
      throw new ConflictError('A cancelled lab dip cannot be edited.', 'LAB_DIP_CANCELLED');
    }
    if (data.supplierId !== undefined) await validateSupplier(tx, workspaceId, data.supplierId);
    if (data.responsibleUserId !== undefined) await validateResponsible(tx, workspaceId, data.responsibleUserId);
    if (data.fabricBookingId !== undefined && data.fabricBookingId) {
      const booking = await tx.fabricBooking.findFirst({
        where: { id: data.fabricBookingId, workspaceId, productionOrderId: labDip.productionOrderId ?? undefined },
        select: { id: true }
      });
      if (!booking) {
        throw new ValidationError('Select a fabric booking for this production order.', {
          fabricBookingId: 'Fabric booking not found for this production order.'
        });
      }
    }
    const update: Prisma.LabDipUncheckedUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changed: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changed.push(field);
    };
    if (data.colorName !== undefined && data.colorName !== labDip.colorName) {
      update.colorName = data.colorName;
      track('colorName', labDip.colorName, data.colorName);
    }
    if (data.colorCode !== undefined && (data.colorCode ?? null) !== labDip.colorCode) {
      update.colorCode = data.colorCode ?? null;
      track('colorCode', labDip.colorCode, data.colorCode ?? null);
    }
    if (data.targetDate !== undefined) {
      const next = normalizeDate(data.targetDate);
      if (dateString(labDip.targetDate) !== dateString(next)) {
        update.targetDate = next;
        track('targetDate', dateString(labDip.targetDate), dateString(next));
      }
    }
    if (data.fabricBookingId !== undefined && (data.fabricBookingId ?? null) !== labDip.fabricBookingId) {
      update.fabricBookingId = data.fabricBookingId ?? null;
      track('fabricBookingId', labDip.fabricBookingId, data.fabricBookingId ?? null);
    }
    if (data.supplierId !== undefined && (data.supplierId ?? null) !== labDip.supplierId) {
      update.supplierId = data.supplierId ?? null;
      track('supplierId', labDip.supplierId, data.supplierId ?? null);
    }
    if (data.responsibleUserId !== undefined && (data.responsibleUserId ?? null) !== labDip.responsibleUserId) {
      update.responsibleUserId = data.responsibleUserId ?? null;
      track('responsibleUserId', labDip.responsibleUserId, data.responsibleUserId ?? null);
    }
    if (data.remarks !== undefined && (data.remarks ?? null) !== labDip.remarks) {
      update.remarks = data.remarks ?? null;
      track('remarks', labDip.remarks, data.remarks ?? null);
    }
    if (changed.length === 0) return labDip;
    const updated = await tx.labDip.update({ where: { id: labDip.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.lab_dip_updated',
      eventType: 'LAB_DIP_UPDATED',
      title: 'Lab dip updated: ' + updated.colorName,
      summary: updated.labDipNo + ': ' + changed.join(', '),
      inquiryId: labDip.order.sourceInquiryId,
      orderId: updated.orderId,
      productionOrderId: updated.productionOrderId,
      entityType: 'LAB_DIP',
      entityId: updated.id,
      beforeData: before,
      afterData: after
    });
    return updated;
  });
}

export async function createLabDipRound(
  userId: string,
  workspaceId: string,
  labDipId: string,
  input: LabDipRoundInput = {}
) {
  requireUuid(labDipId, 'The lab dip could not be found.');
  await requireMaterialsAccess(userId, workspaceId, 'lab_dip.update', 'write');
  const parsed = labDipRoundSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const labDip = await tx.labDip.findFirst({
      where: { id: labDipId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        rounds: { orderBy: { roundNo: 'desc' } }
      }
    });
    if (!labDip) throw new NotFoundError('The lab dip could not be found in this workspace.');
    if (labDip.status === 'CANCELLED') {
      throw new ConflictError('A cancelled lab dip cannot receive a new round.', 'LAB_DIP_CANCELLED');
    }
    if (labDip.status === 'SUBMITTED' || labDip.status === 'PENDING' && labDip.currentRoundNo > 0) {
      throw new ConflictError('The current lab dip round is awaiting a buyer decision.', 'LAB_DIP_ROUND_PENDING');
    }
    if (labDip.status === 'APPROVED') {
      throw new ConflictError('This lab dip is already approved.', 'LAB_DIP_APPROVED');
    }
    const timeZone =
      (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
    const today = todayInTimeZone(timeZone);
    const roundNo = labDip.currentRoundNo + 1;
    const submittedDate = normalizeDate(data.submittedDate) ?? new Date(today + 'T00:00:00.000Z');
    const deadline =
      normalizeDate(data.deadline) ??
      labDip.targetDate ??
      new Date(addDaysToDateString(today, 7) + 'T00:00:00.000Z');
    const round = await tx.labDipRound.create({
      data: {
        workspaceId,
        labDipId: labDip.id,
        roundNo,
        status: 'SUBMITTED',
        submittedDate,
        createdBy: userId
      }
    });
    const request = await createApprovalRequestInTx(tx, {
      workspaceId,
      actorUserId: userId,
      orderId: labDip.orderId,
      productionOrderId: labDip.productionOrderId,
      labDipId: labDip.id,
      labDipRoundId: round.id,
      type: 'LAB_DIP',
      title: labDip.labDipNo + ' ' + labDip.colorName + ' - round ' + roundNo,
      deadline,
      responsibleUserId: labDip.responsibleUserId,
      skipCreateAudit: false
    });
    await submitApprovalRequestInTx(tx, {
      workspaceId,
      actorUserId: userId,
      approvalRequestId: request.id,
      comments: data.notes ?? null
    });
    await tx.labDip.update({
      where: { id: labDip.id },
      data: { currentRoundNo: roundNo, status: 'SUBMITTED' }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.lab_dip_round_submitted',
      eventType: 'LAB_DIP_ROUND_SUBMITTED',
      title: 'Lab dip round submitted: ' + labDip.colorName,
      summary: labDip.labDipNo + ' round ' + roundNo + ' - approval ' + request.approvalNo + ' - deadline ' + dateString(deadline),
      inquiryId: labDip.order.sourceInquiryId,
      orderId: labDip.orderId,
      productionOrderId: labDip.productionOrderId,
      entityType: 'LAB_DIP',
      entityId: labDip.id,
      afterData: { roundNo, approvalRequestId: request.id, deadline: dateString(deadline) }
    });
    return { id: round.id, labDipId: labDip.id, roundNo, approvalRequestId: request.id };
  });
}

export async function cancelLabDip(userId: string, workspaceId: string, labDipId: string, reason?: string | null) {
  requireUuid(labDipId, 'The lab dip could not be found.');
  await requireMaterialsAccess(userId, workspaceId, 'lab_dip.update', 'write');
  const parsedNote = optionalText(1000, 'Cancellation reason').safeParse(reason ?? null);
  if (!parsedNote.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsedNote.error));
  }
  const note = parsedNote.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const labDip = await tx.labDip.findFirst({
      where: { id: labDipId, workspaceId },
      include: { order: { select: { sourceInquiryId: true } } }
    });
    if (!labDip) throw new NotFoundError('The lab dip could not be found in this workspace.');
    if (labDip.status === 'APPROVED' || labDip.status === 'CANCELLED') {
      throw new ConflictError('An approved or cancelled lab dip cannot be cancelled.', 'LAB_DIP_LOCKED');
    }
    if (labDip.status === 'SUBMITTED') {
      throw new ConflictError('Wait for the current buyer decision or reject it before cancelling.', 'LAB_DIP_ROUND_PENDING');
    }
    const updated = await tx.labDip.update({ where: { id: labDip.id }, data: { status: 'CANCELLED' } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.lab_dip_cancelled',
      eventType: 'LAB_DIP_CANCELLED',
      title: 'Lab dip cancelled: ' + labDip.colorName,
      summary: labDip.labDipNo + (note ? ' - ' + note : ''),
      inquiryId: labDip.order.sourceInquiryId,
      orderId: labDip.orderId,
      productionOrderId: labDip.productionOrderId,
      entityType: 'LAB_DIP',
      entityId: labDip.id
    });
    return updated;
  });
}

export async function getLabDip(userId: string, workspaceId: string, labDipId: string) {
  requireUuid(labDipId, 'The lab dip could not be found.');
  const access = await requireMaterialsAccess(userId, workspaceId, 'lab_dip.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const labDip = await tx.labDip.findFirst({
      where: { id: labDipId, workspaceId },
      include: {
        order: { select: { id: true, orderNo: true, buyerPoNo: true, sourceInquiryId: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        fabricBooking: { select: { id: true, fabricBookingNo: true, fabricName: true, color: true } },
        supplier: { select: { id: true, code: true, name: true } },
        rounds: {
          orderBy: { roundNo: 'asc' },
          include: {
            approvalRequest: {
              include: { submissions: { orderBy: [{ revisionNo: 'asc' }, { createdAt: 'asc' }] } }
            }
          }
        }
      }
    });
    if (!labDip) throw new NotFoundError('The lab dip could not be found in this workspace.');
    const latestRound = labDip.rounds[labDip.rounds.length - 1] ?? null;
    const deadlineHint = approvalDeadlineHint(
      labDip.status === 'SUBMITTED' || labDip.status === 'PENDING' ? 'PENDING' : labDip.status,
      latestRound?.approvalRequest?.deadline ?? labDip.targetDate,
      today
    );
    const memberIds = Array.from(
      new Set([labDip.responsibleUserId, labDip.createdBy].filter((value): value is string => Boolean(value)))
    );
    const users = memberIds.length
      ? await tx.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, name: true } })
      : [];
    const names = new Map(users.map((user) => [user.id, user.name]));
    return {
      ...labDip,
      today,
      latestRound,
      isOverdue: deadlineHint.overdueDays > 0 && ['SUBMITTED', 'PENDING'].includes(labDip.status),
      overdueDays: deadlineHint.overdueDays,
      deadlineString: deadlineHint.dueDate,
      responsibleName: labDip.responsibleUserId ? names.get(labDip.responsibleUserId) ?? null : null,
      createdByName: labDip.createdBy ? names.get(labDip.createdBy) ?? null : null
    };
  });
}

export async function listLabDips(
  userId: string,
  workspaceId: string,
  filters: {
    orderId?: string | null;
    productionOrderId?: string | null;
    fabricBookingId?: string | null;
    status?: string | null;
    search?: string | null;
    overdueOnly?: boolean;
    limit?: number;
  } = {}
) {
  const access = await requireMaterialsAccess(userId, workspaceId, 'lab_dip.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  if (filters.fabricBookingId) requireUuid(filters.fabricBookingId, 'The fabric booking could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (LAB_DIP_STATUSES as string[]).includes(statusRaw) ? (statusRaw as LabDipStatus) : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 1000);
  return withTenant(workspaceId, userId, async (tx) => {
    const labDips = await tx.labDip.findMany({
      where: {
        workspaceId,
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(filters.fabricBookingId ? { fabricBookingId: filters.fabricBookingId } : {}),
        ...(status ? { status } : {}),
        ...(search
          ? {
              OR: [
                { labDipNo: { contains: search, mode: 'insensitive' } },
                { colorName: { contains: search, mode: 'insensitive' } },
                { colorCode: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { productionOrder: { productionOrderNo: { contains: search, mode: 'insensitive' } } }
              ]
            }
          : {})
      },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        fabricBooking: { select: { id: true, fabricBookingNo: true, fabricName: true } },
        supplier: { select: { id: true, code: true, name: true } },
        rounds: {
          orderBy: { roundNo: 'desc' },
          take: 1,
          include: { approvalRequest: { select: { id: true, approvalNo: true, status: true, deadline: true, rejectionReason: true } } }
        }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const items = labDips.map((labDip) => {
      const latestRound = labDip.rounds[0] ?? null;
      const deadlineHint = approvalDeadlineHint(
        labDip.status === 'SUBMITTED' || labDip.status === 'PENDING' ? 'PENDING' : labDip.status,
        latestRound?.approvalRequest?.deadline ?? labDip.targetDate,
        today
      );
      const open = labDip.status === 'SUBMITTED' || labDip.status === 'PENDING';
      return {
        ...labDip,
        latestRound,
        deadlineString: deadlineHint.dueDate,
        isOverdue: open && deadlineHint.overdueDays > 0,
        overdueDays: open ? deadlineHint.overdueDays : 0
      };
    });
    const filtered = filters.overdueOnly ? items.filter((item) => item.isOverdue) : items;
    return {
      today,
      items: filtered,
      total: filtered.length,
      summary: {
        total: items.length,
        pending: items.filter((item) => item.status === 'PENDING' || item.status === 'SUBMITTED').length,
        submitted: items.filter((item) => item.status === 'SUBMITTED').length,
        approved: items.filter((item) => item.status === 'APPROVED').length,
        rejected: items.filter((item) => item.status === 'REJECTED' || item.status === 'REVISION_REQUESTED').length,
        overdue: items.filter((item) => item.isOverdue).length
      }
    };
  });
}

export async function listMaterialFormOptions(
  userId: string,
  workspaceId: string,
  permission = 'fabric_booking.read'
) {
  await requireMaterialsAccess(userId, workspaceId, permission, 'read');
  return withTenant(workspaceId, userId, async (tx) => {
    const [productionOrders, suppliers, memberships, fabricBookings] = await Promise.all([
      tx.productionOrder.findMany({
        where: { workspaceId },
        select: {
          id: true,
          productionOrderNo: true,
          orderId: true,
          order: { select: { orderNo: true, status: true, buyer: { select: { name: true } } } },
          factory: { select: { id: true, name: true } }
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 200
      }),
      tx.supplier.findMany({
        where: { workspaceId, status: 'ACTIVE' },
        select: { id: true, code: true, name: true },
        orderBy: { name: 'asc' }
      }),
      tx.workspaceMembership.findMany({
        where: { workspaceId, status: 'ACTIVE', user: { isActive: true } },
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'asc' }
      }),
      tx.fabricBooking.findMany({
        where: { workspaceId, status: { not: 'CANCELLED' } },
        select: { id: true, fabricBookingNo: true, fabricName: true, productionOrderId: true },
        orderBy: { createdAt: 'desc' },
        take: 200
      })
    ]);
    return {
      productionOrders,
      suppliers,
      members: memberships.map((membership) => membership.user),
      fabricBookings
    };
  });
}

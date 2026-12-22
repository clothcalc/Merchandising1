import { Prisma, type ShipmentConfirmationStatus, type ShipmentMode, type ShipmentStatus } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  assertTransition,
  logWorkflowEvent,
  nextReference,
  optionalDateField,
  optionalNumber,
  requiredNumber,
  requireWorkflowAccess
} from './shared';
import { roundQuantity, toQuantityNumber } from './materials-calc';
import {
  computeOrderShipmentState,
  computeShipmentOverages,
  summarizeShipmentAllocations,
  type OrderShipmentState,
  type ShipmentAllocationSummary
} from './shipment-calc';

type Tx = Prisma.TransactionClient;

const SHIPMENT_FEATURE = 'module.shipment';

export const SHIPMENT_STATUSES: ShipmentStatus[] = ['DRAFT', 'BOOKED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'];
export const SHIPMENT_MODES: ShipmentMode[] = ['SEA', 'AIR', 'ROAD', 'RAIL', 'COURIER', 'MULTIMODAL'];
export const SHIPMENT_TYPES = ['FULL', 'PARTIAL', 'CONSOLIDATED', 'BALANCE'] as const;
export const SHIPMENT_CONFIRMATION_STATUSES: ShipmentConfirmationStatus[] = ['PENDING', 'CONFIRMED', 'DISPUTED'];
export const SHIPMENT_TRANSITIONS: Record<ShipmentStatus, readonly ShipmentStatus[]> = {
  DRAFT: ['BOOKED', 'CANCELLED'],
  BOOKED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: []
};

function normalizeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

function dateString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function optionalCartons() {
  return z.preprocess(
    (value) => {
      if (value === undefined) return undefined;
      if (value === '' || value === null) return null;
      if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed === '' ? null : Number(trimmed);
      }
      return value;
    },
    z
      .number({ invalid_type_error: 'Cartons must be a number.' })
      .int('Cartons must be a whole number.')
      .min(0, 'Cartons cannot be negative.')
      .max(100000000, 'Cartons is too large.')
      .nullable()
      .optional()
  );
}

const allocationSchema = z.object({
  productionOrderId: z.string().uuid('Select a production order.'),
  shippedQuantity: requiredNumber('Shipped quantity', { positive: true, max: 999999999999 }),
  cartons: optionalCartons(),
  remarks: optionalText(1000, 'Remarks')
});

export type ShipmentAllocationInput = z.input<typeof allocationSchema>;

const shipmentFields = {
  mode: z.enum(SHIPMENT_MODES as [ShipmentMode, ...ShipmentMode[]]).optional(),
  shipmentType: z.enum(SHIPMENT_TYPES).optional(),
  forwarderName: optionalText(200, 'Forwarder name'),
  carrierName: optionalText(200, 'Carrier name'),
  vesselName: optionalText(200, 'Vessel name'),
  voyageNo: optionalText(80, 'Voyage number'),
  containerNo: optionalText(80, 'Container number'),
  sealNo: optionalText(80, 'Seal number'),
  blNo: optionalText(80, 'Bill of lading number'),
  blDate: optionalDateField,
  portOfLoading: optionalText(120, 'Port of loading'),
  portOfDischarge: optionalText(120, 'Port of discharge'),
  destinationCountry: optionalText(120, 'Destination country'),
  incoterms: optionalText(80, 'Incoterms'),
  etd: optionalDateField,
  eta: optionalDateField,
  exFactoryDate: optionalDateField,
  cargoHandoverDate: optionalDateField,
  actualShipmentDate: optionalDateField,
  cartons: optionalCartons(),
  grossWeightKg: optionalNumber('Gross weight (kg)', { min: 0, max: 999999999 }).optional(),
  netWeightKg: optionalNumber('Net weight (kg)', { min: 0, max: 999999999 }).optional(),
  cbm: optionalNumber('CBM', { min: 0, max: 999999999 }).optional(),
  notes: optionalText(4000, 'Notes')
};

const shipmentCreateSchema = z.object({
  orderId: z.string().uuid('Select an order.'),
  ...shipmentFields,
  allocations: z.array(allocationSchema).max(200).optional()
});

export type ShipmentInput = z.input<typeof shipmentCreateSchema>;

const shipmentUpdateSchema = z.object({
  ...shipmentFields
});

export type ShipmentUpdateInput = z.input<typeof shipmentUpdateSchema>;

const exceptionRequestSchema = z.object({
  productionOrderId: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? null : value),
    z.string().uuid('Select a production order.').nullable()
  ),
  excessQuantity: requiredNumber('Excess quantity', { positive: true, max: 999999999999 }),
  reason: requiredText(2000, 'Exception reason')
});

export type ShipmentExceptionInput = z.input<typeof exceptionRequestSchema>;

const exceptionDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decisionNote: optionalText(2000, 'Decision note')
});

export type ShipmentExceptionDecisionInput = z.input<typeof exceptionDecisionSchema>;

const buyerConfirmationSchema = z.object({
  status: z.enum(['CONFIRMED', 'DISPUTED']),
  confirmedBy: optionalText(200, 'Confirmed by'),
  confirmedAt: optionalDateField,
  note: optionalText(2000, 'Confirmation note')
});

export type ShipmentBuyerConfirmationInput = z.input<typeof buyerConfirmationSchema>;

export async function requireShipmentAccess(
  userId: string,
  workspaceId: string,
  permission = 'shipment.read',
  mode: 'read' | 'write' = 'read'
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  return requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: SHIPMENT_FEATURE,
    mode
  });
}

type LoadedOrder = {
  id: string;
  orderNo: string;
  status: string;
  quantity: Prisma.Decimal;
  currency: string;
  sourceInquiryId: string | null;
  buyer: { id: string; name: string };
  productionOrders: Array<{
    id: string;
    productionOrderNo: string;
    quantity: Prisma.Decimal;
    factory: { name: string };
  }>;
};

async function loadOrderForShipment(tx: Tx, workspaceId: string, orderId: string): Promise<LoadedOrder> {
  const order = await tx.order.findFirst({
    where: { id: orderId, workspaceId },
    select: {
      id: true,
      orderNo: true,
      status: true,
      quantity: true,
      currency: true,
      sourceInquiryId: true,
      buyer: { select: { id: true, name: true } },
      productionOrders: {
        where: { status: { not: 'CANCELLED' } },
        select: {
          id: true,
          productionOrderNo: true,
          quantity: true,
          factory: { select: { name: true } }
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
      }
    }
  });
  if (!order) throw new NotFoundError('The order could not be found in this workspace.');
  if (order.status === 'DRAFT') {
    throw new ConflictError('Confirm the buyer order before booking a shipment.', 'ORDER_NOT_CONFIRMED');
  }
  if (order.status === 'CANCELLED' || order.status === 'COMPLETED') {
    throw new ConflictError('A cancelled or completed order cannot receive shipments.', 'ORDER_CLOSED');
  }
  return order;
}

function validateShipmentDates(input: { etd: Date | null; eta: Date | null }): void {
  if (input.etd && input.eta && input.eta.getTime() < input.etd.getTime()) {
    throw new ValidationError('Please check the highlighted fields.', {
      eta: 'ETA must be on or after ETD.'
    });
  }
}

type PreparedAllocation = {
  productionOrderId: string;
  shippedQuantity: Prisma.Decimal;
  cartons: number | null;
  remarks: string | null;
};

function validateAllocations(order: LoadedOrder, allocations: z.output<typeof allocationSchema>[]): PreparedAllocation[] {
  if (allocations.length === 0) return [];
  if (order.productionOrders.length === 0) {
    throw new ValidationError(
      'Allocate production orders to this order before assigning shipment quantities.',
      { allocations: 'No active production orders are available for this order.' }
    );
  }
  const productionMap = new Map(order.productionOrders.map((item) => [item.id, item]));
  const seen = new Set<string>();
  return allocations.map((allocation) => {
    if (seen.has(allocation.productionOrderId)) {
      throw new ValidationError('Each production order can appear once per shipment.', {
        allocations: 'Duplicate production order in shipment allocations.'
      });
    }
    seen.add(allocation.productionOrderId);
    const production = productionMap.get(allocation.productionOrderId);
    if (!production) {
      throw new ValidationError('Select production orders that belong to the shipment order.', {
        allocations: 'Production order not found for this order.'
      });
    }
    const quantity = new Prisma.Decimal(allocation.shippedQuantity);
    if (quantity.lessThanOrEqualTo(0)) {
      throw new ValidationError('Shipped quantity must be greater than zero.', {
        allocations: production.productionOrderNo + ': shipped quantity must be greater than zero.'
      });
    }
    return {
      productionOrderId: production.id,
      shippedQuantity: quantity,
      cartons: allocation.cartons === null || allocation.cartons === undefined ? null : Math.round(allocation.cartons),
      remarks: allocation.remarks ?? null
    };
  });
}

async function existingShippedByProductionOrder(
  tx: Tx,
  workspaceId: string,
  orderId: string,
  excludeShipmentId?: string
): Promise<Map<string, Prisma.Decimal>> {
  const rows = await tx.shipmentAllocation.findMany({
    where: {
      workspaceId,
      orderId,
      shipment: {
        workspaceId,
        status: { not: 'CANCELLED' },
        ...(excludeShipmentId ? { id: { not: excludeShipmentId } } : {})
      }
    },
    select: { productionOrderId: true, shippedQuantity: true }
  });
  const map = new Map<string, Prisma.Decimal>();
  for (const row of rows) {
    const current = map.get(row.productionOrderId) ?? new Prisma.Decimal(0);
    map.set(row.productionOrderId, current.plus(row.shippedQuantity));
  }
  return map;
}

async function approvedExceptionsForShipment(tx: Tx, workspaceId: string, shipmentId: string) {
  return tx.shipmentException.findMany({
    where: { workspaceId, shipmentId, status: 'APPROVED' },
    select: { productionOrderId: true, excessQuantity: true, status: true }
  });
}

async function assertAllocationsWithinLimit(
  tx: Tx,
  workspaceId: string,
  order: LoadedOrder,
  allocations: PreparedAllocation[],
  options: { shipmentId?: string }
): Promise<void> {
  const existing = await existingShippedByProductionOrder(tx, workspaceId, order.id, options.shipmentId);
  const approvedExceptions = options.shipmentId
    ? await approvedExceptionsForShipment(tx, workspaceId, options.shipmentId)
    : [];
  const overage = computeShipmentOverages({
    orderQuantity: order.quantity,
    productionOrders: order.productionOrders.map((production) => ({
      id: production.id,
      quantity: production.quantity,
      existingShippedQuantity: existing.get(production.id) ?? 0
    })),
    requestedAllocations: allocations.map((allocation) => ({
      productionOrderId: allocation.productionOrderId,
      shippedQuantity: allocation.shippedQuantity
    })),
    approvedExceptions
  });
  if (!overage.withinLimit) {
    const message =
      'Requested allocations exceed ordered quantity by ' +
      overage.uncoveredTotalQuantity +
      ' unit(s). Request and approve a shipment exception before over-shipping.';
    throw new ConflictError(message, 'OVER_SHIPMENT_EXCEPTION_REQUIRED', {
      allocations: message
    });
  }
}

function shipmentFieldData(
  data: z.infer<typeof shipmentUpdateSchema>
): Prisma.ShipmentUncheckedUpdateInput {
  const update: Prisma.ShipmentUncheckedUpdateInput = {};
  if (data.mode !== undefined) update.mode = data.mode;
  if (data.shipmentType !== undefined) update.shipmentType = data.shipmentType;
  if (data.forwarderName !== undefined) update.forwarderName = data.forwarderName ?? null;
  if (data.carrierName !== undefined) update.carrierName = data.carrierName ?? null;
  if (data.vesselName !== undefined) update.vesselName = data.vesselName ?? null;
  if (data.voyageNo !== undefined) update.voyageNo = data.voyageNo ?? null;
  if (data.containerNo !== undefined) update.containerNo = data.containerNo ?? null;
  if (data.sealNo !== undefined) update.sealNo = data.sealNo ?? null;
  if (data.blNo !== undefined) update.blNo = data.blNo ?? null;
  if (data.blDate !== undefined) update.blDate = normalizeDate(data.blDate);
  if (data.portOfLoading !== undefined) update.portOfLoading = data.portOfLoading ?? null;
  if (data.portOfDischarge !== undefined) update.portOfDischarge = data.portOfDischarge ?? null;
  if (data.destinationCountry !== undefined) update.destinationCountry = data.destinationCountry ?? null;
  if (data.incoterms !== undefined) update.incoterms = data.incoterms ?? null;
  if (data.etd !== undefined) update.etd = normalizeDate(data.etd);
  if (data.eta !== undefined) update.eta = normalizeDate(data.eta);
  if (data.exFactoryDate !== undefined) update.exFactoryDate = normalizeDate(data.exFactoryDate);
  if (data.cargoHandoverDate !== undefined) update.cargoHandoverDate = normalizeDate(data.cargoHandoverDate);
  if (data.actualShipmentDate !== undefined) update.actualShipmentDate = normalizeDate(data.actualShipmentDate);
  if (data.cartons !== undefined) update.cartons = data.cartons ?? null;
  if (data.grossWeightKg !== undefined) {
    update.grossWeightKg =
      data.grossWeightKg === null || data.grossWeightKg === undefined ? null : new Prisma.Decimal(data.grossWeightKg);
  }
  if (data.netWeightKg !== undefined) {
    update.netWeightKg =
      data.netWeightKg === null || data.netWeightKg === undefined ? null : new Prisma.Decimal(data.netWeightKg);
  }
  if (data.cbm !== undefined) {
    update.cbm = data.cbm === null || data.cbm === undefined ? null : new Prisma.Decimal(data.cbm);
  }
  if (data.notes !== undefined) update.notes = data.notes ?? null;
  return update;
}

export async function createShipment(userId: string, workspaceId: string, input: ShipmentInput) {
  await requireShipmentAccess(userId, workspaceId, 'shipment.create', 'write');
  const parsed = shipmentCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const etd = normalizeDate(data.etd);
  const eta = normalizeDate(data.eta);
  validateShipmentDates({ etd, eta });

  return withTenant(workspaceId, userId, async (tx) => {
    const order = await loadOrderForShipment(tx, workspaceId, data.orderId);
    const allocations = data.allocations ? validateAllocations(order, data.allocations) : [];
    if (allocations.length > 0) {
      await assertAllocationsWithinLimit(tx, workspaceId, order, allocations, {});
    }
    const shipmentNo = await nextReference(tx, workspaceId, 'shipment', 'SHP');
    const shipment = await tx.shipment.create({
      data: {
        workspaceId,
        orderId: order.id,
        shipmentNo,
        status: 'DRAFT',
        mode: data.mode ?? 'SEA',
        shipmentType: data.shipmentType ?? 'FULL',
        forwarderName: data.forwarderName ?? null,
        carrierName: data.carrierName ?? null,
        vesselName: data.vesselName ?? null,
        voyageNo: data.voyageNo ?? null,
        containerNo: data.containerNo ?? null,
        sealNo: data.sealNo ?? null,
        blNo: data.blNo ?? null,
        blDate: normalizeDate(data.blDate),
        portOfLoading: data.portOfLoading ?? null,
        portOfDischarge: data.portOfDischarge ?? null,
        destinationCountry: data.destinationCountry ?? null,
        incoterms: data.incoterms ?? null,
        etd,
        eta,
        exFactoryDate: normalizeDate(data.exFactoryDate),
        cargoHandoverDate: normalizeDate(data.cargoHandoverDate),
        actualShipmentDate: normalizeDate(data.actualShipmentDate),
        cartons: data.cartons ?? null,
        grossWeightKg:
          data.grossWeightKg === null || data.grossWeightKg === undefined
            ? null
            : new Prisma.Decimal(data.grossWeightKg),
        netWeightKg:
          data.netWeightKg === null || data.netWeightKg === undefined
            ? null
            : new Prisma.Decimal(data.netWeightKg),
        cbm: data.cbm === null || data.cbm === undefined ? null : new Prisma.Decimal(data.cbm),
        notes: data.notes ?? null,
        createdBy: userId
      }
    });
    if (allocations.length > 0) {
      await tx.shipmentAllocation.createMany({
        data: allocations.map((allocation) => ({
          workspaceId,
          shipmentId: shipment.id,
          orderId: order.id,
          productionOrderId: allocation.productionOrderId,
          shippedQuantity: allocation.shippedQuantity,
          cartons: allocation.cartons,
          remarks: allocation.remarks
        }))
      });
    }
    const summary = summarizeShipmentAllocations(
      allocations.map((allocation) => ({
        productionOrderId: allocation.productionOrderId,
        shippedQuantity: allocation.shippedQuantity,
        cartons: allocation.cartons
      }))
    );
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.shipment_created',
      eventType: 'SHIPMENT_CREATED',
      title: 'Shipment ' + shipment.shipmentNo + ' created for order ' + order.orderNo,
      summary:
        order.orderNo + ' / ' + order.buyer.name + ' - ' + shipment.shipmentType.toLowerCase() +
        ', ' + summary.allocationCount + ' production order allocation(s), ' +
        summary.totalShippedQuantity + ' unit(s)',
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      entityType: 'SHIPMENT',
      entityId: shipment.id,
      afterData: {
        shipmentId: shipment.id,
        shipmentNo: shipment.shipmentNo,
        orderId: order.id,
        orderNo: order.orderNo,
        status: shipment.status,
        mode: shipment.mode,
        shipmentType: shipment.shipmentType,
        etd: dateString(etd),
        eta: dateString(eta),
        allocationCount: summary.allocationCount,
        totalShippedQuantity: summary.totalShippedQuantity,
        totalCartons: summary.totalCartons
      }
    });
    return {
      id: shipment.id,
      shipmentNo: shipment.shipmentNo,
      status: shipment.status,
      allocationCount: summary.allocationCount,
      totalShippedQuantity: summary.totalShippedQuantity
    };
  });
}

export async function updateShipment(
  userId: string,
  workspaceId: string,
  shipmentId: string,
  input: ShipmentUpdateInput
) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  await requireShipmentAccess(userId, workspaceId, 'shipment.update', 'write');
  const parsed = shipmentUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;

  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      include: { order: { select: { orderNo: true, sourceInquiryId: true } } }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    if (shipment.status === 'CANCELLED') {
      throw new ConflictError('A cancelled shipment cannot be edited.', 'SHIPMENT_CANCELLED');
    }
    if (shipment.status === 'DELIVERED') {
      throw new ConflictError('A delivered shipment is locked and cannot be edited.', 'SHIPMENT_LOCKED');
    }
    const nextEtd = data.etd !== undefined ? normalizeDate(data.etd) : shipment.etd;
    const nextEta = data.eta !== undefined ? normalizeDate(data.eta) : shipment.eta;
    validateShipmentDates({ etd: nextEtd, eta: nextEta });
    const update = shipmentFieldData(data);
    if (Object.keys(update).length === 0) return { id: shipment.id, shipmentNo: shipment.shipmentNo, changed: false };
    const updated = await tx.shipment.update({ where: { id: shipment.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.shipment_updated',
      eventType: 'SHIPMENT_UPDATED',
      title: 'Shipment ' + shipment.shipmentNo + ' updated',
      summary: shipment.order.orderNo + ': ' + Object.keys(update).join(', '),
      inquiryId: shipment.order.sourceInquiryId,
      orderId: shipment.orderId,
      entityType: 'SHIPMENT',
      entityId: shipment.id,
      beforeData: {
        status: shipment.status,
        mode: shipment.mode,
        shipmentType: shipment.shipmentType,
        etd: dateString(shipment.etd),
        eta: dateString(shipment.eta),
        blNo: shipment.blNo,
        containerNo: shipment.containerNo
      },
      afterData: {
        mode: updated.mode,
        shipmentType: updated.shipmentType,
        etd: dateString(updated.etd),
        eta: dateString(updated.eta),
        blNo: updated.blNo,
        containerNo: updated.containerNo
      }
    });
    return { id: updated.id, shipmentNo: updated.shipmentNo, changed: true };
  });
}

export async function updateShipmentAllocations(
  userId: string,
  workspaceId: string,
  shipmentId: string,
  input: { allocations: ShipmentAllocationInput[] }
) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  await requireShipmentAccess(userId, workspaceId, 'shipment.update', 'write');
  const parsed = z
    .object({ allocations: z.array(allocationSchema).max(200) })
    .safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const requested = parsed.data.allocations;

  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      include: { order: { select: { orderNo: true, sourceInquiryId: true } } }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    if (shipment.status !== 'DRAFT') {
      throw new ConflictError(
        'Shipment allocations can only be changed while the shipment is in draft.',
        'SHIPMENT_NOT_EDITABLE'
      );
    }
    const order = await loadOrderForShipment(tx, workspaceId, shipment.orderId);
    const allocations = validateAllocations(order, requested);
    await assertAllocationsWithinLimit(tx, workspaceId, order, allocations, { shipmentId: shipment.id });
    await tx.shipmentAllocation.deleteMany({ where: { workspaceId, shipmentId: shipment.id } });
    if (allocations.length > 0) {
      await tx.shipmentAllocation.createMany({
        data: allocations.map((allocation) => ({
          workspaceId,
          shipmentId: shipment.id,
          orderId: order.id,
          productionOrderId: allocation.productionOrderId,
          shippedQuantity: allocation.shippedQuantity,
          cartons: allocation.cartons,
          remarks: allocation.remarks
        }))
      });
    }
    const summary = summarizeShipmentAllocations(
      allocations.map((allocation) => ({
        productionOrderId: allocation.productionOrderId,
        shippedQuantity: allocation.shippedQuantity,
        cartons: allocation.cartons
      }))
    );
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.shipment_allocations_updated',
      eventType: 'SHIPMENT_ALLOCATIONS_UPDATED',
      title: 'Shipment ' + shipment.shipmentNo + ' allocations updated',
      summary:
        order.orderNo + ' - ' + summary.productionOrderCount + ' production order(s), ' +
        summary.totalShippedQuantity + ' unit(s), ' + summary.totalCartons + ' carton(s)',
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      entityType: 'SHIPMENT',
      entityId: shipment.id,
      afterData: {
        shipmentId: shipment.id,
        allocationCount: summary.allocationCount,
        productionOrderCount: summary.productionOrderCount,
        totalShippedQuantity: summary.totalShippedQuantity,
        totalCartons: summary.totalCartons,
        allocations: allocations.map((allocation) => ({
          productionOrderId: allocation.productionOrderId,
          shippedQuantity: allocation.shippedQuantity.toString(),
          cartons: allocation.cartons
        }))
      }
    });
    return {
      id: shipment.id,
      shipmentNo: shipment.shipmentNo,
      allocationCount: summary.allocationCount,
      totalShippedQuantity: summary.totalShippedQuantity,
      totalCartons: summary.totalCartons
    };
  });
}

export async function changeShipmentStatus(
  userId: string,
  workspaceId: string,
  shipmentId: string,
  input: { status: ShipmentStatus; cancelReason?: string | null }
) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  const statusSchema = z.object({
    status: z.enum(SHIPMENT_STATUSES as [ShipmentStatus, ...ShipmentStatus[]]),
    cancelReason: optionalText(2000, 'Cancellation reason')
  });
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const target = parsed.data.status;
  await requireShipmentAccess(
    userId,
    workspaceId,
    target === 'CANCELLED' ? 'shipment.cancel' : 'shipment.update',
    'write'
  );
  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        _count: { select: { allocations: true } }
      }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    assertTransition(shipment.status, target, SHIPMENT_TRANSITIONS, 'Shipment');
    if (target === 'CANCELLED' && !parsed.data.cancelReason) {
      throw new ValidationError('Please check the highlighted fields.', {
        cancelReason: 'Cancellation reason is required.'
      });
    }
    if (target === 'BOOKED' && shipment._count.allocations === 0) {
      throw new ConflictError(
        'Add at least one production order allocation before booking the shipment.',
        'SHIPMENT_HAS_NO_ALLOCATIONS'
      );
    }
    const updated = await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: target,
        ...(target === 'CANCELLED'
          ? { cancelledAt: new Date(), cancelReason: parsed.data.cancelReason ?? null }
          : {})
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.shipment_status_changed',
      eventType: 'SHIPMENT_STATUS_CHANGED',
      title: 'Shipment ' + shipment.shipmentNo + ': ' + shipment.status + ' to ' + target,
      summary:
        shipment.order.orderNo +
        (target === 'CANCELLED' && parsed.data.cancelReason ? ' - ' + parsed.data.cancelReason : ''),
      inquiryId: shipment.order.sourceInquiryId,
      orderId: shipment.orderId,
      entityType: 'SHIPMENT',
      entityId: shipment.id,
      beforeData: { status: shipment.status },
      afterData: { status: target, cancelReason: parsed.data.cancelReason ?? null }
    });
    return { id: updated.id, shipmentNo: updated.shipmentNo, status: updated.status };
  });
}

export async function requestShipmentException(
  userId: string,
  workspaceId: string,
  shipmentId: string,
  input: ShipmentExceptionInput
) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  await requireShipmentAccess(userId, workspaceId, 'shipment.update', 'write');
  const parsed = exceptionRequestSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      include: { order: { select: { orderNo: true, sourceInquiryId: true } } }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    if (shipment.status !== 'DRAFT') {
      throw new ConflictError(
        'Over-shipment exceptions can only be requested while the shipment is in draft.',
        'SHIPMENT_NOT_EDITABLE'
      );
    }
    if (data.productionOrderId) {
      const production = await tx.productionOrder.findFirst({
        where: { id: data.productionOrderId, workspaceId, orderId: shipment.orderId },
        select: { id: true, productionOrderNo: true }
      });
      if (!production) {
        throw new ValidationError('Select a production order from the shipment order.', {
          productionOrderId: 'Production order not found for this order.'
        });
      }
    }
    const exception = await tx.shipmentException.create({
      data: {
        workspaceId,
        shipmentId: shipment.id,
        orderId: shipment.orderId,
        productionOrderId: data.productionOrderId ?? null,
        excessQuantity: new Prisma.Decimal(data.excessQuantity),
        reason: data.reason,
        status: 'PENDING',
        requestedBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.shipment_exception_requested',
      eventType: 'SHIPMENT_EXCEPTION_REQUESTED',
      title: 'Over-shipment exception requested for ' + shipment.shipmentNo,
      summary: shipment.order.orderNo + ' - excess ' + data.excessQuantity + ' unit(s): ' + data.reason,
      inquiryId: shipment.order.sourceInquiryId,
      orderId: shipment.orderId,
      productionOrderId: data.productionOrderId,
      entityType: 'SHIPMENT_EXCEPTION',
      entityId: exception.id,
      afterData: {
        exceptionId: exception.id,
        shipmentId: shipment.id,
        productionOrderId: data.productionOrderId,
        excessQuantity: data.excessQuantity,
        reason: data.reason,
        status: exception.status
      }
    });
    return { id: exception.id, shipmentId: shipment.id, status: exception.status };
  });
}

export async function decideShipmentException(
  userId: string,
  workspaceId: string,
  exceptionId: string,
  input: ShipmentExceptionDecisionInput
) {
  requireUuid(exceptionId, 'The shipment exception could not be found.');
  await requireShipmentAccess(userId, workspaceId, 'shipment.confirm', 'write');
  const parsed = exceptionDecisionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const exception = await tx.shipmentException.findFirst({
      where: { id: exceptionId, workspaceId },
      include: {
        shipment: { select: { shipmentNo: true, status: true, orderId: true } },
        order: { select: { orderNo: true, sourceInquiryId: true } }
      }
    });
    if (!exception) throw new NotFoundError('The shipment exception could not be found in this workspace.');
    if (exception.status !== 'PENDING') {
      throw new ConflictError('This shipment exception has already been decided.', 'EXCEPTION_ALREADY_DECIDED');
    }
    if (exception.shipment.status === 'CANCELLED') {
      throw new ConflictError('A cancelled shipment cannot receive exception decisions.', 'SHIPMENT_CANCELLED');
    }
    const updated = await tx.shipmentException.update({
      where: { id: exception.id },
      data: {
        status: data.decision,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionNote: data.decisionNote ?? null
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.shipment_exception_decided',
      eventType: 'SHIPMENT_EXCEPTION_' + data.decision,
      title: 'Shipment exception ' + data.decision.toLowerCase() + ' for ' + exception.shipment.shipmentNo,
      summary:
        exception.order.orderNo + ' - excess ' + exception.excessQuantity.toString() +
        (data.decisionNote ? ': ' + data.decisionNote : ''),
      inquiryId: exception.order.sourceInquiryId,
      orderId: exception.orderId,
      productionOrderId: exception.productionOrderId,
      entityType: 'SHIPMENT_EXCEPTION',
      entityId: exception.id,
      beforeData: { status: exception.status },
      afterData: { status: updated.status, decisionNote: updated.decisionNote }
    });
    return { id: updated.id, status: updated.status };
  });
}

export async function recordShipmentBuyerConfirmation(
  userId: string,
  workspaceId: string,
  shipmentId: string,
  input: ShipmentBuyerConfirmationInput
) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  await requireShipmentAccess(userId, workspaceId, 'shipment.confirm', 'write');
  const parsed = buyerConfirmationSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      include: { order: { select: { orderNo: true, sourceInquiryId: true } } }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    if (shipment.status === 'CANCELLED') {
      throw new ConflictError('A cancelled shipment cannot receive buyer confirmation.', 'SHIPMENT_CANCELLED');
    }
    let confirmedBy = data.confirmedBy ?? null;
    if (!confirmedBy) {
      const actor = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
      confirmedBy = actor?.name ?? null;
    }
    let confirmedAt = new Date();
    if (data.confirmedAt) {
      const parsedDate = data.confirmedAt instanceof Date ? data.confirmedAt : new Date(data.confirmedAt);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new ValidationError('Please check the highlighted fields.', {
          confirmedAt: 'Enter a valid confirmation date.'
        });
      }
      confirmedAt = parsedDate;
    }
    const updated = await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        buyerConfirmationStatus: data.status,
        buyerConfirmedAt: confirmedAt,
        buyerConfirmedBy: confirmedBy,
        buyerConfirmationNote: data.note ?? null
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.shipment_buyer_confirmation_recorded',
      eventType: 'SHIPMENT_BUYER_CONFIRMATION_RECORDED',
      title: 'Buyer confirmation ' + data.status.toLowerCase() + ' for ' + shipment.shipmentNo,
      summary:
        shipment.order.orderNo + ' - ' + (confirmedBy ?? 'buyer') +
        (data.note ? ': ' + data.note : ''),
      inquiryId: shipment.order.sourceInquiryId,
      orderId: shipment.orderId,
      entityType: 'SHIPMENT',
      entityId: shipment.id,
      beforeData: {
        buyerConfirmationStatus: shipment.buyerConfirmationStatus,
        buyerConfirmedAt: shipment.buyerConfirmedAt ? shipment.buyerConfirmedAt.toISOString() : null
      },
      afterData: {
        buyerConfirmationStatus: updated.buyerConfirmationStatus,
        buyerConfirmedAt: updated.buyerConfirmedAt ? updated.buyerConfirmedAt.toISOString() : null,
        buyerConfirmedBy: updated.buyerConfirmedBy,
        buyerConfirmationNote: updated.buyerConfirmationNote
      }
    });
    return {
      id: updated.id,
      shipmentNo: updated.shipmentNo,
      buyerConfirmationStatus: updated.buyerConfirmationStatus,
      buyerConfirmedAt: updated.buyerConfirmedAt,
      buyerConfirmedBy: updated.buyerConfirmedBy,
      buyerConfirmationNote: updated.buyerConfirmationNote
    };
  });
}

export type ShipmentListFilters = {
  status?: string | null;
  search?: string | null;
  orderId?: string | null;
  limit?: number;
};

export async function listShipments(userId: string, workspaceId: string, filters: ShipmentListFilters = {}) {
  await requireShipmentAccess(userId, workspaceId, 'shipment.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (SHIPMENT_STATUSES as string[]).includes(statusRaw) ? (statusRaw as ShipmentStatus) : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  return withTenant(workspaceId, userId, async (tx) => {
    const rows = await tx.shipment.findMany({
      where: {
        workspaceId,
        ...(status ? { status } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(search
          ? {
              OR: [
                { shipmentNo: { contains: search, mode: 'insensitive' } },
                { blNo: { contains: search, mode: 'insensitive' } },
                { containerNo: { contains: search, mode: 'insensitive' } },
                { forwarderName: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { order: { buyer: { name: { contains: search, mode: 'insensitive' } } } }
              ]
            }
          : {})
      },
      include: {
        order: {
          select: {
            id: true,
            orderNo: true,
            styleNo: true,
            quantity: true,
            currency: true,
            buyer: { select: { id: true, name: true } }
          }
        },
        allocations: {
          select: { productionOrderId: true, shippedQuantity: true, cartons: true }
        },
        exceptions: { select: { status: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const items = rows.map((row) => {
      const summary = summarizeShipmentAllocations(row.allocations);
      return {
        ...row,
        totalShippedQuantity: summary.totalShippedQuantity,
        totalCartons: summary.totalCartons,
        productionOrderCount: summary.productionOrderCount,
        allocationCount: summary.allocationCount,
        pendingExceptionCount: row.exceptions.filter((exception) => exception.status === 'PENDING').length
      };
    });
    return {
      items,
      total: items.length,
      summary: {
        draft: items.filter((item) => item.status === 'DRAFT').length,
        booked: items.filter((item) => item.status === 'BOOKED').length,
        inTransit: items.filter((item) => item.status === 'IN_TRANSIT').length,
        delivered: items.filter((item) => item.status === 'DELIVERED').length,
        cancelled: items.filter((item) => item.status === 'CANCELLED').length,
        pendingConfirmation: items.filter((item) => item.buyerConfirmationStatus === 'PENDING').length,
        totalAllocatedQuantity: roundQuantity(
          items
            .filter((item) => item.status !== 'CANCELLED')
            .reduce((sum, item) => sum + item.totalShippedQuantity, 0)
        )
      }
    };
  });
}

export async function getShipment(userId: string, workspaceId: string, shipmentId: string) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  await requireShipmentAccess(userId, workspaceId, 'shipment.read');
  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      include: {
        order: {
          select: {
            id: true,
            orderNo: true,
            styleNo: true,
            styleName: true,
            description: true,
            status: true,
            quantity: true,
            currency: true,
            shipmentDate: true,
            incoterms: true,
            sourceInquiryId: true,
            buyer: { select: { id: true, name: true, code: true } },
            productionOrders: {
              where: { status: { not: 'CANCELLED' } },
              select: {
                id: true,
                productionOrderNo: true,
                quantity: true,
                factoryPoNo: true,
                factory: { select: { id: true, name: true } }
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
            }
          }
        },
        allocations: {
          include: {
            productionOrder: {
              select: {
                id: true,
                productionOrderNo: true,
                quantity: true,
                factory: { select: { id: true, name: true } }
              }
            }
          },
          orderBy: { createdAt: 'asc' }
        },
        exceptions: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
        }
      }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    const activeAllocations = await tx.shipmentAllocation.findMany({
      where: {
        workspaceId,
        orderId: shipment.orderId,
        shipment: { workspaceId, status: { not: 'CANCELLED' } }
      },
      select: { productionOrderId: true, shipmentId: true, shippedQuantity: true }
    });
    const activeByProductionOrder = new Map<string, number>();
    const otherByProductionOrder = new Map<string, number>();
    for (const allocation of activeAllocations) {
      const qty = toQuantityNumber(allocation.shippedQuantity);
      activeByProductionOrder.set(
        allocation.productionOrderId,
        (activeByProductionOrder.get(allocation.productionOrderId) ?? 0) + qty
      );
      if (allocation.shipmentId !== shipment.id) {
        otherByProductionOrder.set(
          allocation.productionOrderId,
          (otherByProductionOrder.get(allocation.productionOrderId) ?? 0) + qty
        );
      }
    }
    const orderState: OrderShipmentState = computeOrderShipmentState(
      shipment.order.quantity,
      shipment.order.productionOrders.map((production) => ({
        id: production.id,
        quantity: production.quantity,
        shippedQuantity: activeByProductionOrder.get(production.id) ?? 0
      }))
    );
    const currentByProductionOrder = new Map<string, { shippedQuantity: number; cartons: number | null; remarks: string | null }>();
    for (const allocation of shipment.allocations) {
      currentByProductionOrder.set(allocation.productionOrderId, {
        shippedQuantity: toQuantityNumber(allocation.shippedQuantity),
        cartons: allocation.cartons,
        remarks: allocation.remarks
      });
    }
    const approvedByProductionOrder = new Map<string, number>();
    const approvedOrderLevel = shipment.exceptions
      .filter((exception) => exception.status === 'APPROVED')
      .reduce((sum, exception) => sum + toQuantityNumber(exception.excessQuantity), 0);
    for (const exception of shipment.exceptions) {
      if (exception.status !== 'APPROVED' || !exception.productionOrderId) continue;
      approvedByProductionOrder.set(
        exception.productionOrderId,
        (approvedByProductionOrder.get(exception.productionOrderId) ?? 0) + toQuantityNumber(exception.excessQuantity)
      );
    }
    const allocationSummary: ShipmentAllocationSummary = summarizeShipmentAllocations(shipment.allocations);
    const userIds = new Set<string>();
    for (const exception of shipment.exceptions) {
      if (exception.requestedBy) userIds.add(exception.requestedBy);
      if (exception.decidedBy) userIds.add(exception.decidedBy);
    }
    const userMap = new Map<string, string>();
    if (userIds.size > 0) {
      const users = await tx.user.findMany({
        where: { id: { in: Array.from(userIds) } },
        select: { id: true, name: true }
      });
      for (const user of users) userMap.set(user.id, user.name);
    }
    const allocationOptions = shipment.order.productionOrders.map((production) => {
      const ordered = toQuantityNumber(production.quantity);
      const other = otherByProductionOrder.get(production.id) ?? 0;
      const current = currentByProductionOrder.get(production.id)?.shippedQuantity ?? 0;
      const projected = roundQuantity(other + current);
      return {
        productionOrderId: production.id,
        productionOrderNo: production.productionOrderNo,
        factoryName: production.factory.name,
        factoryPoNo: production.factoryPoNo,
        orderedQuantity: ordered,
        otherShippedQuantity: roundQuantity(other),
        currentShipmentQuantity: current,
        remainingQuantity: Math.max(roundQuantity(ordered - other), 0),
        projectedQuantity: projected,
        projectedBalanceQuantity: Math.max(roundQuantity(ordered - projected), 0),
        projectedExcessQuantity: Math.max(roundQuantity(projected - ordered), 0),
        approvedExceptionQuantity: roundQuantity(approvedByProductionOrder.get(production.id) ?? 0),
        currentCartons: currentByProductionOrder.get(production.id)?.cartons ?? null,
        currentRemarks: currentByProductionOrder.get(production.id)?.remarks ?? null
      };
    });
    return {
      shipment: {
        ...shipment,
        totalShippedQuantity: allocationSummary.totalShippedQuantity,
        totalAllocationCartons: allocationSummary.totalCartons,
        allocationCount: allocationSummary.allocationCount,
        productionOrderCount: allocationSummary.productionOrderCount,
        approvedOrderExceptionQuantity: roundQuantity(approvedOrderLevel)
      },
      exceptions: shipment.exceptions.map((exception) => ({
        ...exception,
        requestedByName: exception.requestedBy ? userMap.get(exception.requestedBy) ?? null : null,
        decidedByName: exception.decidedBy ? userMap.get(exception.decidedBy) ?? null : null
      })),
      orderState,
      allocationOptions,
      availableStatuses: SHIPMENT_TRANSITIONS[shipment.status]
    };
  });
}

export async function getOrderShipmentSummary(userId: string, workspaceId: string, orderId: string) {
  requireUuid(orderId, 'The order could not be found.');
  await requireShipmentAccess(userId, workspaceId, 'shipment.read');
  return withTenant(workspaceId, userId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, workspaceId },
      select: {
        id: true,
        orderNo: true,
        quantity: true,
        status: true,
        buyer: { select: { name: true } },
        productionOrders: {
          where: { status: { not: 'CANCELLED' } },
          select: {
            id: true,
            productionOrderNo: true,
            quantity: true,
            factory: { select: { name: true } }
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
        }
      }
    });
    if (!order) throw new NotFoundError('The order could not be found in this workspace.');
    const allocations = await tx.shipmentAllocation.findMany({
      where: {
        workspaceId,
        orderId,
        shipment: { workspaceId, status: { not: 'CANCELLED' } }
      },
      select: {
        productionOrderId: true,
        shippedQuantity: true,
        shipment: { select: { id: true, shipmentNo: true, status: true } }
      }
    });
    const shippedByProductionOrder = new Map<string, number>();
    for (const allocation of allocations) {
      const qty = toQuantityNumber(allocation.shippedQuantity);
      shippedByProductionOrder.set(
        allocation.productionOrderId,
        (shippedByProductionOrder.get(allocation.productionOrderId) ?? 0) + qty
      );
    }
    const state = computeOrderShipmentState(
      order.quantity,
      order.productionOrders.map((production) => ({
        id: production.id,
        quantity: production.quantity,
        shippedQuantity: shippedByProductionOrder.get(production.id) ?? 0
      }))
    );
    const shipmentIds = Array.from(new Set(allocations.map((allocation) => allocation.shipment.id)));
    const pendingExceptions = await tx.shipmentException.count({
      where: { workspaceId, orderId, status: 'PENDING' }
    });
    return {
      orderId: order.id,
      orderNo: order.orderNo,
      orderStatus: order.status,
      buyerName: order.buyer.name,
      quantity: toQuantityNumber(order.quantity),
      shippedQuantity: state.shippedQuantity,
      balanceQuantity: state.balanceQuantity,
      shortQuantity: state.shortQuantity,
      excessQuantity: state.excessQuantity,
      progressPercent: state.progressPercent,
      status: state.status,
      productionOrders: state.productionOrders.map((productionState) => {
        const production = order.productionOrders.find((item) => item.id === productionState.productionOrderId);
        return {
          ...productionState,
          productionOrderNo: production?.productionOrderNo ?? null,
          factoryName: production?.factory.name ?? null
        };
      }),
      shipmentCount: shipmentIds.length,
      shipmentIds,
      pendingExceptionCount: pendingExceptions
    };
  });
}

export async function listShipmentOrderOptions(userId: string, workspaceId: string) {
  await requireShipmentAccess(userId, workspaceId, 'shipment.read');
  return withTenant(workspaceId, userId, async (tx) => {
    const orders = await tx.order.findMany({
      where: {
        workspaceId,
        status: { in: ['CONFIRMED', 'ON_HOLD', 'IN_PRODUCTION', 'READY_TO_SHIP', 'PARTIALLY_SHIPPED', 'SHIPPED'] }
      },
      select: {
        id: true,
        orderNo: true,
        styleNo: true,
        styleName: true,
        quantity: true,
        currency: true,
        shipmentDate: true,
        status: true,
        buyer: { select: { id: true, name: true } },
        productionOrders: {
          where: { status: { not: 'CANCELLED' } },
          select: {
            id: true,
            productionOrderNo: true,
            quantity: true,
            factory: { select: { name: true } }
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
        }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 300
    });
    const ordersWithProduction = orders.filter((order) => order.productionOrders.length > 0);
    const allocations = await tx.shipmentAllocation.findMany({
      where: {
        workspaceId,
        orderId: { in: ordersWithProduction.map((order) => order.id) },
        shipment: { workspaceId, status: { not: 'CANCELLED' } }
      },
      select: { orderId: true, productionOrderId: true, shippedQuantity: true }
    });
    const shippedByOrder = new Map<string, Map<string, number>>();
    for (const allocation of allocations) {
      const orderMap = shippedByOrder.get(allocation.orderId) ?? new Map<string, number>();
      orderMap.set(
        allocation.productionOrderId,
        (orderMap.get(allocation.productionOrderId) ?? 0) + toQuantityNumber(allocation.shippedQuantity)
      );
      shippedByOrder.set(allocation.orderId, orderMap);
    }
    return ordersWithProduction.map((order) => {
      const shippedMap = shippedByOrder.get(order.id) ?? new Map<string, number>();
      const state = computeOrderShipmentState(
        order.quantity,
        order.productionOrders.map((production) => ({
          id: production.id,
          quantity: production.quantity,
          shippedQuantity: shippedMap.get(production.id) ?? 0
        }))
      );
      return {
        ...order,
        quantityNumber: toQuantityNumber(order.quantity),
        shippedQuantity: state.shippedQuantity,
        balanceQuantity: state.balanceQuantity,
        shipmentState: state.status,
        productionOrders: order.productionOrders.map((production) => {
          const shipped = shippedMap.get(production.id) ?? 0;
          const ordered = toQuantityNumber(production.quantity);
          return {
            ...production,
            orderedQuantity: ordered,
            shippedQuantity: roundQuantity(shipped),
            remainingQuantity: Math.max(roundQuantity(ordered - shipped), 0)
          };
        })
      };
    });
  });
}

export function shipmentStatusLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

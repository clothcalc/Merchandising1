import type { QuantityLike } from './materials-calc';
import { dateOnly, daysBetween, roundQuantity, toQuantityNumber } from './materials-calc';

const EPSILON = 0.00005;

// ---------------------------------------------------------------------------
// Shipment allocations and order / production-order quantity balances
// ---------------------------------------------------------------------------

export type ShipmentAllocationLike = {
  productionOrderId: string;
  shippedQuantity: QuantityLike;
  cartons?: number | null;
};

export type ShipmentAllocationSummary = {
  totalShippedQuantity: number;
  totalCartons: number;
  allocationCount: number;
  productionOrderCount: number;
  byProductionOrder: Map<string, { shippedQuantity: number; cartons: number }>;
};

export function summarizeShipmentAllocations(allocations: ShipmentAllocationLike[]): ShipmentAllocationSummary {
  const byProductionOrder = new Map<string, { shippedQuantity: number; cartons: number }>();
  let totalShipped = 0;
  let totalCartons = 0;
  for (const allocation of allocations) {
    const quantity = toQuantityNumber(allocation.shippedQuantity);
    const cartons = allocation.cartons && allocation.cartons > 0 ? Math.round(allocation.cartons) : 0;
    totalShipped += quantity;
    totalCartons += cartons;
    const existing = byProductionOrder.get(allocation.productionOrderId) ?? { shippedQuantity: 0, cartons: 0 };
    existing.shippedQuantity = roundQuantity(existing.shippedQuantity + quantity);
    existing.cartons += cartons;
    byProductionOrder.set(allocation.productionOrderId, existing);
  }
  return {
    totalShippedQuantity: roundQuantity(totalShipped),
    totalCartons,
    allocationCount: allocations.length,
    productionOrderCount: byProductionOrder.size,
    byProductionOrder
  };
}

export type ShipmentQuantityStatus = 'NOT_SHIPPED' | 'PARTIAL' | 'SHIPPED' | 'OVER_SHIPPED';

export type ProductionOrderShipmentState = {
  productionOrderId: string;
  orderedQuantity: number;
  shippedQuantity: number;
  balanceQuantity: number;
  shortQuantity: number;
  excessQuantity: number;
  progressPercent: number;
  status: ShipmentQuantityStatus;
};

function classifyShipmentQuantity(
  orderedQuantity: number,
  shippedQuantity: number
): { balanceQuantity: number; excessQuantity: number; shortQuantity: number; progressPercent: number; status: ShipmentQuantityStatus } {
  const ordered = roundQuantity(orderedQuantity);
  const shipped = roundQuantity(shippedQuantity);
  const rawBalance = roundQuantity(ordered - shipped);
  const balanceQuantity = rawBalance > 0 ? rawBalance : 0;
  const excessQuantity = rawBalance < 0 ? roundQuantity(Math.abs(rawBalance)) : 0;
  let status: ShipmentQuantityStatus;
  if (shipped <= EPSILON) status = 'NOT_SHIPPED';
  else if (excessQuantity > EPSILON) status = 'OVER_SHIPPED';
  else if (balanceQuantity <= EPSILON) status = 'SHIPPED';
  else status = 'PARTIAL';
  const progressPercent =
    ordered > 0
      ? Math.round((shipped / ordered) * 10000) / 100
      : shipped > 0
        ? 100
        : 0;
  return {
    balanceQuantity,
    excessQuantity,
    shortQuantity: balanceQuantity,
    progressPercent,
    status
  };
}

export function computeProductionOrderShipmentState(
  productionOrderId: string,
  orderedQuantity: QuantityLike,
  shippedQuantity: QuantityLike
): ProductionOrderShipmentState {
  const ordered = toQuantityNumber(orderedQuantity);
  const shipped = toQuantityNumber(shippedQuantity);
  const classified = classifyShipmentQuantity(ordered, shipped);
  return {
    productionOrderId,
    orderedQuantity: ordered,
    shippedQuantity: shipped,
    balanceQuantity: classified.balanceQuantity,
    shortQuantity: classified.shortQuantity,
    excessQuantity: classified.excessQuantity,
    progressPercent: classified.progressPercent,
    status: classified.status
  };
}

export type OrderShipmentState = {
  orderQuantity: number;
  shippedQuantity: number;
  balanceQuantity: number;
  shortQuantity: number;
  excessQuantity: number;
  progressPercent: number;
  status: ShipmentQuantityStatus;
  productionOrders: ProductionOrderShipmentState[];
};

export function computeOrderShipmentState(
  orderQuantity: QuantityLike,
  productionOrders: Array<{ id: string; quantity: QuantityLike; shippedQuantity: QuantityLike }>
): OrderShipmentState {
  const productionStates = productionOrders.map((item) =>
    computeProductionOrderShipmentState(item.id, item.quantity, item.shippedQuantity)
  );
  const shippedTotal = roundQuantity(
    productionStates.reduce((sum, item) => sum + item.shippedQuantity, 0)
  );
  const classified = classifyShipmentQuantity(toQuantityNumber(orderQuantity), shippedTotal);
  const anyOver = productionStates.some((item) => item.status === 'OVER_SHIPPED');
  let status = classified.status;
  if (anyOver && classified.status !== 'OVER_SHIPPED') {
    // A production order can only be over-shipped while the order total is still within
    // quantity when allocations are uneven; surface the over-shipment explicitly.
    status = 'OVER_SHIPPED';
  }
  return {
    orderQuantity: toQuantityNumber(orderQuantity),
    shippedQuantity: shippedTotal,
    balanceQuantity: classified.balanceQuantity,
    shortQuantity: classified.shortQuantity,
    excessQuantity: classified.excessQuantity,
    progressPercent: classified.progressPercent,
    status,
    productionOrders: productionStates
  };
}

export type ShipmentExceptionLike = {
  productionOrderId: string | null;
  excessQuantity: QuantityLike;
  status?: string;
};

export type ShipmentOverageInput = {
  orderQuantity: QuantityLike;
  productionOrders: Array<{ id: string; quantity: QuantityLike; existingShippedQuantity: QuantityLike }>;
  requestedAllocations: Array<{ productionOrderId: string; shippedQuantity: QuantityLike }>;
  approvedExceptions: ShipmentExceptionLike[];
};

export type ProductionOrderOverage = {
  productionOrderId: string;
  orderedQuantity: number;
  existingShippedQuantity: number;
  requestedQuantity: number;
  cumulativeShippedQuantity: number;
  excessQuantity: number;
  coveredQuantity: number;
  uncoveredQuantity: number;
};

export type ShipmentOverageResult = {
  withinLimit: boolean;
  cumulativeShippedQuantity: number;
  orderExcessQuantity: number;
  coveredOrderExcessQuantity: number;
  uncoveredOrderExcessQuantity: number;
  uncoveredTotalQuantity: number;
  productionOrderOverages: ProductionOrderOverage[];
};

function approvedExceptionQuantity(
  exceptions: ShipmentExceptionLike[],
  productionOrderId: string | null
): number {
  return roundQuantity(
    exceptions
      .filter((item) => {
        if (item.status !== undefined && item.status !== 'APPROVED') return false;
        return productionOrderId === null ? true : item.productionOrderId === productionOrderId;
      })
      .reduce((sum, item) => sum + Math.max(toQuantityNumber(item.excessQuantity), 0), 0)
  );
}

export function computeShipmentOverages(input: ShipmentOverageInput): ShipmentOverageResult {
  const requestedByProductionOrder = new Map<string, number>();
  for (const allocation of input.requestedAllocations) {
    requestedByProductionOrder.set(
      allocation.productionOrderId,
      roundQuantity(
        (requestedByProductionOrder.get(allocation.productionOrderId) ?? 0) +
          toQuantityNumber(allocation.shippedQuantity)
      )
    );
  }
  let requestedTotal = 0;
  let existingTotal = 0;
  let uncoveredProductionOrderTotal = 0;
  const productionOrderOverages: ProductionOrderOverage[] = input.productionOrders.map((productionOrder) => {
    const existing = roundQuantity(Math.max(toQuantityNumber(productionOrder.existingShippedQuantity), 0));
    const requested = roundQuantity(requestedByProductionOrder.get(productionOrder.id) ?? 0);
    const cumulative = roundQuantity(existing + requested);
    const ordered = toQuantityNumber(productionOrder.quantity);
    const excess = cumulative > ordered ? roundQuantity(cumulative - ordered) : 0;
    const covered = Math.min(excess, approvedExceptionQuantity(input.approvedExceptions, productionOrder.id));
    const uncovered = roundQuantity(excess - covered);
    existingTotal += existing;
    requestedTotal += requested;
    uncoveredProductionOrderTotal += uncovered;
    return {
      productionOrderId: productionOrder.id,
      orderedQuantity: ordered,
      existingShippedQuantity: existing,
      requestedQuantity: requested,
      cumulativeShippedQuantity: cumulative,
      excessQuantity: excess,
      coveredQuantity: covered,
      uncoveredQuantity: uncovered
    };
  });
  const cumulativeOrderTotal = roundQuantity(existingTotal + requestedTotal);
  const orderExcess = Math.max(roundQuantity(cumulativeOrderTotal - toQuantityNumber(input.orderQuantity)), 0);
  // Any approved exception on the shipment contributes to covering the order total; the
  // order-level cap prevents double counting between production-order and order exceptions.
  const orderCovered = Math.min(orderExcess, approvedExceptionQuantity(input.approvedExceptions, null));
  const uncoveredOrder = roundQuantity(orderExcess - orderCovered);
  const uncoveredTotal = Math.max(roundQuantity(uncoveredProductionOrderTotal), uncoveredOrder);
  return {
    withinLimit: uncoveredProductionOrderTotal <= EPSILON && uncoveredOrder <= EPSILON,
    cumulativeShippedQuantity: cumulativeOrderTotal,
    orderExcessQuantity: orderExcess,
    coveredOrderExcessQuantity: orderCovered,
    uncoveredOrderExcessQuantity: uncoveredOrder,
    uncoveredTotalQuantity: uncoveredTotal,
    productionOrderOverages
  };
}

// ---------------------------------------------------------------------------
// Commercial invoice payments and aging
// ---------------------------------------------------------------------------

export type InvoiceReceiptLike = {
  amount: QuantityLike;
  status?: string;
};

export type InvoicePaymentSummary = {
  totalAmount: number;
  confirmedPaidAmount: number;
  draftReceiptAmount: number;
  cancelledReceiptAmount: number;
  outstandingAmount: number;
  overpaidAmount: number;
  isFullyPaid: boolean;
  hasConfirmedReceipts: boolean;
  receiptCount: number;
  confirmedReceiptCount: number;
};

export function computeInvoicePaymentSummary(
  totalAmount: QuantityLike,
  receipts: InvoiceReceiptLike[]
): InvoicePaymentSummary {
  const total = roundQuantity(Math.max(toQuantityNumber(totalAmount), 0));
  let confirmedPaid = 0;
  let draft = 0;
  let cancelled = 0;
  let confirmedCount = 0;
  for (const receipt of receipts) {
    const amount = toQuantityNumber(receipt.amount);
    const status = receipt.status ?? 'CONFIRMED';
    if (status === 'CONFIRMED') {
      confirmedPaid += amount;
      confirmedCount += 1;
    } else if (status === 'DRAFT') {
      draft += amount;
    } else if (status === 'CANCELLED') {
      cancelled += amount;
    }
  }
  confirmedPaid = roundQuantity(confirmedPaid);
  draft = roundQuantity(draft);
  cancelled = roundQuantity(cancelled);
  const outstanding = Math.max(roundQuantity(total - confirmedPaid), 0);
  const overpaid = Math.max(roundQuantity(confirmedPaid - total), 0);
  return {
    totalAmount: total,
    confirmedPaidAmount: confirmedPaid,
    draftReceiptAmount: draft,
    cancelledReceiptAmount: cancelled,
    outstandingAmount: outstanding,
    overpaidAmount: overpaid,
    isFullyPaid: total > 0 ? outstanding <= EPSILON : confirmedPaid > 0,
    hasConfirmedReceipts: confirmedCount > 0,
    receiptCount: receipts.length,
    confirmedReceiptCount: confirmedCount
  };
}

export const INVOICE_AGING_BUCKETS = ['CURRENT', '1_30', '31_60', '61_90', 'OVER_90'] as const;
export type InvoiceAgingBucket = (typeof INVOICE_AGING_BUCKETS)[number];

export type InvoiceAgingState = {
  dueDate: string | null;
  overdueDays: number;
  isOverdue: boolean;
  bucket: InvoiceAgingBucket;
};

export function computeInvoiceAging(
  dueDate: Date | string | null | undefined,
  outstandingAmount: QuantityLike,
  today: string
): InvoiceAgingState {
  const dueDateString = dateOnly(dueDate);
  const outstanding = toQuantityNumber(outstandingAmount);
  if (outstanding <= EPSILON || !dueDateString) {
    return { dueDate: dueDateString, overdueDays: 0, isOverdue: false, bucket: 'CURRENT' };
  }
  if (dueDateString >= today) {
    return { dueDate: dueDateString, overdueDays: 0, isOverdue: false, bucket: 'CURRENT' };
  }
  const overdueDays = Math.max(daysBetween(dueDateString, today), 0);
  let bucket: InvoiceAgingBucket;
  if (overdueDays <= 30) bucket = '1_30';
  else if (overdueDays <= 60) bucket = '31_60';
  else if (overdueDays <= 90) bucket = '61_90';
  else bucket = 'OVER_90';
  return { dueDate: dueDateString, overdueDays, isOverdue: overdueDays > 0, bucket };
}

export function invoiceAgingBucketLabel(bucket: InvoiceAgingBucket): string {
  switch (bucket) {
    case 'CURRENT':
      return 'Current';
    case '1_30':
      return '1-30 days';
    case '31_60':
      return '31-60 days';
    case '61_90':
      return '61-90 days';
    case 'OVER_90':
      return 'Over 90 days';
  }
}

export type InvoiceAgingEntry = {
  totalAmount: QuantityLike;
  receipts: InvoiceReceiptLike[];
  dueDate: Date | string | null | undefined;
  status?: string;
};

export function summarizeInvoiceAging(entries: InvoiceAgingEntry[], today: string) {
  const buckets = new Map<InvoiceAgingBucket, { invoiceCount: number; outstandingAmount: number; overdueAmount: number }>();
  for (const bucket of INVOICE_AGING_BUCKETS) {
    buckets.set(bucket, { invoiceCount: 0, outstandingAmount: 0, overdueAmount: 0 });
  }
  let outstandingTotal = 0;
  let overdueInvoiceCount = 0;
  let overdueAmount = 0;
  for (const entry of entries) {
    if (entry.status === 'DRAFT' || entry.status === 'CANCELLED' || entry.status === 'SUPERSEDED') continue;
    const payments = computeInvoicePaymentSummary(entry.totalAmount, entry.receipts);
    if (payments.outstandingAmount <= EPSILON) continue;
    const aging = computeInvoiceAging(entry.dueDate, payments.outstandingAmount, today);
    const bucket = buckets.get(aging.bucket);
    if (bucket) {
      bucket.invoiceCount += 1;
      bucket.outstandingAmount = roundQuantity(bucket.outstandingAmount + payments.outstandingAmount);
      if (aging.isOverdue) bucket.overdueAmount = roundQuantity(bucket.overdueAmount + payments.outstandingAmount);
    }
    outstandingTotal = roundQuantity(outstandingTotal + payments.outstandingAmount);
    if (aging.isOverdue) {
      overdueInvoiceCount += 1;
      overdueAmount = roundQuantity(overdueAmount + payments.outstandingAmount);
    }
  }
  return {
    outstandingTotal,
    overdueInvoiceCount,
    overdueAmount,
    buckets: INVOICE_AGING_BUCKETS.map((bucket) => ({
      bucket,
      ...(buckets.get(bucket) ?? { invoiceCount: 0, outstandingAmount: 0, overdueAmount: 0 })
    }))
  };
}

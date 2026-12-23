import type { Prisma } from '@prisma/client';
import type { ReportFilters, ReportGrouping } from './filters';
import { toNumber } from './calc';
import {
  computeInvoiceAging,
  computeInvoicePaymentSummary,
  invoiceAgingBucketLabel,
  summarizeShipmentAllocations,
  type InvoiceAgingBucket
} from '../workflow/shipment-calc';
import { computeActivityView, dateOnlyString, type TnaDerivedStatus } from '../workflow/tna-calc';
import { computeDeliveryReconciliation, computeMaterialBookingStatus } from '../workflow/materials-calc';

/**
 * Hard ceiling on how many source rows one report request may load. Reports are
 * analytical views, so the loader stops at this many rows per collection rather
 * than letting a workspace with a very large ledger exhaust worker memory.
 */
export const MAX_SOURCE_ROWS = 15000;

export type OrderLite = {
  id: string;
  orderNo: string;
  buyerId: string;
  buyerName: string;
  buyerCountry: string | null;
  merchandiserId: string;
  merchandiserName: string;
  currency: string;
  quantity: number;
  unitPrice: number;
  orderValue: number;
  deliveryDate: string | null;
  shipmentDate: string | null;
  status: string;
  createdAt: string;
  factoryId: string | null;
  factoryName: string | null;
  shippedQuantity: number;
  firstShipmentDate: string | null;
  invoicedAmount: number;
  collectedAmount: number;
  outstandingAmount: number;
  overdueActivities: number;
  open: boolean;
  fullyShipped: boolean;
  overdue: boolean;
};

export type ProductionOrderLite = {
  id: string;
  productionOrderNo: string;
  orderId: string;
  orderNo: string;
  buyerName: string;
  merchandiserName: string;
  factoryId: string;
  factoryName: string;
  quantity: number;
  unitPrice: number;
  currency: string;
  deliveryDate: string | null;
  shipmentDate: string | null;
  status: string;
  shippedQuantity: number;
  producedQuantity: number;
  reportCount: number;
  progressPercent: number;
  late: boolean;
};

export type ActivityLite = {
  id: string;
  code: string;
  name: string;
  section: string;
  department: string;
  priority: string;
  status: string;
  derivedStatus: TnaDerivedStatus;
  effectiveDate: string | null;
  overdueDays: number;
  orderId: string;
  orderNo: string;
  buyerName: string;
  productionOrderNo: string | null;
  responsibleName: string | null;
};

export type ApprovalLite = {
  id: string;
  approvalNo: string;
  type: string;
  title: string;
  status: string;
  deadline: string | null;
  orderId: string;
  orderNo: string;
  ageDays: number;
  overdueDays: number;
  isOverdue: boolean;
};

export type SampleLite = {
  id: string;
  sampleNo: string;
  title: string;
  category: string;
  status: string;
  orderId: string;
  orderNo: string;
  revisionNo: number;
  requestDate: string | null;
  dueDate: string | null;
  ageDays: number;
  overdueDays: number;
  isOverdue: boolean;
};

export type MaterialLite = {
  type: 'FABRIC' | 'TRIM';
  id: string;
  reference: string;
  itemName: string;
  typeLabel: string;
  orderId: string;
  orderNo: string;
  requiredQuantity: number;
  acceptedQuantity: number;
  shortageQuantity: number;
  unit: string;
  requiredInHouseDate: string | null;
  status: string;
  isOverdue: boolean;
};

export type DailyReportLite = {
  id: string;
  orderId: string;
  orderNo: string;
  productionOrderId: string;
  reportDate: string;
  planQuantity: number;
  actualQuantity: number;
  section: string;
};

export type ShipmentLite = {
  id: string;
  shipmentNo: string;
  orderId: string;
  orderNo: string;
  buyerName: string;
  mode: string;
  status: string;
  etd: string | null;
  actualDate: string | null;
  buyerConfirmationStatus: string;
  shippedQuantity: number;
  cartons: number;
  productionOrderCount: number;
  cancelled: boolean;
};

export type InvoiceLite = {
  id: string;
  invoiceNo: string;
  revisionNo: number;
  orderId: string;
  orderNo: string;
  buyerName: string;
  currency: string;
  totalAmount: number;
  confirmedPaid: number;
  outstanding: number;
  issueDate: string | null;
  dueDate: string | null;
  status: string;
  agingBucket: InvoiceAgingBucket;
  agingLabel: string;
  overdueDays: number;
  isOverdue: boolean;
  receiptCount: number;
};

export type ReportContext = {
  workspaceId: string;
  today: string;
  filters: ReportFilters;
  grouping: ReportGrouping;
  orders: OrderLite[];
  productionOrders: ProductionOrderLite[];
  activities: ActivityLite[];
  approvals: ApprovalLite[];
  samples: SampleLite[];
  materials: MaterialLite[];
  dailyReports: DailyReportLite[];
  shipments: ShipmentLite[];
  invoices: InvoiceLite[];
  labels: Record<string, string>;
  truncated: boolean;
};

const OPEN_ORDER_STATUSES = ['CONFIRMED', 'ON_HOLD', 'IN_PRODUCTION', 'READY_TO_SHIP', 'PARTIALLY_SHIPPED'];

function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(to + 'T00:00:00.000Z') - Date.parse(from + 'T00:00:00.000Z')) / 86400000
  );
}

function buildOrderWhere(workspaceId: string, filters: ReportFilters): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = { workspaceId };
  if (filters.orderId) where.id = filters.orderId;
  if (filters.buyerId) where.buyerId = filters.buyerId;
  if (filters.merchandiserId) where.assignedMerchandiserId = filters.merchandiserId;
  if (filters.status) where.status = filters.status;
  if (filters.factoryId) where.productionOrders = { some: { factoryId: filters.factoryId } };
  if (filters.search) {
    where.OR = [
      { orderNo: { contains: filters.search, mode: 'insensitive' } },
      { buyerPoNo: { contains: filters.search, mode: 'insensitive' } },
      { styleNo: { contains: filters.search, mode: 'insensitive' } },
      { styleName: { contains: filters.search, mode: 'insensitive' } }
    ];
  }
  return where;
}

/**
 * Loads every source row the 15 reports need inside the caller's tenant
 * transaction. Order-scoped filters (buyer, factory, merchandiser, order,
 * status, search) narrow the order set once; each report then applies the date
 * range to its own natural date field.
 */
export async function loadReportContext(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  filters: ReportFilters,
  today: string,
  grouping: ReportGrouping
): Promise<ReportContext> {
  const orderRows = await tx.order.findMany({
    where: buildOrderWhere(workspaceId, filters),
    select: {
      id: true,
      orderNo: true,
      buyerId: true,
      currency: true,
      quantity: true,
      unitPrice: true,
      orderValue: true,
      deliveryDate: true,
      shipmentDate: true,
      status: true,
      createdAt: true,
      assignedMerchandiserId: true,
      buyer: { select: { name: true, countryCode: true } },
      productionOrders: {
        select: {
          id: true,
          productionOrderNo: true,
          factoryId: true,
          quantity: true,
          unitPrice: true,
          currency: true,
          deliveryDate: true,
          shipmentDate: true,
          status: true,
          assignedMerchandiserId: true,
          factory: { select: { name: true } }
        },
        orderBy: [{ productionOrderNo: 'asc' }, { id: 'asc' }]
      }
    },
    orderBy: [{ deliveryDate: 'asc' }, { orderNo: 'asc' }, { id: 'asc' }],
    take: MAX_SOURCE_ROWS
  });

  const orderIds = orderRows.map((row) => row.id);
  const orderById = new Map(orderRows.map((row) => [row.id, row]));
  const empty: ReportContext = {
    workspaceId,
    today,
    filters,
    grouping,
    orders: [],
    productionOrders: [],
    activities: [],
    approvals: [],
    samples: [],
    materials: [],
    dailyReports: [],
    shipments: [],
    invoices: [],
    labels: {},
    truncated: false
  };
  if (orderIds.length === 0) return empty;

  const scope = { orderId: { in: orderIds } };
  const [userRows, activityRows, approvalRows, sampleRows, fabricRows, trimRows, reportRows, shipmentRows, invoiceRows] =
    await Promise.all([
      tx.user.findMany({ select: { id: true, name: true } }),
      tx.tnaActivity.findMany({
        where: { workspaceId, ...scope },
        orderBy: [{ plannedDate: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }, { id: 'asc' }],
        take: MAX_SOURCE_ROWS
      }),
      tx.approvalRequest.findMany({
        where: { workspaceId, ...scope },
        orderBy: [{ deadline: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
        take: MAX_SOURCE_ROWS
      }),
      tx.sample.findMany({
        where: { workspaceId, ...scope },
        include: { revisions: { orderBy: { revisionNo: 'desc' }, take: 1 } },
        orderBy: [{ createdAt: 'desc' }, { sampleNo: 'asc' }, { id: 'asc' }],
        take: MAX_SOURCE_ROWS
      }),
      tx.fabricBooking.findMany({
        where: { workspaceId, ...scope },
        include: { deliveries: true },
        orderBy: [{ requiredInHouseDate: 'asc' }, { fabricBookingNo: 'asc' }],
        take: MAX_SOURCE_ROWS
      }),
      tx.trimBooking.findMany({
        where: { workspaceId, ...scope },
        include: { deliveries: true },
        orderBy: [{ requiredInHouseDate: 'asc' }, { trimBookingNo: 'asc' }],
        take: MAX_SOURCE_ROWS
      }),
      tx.productionDailyReport.findMany({
        where: { workspaceId, ...scope },
        select: {
          id: true,
          orderId: true,
          productionOrderId: true,
          reportDate: true,
          planQuantity: true,
          actualQuantity: true,
          section: true
        },
        orderBy: [{ reportDate: 'asc' }, { id: 'asc' }],
        take: MAX_SOURCE_ROWS
      }),
      tx.shipment.findMany({
        where: { workspaceId, ...scope },
        include: { allocations: true },
        orderBy: [{ etd: 'asc' }, { shipmentNo: 'asc' }],
        take: MAX_SOURCE_ROWS
      }),
      tx.commercialInvoice.findMany({
        where: { workspaceId, ...scope },
        include: { receipts: { select: { amount: true, status: true } } },
        orderBy: [{ dueDate: 'asc' }, { invoiceNo: 'asc' }],
        take: MAX_SOURCE_ROWS
      })
    ]);

  const userNameMap = new Map(userRows.map((row) => [row.id, row.name]));
  const labels: Record<string, string> = {};

  // --- shipments -----------------------------------------------------------
  const shipments: ShipmentLite[] = shipmentRows.map((row) => {
    const summary = summarizeShipmentAllocations(
      row.allocations.map((allocation) => ({
        productionOrderId: allocation.productionOrderId,
        shippedQuantity: allocation.shippedQuantity,
        cartons: allocation.cartons
      }))
    );
    return {
      id: row.id,
      shipmentNo: row.shipmentNo,
      orderId: row.orderId,
      orderNo: orderById.get(row.orderId)?.orderNo ?? '',
      buyerName: orderById.get(row.orderId)?.buyer.name ?? '',
      mode: row.mode,
      status: row.status,
      etd: dateOnlyString(row.etd),
      actualDate: dateOnlyString(row.actualShipmentDate),
      buyerConfirmationStatus: row.buyerConfirmationStatus,
      shippedQuantity: summary.totalShippedQuantity,
      cartons: summary.totalCartons,
      productionOrderCount: summary.productionOrderCount,
      cancelled: row.status === 'CANCELLED' || row.cancelledAt !== null
    };
  });

  const shippedByOrder = new Map<string, number>();
  const firstShipmentByOrder = new Map<string, string>();
  for (const shipment of shipments) {
    if (shipment.cancelled) continue;
    shippedByOrder.set(shipment.orderId, (shippedByOrder.get(shipment.orderId) ?? 0) + shipment.shippedQuantity);
    if (shipment.actualDate) {
      const current = firstShipmentByOrder.get(shipment.orderId);
      if (!current || shipment.actualDate < current) firstShipmentByOrder.set(shipment.orderId, shipment.actualDate);
    }
  }

  // --- invoices ------------------------------------------------------------
  const invoices: InvoiceLite[] = invoiceRows.map((row) => {
    const payments = computeInvoicePaymentSummary(
      row.totalAmount,
      row.receipts.map((receipt) => ({ amount: receipt.amount, status: receipt.status }))
    );
    const aging = computeInvoiceAging(row.dueDate, payments.outstandingAmount, today);
    const order = orderById.get(row.orderId);
    return {
      id: row.id,
      invoiceNo: row.invoiceNo,
      revisionNo: row.revisionNo,
      orderId: row.orderId,
      orderNo: order?.orderNo ?? '',
      buyerName: order?.buyer.name ?? '',
      currency: row.currency,
      totalAmount: payments.totalAmount,
      confirmedPaid: payments.confirmedPaidAmount,
      outstanding: payments.outstandingAmount,
      issueDate: dateOnlyString(row.issueDate),
      dueDate: dateOnlyString(row.dueDate),
      status: row.status,
      agingBucket: aging.bucket,
      agingLabel: invoiceAgingBucketLabel(aging.bucket),
      overdueDays: aging.overdueDays,
      isOverdue: aging.isOverdue,
      receiptCount: payments.receiptCount
    };
  });

  const invoicedByOrder = new Map<string, number>();
  const collectedByOrder = new Map<string, number>();
  const outstandingByOrder = new Map<string, number>();
  for (const invoice of invoices) {
    if (invoice.status === 'CANCELLED' || invoice.status === 'SUPERSEDED' || invoice.status === 'DRAFT') continue;
    invoicedByOrder.set(invoice.orderId, (invoicedByOrder.get(invoice.orderId) ?? 0) + invoice.totalAmount);
    collectedByOrder.set(invoice.orderId, (collectedByOrder.get(invoice.orderId) ?? 0) + invoice.confirmedPaid);
    outstandingByOrder.set(invoice.orderId, (outstandingByOrder.get(invoice.orderId) ?? 0) + invoice.outstanding);
  }

  // --- T&A activities ------------------------------------------------------
  const activityRowsMapped: ActivityLite[] = activityRows.map((row) => {
    const view = computeActivityView(
      {
        ...row,
        dependsOnCodes: row.dependsOnCodes ?? []
      },
      today
    );
    const order = orderById.get(row.orderId);
    const productionOrder = order?.productionOrders.find((item) => item.id === row.productionOrderId);
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      section: row.section,
      department: row.department,
      priority: row.priority,
      status: row.status,
      derivedStatus: view.derivedStatus,
      effectiveDate: view.effectiveDate,
      overdueDays: view.overdueDays,
      orderId: row.orderId,
      orderNo: order?.orderNo ?? '',
      buyerName: order?.buyer.name ?? '',
      productionOrderNo: productionOrder?.productionOrderNo ?? null,
      responsibleName: row.responsibleUserId ? userNameMap.get(row.responsibleUserId) ?? null : null
    };
  });
  const activities = activityRowsMapped.filter(
    (activity) => !filters.department || activity.department === filters.department
  );

  const overdueByOrder = new Map<string, number>();
  for (const activity of activities) {
    if (activity.derivedStatus !== 'OVERDUE') continue;
    overdueByOrder.set(activity.orderId, (overdueByOrder.get(activity.orderId) ?? 0) + 1);
  }

  // --- production orders ---------------------------------------------------
  const producedByProductionOrder = new Map<string, { quantity: number; count: number }>();
  const dailyReports: DailyReportLite[] = reportRows.map((row) => {
    const order = orderById.get(row.orderId);
    const produced = producedByProductionOrder.get(row.productionOrderId) ?? { quantity: 0, count: 0 };
    produced.quantity += toNumber(row.actualQuantity);
    produced.count += 1;
    producedByProductionOrder.set(row.productionOrderId, produced);
    return {
      id: row.id,
      orderId: row.orderId,
      orderNo: order?.orderNo ?? '',
      productionOrderId: row.productionOrderId,
      reportDate: dateOnlyString(row.reportDate) ?? '',
      planQuantity: toNumber(row.planQuantity),
      actualQuantity: toNumber(row.actualQuantity),
      section: row.section
    };
  });

  const productionOrders: ProductionOrderLite[] = [];
  for (const order of orderRows) {
    for (const productionOrder of order.productionOrders) {
      const shipped = shipments
        .filter((shipment) => !shipment.cancelled && shipment.orderId === order.id)
        .flatMap((shipment) => shipmentRows.find((row) => row.id === shipment.id)?.allocations ?? [])
        .filter((allocation) => allocation.productionOrderId === productionOrder.id)
        .reduce((total, allocation) => total + toNumber(allocation.shippedQuantity), 0);
      const produced = producedByProductionOrder.get(productionOrder.id) ?? { quantity: 0, count: 0 };
      const quantity = toNumber(productionOrder.quantity);
      const deliveryDate = dateOnlyString(productionOrder.deliveryDate);
      productionOrders.push({
        id: productionOrder.id,
        productionOrderNo: productionOrder.productionOrderNo,
        orderId: order.id,
        orderNo: order.orderNo,
        buyerName: order.buyer.name,
        merchandiserName: userNameMap.get(productionOrder.assignedMerchandiserId ?? order.assignedMerchandiserId) ?? 'Unassigned',
        factoryId: productionOrder.factoryId,
        factoryName: productionOrder.factory.name,
        quantity,
        unitPrice: toNumber(productionOrder.unitPrice),
        currency: productionOrder.currency ?? order.currency,
        deliveryDate,
        shipmentDate: dateOnlyString(productionOrder.shipmentDate),
        status: productionOrder.status,
        shippedQuantity: shipped,
        producedQuantity: produced.quantity,
        reportCount: produced.count,
        progressPercent: quantity > 0 ? Math.round((produced.quantity / quantity) * 10000) / 100 : 0,
        late: !!deliveryDate && deliveryDate < today && shipped < quantity && productionOrder.status !== 'CANCELLED'
      });
    }
  }

  // --- orders with derived fields -----------------------------------------
  const orders: OrderLite[] = orderRows.map((row) => {
    const quantity = toNumber(row.quantity);
    const shipped = shippedByOrder.get(row.id) ?? 0;
    const deliveryDate = dateOnlyString(row.deliveryDate);
    const fullyShipped = quantity > 0 ? shipped + 0.00005 >= quantity : shipped > 0;
    return {
      id: row.id,
      orderNo: row.orderNo,
      buyerId: row.buyerId,
      buyerName: row.buyer.name,
      buyerCountry: row.buyer.countryCode,
      merchandiserId: row.assignedMerchandiserId,
      merchandiserName: userNameMap.get(row.assignedMerchandiserId) ?? 'Unassigned',
      currency: row.currency,
      quantity,
      unitPrice: toNumber(row.unitPrice),
      orderValue: toNumber(row.orderValue),
      deliveryDate,
      shipmentDate: dateOnlyString(row.shipmentDate),
      status: row.status,
      createdAt: row.createdAt.toISOString().slice(0, 10),
      factoryId: row.productionOrders[0]?.factoryId ?? null,
      factoryName: row.productionOrders[0]?.factory.name ?? null,
      shippedQuantity: shipped,
      firstShipmentDate: firstShipmentByOrder.get(row.id) ?? null,
      invoicedAmount: invoicedByOrder.get(row.id) ?? 0,
      collectedAmount: collectedByOrder.get(row.id) ?? 0,
      outstandingAmount: outstandingByOrder.get(row.id) ?? 0,
      overdueActivities: overdueByOrder.get(row.id) ?? 0,
      open: OPEN_ORDER_STATUSES.includes(row.status),
      fullyShipped,
      overdue: !!deliveryDate && deliveryDate < today && !fullyShipped && row.status !== 'CANCELLED'
    };
  });

  // --- approvals -----------------------------------------------------------
  const approvals: ApprovalLite[] = approvalRows.map((row) => {
    const order = orderById.get(row.orderId);
    const created = row.submittedAt ?? row.createdAt;
    const ageDays = Math.max(daysBetween(created.toISOString().slice(0, 10), today), 0);
    const deadline = dateOnlyString(row.deadline);
    const pending = row.status === 'PENDING' || row.status === 'DRAFT_REQUEST';
    const overdueDays = pending && deadline && deadline < today ? daysBetween(deadline, today) : 0;
    return {
      id: row.id,
      approvalNo: row.approvalNo,
      type: row.type,
      title: row.title,
      status: row.status,
      deadline,
      orderId: row.orderId,
      orderNo: order?.orderNo ?? '',
      ageDays,
      overdueDays,
      isOverdue: overdueDays > 0
    };
  });

  // --- samples -------------------------------------------------------------
  const samples: SampleLite[] = sampleRows.map((row) => {
    const order = orderById.get(row.orderId);
    const latest = row.revisions[0] ?? null;
    const requestDate = dateOnlyString(latest?.requestDate) ?? row.createdAt.toISOString().slice(0, 10);
    const dueDate = dateOnlyString(latest?.dueDate);
    const ageDays = Math.max(daysBetween(requestDate, today), 0);
    const open = row.status !== 'APPROVED' && row.status !== 'REJECTED' && row.status !== 'CANCELLED';
    const overdueDays = open && dueDate && dueDate < today ? daysBetween(dueDate, today) : 0;
    return {
      id: row.id,
      sampleNo: row.sampleNo,
      title: row.title,
      category: row.category,
      status: row.status,
      orderId: row.orderId,
      orderNo: order?.orderNo ?? '',
      revisionNo: row.currentRevisionNo,
      requestDate,
      dueDate,
      ageDays,
      overdueDays,
      isOverdue: overdueDays > 0
    };
  });

  // --- materials -----------------------------------------------------------
  const materials: MaterialLite[] = [
    ...fabricRows.map((row) => {
      const reconciliation = computeDeliveryReconciliation(row.requiredQuantity, row.deliveries);
      const requiredInHouseDate = dateOnlyString(row.requiredInHouseDate);
      return {
        type: 'FABRIC' as const,
        typeLabel: 'Fabric',
        id: row.id,
        reference: row.fabricBookingNo,
        itemName: row.fabricName,
        orderId: row.orderId,
        orderNo: orderById.get(row.orderId)?.orderNo ?? '',
        requiredQuantity: reconciliation.requiredQuantity,
        acceptedQuantity: reconciliation.totalAccepted,
        shortageQuantity: reconciliation.shortageQuantity,
        unit: row.unit,
        requiredInHouseDate,
        status: computeMaterialBookingStatus(row.status, row.requiredQuantity, row.deliveries, {
          today,
          requiredInHouseDate
        }),
        isOverdue: !!requiredInHouseDate && requiredInHouseDate < today && reconciliation.hasShortage
      };
    }),
    ...trimRows.map((row) => {
      const reconciliation = computeDeliveryReconciliation(row.requiredQuantity, row.deliveries);
      const requiredInHouseDate = dateOnlyString(row.requiredInHouseDate);
      return {
        type: 'TRIM' as const,
        typeLabel: 'Trim',
        id: row.id,
        reference: row.trimBookingNo,
        itemName: row.itemName,
        orderId: row.orderId,
        orderNo: orderById.get(row.orderId)?.orderNo ?? '',
        requiredQuantity: reconciliation.requiredQuantity,
        acceptedQuantity: reconciliation.totalAccepted,
        shortageQuantity: reconciliation.shortageQuantity,
        unit: row.unit,
        requiredInHouseDate,
        status: computeMaterialBookingStatus(row.status, row.requiredQuantity, row.deliveries, {
          today,
          requiredInHouseDate
        }),
        isOverdue: !!requiredInHouseDate && requiredInHouseDate < today && reconciliation.hasShortage
      };
    })
  ];

  // --- filter labels -------------------------------------------------------
  if (filters.buyerId) {
    const buyer = orderRows.find((row) => row.buyerId === filters.buyerId);
    if (buyer) labels[filters.buyerId] = buyer.buyer.name;
  }
  if (filters.merchandiserId) {
    labels[filters.merchandiserId] = userNameMap.get(filters.merchandiserId) ?? filters.merchandiserId;
  }
  if (filters.factoryId) {
    const factory = orderRows.flatMap((row) => row.productionOrders).find((row) => row.factoryId === filters.factoryId);
    if (factory) labels[filters.factoryId] = factory.factory.name;
  }
  if (filters.orderId) {
    labels[filters.orderId] = orderById.get(filters.orderId)?.orderNo ?? filters.orderId;
  }

  return {
    workspaceId,
    today,
    filters,
    grouping,
    orders,
    productionOrders,
    activities,
    approvals,
    samples,
    materials,
    dailyReports,
    shipments,
    invoices,
    labels,
    truncated:
      orderRows.length >= MAX_SOURCE_ROWS ||
      activityRows.length >= MAX_SOURCE_ROWS ||
      shipmentRows.length >= MAX_SOURCE_ROWS ||
      invoiceRows.length >= MAX_SOURCE_ROWS
  };
}

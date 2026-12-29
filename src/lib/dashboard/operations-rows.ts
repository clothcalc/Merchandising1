import type {
  Prisma,
  ProductionPlanStatus,
  ProductionReportStatus,
  ProductionSection
} from 'gmms-prisma-sqlite';
import { asDatedRows } from './json-rows';

/**
 * The dashboard operations group used to run about a dozen statements inside one
 * transaction: production orders (with plan lines and daily reports), inspections,
 * defects, and then the eight risk-input reads. On the live database each statement
 * costs a full round trip, so the group now arrives as one jsonb statement.
 *
 * The shapes below mirror the Prisma results the existing mappers were written
 * against, so no mapper changes when the read changes.
 */

export type OperationsProductionOrderRow = {
  id: string;
  workspaceId: string;
  orderId: string;
  productionOrderNo: string;
  factoryId: string;
  factoryPoNo: string | null;
  factoryStyleNo: string | null;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal | null;
  currency: string | null;
  deliveryDate: Date | null;
  shipmentDate: Date | null;
  status: string;
  sourceFactoryQuotationVersionId: string | null;
  assignedMerchandiserId: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  factory: { id: string; name: string };
  order: { id: string; orderNo: string; buyer: { name: string } };
  productionPlan: OperationsProductionPlanRow | null;
};

export type OperationsProductionPlanRow = {
  id: string;
  workspaceId: string;
  orderId: string;
  productionOrderId: string;
  planNo: string;
  plannedStartDate: Date | null;
  plannedShipDate: Date | null;
  status: ProductionPlanStatus;
  notes: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  lines: Array<{
    id: string;
    workspaceId: string;
    planId: string;
    section: ProductionSection;
    lineName: string;
    plannedQuantity: Prisma.Decimal;
    targetEfficiencyPercent: Prisma.Decimal | null;
    plannedStartDate: Date | null;
    plannedEndDate: Date | null;
    remarks: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  reports: Array<{
    id: string;
    workspaceId: string;
    planId: string;
    orderId: string;
    productionOrderId: string;
    reportNo: string;
    reportDate: Date;
    section: ProductionSection;
    lineName: string | null;
    planQuantity: Prisma.Decimal;
    actualQuantity: Prisma.Decimal;
    manpower: number | null;
    workingMinutes: number;
    downtimeMinutes: number;
    delayReason: string | null;
    remarks: string | null;
    status: ProductionReportStatus;
    reportedBy: string | null;
    closedBy: string | null;
    closedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
};

export type OperationsInspectionRow = {
  id: string;
  workspaceId: string;
  inspectionNo: string;
  orderId: string;
  productionOrderId: string;
  fabricBookingId: string | null;
  trimBookingId: string | null;
  type: string;
  status: string;
  scheduledDate: Date | null;
  inspectionDate: Date | null;
  lotQuantity: Prisma.Decimal | null;
  inspectionQuantity: Prisma.Decimal | null;
  sampleSize: number | null;
  aqlStandard: string | null;
  inspectorName: string | null;
  inspectionCompany: string | null;
  result: string | null;
  remarks: string | null;
  reportDocumentId: string | null;
  reinspectionOfId: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  order: { id: string; orderNo: string; buyer: { name: string } };
  productionOrder: { productionOrderNo: string; factory: { name: string } };
  _count: { defects: number };
  reinspections: Array<{ id: string; status: string }>;
};

export type OperationsDefectRow = {
  id: string;
  workspaceId: string;
  inspectionId: string;
  orderId: string;
  productionOrderId: string;
  code: string;
  description: string;
  severity: string;
  quantity: number | null;
  rootCause: string | null;
  correctiveAction: string;
  responsibleUserId: string | null;
  responsibleParty: string | null;
  dueDate: Date;
  status: string;
  reInspectionDate: Date | null;
  evidenceDocumentId: string | null;
  closedBy: string | null;
  closedAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  inspection: { id: string; inspectionNo: string; type: string };
  order: { id: string; orderNo: string };
  productionOrder: { productionOrderNo: string };
};

export type OperationsRiskInputs = {
  tnaPlans: Array<{
    id: string;
    orderId: string;
    productionOrderId: string;
    shipmentDate: Date | null;
    activities: Array<Record<string, unknown>>;
  }>;
  approvals: Array<{
    id: string;
    approvalNo: string;
    orderId: string;
    productionOrderId: string | null;
    type: string;
    status: string;
    title: string;
    deadline: Date | null;
    rejectionReason: string | null;
    sample: { category: string } | null;
  }>;
  fabricBookings: Array<{
    id: string;
    fabricBookingNo: string;
    orderId: string;
    productionOrderId: string;
    fabricName: string;
    requiredQuantity: Prisma.Decimal;
    unit: string;
    requiredInHouseDate: Date | null;
    deliveries: Array<{
      id: string;
      receivedQuantity: Prisma.Decimal;
      acceptedQuantity: Prisma.Decimal;
      rejectedQuantity: Prisma.Decimal;
      deliveryDate: Date | null;
    }>;
  }>;
  trimBookings: Array<{
    id: string;
    trimBookingNo: string;
    orderId: string;
    productionOrderId: string;
    itemName: string;
    requiredQuantity: Prisma.Decimal;
    unit: string;
    requiredInHouseDate: Date | null;
    deliveries: Array<{
      id: string;
      receivedQuantity: Prisma.Decimal;
      acceptedQuantity: Prisma.Decimal;
      rejectedQuantity: Prisma.Decimal;
      deliveryDate: Date | null;
    }>;
  }>;
  riskProductionPlans: Array<{
    id: string;
    orderId: string;
    productionOrderId: string;
    status: ProductionPlanStatus;
  }>;
  openDefects: Array<{
    id: string;
    inspectionId: string;
    orderId: string;
    productionOrderId: string;
    code: string;
    severity: string;
    status: string;
    dueDate: Date;
  }>;
  failedInspections: Array<{
    id: string;
    inspectionNo: string;
    orderId: string;
    productionOrderId: string;
    type: string;
    status: string;
    reinspections: Array<{ id: string; status: string }>;
  }>;
  orders: Array<{
    id: string;
    orderNo: string;
    buyerName: string;
    productionOrders: Array<{ id: string; productionOrderNo: string; factoryName: string }>;
  }>;
  shipments: Array<{
    id: string;
    shipmentNo: string;
    orderId: string;
    status: string;
    etd: Date | null;
    eta: Date | null;
  }>;
  overdueInvoices: Array<{
    id: string;
    invoiceNo: string;
    orderId: string;
    currency: string;
    totalAmount: Prisma.Decimal;
    dueDate: Date | null;
    receipts: Array<{ amount: Prisma.Decimal; status: string }>;
  }>;
  draftReceipts: Array<{
    id: string;
    receiptNo: string;
    orderId: string;
    currency: string;
    amount: Prisma.Decimal;
    receivedDate: Date | null;
  }>;
};

export type OperationsPayload = {
  productionOrders: OperationsProductionOrderRow[];
  inspections: OperationsInspectionRow[];
  defects: OperationsDefectRow[];
  risk: OperationsRiskInputs;
};

const EMPTY_RISK: OperationsRiskInputs = {
  tnaPlans: [],
  approvals: [],
  fabricBookings: [],
  trimBookings: [],
  riskProductionPlans: [],
  openDefects: [],
  failedInspections: [],
  orders: [],
  shipments: [],
  overdueInvoices: [],
  draftReceipts: []
};

export function emptyOperationsPayload(): OperationsPayload {
  return { productionOrders: [], inspections: [], defects: [], risk: EMPTY_RISK };
}

export type OperationsPayloadRow = {
  productionOrders: unknown;
  inspections: unknown;
  defects: unknown;
  risk?: unknown;
};

/** Revives the jsonb payload into the row shapes the dashboard mappers expect. */
export function reviveOperationsPayload(row: OperationsPayloadRow): OperationsPayload {
  const risk = (row.risk ?? null) as Partial<OperationsRiskInputs> | null;
  return {
    productionOrders: asDatedRows<OperationsProductionOrderRow>(row.productionOrders),
    inspections: asDatedRows<OperationsInspectionRow>(row.inspections),
    defects: asDatedRows<OperationsDefectRow>(row.defects),
    risk: risk
      ? {
          tnaPlans: asDatedRows<OperationsRiskInputs['tnaPlans'][number]>(risk.tnaPlans),
          approvals: asDatedRows<OperationsRiskInputs['approvals'][number]>(risk.approvals),
          fabricBookings: asDatedRows<OperationsRiskInputs['fabricBookings'][number]>(risk.fabricBookings),
          trimBookings: asDatedRows<OperationsRiskInputs['trimBookings'][number]>(risk.trimBookings),
          riskProductionPlans: asDatedRows<OperationsRiskInputs['riskProductionPlans'][number]>(
            risk.riskProductionPlans
          ),
          openDefects: asDatedRows<OperationsRiskInputs['openDefects'][number]>(risk.openDefects),
          failedInspections: asDatedRows<OperationsRiskInputs['failedInspections'][number]>(
            risk.failedInspections
          ),
          orders: asDatedRows<OperationsRiskInputs['orders'][number]>(risk.orders),
          shipments: asDatedRows<OperationsRiskInputs['shipments'][number]>(risk.shipments),
          overdueInvoices: asDatedRows<OperationsRiskInputs['overdueInvoices'][number]>(
            risk.overdueInvoices
          ),
          draftReceipts: asDatedRows<OperationsRiskInputs['draftReceipts'][number]>(risk.draftReceipts)
        }
      : EMPTY_RISK
  };
}

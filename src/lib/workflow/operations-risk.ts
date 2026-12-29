import type { Prisma } from 'gmms-prisma-sqlite';
import { parseStringList } from '../db/json-fields';
import { requireWorkspaceAccess } from '../auth/access';
import { withTenant } from '../prisma';
import { getPhase4TnaAlerts } from './phase4-tna';
import { buildProductionPlanView } from './production';
import { computeDefectOverdueState } from './production-calc';
import { computeTnaRisk } from './tna-calc';
import { todayInTimeZone } from './tna-calc';
import { addDays, dateOnly, daysBetween, toQuantityNumber } from './materials-calc';
import { computeInvoicePaymentSummary } from './shipment-calc';

type Tx = Prisma.TransactionClient;

export type RiskFactorType = 'TNA' | 'APPROVAL' | 'MATERIAL' | 'PRODUCTION' | 'QUALITY' | 'SHIPMENT' | 'PAYMENT';

export type RiskFactor = {
  type: RiskFactorType;
  severity: 'WARNING' | 'CRITICAL';
  message: string;
  sourceType: string;
  sourceId: string;
};

export type OperationsRiskItem = {
  orderId: string;
  orderNo: string;
  buyerName: string;
  productionOrderId: string | null;
  productionOrderNo: string | null;
  factoryName: string | null;
  severity: 'WARNING' | 'CRITICAL';
  riskFlag: true;
  factors: RiskFactor[];
};

type OrderLookup = {
  orderNo: string;
  buyerName: string;
  productionOrders: Map<string, { productionOrderNo: string; factoryName: string }>;
};

export async function computeOperationsRiskInTx(
  tx: Tx,
  workspaceId: string,
  today: string
): Promise<OperationsRiskItem[]> {
  const draftReceiptCutoff = new Date(addDays(today, -3) + 'T00:00:00.000Z');
  const [tnaPlans, alerts, productionPlans, inspections, openDefects, orders, shipments, overdueInvoices, draftReceipts] =
    await Promise.all([
    tx.tnaPlan.findMany({
      where: { workspaceId },
      include: { activities: true }
    }),
    getPhase4TnaAlerts(tx, workspaceId, today),
    tx.productionPlan.findMany({
      where: { workspaceId },
      include: {
        lines: { orderBy: [{ section: 'asc' }, { lineName: 'asc' }] },
        reports: { orderBy: [{ reportDate: 'asc' }, { createdAt: 'asc' }] }
      }
    }),
    tx.qualityInspection.findMany({
      where: { workspaceId, status: { in: ['FAIL', 'PENDING_REINSPECTION'] } },
      include: { reinspections: { select: { id: true, status: true } } }
    }),
    tx.qualityDefect.findMany({
      where: { workspaceId, status: { in: ['OPEN', 'IN_PROGRESS'] } }
    }),
    tx.order.findMany({
      where: { workspaceId },
      select: {
        id: true,
        orderNo: true,
        buyer: { select: { name: true } },
        productionOrders: {
          select: { id: true, productionOrderNo: true, factory: { select: { name: true } } }
        }
      }
    }),
    tx.shipment.findMany({
      where: { workspaceId, status: { in: ['DRAFT', 'BOOKED', 'IN_TRANSIT'] } },
      select: {
        id: true,
        shipmentNo: true,
        orderId: true,
        status: true,
        etd: true,
        eta: true
      }
    }),
    tx.commercialInvoice.findMany({
      where: {
        workspaceId,
        status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        dueDate: { lt: new Date(today + 'T00:00:00.000Z') }
      },
      select: {
        id: true,
        invoiceNo: true,
        orderId: true,
        currency: true,
        totalAmount: true,
        dueDate: true,
        receipts: { select: { amount: true, status: true } }
      }
    }),
    tx.paymentReceipt.findMany({
      where: {
        workspaceId,
        status: 'DRAFT',
        receivedDate: { lte: draftReceiptCutoff }
      },
      select: {
        id: true,
        receiptNo: true,
        orderId: true,
        currency: true,
        amount: true,
        receivedDate: true
      }
    })
  ]);

  const orderMap = new Map<string, OrderLookup>();
  for (const order of orders) {
    orderMap.set(order.id, {
      orderNo: order.orderNo,
      buyerName: order.buyer.name,
      productionOrders: new Map(
        order.productionOrders.map((production) => [
          production.id,
          { productionOrderNo: production.productionOrderNo, factoryName: production.factory.name }
        ])
      )
    });
  }

  type MutableItem = Omit<OperationsRiskItem, 'severity' | 'riskFlag' | 'factors'> & {
    factors: RiskFactor[];
  };
  const entries = new Map<string, MutableItem>();
  const addFactor = (params: {
    orderId: string;
    productionOrderId?: string | null;
    factor: RiskFactor;
  }) => {
    const order = orderMap.get(params.orderId);
    if (!order) return;
    const production = params.productionOrderId ? order.productionOrders.get(params.productionOrderId) : null;
    const key = params.orderId + ':' + (params.productionOrderId ?? 'order');
    let entry = entries.get(key);
    if (!entry) {
      entry = {
        orderId: params.orderId,
        orderNo: order.orderNo,
        buyerName: order.buyerName,
        productionOrderId: params.productionOrderId ?? null,
        productionOrderNo: production?.productionOrderNo ?? null,
        factoryName: production?.factoryName ?? null,
        factors: []
      };
      entries.set(key, entry);
    }
    if (
      !entry.factors.some(
        (existing) =>
          existing.type === params.factor.type &&
          existing.sourceType === params.factor.sourceType &&
          existing.sourceId === params.factor.sourceId &&
          existing.message === params.factor.message
      )
    ) {
      entry.factors.push(params.factor);
    }
  };

  // T&A critical-path and overdue risk.
  for (const plan of tnaPlans) {
    const risk = computeTnaRisk(
      plan.activities.map((activity) => ({ ...activity, dependsOnCodes: parseStringList(activity.dependsOnCodes) })),
      { today, shipmentDate: plan.shipmentDate }
    );
    if (risk.severity === 'NONE') continue;
    const blockingNames = risk.blockingActivities.slice(0, 3).map((item) => item.name || item.code);
    addFactor({
      orderId: plan.orderId,
      productionOrderId: plan.productionOrderId,
      factor: {
        type: 'TNA',
        severity: risk.severity,
        message:
          risk.severity === 'CRITICAL'
            ? 'Critical T&A risk' + (blockingNames.length > 0 ? ': ' + blockingNames.join(', ') : '')
            : 'T&A activities are overdue',
        sourceType: 'TNA_PLAN',
        sourceId: plan.id
      }
    });
  }

  // Approval and material alerts from Phase 4.
  for (const alert of alerts) {
    addFactor({
      orderId: alert.orderId,
      productionOrderId: alert.productionOrderId,
      factor: {
        type: alert.type === 'APPROVAL' ? 'APPROVAL' : 'MATERIAL',
        severity: alert.severity,
        message: alert.message,
        sourceType: alert.sourceType,
        sourceId: alert.sourceId
      }
    });
  }

  // Production shortfall / overdue plan risk.
  for (const plan of productionPlans) {
    const view = buildProductionPlanView(plan, today);
    if (view.risk.severity === 'NONE') continue;
    addFactor({
      orderId: plan.orderId,
      productionOrderId: plan.productionOrderId,
      factor: {
        type: 'PRODUCTION',
        severity: view.risk.severity,
        message: view.risk.message,
        sourceType: 'PRODUCTION_PLAN',
        sourceId: plan.id
      }
    });
  }

  // Failed inspection risk (cleared when a passing re-inspection exists).
  for (const inspection of inspections) {
    const resolvedByPassingReinspection = inspection.reinspections.some((item) => item.status === 'PASS');
    if (inspection.status === 'FAIL' && resolvedByPassingReinspection) continue;
    const critical =
      inspection.type === 'FINAL' ||
      inspection.status === 'PENDING_REINSPECTION' ||
      openDefects.some(
        (defect) => defect.inspectionId === inspection.id && defect.severity === 'CRITICAL'
      );
    addFactor({
      orderId: inspection.orderId,
      productionOrderId: inspection.productionOrderId,
      factor: {
        type: 'QUALITY',
        severity: critical ? 'CRITICAL' : 'WARNING',
        message:
          inspection.status === 'PENDING_REINSPECTION'
            ? 'Failed ' + inspection.type + ' inspection ' + inspection.inspectionNo + ' awaiting re-inspection'
            : 'Failed ' + inspection.type + ' inspection ' + inspection.inspectionNo,
        sourceType: 'QUALITY_INSPECTION',
        sourceId: inspection.id
      }
    });
  }

  // Open corrective actions/defects, escalated when overdue or critical.
  for (const defect of openDefects) {
    const overdue = computeDefectOverdueState(defect.dueDate, defect.status, today);
    const severity: 'WARNING' | 'CRITICAL' =
      overdue.isOverdue || defect.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING';
    addFactor({
      orderId: defect.orderId,
      productionOrderId: defect.productionOrderId,
      factor: {
        type: 'QUALITY',
        severity,
        message:
          'Corrective action ' + defect.code +
          (overdue.isOverdue
            ? ' is overdue by ' + overdue.overdueDays + ' day(s)'
            : ' due ' + defect.dueDate.toISOString().slice(0, 10)) +
          ' (' + defect.severity.toLowerCase() + ')',
        sourceType: 'QUALITY_DEFECT',
        sourceId: defect.id
      }
    });
  }

  // Shipment delay risk: ETD passed without dispatch, or ETA passed while still in transit.
  for (const shipment of shipments) {
    const etd = dateOnly(shipment.etd);
    const eta = dateOnly(shipment.eta);
    if ((shipment.status === 'DRAFT' || shipment.status === 'BOOKED') && etd && etd < today) {
      const overdueDays = daysBetween(etd, today);
      addFactor({
        orderId: shipment.orderId,
        factor: {
          type: 'SHIPMENT',
          severity: overdueDays >= 7 ? 'CRITICAL' : 'WARNING',
          message:
            'Shipment ' + shipment.shipmentNo + ' ETD ' + etd + ' is overdue by ' + overdueDays +
            ' day(s) and is still ' + shipment.status.toLowerCase(),
          sourceType: 'SHIPMENT',
          sourceId: shipment.id
        }
      });
    }
    if (shipment.status === 'IN_TRANSIT' && eta && eta < today) {
      const overdueDays = daysBetween(eta, today);
      addFactor({
        orderId: shipment.orderId,
        factor: {
          type: 'SHIPMENT',
          severity: overdueDays >= 7 ? 'CRITICAL' : 'WARNING',
          message:
            'Shipment ' + shipment.shipmentNo + ' ETA ' + eta + ' passed ' + overdueDays +
            ' day(s) ago and has not been marked delivered',
          sourceType: 'SHIPMENT',
          sourceId: shipment.id
        }
      });
    }
  }

  // Overdue commercial invoice risk based on confirmed payment receipts.
  for (const invoice of overdueInvoices) {
    const summary = computeInvoicePaymentSummary(invoice.totalAmount, invoice.receipts);
    if (summary.outstandingAmount <= 0) continue;
    const dueDate = dateOnly(invoice.dueDate);
    if (!dueDate) continue;
    const overdueDays = daysBetween(dueDate, today);
    addFactor({
      orderId: invoice.orderId,
      factor: {
        type: 'PAYMENT',
        severity: overdueDays > 30 ? 'CRITICAL' : 'WARNING',
        message:
          'Commercial invoice ' + invoice.invoiceNo + ' is overdue by ' + overdueDays + ' day(s) with ' +
          invoice.currency + ' ' + summary.outstandingAmount.toFixed(2) + ' outstanding',
        sourceType: 'COMMERCIAL_INVOICE',
        sourceId: invoice.id
      }
    });
  }

  // Draft payment receipts awaiting confirmation for several days.
  for (const receipt of draftReceipts) {
    const receivedDate = dateOnly(receipt.receivedDate);
    if (!receivedDate) continue;
    const waitingDays = daysBetween(receivedDate, today);
    addFactor({
      orderId: receipt.orderId,
      factor: {
        type: 'PAYMENT',
        severity: waitingDays >= 7 ? 'CRITICAL' : 'WARNING',
        message:
          'Payment receipt ' + receipt.receiptNo + ' (' + receipt.currency + ' ' +
          toQuantityNumber(receipt.amount).toFixed(2) + ') received ' + receivedDate +
          ' is still awaiting confirmation after ' + waitingDays + ' day(s)',
        sourceType: 'PAYMENT_RECEIPT',
        sourceId: receipt.id
      }
    });
  }

  return Array.from(entries.values())
    .map((entry) => {
      const severity: 'WARNING' | 'CRITICAL' = entry.factors.some((factor) => factor.severity === 'CRITICAL')
        ? 'CRITICAL'
        : 'WARNING';
      const factors = entry.factors.slice().sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === 'CRITICAL' ? -1 : 1;
        return a.type.localeCompare(b.type);
      });
      return {
        ...entry,
        severity,
        riskFlag: true as const,
        factors
      };
    })
    .sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'CRITICAL' ? -1 : 1;
      return a.orderNo.localeCompare(b.orderNo);
    });
}

export async function getOperationsRisk(userId: string, workspaceId: string): Promise<OperationsRiskItem[]> {
  const access = await requireWorkspaceAccess(userId, workspaceId, { mode: 'read' });
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, (tx) => computeOperationsRiskInTx(tx, workspaceId, today));
}

export async function getOrderRisk(userId: string, workspaceId: string, orderId: string) {
  const all = await getOperationsRisk(userId, workspaceId);
  return all.filter((item) => item.orderId === orderId);
}

export function riskFactorTypes(item: OperationsRiskItem): RiskFactorType[] {
  return Array.from(new Set(item.factors.map((factor) => factor.type)));
}

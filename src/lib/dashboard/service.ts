import type { WorkspaceAccess } from '../auth/access';
import { assertAccess } from '../auth/access';
import { withTenant } from '../prisma';
import { parseStringList } from '../db/json-fields';
import { addDays } from '../dates';
import {
  addDaysToDateString,
  computeActivityView,
  computeTnaRisk,
  dateOnlyString,
  daysBetweenDateStrings,
  todayInTimeZone,
  type TnaActivityCalcInput
} from '../workflow/tna-calc';
import {
  computeNotificationQuota,
  notificationLimitFromFeatures,
  notificationMonthlyWindow
} from '../workflow/notifications';
import {
  approvalDeadlineHint,
  approvalFeatureForType,
  computeApprovalTimelineState,
  computeDeliveryReconciliation,
  computeSampleTimelineState,
  dateOnly
} from '../workflow/materials-calc';
import { buildProductionPlanView } from '../workflow/production';
import {
  computeDefectOverdueState,
  computeInspectionPassRate
} from '../workflow/production-calc';
import type { OperationsRiskItem } from '../workflow/operations-risk';
import {
  computeInvoiceAging,
  computeInvoicePaymentSummary,
  invoiceAgingBucketLabel,
  summarizeInvoiceAging,
  summarizeShipmentAllocations
} from '../workflow/shipment-calc';


/**
 * Shapes of the jsonb payloads returned by the dashboard summary statement.
 * They mirror the Prisma results the mappers were written against.
 */
type DashboardTnaActivityRow = TnaActivityCalcInput & {
  dependsOnCodes: string[];
};

type DashboardTnaPlanRow = {
  id: string;
  orderId: string;
  productionOrderId: string;
  shipmentDate: Date | null;
  orderNo: string;
  productionOrderNo: string;
  orderAssignedMerchandiserId: string | null;
  productionOrderAssignedMerchandiserId: string | null;
  activities: DashboardTnaActivityRow[];
};

type DashboardUpcomingOrderRow = {
  id: string;
  orderNo: string;
  shipmentDate: Date | null;
  buyer: { name: string };
};

type DashboardFollowUpRow = {
  id: string;
  subject: string;
  category: string;
  nextFollowUpDate: Date | null;
  responsibleUserId: string | null;
  nextAction: string | null;
  orderId: string;
  productionOrderId: string | null;
  order: { id: string; orderNo: string; assignedMerchandiserId: string | null };
  productionOrder: {
    id: string;
    productionOrderNo: string;
    assignedMerchandiserId: string | null;
  } | null;
};

export type DashboardTnaItem = {
  id: string;
  code: string;
  name: string;
  section: string;
  department: string;
  priority: string;
  status: string;
  derivedStatus: string;
  effectiveDate: string | null;
  overdueDays: number;
  isCritical: boolean;
  buyerApprovalState: string;
  delayReason: string | null;
  orderId: string;
  orderNo: string;
  productionOrderId: string;
  productionOrderNo: string;
  responsibleUserId: string | null;
  responsibleName: string | null;
};

export type DashboardRiskOrder = {
  planId: string;
  orderId: string;
  orderNo: string;
  productionOrderId: string;
  productionOrderNo: string;
  shipmentDate: string | null;
  severity: 'WARNING' | 'CRITICAL';
  blockingCount: number;
  blockingActivities: Array<{
    code: string;
    name: string;
    reason: 'OVERDUE' | 'PROJECTED_AFTER_SHIPMENT';
    overdueDays: number;
    projectedFinishDate: string | null;
  }>;
};

export type DashboardSummary = {
  counts: {
    buyers: number | null;
    factories: number | null;
    suppliers: number | null;
    communications: number | null;
    activeMembers: number | null;
    pendingInvitations: number | null;
  };
  followUps: {
    overdue: number;
    upcoming: number;
  } | null;
  pendingFollowUpItems: Array<{
    id: string;
    subject: string | null;
    type: string;
    direction: string | null;
    nextFollowUpAt: Date;
  }>;
  recentCommunications: Array<{
    id: string;
    subject: string | null;
    type: string;
    direction: string | null;
    occurredAt: Date;
  }>;
  tna: {
    today: string;
    worklist: { dueToday: number; overdue: number; upcoming: number; items: DashboardTnaItem[] };
    approvalsWaiting: { count: number; items: DashboardTnaItem[] };
    sampleDeadlines: { count: number; items: DashboardTnaItem[] };
    materialDelays: { count: number; items: DashboardTnaItem[] };
    productionDelays: { count: number; items: DashboardTnaItem[] };
    upcomingInspections: { count: number; items: DashboardTnaItem[] };
    upcomingShipments: {
      count: number;
      items: Array<{
        orderId: string;
        orderNo: string;
        buyerName: string;
        shipmentDate: string;
        daysUntil: number;
      }>;
    };
    riskOrders: { count: number; items: DashboardRiskOrder[] };
    quickActions: Array<{ label: string; href: string }>;
  } | null;
  followUpWorklist: {
    today: string;
    overdue: number;
    dueToday: number;
    upcoming: number;
    items: Array<{
      id: string;
      subject: string;
      category: string;
      nextFollowUpDate: string;
      orderId: string;
      orderNo: string;
      productionOrderId: string | null;
      productionOrderNo: string | null;
      responsibleUserId: string | null;
      responsibleName: string | null;
      nextAction: string | null;
    }>;
  } | null;
  notifications: {
    unreadCount: number;
    items: Array<{
      id: string;
      title: string;
      body: string;
      severity: string;
      actionUrl: string | null;
      createdAt: Date;
    }>;
    quota: { limit: number | null; used: number; remaining: number | null; message: string };
  } | null;
  samples: {
    today: string;
    overdue: number;
    dueToday: number;
    upcoming: number;
    approvalsWaiting: number;
    approved: number;
    rejected: number;
    items: Array<{
      id: string;
      sampleNo: string;
      title: string;
      category: string;
      status: string;
      derivedStatus: string;
      dueDate: string | null;
      overdueDays: number;
      orderId: string;
      orderNo: string;
      buyerName: string;
      productionOrderNo: string | null;
    }>;
  } | null;
  materials: {
    today: string;
    fabric: { total: number; shortage: number; partial: number; delivered: number; delayed: number; dueSoon: number };
    trims: { total: number; shortage: number; partial: number; delivered: number; delayed: number; dueSoon: number };
    labDips: { total: number; pending: number; overdue: number; approved: number; rejected: number };
    items: Array<{
      type: 'FABRIC' | 'TRIM' | 'LAB_DIP';
      id: string;
      label: string;
      title: string;
      orderId: string;
      orderNo: string;
      productionOrderNo: string | null;
      status: string;
      dueDate: string | null;
      overdue: boolean;
      shortageQuantity: number | null;
      unit: string | null;
      href: string;
    }>;
  } | null;
  approvals: {
    today: string;
    pending: number;
    overdue: number;
    dueSoon: number;
    items: Array<{
      id: string;
      approvalNo: string;
      title: string;
      type: string;
      orderId: string;
      orderNo: string;
      buyerName: string;
      productionOrderNo: string | null;
      deadline: string | null;
      isOverdue: boolean;
      overdueDays: number;
    }>;
  } | null;
  production: {
    today: string;
    productionOrders: number;
    withPlan: number;
    noPlan: number;
    activePlans: number;
    delayedPlans: number;
    criticalPlans: number;
    lowEfficiencyPlans: number;
    todayPlanQuantity: number;
    todayActualQuantity: number;
    todayEfficiencyPercent: number;
    items: Array<{
      productionOrderId: string;
      productionOrderNo: string;
      orderId: string;
      orderNo: string;
      buyerName: string;
      factoryName: string;
      planId: string | null;
      planNo: string | null;
      planStatus: string | null;
      riskSeverity: 'NONE' | 'WARNING' | 'CRITICAL';
      riskMessage: string | null;
      plannedLineTotal: number;
      totalPlanQuantity: number;
      totalActualQuantity: number;
      efficiencyPercent: number;
      wipQuantity: number;
      reportCount: number;
      lastReportDate: string | null;
      plannedShipDate: string | null;
    }>;
  } | null;
  quality: {
    today: string;
    totalInspections: number;
    scheduled: number;
    overdueScheduled: number;
    passed: number;
    failed: number;
    pendingReinspection: number;
    failedFinal: number;
    passRatePercent: number;
    openDefects: number;
    overdueDefects: number;
    criticalOpenDefects: number;
    inspections: Array<{
      id: string;
      inspectionNo: string;
      type: string;
      status: string;
      orderId: string;
      orderNo: string;
      buyerName: string;
      productionOrderNo: string;
      factoryName: string;
      scheduledDate: string | null;
      inspectionDate: string | null;
      isScheduledOverdue: boolean;
      defectCount: number;
    }>;
    defects: Array<{
      id: string;
      code: string;
      description: string;
      severity: string;
      status: string;
      dueDate: string | null;
      overdue: boolean;
      overdueDays: number;
      inspectionId: string;
      inspectionNo: string;
      inspectionType: string;
      orderId: string;
      orderNo: string;
      productionOrderNo: string;
    }>;
  } | null;
  shipments: {
    today: string;
    total: number;
    active: number;
    draft: number;
    booked: number;
    inTransit: number;
    delivered: number;
    pendingConfirmation: number;
    overdueEtd: number;
    overdueEta: number;
    pendingExceptions: number;
    allocatedQuantity: number;
    items: Array<{
      id: string;
      shipmentNo: string;
      status: string;
      mode: string;
      shipmentType: string;
      orderId: string;
      orderNo: string;
      buyerName: string;
      etd: string | null;
      eta: string | null;
      blNo: string | null;
      totalShippedQuantity: number;
      totalCartons: number;
      productionOrderCount: number;
      buyerConfirmationStatus: string;
      overdueEtd: boolean;
      overdueEta: boolean;
      pendingExceptionCount: number;
    }>;
  } | null;
  payments: {
    today: string;
    invoicedTotal: number;
    outstandingTotal: number;
    overdueInvoiceCount: number;
    overdueAmount: number;
    confirmedReceiptAmount: number;
    draftReceiptAmount: number;
    aging: Array<{
      bucket: string;
      label: string;
      invoiceCount: number;
      outstandingAmount: number;
      overdueAmount: number;
    }>;
    invoices: Array<{
      id: string;
      invoiceNo: string;
      revisionNo: number;
      status: string;
      currency: string;
      totalAmount: number;
      outstandingAmount: number;
      dueDate: string | null;
      orderId: string;
      orderNo: string;
      buyerName: string;
      isOverdue: boolean;
      overdueDays: number;
      agingBucket: string;
      agingLabel: string;
    }>;
  } | null;
  operationsRisk: {
    today: string;
    count: number;
    criticalCount: number;
    warningCount: number;
    items: OperationsRiskItem[];
  } | null;
};

export async function getDashboardSummary(access: WorkspaceAccess): Promise<DashboardSummary> {
  assertAccess(access, { mode: 'read' });
  const features = access.entitlement.features;
  const can = (permission: string) => access.permissions.has(permission);
  const crm = features['module.crm']?.enabled === true;
  const team = features['module.team']?.enabled === true && access.workspace.type === 'COMPANY';
  const tnaEnabled = features['module.tna']?.enabled === true && access.permissions.has('tna.read');
  const followUpEnabled =
    features['module.tna']?.enabled === true && access.permissions.has('followup.read');
  const notificationsEnabled =
    features['module.notifications']?.enabled === true && access.permissions.has('notification.read');
  const samplesEnabled = features['module.samples']?.enabled === true && access.permissions.has('sample.read');
  const materialsEnabled =
    features['module.materials']?.enabled === true &&
    (access.permissions.has('fabric_booking.read') ||
      access.permissions.has('trim_booking.read') ||
      access.permissions.has('lab_dip.read'));
  const approvalsEnabled =
    access.permissions.has('approval.read') &&
    (features['module.samples']?.enabled === true ||
      features['module.materials']?.enabled === true ||
      features['module.orders']?.enabled === true);
  const productionEnabled =
    features['module.production']?.enabled === true && access.permissions.has('production_report.read');
  const qualityEnabled =
    features['module.quality']?.enabled === true &&
    (access.permissions.has('quality_inspection.read') || access.permissions.has('defect.read'));
  const operationsRiskEnabled =
    access.permissions.has('order.read') &&
    (features['module.orders']?.enabled === true ||
      features['module.tna']?.enabled === true ||
      features['module.production']?.enabled === true ||
      features['module.quality']?.enabled === true ||
      features['module.shipment']?.enabled === true ||
      features['module.payments']?.enabled === true);
  const shipmentsEnabled =
    features['module.shipment']?.enabled === true && access.permissions.has('shipment.read');
  const paymentsEnabled =
    features['module.payments']?.enabled === true && access.permissions.has('payment_receipt.read');
  const now = new Date();
  const weekAhead = addDays(now, 7);
  const nowIso = now;
  const today = todayInTimeZone(access.workspace.timezone, now);

  // These three read groups never look at each other's results, so each gets its
  // own tenant transaction. They start immediately and run on separate pooled
  // connections while the summary queries below execute. Keeping them inside the
  // one summary transaction forced every statement onto a single connection,
  // where each round trip costs about 150 ms on the live database.
  const materialsTask = withTenant(access.workspace.id, access.userId, (tx) =>
    Promise.all([
      samplesEnabled
        ? tx.sample.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              order: { select: { id: true, orderNo: true, buyer: { select: { name: true } } } },
              productionOrder: { select: { productionOrderNo: true } },
              revisions: { orderBy: { revisionNo: 'desc' }, take: 1 }
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 200
          })
        : Promise.resolve([]),
      approvalsEnabled
        ? tx.approvalRequest.findMany({
            where: {
              workspaceId: access.workspace.id,
              status: { in: ['DRAFT_REQUEST', 'PENDING', 'REJECTED'] }
            },
            include: {
              order: { select: { id: true, orderNo: true, buyer: { select: { name: true } } } },
              productionOrder: { select: { productionOrderNo: true } }
            },
            orderBy: [{ deadline: 'asc' }, { createdAt: 'desc' }],
            take: 200
          })
        : Promise.resolve([]),
      materialsEnabled && access.permissions.has('fabric_booking.read')
        ? tx.fabricBooking.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              order: { select: { id: true, orderNo: true } },
              productionOrder: { select: { productionOrderNo: true } },
              deliveries: true
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 200
          })
        : Promise.resolve([]),
      materialsEnabled && access.permissions.has('trim_booking.read')
        ? tx.trimBooking.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              order: { select: { id: true, orderNo: true } },
              productionOrder: { select: { productionOrderNo: true } },
              deliveries: true
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 200
          })
        : Promise.resolve([]),
      materialsEnabled && access.permissions.has('lab_dip.read')
        ? tx.labDip.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              order: { select: { id: true, orderNo: true } },
              productionOrder: { select: { productionOrderNo: true } },
              rounds: {
                orderBy: { roundNo: 'desc' },
                take: 1,
                include: { approvalRequest: { select: { deadline: true } } }
              }
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 200
          })
        : Promise.resolve([])
    ])
  );

  const wantsInspections = qualityEnabled && access.permissions.has('quality_inspection.read');
  const wantsDefects = qualityEnabled && access.permissions.has('defect.read');

  // The operations group reads production orders, inspections and defects with
  // typed Prisma queries inside one tenant transaction, so the same code runs on
  // PostgreSQL and SQLite/D1.
  const operationsTask = withTenant(access.workspace.id, access.userId, (tx) =>
    Promise.all([
      productionEnabled
        ? tx.productionOrder.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              factory: { select: { id: true, name: true } },
              order: { select: { id: true, orderNo: true, buyer: { select: { name: true } } } },
              productionPlan: {
                include: {
                  lines: { orderBy: [{ section: 'asc' }, { lineName: 'asc' }] },
                  reports: { orderBy: [{ reportDate: 'asc' }, { createdAt: 'asc' }] }
                }
              }
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 300
          })
        : Promise.resolve([]),
      wantsInspections
        ? tx.qualityInspection.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              order: { select: { id: true, orderNo: true, buyer: { select: { name: true } } } },
              productionOrder: { select: { productionOrderNo: true, factory: { select: { name: true } } } },
              _count: { select: { defects: true } }
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 200
          })
        : Promise.resolve([]),
      wantsDefects
        ? tx.qualityDefect.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              inspection: { select: { id: true, inspectionNo: true, type: true } },
              order: { select: { id: true, orderNo: true } },
              productionOrder: { select: { productionOrderNo: true } }
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 200
          })
        : Promise.resolve([])
    ])
  );

  const logisticsTask = withTenant(access.workspace.id, access.userId, (tx) =>
    Promise.all([
      shipmentsEnabled
        ? tx.shipment.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              order: {
                select: {
                  id: true,
                  orderNo: true,
                  buyer: { select: { name: true } }
                }
              },
              allocations: {
                select: { productionOrderId: true, shippedQuantity: true, cartons: true }
              },
              exceptions: { select: { status: true } }
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 200
          })
        : Promise.resolve([]),
      paymentsEnabled
        ? tx.commercialInvoice.findMany({
            where: {
              workspaceId: access.workspace.id,
              status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] }
            },
            include: {
              receipts: { select: { amount: true, status: true } },
              order: {
                select: {
                  id: true,
                  orderNo: true,
                  buyer: { select: { name: true } }
                }
              }
            },
            orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
            take: 300
          })
        : Promise.resolve([])
    ])
  );

  // Summary counts and lists are typed Prisma reads inside one tenant
  // transaction, so the same code runs on PostgreSQL and SQLite/D1.
  const notificationWindow = notificationMonthlyWindow(now);
  const wantsCommunication = crm && can('communication.read');
  const wantsTeam = team && can('team.read');
  const wantsPeople = tnaEnabled || followUpEnabled;

  const summaryTask = withTenant(access.workspace.id, access.userId, async (tx) => {
    const [
      buyers,
      factories,
      suppliers,
      communications,
      activeMembers,
      pendingInvitations,
      followUps,
      pendingItems,
      recent,
      tnaPlanRows,
      upcomingOrders,
      followUpEntries,
      followUpSupersessions,
      notificationItems,
      notificationUnread,
      notificationUsed
    ] = await Promise.all([
      crm && can('buyer.read')
        ? tx.buyer.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } })
        : Promise.resolve(null),
      crm && can('factory.read')
        ? tx.factory.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } })
        : Promise.resolve(null),
      crm && can('supplier.read')
        ? tx.supplier.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } })
        : Promise.resolve(null),
      wantsCommunication
        ? tx.communication.count({ where: { workspaceId: access.workspace.id, archivedAt: null } })
        : Promise.resolve(null),
      wantsTeam
        ? tx.workspaceMembership.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } })
        : Promise.resolve(null),
      wantsTeam
        ? tx.workspaceInvitation.count({
            where: { workspaceId: access.workspace.id, status: 'PENDING', expiresAt: { gt: now } }
          })
        : Promise.resolve(null),
      wantsCommunication
        ? Promise.all([
            tx.communication.count({
              where: { workspaceId: access.workspace.id, archivedAt: null, nextFollowUpAt: { lt: now } }
            }),
            tx.communication.count({
              where: {
                workspaceId: access.workspace.id,
                archivedAt: null,
                nextFollowUpAt: { gte: now, lte: weekAhead }
              }
            })
          ]).then(([overdue, upcoming]) => ({ overdue, upcoming }))
        : Promise.resolve(null),
      wantsCommunication
        ? tx.communication.findMany({
            where: {
              workspaceId: access.workspace.id,
              archivedAt: null,
              nextFollowUpAt: { not: null }
            },
            orderBy: { nextFollowUpAt: 'asc' },
            take: 5,
            select: { id: true, subject: true, type: true, direction: true, nextFollowUpAt: true }
          })
        : Promise.resolve([]),
      wantsCommunication
        ? tx.communication.findMany({
            where: { workspaceId: access.workspace.id, archivedAt: null },
            orderBy: { occurredAt: 'desc' },
            take: 4,
            select: { id: true, subject: true, type: true, direction: true, occurredAt: true }
          })
        : Promise.resolve([]),
      tnaEnabled
        ? tx.tnaPlan.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              activities: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
              order: { select: { orderNo: true, assignedMerchandiserId: true } },
              productionOrder: {
                select: { productionOrderNo: true, assignedMerchandiserId: true }
              }
            },
            orderBy: { createdAt: 'asc' }
          })
        : Promise.resolve([]),
      tnaEnabled
        ? tx.order.findMany({
            where: {
              workspaceId: access.workspace.id,
              status: { in: ['CONFIRMED', 'IN_PRODUCTION', 'READY_TO_SHIP', 'PARTIALLY_SHIPPED'] },
              shipmentDate: { not: null }
            },
            select: {
              id: true,
              orderNo: true,
              shipmentDate: true,
              buyer: { select: { name: true } }
            },
            orderBy: { shipmentDate: 'asc' },
            take: 40
          })
        : Promise.resolve([]),
      followUpEnabled
        ? tx.followUpEntry.findMany({
            where: { workspaceId: access.workspace.id, nextFollowUpDate: { not: null } },
            include: {
              order: { select: { id: true, orderNo: true, assignedMerchandiserId: true } },
              productionOrder: {
                select: { id: true, productionOrderNo: true, assignedMerchandiserId: true }
              }
            },
            orderBy: [{ nextFollowUpDate: 'asc' }, { occurredAt: 'desc' }],
            take: 200
          })
        : Promise.resolve([]),
      followUpEnabled
        ? tx.followUpEntry.findMany({
            where: { workspaceId: access.workspace.id, supersedesId: { not: null } },
            select: { supersedesId: true }
          })
        : Promise.resolve([]),
      notificationsEnabled
        ? tx.notification.findMany({
            where: { workspaceId: access.workspace.id, userId: access.userId, readAt: null },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 5,
            select: { id: true, title: true, body: true, severity: true, actionUrl: true, createdAt: true }
          })
        : Promise.resolve([]),
      notificationsEnabled
        ? tx.notification.count({
            where: { workspaceId: access.workspace.id, userId: access.userId, readAt: null }
          })
        : Promise.resolve(0),
      notificationsEnabled
        ? tx.notification.count({
            where: {
              workspaceId: access.workspace.id,
              createdAt: { gte: notificationWindow.start, lt: notificationWindow.end }
            }
          })
        : Promise.resolve(0)
    ]);

    const tnaPlans: DashboardTnaPlanRow[] = tnaPlanRows.map((plan) => ({
      id: plan.id,
      orderId: plan.orderId,
      productionOrderId: plan.productionOrderId,
      shipmentDate: plan.shipmentDate,
      orderNo: plan.order.orderNo,
      productionOrderNo: plan.productionOrder.productionOrderNo,
      orderAssignedMerchandiserId: plan.order.assignedMerchandiserId,
      productionOrderAssignedMerchandiserId: plan.productionOrder.assignedMerchandiserId,
      activities: plan.activities.map((activity) => ({
        ...activity,
        dependsOnCodes: parseStringList(activity.dependsOnCodes)
      }))
    }));

    const userMap = new Map<string, string>();
    if (wantsPeople) {
      const userIds = new Set<string>();
      for (const plan of tnaPlans) {
        const defaultMerchandiserId =
          plan.productionOrderAssignedMerchandiserId ?? plan.orderAssignedMerchandiserId ?? null;
        for (const activity of plan.activities) {
          const responsible = activity.responsibleUserId ?? defaultMerchandiserId;
          if (responsible) userIds.add(responsible);
        }
      }
      for (const entry of followUpEntries) {
        const responsible =
          entry.responsibleUserId ??
          entry.productionOrder?.assignedMerchandiserId ??
          entry.order.assignedMerchandiserId;
        if (responsible) userIds.add(responsible);
      }
      if (userIds.size > 0) {
        const users = await tx.user.findMany({
          where: { id: { in: Array.from(userIds) } },
          select: { id: true, name: true }
        });
        for (const user of users) userMap.set(user.id, user.name);
      }
    }

    return {
      counts: {
        buyers,
        factories,
        suppliers,
        communications,
        activeMembers,
        pendingInvitations
      },
      followUps,
      pendingItems,
      recent,
      tnaPlans,
      upcomingOrders,
      followUpEntries,
      followUpSupersessions,
      notificationItems,
      notificationUnread,
      notificationUsed,
      userMap
    };
  });

  // Every read group resolves together: the summary statement plus the materials,
  // operations and logistics batches, each on its own pooled connection.
  const [
    {
      counts,
      followUps,
      pendingItems,
      recent,
      tnaPlans,
      upcomingOrders,
      followUpEntries,
      followUpSupersessions,
      notificationItems,
      notificationUnread,
      notificationUsed,
      userMap
    },
    [sampleRows, approvalRows, fabricRows, trimRows, labDipRows],
    [productionOrderRows, qualityInspectionRows, qualityDefectRows],
    [shipmentDashboardRows, paymentInvoiceRows]
  ] = await Promise.all([summaryTask, materialsTask, operationsTask, logisticsTask]);

  const tnaCandidates = tnaPlans.flatMap((plan) => {
    const assignedMerchandiserId =
      plan.productionOrderAssignedMerchandiserId ?? plan.orderAssignedMerchandiserId ?? null;
    return plan.activities.map((activity) => ({
      activity,
      view: computeActivityView(activity, today),
      orderId: plan.orderId,
      productionOrderId: plan.productionOrderId,
      orderNo: plan.orderNo,
      productionOrderNo: plan.productionOrderNo,
      responsibleUserId: activity.responsibleUserId ?? assignedMerchandiserId,
      defaultMerchandiserId: assignedMerchandiserId
    }));
  });

    const toItem = (candidate: (typeof tnaCandidates)[number]): DashboardTnaItem => ({
      id: candidate.activity.id,
      code: candidate.activity.code,
      name: candidate.activity.name,
      section: candidate.activity.section,
      department: candidate.activity.department,
      priority: candidate.activity.priority,
      status: candidate.activity.status,
      derivedStatus: candidate.view.derivedStatus,
      effectiveDate: candidate.view.effectiveDate,
      overdueDays: candidate.view.overdueDays,
      isCritical: candidate.activity.isCritical,
      buyerApprovalState: candidate.activity.buyerApprovalState,
      delayReason: candidate.activity.delayReason,
      orderId: candidate.orderId,
      orderNo: candidate.orderNo,
      productionOrderId: candidate.productionOrderId,
      productionOrderNo: candidate.productionOrderNo,
      responsibleUserId: candidate.responsibleUserId,
      responsibleName: candidate.responsibleUserId
        ? userMap.get(candidate.responsibleUserId) ?? null
        : null
    });

    const activeCandidates = tnaCandidates.filter((candidate) => {
      if (candidate.view.status === 'COMPLETED' || candidate.view.status === 'SKIPPED') return false;
      if (candidate.view.derivedStatus === 'NOT_SCHEDULED') return false;
      return true;
    });
    const items = activeCandidates
      .map(toItem)
      .sort((a, b) => (a.effectiveDate ?? '').localeCompare(b.effectiveDate ?? '') || a.code.localeCompare(b.code));
    const horizon = addDaysToDateString(today, 7);
    const horizon14 = addDaysToDateString(today, 14);
    const myItems = items.filter((item) => item.responsibleUserId === access.userId);
    const myOpen = myItems.length > 0 ? myItems : items;
    const worklistItems = myOpen.filter(
      (item) =>
        item.effectiveDate !== null &&
        (item.derivedStatus === 'OVERDUE' ||
          item.derivedStatus === 'DUE_TODAY' ||
          (item.effectiveDate >= today && item.effectiveDate <= horizon))
    );
    const worklist = {
      dueToday: myItems.filter((item) => item.derivedStatus === 'DUE_TODAY').length,
      overdue: myItems.filter((item) => item.derivedStatus === 'OVERDUE').length,
      upcoming: myItems.filter(
        (item) =>
          item.effectiveDate !== null && item.effectiveDate > today && item.effectiveDate <= horizon
      ).length,
      items: worklistItems.slice(0, 8)
    };

    const approvalItems = items.filter(
      (item) => item.buyerApprovalState === 'PENDING' || item.buyerApprovalState === 'SUBMITTED'
    );
    const sampleItems = items.filter(
      (item) => item.section === 'SAMPLING' && item.effectiveDate !== null && item.effectiveDate <= horizon14
    );
    const materialItems = items.filter(
      (item) => item.section === 'MATERIALS' && item.derivedStatus === 'OVERDUE'
    );
    const productionItems = items.filter(
      (item) =>
        (item.section === 'PRODUCTION' || item.section === 'QUALITY') &&
        item.derivedStatus === 'OVERDUE'
    );
    const inspectionItems = items.filter(
      (item) =>
        (item.name.toUpperCase().includes('INSPECT') || item.code.toUpperCase().includes('INSPECT')) &&
        item.effectiveDate !== null &&
        item.effectiveDate <= horizon14
    );

    const shipmentItems = upcomingOrders
      .map((order) => {
        const shipmentDate = dateOnlyString(order.shipmentDate);
        if (!shipmentDate) return null;
        const daysUntil = daysBetweenDateStrings(today, shipmentDate);
        if (daysUntil < 0 || daysUntil > 14) return null;
        return {
          orderId: order.id,
          orderNo: order.orderNo,
          buyerName: order.buyer.name,
          shipmentDate,
          daysUntil
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.shipmentDate.localeCompare(b.shipmentDate));

    const riskOrders: DashboardRiskOrder[] = tnaPlans
      .map((plan) => {
        const risk = computeTnaRisk(
          plan.activities.map((activity) => ({
            ...activity,
            dependsOnCodes: parseStringList(activity.dependsOnCodes)
          })),
          { today, shipmentDate: plan.shipmentDate }
        );
        if (risk.severity === 'NONE') return null;
        return {
          planId: plan.id,
          orderId: plan.orderId,
          orderNo: plan.orderNo,
          productionOrderId: plan.productionOrderId,
          productionOrderNo: plan.productionOrderNo,
          shipmentDate: dateOnlyString(plan.shipmentDate),
          severity: risk.severity,
          blockingCount: risk.blockingActivities.length,
          blockingActivities: risk.blockingActivities.map((item) => ({
            code: item.code,
            name: item.name,
            reason: item.reason,
            overdueDays: item.overdueDays,
            projectedFinishDate: item.projectedFinishDate
          }))
        } satisfies DashboardRiskOrder;
      })
      .filter((item): item is DashboardRiskOrder => item !== null)
      .sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === 'CRITICAL' ? -1 : 1;
        return (a.shipmentDate ?? '').localeCompare(b.shipmentDate ?? '');
      });

    const tna = tnaEnabled
      ? {
          today,
          worklist,
          approvalsWaiting: { count: approvalItems.length, items: approvalItems.slice(0, 5) },
          sampleDeadlines: { count: sampleItems.length, items: sampleItems.slice(0, 5) },
          materialDelays: { count: materialItems.length, items: materialItems.slice(0, 5) },
          productionDelays: { count: productionItems.length, items: productionItems.slice(0, 5) },
          upcomingInspections: { count: inspectionItems.length, items: inspectionItems.slice(0, 5) },
          upcomingShipments: { count: shipmentItems.length, items: shipmentItems.slice(0, 5) },
          riskOrders: { count: riskOrders.length, items: riskOrders.slice(0, 5) },
          quickActions: [
            ...(can('followup.create')
              ? [{ label: 'Log a follow-up', href: '/app/' + access.workspace.id + '/follow-ups/new' }]
              : []),
            ...(can('tna.read')
              ? [{ label: 'Open T&A board', href: '/app/' + access.workspace.id + '/tna' }]
              : []),
            ...(can('tna.regenerate')
              ? [{ label: 'T&A templates', href: '/app/' + access.workspace.id + '/templates' }]
              : [])
          ]
        }
      : null;

    const replacedIds = new Set(
      followUpSupersessions.map((row) => row.supersedesId).filter((value): value is string => Boolean(value))
    );
    const currentFollowUps = followUpEntries.filter((entry) => !replacedIds.has(entry.id));
    const worklistHorizon = addDaysToDateString(today, 7);
    const followUpWorklistItems = currentFollowUps
      .map((entry) => {
        const date = dateOnlyString(entry.nextFollowUpDate);
        if (!date) return null;
        if (date > worklistHorizon) return null;
        const responsibleUserId =
          entry.responsibleUserId ??
          entry.productionOrder?.assignedMerchandiserId ??
          entry.order.assignedMerchandiserId ??
          null;
        return {
          id: entry.id,
          subject: entry.subject,
          category: entry.category,
          nextFollowUpDate: date,
          orderId: entry.orderId,
          orderNo: entry.order.orderNo,
          productionOrderId: entry.productionOrderId,
          productionOrderNo: entry.productionOrder?.productionOrderNo ?? null,
          responsibleUserId,
          responsibleName: responsibleUserId ? userMap.get(responsibleUserId) ?? null : null,
          nextAction: entry.nextAction,
          status: date < today ? 'OVERDUE' : date === today ? 'DUE_TODAY' : 'UPCOMING'
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort(
        (a, b) =>
          a.nextFollowUpDate.localeCompare(b.nextFollowUpDate) ||
          a.subject.localeCompare(b.subject)
      );
    const followUpWorklist = followUpEnabled
      ? {
          today,
          overdue: followUpWorklistItems.filter((item) => item.status === 'OVERDUE').length,
          dueToday: followUpWorklistItems.filter((item) => item.status === 'DUE_TODAY').length,
          upcoming: followUpWorklistItems.filter((item) => item.status === 'UPCOMING').length,
          items: followUpWorklistItems.slice(0, 8).map(({ status: _status, ...item }) => item)
        }
      : null;

    const notifications = notificationsEnabled
      ? {
          unreadCount: notificationUnread,
          items: notificationItems,
          quota: (() => {
            const quota = computeNotificationQuota(
              notificationLimitFromFeatures(features),
              notificationUsed,
              nowIso
            );
            return {
              limit: quota.limit,
              used: quota.used,
              remaining: quota.remaining,
              message: quota.message
            };
          })()
        }
      : null;

    const samples = samplesEnabled
      ? (() => {
          const states = sampleRows.map((sample) => {
            const latest = sample.revisions[0] ?? null;
            const state = computeSampleTimelineState(sample.status, latest?.dueDate ?? null, today);
            return {
              sample,
              latest,
              state,
              dueDate: latest?.dueDate ? latest.dueDate.toISOString().slice(0, 10) : null
            };
          });
          const items = states
            .filter(
              (entry) =>
                entry.state.derivedStatus === 'OVERDUE' ||
                entry.state.derivedStatus === 'DUE_TODAY' ||
                entry.sample.status === 'APPROVAL_PENDING'
            )
            .sort((a, b) => (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31'))
            .slice(0, 6)
            .map((entry) => ({
              id: entry.sample.id,
              sampleNo: entry.sample.sampleNo,
              title: entry.sample.title,
              category: entry.sample.category,
              status: entry.sample.status,
              derivedStatus: entry.state.derivedStatus,
              dueDate: entry.dueDate,
              overdueDays: entry.state.overdueDays,
              orderId: entry.sample.orderId,
              orderNo: entry.sample.order.orderNo,
              buyerName: entry.sample.order.buyer.name,
              productionOrderNo: entry.sample.productionOrder?.productionOrderNo ?? null
            }));
          return {
            today,
            overdue: states.filter((entry) => entry.state.derivedStatus === 'OVERDUE').length,
            dueToday: states.filter((entry) => entry.state.derivedStatus === 'DUE_TODAY').length,
            upcoming: states.filter((entry) => entry.state.derivedStatus === 'UPCOMING').length,
            approvalsWaiting: states.filter(
              (entry) => entry.sample.status === 'APPROVAL_PENDING' || entry.sample.status === 'SUBMITTED'
            ).length,
            approved: states.filter((entry) => entry.sample.status === 'APPROVED').length,
            rejected: states.filter(
              (entry) => entry.sample.status === 'REJECTED' || entry.sample.status === 'REVISION_REQUESTED'
            ).length,
            items
          };
        })()
      : null;

    const approvals = approvalsEnabled
      ? (() => {
          const allowed = approvalRows.filter(
            (row) => features[approvalFeatureForType(row.type)]?.enabled === true
          );
          const pendingRows = allowed
            .filter((row) => row.status === 'PENDING')
            .map((row) => {
              const state = computeApprovalTimelineState(row.status, row.deadline, today);
              return {
                row,
                state,
                deadline: row.deadline ? row.deadline.toISOString().slice(0, 10) : null
              };
            });
          const items = pendingRows
            .sort((a, b) => (a.deadline ?? '9999-12-31').localeCompare(b.deadline ?? '9999-12-31'))
            .slice(0, 6)
            .map(({ row, state, deadline }) => ({
              id: row.id,
              approvalNo: row.approvalNo,
              title: row.title,
              type: row.type,
              orderId: row.orderId,
              orderNo: row.order.orderNo,
              buyerName: row.order.buyer.name,
              productionOrderNo: row.productionOrder?.productionOrderNo ?? null,
              deadline,
              isOverdue: state.isOverdue,
              overdueDays: state.overdueDays
            }));
          return {
            today,
            pending: pendingRows.length,
            overdue: pendingRows.filter((entry) => entry.state.isOverdue).length,
            dueSoon: pendingRows.filter(
              (entry) =>
                !entry.state.isOverdue &&
                entry.state.daysUntilDue !== null &&
                entry.state.daysUntilDue <= 7
            ).length,
            items
          };
        })()
      : null;

    const materials = materialsEnabled
      ? (() => {
          const dueSoonLimit = addDaysToDateString(today, 7);
          const summarizeDeliveries = <
            T extends {
              id: string;
              orderId: string;
              order: { orderNo: string };
              productionOrder?: { productionOrderNo: string } | null;
              requiredQuantity: { toString(): string };
              requiredInHouseDate: Date | null;
              status: string;
              unit?: string;
              fabricBookingNo?: string;
              fabricName?: string;
              trimBookingNo?: string;
              itemName?: string;
              deliveries: Array<{
                receivedQuantity: { toString(): string };
                acceptedQuantity: { toString(): string };
                rejectedQuantity: { toString(): string };
                deliveryDate: Date;
              }>;
            }
          >(
            rows: T[]
          ) => {
            const mapped = rows.map((row) => {
              const reconciliation = computeDeliveryReconciliation(row.requiredQuantity, row.deliveries);
              const due = row.requiredInHouseDate ? row.requiredInHouseDate.toISOString().slice(0, 10) : null;
              const cancelled = row.status === 'CANCELLED';
              const open = !cancelled && !reconciliation.isFullyDelivered;
              return {
                row,
                reconciliation,
                due,
                cancelled,
                overdue: !!due && due < today && open,
                dueSoon: !!due && due >= today && due <= dueSoonLimit && open
              };
            });
            return {
              mapped,
              summary: {
                total: mapped.length,
                shortage: mapped.filter((entry) => !entry.cancelled && entry.reconciliation.hasShortage).length,
                partial: mapped.filter(
                  (entry) => !entry.cancelled && entry.reconciliation.deliveryCount > 0 && entry.reconciliation.hasShortage
                ).length,
                delivered: mapped.filter((entry) => entry.reconciliation.isFullyDelivered).length,
                delayed: mapped.filter(
                  (entry) => entry.overdue && entry.reconciliation.hasShortage
                ).length,
                dueSoon: mapped.filter((entry) => entry.dueSoon && entry.reconciliation.hasShortage).length
              }
            };
          };
          const fabric = summarizeDeliveries(fabricRows);
          const trims = summarizeDeliveries(trimRows);
          const labDipStates = labDipRows.map((labDip) => {
            const latestRound = labDip.rounds[0] ?? null;
            const open = labDip.status === 'PENDING' || labDip.status === 'SUBMITTED';
            const hint = approvalDeadlineHint(
              open ? 'PENDING' : labDip.status,
              latestRound?.approvalRequest?.deadline ?? labDip.targetDate,
              today
            );
            return {
              row: labDip,
              open,
              overdue: open && hint.overdueDays > 0,
              overdueDays: open ? hint.overdueDays : 0,
              dueDate: hint.dueDate
            };
          });
          const exceptionItems = [
            ...fabric.mapped
              .filter((entry) => !entry.cancelled && entry.reconciliation.hasShortage)
              .map((entry) => ({
                type: 'FABRIC' as const,
                id: entry.row.id,
                label: entry.row.fabricBookingNo ?? 'Fabric booking',
                title: entry.row.fabricName ?? 'Fabric',
                orderId: entry.row.orderId,
                orderNo: entry.row.order.orderNo,
                productionOrderNo: entry.row.productionOrder?.productionOrderNo ?? null,
                status: entry.reconciliation.isFullyDelivered
                  ? 'DELIVERED'
                  : entry.overdue
                    ? 'SHORT'
                    : 'PARTIAL_DELIVERED',
                dueDate: entry.due,
                overdue: entry.overdue,
                shortageQuantity: entry.reconciliation.shortageQuantity,
                unit: entry.row.unit ?? null,
                href: '/app/' + access.workspace.id + '/materials/fabric/' + entry.row.id
              })),
            ...trims.mapped
              .filter((entry) => !entry.cancelled && entry.reconciliation.hasShortage)
              .map((entry) => ({
                type: 'TRIM' as const,
                id: entry.row.id,
                label: entry.row.trimBookingNo ?? 'Trim booking',
                title: entry.row.itemName ?? 'Trim',
                orderId: entry.row.orderId,
                orderNo: entry.row.order.orderNo,
                productionOrderNo: entry.row.productionOrder?.productionOrderNo ?? null,
                status: entry.reconciliation.isFullyDelivered
                  ? 'DELIVERED'
                  : entry.overdue
                    ? 'SHORT'
                    : 'PARTIAL_DELIVERED',
                dueDate: entry.due,
                overdue: entry.overdue,
                shortageQuantity: entry.reconciliation.shortageQuantity,
                unit: entry.row.unit ?? null,
                href: '/app/' + access.workspace.id + '/materials/trims/' + entry.row.id
              })),
            ...labDipStates
              .filter((entry) => entry.overdue)
              .map((entry) => ({
                type: 'LAB_DIP' as const,
                id: entry.row.id,
                label: entry.row.labDipNo,
                title: entry.row.colorName,
                orderId: entry.row.orderId,
                orderNo: entry.row.order.orderNo,
                productionOrderNo: entry.row.productionOrder?.productionOrderNo ?? null,
                status: entry.row.status,
                dueDate: entry.dueDate,
                overdue: true,
                shortageQuantity: null,
                unit: null,
                href: '/app/' + access.workspace.id + '/materials/lab-dips/' + entry.row.id
              }))
          ].sort((a, b) => {
            if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
            return (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31');
          });
          return {
            today,
            fabric: fabric.summary,
            trims: trims.summary,
            labDips: {
              total: labDipStates.length,
              pending: labDipStates.filter((entry) => entry.open).length,
              overdue: labDipStates.filter((entry) => entry.overdue).length,
              approved: labDipStates.filter((entry) => entry.row.status === 'APPROVED').length,
              rejected: labDipStates.filter(
                (entry) => entry.row.status === 'REJECTED' || entry.row.status === 'REVISION_REQUESTED'
              ).length
            },
            items: exceptionItems.slice(0, 8)
          };
        })()
      : null;

    const production = productionEnabled
      ? (() => {
          const mapped = productionOrderRows.map((productionOrderRow) => {
            const plan = productionOrderRow.productionPlan
              ? buildProductionPlanView(productionOrderRow.productionPlan, today)
              : null;
            return {
              productionOrder: productionOrderRow,
              plan
            };
          });
          const items = mapped
            .map(({ productionOrder: row, plan }) => ({
              productionOrderId: row.id,
              productionOrderNo: row.productionOrderNo,
              orderId: row.orderId,
              orderNo: row.order.orderNo,
              buyerName: row.order.buyer.name,
              factoryName: row.factory.name,
              planId: plan?.id ?? null,
              planNo: plan?.planNo ?? null,
              planStatus: plan?.status ?? null,
              riskSeverity: plan?.risk.severity ?? ('NONE' as const),
              riskMessage: plan?.risk.severity && plan.risk.severity !== 'NONE' ? plan.risk.message : null,
              plannedLineTotal: plan?.plannedLineTotal ?? 0,
              totalPlanQuantity: plan?.summary.totalPlanQuantity ?? 0,
              totalActualQuantity: plan?.summary.totalActualQuantity ?? 0,
              efficiencyPercent: plan?.summary.overallEfficiencyPercent ?? 0,
              wipQuantity: plan?.summary.totalWipQuantity ?? 0,
              reportCount: plan?.summary.reportCount ?? 0,
              lastReportDate: plan?.summary.lastReportDate ?? null,
              plannedShipDate: plan?.plannedShipDate ? plan.plannedShipDate.toISOString().slice(0, 10) : null
            }))
            .sort((a, b) => {
              const rank = (severity: string, hasPlan: boolean) =>
                severity === 'CRITICAL' ? 0 : severity === 'WARNING' ? 1 : hasPlan ? 3 : 2;
              const diff = rank(a.riskSeverity, !!a.planId) - rank(b.riskSeverity, !!b.planId);
              if (diff !== 0) return diff;
              return a.productionOrderNo.localeCompare(b.productionOrderNo);
            });
          const todayReports = mapped.flatMap(({ plan }) =>
            plan ? plan.reports.filter((report) => report.reportDateString === today) : []
          );
          const todayPlanQuantity = Math.round(
            todayReports.reduce((sum, report) => sum + report.planQuantityNumber, 0) * 10000
          ) / 10000;
          const todayActualQuantity = Math.round(
            todayReports.reduce((sum, report) => sum + report.actualQuantityNumber, 0) * 10000
          ) / 10000;
          return {
            today,
            productionOrders: mapped.length,
            withPlan: mapped.filter((entry) => !!entry.plan).length,
            noPlan: mapped.filter((entry) => !entry.plan).length,
            activePlans: mapped.filter((entry) => entry.plan?.status === 'ACTIVE').length,
            delayedPlans: mapped.filter((entry) => entry.plan && entry.plan.risk.severity !== 'NONE').length,
            criticalPlans: mapped.filter((entry) => entry.plan?.risk.severity === 'CRITICAL').length,
            lowEfficiencyPlans: mapped.filter((entry) => entry.plan?.risk.lowEfficiency).length,
            todayPlanQuantity,
            todayActualQuantity,
            todayEfficiencyPercent:
              todayPlanQuantity > 0
                ? Math.round((todayActualQuantity / todayPlanQuantity) * 10000) / 100
                : 0,
            items: items.slice(0, 10)
          };
        })()
      : null;

    const quality = qualityEnabled
      ? (() => {
          const inspections = qualityInspectionRows.map((inspection) => ({
            ...inspection,
            scheduledDateString: inspection.scheduledDate
              ? inspection.scheduledDate.toISOString().slice(0, 10)
              : null,
            inspectionDateString: inspection.inspectionDate
              ? inspection.inspectionDate.toISOString().slice(0, 10)
              : null,
            isScheduledOverdue:
              inspection.status === 'SCHEDULED' &&
              !!inspection.scheduledDate &&
              inspection.scheduledDate.toISOString().slice(0, 10) < today
          }));
          const defects = qualityDefectRows.map((defect) => {
            const overdue = computeDefectOverdueState(defect.dueDate, defect.status, today);
            return {
              ...defect,
              dueDateString: defect.dueDate.toISOString().slice(0, 10),
              overdue
            };
          });
          const passRate = computeInspectionPassRate(inspections);
          const openDefects = defects.filter((defect) => defect.status === 'OPEN' || defect.status === 'IN_PROGRESS');
          const inspectionItems = inspections
            .filter(
              (inspection) =>
                inspection.status === 'FAIL' ||
                inspection.status === 'PENDING_REINSPECTION' ||
                inspection.isScheduledOverdue ||
                inspection.status === 'SCHEDULED'
            )
            .sort((a, b) => {
              const rank = (inspection: typeof inspections[number]) =>
                inspection.status === 'FAIL' || inspection.status === 'PENDING_REINSPECTION'
                  ? 0
                  : inspection.isScheduledOverdue
                    ? 1
                    : 2;
              const diff = rank(a) - rank(b);
              if (diff !== 0) return diff;
              return (a.scheduledDateString ?? a.inspectionDateString ?? '').localeCompare(
                b.scheduledDateString ?? b.inspectionDateString ?? ''
              );
            })
            .slice(0, 8)
            .map((inspection) => ({
              id: inspection.id,
              inspectionNo: inspection.inspectionNo,
              type: inspection.type,
              status: inspection.status,
              orderId: inspection.orderId,
              orderNo: inspection.order.orderNo,
              buyerName: inspection.order.buyer.name,
              productionOrderNo: inspection.productionOrder.productionOrderNo,
              factoryName: inspection.productionOrder.factory.name,
              scheduledDate: inspection.scheduledDateString,
              inspectionDate: inspection.inspectionDateString,
              isScheduledOverdue: inspection.isScheduledOverdue,
              defectCount: inspection._count.defects
            }));
          const defectItems = defects
            .filter((defect) => defect.status === 'OPEN' || defect.status === 'IN_PROGRESS')
            .sort((a, b) => {
              if (a.overdue.isOverdue !== b.overdue.isOverdue) return a.overdue.isOverdue ? -1 : 1;
              if (a.severity !== b.severity) {
                const rank = (severity: string) => (severity === 'CRITICAL' ? 0 : severity === 'MAJOR' ? 1 : 2);
                return rank(a.severity) - rank(b.severity);
              }
              return a.dueDateString.localeCompare(b.dueDateString);
            })
            .slice(0, 8)
            .map((defect) => ({
              id: defect.id,
              code: defect.code,
              description: defect.description,
              severity: defect.severity,
              status: defect.status,
              dueDate: defect.dueDateString,
              overdue: defect.overdue.isOverdue,
              overdueDays: defect.overdue.overdueDays,
              inspectionId: defect.inspection.id,
              inspectionNo: defect.inspection.inspectionNo,
              inspectionType: defect.inspection.type,
              orderId: defect.orderId,
              orderNo: defect.order.orderNo,
              productionOrderNo: defect.productionOrder.productionOrderNo
            }));
          return {
            today,
            totalInspections: inspections.length,
            scheduled: inspections.filter((inspection) => inspection.status === 'SCHEDULED').length,
            overdueScheduled: inspections.filter((inspection) => inspection.isScheduledOverdue).length,
            passed: passRate.passed,
            failed: passRate.failed,
            pendingReinspection: inspections.filter((inspection) => inspection.status === 'PENDING_REINSPECTION').length,
            failedFinal: inspections.filter(
              (inspection) =>
                inspection.type === 'FINAL' &&
                (inspection.status === 'FAIL' || inspection.status === 'PENDING_REINSPECTION')
            ).length,
            passRatePercent: passRate.passRatePercent,
            openDefects: openDefects.length,
            overdueDefects: openDefects.filter((defect) => defect.overdue.isOverdue).length,
            criticalOpenDefects: openDefects.filter((defect) => defect.severity === 'CRITICAL').length,
            inspections: inspectionItems,
            defects: defectItems
          };
        })()
      : null;

    // Operations risk is computed on the /risk page. Keeping it off the dashboard
    // removes eight more statements from this page's round-trip budget.
    const operationsRisk = null;

    const shipments = shipmentsEnabled
      ? (() => {
          const mapped = shipmentDashboardRows.map((row) => {
            const allocationSummary = summarizeShipmentAllocations(row.allocations);
            const etd = dateOnlyString(row.etd);
            const eta = dateOnlyString(row.eta);
            const overdueEtd =
              (row.status === 'DRAFT' || row.status === 'BOOKED') && !!etd && etd < today;
            const overdueEta = row.status === 'IN_TRANSIT' && !!eta && eta < today;
            return {
              id: row.id,
              shipmentNo: row.shipmentNo,
              status: row.status,
              mode: row.mode,
              shipmentType: row.shipmentType,
              orderId: row.orderId,
              orderNo: row.order.orderNo,
              buyerName: row.order.buyer.name,
              etd,
              eta,
              blNo: row.blNo,
              totalShippedQuantity: allocationSummary.totalShippedQuantity,
              totalCartons: row.cartons ?? allocationSummary.totalCartons,
              productionOrderCount: allocationSummary.productionOrderCount,
              buyerConfirmationStatus: row.buyerConfirmationStatus,
              overdueEtd,
              overdueEta,
              pendingExceptionCount: row.exceptions.filter((exception) => exception.status === 'PENDING').length
            };
          });
          const activeRows = mapped.filter(
            (item) => item.status === 'DRAFT' || item.status === 'BOOKED' || item.status === 'IN_TRANSIT'
          );
          const sorted = mapped.slice().sort((a, b) => {
            const overdueRank = (item: typeof a) => (item.overdueEtd || item.overdueEta ? 0 : 1);
            const diff = overdueRank(a) - overdueRank(b);
            if (diff !== 0) return diff;
            return (a.etd ?? '9999-12-31').localeCompare(b.etd ?? '9999-12-31');
          });
          return {
            today,
            total: mapped.length,
            active: activeRows.length,
            draft: mapped.filter((item) => item.status === 'DRAFT').length,
            booked: mapped.filter((item) => item.status === 'BOOKED').length,
            inTransit: mapped.filter((item) => item.status === 'IN_TRANSIT').length,
            delivered: mapped.filter((item) => item.status === 'DELIVERED').length,
            pendingConfirmation: mapped.filter(
              (item) => item.status !== 'CANCELLED' && item.buyerConfirmationStatus === 'PENDING'
            ).length,
            overdueEtd: mapped.filter((item) => item.overdueEtd).length,
            overdueEta: mapped.filter((item) => item.overdueEta).length,
            pendingExceptions: mapped.reduce((sum, item) => sum + item.pendingExceptionCount, 0),
            allocatedQuantity: Math.round(
              activeRows
                .filter(() => true)
                .reduce((sum, item) => sum + item.totalShippedQuantity, 0) * 10000
            ) / 10000,
            items: sorted.slice(0, 8)
          };
        })()
      : null;

    const payments = paymentsEnabled
      ? (() => {
          const aging = summarizeInvoiceAging(
            paymentInvoiceRows.map((invoice) => ({
              totalAmount: invoice.totalAmount,
              receipts: invoice.receipts,
              dueDate: invoice.dueDate,
              status: invoice.status
            })),
            today
          );
          const rows = paymentInvoiceRows.map((invoice) => {
            const summary = computeInvoicePaymentSummary(invoice.totalAmount, invoice.receipts);
            const agingState =
              invoice.status === 'ISSUED' || invoice.status === 'PARTIALLY_PAID'
                ? computeInvoiceAging(invoice.dueDate, summary.outstandingAmount, today)
                : { dueDate: dateOnlyString(invoice.dueDate), overdueDays: 0, isOverdue: false, bucket: 'CURRENT' as const };
            return {
              id: invoice.id,
              invoiceNo: invoice.invoiceNo,
              revisionNo: invoice.revisionNo,
              status: invoice.status,
              currency: invoice.currency,
              totalAmount: Number(invoice.totalAmount.toString()),
              outstandingAmount: summary.outstandingAmount,
              dueDate: dateOnlyString(invoice.dueDate),
              orderId: invoice.orderId,
              orderNo: invoice.order.orderNo,
              buyerName: invoice.order.buyer.name,
              isOverdue: agingState.isOverdue,
              overdueDays: agingState.overdueDays,
              agingBucket: agingState.bucket,
              agingLabel: invoiceAgingBucketLabel(agingState.bucket)
            };
          });
          const sorted = rows.slice().sort((a, b) => {
            if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
            if (a.isOverdue && b.isOverdue && a.overdueDays !== b.overdueDays) {
              return b.overdueDays - a.overdueDays;
            }
            return (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31');
          });
          const receiptTotals = paymentInvoiceRows.reduce(
            (totals, invoice) => {
              for (const receipt of invoice.receipts) {
                const amount = Number(receipt.amount.toString());
                if (receipt.status === 'CONFIRMED') totals.confirmed += amount;
                else if (receipt.status === 'DRAFT') totals.draft += amount;
              }
              return totals;
            },
            { confirmed: 0, draft: 0 }
          );
          return {
            today,
            invoicedTotal:
              Math.round(
                paymentInvoiceRows.reduce((sum, invoice) => sum + Number(invoice.totalAmount.toString()), 0) * 10000
              ) / 10000,
            outstandingTotal: aging.outstandingTotal,
            overdueInvoiceCount: aging.overdueInvoiceCount,
            overdueAmount: aging.overdueAmount,
            confirmedReceiptAmount: Math.round(receiptTotals.confirmed * 10000) / 10000,
            draftReceiptAmount: Math.round(receiptTotals.draft * 10000) / 10000,
            aging: aging.buckets.map((bucket) => ({
              ...bucket,
              label: invoiceAgingBucketLabel(bucket.bucket)
            })),
            invoices: sorted.slice(0, 8)
          };
        })()
      : null;

    return {
      counts,
      followUps,
      pendingFollowUpItems: pendingItems
        .filter((item) => item.nextFollowUpAt !== null)
        .map((item) => ({ ...item, nextFollowUpAt: item.nextFollowUpAt as Date })),
      recentCommunications: recent,
      tna,
      followUpWorklist,
      notifications,
      samples,
      materials,
      approvals,
      production,
      quality,
      operationsRisk,
      shipments,
      payments
    };
}

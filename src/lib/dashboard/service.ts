import type { WorkspaceAccess } from '../auth/access';
import { assertAccess } from '../auth/access';
import { withTenant } from '../prisma';
import { addDays } from '../dates';
import { getTnaNotificationCandidates } from '../workflow/tna';
import {
  addDaysToDateString,
  computeTnaRisk,
  dateOnlyString,
  daysBetweenDateStrings,
  todayInTimeZone
} from '../workflow/tna-calc';
import {
  computeNotificationQuota,
  notificationLimitFromFeatures,
  notificationMonthlyWindow
} from '../workflow/notifications';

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
    paymentsDue: { available: boolean; count: number; items: Array<never>; note: string };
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
  const now = new Date();
  const weekAhead = addDays(now, 7);
  const nowIso = now;
  const today = todayInTimeZone(access.workspace.timezone, now);

  return withTenant(access.workspace.id, access.userId, async (tx) => {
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
      tnaCandidates,
      tnaPlans,
      upcomingOrders,
      followUpEntries,
      followUpSupersessions,
      notificationItems,
      notificationUnread,
      notificationUsed
    ] = await Promise.all([
      crm && can('buyer.read') ? tx.buyer.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } }) : Promise.resolve(null),
      crm && can('factory.read') ? tx.factory.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } }) : Promise.resolve(null),
      crm && can('supplier.read') ? tx.supplier.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } }) : Promise.resolve(null),
      crm && can('communication.read')
        ? tx.communication.count({ where: { workspaceId: access.workspace.id, archivedAt: null } })
        : Promise.resolve(null),
      team && can('team.read')
        ? tx.workspaceMembership.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } })
        : Promise.resolve(null),
      team && can('team.read')
        ? tx.workspaceInvitation.count({
            where: { workspaceId: access.workspace.id, status: 'PENDING', expiresAt: { gt: now } }
          })
        : Promise.resolve(null),
      crm && can('communication.read')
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
      crm && can('communication.read')
        ? tx.communication.findMany({
            where: { workspaceId: access.workspace.id, archivedAt: null, nextFollowUpAt: { not: null } },
            orderBy: { nextFollowUpAt: 'asc' },
            take: 5,
            select: { id: true, subject: true, type: true, direction: true, nextFollowUpAt: true }
          })
        : Promise.resolve([]),
      crm && can('communication.read')
        ? tx.communication.findMany({
            where: { workspaceId: access.workspace.id, archivedAt: null },
            orderBy: { occurredAt: 'desc' },
            take: 4,
            select: { id: true, subject: true, type: true, direction: true, occurredAt: true }
          })
        : Promise.resolve([]),
      tnaEnabled ? getTnaNotificationCandidates(tx, access.workspace.id, today) : Promise.resolve([]),
      tnaEnabled
        ? tx.tnaPlan.findMany({
            where: { workspaceId: access.workspace.id },
            include: {
              activities: true,
              order: { select: { orderNo: true } },
              productionOrder: { select: { productionOrderNo: true } }
            }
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
        ? (() => {
            const window = notificationMonthlyWindow(now);
            return tx.notification.count({
              where: {
                workspaceId: access.workspace.id,
                createdAt: { gte: window.start, lt: window.end }
              }
            });
          })()
        : Promise.resolve(0)
    ]);

    const userMap = new Map<string, string>();
    if (tnaEnabled || followUpEnabled) {
      const userIds = new Set<string>();
      for (const candidate of tnaCandidates) {
        if (candidate.responsibleUserId) userIds.add(candidate.responsibleUserId);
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
            dependsOnCodes: activity.dependsOnCodes ?? []
          })),
          { today, shipmentDate: plan.shipmentDate }
        );
        if (risk.severity === 'NONE') return null;
        return {
          planId: plan.id,
          orderId: plan.orderId,
          orderNo: plan.order.orderNo,
          productionOrderId: plan.productionOrderId,
          productionOrderNo: plan.productionOrder.productionOrderNo,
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
          paymentsDue: {
            available: false,
            count: 0,
            items: [] as Array<never>,
            note: 'Order payment milestones are supplied by the Phase 6 shipment and payment module.'
          },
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

    return {
      counts: { buyers, factories, suppliers, communications, activeMembers, pendingInvitations },
      followUps,
      pendingFollowUpItems: pendingItems
        .filter((item) => item.nextFollowUpAt !== null)
        .map((item) => ({ ...item, nextFollowUpAt: item.nextFollowUpAt as Date })),
      recentCommunications: recent,
      tna,
      followUpWorklist,
      notifications
    };
  });
}

import type { SubscriptionStatus, WorkspaceStatus } from '@prisma/client';
import type { DbClient } from '../prisma';

export type EffectiveSubscriptionStatus = SubscriptionStatus | 'NONE';

export type EntitlementFeature = {
  key: string;
  name: string;
  category: string;
  valueType: 'BOOLEAN' | 'QUOTA' | 'LEVEL';
  unit: string | null;
  quotaPeriod: string | null;
  enabled: boolean;
  limitValue: number | null;
};

export type EntitlementAccess = {
  storedSubscriptionStatus: SubscriptionStatus | 'NONE';
  subscriptionStatus: EffectiveSubscriptionStatus;
  workspaceStatus: WorkspaceStatus | 'UNKNOWN';
  read: boolean;
  writes: boolean;
  invites: boolean;
  newOrders: boolean;
  automation: boolean;
};

export type EntitlementSnapshot = {
  workspaceId: string;
  now: Date;
  access: EntitlementAccess;
  features: Record<string, EntitlementFeature>;
  seats: {
    quantity: number;
    assigned: number;
    reserved: number;
    available: number;
    revoked: number;
  };
  subscription: {
    id: string;
    status: SubscriptionStatus;
    effectiveStatus: EffectiveSubscriptionStatus;
    planCode: string;
    planName: string;
    planAudience: 'INDIVIDUAL' | 'COMPANY';
    planVersionId: string;
    versionNo: number;
    billingInterval: 'MONTHLY' | 'YEARLY';
    currency: string;
    seatQuantity: number;
    trialStart: Date | null;
    trialEnd: Date | null;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    graceEndsAt: Date | null;
    cancelAtPeriodEnd: boolean;
    autoRenew: boolean;
    currentPrice: { amount: string; currency: string; billingInterval: 'MONTHLY' | 'YEARLY' } | null;
  } | null;
  plan: {
    code: string;
    name: string;
    audience: 'INDIVIDUAL' | 'COMPANY';
    versionId: string;
    versionNo: number;
    trialDays: number;
    includedSeats: number;
    minSeats: number;
    maxSeats: number | null;
  } | null;
};

export function computeEffectiveStatus(
  subscription: Pick<
    { status: SubscriptionStatus; trialEnd: Date | null; graceEndsAt: Date | null; currentPeriodEnd: Date | null },
    'status' | 'trialEnd' | 'graceEndsAt' | 'currentPeriodEnd'
  >,
  now: Date
): SubscriptionStatus {
  switch (subscription.status) {
    case 'TRIALING':
      if (subscription.trialEnd && subscription.trialEnd.getTime() <= now.getTime()) return 'EXPIRED';
      return 'TRIALING';
    case 'GRACE':
      if (subscription.graceEndsAt && subscription.graceEndsAt.getTime() <= now.getTime()) return 'EXPIRED';
      return 'GRACE';
    case 'CANCELLED':
      if (subscription.currentPeriodEnd && subscription.currentPeriodEnd.getTime() <= now.getTime()) return 'EXPIRED';
      return 'CANCELLED';
    default:
      return subscription.status;
  }
}

export async function getEntitlementSnapshot(
  db: DbClient,
  workspaceId: string,
  now: Date = new Date()
): Promise<EntitlementSnapshot> {
  const [workspace, subscription] = await Promise.all([
    db.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true, status: true }
    }),
    db.subscription.findFirst({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: {
        planVersion: {
          include: {
            features: { include: { feature: true } },
            plan: true
          }
        },
        currentPlanPrice: true
      }
    })
  ]);

  const storedStatus: SubscriptionStatus | 'NONE' = subscription?.status ?? 'NONE';
  const effectiveStatus: EffectiveSubscriptionStatus = subscription
    ? computeEffectiveStatus(subscription, now)
    : 'NONE';
  const policy =
    effectiveStatus === 'NONE'
      ? null
      : await db.subscriptionAccessPolicy.findUnique({ where: { status: effectiveStatus } });
  const workspaceActive = workspace?.status === 'ACTIVE';

  const access: EntitlementAccess = {
    storedSubscriptionStatus: storedStatus,
    subscriptionStatus: effectiveStatus,
    workspaceStatus: workspace?.status ?? 'UNKNOWN',
    read: workspaceActive && !!policy?.allowRead,
    writes: workspaceActive && !!policy?.allowWrites,
    invites: workspaceActive && !!policy?.allowInvites,
    newOrders: workspaceActive && !!policy?.allowNewOrders,
    automation: workspaceActive && !!policy?.allowAutomation
  };

  const features: Record<string, EntitlementFeature> = {};
  if (subscription) {
    for (const planFeature of subscription.planVersion.features) {
      const feature = planFeature.feature;
      features[feature.key] = {
        key: feature.key,
        name: feature.name,
        category: feature.category,
        valueType: feature.valueType,
        unit: feature.unit,
        quotaPeriod: feature.quotaPeriod,
        enabled: planFeature.enabled,
        limitValue: planFeature.limitValue === null ? null : Number(planFeature.limitValue.toString())
      };
    }
  }

  const seats = {
    quantity: subscription?.seatQuantity ?? 0,
    assigned: 0,
    reserved: 0,
    available: 0,
    revoked: 0
  };
  if (subscription) {
    const grouped = await db.licenseSeat.groupBy({
      by: ['status'],
      where: { workspaceId, subscriptionId: subscription.id },
      _count: { id: true }
    });
    for (const row of grouped) {
      if (row.status === 'ASSIGNED') seats.assigned = row._count.id;
      if (row.status === 'RESERVED') seats.reserved = row._count.id;
      if (row.status === 'AVAILABLE') seats.available = row._count.id;
      if (row.status === 'REVOKED') seats.revoked = row._count.id;
    }
  }

  const planVersion = subscription?.planVersion;
  return {
    workspaceId,
    now,
    access,
    features,
    seats,
    subscription: subscription && planVersion
      ? {
          id: subscription.id,
          status: subscription.status,
          effectiveStatus,
          planCode: planVersion.plan.code,
          planName: planVersion.plan.name,
          planAudience: planVersion.plan.audience,
          planVersionId: planVersion.id,
          versionNo: planVersion.versionNo,
          billingInterval: subscription.billingInterval,
          currency: subscription.currency,
          seatQuantity: subscription.seatQuantity,
          trialStart: subscription.trialStart,
          trialEnd: subscription.trialEnd,
          currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd,
          graceEndsAt: subscription.graceEndsAt,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          autoRenew: subscription.autoRenew,
          currentPrice: subscription.currentPlanPrice
            ? {
                amount: subscription.currentPlanPrice.amount.toString(),
                currency: subscription.currentPlanPrice.currency,
                billingInterval: subscription.currentPlanPrice.billingInterval
              }
            : null
        }
      : null,
    plan: subscription && planVersion
      ? {
          code: planVersion.plan.code,
          name: planVersion.plan.name,
          audience: planVersion.plan.audience,
          versionId: planVersion.id,
          versionNo: planVersion.versionNo,
          trialDays: planVersion.trialDays,
          includedSeats: planVersion.includedSeats,
          minSeats: planVersion.minSeats,
          maxSeats: planVersion.maxSeats
        }
      : null
  };
}

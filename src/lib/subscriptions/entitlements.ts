import type { SubscriptionStatus, WorkspaceStatus } from 'gmms-prisma-sqlite';
import { cache } from 'react';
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

/**
 * Per-render cache for the entitlement snapshot.
 *
 * A single page render asks for the same workspace's entitlements several times
 * (the workspace layout, the page itself, and any component that re-checks
 * access). Each uncached call costs five sequential database round trips, which
 * dominates the cost of switching between tabs. React's `cache` memoises the
 * promise for the lifetime of one server render, so the layout and the page
 * share a single lookup while separate requests still see fresh data.
 *
 * `now` is intentionally fixed to the start of the call so the cached and
 * uncached evaluation paths behave identically.
 */
export const getCachedEntitlementSnapshot = cache(
  async (db: DbClient, workspaceId: string): Promise<EntitlementSnapshot> =>
    getEntitlementSnapshot(db, workspaceId, new Date())
);

type EntitlementSubscriptionRow = {
  id: string;
  status: SubscriptionStatus;
  billingInterval: 'MONTHLY' | 'YEARLY';
  currency: string;
  seatQuantity: number;
  autoRenew: boolean;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  trialStart: Date | null;
  trialEnd: Date | null;
  graceEndsAt: Date | null;
  cancelAtPeriodEnd: boolean;
  planVersionId: string;
  versionNo: number;
  trialDays: number;
  includedSeats: number;
  minSeats: number;
  maxSeats: number | null;
  planCode: string;
  planName: string;
  planAudience: 'INDIVIDUAL' | 'COMPANY';
  priceAmount: string | null;
  priceCurrency: string | null;
  priceBillingInterval: 'MONTHLY' | 'YEARLY' | null;
};

type EntitlementPolicyRow = {
  status: SubscriptionStatus;
  allowRead: boolean;
  allowWrites: boolean;
  allowInvites: boolean;
  allowNewOrders: boolean;
  allowAutomation: boolean;
};

/**
 * Reads the entitlement snapshot with typed Prisma queries so the same code
 * runs on PostgreSQL and on SQLite/D1. The subscription, workspace and access
 * policies load together; the plan features and seat tally follow once the
 * latest subscription is known.
 */
export async function getEntitlementSnapshot(
  db: DbClient,
  workspaceId: string,
  now: Date = new Date()
): Promise<EntitlementSnapshot> {
  const [workspace, subscription, policies] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { status: true } }),
    db.subscription.findFirst({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        billingInterval: true,
        currency: true,
        seatQuantity: true,
        autoRenew: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        trialStart: true,
        trialEnd: true,
        graceEndsAt: true,
        cancelAtPeriodEnd: true,
        planVersionId: true,
        planVersion: {
          select: {
            versionNo: true,
            trialDays: true,
            includedSeats: true,
            minSeats: true,
            maxSeats: true,
            plan: { select: { code: true, name: true, audience: true } }
          }
        },
        currentPlanPrice: {
          select: { amount: true, currency: true, billingInterval: true }
        }
      }
    }),
    db.subscriptionAccessPolicy.findMany({
      select: {
        status: true,
        allowRead: true,
        allowWrites: true,
        allowInvites: true,
        allowNewOrders: true,
        allowAutomation: true
      }
    })
  ]);

  const [featureRows, seatGroups] = await Promise.all([
    subscription
      ? db.planFeature.findMany({
          where: { planVersionId: subscription.planVersionId },
          select: {
            featureKey: true,
            enabled: true,
            limitValue: true,
            feature: {
              select: {
                name: true,
                category: true,
                valueType: true,
                unit: true,
                quotaPeriod: true
              }
            }
          }
        })
      : Promise.resolve([] as Array<never>),
    subscription
      ? db.licenseSeat.groupBy({
          by: ['status'],
          where: { workspaceId, subscriptionId: subscription.id },
          _count: { _all: true }
        })
      : Promise.resolve([] as Array<never>)
  ]);

  const subscriptionRow: EntitlementSubscriptionRow | null = subscription
    ? {
        id: subscription.id,
        status: subscription.status,
        billingInterval: subscription.billingInterval,
        currency: subscription.currency,
        seatQuantity: subscription.seatQuantity,
        autoRenew: subscription.autoRenew,
        currentPeriodStart: subscription.currentPeriodStart,
        currentPeriodEnd: subscription.currentPeriodEnd,
        trialStart: subscription.trialStart,
        trialEnd: subscription.trialEnd,
        graceEndsAt: subscription.graceEndsAt,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        planVersionId: subscription.planVersionId,
        versionNo: subscription.planVersion.versionNo,
        trialDays: subscription.planVersion.trialDays,
        includedSeats: subscription.planVersion.includedSeats,
        minSeats: subscription.planVersion.minSeats,
        maxSeats: subscription.planVersion.maxSeats,
        planCode: subscription.planVersion.plan.code,
        planName: subscription.planVersion.plan.name,
        planAudience: subscription.planVersion.plan.audience,
        priceAmount:
          subscription.currentPlanPrice === null ? null : String(subscription.currentPlanPrice.amount),
        priceCurrency: subscription.currentPlanPrice?.currency ?? null,
        priceBillingInterval: subscription.currentPlanPrice?.billingInterval ?? null
      }
    : null;
  const storedStatus: SubscriptionStatus | 'NONE' = subscriptionRow?.status ?? 'NONE';
  const effectiveStatus: EffectiveSubscriptionStatus = subscriptionRow
    ? computeEffectiveStatus(subscriptionRow, now)
    : 'NONE';
  const workspaceStatus = workspace?.status ?? null;
  const policyRow =
    effectiveStatus === 'NONE'
      ? null
      : policies.find((row) => row.status === effectiveStatus) ?? null;
  const policy: Omit<EntitlementPolicyRow, 'status'> | null = policyRow
    ? {
        allowRead: policyRow.allowRead,
        allowWrites: policyRow.allowWrites,
        allowInvites: policyRow.allowInvites,
        allowNewOrders: policyRow.allowNewOrders,
        allowAutomation: policyRow.allowAutomation
      }
    : null;
  const workspaceActive = workspaceStatus === 'ACTIVE';

  const access: EntitlementAccess = {
    storedSubscriptionStatus: storedStatus,
    subscriptionStatus: effectiveStatus,
    workspaceStatus: workspaceStatus ?? 'UNKNOWN',
    read: workspaceActive && !!policy?.allowRead,
    writes: workspaceActive && !!policy?.allowWrites,
    invites: workspaceActive && !!policy?.allowInvites,
    newOrders: workspaceActive && !!policy?.allowNewOrders,
    automation: workspaceActive && !!policy?.allowAutomation
  };

  const features: Record<string, EntitlementFeature> = {};
  for (const row of featureRows) {
    features[row.featureKey] = {
      key: row.featureKey,
      name: row.feature.name,
      category: row.feature.category,
      valueType: row.feature.valueType,
      unit: row.feature.unit,
      quotaPeriod: row.feature.quotaPeriod,
      enabled: row.enabled,
      limitValue: row.limitValue === null ? null : Number(row.limitValue)
    };
  }

  const seats = {
    quantity: subscriptionRow?.seatQuantity ?? 0,
    assigned: 0,
    reserved: 0,
    available: 0,
    revoked: 0
  };
  for (const row of seatGroups) {
    const count = row._count._all;
    if (row.status === 'ASSIGNED') seats.assigned = count;
    if (row.status === 'RESERVED') seats.reserved = count;
    if (row.status === 'AVAILABLE') seats.available = count;
    if (row.status === 'REVOKED') seats.revoked = count;
  }

  return {
    workspaceId,
    now,
    access,
    features,
    seats,
    subscription: subscriptionRow
      ? {
          id: subscriptionRow.id,
          status: subscriptionRow.status,
          effectiveStatus,
          planCode: subscriptionRow.planCode,
          planName: subscriptionRow.planName,
          planAudience: subscriptionRow.planAudience,
          planVersionId: subscriptionRow.planVersionId,
          versionNo: subscriptionRow.versionNo,
          billingInterval: subscriptionRow.billingInterval,
          currency: subscriptionRow.currency,
          seatQuantity: subscriptionRow.seatQuantity,
          trialStart: subscriptionRow.trialStart,
          trialEnd: subscriptionRow.trialEnd,
          currentPeriodStart: subscriptionRow.currentPeriodStart,
          currentPeriodEnd: subscriptionRow.currentPeriodEnd,
          graceEndsAt: subscriptionRow.graceEndsAt,
          cancelAtPeriodEnd: subscriptionRow.cancelAtPeriodEnd,
          autoRenew: subscriptionRow.autoRenew,
          currentPrice:
            subscriptionRow.priceAmount !== null &&
            subscriptionRow.priceCurrency !== null &&
            subscriptionRow.priceBillingInterval !== null
              ? {
                  amount: subscriptionRow.priceAmount,
                  currency: subscriptionRow.priceCurrency,
                  billingInterval: subscriptionRow.priceBillingInterval
                }
              : null
        }
      : null,
    plan: subscriptionRow
      ? {
          code: subscriptionRow.planCode,
          name: subscriptionRow.planName,
          audience: subscriptionRow.planAudience,
          versionId: subscriptionRow.planVersionId,
          versionNo: subscriptionRow.versionNo,
          trialDays: subscriptionRow.trialDays,
          includedSeats: subscriptionRow.includedSeats,
          minSeats: subscriptionRow.minSeats,
          maxSeats: subscriptionRow.maxSeats
        }
      : null
  };
}

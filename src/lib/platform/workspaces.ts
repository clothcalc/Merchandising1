import type { SubscriptionStatus, WorkspaceStatus } from 'gmms-prisma-sqlite';
import { getSystemPrisma, withSystemTransaction } from '../prisma';
import { writeAudit } from '../audit';
import { addDays } from '../dates';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { computeEffectiveStatus, type EffectiveSubscriptionStatus } from '../subscriptions/entitlements';

/**
 * Platform (Super Admin) workspace administration.
 *
 * This is the deliberate cross-tenant escape hatch for platform operators:
 * every read runs on the system client, and every write is gated on an active
 * SUPER_ADMIN assignment, records a SubscriptionEvent and writes an AuditLog
 * entry with actorType PLATFORM_ADMIN.
 */

export const PLATFORM_SIGNUP_WINDOW_DAYS = 30;
export const PLATFORM_TRIAL_EXTENSION_DAYS = [7, 14, 30] as const;
export const PLATFORM_MAX_CUSTOM_TRIAL_DAYS = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type PlatformWorkspaceSubscription = {
  id: string;
  status: SubscriptionStatus;
  effectiveStatus: EffectiveSubscriptionStatus;
  freeAccess: boolean;
  planCode: string;
  planName: string;
  planAudience: string;
  planVersionNo: number;
  billingInterval: string;
  currency: string;
  seatQuantity: number;
  assignedSeats: number;
  trialStart: Date | null;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
};

export type PlatformWorkspaceRow = {
  workspaceId: string;
  name: string;
  type: 'COMPANY' | 'PERSONAL';
  mode: 'FACTORY' | 'BUYING_HOUSE';
  status: WorkspaceStatus;
  countryCode: string | null;
  baseCurrency: string;
  timezone: string;
  createdAt: Date;
  ownerName: string | null;
  ownerEmail: string | null;
  memberCount: number;
  subscription: PlatformWorkspaceSubscription | null;
};

export type PlatformWorkspaceOverview = {
  generatedAt: Date;
  signupWindowDays: number;
  users: {
    total: number;
    verified: number;
    unverified: number;
    newLast30Days: number;
    newVerifiedLast30Days: number;
  };
  workspaces: {
    total: number;
    company: number;
    personal: number;
    trialing: number;
    freeAccess: number;
  };
  rows: PlatformWorkspaceRow[];
};

export type WorkspaceAccessChange = {
  changed: boolean;
  workspaceId: string;
  workspaceName: string;
  subscriptionId: string;
  previousStatus: SubscriptionStatus;
  status: SubscriptionStatus;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
  freeAccess: boolean;
};

export async function getPlatformWorkspaceOverview(now: Date = new Date()): Promise<PlatformWorkspaceOverview> {
  const system = getSystemPrisma();
  const cutoff = new Date(now.getTime() - PLATFORM_SIGNUP_WINDOW_DAYS * DAY_MS);

  const [totalUsers, verifiedUsers, newUsers, newVerifiedUsers, workspaces, membershipGroups, seatGroups] =
    await Promise.all([
      system.user.count(),
      system.user.count({ where: { emailVerifiedAt: { not: null } } }),
      system.user.count({ where: { createdAt: { gte: cutoff } } }),
      system.user.count({ where: { createdAt: { gte: cutoff }, emailVerifiedAt: { not: null } } }),
      system.workspace.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          type: true,
          mode: true,
          status: true,
          countryCode: true,
          baseCurrency: true,
          timezone: true,
          createdAt: true,
          createdBy: true,
          ownerUserId: true,
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              status: true,
              billingInterval: true,
              currency: true,
              seatQuantity: true,
              trialStart: true,
              trialEnd: true,
              currentPeriodEnd: true,
              graceEndsAt: true,
              planVersion: {
                select: {
                  versionNo: true,
                  plan: { select: { code: true, name: true, audience: true } }
                }
              }
            }
          }
        }
      }),
      system.workspaceMembership.groupBy({
        by: ['workspaceId'],
        where: { status: 'ACTIVE' },
        _count: { _all: true }
      }),
      system.licenseSeat.groupBy({
        by: ['workspaceId'],
        where: { status: 'ASSIGNED' },
        _count: { _all: true }
      })
    ]);

  const membersByWorkspace = new Map(membershipGroups.map((group) => [group.workspaceId, group._count._all]));
  const seatsByWorkspace = new Map(seatGroups.map((group) => [group.workspaceId, group._count._all]));

  const ownerIds = new Set<string>();
  for (const workspace of workspaces) {
    ownerIds.add(workspace.ownerUserId ?? workspace.createdBy);
  }
  const owners = await system.user.findMany({
    where: { id: { in: [...ownerIds] } },
    select: { id: true, name: true, email: true }
  });
  const ownersById = new Map(owners.map((owner) => [owner.id, owner]));

  const rows: PlatformWorkspaceRow[] = workspaces.map((workspace) => {
    const subscription = workspace.subscriptions[0] ?? null;
    const effectiveStatus = subscription ? computeEffectiveStatus(subscription, now) : 'NONE';
    const freeAccess = Boolean(
      subscription &&
        effectiveStatus === 'ACTIVE' &&
        subscription.currentPeriodEnd === null &&
        subscription.trialEnd === null
    );
    const owner = ownersById.get(workspace.ownerUserId ?? workspace.createdBy) ?? null;
    return {
      workspaceId: workspace.id,
      name: workspace.name,
      type: workspace.type,
      mode: workspace.mode,
      status: workspace.status,
      countryCode: workspace.countryCode,
      baseCurrency: workspace.baseCurrency,
      timezone: workspace.timezone,
      createdAt: workspace.createdAt,
      ownerName: owner?.name ?? null,
      ownerEmail: owner?.email ?? null,
      memberCount: membersByWorkspace.get(workspace.id) ?? 0,
      subscription: subscription
        ? {
            id: subscription.id,
            status: subscription.status,
            effectiveStatus,
            freeAccess,
            planCode: subscription.planVersion.plan.code,
            planName: subscription.planVersion.plan.name,
            planAudience: subscription.planVersion.plan.audience,
            planVersionNo: subscription.planVersion.versionNo,
            billingInterval: subscription.billingInterval,
            currency: subscription.currency,
            seatQuantity: subscription.seatQuantity,
            assignedSeats: seatsByWorkspace.get(workspace.id) ?? 0,
            trialStart: subscription.trialStart,
            trialEnd: subscription.trialEnd,
            currentPeriodEnd: subscription.currentPeriodEnd,
            graceEndsAt: subscription.graceEndsAt
          }
        : null
    };
  });

  return {
    generatedAt: now,
    signupWindowDays: PLATFORM_SIGNUP_WINDOW_DAYS,
    users: {
      total: totalUsers,
      verified: verifiedUsers,
      unverified: totalUsers - verifiedUsers,
      newLast30Days: newUsers,
      newVerifiedLast30Days: newVerifiedUsers
    },
    workspaces: {
      total: rows.length,
      company: rows.filter((row) => row.type === 'COMPANY').length,
      personal: rows.filter((row) => row.type === 'PERSONAL').length,
      trialing: rows.filter((row) => row.subscription?.effectiveStatus === 'TRIALING').length,
      freeAccess: rows.filter((row) => row.subscription?.freeAccess).length
    },
    rows
  };
}

async function requireActiveSuperAdmin(actorUserId: string): Promise<void> {
  if (!actorUserId) {
    throw new PermissionError('Only an active Super Admin can change workspace access.');
  }
  const assignment = await getSystemPrisma().platformRoleAssignment.findFirst({
    where: { userId: actorUserId, isActive: true, revokedAt: null, role: 'SUPER_ADMIN' },
    select: { id: true }
  });
  if (!assignment) {
    throw new PermissionError('Only an active Super Admin can change workspace access.');
  }
}

function parseTrialEndDate(raw: string, now: Date): Date {
  const value = raw.trim();
  if (!DATE_PATTERN.test(value)) {
    throw new ValidationError('Trial end date: Enter a date in YYYY-MM-DD format.', {
      trialEndDate: 'Enter a date in YYYY-MM-DD format.'
    });
  }
  const end = new Date(value + 'T23:59:59.999Z');
  if (Number.isNaN(end.getTime()) || end.toISOString().slice(0, 10) !== value) {
    throw new ValidationError('Trial end date: Enter a real calendar date in YYYY-MM-DD format.', {
      trialEndDate: 'Enter a real calendar date in YYYY-MM-DD format.'
    });
  }
  const today = now.toISOString().slice(0, 10);
  if (value < today) {
    throw new ValidationError('Trial end date: Choose a date that is today or later.', {
      trialEndDate: 'Choose a date that is today or later.'
    });
  }
  if (end.getTime() - now.getTime() > PLATFORM_MAX_CUSTOM_TRIAL_DAYS * DAY_MS) {
    throw new ValidationError('Trial end date: Choose a date within the next 10 years.', {
      trialEndDate: 'Choose a date within the next 10 years.'
    });
  }
  return end;
}

type TargetSubscription = {
  id: string;
  status: SubscriptionStatus;
  trialStart: Date | null;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
  cancelAtPeriodEnd: boolean;
};

type TargetWorkspace = {
  id: string;
  name: string;
  subscription: TargetSubscription | null;
};

async function loadTarget(
  tx: Parameters<Parameters<typeof withSystemTransaction>[0]>[0],
  workspaceId: string
): Promise<TargetWorkspace> {
  if (!workspaceId) {
    throw new NotFoundError('The workspace could not be found.');
  }
  const workspace = await tx.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      id: true,
      name: true,
      subscriptions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          status: true,
          trialStart: true,
          trialEnd: true,
          currentPeriodEnd: true,
          graceEndsAt: true,
          cancelAtPeriodEnd: true
        }
      }
    }
  });
  if (!workspace) {
    throw new NotFoundError('The workspace could not be found.');
  }
  return { id: workspace.id, name: workspace.name, subscription: workspace.subscriptions[0] ?? null };
}

function requireSubscription(target: TargetWorkspace): TargetSubscription {
  if (!target.subscription) {
    throw new ConflictError('This workspace has no subscription record to update.', 'SUBSCRIPTION_MISSING');
  }
  return target.subscription;
}

export async function extendWorkspaceTrial(
  actorUserId: string,
  workspaceId: string,
  input: { days: number },
  now: Date = new Date()
): Promise<WorkspaceAccessChange> {
  await requireActiveSuperAdmin(actorUserId);
  if (!Number.isInteger(input.days) || !(PLATFORM_TRIAL_EXTENSION_DAYS as readonly number[]).includes(input.days)) {
    throw new ValidationError('Trial extension: Choose 7, 14 or 30 days.', {
      days: 'Choose 7, 14 or 30 days.'
    });
  }
  const days = input.days;
  return withSystemTransaction(async (tx) => {
    const target = await loadTarget(tx, workspaceId);
    const subscription = requireSubscription(target);
    const activeTrialEnd =
      subscription.status === 'TRIALING' && subscription.trialEnd && subscription.trialEnd.getTime() > now.getTime()
        ? subscription.trialEnd
        : null;
    const base = activeTrialEnd ?? now;
    const newTrialEnd = addDays(base, days);
    const trialStart = subscription.trialStart ?? now;
    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status: 'TRIALING',
        trialStart,
        trialEnd: newTrialEnd,
        graceEndsAt: null,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        currentPeriodEnd: null,
        scheduledPlanVersionId: null
      }
    });
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        workspaceId: target.id,
        eventType: 'TRIAL_EXTENDED',
        fromStatus: subscription.status,
        toStatus: 'TRIALING',
        effectiveAt: now,
        actorUserId,
        reason: 'Trial extended by ' + days + ' days by platform administrator.',
        metadata: {
          mode: 'PRESET',
          days,
          base: base.toISOString(),
          previousTrialEnd: subscription.trialEnd ? subscription.trialEnd.toISOString() : null,
          newTrialEnd: newTrialEnd.toISOString()
        }
      }
    });
    await writeAudit(tx, {
      workspaceId: target.id,
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'platform.trial_extended',
      entityType: 'SUBSCRIPTION',
      entityId: subscription.id,
      beforeData: {
        status: subscription.status,
        trialEnd: subscription.trialEnd ? subscription.trialEnd.toISOString() : null,
        currentPeriodEnd: subscription.currentPeriodEnd ? subscription.currentPeriodEnd.toISOString() : null,
        graceEndsAt: subscription.graceEndsAt ? subscription.graceEndsAt.toISOString() : null
      },
      afterData: {
        status: 'TRIALING',
        trialEnd: newTrialEnd.toISOString(),
        extensionDays: days
      }
    });
    return {
      changed: true,
      workspaceId: target.id,
      workspaceName: target.name,
      subscriptionId: subscription.id,
      previousStatus: subscription.status,
      status: 'TRIALING',
      trialEnd: newTrialEnd,
      currentPeriodEnd: null,
      freeAccess: false
    };
  });
}

export async function setWorkspaceTrialEnd(
  actorUserId: string,
  workspaceId: string,
  input: { trialEndDate: string },
  now: Date = new Date()
): Promise<WorkspaceAccessChange> {
  await requireActiveSuperAdmin(actorUserId);
  const newTrialEnd = parseTrialEndDate(input.trialEndDate ?? '', now);
  return withSystemTransaction(async (tx) => {
    const target = await loadTarget(tx, workspaceId);
    const subscription = requireSubscription(target);
    const trialStart = subscription.trialStart ?? now;
    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status: 'TRIALING',
        trialStart,
        trialEnd: newTrialEnd,
        graceEndsAt: null,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        currentPeriodEnd: null,
        scheduledPlanVersionId: null
      }
    });
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        workspaceId: target.id,
        eventType: 'TRIAL_END_DATE_SET',
        fromStatus: subscription.status,
        toStatus: 'TRIALING',
        effectiveAt: now,
        actorUserId,
        reason: 'Trial end date set to ' + input.trialEndDate.trim() + ' by platform administrator.',
        metadata: {
          mode: 'CUSTOM',
          trialEndDate: input.trialEndDate.trim(),
          previousTrialEnd: subscription.trialEnd ? subscription.trialEnd.toISOString() : null,
          newTrialEnd: newTrialEnd.toISOString()
        }
      }
    });
    await writeAudit(tx, {
      workspaceId: target.id,
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'platform.trial_end_set',
      entityType: 'SUBSCRIPTION',
      entityId: subscription.id,
      beforeData: {
        status: subscription.status,
        trialEnd: subscription.trialEnd ? subscription.trialEnd.toISOString() : null,
        currentPeriodEnd: subscription.currentPeriodEnd ? subscription.currentPeriodEnd.toISOString() : null,
        graceEndsAt: subscription.graceEndsAt ? subscription.graceEndsAt.toISOString() : null
      },
      afterData: {
        status: 'TRIALING',
        trialEnd: newTrialEnd.toISOString(),
        trialEndDate: input.trialEndDate.trim()
      }
    });
    return {
      changed: true,
      workspaceId: target.id,
      workspaceName: target.name,
      subscriptionId: subscription.id,
      previousStatus: subscription.status,
      status: 'TRIALING',
      trialEnd: newTrialEnd,
      currentPeriodEnd: null,
      freeAccess: false
    };
  });
}

export async function grantWorkspaceFreeAccess(
  actorUserId: string,
  workspaceId: string,
  now: Date = new Date()
): Promise<WorkspaceAccessChange> {
  await requireActiveSuperAdmin(actorUserId);
  return withSystemTransaction(async (tx) => {
    const target = await loadTarget(tx, workspaceId);
    const subscription = requireSubscription(target);
    const alreadyFree =
      subscription.status === 'ACTIVE' &&
      subscription.currentPeriodEnd === null &&
      subscription.trialEnd === null &&
      !subscription.graceEndsAt &&
      !subscription.cancelAtPeriodEnd;
    if (alreadyFree) {
      return {
        changed: false,
        workspaceId: target.id,
        workspaceName: target.name,
        subscriptionId: subscription.id,
        previousStatus: subscription.status,
        status: 'ACTIVE',
        trialEnd: null,
        currentPeriodEnd: null,
        freeAccess: true
      };
    }
    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status: 'ACTIVE',
        autoRenew: false,
        cancelAtPeriodEnd: false,
        currentPeriodEnd: null,
        scheduledPlanVersionId: null,
        graceEndsAt: null,
        trialEnd: null,
        cancelledAt: null,
        endedAt: null
      }
    });
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        workspaceId: target.id,
        eventType: 'FREE_ACCESS_GRANTED',
        fromStatus: subscription.status,
        toStatus: 'ACTIVE',
        effectiveAt: now,
        actorUserId,
        reason: 'Free access granted by platform administrator; the workspace no longer expires.',
        metadata: {
          previousTrialEnd: subscription.trialEnd ? subscription.trialEnd.toISOString() : null,
          previousCurrentPeriodEnd: subscription.currentPeriodEnd
            ? subscription.currentPeriodEnd.toISOString()
            : null,
          previousGraceEndsAt: subscription.graceEndsAt ? subscription.graceEndsAt.toISOString() : null
        }
      }
    });
    await writeAudit(tx, {
      workspaceId: target.id,
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'platform.free_access_granted',
      entityType: 'SUBSCRIPTION',
      entityId: subscription.id,
      beforeData: {
        status: subscription.status,
        trialEnd: subscription.trialEnd ? subscription.trialEnd.toISOString() : null,
        currentPeriodEnd: subscription.currentPeriodEnd ? subscription.currentPeriodEnd.toISOString() : null,
        graceEndsAt: subscription.graceEndsAt ? subscription.graceEndsAt.toISOString() : null
      },
      afterData: {
        status: 'ACTIVE',
        freeAccess: true,
        trialEnd: null,
        currentPeriodEnd: null
      }
    });
    return {
      changed: true,
      workspaceId: target.id,
      workspaceName: target.name,
      subscriptionId: subscription.id,
      previousStatus: subscription.status,
      status: 'ACTIVE',
      trialEnd: null,
      currentPeriodEnd: null,
      freeAccess: true
    };
  });
}

import type { SubscriptionStatus, WorkspaceStatus } from 'gmms-prisma-sqlite';
import { getSystemPrisma, withSystemTransaction } from '../prisma';
import { writeAudit } from '../audit';
import { addDays } from '../dates';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { computeEffectiveStatus, type EffectiveSubscriptionStatus } from '../subscriptions/entitlements';
import { revokeAllSessionsForUser } from '../auth/session';
import { requirePlatformRole, type PlatformRole } from './roles';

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

export type PlatformAuditEntry = {
  id: string;
  workspaceId: string | null;
  workspaceName: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorType: string;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: Date;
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
    suspended: number;
    closed: number;
  };
  rows: PlatformWorkspaceRow[];
  usersList: PlatformUserRow[];
};

export type PlatformUserRow = {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  emailVerified: boolean;
  platformRoles: PlatformRole[];
  createdAt: Date;
  lastLoginAt: Date | null;
};

export type PlatformStaffMember = {
  assignmentId: string;
  userId: string;
  name: string;
  email: string;
  role: PlatformRole;
  grantedAt: Date;
  grantedBy: string | null;
  lastLoginAt: Date | null;
  isActive: boolean;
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

export async function getPlatformWorkspaceOverview(
  now: Date = new Date(),
  options: { includeAudit?: boolean } = {}
): Promise<PlatformWorkspaceOverview> {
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

  const [users, assignments] = await Promise.all([
    system.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        emailVerifiedAt: true,
        createdAt: true,
        lastLoginAt: true
      }
    }),
    system.platformRoleAssignment.findMany({
      where: { isActive: true, revokedAt: null },
      select: { userId: true, role: true }
    })
  ]);
  const rolesByUser = new Map<string, PlatformRole[]>();
  for (const assignment of assignments) {
    const current = rolesByUser.get(assignment.userId) ?? [];
    current.push(assignment.role);
    rolesByUser.set(assignment.userId, current);
  }
  const usersList: PlatformUserRow[] = users.map((user) => ({
    userId: user.id,
    name: user.name,
    email: user.email,
    isActive: user.isActive,
    emailVerified: Boolean(user.emailVerifiedAt),
    platformRoles: rolesByUser.get(user.id) ?? [],
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt
  }));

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
      freeAccess: rows.filter((row) => row.subscription?.freeAccess).length,
      suspended: rows.filter((row) => row.status === 'SUSPENDED').length,
      closed: rows.filter((row) => row.status === 'CLOSED').length
    },
    rows,
    usersList
  };
}

/**
 * Recent platform-administration activity across every workspace (trial changes,
 * free access grants, access revocations, staff changes). Newest first.
 */
export async function listPlatformAudit(options: { limit?: number; workspaceId?: string } = {}): Promise<PlatformAuditEntry[]> {
  const system = getSystemPrisma();
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 40), 1), 200);
  const logs = await system.auditLog.findMany({
    where: {
      action: { startsWith: 'platform.' },
      ...(options.workspaceId ? { workspaceId: options.workspaceId } : {})
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit
  });
  const actorIds = Array.from(new Set(logs.map((log) => log.actorUserId).filter((id): id is string => Boolean(id))));
  const workspaceIds = Array.from(
    new Set(logs.map((log) => log.workspaceId).filter((id): id is string => Boolean(id)))
  );
  const [actors, workspaces] = await Promise.all([
    actorIds.length
      ? system.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true } })
      : Promise.resolve([]),
    workspaceIds.length
      ? system.workspace.findMany({ where: { id: { in: workspaceIds } }, select: { id: true, name: true } })
      : Promise.resolve([])
  ]);
  const actorById = new Map(actors.map((actor) => [actor.id, actor]));
  const workspaceById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
  return logs.map((log) => {
    const actor = log.actorUserId ? actorById.get(log.actorUserId) : undefined;
    return {
      id: log.id,
      workspaceId: log.workspaceId,
      workspaceName: log.workspaceId ? workspaceById.get(log.workspaceId)?.name ?? null : null,
      actorUserId: log.actorUserId,
      actorName: actor?.name ?? null,
      actorEmail: actor?.email ?? null,
      actorType: log.actorType,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      createdAt: log.createdAt
    };
  });
}

export async function listPlatformStaff(): Promise<PlatformStaffMember[]> {
  const system = getSystemPrisma();
  const assignments = await system.platformRoleAssignment.findMany({
    where: { isActive: true, revokedAt: null },
    orderBy: [{ role: 'asc' }, { grantedAt: 'asc' }],
    include: { user: { select: { id: true, name: true, email: true, lastLoginAt: true } } }
  });
  return assignments.map((assignment) => ({
    assignmentId: assignment.id,
    userId: assignment.userId,
    name: assignment.user.name,
    email: assignment.user.email,
    role: assignment.role,
    grantedAt: assignment.grantedAt,
    grantedBy: assignment.grantedBy,
    lastLoginAt: assignment.user.lastLoginAt,
    isActive: assignment.isActive
  }));
}

export type PlatformStaffChange = {
  changed: boolean;
  userId: string;
  name: string;
  email: string;
  role: PlatformRole;
  assignmentId: string;
};

export async function grantPlatformStaffRole(
  actorUserId: string,
  input: { email: string; role: PlatformRole },
  now: Date = new Date()
): Promise<PlatformStaffChange> {
  await requirePlatformRole(actorUserId, ['SUPER_ADMIN']);
  if (input.role !== 'SUPER_ADMIN' && input.role !== 'SUPPORT_ADMIN') {
    throw new ValidationError('Platform role: Choose Super Admin or Support Admin.', {
      role: 'Choose Super Admin or Support Admin.'
    });
  }
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ValidationError('Email: Enter a valid email address.', { email: 'Enter a valid email address.' });
  }
  return withSystemTransaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, isActive: true }
    });
    if (!user) {
      throw new NotFoundError('No registered account matches ' + email + '. Ask them to register first.');
    }
    if (!user.isActive) {
      throw new ConflictError('This account is inactive, so it cannot be given a platform role.', 'ACCOUNT_INACTIVE');
    }
    const existing = await tx.platformRoleAssignment.findUnique({
      where: { userId_role: { userId: user.id, role: input.role } },
      select: { id: true, isActive: true, revokedAt: true }
    });
    if (existing && existing.isActive && !existing.revokedAt) {
      return {
        changed: false,
        userId: user.id,
        name: user.name,
        email: user.email,
        role: input.role,
        assignmentId: existing.id
      };
    }
    const assignment = existing
      ? await tx.platformRoleAssignment.update({
          where: { id: existing.id },
          data: { isActive: true, revokedAt: null, grantedBy: actorUserId, grantedAt: now }
        })
      : await tx.platformRoleAssignment.create({
          data: { userId: user.id, role: input.role, isActive: true, grantedBy: actorUserId, grantedAt: now }
        });
    await writeAudit(tx, {
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'platform.staff_role_granted',
      entityType: 'USER',
      entityId: user.id,
      beforeData: existing ? { role: input.role, isActive: existing.isActive, revokedAt: existing.revokedAt?.toISOString() ?? null } : null,
      afterData: { role: input.role, userId: user.id, email: user.email }
    });
    return {
      changed: true,
      userId: user.id,
      name: user.name,
      email: user.email,
      role: input.role,
      assignmentId: assignment.id
    };
  });
}

export async function revokePlatformStaffRole(
  actorUserId: string,
  input: { userId: string; role: PlatformRole },
  now: Date = new Date()
): Promise<PlatformStaffChange> {
  await requirePlatformRole(actorUserId, ['SUPER_ADMIN']);
  return withSystemTransaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { id: true, name: true, email: true }
    });
    if (!user) {
      throw new NotFoundError('The account could not be found.');
    }
    const assignment = await tx.platformRoleAssignment.findUnique({
      where: { userId_role: { userId: user.id, role: input.role } },
      select: { id: true, isActive: true, revokedAt: true }
    });
    if (!assignment || !assignment.isActive || assignment.revokedAt) {
      return {
        changed: false,
        userId: user.id,
        name: user.name,
        email: user.email,
        role: input.role,
        assignmentId: assignment?.id ?? ''
      };
    }
    if (input.role === 'SUPER_ADMIN') {
      const otherSuperAdmins = await tx.platformRoleAssignment.count({
        where: {
          role: 'SUPER_ADMIN',
          isActive: true,
          revokedAt: null,
          userId: { not: user.id }
        }
      });
      if (otherSuperAdmins === 0) {
        throw new ConflictError(
          'The last Super Admin cannot be revoked. Grant another Super Admin first.',
          'LAST_SUPER_ADMIN'
        );
      }
    }
    await tx.platformRoleAssignment.update({
      where: { id: assignment.id },
      data: { isActive: false, revokedAt: now }
    });
    await writeAudit(tx, {
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'platform.staff_role_revoked',
      entityType: 'USER',
      entityId: user.id,
      beforeData: { role: input.role, isActive: true },
      afterData: { role: input.role, userId: user.id, email: user.email, isActive: false }
    });
    return {
      changed: true,
      userId: user.id,
      name: user.name,
      email: user.email,
      role: input.role,
      assignmentId: assignment.id
    };
  });
}

async function requireActiveSuperAdmin(actorUserId: string): Promise<void> {
  await requirePlatformRole(actorUserId, ['SUPER_ADMIN']);
}

export type PlatformWorkspaceStatusChange = {
  changed: boolean;
  workspaceId: string;
  workspaceName: string;
  previousStatus: WorkspaceStatus;
  status: WorkspaceStatus;
  reason: string | null;
  revokedSessions: number;
};

export async function setPlatformWorkspaceStatus(
  actorUserId: string,
  workspaceId: string,
  input: { status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; reason?: string | null },
  now: Date = new Date()
): Promise<PlatformWorkspaceStatusChange> {
  await requireActiveSuperAdmin(actorUserId);
  if (input.status !== 'ACTIVE' && input.status !== 'SUSPENDED' && input.status !== 'CLOSED') {
    throw new ValidationError('Workspace status: Choose active, suspended or closed.', {
      status: 'Choose active, suspended or closed.'
    });
  }
  if (!workspaceId) {
    throw new NotFoundError('The workspace could not be found.');
  }
  const reason = (input.reason ?? '').trim();
  if (reason.length > 500) {
    throw new ValidationError('Reason: Use 500 characters or fewer.', {
      reason: 'Use 500 characters or fewer.'
    });
  }
  if (input.status === 'CLOSED' && reason.length < 5) {
    throw new ValidationError('Reason: Enter a closure reason of at least 5 characters.', {
      reason: 'Enter a closure reason of at least 5 characters.'
    });
  }
  const outcome = await withSystemTransaction(async (tx) => {
    const workspace = await tx.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true, name: true, status: true, memberships: { where: { status: 'ACTIVE' }, select: { userId: true } } }
    });
    if (!workspace) {
      throw new NotFoundError('The workspace could not be found.');
    }
    if (workspace.status === input.status) {
      return {
        changed: false,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        previousStatus: workspace.status,
        status: input.status,
        reason: null,
        userIds: [] as string[]
      };
    }
    await tx.workspace.update({ where: { id: workspace.id }, data: { status: input.status } });
    await writeAudit(tx, {
      workspaceId: workspace.id,
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action:
        input.status === 'ACTIVE'
          ? 'platform.workspace_reactivated'
          : input.status === 'SUSPENDED'
            ? 'platform.workspace_suspended'
            : 'platform.workspace_closed',
      entityType: 'WORKSPACE',
      entityId: workspace.id,
      beforeData: { status: workspace.status },
      afterData: { status: input.status, name: workspace.name, reason: reason || null }
    });
    return {
      changed: true,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      previousStatus: workspace.status,
      status: input.status,
      reason: reason || null,
      userIds: input.status === 'ACTIVE' ? [] : workspace.memberships.map((membership) => membership.userId)
    };
  });
  let revokedSessions = 0;
  if (outcome.userIds.length > 0) {
    const system = getSystemPrisma();
    for (const userId of outcome.userIds) {
      revokedSessions += await revokeAllSessionsForUser(system, userId);
    }
  }
  return {
    changed: outcome.changed,
    workspaceId: outcome.workspaceId,
    workspaceName: outcome.workspaceName,
    previousStatus: outcome.previousStatus,
    status: outcome.status,
    reason: outcome.reason,
    revokedSessions
  };
}

export type PlatformUserStatusChange = {
  changed: boolean;
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  revokedSessions: number;
};

export async function setPlatformUserActive(
  actorUserId: string,
  userId: string,
  input: { active: boolean },
  now: Date = new Date()
): Promise<PlatformUserStatusChange> {
  await requireActiveSuperAdmin(actorUserId);
  if (!userId) {
    throw new NotFoundError('The user account could not be found.');
  }
  if (userId === actorUserId) {
    throw new ConflictError('You cannot deactivate your own account.', 'SELF_DEACTIVATION');
  }
  const outcome = await withSystemTransaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, isActive: true }
    });
    if (!user) {
      throw new NotFoundError('The user account could not be found.');
    }
    if (user.isActive === input.active) {
      return { changed: false, userId: user.id, name: user.name, email: user.email, isActive: user.isActive };
    }
    if (!input.active) {
      const platformRoles = await tx.platformRoleAssignment.count({
        where: { userId: user.id, isActive: true, revokedAt: null, role: 'SUPER_ADMIN' }
      });
      if (platformRoles > 0) {
        const otherSuperAdmins = await tx.platformRoleAssignment.count({
          where: { role: 'SUPER_ADMIN', isActive: true, revokedAt: null, userId: { not: user.id } }
        });
        if (otherSuperAdmins === 0) {
          throw new ConflictError(
            'The last Super Admin cannot be deactivated. Grant another Super Admin first.',
            'LAST_SUPER_ADMIN'
          );
        }
      }
    }
    await tx.user.update({ where: { id: user.id }, data: { isActive: input.active } });
    await writeAudit(tx, {
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: input.active ? 'platform.user_reactivated' : 'platform.user_deactivated',
      entityType: 'USER',
      entityId: user.id,
      beforeData: { isActive: user.isActive },
      afterData: { isActive: input.active, email: user.email }
    });
    return { changed: true, userId: user.id, name: user.name, email: user.email, isActive: input.active };
  });
  const revokedSessions = outcome.changed && !outcome.isActive
    ? await revokeAllSessionsForUser(getSystemPrisma(), outcome.userId)
    : 0;
  return { ...outcome, revokedSessions };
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

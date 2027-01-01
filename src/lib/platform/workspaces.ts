import type { Prisma, SubscriptionStatus, WorkspaceStatus } from 'gmms-prisma-sqlite';
import { getSystemPrisma, withSystemTransaction } from '../prisma';
import { writeAudit } from '../audit';
import { addDays } from '../dates';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { computeEffectiveStatus, type EffectiveSubscriptionStatus } from '../subscriptions/entitlements';
import { revokeAllSessionsForUser } from '../auth/session';
import { requirePlatformCapability, requirePlatformRole, type PlatformRole } from './roles';
import { asNumber, runSqlBatch } from '../db/sql-batch';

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
  deleteChecks?: {
    workspaces: Record<string, PlatformWorkspaceDeleteBlocker[]>;
    users: Record<string, string[]>;
    personalWorkspaces: Record<string, { id: string; name: string } | null>;
  };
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
  personalWorkspaceId: string | null;
  personalWorkspaceName: string | null;
  companyWorkspaces: Array<{ id: string; name: string }>;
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
  options: { includeAudit?: boolean; includeDeleteChecks?: boolean } = {}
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
        lastLoginAt: true,
        memberships: {
          where: { status: { not: 'REMOVED' } },
          select: {
            workspace: { select: { id: true, name: true, type: true } }
          }
        }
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
  const usersList: PlatformUserRow[] = users.map((user) => {
    const personal = user.memberships.find((membership) => membership.workspace.type === 'PERSONAL') ?? null;
    const companies = user.memberships
      .filter((membership) => membership.workspace.type === 'COMPANY')
      .map((membership) => ({ id: membership.workspace.id, name: membership.workspace.name }));
    return {
      userId: user.id,
      name: user.name,
      email: user.email,
      isActive: user.isActive,
      emailVerified: Boolean(user.emailVerifiedAt),
      platformRoles: rolesByUser.get(user.id) ?? [],
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      personalWorkspaceId: personal?.workspace.id ?? null,
      personalWorkspaceName: personal?.workspace.name ?? null,
      companyWorkspaces: companies
    };
  });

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

  let deleteChecks: PlatformWorkspaceOverview['deleteChecks'];
  if (options.includeDeleteChecks) {
    const workspaceChecks: Record<string, PlatformWorkspaceDeleteBlocker[]> = {};
    for (const row of rows) {
      const check = await getWorkspaceDeleteCheck(row.workspaceId);
      workspaceChecks[row.workspaceId] = check.blockers;
    }
    const userChecks: Record<string, string[]> = {};
    const personalWorkspaces: Record<string, { id: string; name: string } | null> = {};
    for (const user of usersList) {
      const check = await getUserDeleteCheck(user.userId);
      userChecks[user.userId] = check.blockers;
      personalWorkspaces[user.userId] = check.personalWorkspaceId
        ? { id: check.personalWorkspaceId, name: check.personalWorkspaceName ?? '' }
        : null;
    }
    deleteChecks = { workspaces: workspaceChecks, users: userChecks, personalWorkspaces };
  }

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
    usersList,
    deleteChecks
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
  await requireCapability(actorUserId, 'MANAGE_STAFF');
  if (input.role !== 'SUPER_ADMIN' && input.role !== 'SUPPORT_ADMIN' && input.role !== 'MODERATOR') {
    throw new ValidationError('Platform role: Choose Super Admin, Support Admin or Moderator.', {
      role: 'Choose Super Admin, Support Admin or Moderator.'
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
  await requireCapability(actorUserId, 'MANAGE_STAFF');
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

async function requireCapability(actorUserId: string, capability: Parameters<typeof requirePlatformCapability>[1]): Promise<void> {
  await requirePlatformCapability(actorUserId, capability);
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
  await requireCapability(actorUserId, 'MANAGE_WORKSPACE_STATUS');
  if (input.status !== 'ACTIVE' && input.status !== 'SUSPENDED' && input.status !== 'CLOSED') {
    throw new ValidationError('Workspace status: Choose active, suspended or closed.', {
      status: 'Choose active, suspended or closed.'
    });
  }
  if (input.status === 'CLOSED') {
    await requireCapability(actorUserId, 'CLOSE_WORKSPACE');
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
  await requireCapability(actorUserId, 'MANAGE_USERS');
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
  await requireCapability(actorUserId, 'MANAGE_TRIAL');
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
  await requireCapability(actorUserId, 'MANAGE_TRIAL');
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
  await requireCapability(actorUserId, 'GRANT_FREE_ACCESS');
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

// ---------------------------------------------------------------------------
// Permanent delete (empty / test workspaces and accounts only)
// ---------------------------------------------------------------------------

const WORKSPACE_DELETE_TABLES: string[] = [
  'approval_submissions',
  'approval_requests',
  'audit_logs',
  'billing_accounts',
  'buyer_categories',
  'buyer_contacts',
  'costing_lines',
  'commercial_invoice_lines',
  'payment_receipts',
  'commercial_invoices',
  'fabric_deliveries',
  'lab_dip_rounds',
  'lab_dips',
  'quality_defects',
  'quality_inspections',
  'fabric_bookings',
  'follow_up_entries',
  'order_breakdowns',
  'order_revisions',
  'production_daily_reports',
  'production_plan_lines',
  'production_plans',
  'sample_revisions',
  'samples',
  'shipment_allocations',
  'tna_activity_changes',
  'tna_activities',
  'tna_plans',
  'trim_deliveries',
  'trim_bookings',
  'production_orders',
  'shipment_exceptions',
  'shipments',
  'orders',
  'quotation_versions',
  'costing_versions',
  'costing_sheets',
  'factory_quotation_versions',
  'factory_quotations',
  'inquiry_rfqs',
  'quotation_negotiations',
  'quotations',
  'inquiries',
  'styles',
  'buyers',
  'checkout_sessions',
  'communication_links',
  'communications',
  'costing_template_lines',
  'costing_templates',
  'invitation_roles',
  'workspace_invitations',
  'license_seats',
  'membership_roles',
  'workspace_memberships',
  'departments',
  'document_links',
  'document_versions',
  'documents',
  'factory_contacts',
  'factories',
  'invoice_lines',
  'payments',
  'invoices',
  'manual_transfers',
  'notification_deliveries',
  'notification_digests',
  'notification_preferences',
  'notifications',
  'number_sequences',
  'tna_template_lines',
  'tna_templates',
  'product_categories',
  'reminder_rules',
  'role_permissions',
  'roles',
  'subscription_events',
  'subscriptions',
  'supplier_contacts',
  'suppliers',
  'support_access_grants',
  'timeline_events',
  'workspace_storage_usage'
];

/**
 * Tables that must be empty before a workspace can be permanently deleted.
 * These are the business records; an empty workspace still has its seed
 * configuration (roles, categories, templates, reminder rules, number
 * sequences) which is removed by deleteWorkspacePermanently.
 */
const WORKSPACE_PROTECTED_TABLES: Array<{ table: string; label: string }> = [
  { table: 'orders', label: 'orders' },
  { table: 'inquiries', label: 'inquiries' },
  { table: 'quotations', label: 'quotations' },
  { table: 'costing_sheets', label: 'costing sheets' },
  { table: 'buyers', label: 'buyers' },
  { table: 'factories', label: 'factories' },
  { table: 'suppliers', label: 'suppliers' },
  { table: 'communications', label: 'communications' },
  { table: 'shipments', label: 'shipments' },
  { table: 'shipment_exceptions', label: 'shipment exceptions' },
  { table: 'commercial_invoices', label: 'commercial invoices' },
  { table: 'payment_receipts', label: 'payment receipts' },
  { table: 'production_orders', label: 'production orders' },
  { table: 'production_plans', label: 'production plans' },
  { table: 'production_daily_reports', label: 'production daily reports' },
  { table: 'quality_inspections', label: 'quality inspections' },
  { table: 'quality_defects', label: 'quality defects' },
  { table: 'approval_requests', label: 'approval requests' },
  { table: 'approval_submissions', label: 'approval submissions' },
  { table: 'samples', label: 'samples' },
  { table: 'lab_dips', label: 'lab dips' },
  { table: 'lab_dip_rounds', label: 'lab dip rounds' },
  { table: 'fabric_bookings', label: 'fabric bookings' },
  { table: 'fabric_deliveries', label: 'fabric deliveries' },
  { table: 'trim_bookings', label: 'trim bookings' },
  { table: 'trim_deliveries', label: 'trim deliveries' },
  { table: 'tna_plans', label: 'T&A plans' },
  { table: 'follow_up_entries', label: 'follow-up entries' },
  { table: 'tna_activity_changes', label: 'T&A activity changes' },
  { table: 'documents', label: 'documents' },
  { table: 'invoices', label: 'billing invoices' }
];

export type PlatformWorkspaceDeleteBlocker = {
  table: string;
  label: string;
  count: number;
};

export type PlatformWorkspaceDeleteCheck = {
  workspaceId: string;
  workspaceName: string;
  type: 'COMPANY' | 'PERSONAL';
  canDelete: boolean;
  blockers: PlatformWorkspaceDeleteBlocker[];
  memberCount: number;
};

export async function getWorkspaceDeleteCheck(workspaceId: string): Promise<PlatformWorkspaceDeleteCheck> {
  if (!workspaceId) {
    throw new NotFoundError('The workspace could not be found.');
  }
  const system = getSystemPrisma();
  const workspace = await system.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, type: true }
  });
  if (!workspace) {
    throw new NotFoundError('The workspace could not be found.');
  }
  // One D1 round trip per chunk: count every protected table with a batch of
  // single-table statements. A single UNION ALL across all tables is rejected by
  // SQLite ("too many terms in compound SELECT" above 500 compound terms, and
  // D1 rejects it far earlier), which used to crash the platform page.
  // Table names come from the hard-coded list above, never from user input.
  const results = await runSqlBatch(
    system,
    WORKSPACE_PROTECTED_TABLES.map(({ table }) => ({
      key: table,
      sql: 'SELECT COUNT(*) AS "count" FROM "' + table + '" WHERE workspace_id = ?',
      params: [workspaceId]
    }))
  );
  const countsByTable = new Map<string, number>();
  for (const { table } of WORKSPACE_PROTECTED_TABLES) {
    countsByTable.set(table, asNumber(results[table]?.[0]?.count));
  }
  const blockers: PlatformWorkspaceDeleteBlocker[] = [];
  for (const { table, label } of WORKSPACE_PROTECTED_TABLES) {
    const count = countsByTable.get(table) ?? 0;
    if (count > 0) blockers.push({ table, label, count });
  }
  const memberCount = await system.workspaceMembership.count({
    where: { workspaceId, status: { not: 'REMOVED' } }
  });
  return {
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    type: workspace.type,
    canDelete: blockers.length === 0,
    blockers,
    memberCount
  };
}

export type PlatformWorkspaceDeleteResult = {
  workspaceId: string;
  workspaceName: string;
  deleted: boolean;
  deletedRows: number;
  deletedTables: number;
};

/**
 * Permanently deletes a workspace and every workspace-owned row, including the
 * seed configuration. Only empty workspaces (no business records) can be
 * deleted; callers should check getWorkspaceDeleteCheck first. The deletion is
 * recorded in the platform audit log (without a workspaceId, because the row is
 * removed) and the workspace's audit entries are detached first.
 */
export async function deleteWorkspacePermanently(
  actorUserId: string,
  workspaceId: string,
  now: Date = new Date()
): Promise<PlatformWorkspaceDeleteResult> {
  await requireCapability(actorUserId, 'DELETE');
  if (!workspaceId) {
    throw new NotFoundError('The workspace could not be found.');
  }
  const system = getSystemPrisma();
  const workspace = await system.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, type: true, status: true }
  });
  if (!workspace) {
    throw new NotFoundError('The workspace could not be found.');
  }
  const check = await getWorkspaceDeleteCheck(workspaceId);
  if (!check.canDelete) {
    const total = check.blockers.reduce((sum, item) => sum + item.count, 0);
    const summary = check.blockers
      .map((item) => item.label + ' (' + item.count + ')')
      .join(', ');
    throw new ConflictError(
      'This workspace still has ' + total + ' business record' + (total === 1 ? '' : 's') + ' and cannot be deleted: ' + summary + '. Close it instead to keep the data.',
      'WORKSPACE_NOT_EMPTY'
    );
  }
  const members = await system.workspaceMembership.findMany({
    where: { workspaceId },
    select: { userId: true }
  });
  const userIds = Array.from(new Set(members.map((member) => member.userId)));
  const result = await withSystemTransaction(async (tx) => {
    await writeAudit(tx, {
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'platform.workspace_deleted',
      entityType: 'WORKSPACE',
      entityId: workspaceId,
      beforeData: { name: workspace.name, type: workspace.type, status: workspace.status },
      afterData: { deleted: true, deletedAt: now.toISOString() }
    });
    // Detach the workspace's audit rows before the workspace row is removed;
    // they stay in the log with workspace_id NULL.
    await tx.auditLog.updateMany({ where: { workspaceId }, data: { workspaceId: null } });
    let deletedRows = 0;
    let deletedTables = 0;
    for (const table of WORKSPACE_DELETE_TABLES) {
      const deleted = await tx.$executeRawUnsafe(
        'DELETE FROM "' + table + '" WHERE workspace_id = ?',
        workspaceId
      );
      if (deleted > 0) {
        deletedRows += Number(deleted);
        deletedTables += 1;
      }
    }
    await tx.workspace.delete({ where: { id: workspaceId } });
    return { deletedRows, deletedTables };
  });
  for (const userId of userIds) {
    await revokeAllSessionsForUser(system, userId);
  }
  return {
    workspaceId,
    workspaceName: workspace.name,
    deleted: true,
    deletedRows: result.deletedRows,
    deletedTables: result.deletedTables
  };
}

// ---------------------------------------------------------------------------
// User account delete (deactivated accounts with no company workspaces only)
// ---------------------------------------------------------------------------

export type PlatformUserDeleteCheck = {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  canDelete: boolean;
  blockers: string[];
  personalWorkspaceId: string | null;
  personalWorkspaceName: string | null;
};

export async function getUserDeleteCheck(userId: string): Promise<PlatformUserDeleteCheck> {
  if (!userId) {
    throw new NotFoundError('The user account could not be found.');
  }
  const system = getSystemPrisma();
  const user = await system.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
      memberships: {
        where: { status: { not: 'REMOVED' } },
        select: {
          status: true,
          workspace: { select: { id: true, name: true, type: true, ownerUserId: true, createdBy: true } }
        }
      }
    }
  });
  if (!user) {
    throw new NotFoundError('The user account could not be found.');
  }
  const blockers: string[] = [];
  if (user.isActive) blockers.push('Deactivate the account first.');
  const personalMembership = user.memberships.find((membership) => membership.workspace.type === 'PERSONAL') ?? null;
  const personal =
    personalMembership?.workspace ??
    (await system.workspace.findFirst({
      where: { type: 'PERSONAL', ownerUserId: user.id },
      select: { id: true, name: true, type: true, ownerUserId: true, createdBy: true }
    }));
  let personalWorkspaceId: string | null = null;
  let personalWorkspaceName: string | null = null;
  if (personal) {
    personalWorkspaceId = personal.id;
    personalWorkspaceName = personal.name;
    const check = await getWorkspaceDeleteCheck(personal.id);
    if (!check.canDelete) blockers.push('The personal workspace has business records.');
    const ownedByOther = personal.ownerUserId && personal.ownerUserId !== user.id;
    if (ownedByOther) blockers.push('The personal workspace is owned by another account.');
  }
  const companyWorkspaces = user.memberships.filter((membership) => membership.workspace.type === 'COMPANY');
  if (companyWorkspaces.length > 0) {
    const names = companyWorkspaces.map((membership) => membership.workspace.name).join(', ');
    blockers.push('The account is a member of company workspace(s): ' + names + '. Remove it from those workspaces first.');
  }
  const platformRoles = await system.platformRoleAssignment.count({
    where: { userId, isActive: true, revokedAt: null }
  });
  if (platformRoles > 0) blockers.push('Revoke the platform staff role first.');
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    isActive: user.isActive,
    canDelete: blockers.length === 0,
    blockers,
    personalWorkspaceId,
    personalWorkspaceName
  };
}

export async function deleteUserPermanently(
  actorUserId: string,
  userId: string,
  now: Date = new Date()
): Promise<{ userId: string; name: string; email: string; deleted: boolean; workspaceDeleted: boolean }> {
  await requireCapability(actorUserId, 'DELETE');
  if (!userId) {
    throw new NotFoundError('The user account could not be found.');
  }
  if (userId === actorUserId) {
    throw new ConflictError('You cannot delete your own account.', 'SELF_DELETE');
  }
  const system = getSystemPrisma();
  const check = await getUserDeleteCheck(userId);
  if (!check.canDelete) {
    throw new ConflictError(
      'This account cannot be deleted yet: ' + check.blockers.join(' '),
      'USER_NOT_DELETABLE'
    );
  }
  let workspaceDeleted = false;
  if (check.personalWorkspaceId) {
    await deleteWorkspacePermanently(actorUserId, check.personalWorkspaceId, now);
    workspaceDeleted = true;
  }
  await system.$transaction(async (tx) => {
    await writeAudit(tx, {
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'platform.user_deleted',
      entityType: 'USER',
      entityId: userId,
      beforeData: { name: check.name, email: check.email, personalWorkspaceId: check.personalWorkspaceId },
      afterData: { deleted: true, deletedAt: now.toISOString() }
    });
    // The personal workspace (and its memberships) is already gone; any
    // removed memberships in company workspaces still reference the user with
    // ON DELETE RESTRICT, so clear them before removing the account.
    await tx.workspaceMembership.deleteMany({ where: { userId } });
    await tx.user.delete({ where: { id: userId } });
  });
  return { userId, name: check.name, email: check.email, deleted: true, workspaceDeleted };
}

// ---------------------------------------------------------------------------
// Global platform activity log (searchable, paginated)
// ---------------------------------------------------------------------------

export type PlatformActivityInput = {
  search?: string | null;
  action?: string | null;
  workspaceId?: string | null;
  actorUserId?: string | null;
  from?: string | null;
  to?: string | null;
  page?: number | string | null;
  pageSize?: number | string | null;
};

export type PlatformActivityEntry = {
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
  beforeData: unknown;
  afterData: unknown;
  createdAt: Date;
};

export type PlatformActivityResult = {
  items: PlatformActivityEntry[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  action: string;
  workspaceId: string;
  actorUserId: string;
  from: string;
  to: string;
};

export type PlatformActivityFilterOptions = {
  workspaces: Array<{ id: string; name: string; type: 'COMPANY' | 'PERSONAL' }>;
  actors: Array<{ id: string; name: string; email: string }>;
  actions: string[];
};

type PlatformActivityLogRow = {
  id: string;
  workspaceId: string | null;
  actorUserId: string | null;
  actorType: string;
  action: string;
  entityType: string;
  entityId: string | null;
  beforeData: unknown;
  afterData: unknown;
  createdAt: Date;
};

async function resolvePlatformActivityQuery(input: PlatformActivityInput) {
  const system = getSystemPrisma();
  const search = (input.search ?? '').trim().slice(0, 120);
  const action = (input.action ?? '').trim().slice(0, 120);
  const workspaceId = (input.workspaceId ?? '').trim();
  const actorUserId = (input.actorUserId ?? '').trim();
  const rawPage = Number(input.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(input.pageSize ?? 50);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.floor(rawPageSize), 1), 200) : 50;
  const from = (input.from ?? '').trim().slice(0, 10);
  const to = (input.to ?? '').trim().slice(0, 10);

  let actorIds: string[] = [];
  if (search) {
    const actors = await system.user.findMany({
      where: {
        OR: [{ name: { contains: search } }, { email: { contains: search } }]
      },
      select: { id: true },
      take: 200
    });
    actorIds = actors.map((actor) => actor.id);
  }

  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  const createdAt: { gte?: Date; lte?: Date } = {};
  if (fromDate && !Number.isNaN(fromDate.getTime())) createdAt.gte = fromDate;
  if (toDate && !Number.isNaN(toDate.getTime())) createdAt.lte = new Date(toDate.getTime() + 86400000 - 1);

  const where: Prisma.AuditLogWhereInput = {
    ...(workspaceId ? { workspaceId } : {}),
    ...(actorUserId ? { actorUserId } : {}),
    ...(action ? { action: { contains: action } } : {}),
    ...(Object.keys(createdAt).length > 0 ? { createdAt } : {}),
    ...(search
      ? {
          OR: [
            { action: { contains: search } },
            { entityType: { contains: search } },
            ...(actorIds.length > 0 ? [{ actorUserId: { in: actorIds } }] : [])
          ]
        }
      : {})
  };

  return { where, search, action, workspaceId, actorUserId, from, to, page, pageSize };
}

async function hydratePlatformActivity(logs: PlatformActivityLogRow[]): Promise<PlatformActivityEntry[]> {
  const system = getSystemPrisma();
  const logActorIds = Array.from(
    new Set(logs.map((log) => log.actorUserId).filter((id): id is string => Boolean(id)))
  );
  const logWorkspaceIds = Array.from(
    new Set(logs.map((log) => log.workspaceId).filter((id): id is string => Boolean(id)))
  );
  const [actors, workspaces] = await Promise.all([
    logActorIds.length
      ? system.user.findMany({ where: { id: { in: logActorIds } }, select: { id: true, name: true, email: true } })
      : Promise.resolve([]),
    logWorkspaceIds.length
      ? system.workspace.findMany({ where: { id: { in: logWorkspaceIds } }, select: { id: true, name: true } })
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
      beforeData: log.beforeData as unknown,
      afterData: log.afterData as unknown,
      createdAt: log.createdAt
    };
  });
}

export async function listPlatformActivity(
  input: PlatformActivityInput = {}
): Promise<PlatformActivityResult> {
  const system = getSystemPrisma();
  const resolved = await resolvePlatformActivityQuery(input);
  const total = await system.auditLog.count({ where: resolved.where });
  const maxPage = Math.max(1, Math.ceil(total / resolved.pageSize));
  const effectivePage = Math.min(resolved.page, maxPage);
  const logs = await system.auditLog.findMany({
    where: resolved.where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (effectivePage - 1) * resolved.pageSize,
    take: resolved.pageSize
  });
  return {
    items: await hydratePlatformActivity(logs),
    total,
    page: effectivePage,
    pageSize: resolved.pageSize,
    search: resolved.search,
    action: resolved.action,
    workspaceId: resolved.workspaceId,
    actorUserId: resolved.actorUserId,
    from: resolved.from,
    to: resolved.to
  };
}

/**
 * Returns every matching activity row (up to the limit) for CSV export. The
 * same filters as listPlatformActivity apply.
 */
export async function exportPlatformActivity(
  input: PlatformActivityInput = {},
  limit = 5000
): Promise<PlatformActivityEntry[]> {
  const system = getSystemPrisma();
  const resolved = await resolvePlatformActivityQuery(input);
  const logs = await system.auditLog.findMany({
    where: resolved.where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: Math.min(Math.max(Math.floor(limit), 1), 20000)
  });
  return hydratePlatformActivity(logs);
}

export async function getPlatformActivityFilterOptions(): Promise<PlatformActivityFilterOptions> {
  const system = getSystemPrisma();
  const [workspaces, actorRows, actionRows] = await Promise.all([
    system.workspace.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, type: true }
    }),
    system.auditLog.findMany({
      where: { actorUserId: { not: null } },
      select: { actorUserId: true },
      distinct: ['actorUserId']
    }),
    system.auditLog.findMany({
      select: { action: true },
      distinct: ['action'],
      orderBy: { action: 'asc' }
    })
  ]);
  const actorIds = actorRows.map((row) => row.actorUserId).filter((id): id is string => Boolean(id));
  const actors = actorIds.length
    ? await system.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true, email: true },
        orderBy: [{ name: 'asc' }, { email: 'asc' }]
      })
    : [];
  return {
    workspaces: workspaces.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      type: workspace.type
    })),
    actors,
    actions: actionRows.map((row) => row.action)
  };
}

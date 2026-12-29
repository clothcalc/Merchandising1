import type { MembershipStatus, OperatingMode, WorkspaceStatus, WorkspaceType } from 'gmms-prisma-sqlite';
import { cache } from 'react';
import { getSystemPrisma } from '../prisma';
import {
  getCachedEntitlementSnapshot,
  getEntitlementSnapshot,
  type EntitlementSnapshot
} from '../subscriptions/entitlements';
import { AppError, NotFoundError, PermissionError, SubscriptionAccessError } from '../errors';

export type WorkspaceAccess = {
  userId: string;
  membershipId: string;
  membershipStatus: MembershipStatus;
  workspace: {
    id: string;
    name: string;
    legalName: string | null;
    type: WorkspaceType;
    mode: OperatingMode;
    status: WorkspaceStatus;
    slug: string;
    baseCurrency: string;
    timezone: string;
    billingEmail: string | null;
  };
  user: {
    id: string;
    email: string;
    name: string;
    phone: string | null;
  };
  roles: { id: string; key: string; name: string }[];
  permissions: Set<string>;
  isWorkspaceOwner: boolean;
  entitlement: EntitlementSnapshot;
};

export type AccessRequirement = {
  permission?: string;
  feature?: string;
  mode?: 'read' | 'write' | 'invite' | 'newOrder' | 'automation';
};

const MODE_FIELD: Record<NonNullable<AccessRequirement['mode']>, 'read' | 'writes' | 'invites' | 'newOrders' | 'automation'> = {
  read: 'read',
  write: 'writes',
  invite: 'invites',
  newOrder: 'newOrders',
  automation: 'automation'
};

type AccessWorkspaceJson = {
  id: string;
  name: string;
  legalName: string | null;
  type: WorkspaceType;
  mode: OperatingMode;
  status: WorkspaceStatus;
  slug: string;
  baseCurrency: string;
  timezone: string;
  billingEmail: string | null;
};

type AccessUserJson = { id: string; email: string; name: string; phone: string | null };

type AccessRowJson = {
  membershipId: string;
  membershipStatus: MembershipStatus;
  workspace: AccessWorkspaceJson;
  user: AccessUserJson;
  roles: { id: string; key: string; name: string }[];
  permissions: string[];
};

/**
 * Per-render cache for the workspace access check.
 *
 * The workspace layout and the page inside it both call this for the same
 * workspace, so `cache` collapses them into a single lookup per server render.
 * The membership, its roles, the role permissions, the user and the workspace
 * are all read by one statement, and the entitlement snapshot runs alongside it
 * rather than after it. Previously this path cost a dozen round trips, which is
 * why switching between pages felt slow.
 */
export const getWorkspaceAccess = cache(
  async (userId: string, workspaceId: string): Promise<WorkspaceAccess | null> => {
    const prisma = getSystemPrisma();
    const [membership, entitlement] = await Promise.all([
      prisma.workspaceMembership.findFirst({
        where: { workspaceId, userId, status: 'ACTIVE' },
        select: {
          id: true,
          status: true,
          workspace: {
            select: {
              id: true,
              name: true,
              legalName: true,
              type: true,
              mode: true,
              status: true,
              slug: true,
              baseCurrency: true,
              timezone: true,
              billingEmail: true
            }
          },
          user: { select: { id: true, email: true, name: true, phone: true } },
          membershipRoles: {
            select: {
              createdAt: true,
              role: { select: { id: true, key: true, name: true } }
            }
          }
        }
      }),
      getCachedEntitlementSnapshot(prisma, workspaceId)
    ]);

    if (!membership) return null;

    const membershipRoles = [...membership.membershipRoles].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.role.name.localeCompare(b.role.name)
    );
    const roles = membershipRoles.map((item) => item.role);
    const roleIds = [...new Set(roles.map((role) => role.id))];
    const permissionRows =
      roleIds.length > 0
        ? await prisma.rolePermission.findMany({
            where: { roleId: { in: roleIds }, workspaceId },
            select: { permissionKey: true },
            distinct: ['permissionKey']
          })
        : [];
    const permissions = permissionRows.map((row) => row.permissionKey);

    return {
      userId,
      membershipId: membership.id,
      membershipStatus: membership.status,
      workspace: membership.workspace,
      user: membership.user,
      roles,
      permissions: new Set(permissions),
      isWorkspaceOwner: roles.some((role) => role.key === 'owner' || role.key === 'individual_owner'),
      entitlement
    };
  }
);

export function canAccess(access: WorkspaceAccess, requirement: AccessRequirement): boolean {
  if (requirement.permission && !access.permissions.has(requirement.permission)) return false;
  if (requirement.feature && !access.entitlement.features[requirement.feature]?.enabled) return false;
  if (requirement.mode && !access.entitlement.access[MODE_FIELD[requirement.mode]]) return false;
  return true;
}

export function assertAccess(access: WorkspaceAccess, requirement: AccessRequirement): void {
  if (requirement.permission && !access.permissions.has(requirement.permission)) {
    throw new PermissionError('You do not have permission to perform this action.');
  }
  if (requirement.feature && !access.entitlement.features[requirement.feature]?.enabled) {
    throw new SubscriptionAccessError(
      'The ' + requirement.feature + ' feature is not enabled on this workspace plan.',
      'FEATURE_NOT_ENABLED'
    );
  }
  if (requirement.mode && !access.entitlement.access[MODE_FIELD[requirement.mode]]) {
    const labels: Record<string, string> = {
      read: 'reading workspace data',
      write: 'changing workspace data',
      invite: 'inviting team members',
      newOrder: 'creating new orders',
      automation: 'running automation'
    };
    const status = access.entitlement.access.subscriptionStatus;
    const workspaceStatus = access.entitlement.access.workspaceStatus;
    throw new SubscriptionAccessError(
      'This workspace is not currently allowed to perform this action (' + labels[requirement.mode] + '). Subscription: ' + status + '; workspace: ' + workspaceStatus + '.',
      'SUBSCRIPTION_ACCESS'
    );
  }
}

export async function requireWorkspaceAccess(
  userId: string,
  workspaceId: string,
  requirement: AccessRequirement = {}
): Promise<WorkspaceAccess> {
  const access = await getWorkspaceAccess(userId, workspaceId);
  if (!access) {
    throw new NotFoundError('You do not have access to this workspace.');
  }
  assertAccess(access, requirement);
  return access;
}

export async function requireWorkspaceMember(userId: string, workspaceId: string): Promise<WorkspaceAccess> {
  const access = await getWorkspaceAccess(userId, workspaceId);
  if (!access) {
    throw new NotFoundError('You do not have access to this workspace.');
  }
  return access;
}

export type UserWorkspaceSummary = {
  workspaceId: string;
  workspaceName: string;
  type: WorkspaceType;
  mode: OperatingMode;
  status: WorkspaceStatus;
  membershipId: string;
  roleNames: string[];
  timezone: string;
};

export async function getUserWorkspaces(userId: string): Promise<UserWorkspaceSummary[]> {
  const memberships = await getSystemPrisma().workspaceMembership.findMany({
    where: { userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    include: {
      workspace: true,
      membershipRoles: { include: { role: true } }
    }
  });
  return memberships.map((membership) => ({
    workspaceId: membership.workspace.id,
    workspaceName: membership.workspace.name,
    type: membership.workspace.type,
    mode: membership.workspace.mode,
    status: membership.workspace.status,
    membershipId: membership.id,
    roleNames: membership.membershipRoles.map((membershipRole) => membershipRole.role.name),
    timezone: membership.workspace.timezone
  }));
}

export function assertFeature(access: WorkspaceAccess, featureKey: string): void {
  if (!access.entitlement.features[featureKey]?.enabled) {
    throw new SubscriptionAccessError(
      'The ' + featureKey + ' feature is not enabled on this workspace plan.',
      'FEATURE_NOT_ENABLED'
    );
  }
}

export function assertWorkspaceOwner(access: WorkspaceAccess): void {
  if (!access.isWorkspaceOwner) {
    throw new AppError('OWNER_ROLE_REQUIRED', 'Only a workspace owner can perform this action.', { httpStatus: 403 });
  }
}

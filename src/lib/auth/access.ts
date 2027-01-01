import type { MembershipStatus, OperatingMode, WorkspaceStatus, WorkspaceType } from 'gmms-prisma-sqlite';
import { cache } from 'react';
import { getSystemPrisma } from '../prisma';
import { asText } from '../db/sql-batch';
import type { EntitlementSnapshot } from '../subscriptions/entitlements';
import { AppError, NotFoundError, PermissionError, SubscriptionAccessError } from '../errors';
import { loadWorkspaceAccess } from './access-reads';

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
 * The membership, roles, permissions and entitlement snapshot are loaded
 * together by one batched query (see access-reads.ts).
 */
export const getWorkspaceAccess = cache(
  async (userId: string, workspaceId: string): Promise<WorkspaceAccess | null> => {
    return loadWorkspaceAccess(userId, workspaceId, new Date());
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
  // One statement returns every active membership with its role names,
  // replacing the membership + workspace + roles relation queries.
  const rows = (await getSystemPrisma().$queryRawUnsafe(
    'SELECT m.id AS "membershipId", w.id AS "workspaceId", w.name AS "workspaceName", w.type AS "workspaceType", w.mode AS "workspaceMode", w.status AS "workspaceStatus", w.timezone AS "workspaceTimezone", r.name AS "roleName" ' +
      'FROM workspace_memberships m JOIN workspaces w ON w.id = m.workspace_id ' +
      'LEFT JOIN membership_roles mr ON mr.membership_id = m.id LEFT JOIN roles r ON r.id = mr.role_id ' +
      "WHERE m.user_id = ? AND m.status = 'ACTIVE' AND w.status <> 'CLOSED' ORDER BY m.created_at ASC, mr.created_at ASC",
    userId
  )) as Array<Record<string, unknown>>;
  const byMembership = new Map<string, UserWorkspaceSummary>();
  for (const row of rows) {
    const membershipId = asText(row.membershipId);
    let summary = byMembership.get(membershipId);
    if (!summary) {
      summary = {
        workspaceId: asText(row.workspaceId),
        workspaceName: asText(row.workspaceName),
        type: asText(row.workspaceType) as WorkspaceType,
        mode: asText(row.workspaceMode) as OperatingMode,
        status: asText(row.workspaceStatus) as WorkspaceStatus,
        membershipId,
        roleNames: [],
        timezone: asText(row.workspaceTimezone)
      };
      byMembership.set(membershipId, summary);
    }
    if (row.roleName !== null && row.roleName !== undefined) {
      summary.roleNames.push(asText(row.roleName));
    }
  }
  return Array.from(byMembership.values());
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

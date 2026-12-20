import type { Prisma } from '@prisma/client';
import type { WorkspaceAccess } from '../auth/access';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { isUuid } from '../validation';

export type Tx = Prisma.TransactionClient;

export function requireUuid(value: string | null | undefined, message = 'The requested record could not be found.'): asserts value is string {
  if (!isUuid(value)) {
    throw new NotFoundError(message);
  }
}

export type RoleWithPermissions = Prisma.RoleGetPayload<{
  include: { rolePermissions: true };
}>;

export function collectPermissionKeys(
  roles: Array<{ rolePermissions: Array<{ permissionKey: string }> }>
): Set<string> {
  const keys = new Set<string>();
  for (const role of roles) {
    for (const permission of role.rolePermissions) keys.add(permission.permissionKey);
  }
  return keys;
}

export function assertCanGrantPermissions(access: WorkspaceAccess, keys: Iterable<string>): void {
  for (const key of keys) {
    if (!access.permissions.has(key)) {
      throw new PermissionError('You cannot grant a permission that you do not hold (' + key + ').');
    }
  }
}

export function assertCanManagePermissions(access: WorkspaceAccess, keys: Iterable<string>): void {
  for (const key of keys) {
    if (!access.permissions.has(key)) {
      throw new PermissionError('You cannot manage a member or role with permissions that you do not hold.');
    }
  }
}

export async function lockWorkspace(tx: Tx, workspaceId: string): Promise<void> {
  const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
    'SELECT "id" FROM "workspaces" WHERE "id" = $1::uuid FOR UPDATE',
    workspaceId
  );
  if (rows.length === 0) {
    throw new NotFoundError('The workspace is not available.');
  }
}

export async function loadAssignableRoles(
  tx: Tx,
  workspaceId: string,
  roleIds: string[]
): Promise<RoleWithPermissions[]> {
  if (!Array.isArray(roleIds)) {
    throw new ValidationError('Select at least one role.', { roleIds: 'Select at least one role.' });
  }
  const uniqueIds = [...new Set(roleIds.filter((id) => typeof id === 'string' && id.length > 0))];
  if (uniqueIds.length === 0) {
    throw new ValidationError('Select at least one role.', { roleIds: 'Select at least one role.' });
  }
  for (const id of uniqueIds) {
    if (!isUuid(id)) {
      throw new ValidationError('One or more selected roles are not valid.', { roleIds: 'Choose valid, active roles.' });
    }
  }
  const roles = await tx.role.findMany({
    where: { workspaceId, id: { in: uniqueIds }, archivedAt: null },
    include: { rolePermissions: true }
  });
  if (roles.length !== uniqueIds.length) {
    throw new ValidationError('One or more selected roles are not available in this workspace.', {
      roleIds: 'Choose valid, active roles.'
    });
  }
  return roles;
}

export async function getMemberRolePermissions(
  tx: Tx,
  workspaceId: string,
  membershipId: string
): Promise<{ keys: Set<string>; roleKeys: string[]; roles: Array<{ id: string; key: string; name: string }> }> {
  const membership = await tx.workspaceMembership.findFirst({
    where: { id: membershipId, workspaceId },
    include: {
      membershipRoles: { include: { role: { include: { rolePermissions: true } } } }
    }
  });
  if (!membership) {
    throw new NotFoundError('The team member could not be found in this workspace.');
  }
  const roles = membership.membershipRoles.map((membershipRole) => ({
    id: membershipRole.role.id,
    key: membershipRole.role.key,
    name: membershipRole.role.name
  }));
  const keys = collectPermissionKeys(
    membership.membershipRoles.map((membershipRole) => membershipRole.role)
  );
  return { keys, roleKeys: roles.map((role) => role.key), roles };
}

export async function countActiveOwners(tx: Tx, workspaceId: string): Promise<number> {
  return tx.workspaceMembership.count({
    where: {
      workspaceId,
      status: 'ACTIVE',
      membershipRoles: {
        some: { role: { key: 'owner', workspaceId } }
      }
    }
  });
}

export async function loadLatestSubscription(tx: Tx, workspaceId: string) {
  const subscription = await tx.subscription.findFirst({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
    include: { planVersion: true }
  });
  if (!subscription) {
    throw new NotFoundError('The workspace subscription could not be found.');
  }
  return subscription;
}

export function ensureCompanyWorkspace(access: WorkspaceAccess): void {
  if (access.workspace.type !== 'COMPANY') {
    throw new PermissionError('Team and seat management is available only in corporate workspaces.');
  }
}

export function ensureNotLastOwnerCondition(
  ownerCount: number,
  targetHasOwnerRole: boolean,
  nextHasOwnerRole: boolean,
  targetIsActive: boolean
): void {
  if (targetHasOwnerRole && targetIsActive && !nextHasOwnerRole && ownerCount <= 1) {
    throw new ConflictError(
      'A workspace must keep at least one active Owner. Assign the Owner role to another active member first.',
      'LAST_OWNER'
    );
  }
}
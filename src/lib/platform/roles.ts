import type { PlatformRole } from 'gmms-prisma-sqlite';
import { getSystemPrisma } from '../prisma';
import { PermissionError } from '../errors';

export type { PlatformRole } from 'gmms-prisma-sqlite';
export const PLATFORM_STAFF_ROLES: PlatformRole[] = ['SUPER_ADMIN', 'SUPPORT_ADMIN', 'MODERATOR'];

export type PlatformCapability =
  | 'VIEW_WORKSPACES'
  | 'VIEW_ANALYTICS'
  | 'VIEW_ACTIVITY'
  | 'MANAGE_TRIAL'
  | 'MANAGE_WORKSPACE_STATUS'
  | 'GRANT_FREE_ACCESS'
  | 'CLOSE_WORKSPACE'
  | 'MANAGE_USERS'
  | 'DELETE'
  | 'MANAGE_STAFF';

/**
 * What each platform role may do.
 *
 * SUPER_ADMIN    - everything, including free access, closures, deletions and staff.
 * MODERATOR      - day-to-day operations: trials and suspend/reactivate only.
 * SUPPORT_ADMIN  - view-only: workspaces, analytics, activity. No changes.
 */
export const PLATFORM_ROLE_CAPABILITIES: Record<PlatformRole, PlatformCapability[]> = {
  SUPER_ADMIN: [
    'VIEW_WORKSPACES',
    'VIEW_ANALYTICS',
    'VIEW_ACTIVITY',
    'MANAGE_TRIAL',
    'MANAGE_WORKSPACE_STATUS',
    'GRANT_FREE_ACCESS',
    'CLOSE_WORKSPACE',
    'MANAGE_USERS',
    'DELETE',
    'MANAGE_STAFF'
  ],
  MODERATOR: [
    'VIEW_WORKSPACES',
    'VIEW_ANALYTICS',
    'VIEW_ACTIVITY',
    'MANAGE_TRIAL',
    'MANAGE_WORKSPACE_STATUS'
  ],
  SUPPORT_ADMIN: ['VIEW_WORKSPACES', 'VIEW_ANALYTICS', 'VIEW_ACTIVITY']
};

const ROLE_PRIORITY: Record<PlatformRole, number> = {
  SUPER_ADMIN: 3,
  MODERATOR: 2,
  SUPPORT_ADMIN: 1
};

export function roleHasCapability(role: PlatformRole, capability: PlatformCapability): boolean {
  return PLATFORM_ROLE_CAPABILITIES[role]?.includes(capability) ?? false;
}

export function capabilitiesForRole(role: PlatformRole): PlatformCapability[] {
  return PLATFORM_ROLE_CAPABILITIES[role] ?? [];
}

/**
 * Confirms the signed-in user holds one of the requested active platform roles.
 * When a user holds more than one assignment, the strongest role wins.
 */
export async function requirePlatformRole(actorUserId: string, roles: PlatformRole[]): Promise<PlatformRole> {
  if (!actorUserId) {
    throw new PermissionError('Only platform staff can perform this action.');
  }
  const assignments = await getSystemPrisma().platformRoleAssignment.findMany({
    where: { userId: actorUserId, isActive: true, revokedAt: null, role: { in: roles } },
    select: { role: true }
  });
  const role = assignments
    .map((assignment) => assignment.role)
    .sort((a, b) => (ROLE_PRIORITY[b] ?? 0) - (ROLE_PRIORITY[a] ?? 0))[0];
  if (!role) {
    throw new PermissionError('You do not have access to platform administration.');
  }
  return role;
}

/**
 * Confirms the signed-in user holds an active platform role that grants the
 * capability. Throws a PermissionError naming what is required otherwise.
 */
export async function requirePlatformCapability(
  actorUserId: string,
  capability: PlatformCapability
): Promise<PlatformRole> {
  if (!actorUserId) {
    throw new PermissionError('Only platform staff can perform this action.');
  }
  const assignments = await getSystemPrisma().platformRoleAssignment.findMany({
    where: { userId: actorUserId, isActive: true, revokedAt: null },
    select: { role: true }
  });
  const role = assignments
    .map((assignment) => assignment.role)
    .sort((a, b) => (ROLE_PRIORITY[b] ?? 0) - (ROLE_PRIORITY[a] ?? 0))
    .find((candidate) => roleHasCapability(candidate, capability));
  if (!role) {
    throw new PermissionError('Your platform role does not allow this action (' + capability + ').');
  }
  return role;
}

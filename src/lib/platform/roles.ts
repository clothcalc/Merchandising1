import type { PlatformRole } from 'gmms-prisma-sqlite';
import { getSystemPrisma } from '../prisma';
import { PermissionError } from '../errors';

export type { PlatformRole } from 'gmms-prisma-sqlite';
export const PLATFORM_STAFF_ROLES: PlatformRole[] = ['SUPER_ADMIN', 'SUPPORT_ADMIN'];

/**
 * Confirms the signed-in user holds one of the requested active platform roles.
 * SUPER_ADMIN always wins when a user holds both assignments.
 */
export async function requirePlatformRole(actorUserId: string, roles: PlatformRole[]): Promise<PlatformRole> {
  if (!actorUserId) {
    throw new PermissionError('Only platform staff can perform this action.');
  }
  const assignments = await getSystemPrisma().platformRoleAssignment.findMany({
    where: { userId: actorUserId, isActive: true, revokedAt: null, role: { in: roles } },
    select: { role: true }
  });
  const role =
    assignments.find((assignment) => assignment.role === 'SUPER_ADMIN')?.role ??
    assignments.find((assignment) => assignment.role === 'SUPPORT_ADMIN')?.role;
  if (!role) {
    throw new PermissionError('You do not have access to platform administration.');
  }
  return role;
}

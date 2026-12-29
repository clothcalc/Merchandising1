import type { Prisma } from 'gmms-prisma-sqlite';
import { getSystemPrisma, withTenant } from '../prisma';
import { requireWorkspaceAccess } from '../auth/access';
import { writeAudit } from '../audit';
import { revokeAllSessionsForUser } from '../auth/session';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import {
  assignAvailableSeatToMembership,
  releaseAssignedSeatForMembership
} from '../subscriptions/seats';
import {
  assertCanGrantPermissions,
  assertCanManagePermissions,
  collectPermissionKeys,
  countActiveOwners,
  ensureCompanyWorkspace,
  ensureNotLastOwnerCondition,
  loadAssignableRoles,
  loadLatestSubscription,
  lockWorkspace,
  requireUuid
} from './shared';

export type TeamMemberView = {
  id: string;
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
  employeeCode: string | null;
  joinedAt: Date | null;
  suspendedAt: Date | null;
  removedAt: Date | null;
  createdAt: Date;
  user: { id: string; name: string; email: string; isActive: boolean };
  roles: Array<{ id: string; key: string; name: string }>;
  department: { id: string; name: string } | null;
  seatId: string | null;
};

export type MemberActionOutcome = {
  status: 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
  seatReleased: boolean;
  seatAssigned: boolean;
  revokedSessions: number;
};

function cleanReason(reason?: string | null): string | null {
  const value = reason?.trim() ?? '';
  return value ? value.slice(0, 500) : null;
}

export async function listMembers(userId: string, workspaceId: string): Promise<TeamMemberView[]> {
  requireUuid(workspaceId);
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.read',
    feature: 'module.team',
    mode: 'read'
  });
  ensureCompanyWorkspace(access);
  return withTenant(workspaceId, userId, async (tx) => {
    const memberships = await tx.workspaceMembership.findMany({
      where: { workspaceId },
      include: {
        user: { select: { id: true, name: true, email: true, isActive: true } },
        primaryDepartment: { select: { id: true, name: true } },
        membershipRoles: { include: { role: { select: { id: true, key: true, name: true } } } },
        assignedSeats: { where: { workspaceId }, select: { id: true, status: true } }
      }
    });
    const order: Record<string, number> = { ACTIVE: 0, SUSPENDED: 1, INVITED: 2, REMOVED: 3 };
    return memberships
      .map((membership) => ({
        id: membership.id,
        status: membership.status,
        employeeCode: membership.employeeCode,
        joinedAt: membership.joinedAt,
        suspendedAt: membership.suspendedAt,
        removedAt: membership.removedAt,
        createdAt: membership.createdAt,
        user: membership.user,
        roles: membership.membershipRoles.map((membershipRole) => membershipRole.role),
        department: membership.primaryDepartment,
        seatId: membership.assignedSeats[0]?.id ?? null
      }))
      .sort((a, b) => {
        const byStatus = (order[a.status] ?? 9) - (order[b.status] ?? 9);
        if (byStatus !== 0) return byStatus;
        return a.user.name.localeCompare(b.user.name);
      });
  });
}

async function loadMembershipForAdmin(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  membershipId: string
) {
  return tx.workspaceMembership.findFirst({
    where: { id: membershipId, workspaceId },
    include: {
      user: true,
      membershipRoles: { include: { role: { include: { rolePermissions: true } } } },
      assignedSeats: { where: { workspaceId }, select: { id: true, status: true, subscriptionId: true } }
    }
  });
}

export async function changeMemberRoles(
  userId: string,
  workspaceId: string,
  membershipId: string,
  roleIds: string[]
): Promise<{ id: string; roleIds: string[] }> {
  requireUuid(workspaceId);
  requireUuid(membershipId, 'The team member could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  return withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const membership = await loadMembershipForAdmin(tx, workspaceId, membershipId);
    if (!membership) throw new NotFoundError('The team member could not be found in this workspace.');
    if (membership.status === 'REMOVED' || membership.status === 'INVITED') {
      throw new ConflictError('This membership is not active. Re-invite the person instead.', 'MEMBER_NOT_ELIGIBLE');
    }
    const currentRoleKeys = membership.membershipRoles.map((membershipRole) => membershipRole.role.key);
    const currentPermissionKeys = collectPermissionKeys(
      membership.membershipRoles.map((membershipRole) => membershipRole.role)
    );
    assertCanManagePermissions(access, currentPermissionKeys);
    const targetRoles = await loadAssignableRoles(tx, workspaceId, roleIds);
    assertCanGrantPermissions(access, collectPermissionKeys(targetRoles));
    const nextRoleIds = targetRoles.map((role) => role.id);
    const nextRoleKeys = targetRoles.map((role) => role.key);
    const targetHasOwner = currentRoleKeys.includes('owner');
    const nextHasOwner = nextRoleKeys.includes('owner');
    if (targetHasOwner && membership.status === 'ACTIVE' && !nextHasOwner) {
      const ownerCount = await countActiveOwners(tx, workspaceId);
      ensureNotLastOwnerCondition(ownerCount, true, false, true);
    }
    await tx.membershipRole.deleteMany({ where: { membershipId, workspaceId } });
    await tx.membershipRole.createMany({
      data: nextRoleIds.map((roleId) => ({
        workspaceId,
        membershipId,
        roleId,
        createdBy: userId
      }))
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'team.member_roles_changed',
      entityType: 'WORKSPACE_MEMBERSHIP',
      entityId: membershipId,
      beforeData: { roleIds: membership.membershipRoles.map((membershipRole) => membershipRole.role.id), roleKeys: currentRoleKeys },
      afterData: { roleIds: nextRoleIds, roleKeys: nextRoleKeys }
    });
    return { id: membershipId, roleIds: nextRoleIds };
  });
}

export async function suspendMember(
  userId: string,
  workspaceId: string,
  membershipId: string,
  reason?: string | null
): Promise<MemberActionOutcome> {
  requireUuid(workspaceId);
  requireUuid(membershipId, 'The team member could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  const outcome = await withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const membership = await loadMembershipForAdmin(tx, workspaceId, membershipId);
    if (!membership) throw new NotFoundError('The team member could not be found in this workspace.');
    if (membership.status === 'SUSPENDED') {
      return {
        status: 'SUSPENDED' as const,
        seatReleased: false,
        seatAssigned: false,
        targetUserId: membership.userId
      };
    }
    if (membership.status !== 'ACTIVE') {
      throw new ConflictError('Only an active team member can be suspended.', 'MEMBER_NOT_ELIGIBLE');
    }
    const roleKeys = membership.membershipRoles.map((membershipRole) => membershipRole.role.key);
    const permissionKeys = collectPermissionKeys(
      membership.membershipRoles.map((membershipRole) => membershipRole.role)
    );
    assertCanManagePermissions(access, permissionKeys);
    if (roleKeys.includes('owner')) {
      const ownerCount = await countActiveOwners(tx, workspaceId);
      ensureNotLastOwnerCondition(ownerCount, true, false, true);
    }
    const now = new Date();
    await tx.workspaceMembership.update({
      where: { id: membershipId },
      data: { status: 'SUSPENDED', suspendedAt: now }
    });
    const releasedSeatId = await releaseAssignedSeatForMembership(tx, membershipId, workspaceId);
    if (releasedSeatId) {
      const subscription = await loadLatestSubscription(tx, workspaceId);
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          workspaceId,
          eventType: 'SEAT_RELEASED',
          effectiveAt: now,
          actorUserId: userId,
          reason: cleanReason(reason) ?? 'Member suspended',
          metadata: { seatId: releasedSeatId, membershipId }
        }
      });
    }
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'team.member_suspended',
      entityType: 'WORKSPACE_MEMBERSHIP',
      entityId: membershipId,
      beforeData: { status: membership.status, roleKeys, seatId: releasedSeatId },
      afterData: { status: 'SUSPENDED', reason: cleanReason(reason) }
    });
    return {
      status: 'SUSPENDED' as const,
      seatReleased: Boolean(releasedSeatId),
      seatAssigned: false,
      targetUserId: membership.userId
    };
  });
  // Sessions are stored outside the least-privilege tenant grants, so they are
  // revoked immediately after the membership change commits.
  const revokedSessions = await revokeAllSessionsForUser(getSystemPrisma(), outcome.targetUserId);
  return {
    status: outcome.status,
    seatReleased: outcome.seatReleased,
    seatAssigned: outcome.seatAssigned,
    revokedSessions
  };
}

export async function reactivateMember(
  userId: string,
  workspaceId: string,
  membershipId: string
): Promise<MemberActionOutcome> {
  requireUuid(workspaceId);
  requireUuid(membershipId, 'The team member could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'invite'
  });
  ensureCompanyWorkspace(access);
  return withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const membership = await loadMembershipForAdmin(tx, workspaceId, membershipId);
    if (!membership) throw new NotFoundError('The team member could not be found in this workspace.');
    if (membership.status !== 'SUSPENDED') {
      throw new ConflictError('Only a suspended team member can be reactivated. Re-invite removed members.', 'MEMBER_NOT_ELIGIBLE');
    }
    const permissionKeys = collectPermissionKeys(
      membership.membershipRoles.map((membershipRole) => membershipRole.role)
    );
    assertCanManagePermissions(access, permissionKeys);
    if (membership.membershipRoles.length === 0) {
      throw new ConflictError('This member has no role. Assign a role before reactivating the membership.', 'MEMBER_ROLE_REQUIRED');
    }
    const subscription = await loadLatestSubscription(tx, workspaceId);
    const now = new Date();
    const seatId = await assignAvailableSeatToMembership(tx, subscription.id, workspaceId, membershipId, userId);
    await tx.workspaceMembership.update({
      where: { id: membershipId },
      data: { status: 'ACTIVE', suspendedAt: null, joinedAt: membership.joinedAt ?? now }
    });
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        workspaceId,
        eventType: 'SEAT_ASSIGNED',
        effectiveAt: now,
        actorUserId: userId,
        reason: 'Suspended member reactivated',
        metadata: { seatId, membershipId }
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'team.member_reactivated',
      entityType: 'WORKSPACE_MEMBERSHIP',
      entityId: membershipId,
      beforeData: { status: membership.status },
      afterData: { status: 'ACTIVE', seatId }
    });
    return { status: 'ACTIVE', seatReleased: false, seatAssigned: true, revokedSessions: 0 };
  });
}

export async function removeMember(
  userId: string,
  workspaceId: string,
  membershipId: string,
  reason?: string | null
): Promise<MemberActionOutcome> {
  requireUuid(workspaceId);
  requireUuid(membershipId, 'The team member could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  const outcome = await withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const membership = await loadMembershipForAdmin(tx, workspaceId, membershipId);
    if (!membership) throw new NotFoundError('The team member could not be found in this workspace.');
    if (membership.status === 'REMOVED') {
      return {
        status: 'REMOVED' as const,
        seatReleased: false,
        seatAssigned: false,
        targetUserId: membership.userId
      };
    }
    const roleKeys = membership.membershipRoles.map((membershipRole) => membershipRole.role.key);
    const permissionKeys = collectPermissionKeys(
      membership.membershipRoles.map((membershipRole) => membershipRole.role)
    );
    assertCanManagePermissions(access, permissionKeys);
    if (membership.status === 'ACTIVE' && roleKeys.includes('owner')) {
      const ownerCount = await countActiveOwners(tx, workspaceId);
      ensureNotLastOwnerCondition(ownerCount, true, false, true);
    }
    const now = new Date();
    await tx.workspaceMembership.update({
      where: { id: membershipId },
      data: { status: 'REMOVED', removedAt: now, suspendedAt: null }
    });
    await tx.membershipRole.deleteMany({ where: { membershipId, workspaceId } });
    const releasedSeatId = await releaseAssignedSeatForMembership(tx, membershipId, workspaceId);
    if (releasedSeatId) {
      const subscription = await loadLatestSubscription(tx, workspaceId);
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          workspaceId,
          eventType: 'SEAT_RELEASED',
          effectiveAt: now,
          actorUserId: userId,
          reason: cleanReason(reason) ?? 'Member removed',
          metadata: { seatId: releasedSeatId, membershipId }
        }
      });
    }
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'team.member_removed',
      entityType: 'WORKSPACE_MEMBERSHIP',
      entityId: membershipId,
      beforeData: { status: membership.status, roleKeys, seatId: releasedSeatId },
      afterData: { status: 'REMOVED', reason: cleanReason(reason) }
    });
    return {
      status: 'REMOVED' as const,
      seatReleased: Boolean(releasedSeatId),
      seatAssigned: false,
      targetUserId: membership.userId
    };
  });
  const revokedSessions = await revokeAllSessionsForUser(getSystemPrisma(), outcome.targetUserId);
  return {
    status: outcome.status,
    seatReleased: outcome.seatReleased,
    seatAssigned: outcome.seatAssigned,
    revokedSessions
  };
}

export async function transferSeat(
  userId: string,
  workspaceId: string,
  input: { sourceMembershipId: string; targetMembershipId: string }
): Promise<{ seatId: string; sourceRevokedSessions: number; targetRevokedSessions: number }> {
  requireUuid(workspaceId);
  requireUuid(input.sourceMembershipId, 'The source team member could not be found.');
  requireUuid(input.targetMembershipId, 'The target team member could not be found.');
  if (input.sourceMembershipId === input.targetMembershipId) {
    throw new ValidationError('Choose two different team members for a seat transfer.', {
      targetMembershipId: 'Choose a different target team member.'
    });
  }
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  const outcome = await withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const source = await loadMembershipForAdmin(tx, workspaceId, input.sourceMembershipId);
    const target = await loadMembershipForAdmin(tx, workspaceId, input.targetMembershipId);
    if (!source || !target) throw new NotFoundError('One of the team members could not be found in this workspace.');
    if (source.status !== 'ACTIVE') {
      throw new ConflictError('Only an active member with an assigned seat can transfer a seat.', 'SEAT_TRANSFER_SOURCE_INVALID');
    }
    if (target.status !== 'SUSPENDED') {
      throw new ConflictError('The seat recipient must be a suspended member of this workspace.', 'SEAT_TRANSFER_TARGET_INVALID');
    }
    const sourceSeat = source.assignedSeats.find((seat) => seat.status === 'ASSIGNED');
    if (!sourceSeat) {
      throw new ConflictError('The source member does not have an assigned seat.', 'SEAT_TRANSFER_SOURCE_INVALID');
    }
    if (target.assignedSeats.length > 0) {
      throw new ConflictError('The target member already has an assigned seat.', 'SEAT_TRANSFER_TARGET_INVALID');
    }
    const sourcePermissionKeys = collectPermissionKeys(
      source.membershipRoles.map((membershipRole) => membershipRole.role)
    );
    const targetPermissionKeys = collectPermissionKeys(
      target.membershipRoles.map((membershipRole) => membershipRole.role)
    );
    assertCanManagePermissions(access, sourcePermissionKeys);
    assertCanManagePermissions(access, targetPermissionKeys);
    if (source.membershipRoles.some((membershipRole) => membershipRole.role.key === 'owner')) {
      const ownerCount = await countActiveOwners(tx, workspaceId);
      ensureNotLastOwnerCondition(ownerCount, true, false, true);
    }
    if (target.membershipRoles.length === 0) {
      throw new ConflictError('The target member has no role. Assign a role before transferring a seat.', 'MEMBER_ROLE_REQUIRED');
    }
    const now = new Date();
    await tx.workspaceMembership.update({
      where: { id: source.id },
      data: { status: 'SUSPENDED', suspendedAt: now }
    });
    await tx.workspaceMembership.update({
      where: { id: target.id },
      data: { status: 'ACTIVE', suspendedAt: null, joinedAt: target.joinedAt ?? now }
    });
    await tx.licenseSeat.update({
      where: { id: sourceSeat.id },
      data: {
        status: 'ASSIGNED',
        assignedMembershipId: target.id,
        assignedAt: now,
        assignedBy: userId
      }
    });
    const subscription = await loadLatestSubscription(tx, workspaceId);
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        workspaceId,
        eventType: 'SEAT_TRANSFERRED',
        effectiveAt: now,
        actorUserId: userId,
        reason: 'Seat transferred between team members',
        metadata: {
          seatId: sourceSeat.id,
          sourceMembershipId: source.id,
          targetMembershipId: target.id
        }
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'team.seat_transferred',
      entityType: 'LICENSE_SEAT',
      entityId: sourceSeat.id,
      beforeData: { assignedMembershipId: source.id, status: 'ASSIGNED' },
      afterData: {
        assignedMembershipId: target.id,
        sourceStatus: 'SUSPENDED',
        targetStatus: 'ACTIVE'
      }
    });
    return { seatId: sourceSeat.id, sourceUserId: source.userId, targetUserId: target.userId };
  });
  const sourceRevokedSessions = await revokeAllSessionsForUser(getSystemPrisma(), outcome.sourceUserId);
  const targetRevokedSessions = await revokeAllSessionsForUser(getSystemPrisma(), outcome.targetUserId);
  return {
    seatId: outcome.seatId,
    sourceRevokedSessions,
    targetRevokedSessions
  };
}

export async function assignMemberDepartment(
  userId: string,
  workspaceId: string,
  membershipId: string,
  departmentId: string | null
): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(membershipId, 'The team member could not be found.');
  if (departmentId !== null) requireUuid(departmentId, 'The department could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  await withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const membership = await loadMembershipForAdmin(tx, workspaceId, membershipId);
    if (!membership) throw new NotFoundError('The team member could not be found in this workspace.');
    if (membership.status === 'REMOVED' || membership.status === 'INVITED') {
      throw new ConflictError(
        'This membership is not active. Assign a department after the member joins.',
        'MEMBER_NOT_ELIGIBLE'
      );
    }
    const permissionKeys = collectPermissionKeys(
      membership.membershipRoles.map((membershipRole) => membershipRole.role)
    );
    assertCanManagePermissions(access, permissionKeys);
    if (departmentId !== null) {
      const department = await tx.department.findFirst({
        where: { id: departmentId, workspaceId, isActive: true },
        select: { id: true }
      });
      if (!department) {
        throw new ValidationError('The selected department is not available.', {
          departmentId: 'Choose an active department in this workspace.'
        });
      }
    }
    await tx.workspaceMembership.update({
      where: { id: membershipId },
      data: { primaryDepartmentId: departmentId }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'team.member_department_changed',
      entityType: 'WORKSPACE_MEMBERSHIP',
      entityId: membershipId,
      beforeData: { primaryDepartmentId: membership.primaryDepartmentId },
      afterData: { primaryDepartmentId: departmentId }
    });
  });
}


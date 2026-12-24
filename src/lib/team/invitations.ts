import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { getSystemPrisma, withTenant } from '../prisma';
import { requireWorkspaceAccess } from '../auth/access';
import { writeAudit } from '../audit';
import { env } from '../env';
import { addHours } from '../dates';
import { generateOpaqueToken, hashOpaqueToken } from '../crypto';
import { hashPassword } from '../passwords';
import { AppError, ConflictError, NotFoundError, PermissionError, SubscriptionAccessError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { sendInvitationEmail } from '../mail/outbox';
import { createSessionRecord, type CreatedSession } from '../auth/session';
import { provisionWorkspace } from '../workspaces/provision';
import { getEntitlementSnapshot } from '../subscriptions/entitlements';
import { lockSubscription, releaseReservedSeat, reserveAvailableSeat, assignReservedSeatToMembership, releaseAssignedSeatForMembership } from '../subscriptions/seats';
import {
  assertCanGrantPermissions,
  collectPermissionKeys,
  ensureCompanyWorkspace,
  loadAssignableRoles,
  loadLatestSubscription,
  lockWorkspace,
  requireUuid
} from './shared';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export type InvitationInput = {
  email: string;
  roleIds: string[];
  departmentId?: string | null;
  note?: string | null;
};

export type InvitationView = {
  id: string;
  email: string;
  status: InvitationStatus;
  effectiveStatus: InvitationStatus;
  roleNames: string[];
  departmentName: string | null;
  note: string | null;
  invitedByName: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  seatStatus: string | null;
};

export type PublicInvitationView = {
  workspaceId: string;
  workspaceName: string;
  workspaceMode: 'FACTORY' | 'BUYING_HOUSE';
  workspaceTimezone: string;
  email: string;
  roleNames: string[];
  departmentName: string | null;
  note: string | null;
  inviterName: string;
  status: InvitationStatus;
  expiresAt: Date;
  accountExists: boolean;
  acceptanceAllowed: boolean;
};

export type InviteMemberResult = {
  invitationId: string;
  emailQueued: boolean;
  expiresAt: Date;
};

export type AcceptInvitationInput = {
  token: string;
  actorUserId?: string | null;
  context?: { ipAddress?: string | null; userAgent?: string | null };
  newAccount?: { name: string; password: string } | null;
};

export type AcceptInvitationResult = {
  invitationId: string;
  workspaceId: string;
  workspaceName: string;
  membershipId: string;
  userId: string;
  email: string;
  accountCreated: boolean;
  reactivated: boolean;
  session: CreatedSession | null;
};

const invitationInputSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(320, 'The email address is too long.'),
  roleIds: z.array(z.string().trim().min(1)).min(1, 'Select at least one role.').max(20, 'Select no more than 20 roles.'),
  departmentId: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value ?? null),
    z.string().trim().uuid('Select a valid department.').nullable()
  ),
  note: z.string().trim().max(1000, 'The message is too long.').optional()
});

const newAccountSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters for your name.').max(160, 'Your name is too long.'),
  password: z
    .string()
    .min(env.PASSWORD_MIN_LENGTH, 'Use at least ' + env.PASSWORD_MIN_LENGTH + ' characters.')
    .max(env.PASSWORD_MAX_LENGTH, 'The password is too long.')
});

function cleanEmail(email: string): string {
  return email.trim().toLowerCase();
}

function parseInvitationInput(input: InvitationInput): {
  email: string;
  roleIds: string[];
  departmentId: string | null;
  note: string | null;
} {
  const parsed = invitationInputSchema.safeParse({
    email: input.email,
    roleIds: input.roleIds,
    departmentId: input.departmentId ?? null,
    note: input.note ?? ''
  });
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return {
    email: cleanEmail(parsed.data.email),
    roleIds: Array.from(new Set(parsed.data.roleIds)),
    departmentId: parsed.data.departmentId ?? null,
    note: parsed.data.note ? parsed.data.note : null
  };
}

function invitationError(status: string): AppError {
  if (status === 'ACCEPTED') {
    return new AppError('INVITATION_ALREADY_ACCEPTED', 'This invitation has already been accepted. Sign in to open the workspace.', { httpStatus: 409 });
  }
  if (status === 'REVOKED') {
    return new AppError('INVITATION_REVOKED', 'This invitation has been revoked by the workspace administrator.', { httpStatus: 409 });
  }
  if (status === 'EXPIRED') {
    return new AppError('INVITATION_EXPIRED', 'This invitation has expired. Ask the workspace administrator to resend it.', { httpStatus: 410 });
  }
  return new AppError('INVALID_INVITATION', 'This invitation could not be found.', { httpStatus: 404 });
}

function isUniqueViolationOn(error: unknown, field: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  if (code !== 'P2002') return false;
  const meta = (error as { meta?: { target?: unknown } }).meta;
  const target = meta?.target;
  if (typeof target === 'string') return target.toLowerCase().includes(field.toLowerCase());
  if (Array.isArray(target)) return target.some((item) => String(item).toLowerCase().includes(field.toLowerCase()));
  return false;
}

export async function expireOverdueInvitationsForWorkspace(workspaceId: string): Promise<number> {
  requireUuid(workspaceId);
  const now = new Date();
  return getSystemPrisma().$transaction(async (tx) => {
    const overdue = await tx.$queryRawUnsafe<Array<{ id: string; seat_id: string | null }>>(
      'SELECT "id", "seat_id" FROM "workspace_invitations" WHERE "workspace_id" = $1::uuid AND "status" = \'PENDING\' AND "expires_at" <= $2::timestamptz FOR UPDATE SKIP LOCKED',
      workspaceId,
      now
    );
    let expiredCount = 0;
    for (const row of overdue) {
      const updated = await tx.workspaceInvitation.updateMany({
        where: { id: row.id, workspaceId, status: 'PENDING' },
        data: { status: 'EXPIRED' }
      });
      if (updated.count === 0) continue;
      let seatReleased = false;
      if (row.seat_id) {
        const otherPending = await tx.workspaceInvitation.count({
          where: { workspaceId, status: 'PENDING', seatId: row.seat_id, id: { not: row.id } }
        });
        if (otherPending === 0) {
          const seatResult = await tx.licenseSeat.updateMany({
            where: { id: row.seat_id, workspaceId, status: 'RESERVED' },
            data: { status: 'AVAILABLE', assignedMembershipId: null, assignedAt: null, assignedBy: null }
          });
          seatReleased = seatResult.count > 0;
        }
      }
      expiredCount += 1;
      await writeAudit(tx, {
        workspaceId,
        actorType: 'SYSTEM',
        action: 'team.invitation_expired',
        entityType: 'WORKSPACE_INVITATION',
        entityId: row.id,
        afterData: { status: 'EXPIRED', seatReleased }
      });
    }
    return expiredCount;
  });
}

export async function listInvitations(userId: string, workspaceId: string): Promise<InvitationView[]> {
  requireUuid(workspaceId);
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.read',
    feature: 'module.team',
    mode: 'read'
  });
  ensureCompanyWorkspace(access);
  await expireOverdueInvitationsForWorkspace(workspaceId);
  const invitations = await withTenant(workspaceId, userId, async (tx) => {
    return tx.workspaceInvitation.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        department: { select: { name: true } },
        invitationRoles: { include: { role: { select: { name: true } } } },
        seat: { select: { status: true } }
      }
    });
  });
  const inviterIds = Array.from(new Set(invitations.map((invitation) => invitation.invitedById)));
  const inviters = inviterIds.length
    ? await getSystemPrisma().user.findMany({ where: { id: { in: inviterIds } }, select: { id: true, name: true } })
    : [];
  const inviterNames = new Map(inviters.map((inviter) => [inviter.id, inviter.name]));
  const now = new Date();
  return invitations.map((invitation) => {
    const effectiveStatus: InvitationStatus =
      invitation.status === 'PENDING' && invitation.expiresAt.getTime() <= now.getTime()
        ? 'EXPIRED'
        : invitation.status;
    return {
      id: invitation.id,
      email: invitation.email,
      status: invitation.status,
      effectiveStatus,
      roleNames: invitation.invitationRoles.map((invitationRole) => invitationRole.role.name),
      departmentName: invitation.department?.name ?? null,
      note: invitation.note,
      invitedByName: inviterNames.get(invitation.invitedById) ?? 'Former team member',
      expiresAt: invitation.expiresAt,
      acceptedAt: invitation.acceptedAt,
      revokedAt: invitation.revokedAt,
      createdAt: invitation.createdAt,
      seatStatus: invitation.seat?.status ?? null
    };
  });
}

export async function inviteMember(
  userId: string,
  workspaceId: string,
  input: InvitationInput
): Promise<InviteMemberResult> {
  requireUuid(workspaceId);
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'invite'
  });
  ensureCompanyWorkspace(access);
  const data = parseInvitationInput(input);
  await expireOverdueInvitationsForWorkspace(workspaceId);
  const now = new Date();
  const token = generateOpaqueToken();
  const expiresAt = addHours(now, env.INVITATION_TTL_HOURS);
  const tokenHash = hashOpaqueToken(token);

  let created: { invitationId: string; roleNames: string[] };
  try {
    created = await withTenant(workspaceId, userId, async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const existingMembership = await tx.workspaceMembership.findFirst({
        where: { workspaceId, user: { email: data.email } },
        select: { status: true }
      });
      if (existingMembership?.status === 'ACTIVE') {
        throw new ConflictError('This email address already belongs to an active team member.', 'ALREADY_MEMBER');
      }
      if (existingMembership?.status === 'SUSPENDED') {
        throw new ConflictError(
          'This email address belongs to a suspended team member. Reactivate that membership instead of sending a new invitation.',
          'MEMBER_SUSPENDED'
        );
      }
      const pendingInvitation = await tx.workspaceInvitation.findFirst({
        where: { workspaceId, email: data.email, status: 'PENDING' },
        select: { id: true }
      });
      if (pendingInvitation) {
        throw new ConflictError('An invitation is already pending for this email address. Resend or revoke it instead.', 'INVITATION_PENDING');
      }
      if (data.departmentId) {
        const department = await tx.department.findFirst({
          where: { id: data.departmentId, workspaceId, isActive: true },
          select: { id: true }
        });
        if (!department) {
          throw new ValidationError('The selected department is not available.', {
            departmentId: 'Choose an active department in this workspace.'
          });
        }
      }
      const roles = await loadAssignableRoles(tx, workspaceId, data.roleIds);
      assertCanGrantPermissions(access, collectPermissionKeys(roles));
      const subscription = await loadLatestSubscription(tx, workspaceId);
      const seatId = await reserveAvailableSeat(tx, subscription.id, workspaceId);
      const invitation = await tx.workspaceInvitation.create({
        data: {
          workspaceId,
          email: data.email,
          tokenHash,
          invitedById: userId,
          departmentId: data.departmentId,
          seatId,
          note: data.note,
          expiresAt
        }
      });
      await tx.invitationRole.createMany({
        data: roles.map((role) => ({
          workspaceId,
          invitationId: invitation.id,
          roleId: role.id
        }))
      });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          workspaceId,
          eventType: 'SEAT_RESERVED',
          effectiveAt: now,
          actorUserId: userId,
          reason: 'Licence seat reserved for team invitation',
          metadata: { seatId, invitationId: invitation.id }
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'team.invitation_created',
        entityType: 'WORKSPACE_INVITATION',
        entityId: invitation.id,
        afterData: {
          email: data.email,
          roleIds: roles.map((role) => role.id),
          roleKeys: roles.map((role) => role.key),
          departmentId: data.departmentId,
          seatId,
          expiresAt
        }
      });
      return { invitationId: invitation.id, roleNames: roles.map((role) => role.name) };
    });
  } catch (error) {
    if (isUniqueViolationOn(error, 'email')) {
      throw new ConflictError('An invitation is already pending for this email address. Resend or revoke it instead.', 'INVITATION_PENDING');
    }
    throw error;
  }

  let emailQueued = true;
  try {
    await sendInvitationEmail(
      {
        to: data.email,
        workspaceName: access.workspace.name,
        inviterName: access.user.name,
        token,
        expiresAt,
        roles: created.roleNames,
        note: data.note
      },
      getSystemPrisma()
    );
  } catch (error) {
    emailQueued = false;
    console.error('Could not queue invitation email', error);
  }
  return { invitationId: created.invitationId, emailQueued, expiresAt };
}

export async function resendInvitation(
  userId: string,
  workspaceId: string,
  invitationId: string
): Promise<InviteMemberResult> {
  requireUuid(workspaceId);
  requireUuid(invitationId, 'The invitation could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'invite'
  });
  ensureCompanyWorkspace(access);
  await expireOverdueInvitationsForWorkspace(workspaceId);
  const now = new Date();
  const token = generateOpaqueToken();
  const expiresAt = addHours(now, env.INVITATION_TTL_HOURS);
  const tokenHash = hashOpaqueToken(token);

  let prepared: { email: string; roleNames: string[]; note: string | null };
  try {
    prepared = await withTenant(workspaceId, userId, async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const locked = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "workspace_invitations" WHERE "id" = $1::uuid AND "workspace_id" = $2::uuid FOR UPDATE',
        invitationId,
        workspaceId
      );
      if (locked.length === 0) throw new NotFoundError('The invitation could not be found in this workspace.');
      const invitation = await tx.workspaceInvitation.findFirst({
        where: { id: invitationId, workspaceId },
        include: { invitationRoles: { select: { roleId: true } } }
      });
      if (!invitation) throw new NotFoundError('The invitation could not be found in this workspace.');
      if (invitation.status !== 'PENDING' && invitation.status !== 'EXPIRED') {
        throw new ConflictError('Only a pending or expired invitation can be resent.', 'INVITATION_NOT_RESENDABLE');
      }
      const existingMembership = await tx.workspaceMembership.findFirst({
        where: { workspaceId, user: { email: invitation.email } },
        select: { status: true }
      });
      if (existingMembership?.status === 'ACTIVE') {
        throw new ConflictError('This email address already belongs to an active team member.', 'ALREADY_MEMBER');
      }
      if (existingMembership?.status === 'SUSPENDED') {
        throw new ConflictError('This email address belongs to a suspended team member. Reactivate that membership instead.', 'MEMBER_SUSPENDED');
      }
      const duplicate = await tx.workspaceInvitation.findFirst({
        where: { workspaceId, email: invitation.email, status: 'PENDING', id: { not: invitationId } },
        select: { id: true }
      });
      if (duplicate) {
        throw new ConflictError('Another invitation for this email address is already pending.', 'INVITATION_PENDING');
      }
      const roles = await loadAssignableRoles(
        tx,
        workspaceId,
        invitation.invitationRoles.map((invitationRole) => invitationRole.roleId)
      );
      assertCanGrantPermissions(access, collectPermissionKeys(roles));
      const subscription = await loadLatestSubscription(tx, workspaceId);
      await lockSubscription(tx, subscription.id, workspaceId);
      let seatId: string | null = null;
      let reservedNewSeat = false;
      if (invitation.status === 'PENDING' && invitation.seatId) {
        const existingSeat = await tx.licenseSeat.findFirst({
          where: {
            id: invitation.seatId,
            workspaceId,
            subscriptionId: subscription.id,
            status: 'RESERVED',
            assignedMembershipId: null
          },
          select: { id: true }
        });
        if (existingSeat) seatId = existingSeat.id;
      }
      if (!seatId) {
        seatId = await reserveAvailableSeat(tx, subscription.id, workspaceId);
        reservedNewSeat = true;
      }
      await tx.workspaceInvitation.update({
        where: { id: invitation.id },
        data: { tokenHash, expiresAt, status: 'PENDING', seatId, revokedAt: null }
      });
      if (reservedNewSeat) {
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: subscription.id,
            workspaceId,
            eventType: 'SEAT_RESERVED',
            effectiveAt: now,
            actorUserId: userId,
            reason: 'Licence seat reserved for resent team invitation',
            metadata: { seatId, invitationId: invitation.id }
          }
        });
      }
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'team.invitation_resent',
        entityType: 'WORKSPACE_INVITATION',
        entityId: invitation.id,
        beforeData: { status: invitation.status, expiresAt: invitation.expiresAt, seatId: invitation.seatId },
        afterData: { status: 'PENDING', expiresAt, seatId }
      });
      return {
        email: invitation.email,
        roleNames: roles.map((role) => role.name),
        note: invitation.note
      };
    });
  } catch (error) {
    if (isUniqueViolationOn(error, 'email')) {
      throw new ConflictError('Another invitation for this email address is already pending.', 'INVITATION_PENDING');
    }
    throw error;
  }

  let emailQueued = true;
  try {
    await sendInvitationEmail(
      {
        to: prepared.email,
        workspaceName: access.workspace.name,
        inviterName: access.user.name,
        token,
        expiresAt,
        roles: prepared.roleNames,
        note: prepared.note
      },
      getSystemPrisma()
    );
  } catch (error) {
    emailQueued = false;
    console.error('Could not queue resent invitation email', error);
  }
  return { invitationId, emailQueued, expiresAt };
}

export async function revokeInvitation(
  userId: string,
  workspaceId: string,
  invitationId: string
): Promise<{ id: string; status: 'REVOKED' | 'EXPIRED'; email: string; releasedSeat: boolean }> {
  requireUuid(workspaceId);
  requireUuid(invitationId, 'The invitation could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  return withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const locked = await tx.$queryRawUnsafe<Array<{ id: string }>>(
      'SELECT "id" FROM "workspace_invitations" WHERE "id" = $1::uuid AND "workspace_id" = $2::uuid FOR UPDATE',
      invitationId,
      workspaceId
    );
    if (locked.length === 0) throw new NotFoundError('The invitation could not be found in this workspace.');
    const invitation = await tx.workspaceInvitation.findFirst({ where: { id: invitationId, workspaceId } });
    if (!invitation) throw new NotFoundError('The invitation could not be found in this workspace.');
    if (invitation.status === 'ACCEPTED') {
      throw new ConflictError('An accepted invitation cannot be revoked.', 'INVITATION_ALREADY_ACCEPTED');
    }
    if (invitation.status === 'REVOKED') {
      return { id: invitation.id, status: 'REVOKED' as const, email: invitation.email, releasedSeat: false };
    }
    if (invitation.status === 'EXPIRED') {
      return { id: invitation.id, status: 'EXPIRED' as const, email: invitation.email, releasedSeat: false };
    }
    const now = new Date();
    await tx.workspaceInvitation.update({
      where: { id: invitation.id },
      data: { status: 'REVOKED', revokedAt: now }
    });
    let releasedSeat = false;
    if (invitation.seatId) {
      releasedSeat = await releaseReservedSeat(tx, invitation.seatId, workspaceId);
      if (releasedSeat) {
        const subscription = await loadLatestSubscription(tx, workspaceId);
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: subscription.id,
            workspaceId,
            eventType: 'SEAT_RELEASED',
            effectiveAt: now,
            actorUserId: userId,
            reason: 'Team invitation revoked',
            metadata: { seatId: invitation.seatId, invitationId: invitation.id }
          }
        });
      }
    }
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'team.invitation_revoked',
      entityType: 'WORKSPACE_INVITATION',
      entityId: invitation.id,
      beforeData: { status: invitation.status, email: invitation.email, seatId: invitation.seatId },
      afterData: { status: 'REVOKED', seatReleased: releasedSeat }
    });
    return { id: invitation.id, status: 'REVOKED' as const, email: invitation.email, releasedSeat };
  });
}

export async function getInvitationByToken(token: string): Promise<PublicInvitationView | null> {
  const parsed = z.string().trim().min(20).max(1000).safeParse(token);
  if (!parsed.success) return null;
  const now = new Date();
  const invitation = await getSystemPrisma().workspaceInvitation.findUnique({
    where: { tokenHash: hashOpaqueToken(parsed.data) },
    include: {
      workspace: true,
      department: { select: { name: true } },
      invitationRoles: { include: { role: { select: { name: true, workspaceId: true, archivedAt: true } } } }
    }
  });
  if (!invitation) return null;
  const inviter = await getSystemPrisma().user.findUnique({ where: { id: invitation.invitedById }, select: { name: true } });
  const account = await getSystemPrisma().user.findUnique({ where: { email: invitation.email }, select: { id: true } });
  let effectiveStatus: InvitationStatus = invitation.status;
  if (invitation.status === 'PENDING' && invitation.expiresAt.getTime() <= now.getTime()) {
    effectiveStatus = 'EXPIRED';
  }
  let acceptanceAllowed = false;
  if (effectiveStatus === 'PENDING' && invitation.workspace.type === 'COMPANY') {
    const snapshot = await getEntitlementSnapshot(getSystemPrisma(), invitation.workspaceId, now);
    acceptanceAllowed =
      snapshot.access.invites &&
      snapshot.features['module.team']?.enabled === true &&
      snapshot.subscription !== null &&
      invitation.invitationRoles.length > 0 &&
      invitation.invitationRoles.every(
        (invitationRole) =>
          invitationRole.role.workspaceId === invitation.workspaceId && invitationRole.role.archivedAt === null
      );
  }
  return {
    workspaceId: invitation.workspaceId,
    workspaceName: invitation.workspace.name,
    workspaceMode: invitation.workspace.mode,
    workspaceTimezone: invitation.workspace.timezone,
    email: invitation.email,
    roleNames: invitation.invitationRoles.map((invitationRole) => invitationRole.role.name),
    departmentName: invitation.department?.name ?? null,
    note: invitation.note,
    inviterName: inviter?.name ?? 'A workspace administrator',
    status: effectiveStatus,
    expiresAt: invitation.expiresAt,
    accountExists: Boolean(account),
    acceptanceAllowed
  };
}

export async function acceptInvitation(
  input: AcceptInvitationInput,
  db: PrismaClient = getSystemPrisma()
): Promise<AcceptInvitationResult> {
  const tokenParsed = z.string().trim().min(20).max(1000).safeParse(input.token);
  if (!tokenParsed.success) {
    throw new AppError('INVALID_INVITATION', 'This invitation link is not valid.', { httpStatus: 404 });
  }
  const tokenHash = hashOpaqueToken(tokenParsed.data);
  const now = new Date();
  const preview = await db.workspaceInvitation.findUnique({
    where: { tokenHash },
    include: { workspace: true }
  });
  if (!preview) {
    throw new AppError('INVALID_INVITATION', 'This invitation could not be found.', { httpStatus: 404 });
  }
  if (preview.status !== 'PENDING') throw invitationError(preview.status);
  if (preview.expiresAt.getTime() <= now.getTime()) {
    await expireOverdueInvitationsForWorkspace(preview.workspaceId);
    throw invitationError('EXPIRED');
  }
  if (preview.workspace.type !== 'COMPANY') {
    throw new AppError('INVALID_INVITATION', 'This invitation is not for a corporate workspace.', { httpStatus: 404 });
  }

  let actorUserId: string | null = null;
  if (input.actorUserId) {
    if (input.newAccount) {
      throw new AppError('SIGNED_IN_CONFLICT', 'You are already signed in. Sign out before accepting this invitation with a new account.', { httpStatus: 409 });
    }
    actorUserId = input.actorUserId;
    const actor = await db.user.findUnique({ where: { id: actorUserId }, select: { id: true, email: true, isActive: true, emailVerifiedAt: true } });
    if (!actor || !actor.isActive) {
      throw new PermissionError('Your account is not active.');
    }
    if (!actor.emailVerifiedAt) {
      throw new PermissionError('Verify your email address before accepting an invitation.');
    }
    if (actor.email.toLowerCase() !== preview.email.toLowerCase()) {
      throw new PermissionError('This invitation was sent to a different email address. Sign in with the invited email address.');
    }
  } else {
    if (!input.newAccount) {
      throw new AppError('AUTH_REQUIRED', 'Sign in or create an account to accept this invitation.', { httpStatus: 401 });
    }
    const accountParsed = newAccountSchema.safeParse(input.newAccount);
    if (!accountParsed.success) {
      throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(accountParsed.error));
    }
    const existingAccount = await db.user.findUnique({ where: { email: preview.email }, select: { id: true } });
    if (existingAccount) {
      throw new ConflictError(
        'An account with this email address already exists. Sign in to accept the invitation.',
        'ACCOUNT_EXISTS',
        { email: 'Sign in instead of creating a new account.' }
      );
    }
  }

  const newAccountParsed = !actorUserId && input.newAccount ? newAccountSchema.parse(input.newAccount) : null;
  const newPasswordHash = newAccountParsed ? await hashPassword(newAccountParsed.password) : null;
  const newName = newAccountParsed ? newAccountParsed.name : null;

  try {
    return await db.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "workspace_invitations" WHERE "id" = $1::uuid FOR UPDATE',
        preview.id
      );
      if (locked.length === 0) {
        throw new AppError('INVALID_INVITATION', 'This invitation could not be found.', { httpStatus: 404 });
      }
      const invitation = await tx.workspaceInvitation.findUnique({
        where: { id: preview.id },
        include: {
          workspace: true,
          department: { select: { id: true, isActive: true } },
          invitationRoles: { include: { role: true } },
          seat: true
        }
      });
      if (!invitation) {
        throw new AppError('INVALID_INVITATION', 'This invitation could not be found.', { httpStatus: 404 });
      }
      if (invitation.status !== 'PENDING') throw invitationError(invitation.status);
      const txNow = new Date();
      if (invitation.expiresAt.getTime() <= txNow.getTime()) {
        throw invitationError('EXPIRED');
      }
      if (invitation.workspace.type !== 'COMPANY') {
        throw new AppError('INVALID_INVITATION', 'This invitation is not for a corporate workspace.', { httpStatus: 404 });
      }
      const workspaceId = invitation.workspaceId;
      const snapshot = await getEntitlementSnapshot(tx, workspaceId, txNow);
      if (!snapshot.subscription) {
        throw new SubscriptionAccessError('The workspace does not have an active subscription.', 'INVITATION_ACCESS_BLOCKED');
      }
      if (!snapshot.access.invites) {
        throw new SubscriptionAccessError('This workspace is not currently accepting new members.', 'INVITATION_ACCESS_BLOCKED');
      }
      if (snapshot.features['module.team']?.enabled !== true) {
        throw new SubscriptionAccessError('Team workspaces are not enabled on this subscription.', 'INVITATION_ACCESS_BLOCKED');
      }
      const roles = invitation.invitationRoles
        .map((invitationRole) => invitationRole.role)
        .filter((role) => role.workspaceId === workspaceId && role.archivedAt === null);
      if (roles.length === 0 || roles.length !== invitation.invitationRoles.length) {
        throw new ConflictError(
          'One or more roles assigned to this invitation are no longer available. Ask the workspace administrator to resend the invitation.',
          'INVITATION_ROLE_INVALID'
        );
      }
      let departmentId: string | null = invitation.departmentId;
      if (departmentId) {
        if (!invitation.department || !invitation.department.isActive) departmentId = null;
      }

      let user: { id: string; email: string; name: string; isActive: boolean; emailVerifiedAt: Date | null };
      let accountCreated = false;
      let personalWorkspaceId: string | null = null;
      if (actorUserId) {
        const existingUser = await tx.user.findUnique({
          where: { id: actorUserId },
          select: { id: true, email: true, name: true, isActive: true, emailVerifiedAt: true }
        });
        if (!existingUser || !existingUser.isActive) {
          throw new PermissionError('Your account is not active.');
        }
        if (!existingUser.emailVerifiedAt) {
          throw new PermissionError('Verify your email address before accepting an invitation.');
        }
        if (existingUser.email.toLowerCase() !== invitation.email.toLowerCase()) {
          throw new PermissionError('This invitation was sent to a different email address. Sign in with the invited email address.');
        }
        user = existingUser;
      } else {
        if (!newAccountParsed || !newPasswordHash || !newName) {
          throw new AppError('AUTH_REQUIRED', 'Sign in or create an account to accept this invitation.', { httpStatus: 401 });
        }
        const existingUser = await tx.user.findUnique({ where: { email: invitation.email }, select: { id: true } });
        if (existingUser) {
          throw new ConflictError(
            'An account with this email address already exists. Sign in to accept the invitation.',
            'ACCOUNT_EXISTS'
          );
        }
        const createdUser = await tx.user.create({
          data: {
            email: invitation.email,
            name: newName,
            passwordHash: newPasswordHash,
            emailVerifiedAt: txNow,
            timezone: invitation.workspace.timezone
          },
          select: { id: true, email: true, name: true, isActive: true, emailVerifiedAt: true }
        });
        user = createdUser;
        accountCreated = true;
        const personalWorkspace = await provisionWorkspace(tx, {
          type: 'PERSONAL',
          mode: invitation.workspace.mode,
          name: (user.name + ' Personal').slice(0, 200),
          ownerUserId: user.id,
          ownerEmail: user.email,
          countryCode: invitation.workspace.countryCode,
          baseCurrency: invitation.workspace.baseCurrency,
          timezone: invitation.workspace.timezone
        });
        personalWorkspaceId = personalWorkspace.workspaceId;
      }

      const existingMembership = await tx.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: user.id } },
        include: { assignedSeats: { where: { workspaceId }, select: { id: true } } }
      });
      if (existingMembership?.status === 'ACTIVE') {
        throw new ConflictError('You are already an active member of this workspace.', 'ALREADY_MEMBER');
      }
      if (existingMembership?.status === 'SUSPENDED') {
        throw new ConflictError(
          'Your membership in this workspace is suspended. Ask a workspace administrator to reactivate it.',
          'MEMBERSHIP_SUSPENDED'
        );
      }

      let seatId: string | null = null;
      if (invitation.seatId) {
        const seat = await tx.licenseSeat.findFirst({
          where: {
            id: invitation.seatId,
            workspaceId,
            subscriptionId: snapshot.subscription.id,
            status: 'RESERVED',
            assignedMembershipId: null
          },
          select: { id: true }
        });
        if (seat) {
          const otherPendingInvitation = await tx.workspaceInvitation.findFirst({
            where: { workspaceId, status: 'PENDING', seatId: seat.id, id: { not: invitation.id } },
            select: { id: true }
          });
          if (!otherPendingInvitation) seatId = seat.id;
        }
      }
      if (!seatId) {
        seatId = await reserveAvailableSeat(tx, snapshot.subscription.id, workspaceId);
      }

      const reactivated = Boolean(existingMembership);
      let membershipId: string;
      if (existingMembership) {
        membershipId = existingMembership.id;
        await tx.workspaceMembership.update({
          where: { id: existingMembership.id },
          data: {
            status: 'ACTIVE',
            joinedAt: txNow,
            suspendedAt: null,
            removedAt: null,
            primaryDepartmentId: departmentId,
            invitedBy: invitation.invitedById
          }
        });
        await tx.membershipRole.deleteMany({ where: { membershipId, workspaceId } });
      } else {
        const membership = await tx.workspaceMembership.create({
          data: {
            workspaceId,
            userId: user.id,
            status: 'ACTIVE',
            primaryDepartmentId: departmentId,
            invitedBy: invitation.invitedById,
            joinedAt: txNow
          }
        });
        membershipId = membership.id;
      }
      await tx.membershipRole.createMany({
        data: roles.map((role) => ({
          workspaceId,
          membershipId,
          roleId: role.id,
          createdBy: invitation.invitedById
        }))
      });
      const releasedOldSeat = await releaseAssignedSeatForMembership(tx, membershipId, workspaceId);
      await assignReservedSeatToMembership(tx, seatId, membershipId, workspaceId, user.id);
      const accepted = await tx.workspaceInvitation.updateMany({
        where: { id: invitation.id, status: 'PENDING' },
        data: {
          status: 'ACCEPTED',
          acceptedAt: txNow,
          acceptedByUserId: user.id,
          seatId
        }
      });
      if (accepted.count !== 1) {
        throw new ConflictError('This invitation is no longer pending.', 'INVITATION_ALREADY_HANDLED');
      }
      if (releasedOldSeat) {
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: snapshot.subscription.id,
            workspaceId,
            eventType: 'SEAT_RELEASED',
            effectiveAt: txNow,
            actorUserId: user.id,
            reason: 'Previous membership seat released during invitation acceptance',
            metadata: { seatId: releasedOldSeat, membershipId }
          }
        });
      }
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: snapshot.subscription.id,
          workspaceId,
          eventType: 'SEAT_ASSIGNED',
          effectiveAt: txNow,
          actorUserId: user.id,
          reason: 'Licence seat assigned on invitation acceptance',
          metadata: { seatId, membershipId, invitationId: invitation.id }
        }
      });
      if (accountCreated) {
        await writeAudit(tx, {
          actorUserId: user.id,
          action: 'auth.account_registered',
          entityType: 'USER',
          entityId: user.id,
          afterData: {
            email: user.email,
            viaInvitation: invitation.id,
            emailVerifiedViaInvitation: true,
            personalWorkspaceId
          }
        });
      }
      await writeAudit(tx, {
        workspaceId,
        actorUserId: user.id,
        action: 'team.invitation_accepted',
        entityType: 'WORKSPACE_INVITATION',
        entityId: invitation.id,
        beforeData: { status: 'PENDING', email: invitation.email },
        afterData: {
          membershipId,
          reactivated,
          accountCreated,
          seatId,
          roleIds: roles.map((role) => role.id)
        }
      });
      const session = accountCreated
        ? await createSessionRecord(tx, user.id, input.context)
        : null;
      return {
        invitationId: invitation.id,
        workspaceId,
        workspaceName: invitation.workspace.name,
        membershipId,
        userId: user.id,
        email: user.email,
        accountCreated,
        reactivated,
        session
      };
    });
  } catch (error) {
    if (newAccountParsed && isUniqueViolationOn(error, 'email')) {
      throw new ConflictError(
        'An account with this email address already exists. Sign in to accept the invitation.',
        'ACCOUNT_EXISTS'
      );
    }
    throw error;
  }
}
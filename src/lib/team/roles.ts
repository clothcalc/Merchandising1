import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { withTenant } from '../prisma';
import { requireWorkspaceAccess } from '../auth/access';
import { writeAudit } from '../audit';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import {
  assertCanGrantPermissions,
  assertCanManagePermissions,
  ensureCompanyWorkspace,
  lockWorkspace,
  requireUuid
} from './shared';

const roleInputSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters for the role name.').max(120, 'Role name is too long.'),
  description: z.string().trim().max(500, 'Description is too long.').optional(),
  permissionKeys: z
    .array(z.string().trim().min(1).max(100))
    .min(1, 'Select at least one permission.')
    .max(500)
});

export type RoleInput = {
  name: string;
  description?: string;
  permissionKeys: string[];
};

export type RoleView = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isEditable: boolean;
  archivedAt: Date | null;
  permissions: string[];
  activeMemberCount: number;
  pendingInviteCount: number;
  createdAt: Date;
};

export type PermissionCatalogGroup = {
  resource: string;
  label: string;
  permissions: Array<{ key: string; name: string; action: string }>;
};

function parseRoleInput(input: RoleInput): z.infer<typeof roleInputSchema> {
  const parsed = roleInputSchema.safeParse({
    name: input.name,
    description: input.description ?? '',
    permissionKeys: Array.from(new Set(input.permissionKeys))
  });
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

function roleKeyFromName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return base || 'custom_role';
}

async function assertPermissionKeysExist(
  tx: Prisma.TransactionClient,
  permissionKeys: string[]
): Promise<void> {
  const permissions = await tx.permission.findMany({
    where: { key: { in: permissionKeys } },
    select: { key: true }
  });
  if (permissions.length !== permissionKeys.length) {
    throw new ValidationError('One or more selected permissions are not available.', {
      permissionKeys: 'Choose permissions from the current catalog.'
    });
  }
}

export async function listRoles(userId: string, workspaceId: string): Promise<RoleView[]> {
  requireUuid(workspaceId);
  await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'role.read',
    feature: 'module.team',
    mode: 'read'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const roles = await tx.role.findMany({
      where: { workspaceId, archivedAt: null },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: { rolePermissions: { select: { permissionKey: true } } }
    });
    const [memberCounts, inviteCounts] = await Promise.all([
      tx.membershipRole.groupBy({
        by: ['roleId'],
        where: { workspaceId, membership: { status: 'ACTIVE' } },
        _count: { id: true }
      }),
      tx.invitationRole.groupBy({
        by: ['roleId'],
        where: { workspaceId, invitation: { status: 'PENDING' } },
        _count: { id: true }
      })
    ]);
    const memberCountMap = new Map(memberCounts.map((row) => [row.roleId, row._count.id]));
    const inviteCountMap = new Map(inviteCounts.map((row) => [row.roleId, row._count.id]));
    return roles.map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      isEditable: role.isEditable,
      archivedAt: role.archivedAt,
      permissions: role.rolePermissions.map((permission) => permission.permissionKey).sort(),
      activeMemberCount: memberCountMap.get(role.id) ?? 0,
      pendingInviteCount: inviteCountMap.get(role.id) ?? 0,
      createdAt: role.createdAt
    }));
  });
}

export async function getPermissionCatalog(
  userId: string,
  workspaceId: string
): Promise<PermissionCatalogGroup[]> {
  requireUuid(workspaceId);
  await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'role.read',
    feature: 'module.team',
    mode: 'read'
  });
  const permissions = await withTenant(workspaceId, userId, async (tx) =>
    tx.permission.findMany({
      orderBy: [{ resource: 'asc' }, { key: 'asc' }],
      select: { key: true, name: true, action: true, resource: true }
    })
  );
  const groups = new Map<string, PermissionCatalogGroup>();
  for (const permission of permissions) {
    const label = permission.name.includes(' — ')
      ? permission.name.split(' — ').slice(1).join(' — ')
      : permission.resource;
    const existing = groups.get(permission.resource);
    if (existing) {
      existing.permissions.push({ key: permission.key, name: permission.name, action: permission.action });
    } else {
      groups.set(permission.resource, {
        resource: permission.resource,
        label,
        permissions: [{ key: permission.key, name: permission.name, action: permission.action }]
      });
    }
  }
  return Array.from(groups.values()).map((group) => ({
    ...group,
    permissions: group.permissions.sort((a, b) => a.action.localeCompare(b.action))
  }));
}

export async function createRole(
  userId: string,
  workspaceId: string,
  input: RoleInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'role.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  const data = parseRoleInput(input);

  return withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    await assertPermissionKeysExist(tx, data.permissionKeys);
    assertCanGrantPermissions(access, data.permissionKeys);
    const duplicateName = await tx.role.findFirst({
      where: { workspaceId, archivedAt: null, name: { equals: data.name, mode: 'insensitive' } },
      select: { id: true }
    });
    if (duplicateName) {
      throw new ConflictError('A role with this name already exists.', 'ROLE_NAME_TAKEN', {
        name: 'This role name is already in use.'
      });
    }
    const baseKey = roleKeyFromName(data.name);
    let key = baseKey;
    let suffix = 2;
    while (await tx.role.findFirst({ where: { workspaceId, key }, select: { id: true } })) {
      key = (baseKey.slice(0, 70) + '_' + suffix).slice(0, 80);
      suffix += 1;
    }
    const role = await tx.role.create({
      data: {
        workspaceId,
        key,
        name: data.name,
        description: data.description ? data.description : null,
        isSystem: false,
        isEditable: true,
        createdBy: userId
      }
    });
    await tx.rolePermission.createMany({
      data: data.permissionKeys.map((permissionKey) => ({
        workspaceId,
        roleId: role.id,
        permissionKey
      }))
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'role.created',
      entityType: 'ROLE',
      entityId: role.id,
      afterData: { key: role.key, name: role.name, permissionKeys: data.permissionKeys }
    });
    return { id: role.id };
  });
}

export async function updateRole(
  userId: string,
  workspaceId: string,
  roleId: string,
  input: RoleInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(roleId, 'The role could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'role.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  const data = parseRoleInput(input);

  return withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const role = await tx.role.findFirst({
      where: { id: roleId, workspaceId },
      include: { rolePermissions: true }
    });
    if (!role) throw new NotFoundError('The role could not be found.');
    if (role.archivedAt) throw new ConflictError('Archived roles cannot be edited.', 'ROLE_ARCHIVED');
    if (!role.isEditable || role.key === 'owner' || role.key === 'individual_owner') {
      throw new PermissionError('This system role cannot be edited.');
    }
    const existingKeys = role.rolePermissions.map((permission) => permission.permissionKey);
    assertCanManagePermissions(access, existingKeys);
    await assertPermissionKeysExist(tx, data.permissionKeys);
    assertCanGrantPermissions(access, data.permissionKeys);
    const duplicateName = await tx.role.findFirst({
      where: {
        workspaceId,
        archivedAt: null,
        id: { not: roleId },
        name: { equals: data.name, mode: 'insensitive' }
      },
      select: { id: true }
    });
    if (duplicateName) {
      throw new ConflictError('A role with this name already exists.', 'ROLE_NAME_TAKEN', {
        name: 'This role name is already in use.'
      });
    }
    await tx.role.update({
      where: { id: roleId },
      data: { name: data.name, description: data.description ? data.description : null }
    });
    await tx.rolePermission.deleteMany({ where: { roleId, workspaceId } });
    await tx.rolePermission.createMany({
      data: data.permissionKeys.map((permissionKey) => ({
        workspaceId,
        roleId,
        permissionKey
      }))
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'role.updated',
      entityType: 'ROLE',
      entityId: roleId,
      beforeData: { name: role.name, description: role.description, permissionKeys: existingKeys },
      afterData: { name: data.name, description: data.description ?? null, permissionKeys: data.permissionKeys }
    });
    return { id: roleId };
  });
}

export async function archiveRole(
  userId: string,
  workspaceId: string,
  roleId: string
): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(roleId, 'The role could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'role.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  await withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const role = await tx.role.findFirst({ where: { id: roleId, workspaceId }, include: { rolePermissions: true } });
    if (!role) throw new NotFoundError('The role could not be found.');
    if (role.archivedAt) return;
    if (!role.isEditable || role.isSystem || role.key === 'owner' || role.key === 'individual_owner') {
      throw new PermissionError('System roles cannot be archived.');
    }
    assertCanManagePermissions(access, role.rolePermissions.map((permission) => permission.permissionKey));
    const [membershipCount, invitationCount] = await Promise.all([
      tx.membershipRole.count({ where: { roleId, workspaceId } }),
      tx.invitationRole.count({ where: { roleId, workspaceId, invitation: { status: 'PENDING' } } })
    ]);
    if (membershipCount > 0 || invitationCount > 0) {
      throw new ConflictError(
        'This role is still assigned to a member or a pending invitation. Remove the assignment before archiving the role.',
        'ROLE_IN_USE'
      );
    }
    await tx.role.update({ where: { id: roleId }, data: { archivedAt: new Date() } });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'role.archived',
      entityType: 'ROLE',
      entityId: roleId,
      beforeData: { name: role.name, key: role.key },
      afterData: { archivedAt: new Date() }
    });
  });
}

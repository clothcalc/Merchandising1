import { z } from 'zod';
import { withTenant } from '../prisma';
import { requireWorkspaceAccess } from '../auth/access';
import { writeAudit } from '../audit';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { ensureCompanyWorkspace, lockWorkspace, requireUuid } from './shared';

const departmentSchema = z.object({
  name: z.string().trim().min(1, 'Enter a department name.').max(120, 'Department name is too long.'),
  code: z
    .string()
    .trim()
    .min(2, 'Use at least 2 characters for the code.')
    .max(40, 'Code is too long.')
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens or underscores only.'),
  parentId: z.union([z.string().uuid('Choose a valid parent department.'), z.literal(''), z.null()]).optional(),
  isActive: z.boolean().optional()
});

export type DepartmentInput = {
  name: string;
  code: string;
  parentId?: string | null;
  isActive?: boolean;
};

export type DepartmentView = {
  id: string;
  name: string;
  code: string;
  parentId: string | null;
  parentName: string | null;
  isActive: boolean;
  memberCount: number;
  createdAt: Date;
};

export type DepartmentOption = {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
};

function parseDepartment(input: DepartmentInput): z.infer<typeof departmentSchema> {
  const parsed = departmentSchema.safeParse({
    name: input.name,
    code: input.code,
    parentId: input.parentId ? input.parentId : null,
    isActive: input.isActive
  });
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

export async function listDepartments(userId: string, workspaceId: string): Promise<DepartmentView[]> {
  requireUuid(workspaceId);
  await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'department.read',
    feature: 'module.team',
    mode: 'read'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const departments = await tx.department.findMany({
      where: { workspaceId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: {
        parent: { select: { name: true } },
        _count: { select: { members: true } }
      }
    });
    return departments.map((department) => ({
      id: department.id,
      name: department.name,
      code: department.code,
      parentId: department.parentId,
      parentName: department.parent?.name ?? null,
      isActive: department.isActive,
      memberCount: department._count.members,
      createdAt: department.createdAt
    }));
  });
}

export async function listDepartmentOptions(
  userId: string,
  workspaceId: string
): Promise<DepartmentOption[]> {
  requireUuid(workspaceId);
  await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'team.read',
    feature: 'module.team',
    mode: 'read'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    return tx.department.findMany({
      where: { workspaceId, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true, isActive: true }
    });
  });
}

export async function createDepartment(
  userId: string,
  workspaceId: string,
  input: DepartmentInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'department.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  const data = parseDepartment({ ...input, isActive: input.isActive ?? true });
  const code = data.code.toUpperCase();
  const parentId = data.parentId ? data.parentId : null;

  return withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const duplicate = await tx.department.findFirst({
      where: { workspaceId, code: { equals: code, mode: 'insensitive' } },
      select: { id: true }
    });
    if (duplicate) {
      throw new ConflictError('A department with this code already exists.', 'DEPARTMENT_CODE_TAKEN', {
        code: 'This code is already in use.'
      });
    }
    if (parentId) {
      requireUuid(parentId, 'The selected parent department could not be found.');
      const parent = await tx.department.findFirst({ where: { id: parentId, workspaceId }, select: { id: true } });
      if (!parent) {
        throw new ValidationError('The selected parent department could not be found.', {
          parentId: 'Choose a parent department in this workspace.'
        });
      }
    }
    const department = await tx.department.create({
      data: { workspaceId, name: data.name, code, parentId, isActive: data.isActive ?? true }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'department.created',
      entityType: 'DEPARTMENT',
      entityId: department.id,
      afterData: { name: department.name, code: department.code, parentId: department.parentId, isActive: department.isActive }
    });
    return { id: department.id };
  });
}

export async function updateDepartment(
  userId: string,
  workspaceId: string,
  departmentId: string,
  input: DepartmentInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(departmentId, 'The department could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'department.manage',
    feature: 'module.team',
    mode: 'write'
  });
  ensureCompanyWorkspace(access);
  const data = parseDepartment(input);
  const code = data.code.toUpperCase();
  const parentId = data.parentId ? data.parentId : null;

  return withTenant(workspaceId, userId, async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const current = await tx.department.findFirst({ where: { id: departmentId, workspaceId } });
    if (!current) throw new NotFoundError('The department could not be found.');
    if (parentId === departmentId) {
      throw new ValidationError('A department cannot be its own parent.', { parentId: 'Choose a different parent department.' });
    }
    const duplicate = await tx.department.findFirst({
      where: { workspaceId, code: { equals: code, mode: 'insensitive' }, id: { not: departmentId } },
      select: { id: true }
    });
    if (duplicate) {
      throw new ConflictError('A department with this code already exists.', 'DEPARTMENT_CODE_TAKEN', {
        code: 'This code is already in use.'
      });
    }
    if (parentId) {
      requireUuid(parentId, 'The selected parent department could not be found.');
      let cursor: string | null = parentId;
      let hops = 0;
      while (cursor) {
        if (cursor === departmentId) {
          throw new ValidationError('A department cannot be moved under one of its own children.', {
            parentId: 'Choose a different parent department.'
          });
        }
        const node: { parentId: string | null } | null = await tx.department.findFirst({
          where: { id: cursor, workspaceId },
          select: { parentId: true }
        });
        if (!node) {
          throw new ValidationError('The selected parent department could not be found.', {
            parentId: 'Choose a parent department in this workspace.'
          });
        }
        cursor = node.parentId;
        hops += 1;
        if (hops > 100) throw new ValidationError('The department hierarchy is too deep.', { parentId: 'Choose a different parent department.' });
      }
    }
    const updated = await tx.department.update({
      where: { id: departmentId },
      data: {
        name: data.name,
        code,
        parentId,
        isActive: data.isActive ?? current.isActive
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'department.updated',
      entityType: 'DEPARTMENT',
      entityId: departmentId,
      beforeData: { name: current.name, code: current.code, parentId: current.parentId, isActive: current.isActive },
      afterData: { name: updated.name, code: updated.code, parentId: updated.parentId, isActive: updated.isActive }
    });
    return { id: updated.id };
  });
}

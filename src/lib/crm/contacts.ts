import { z } from 'zod';
import type { Prisma } from 'gmms-prisma-sqlite';
import { withTenant } from '../prisma';
import { writeAudit } from '../audit';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { requireUuid } from '../team/shared';
import {
  hasCrmPermission,
  optionalEmail,
  optionalText,
  requiredText,
  requireCrmAccess,
  type CrmTargetType
} from './shared';

type Tx = Prisma.TransactionClient;

export type ContactInput = {
  name: string;
  title?: string | null;
  roleType?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  isPrimary?: boolean;
  isActive?: boolean;
};

export type ContactView = {
  id: string;
  workspaceId: string;
  targetType: CrmTargetType;
  targetId: string;
  name: string;
  title: string | null;
  roleType: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type TargetMeta = {
  label: string;
  resource: 'buyer' | 'factory' | 'supplier';
  table: 'buyers' | 'factories' | 'suppliers';
  parentField: 'buyerId' | 'factoryId' | 'supplierId';
};

const TARGET_META: Record<CrmTargetType, TargetMeta> = {
  BUYER: { label: 'buyer', resource: 'buyer', table: 'buyers', parentField: 'buyerId' },
  FACTORY: { label: 'factory', resource: 'factory', table: 'factories', parentField: 'factoryId' },
  SUPPLIER: { label: 'supplier', resource: 'supplier', table: 'suppliers', parentField: 'supplierId' }
};

type ContactRaw = {
  id: string;
  workspaceId: string;
  buyerId?: string;
  factoryId?: string;
  supplierId?: string;
  name: string;
  title: string | null;
  roleType?: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type ContactDelegate = {
  findFirst(args: { where: Record<string, unknown> }): Promise<ContactRaw | null>;
  findMany(args: { where: Record<string, unknown>; orderBy?: unknown }): Promise<ContactRaw[]>;
  create(args: { data: Record<string, unknown> }): Promise<ContactRaw>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ContactRaw>;
  updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
};

function contactDelegate(tx: Tx, targetType: CrmTargetType): ContactDelegate {
  if (targetType === 'BUYER') return tx.buyerContact as unknown as ContactDelegate;
  if (targetType === 'FACTORY') return tx.factoryContact as unknown as ContactDelegate;
  return tx.supplierContact as unknown as ContactDelegate;
}

function ensureTargetType(targetType: CrmTargetType): CrmTargetType {
  if (targetType !== 'BUYER' && targetType !== 'FACTORY' && targetType !== 'SUPPLIER') {
    throw new ValidationError('Choose a valid CRM record type.');
  }
  return targetType;
}

const createContactSchema = z.object({
  name: requiredText(160, 'Contact name'),
  title: optionalText(120, 'Title'),
  roleType: optionalText(80, 'Role / type'),
  email: optionalEmail,
  phone: optionalText(60, 'Phone'),
  notes: optionalText(2000, 'Notes'),
  isPrimary: z.boolean().optional()
});

const updateContactSchema = createContactSchema.extend({
  isActive: z.boolean().optional()
});

function parseCreate(input: ContactInput): z.infer<typeof createContactSchema> {
  const parsed = createContactSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

function parseUpdate(input: ContactInput): z.infer<typeof updateContactSchema> {
  const parsed = updateContactSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

function parentIdOf(targetType: CrmTargetType, row: ContactRaw): string {
  if (targetType === 'BUYER') return row.buyerId ?? '';
  if (targetType === 'FACTORY') return row.factoryId ?? '';
  return row.supplierId ?? '';
}

function mapContact(targetType: CrmTargetType, row: ContactRaw): ContactView {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    targetType,
    targetId: parentIdOf(targetType, row),
    name: row.name,
    title: row.title,
    roleType: targetType === 'FACTORY' ? row.roleType ?? null : null,
    email: row.email,
    phone: row.phone,
    isPrimary: row.isPrimary,
    notes: row.notes,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function auditData(targetType: CrmTargetType, row: ContactRaw) {
  return {
    targetType,
    targetId: parentIdOf(targetType, row),
    name: row.name,
    title: row.title,
    roleType: targetType === 'FACTORY' ? row.roleType ?? null : null,
    email: row.email,
    phone: row.phone,
    isPrimary: row.isPrimary,
    notes: row.notes,
    isActive: row.isActive
  };
}

async function assertContactAndTargetRead(
  userId: string,
  workspaceId: string,
  targetType: CrmTargetType,
  action: 'read' | 'create' | 'update' | 'archive',
  mode: 'read' | 'write'
) {
  const target = ensureTargetType(targetType);
  const access = await requireCrmAccess(userId, workspaceId, 'contact', action, mode);
  if (!hasCrmPermission(access, TARGET_META[target].resource, 'read')) {
    throw new PermissionError('You do not have permission to view the linked ' + TARGET_META[target].label + ' records.');
  }
  return access;
}

async function findParentRow(
  tx: Tx,
  targetType: CrmTargetType,
  parentId: string,
  workspaceId: string,
  _lock: boolean
) {
  const meta = TARGET_META[targetType];
  const args = {
    where: { id: parentId, workspaceId },
    select: { id: true, status: true }
  };
  const row =
    targetType === 'BUYER'
      ? await tx.buyer.findFirst(args)
      : targetType === 'FACTORY'
        ? await tx.factory.findFirst(args)
        : await tx.supplier.findFirst(args);
  if (!row) {
    throw new NotFoundError('The ' + meta.label + ' could not be found in this workspace.');
  }
  return { id: row.id, status: row.status as string };
}

export async function listContacts(
  userId: string,
  workspaceId: string,
  targetType: CrmTargetType,
  parentId: string
): Promise<ContactView[]> {
  requireUuid(workspaceId);
  requireUuid(parentId, 'The linked CRM record could not be found.');
  const target = ensureTargetType(targetType);
  await assertContactAndTargetRead(userId, workspaceId, target, 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) => {
    await findParentRow(tx, target, parentId, workspaceId, false);
    const meta = TARGET_META[target];
    const rows = await contactDelegate(tx, target).findMany({
      where: { workspaceId, [meta.parentField]: parentId },
      orderBy: [{ isPrimary: 'desc' }, { isActive: 'desc' }, { name: 'asc' }]
    });
    return rows.map((row) => mapContact(target, row));
  });
}

export async function getContact(
  userId: string,
  workspaceId: string,
  targetType: CrmTargetType,
  contactId: string
): Promise<ContactView> {
  requireUuid(workspaceId);
  requireUuid(contactId, 'The contact could not be found.');
  const target = ensureTargetType(targetType);
  await assertContactAndTargetRead(userId, workspaceId, target, 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) => {
    const row = await contactDelegate(tx, target).findFirst({ where: { id: contactId, workspaceId } });
    if (!row) throw new NotFoundError('The contact could not be found in this workspace.');
    return mapContact(target, row);
  });
}

export async function createContact(
  userId: string,
  workspaceId: string,
  targetType: CrmTargetType,
  parentId: string,
  input: ContactInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(parentId, 'The linked CRM record could not be found.');
  const target = ensureTargetType(targetType);
  await assertContactAndTargetRead(userId, workspaceId, target, 'create', 'write');
  const data = parseCreate(input);
  const meta = TARGET_META[target];
  const isPrimary = data.isPrimary ?? false;
  return withTenant(workspaceId, userId, async (tx) => {
    const parent = await findParentRow(tx, target, parentId, workspaceId, true);
    if (parent.status === 'ARCHIVED') {
      throw new ConflictError(
        'Restore the ' + meta.label + ' before adding contacts.',
        'CRM_PARENT_ARCHIVED'
      );
    }
    const delegate = contactDelegate(tx, target);
    if (isPrimary) {
      await delegate.updateMany({
        where: { workspaceId, [meta.parentField]: parentId, isPrimary: true },
        data: { isPrimary: false }
      });
    }
    const createData: Record<string, unknown> = {
      workspaceId,
      [meta.parentField]: parentId,
      name: data.name,
      title: data.title,
      email: data.email,
      phone: data.phone,
      isPrimary,
      notes: data.notes,
      isActive: true
    };
    if (target === 'FACTORY') createData.roleType = data.roleType ?? null;
    const row = await delegate.create({ data: createData });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.contact_created',
      entityType: 'CONTACT',
      entityId: row.id,
      afterData: auditData(target, row)
    });
    return { id: row.id };
  });
}

export async function updateContact(
  userId: string,
  workspaceId: string,
  targetType: CrmTargetType,
  contactId: string,
  input: ContactInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(contactId, 'The contact could not be found.');
  const target = ensureTargetType(targetType);
  await assertContactAndTargetRead(userId, workspaceId, target, 'update', 'write');
  const data = parseUpdate(input);
  const meta = TARGET_META[target];
  return withTenant(workspaceId, userId, async (tx) => {
    const delegate = contactDelegate(tx, target);
    const existing = await delegate.findFirst({ where: { id: contactId, workspaceId } });
    if (!existing) throw new NotFoundError('The contact could not be found in this workspace.');
    const parentId = parentIdOf(target, existing);
    const parent = await findParentRow(tx, target, parentId, workspaceId, true);
    if (parent.status === 'ARCHIVED') {
      throw new ConflictError(
        'Restore the ' + meta.label + ' before editing its contacts.',
        'CRM_PARENT_ARCHIVED'
      );
    }
    const nextIsActive = data.isActive ?? existing.isActive;
    let nextIsPrimary = data.isPrimary ?? existing.isPrimary;
    if (!nextIsActive) nextIsPrimary = false;
    if (nextIsPrimary) {
      await delegate.updateMany({
        where: {
          workspaceId,
          [meta.parentField]: parentId,
          isPrimary: true,
          id: { not: contactId }
        },
        data: { isPrimary: false }
      });
    }
    const updateData: Record<string, unknown> = {
      name: data.name,
      isPrimary: nextIsPrimary,
      isActive: nextIsActive
    };
    if (data.title !== undefined) updateData.title = data.title;
    if (data.email !== undefined) updateData.email = data.email;
    if (data.phone !== undefined) updateData.phone = data.phone;
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (target === 'FACTORY' && data.roleType !== undefined) updateData.roleType = data.roleType;
    const updated = await delegate.update({ where: { id: contactId }, data: updateData });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.contact_updated',
      entityType: 'CONTACT',
      entityId: contactId,
      beforeData: auditData(target, existing),
      afterData: auditData(target, updated)
    });
    return { id: contactId };
  });
}

export async function archiveContact(
  userId: string,
  workspaceId: string,
  targetType: CrmTargetType,
  contactId: string
): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(contactId, 'The contact could not be found.');
  const target = ensureTargetType(targetType);
  await assertContactAndTargetRead(userId, workspaceId, target, 'archive', 'write');
  return withTenant(workspaceId, userId, async (tx) => {
    const delegate = contactDelegate(tx, target);
    const existing = await delegate.findFirst({ where: { id: contactId, workspaceId } });
    if (!existing) throw new NotFoundError('The contact could not be found in this workspace.');
    if (!existing.isActive && !existing.isPrimary) return;
    const parentId = parentIdOf(target, existing);
    await findParentRow(tx, target, parentId, workspaceId, true);
    const updated = await delegate.update({
      where: { id: contactId },
      data: { isActive: false, isPrimary: false }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.contact_archived',
      entityType: 'CONTACT',
      entityId: contactId,
      beforeData: auditData(target, existing),
      afterData: auditData(target, updated)
    });
  });
}

export async function restoreContact(
  userId: string,
  workspaceId: string,
  targetType: CrmTargetType,
  contactId: string
): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(contactId, 'The contact could not be found.');
  const target = ensureTargetType(targetType);
  await assertContactAndTargetRead(userId, workspaceId, target, 'archive', 'write');
  const meta = TARGET_META[target];
  return withTenant(workspaceId, userId, async (tx) => {
    const delegate = contactDelegate(tx, target);
    const existing = await delegate.findFirst({ where: { id: contactId, workspaceId } });
    if (!existing) throw new NotFoundError('The contact could not be found in this workspace.');
    if (existing.isActive) return;
    const parentId = parentIdOf(target, existing);
    const parent = await findParentRow(tx, target, parentId, workspaceId, true);
    if (parent.status === 'ARCHIVED') {
      throw new ConflictError(
        'Restore the ' + meta.label + ' before restoring its contacts.',
        'CRM_PARENT_ARCHIVED'
      );
    }
    const updated = await delegate.update({
      where: { id: contactId },
      data: { isActive: true }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.contact_restored',
      entityType: 'CONTACT',
      entityId: contactId,
      beforeData: auditData(target, existing),
      afterData: auditData(target, updated)
    });
  });
}
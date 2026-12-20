import { z } from 'zod';
import type { Supplier, SupplierType } from '@prisma/client';
import { withTenant } from '../prisma';
import { writeAudit } from '../audit';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { requireUuid } from '../team/shared';
import {
  clampPageAfterCount,
  crmStatusWhere,
  hasCrmPermission,
  isUniqueViolation,
  isUniqueViolationOn,
  normalizeCrmListInput,
  optionalCountryCode,
  optionalText,
  requiredText,
  requireCrmAccess,
  type CrmListInput,
  type CrmListResult
} from './shared';

export type SupplierInput = {
  code: string;
  name: string;
  type: SupplierType;
  countryCode?: string | null;
  address?: string | null;
  paymentTerms?: string | null;
  notes?: string | null;
};

export type SupplierView = {
  id: string;
  workspaceId: string;
  code: string;
  name: string;
  type: SupplierType;
  countryCode: string | null;
  address: string | null;
  paymentTerms: string | null;
  notes: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: Date;
  updatedAt: Date;
  contactCount?: number;
};

export type SupplierOption = { id: string; code: string; name: string; type: SupplierType };

const supplierInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Code is required.')
    .max(40, 'Code is too long.')
    .transform((value) => value.toUpperCase()),
  name: requiredText(200, 'Supplier name'),
  type: z.enum(['FABRIC', 'TRIMS', 'ACCESSORIES', 'PACKAGING', 'SERVICE', 'OTHER'], {
    errorMap: () => ({ message: 'Choose a valid supplier type.' })
  }),
  countryCode: optionalCountryCode,
  address: optionalText(2000, 'Address'),
  paymentTerms: optionalText(200, 'Payment terms'),
  notes: optionalText(3000, 'Notes')
});

function parseSupplierInput(input: SupplierInput): z.infer<typeof supplierInputSchema> {
  const parsed = supplierInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

function mapSupplier(supplier: Supplier, contactCount?: number): SupplierView {
  return {
    id: supplier.id,
    workspaceId: supplier.workspaceId,
    code: supplier.code,
    name: supplier.name,
    type: supplier.type,
    countryCode: supplier.countryCode,
    address: supplier.address,
    paymentTerms: supplier.paymentTerms,
    notes: supplier.notes,
    status: supplier.status,
    createdAt: supplier.createdAt,
    updatedAt: supplier.updatedAt,
    contactCount
  };
}

function auditData(supplier: Supplier) {
  return {
    code: supplier.code,
    name: supplier.name,
    type: supplier.type,
    countryCode: supplier.countryCode,
    address: supplier.address,
    paymentTerms: supplier.paymentTerms,
    notes: supplier.notes,
    status: supplier.status
  };
}

function uniqueConflict(error: unknown): never {
  if (isUniqueViolationOn(error, 'code')) {
    throw new ConflictError('A supplier with this code already exists in this workspace.', 'SUPPLIER_CODE_TAKEN', {
      code: 'This supplier code is already in use.'
    });
  }
  if (isUniqueViolationOn(error, 'name')) {
    throw new ConflictError('An active supplier with this name already exists in this workspace.', 'SUPPLIER_NAME_TAKEN', {
      name: 'An active supplier with this name already exists.'
    });
  }
  if (isUniqueViolation(error)) {
    throw new ConflictError('A supplier with this code or name already exists in this workspace.', 'SUPPLIER_DUPLICATE', {
      code: 'Check that the code is unique.',
      name: 'Check that the name is unique among active suppliers.'
    });
  }
  throw error;
}

export async function listSuppliers(
  userId: string,
  workspaceId: string,
  input?: CrmListInput
): Promise<CrmListResult<SupplierView>> {
  requireUuid(workspaceId);
  const access = await requireCrmAccess(userId, workspaceId, 'supplier', 'read', 'read');
  const filters = normalizeCrmListInput(input);
  return withTenant(workspaceId, userId, async (tx) => {
    const where = {
      workspaceId,
      ...crmStatusWhere(filters.status),
      ...(filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: 'insensitive' as const } },
              { code: { contains: filters.search, mode: 'insensitive' as const } }
            ]
          }
        : {})
    };
    const total = await tx.supplier.count({ where });
    const page = clampPageAfterCount(total, filters.page, filters.pageSize);
    const suppliers = await tx.supplier.findMany({
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * filters.pageSize,
      take: filters.pageSize
    });
    let contactCounts = new Map<string, number>();
    if (hasCrmPermission(access, 'contact', 'read') && suppliers.length > 0) {
      const grouped = await tx.supplierContact.groupBy({
        by: ['supplierId'],
        where: { workspaceId, supplierId: { in: suppliers.map((supplier) => supplier.id) }, isActive: true },
        _count: { id: true }
      });
      contactCounts = new Map(grouped.map((row) => [row.supplierId, row._count.id]));
    }
    return {
      items: suppliers.map((supplier) =>
        mapSupplier(supplier, hasCrmPermission(access, 'contact', 'read') ? contactCounts.get(supplier.id) ?? 0 : undefined)
      ),
      total,
      page,
      pageSize: filters.pageSize,
      search: filters.search,
      status: filters.status
    };
  });
}

export async function listSupplierOptions(userId: string, workspaceId: string): Promise<SupplierOption[]> {
  requireUuid(workspaceId);
  await requireCrmAccess(userId, workspaceId, 'supplier', 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) =>
    tx.supplier.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, code: true, name: true, type: true }
    })
  );
}

export async function getSupplier(userId: string, workspaceId: string, supplierId: string): Promise<SupplierView> {
  requireUuid(workspaceId);
  requireUuid(supplierId, 'The supplier could not be found.');
  const access = await requireCrmAccess(userId, workspaceId, 'supplier', 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, workspaceId } });
    if (!supplier) throw new NotFoundError('The supplier could not be found in this workspace.');
    let contactCount: number | undefined;
    if (hasCrmPermission(access, 'contact', 'read')) {
      contactCount = await tx.supplierContact.count({ where: { workspaceId, supplierId, isActive: true } });
    }
    return mapSupplier(supplier, contactCount);
  });
}

export async function createSupplier(
  userId: string,
  workspaceId: string,
  input: SupplierInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  await requireCrmAccess(userId, workspaceId, 'supplier', 'create', 'write');
  const data = parseSupplierInput(input);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const duplicateCode = await tx.supplier.findFirst({
        where: { workspaceId, code: { equals: data.code, mode: 'insensitive' } },
        select: { id: true }
      });
      if (duplicateCode) {
        throw new ConflictError('A supplier with this code already exists in this workspace.', 'SUPPLIER_CODE_TAKEN', {
          code: 'This supplier code is already in use.'
        });
      }
      const duplicateName = await tx.supplier.findFirst({
        where: {
          workspaceId,
          status: { not: 'ARCHIVED' },
          name: { equals: data.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError('An active supplier with this name already exists in this workspace.', 'SUPPLIER_NAME_TAKEN', {
          name: 'An active supplier with this name already exists.'
        });
      }
      const supplier = await tx.supplier.create({
        data: {
          workspaceId,
          code: data.code,
          name: data.name,
          type: data.type,
          countryCode: data.countryCode,
          address: data.address,
          paymentTerms: data.paymentTerms,
          notes: data.notes,
          createdBy: userId
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.supplier_created',
        entityType: 'SUPPLIER',
        entityId: supplier.id,
        afterData: auditData(supplier)
      });
      return { id: supplier.id };
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

export async function updateSupplier(
  userId: string,
  workspaceId: string,
  supplierId: string,
  input: SupplierInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(supplierId, 'The supplier could not be found.');
  await requireCrmAccess(userId, workspaceId, 'supplier', 'update', 'write');
  const data = parseSupplierInput(input);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const supplier = await tx.supplier.findFirst({ where: { id: supplierId, workspaceId } });
      if (!supplier) throw new NotFoundError('The supplier could not be found in this workspace.');
      if (supplier.status === 'ARCHIVED') {
        throw new ConflictError('Restore this supplier before editing it.', 'SUPPLIER_ARCHIVED');
      }
      const duplicateCode = await tx.supplier.findFirst({
        where: {
          workspaceId,
          id: { not: supplierId },
          code: { equals: data.code, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateCode) {
        throw new ConflictError('A supplier with this code already exists in this workspace.', 'SUPPLIER_CODE_TAKEN', {
          code: 'This supplier code is already in use.'
        });
      }
      const duplicateName = await tx.supplier.findFirst({
        where: {
          workspaceId,
          id: { not: supplierId },
          status: { not: 'ARCHIVED' },
          name: { equals: data.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError('An active supplier with this name already exists in this workspace.', 'SUPPLIER_NAME_TAKEN', {
          name: 'An active supplier with this name already exists.'
        });
      }
      const updated = await tx.supplier.update({
        where: { id: supplierId },
        data: {
          code: data.code,
          name: data.name,
          type: data.type,
          countryCode: data.countryCode,
          address: data.address,
          paymentTerms: data.paymentTerms,
          notes: data.notes
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.supplier_updated',
        entityType: 'SUPPLIER',
        entityId: supplierId,
        beforeData: auditData(supplier),
        afterData: auditData(updated)
      });
      return { id: supplierId };
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

export async function archiveSupplier(userId: string, workspaceId: string, supplierId: string): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(supplierId, 'The supplier could not be found.');
  await requireCrmAccess(userId, workspaceId, 'supplier', 'archive', 'write');
  await withTenant(workspaceId, userId, async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, workspaceId } });
    if (!supplier) throw new NotFoundError('The supplier could not be found in this workspace.');
    if (supplier.status === 'ARCHIVED') return;
    const updated = await tx.supplier.update({ where: { id: supplierId }, data: { status: 'ARCHIVED' } });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.supplier_archived',
      entityType: 'SUPPLIER',
      entityId: supplierId,
      beforeData: auditData(supplier),
      afterData: auditData(updated)
    });
  });
}

export async function restoreSupplier(userId: string, workspaceId: string, supplierId: string): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(supplierId, 'The supplier could not be found.');
  await requireCrmAccess(userId, workspaceId, 'supplier', 'archive', 'write');
  try {
    await withTenant(workspaceId, userId, async (tx) => {
      const supplier = await tx.supplier.findFirst({ where: { id: supplierId, workspaceId } });
      if (!supplier) throw new NotFoundError('The supplier could not be found in this workspace.');
      if (supplier.status === 'ACTIVE') return;
      const duplicateName = await tx.supplier.findFirst({
        where: {
          workspaceId,
          id: { not: supplierId },
          status: { not: 'ARCHIVED' },
          name: { equals: supplier.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError(
          'Another active supplier already uses this name. Rename that supplier or restore this record with a different name.',
          'SUPPLIER_NAME_TAKEN',
          { name: 'An active supplier with this name already exists.' }
        );
      }
      const updated = await tx.supplier.update({ where: { id: supplierId }, data: { status: 'ACTIVE' } });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.supplier_restored',
        entityType: 'SUPPLIER',
        entityId: supplierId,
        beforeData: auditData(supplier),
        afterData: auditData(updated)
      });
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

import { z } from 'zod';
import type { Factory } from '@prisma/client';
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

export type FactoryInput = {
  code: string;
  name: string;
  countryCode?: string | null;
  address?: string | null;
  capacityNotes?: string | null;
  monthlyCapacity?: number | string | null;
  specialization?: string | null;
  auditStatus?: string | null;
  complianceStatus?: string | null;
  paymentTerms?: string | null;
  notes?: string | null;
  isOwnFactory?: boolean;
};

export type FactoryView = {
  id: string;
  workspaceId: string;
  code: string;
  name: string;
  countryCode: string | null;
  address: string | null;
  capacityNotes: string | null;
  monthlyCapacity: number | null;
  specialization: string | null;
  auditStatus: string | null;
  complianceStatus: string | null;
  paymentTerms: string | null;
  notes: string | null;
  isOwnFactory: boolean;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: Date;
  updatedAt: Date;
  contactCount?: number;
};

export type FactoryOption = { id: string; code: string; name: string };

const optionalCapacity = z.preprocess(
  (value) => {
    if (value === '' || value === null || value === undefined) return null;
    if (typeof value === 'string') return Number(value);
    return value;
  },
  z
    .number()
    .int('Monthly capacity must be a whole number.')
    .min(0, 'Monthly capacity cannot be negative.')
    .max(10000000, 'Monthly capacity is too large.')
    .nullable()
);

const factoryInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Code is required.')
    .max(40, 'Code is too long.')
    .transform((value) => value.toUpperCase()),
  name: requiredText(200, 'Factory name'),
  countryCode: optionalCountryCode,
  address: optionalText(2000, 'Address'),
  capacityNotes: optionalText(2000, 'Capacity notes'),
  monthlyCapacity: optionalCapacity,
  specialization: optionalText(2000, 'Specialization'),
  auditStatus: optionalText(80, 'Audit status'),
  complianceStatus: optionalText(80, 'Compliance status'),
  paymentTerms: optionalText(200, 'Payment terms'),
  notes: optionalText(3000, 'Notes'),
  isOwnFactory: z.boolean().optional().default(false)
});

function parseFactoryInput(input: FactoryInput): z.infer<typeof factoryInputSchema> {
  const parsed = factoryInputSchema.safeParse({ ...input, isOwnFactory: input.isOwnFactory ?? false });
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

function mapFactory(factory: Factory, contactCount?: number): FactoryView {
  return {
    id: factory.id,
    workspaceId: factory.workspaceId,
    code: factory.code,
    name: factory.name,
    countryCode: factory.countryCode,
    address: factory.address,
    capacityNotes: factory.capacityNotes,
    monthlyCapacity: factory.monthlyCapacity,
    specialization: factory.specialization,
    auditStatus: factory.auditStatus,
    complianceStatus: factory.complianceStatus,
    paymentTerms: factory.paymentTerms,
    notes: factory.notes,
    isOwnFactory: factory.isOwnFactory,
    status: factory.status,
    createdAt: factory.createdAt,
    updatedAt: factory.updatedAt,
    contactCount
  };
}

function auditData(factory: Factory) {
  return {
    code: factory.code,
    name: factory.name,
    countryCode: factory.countryCode,
    address: factory.address,
    capacityNotes: factory.capacityNotes,
    monthlyCapacity: factory.monthlyCapacity,
    specialization: factory.specialization,
    auditStatus: factory.auditStatus,
    complianceStatus: factory.complianceStatus,
    paymentTerms: factory.paymentTerms,
    notes: factory.notes,
    isOwnFactory: factory.isOwnFactory,
    status: factory.status
  };
}

function uniqueConflict(error: unknown): never {
  if (isUniqueViolationOn(error, 'code')) {
    throw new ConflictError('A factory with this code already exists in this workspace.', 'FACTORY_CODE_TAKEN', {
      code: 'This factory code is already in use.'
    });
  }
  if (isUniqueViolationOn(error, 'name')) {
    throw new ConflictError('An active factory with this name already exists in this workspace.', 'FACTORY_NAME_TAKEN', {
      name: 'An active factory with this name already exists.'
    });
  }
  if (isUniqueViolation(error)) {
    throw new ConflictError('A factory with this code or name already exists in this workspace.', 'FACTORY_DUPLICATE', {
      code: 'Check that the code is unique.',
      name: 'Check that the name is unique among active factories.'
    });
  }
  throw error;
}

export async function listFactories(
  userId: string,
  workspaceId: string,
  input?: CrmListInput
): Promise<CrmListResult<FactoryView>> {
  requireUuid(workspaceId);
  const access = await requireCrmAccess(userId, workspaceId, 'factory', 'read', 'read');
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
    const total = await tx.factory.count({ where });
    const page = clampPageAfterCount(total, filters.page, filters.pageSize);
    const factories = await tx.factory.findMany({
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * filters.pageSize,
      take: filters.pageSize
    });
    let contactCounts = new Map<string, number>();
    if (hasCrmPermission(access, 'contact', 'read') && factories.length > 0) {
      const grouped = await tx.factoryContact.groupBy({
        by: ['factoryId'],
        where: { workspaceId, factoryId: { in: factories.map((factory) => factory.id) }, isActive: true },
        _count: { id: true }
      });
      contactCounts = new Map(grouped.map((row) => [row.factoryId, row._count.id]));
    }
    return {
      items: factories.map((factory) =>
        mapFactory(factory, hasCrmPermission(access, 'contact', 'read') ? contactCounts.get(factory.id) ?? 0 : undefined)
      ),
      total,
      page,
      pageSize: filters.pageSize,
      search: filters.search,
      status: filters.status
    };
  });
}

export async function listFactoryOptions(userId: string, workspaceId: string): Promise<FactoryOption[]> {
  requireUuid(workspaceId);
  await requireCrmAccess(userId, workspaceId, 'factory', 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) =>
    tx.factory.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, code: true, name: true }
    })
  );
}

export async function getFactory(userId: string, workspaceId: string, factoryId: string): Promise<FactoryView> {
  requireUuid(workspaceId);
  requireUuid(factoryId, 'The factory could not be found.');
  const access = await requireCrmAccess(userId, workspaceId, 'factory', 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) => {
    const factory = await tx.factory.findFirst({ where: { id: factoryId, workspaceId } });
    if (!factory) throw new NotFoundError('The factory could not be found in this workspace.');
    let contactCount: number | undefined;
    if (hasCrmPermission(access, 'contact', 'read')) {
      contactCount = await tx.factoryContact.count({ where: { workspaceId, factoryId, isActive: true } });
    }
    return mapFactory(factory, contactCount);
  });
}

export async function createFactory(
  userId: string,
  workspaceId: string,
  input: FactoryInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  await requireCrmAccess(userId, workspaceId, 'factory', 'create', 'write');
  const data = parseFactoryInput(input);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const duplicateCode = await tx.factory.findFirst({
        where: { workspaceId, code: { equals: data.code, mode: 'insensitive' } },
        select: { id: true }
      });
      if (duplicateCode) {
        throw new ConflictError('A factory with this code already exists in this workspace.', 'FACTORY_CODE_TAKEN', {
          code: 'This factory code is already in use.'
        });
      }
      const duplicateName = await tx.factory.findFirst({
        where: {
          workspaceId,
          status: { not: 'ARCHIVED' },
          name: { equals: data.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError('An active factory with this name already exists in this workspace.', 'FACTORY_NAME_TAKEN', {
          name: 'An active factory with this name already exists.'
        });
      }
      const factory = await tx.factory.create({
        data: {
          workspaceId,
          code: data.code,
          name: data.name,
          countryCode: data.countryCode,
          address: data.address,
          capacityNotes: data.capacityNotes,
          monthlyCapacity: data.monthlyCapacity,
          specialization: data.specialization,
          auditStatus: data.auditStatus,
          complianceStatus: data.complianceStatus,
          paymentTerms: data.paymentTerms,
          notes: data.notes,
          isOwnFactory: data.isOwnFactory,
          createdBy: userId
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.factory_created',
        entityType: 'FACTORY',
        entityId: factory.id,
        afterData: auditData(factory)
      });
      return { id: factory.id };
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

export async function updateFactory(
  userId: string,
  workspaceId: string,
  factoryId: string,
  input: FactoryInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(factoryId, 'The factory could not be found.');
  await requireCrmAccess(userId, workspaceId, 'factory', 'update', 'write');
  const data = parseFactoryInput(input);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const factory = await tx.factory.findFirst({ where: { id: factoryId, workspaceId } });
      if (!factory) throw new NotFoundError('The factory could not be found in this workspace.');
      if (factory.status === 'ARCHIVED') {
        throw new ConflictError('Restore this factory before editing it.', 'FACTORY_ARCHIVED');
      }
      const duplicateCode = await tx.factory.findFirst({
        where: {
          workspaceId,
          id: { not: factoryId },
          code: { equals: data.code, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateCode) {
        throw new ConflictError('A factory with this code already exists in this workspace.', 'FACTORY_CODE_TAKEN', {
          code: 'This factory code is already in use.'
        });
      }
      const duplicateName = await tx.factory.findFirst({
        where: {
          workspaceId,
          id: { not: factoryId },
          status: { not: 'ARCHIVED' },
          name: { equals: data.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError('An active factory with this name already exists in this workspace.', 'FACTORY_NAME_TAKEN', {
          name: 'An active factory with this name already exists.'
        });
      }
      const updated = await tx.factory.update({
        where: { id: factoryId },
        data: {
          code: data.code,
          name: data.name,
          countryCode: data.countryCode,
          address: data.address,
          capacityNotes: data.capacityNotes,
          monthlyCapacity: data.monthlyCapacity,
          specialization: data.specialization,
          auditStatus: data.auditStatus,
          complianceStatus: data.complianceStatus,
          paymentTerms: data.paymentTerms,
          notes: data.notes,
          isOwnFactory: data.isOwnFactory
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.factory_updated',
        entityType: 'FACTORY',
        entityId: factoryId,
        beforeData: auditData(factory),
        afterData: auditData(updated)
      });
      return { id: factoryId };
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

export async function archiveFactory(userId: string, workspaceId: string, factoryId: string): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(factoryId, 'The factory could not be found.');
  await requireCrmAccess(userId, workspaceId, 'factory', 'archive', 'write');
  await withTenant(workspaceId, userId, async (tx) => {
    const factory = await tx.factory.findFirst({ where: { id: factoryId, workspaceId } });
    if (!factory) throw new NotFoundError('The factory could not be found in this workspace.');
    if (factory.status === 'ARCHIVED') return;
    const updated = await tx.factory.update({ where: { id: factoryId }, data: { status: 'ARCHIVED' } });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.factory_archived',
      entityType: 'FACTORY',
      entityId: factoryId,
      beforeData: auditData(factory),
      afterData: auditData(updated)
    });
  });
}

export async function restoreFactory(userId: string, workspaceId: string, factoryId: string): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(factoryId, 'The factory could not be found.');
  await requireCrmAccess(userId, workspaceId, 'factory', 'archive', 'write');
  try {
    await withTenant(workspaceId, userId, async (tx) => {
      const factory = await tx.factory.findFirst({ where: { id: factoryId, workspaceId } });
      if (!factory) throw new NotFoundError('The factory could not be found in this workspace.');
      if (factory.status === 'ACTIVE') return;
      const duplicateName = await tx.factory.findFirst({
        where: {
          workspaceId,
          id: { not: factoryId },
          status: { not: 'ARCHIVED' },
          name: { equals: factory.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError(
          'Another active factory already uses this name. Rename that factory or restore this record with a different name.',
          'FACTORY_NAME_TAKEN',
          { name: 'An active factory with this name already exists.' }
        );
      }
      const updated = await tx.factory.update({ where: { id: factoryId }, data: { status: 'ACTIVE' } });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.factory_restored',
        entityType: 'FACTORY',
        entityId: factoryId,
        beforeData: auditData(factory),
        afterData: auditData(updated)
      });
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

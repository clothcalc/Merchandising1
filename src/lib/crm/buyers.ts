import { z } from 'zod';
import type { Buyer } from '@prisma/client';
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

export type BuyerInput = {
  code: string;
  name: string;
  countryCode?: string | null;
  address?: string | null;
  website?: string | null;
  paymentTerms?: string | null;
  incoterms?: string | null;
  instructions?: string | null;
};

export type BuyerView = {
  id: string;
  workspaceId: string;
  code: string;
  name: string;
  countryCode: string | null;
  address: string | null;
  website: string | null;
  paymentTerms: string | null;
  incoterms: string | null;
  instructions: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: Date;
  updatedAt: Date;
  contactCount?: number;
};

export type BuyerOption = { id: string; code: string; name: string };

const optionalWebsite = z.preprocess(
  (value) => {
    if (value === '' || value === null || value === undefined) return null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return 'https://' + trimmed;
      return trimmed;
    }
    return value;
  },
  z
    .string()
    .trim()
    .url('Enter a valid website URL.')
    .max(300, 'The website address is too long.')
    .refine((value) => /^https?:\/\//i.test(value), 'Use an http or https website address.')
    .nullable()
);

const buyerInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Code is required.')
    .max(40, 'Code is too long.')
    .transform((value) => value.toUpperCase()),
  name: requiredText(200, 'Buyer name'),
  countryCode: optionalCountryCode,
  address: optionalText(2000, 'Address'),
  website: optionalWebsite,
  paymentTerms: optionalText(200, 'Payment terms'),
  incoterms: optionalText(80, 'Incoterms'),
  instructions: optionalText(5000, 'Instructions')
});

function parseBuyerInput(input: BuyerInput): z.infer<typeof buyerInputSchema> {
  const parsed = buyerInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

function mapBuyer(buyer: Buyer, contactCount?: number): BuyerView {
  return {
    id: buyer.id,
    workspaceId: buyer.workspaceId,
    code: buyer.code,
    name: buyer.name,
    countryCode: buyer.countryCode,
    address: buyer.address,
    website: buyer.website,
    paymentTerms: buyer.paymentTerms,
    incoterms: buyer.incoterms,
    instructions: buyer.instructions,
    status: buyer.status,
    createdAt: buyer.createdAt,
    updatedAt: buyer.updatedAt,
    contactCount
  };
}

function auditData(buyer: Buyer) {
  return {
    code: buyer.code,
    name: buyer.name,
    countryCode: buyer.countryCode,
    address: buyer.address,
    website: buyer.website,
    paymentTerms: buyer.paymentTerms,
    incoterms: buyer.incoterms,
    instructions: buyer.instructions,
    status: buyer.status
  };
}

function uniqueConflict(error: unknown): never {
  if (isUniqueViolationOn(error, 'code')) {
    throw new ConflictError('A buyer with this code already exists in this workspace.', 'BUYER_CODE_TAKEN', {
      code: 'This buyer code is already in use.'
    });
  }
  if (isUniqueViolationOn(error, 'name')) {
    throw new ConflictError('An active buyer with this name already exists in this workspace.', 'BUYER_NAME_TAKEN', {
      name: 'An active buyer with this name already exists.'
    });
  }
  if (isUniqueViolation(error)) {
    throw new ConflictError('A buyer with this code or name already exists in this workspace.', 'BUYER_DUPLICATE', {
      code: 'Check that the code is unique.',
      name: 'Check that the name is unique among active buyers.'
    });
  }
  throw error;
}

export async function listBuyers(
  userId: string,
  workspaceId: string,
  input?: CrmListInput
): Promise<CrmListResult<BuyerView>> {
  requireUuid(workspaceId);
  const access = await requireCrmAccess(userId, workspaceId, 'buyer', 'read', 'read');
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
    const total = await tx.buyer.count({ where });
    const page = clampPageAfterCount(total, filters.page, filters.pageSize);
    const buyers = await tx.buyer.findMany({
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * filters.pageSize,
      take: filters.pageSize
    });
    let contactCounts = new Map<string, number>();
    if (hasCrmPermission(access, 'contact', 'read') && buyers.length > 0) {
      const grouped = await tx.buyerContact.groupBy({
        by: ['buyerId'],
        where: { workspaceId, buyerId: { in: buyers.map((buyer) => buyer.id) }, isActive: true },
        _count: { id: true }
      });
      contactCounts = new Map(grouped.map((row) => [row.buyerId, row._count.id]));
    }
    return {
      items: buyers.map((buyer) =>
        mapBuyer(buyer, hasCrmPermission(access, 'contact', 'read') ? contactCounts.get(buyer.id) ?? 0 : undefined)
      ),
      total,
      page,
      pageSize: filters.pageSize,
      search: filters.search,
      status: filters.status
    };
  });
}

export async function listBuyerOptions(userId: string, workspaceId: string): Promise<BuyerOption[]> {
  requireUuid(workspaceId);
  await requireCrmAccess(userId, workspaceId, 'buyer', 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) =>
    tx.buyer.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, code: true, name: true }
    })
  );
}

export async function getBuyer(userId: string, workspaceId: string, buyerId: string): Promise<BuyerView> {
  requireUuid(workspaceId);
  requireUuid(buyerId, 'The buyer could not be found.');
  const access = await requireCrmAccess(userId, workspaceId, 'buyer', 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) => {
    const buyer = await tx.buyer.findFirst({ where: { id: buyerId, workspaceId } });
    if (!buyer) throw new NotFoundError('The buyer could not be found in this workspace.');
    let contactCount: number | undefined;
    if (hasCrmPermission(access, 'contact', 'read')) {
      contactCount = await tx.buyerContact.count({ where: { workspaceId, buyerId, isActive: true } });
    }
    return mapBuyer(buyer, contactCount);
  });
}

export async function createBuyer(
  userId: string,
  workspaceId: string,
  input: BuyerInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  await requireCrmAccess(userId, workspaceId, 'buyer', 'create', 'write');
  const data = parseBuyerInput(input);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const duplicateCode = await tx.buyer.findFirst({
        where: { workspaceId, code: { equals: data.code, mode: 'insensitive' } },
        select: { id: true }
      });
      if (duplicateCode) {
        throw new ConflictError('A buyer with this code already exists in this workspace.', 'BUYER_CODE_TAKEN', {
          code: 'This buyer code is already in use.'
        });
      }
      const duplicateName = await tx.buyer.findFirst({
        where: {
          workspaceId,
          status: { not: 'ARCHIVED' },
          name: { equals: data.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError('An active buyer with this name already exists in this workspace.', 'BUYER_NAME_TAKEN', {
          name: 'An active buyer with this name already exists.'
        });
      }
      const buyer = await tx.buyer.create({
        data: {
          workspaceId,
          code: data.code,
          name: data.name,
          countryCode: data.countryCode,
          address: data.address,
          website: data.website,
          paymentTerms: data.paymentTerms,
          incoterms: data.incoterms,
          instructions: data.instructions,
          createdBy: userId
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.buyer_created',
        entityType: 'BUYER',
        entityId: buyer.id,
        afterData: auditData(buyer)
      });
      return { id: buyer.id };
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

export async function updateBuyer(
  userId: string,
  workspaceId: string,
  buyerId: string,
  input: BuyerInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(buyerId, 'The buyer could not be found.');
  await requireCrmAccess(userId, workspaceId, 'buyer', 'update', 'write');
  const data = parseBuyerInput(input);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const buyer = await tx.buyer.findFirst({ where: { id: buyerId, workspaceId } });
      if (!buyer) throw new NotFoundError('The buyer could not be found in this workspace.');
      if (buyer.status === 'ARCHIVED') {
        throw new ConflictError('Restore this buyer before editing it.', 'BUYER_ARCHIVED');
      }
      const duplicateCode = await tx.buyer.findFirst({
        where: {
          workspaceId,
          id: { not: buyerId },
          code: { equals: data.code, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateCode) {
        throw new ConflictError('A buyer with this code already exists in this workspace.', 'BUYER_CODE_TAKEN', {
          code: 'This buyer code is already in use.'
        });
      }
      const duplicateName = await tx.buyer.findFirst({
        where: {
          workspaceId,
          id: { not: buyerId },
          status: { not: 'ARCHIVED' },
          name: { equals: data.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError('An active buyer with this name already exists in this workspace.', 'BUYER_NAME_TAKEN', {
          name: 'An active buyer with this name already exists.'
        });
      }
      const updated = await tx.buyer.update({
        where: { id: buyerId },
        data: {
          code: data.code,
          name: data.name,
          countryCode: data.countryCode,
          address: data.address,
          website: data.website,
          paymentTerms: data.paymentTerms,
          incoterms: data.incoterms,
          instructions: data.instructions
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.buyer_updated',
        entityType: 'BUYER',
        entityId: buyerId,
        beforeData: auditData(buyer),
        afterData: auditData(updated)
      });
      return { id: buyerId };
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

export async function archiveBuyer(userId: string, workspaceId: string, buyerId: string): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(buyerId, 'The buyer could not be found.');
  await requireCrmAccess(userId, workspaceId, 'buyer', 'archive', 'write');
  await withTenant(workspaceId, userId, async (tx) => {
    const buyer = await tx.buyer.findFirst({ where: { id: buyerId, workspaceId } });
    if (!buyer) throw new NotFoundError('The buyer could not be found in this workspace.');
    if (buyer.status === 'ARCHIVED') return;
    const updated = await tx.buyer.update({ where: { id: buyerId }, data: { status: 'ARCHIVED' } });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.buyer_archived',
      entityType: 'BUYER',
      entityId: buyerId,
      beforeData: auditData(buyer),
      afterData: auditData(updated)
    });
  });
}

export async function restoreBuyer(userId: string, workspaceId: string, buyerId: string): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(buyerId, 'The buyer could not be found.');
  await requireCrmAccess(userId, workspaceId, 'buyer', 'archive', 'write');
  try {
    await withTenant(workspaceId, userId, async (tx) => {
      const buyer = await tx.buyer.findFirst({ where: { id: buyerId, workspaceId } });
      if (!buyer) throw new NotFoundError('The buyer could not be found in this workspace.');
      if (buyer.status === 'ACTIVE') return;
      const duplicateName = await tx.buyer.findFirst({
        where: {
          workspaceId,
          id: { not: buyerId },
          status: { not: 'ARCHIVED' },
          name: { equals: buyer.name, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (duplicateName) {
        throw new ConflictError(
          'Another active buyer already uses this name. Rename that buyer or restore this record with a different name.',
          'BUYER_NAME_TAKEN',
          { name: 'An active buyer with this name already exists.' }
        );
      }
      const updated = await tx.buyer.update({ where: { id: buyerId }, data: { status: 'ACTIVE' } });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'crm.buyer_restored',
        entityType: 'BUYER',
        entityId: buyerId,
        beforeData: auditData(buyer),
        afterData: auditData(updated)
      });
    });
  } catch (error) {
    uniqueConflict(error);
  }
}

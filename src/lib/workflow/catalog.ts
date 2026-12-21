import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { requiredText, optionalText, isUniqueViolation } from '../crm/shared';
import { requireUuid } from '../team/shared';
import { seedWorkspaceWorkflowDefaults } from './defaults';
import {
  currencyField,
  hasPermission,
  logWorkflowEvent,
  optionalCurrencyField,
  requireWorkflowAccess,
  type WorkspaceMode
} from './shared';

export type ProductCategoryInput = {
  code: string;
  name: string;
  description?: string | null;
};

const categorySchema = z.object({
  code: requiredText(40, 'Category code').transform((value) => value.toUpperCase()),
  name: requiredText(120, 'Category name'),
  description: optionalText(1000, 'Description')
});

const templateLineSchema = z.object({
  category: requiredText(60, 'Line category').transform((value) => value.toUpperCase()),
  label: requiredText(160, 'Line label'),
  defaultUnit: optionalText(40, 'Unit'),
  isRequired: z.boolean().optional(),
  sortOrder: z.number().int().optional()
});

export type CostingTemplateInput = {
  name: string;
  categoryId?: string | null;
  description?: string | null;
  lines: Array<{
    category: string;
    label: string;
    defaultUnit?: string | null;
    isRequired?: boolean;
  }>;
};

const templateSchema = z.object({
  name: requiredText(160, 'Template name'),
  categoryId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid category.').nullable()
  ),
  description: optionalText(2000, 'Description'),
  lines: z
    .array(templateLineSchema)
    .min(1, 'Add at least one costing line.')
    .max(80, 'A template can have at most 80 lines.')
});

export type StyleInput = {
  buyerId: string;
  styleNo: string;
  name?: string | null;
  description?: string | null;
  categoryId?: string | null;
};

const styleSchema = z.object({
  buyerId: z.string().uuid('Select a buyer.'),
  styleNo: requiredText(80, 'Style number').transform((value) => value.toUpperCase()),
  name: optionalText(200, 'Style name'),
  description: optionalText(2000, 'Description'),
  categoryId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid category.').nullable()
  )
});

async function ensureDefaults(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  userId: string
): Promise<void> {
  const [categories, templates] = await Promise.all([
    tx.productCategory.count({ where: { workspaceId } }),
    tx.costingTemplate.count({ where: { workspaceId } })
  ]);
  if (categories === 0 || templates === 0) {
    await seedWorkspaceWorkflowDefaults(tx, workspaceId, userId);
  }
}

export async function listProductCategories(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'inquiry.read',
    feature: 'module.inquiry'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    await ensureDefaults(tx, workspaceId, userId);
    return tx.productCategory.findMany({
      where: { workspaceId, isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }]
    });
  });
}

export async function createProductCategory(userId: string, workspaceId: string, input: ProductCategoryInput) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.manage_template',
    feature: 'module.costing',
    mode: 'write'
  });
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const duplicate = await tx.productCategory.findFirst({
        where: { workspaceId, code: { equals: data.code, mode: 'insensitive' } },
        select: { id: true }
      });
      if (duplicate) throw new ConflictError('A category with this code already exists.', 'CATEGORY_CODE_TAKEN');
      const category = await tx.productCategory.create({
        data: {
          workspaceId,
          code: data.code,
          name: data.name,
          description: data.description,
          isSystem: false,
          isActive: true
        }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.product_category_created',
        eventType: 'PRODUCT_CATEGORY_CREATED',
        title: 'Product category created',
        summary: category.name + ' (' + category.code + ')',
        entityType: 'PRODUCT_CATEGORY',
        entityId: category.id,
        afterData: { code: category.code, name: category.name }
      });
      return category;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('A category with this code already exists.', 'CATEGORY_CODE_TAKEN');
    }
    throw error;
  }
}

export async function listBuyerCategories(userId: string, workspaceId: string, buyerId: string) {
  requireUuid(buyerId, 'The buyer could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'buyer.read', feature: 'module.crm' });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.buyerCategory.findMany({
      where: { workspaceId, buyerId },
      include: { category: true },
      orderBy: { createdAt: 'asc' }
    })
  );
}

export async function setBuyerCategories(userId: string, workspaceId: string, buyerId: string, categoryIds: string[]) {
  requireUuid(buyerId, 'The buyer could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'buyer.update',
    feature: 'module.crm',
    mode: 'write'
  });
  const uniqueIds = Array.from(new Set(categoryIds));
  return withTenant(workspaceId, userId, async (tx) => {
    const buyer = await tx.buyer.findFirst({ where: { id: buyerId, workspaceId } });
    if (!buyer) throw new NotFoundError('The buyer could not be found in this workspace.');
    await ensureDefaults(tx, workspaceId, userId);
    if (uniqueIds.length > 0) {
      const categories = await tx.productCategory.findMany({
        where: { workspaceId, id: { in: uniqueIds }, isActive: true },
        select: { id: true }
      });
      if (categories.length !== uniqueIds.length) {
        throw new ValidationError('One or more categories could not be found in this workspace.', {
          categoryIds: 'Select categories from this workspace.'
        });
      }
    }
    await tx.buyerCategory.deleteMany({ where: { workspaceId, buyerId, categoryId: { notIn: uniqueIds } } });
    for (const categoryId of uniqueIds) {
      await tx.buyerCategory.upsert({
        where: { buyerId_categoryId: { buyerId, categoryId } },
        create: { workspaceId, buyerId, categoryId },
        update: {}
      });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.buyer_categories_updated',
      eventType: 'BUYER_CATEGORIES_UPDATED',
      title: 'Buyer product categories updated',
      summary: buyer.name,
      entityType: 'BUYER',
      entityId: buyer.id,
      afterData: { categoryIds: uniqueIds }
    });
    return tx.buyerCategory.findMany({
      where: { workspaceId, buyerId },
      include: { category: true }
    });
  });
}

export async function listStyles(userId: string, workspaceId: string, buyerId?: string | null) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'inquiry.read', feature: 'module.inquiry' });
  return withTenant(workspaceId, userId, async (tx) => {
    if (buyerId) requireUuid(buyerId, 'The buyer could not be found.');
    return tx.style.findMany({
      where: { workspaceId, isActive: true, ...(buyerId ? { buyerId } : {}) },
      include: { buyer: { select: { id: true, name: true, code: true } }, category: true },
      orderBy: [{ styleNo: 'asc' }, { id: 'asc' }]
    });
  });
}

export async function createStyle(userId: string, workspaceId: string, input: StyleInput) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'inquiry.create',
    feature: 'module.inquiry',
    mode: 'write'
  });
  const parsed = styleSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const buyer = await tx.buyer.findFirst({ where: { id: data.buyerId, workspaceId } });
      if (!buyer) throw new NotFoundError('The buyer could not be found in this workspace.');
      if (buyer.status !== 'ACTIVE') {
        throw new ConflictError('Choose an active buyer for this style.', 'CRM_PARENT_ARCHIVED');
      }
      if (data.categoryId) {
        const category = await tx.productCategory.findFirst({
          where: { id: data.categoryId, workspaceId, isActive: true }
        });
        if (!category) {
          throw new ValidationError('Select a valid product category.', { categoryId: 'Category not found.' });
        }
      }
      const duplicate = await tx.style.findFirst({
        where: { workspaceId, buyerId: data.buyerId, styleNo: { equals: data.styleNo, mode: 'insensitive' } },
        select: { id: true }
      });
      if (duplicate) throw new ConflictError('This buyer already has a style with this number.', 'STYLE_TAKEN');
      const style = await tx.style.create({
        data: {
          workspaceId,
          buyerId: data.buyerId,
          styleNo: data.styleNo,
          name: data.name,
          description: data.description,
          categoryId: data.categoryId,
          isActive: true,
          createdBy: userId
        }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.style_created',
        eventType: 'STYLE_CREATED',
        title: 'Style created',
        summary: style.styleNo + (style.name ? ' — ' + style.name : ''),
        entityType: 'STYLE',
        entityId: style.id,
        afterData: { buyerId: style.buyerId, styleNo: style.styleNo, categoryId: style.categoryId }
      });
      return style;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError('This buyer already has a style with this number.', 'STYLE_TAKEN');
    throw error;
  }
}

export async function listCostingTemplates(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'costing.read', feature: 'module.costing' });
  return withTenant(workspaceId, userId, async (tx) => {
    await ensureDefaults(tx, workspaceId, userId);
    return tx.costingTemplate.findMany({
      where: { workspaceId, isActive: true },
      include: {
        category: true,
        lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }
      },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }]
    });
  });
}

export async function getCostingTemplate(userId: string, workspaceId: string, templateId: string) {
  requireUuid(templateId, 'The costing template could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'costing.read', feature: 'module.costing' });
  return withTenant(workspaceId, userId, async (tx) => {
    const template = await tx.costingTemplate.findFirst({
      where: { id: templateId, workspaceId },
      include: { category: true, lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } }
    });
    if (!template) throw new NotFoundError('The costing template could not be found in this workspace.');
    return template;
  });
}

async function validateTemplateInput(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  input: CostingTemplateInput
) {
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  if (data.categoryId) {
    const category = await tx.productCategory.findFirst({
      where: { id: data.categoryId, workspaceId, isActive: true }
    });
    if (!category) {
      throw new ValidationError('Select a valid product category.', { categoryId: 'Category not found.' });
    }
  }
  const seenLabels = new Set<string>();
  const lines = data.lines.map((line, index) => {
    const key = line.category + '|' + line.label.toLowerCase();
    if (seenLabels.has(key)) {
      throw new ValidationError('Each costing line must be unique inside the template.', {
        lines: 'Duplicate costing line: ' + line.label
      });
    }
    seenLabels.add(key);
    return {
      category: line.category,
      label: line.label,
      defaultUnit: line.defaultUnit,
      isRequired: line.isRequired ?? false,
      sortOrder: line.sortOrder ?? index + 1
    };
  });
  return { ...data, lines };
}

async function createTemplateInTx(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  userId: string,
  input: CostingTemplateInput
) {
  await ensureDefaults(tx, workspaceId, userId);
  const data = await validateTemplateInput(tx, workspaceId, input);
  const duplicate = await tx.costingTemplate.findFirst({
    where: { workspaceId, isActive: true, name: { equals: data.name, mode: 'insensitive' } },
    select: { id: true }
  });
  if (duplicate) throw new ConflictError('An active costing template with this name already exists.', 'TEMPLATE_NAME_TAKEN');
  const template = await tx.costingTemplate.create({
    data: {
      workspaceId,
      categoryId: data.categoryId,
      name: data.name,
      description: data.description,
      version: 1,
      isSystem: false,
      isActive: true,
      createdBy: userId,
      lines: {
        create: data.lines.map((line) => ({
          workspaceId,
          category: line.category,
          label: line.label,
          defaultUnit: line.defaultUnit,
          isRequired: line.isRequired,
          sortOrder: line.sortOrder
        }))
      }
    },
    include: { lines: { orderBy: { sortOrder: 'asc' } }, category: true }
  });
  await logWorkflowEvent(tx, {
    workspaceId,
    actorUserId: userId,
    action: 'workflow.costing_template_created',
    eventType: 'COSTING_TEMPLATE_CREATED',
    title: 'Costing template created',
    summary: template.name,
    entityType: 'COSTING_TEMPLATE',
    entityId: template.id,
    afterData: { name: template.name, categoryId: template.categoryId, lines: template.lines.length }
  });
  return template;
}

export async function createCostingTemplate(userId: string, workspaceId: string, input: CostingTemplateInput) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.manage_template',
    feature: 'module.costing',
    mode: 'write'
  });
  try {
    return await withTenant(workspaceId, userId, async (tx) => createTemplateInTx(tx, workspaceId, userId, input));
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('An active costing template with this name already exists.', 'TEMPLATE_NAME_TAKEN');
    }
    throw error;
  }
}

export async function cloneCostingTemplate(
  userId: string,
  workspaceId: string,
  templateId: string,
  input: { name: string; categoryId?: string | null; description?: string | null }
) {
  requireUuid(templateId, 'The costing template could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.manage_template',
    feature: 'module.costing',
    mode: 'write'
  });
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const source = await tx.costingTemplate.findFirst({
        where: { id: templateId, workspaceId },
        include: { lines: { orderBy: { sortOrder: 'asc' } } }
      });
      if (!source) throw new NotFoundError('The costing template could not be found in this workspace.');
      return createTemplateInTx(tx, workspaceId, userId, {
        name: input.name,
        categoryId: input.categoryId ?? source.categoryId,
        description: input.description ?? source.description,
        lines: source.lines.map((line) => ({
          category: line.category,
          label: line.label,
          defaultUnit: line.defaultUnit,
          isRequired: line.isRequired
        }))
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('An active costing template with this name already exists.', 'TEMPLATE_NAME_TAKEN');
    }
    throw error;
  }
}

export async function listBuyerOptions(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'inquiry.read', feature: 'module.inquiry' });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.buyer.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      select: { id: true, code: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }]
    })
  );
}

export async function listFactoryOptions(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'inquiry.read', feature: 'module.inquiry' });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.factory.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      select: { id: true, code: true, name: true, isOwnFactory: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }]
    })
  );
}

export async function listSuppressibleCategories(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'inquiry.read', feature: 'module.inquiry' });
  return withTenant(workspaceId, userId, async (tx) => {
    await ensureDefaults(tx, workspaceId, userId);
    return tx.productCategory.findMany({
      where: { workspaceId, isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }]
    });
  });
}

export function workspaceModeOptions(mode: WorkspaceMode): WorkspaceMode {
  return mode;
}

export function canManageTemplates(permissionSet: Set<string>): boolean {
  return permissionSet.has('costing.manage_template');
}

export function canReadPurchasing(permissionSet: Set<string>): boolean {
  return permissionSet.has('factory_quotation.read') && permissionSet.has('rfq.read');
}

export { hasPermission, currencyField, optionalCurrencyField };

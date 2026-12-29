import { Prisma } from 'gmms-prisma-sqlite';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import { seedWorkspaceWorkflowDefaults } from './defaults';
import { changeInquiryStatus } from './inquiries';
import {
  assertTransition,
  currencyField,
  logWorkflowEvent,
  optionalNumber,
  requiredNumber,
  requireWorkflowAccess,
  round4,
  toDecimal
} from './shared';

export const COSTING_STATUSES = ['DRAFT', 'INTERNAL_REVIEW', 'APPROVED', 'REJECTED', 'SUPERSEDED'] as const;
export type CostingStatus = (typeof COSTING_STATUSES)[number];

const COSTING_TRANSITIONS: Record<CostingStatus, readonly CostingStatus[]> = {
  DRAFT: ['INTERNAL_REVIEW'],
  INTERNAL_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: ['SUPERSEDED'],
  REJECTED: [],
  SUPERSEDED: []
};

export type CostingLineInput = {
  category: string;
  label: string;
  consumption?: number | string | null;
  unit?: string | null;
  unitCost?: number | string | null;
  isIncluded?: boolean;
  sortOrder?: number | null;
  notes?: string | null;
  supplierId?: string | null;
};

export type CostingVersionUpdateInput = {
  currency?: string;
  quantity?: number | string | null;
  buyerTargetPrice?: number | string | null;
  factoryTargetPrice?: number | string | null;
  profitMarginPercent?: number | string | null;
  commissionPercent?: number | string | null;
  serviceCharge?: number | string | null;
  remarks?: string | null;
  lines?: CostingLineInput[];
};

const lineSchema = z.object({
  category: requiredText(60, 'Cost category').transform((value) => value.toUpperCase()),
  label: requiredText(160, 'Cost line label'),
  consumption: optionalNumber('Consumption', { min: 0, max: 999999999999 }),
  unit: optionalText(40, 'Unit'),
  unitCost: optionalNumber('Unit cost', { min: 0, max: 999999999999 }),
  isIncluded: z.boolean().optional(),
  sortOrder: z.number().int().optional().nullable(),
  notes: optionalText(1000, 'Line notes'),
  supplierId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid supplier.').nullable()
  )
});

const updateSchema = z.object({
  currency: currencyField.optional(),
  quantity: optionalNumber('Quantity', { positive: true, max: 999999999999 }).optional(),
  buyerTargetPrice: optionalNumber('Buyer target price', { min: 0, max: 999999999999 }).optional(),
  factoryTargetPrice: optionalNumber('Factory target price', { min: 0, max: 999999999999 }).optional(),
  profitMarginPercent: optionalNumber('Profit margin', { min: 0, max: 1000 }).optional(),
  commissionPercent: optionalNumber('Commission', { min: 0, max: 100 }).optional(),
  serviceCharge: optionalNumber('Service charge', { min: 0, max: 999999999999 }).optional(),
  remarks: optionalText(5000, 'Remarks'),
  lines: z.array(lineSchema).max(100, 'A costing version can have at most 100 lines.').optional()
});

const sheetCreateSchema = z.object({
  inquiryId: z.string().uuid('Select an inquiry.'),
  templateId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid costing template.').nullable()
  ),
  title: optionalText(200, 'Sheet title')
});

export type CostingSheetCreateInput = z.infer<typeof sheetCreateSchema>;

function parseUpdate(input: CostingVersionUpdateInput) {
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

export async function createCostingSheet(userId: string, workspaceId: string, input: CostingSheetCreateInput) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.create',
    feature: 'module.costing',
    mode: 'write'
  });
  const parsed = sheetCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({ where: { id: data.inquiryId, workspaceId } });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    if (inquiry.status === 'CONFIRMED' || inquiry.status === 'REJECTED') {
      throw new ConflictError('Cannot create a costing sheet for a closed inquiry.', 'INQUIRY_LOCKED');
    }
    let template = null;
    if (data.templateId) {
      template = await tx.costingTemplate.findFirst({
        where: { id: data.templateId, workspaceId, isActive: true },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } }
      });
      if (!template) {
        throw new ValidationError('Select an active costing template from this workspace.', {
          templateId: 'Template not found in this workspace.'
        });
      }
      if (template.categoryId && template.categoryId !== inquiry.categoryId) {
        throw new ValidationError('This costing template belongs to a different product category.', {
          templateId: 'Choose a template for the inquiry category or a general template.'
        });
      }
    } else {
      const existingTemplates = await tx.costingTemplate.count({ where: { workspaceId } });
      if (existingTemplates === 0) await seedWorkspaceWorkflowDefaults(tx, workspaceId, userId);
      template = await tx.costingTemplate.findFirst({
        where: {
          workspaceId,
          isActive: true,
          OR: [{ categoryId: inquiry.categoryId }, { categoryId: null }]
        },
        orderBy: [{ categoryId: 'desc' }, { isSystem: 'desc' }, { name: 'asc' }],
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } }
      });
      if (!template) {
        template = await tx.costingTemplate.findFirst({
          where: { workspaceId, isActive: true },
          orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
          include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } }
        });
      }
      if (!template) {
        throw new ConflictError('No costing template is configured for this workspace.', 'NO_COSTING_TEMPLATE');
      }
    }

    const sheet = await tx.costingSheet.create({
      data: {
        workspaceId,
        inquiryId: inquiry.id,
        title: data.title ?? inquiry.styleNo + ' costing',
        type: 'INQUIRY',
        templateId: template.id,
        currentVersionNo: 1,
        createdBy: userId
      }
    });
    const version = await tx.costingVersion.create({
      data: {
        workspaceId,
        costingSheetId: sheet.id,
        versionNo: 1,
        currency: inquiry.currency,
        quantity: inquiry.quantity,
        buyerTargetPrice: inquiry.targetFob,
        factoryTargetPrice: null,
        subtotal: '0',
        profitMarginPercent: '0',
        finalFob: '0',
        commissionPercent: '0',
        serviceCharge: '0',
        status: 'DRAFT',
        remarks: null,
        createdBy: userId,
        lines: {
          create: template.lines.map((line) => ({
            workspaceId,
            category: line.category,
            label: line.label,
            unit: line.defaultUnit,
            amount: '0',
            isIncluded: true,
            sortOrder: line.sortOrder
          }))
        }
      }
    });
    if (inquiry.status === 'NEW' || inquiry.status === 'UNDER_REVIEW') {
      await changeInquiryStatus(
        tx,
        workspaceId,
        userId,
        inquiry.id,
        'COSTING_IN_PROGRESS',
        'Costing sheet created',
        'INQUIRY_STATUS_CHANGED'
      );
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.costing_sheet_created',
      eventType: 'COSTING_SHEET_CREATED',
      title: 'Costing sheet created for ' + inquiry.reference,
      summary: template.name,
      inquiryId: inquiry.id,
      entityType: 'COSTING_SHEET',
      entityId: sheet.id,
      afterData: { sheetId: sheet.id, versionId: version.id, templateId: template.id }
    });
    return { id: sheet.id, versionId: version.id };
  });
}

export async function listCostingSheets(userId: string, workspaceId: string, inquiryId?: string | null) {
  if (inquiryId) requireUuid(inquiryId, 'The inquiry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'costing.read', feature: 'module.costing' });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.costingSheet.findMany({
      where: { workspaceId, ...(inquiryId ? { inquiryId } : {}) },
      include: {
        inquiry: {
          select: {
            id: true,
            reference: true,
            styleNo: true,
            quantity: true,
            targetFob: true,
            currency: true,
            targetDeliveryDate: true,
            buyer: { select: { name: true } },
            category: { select: { id: true, name: true } }
          }
        },
        template: { select: { id: true, name: true } },
        versions: { orderBy: { versionNo: 'desc' } }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }]
    })
  );
}

export async function getCostingSheet(userId: string, workspaceId: string, sheetId: string) {
  requireUuid(sheetId, 'The costing sheet could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'costing.read', feature: 'module.costing' });
  return withTenant(workspaceId, userId, async (tx) => {
    const sheet = await tx.costingSheet.findFirst({
      where: { id: sheetId, workspaceId },
      include: {
        inquiry: {
          select: {
            id: true,
            reference: true,
            styleNo: true,
            description: true,
            quantity: true,
            currency: true,
            targetFob: true,
            targetDeliveryDate: true,
            buyer: { select: { id: true, name: true, code: true } },
            category: { select: { id: true, name: true } }
          }
        },
        template: { include: { lines: { orderBy: { sortOrder: 'asc' } } } },
        versions: {
          orderBy: { versionNo: 'desc' },
          include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } }
        }
      }
    });
    if (!sheet) throw new NotFoundError('The costing sheet could not be found in this workspace.');
    return sheet;
  });
}

export async function getCostingVersion(userId: string, workspaceId: string, versionId: string) {
  requireUuid(versionId, 'The costing version could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'costing.read', feature: 'module.costing' });
  return withTenant(workspaceId, userId, async (tx) => {
    const version = await tx.costingVersion.findFirst({
      where: { id: versionId, workspaceId },
      include: {
        lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
        sheet: {
          include: {
            inquiry: {
              select: {
                id: true,
                reference: true,
                styleNo: true,
                description: true,
                quantity: true,
                currency: true,
                targetFob: true,
                buyer: { select: { id: true, name: true, code: true } },
                category: { select: { id: true, name: true } }
              }
            },
            template: { select: { id: true, name: true } },
            versions: { orderBy: { versionNo: 'desc' }, select: { id: true, versionNo: true, status: true } }
          }
        },
        quotationVersions: {
          select: { id: true, quotationId: true, versionNo: true, status: true, quotation: { select: { id: true, reference: true } } }
        }
      }
    });
    if (!version) throw new NotFoundError('The costing version could not be found in this workspace.');
    return version;
  });
}

export function calculateCostingTotals(
  lines: Array<{ amount: Prisma.Decimal; isIncluded: boolean }>,
  profitMarginPercent: Prisma.Decimal,
  serviceCharge: Prisma.Decimal
): { subtotal: Prisma.Decimal; finalFob: Prisma.Decimal } {
  let subtotal = new Prisma.Decimal(0);
  for (const line of lines) {
    if (line.isIncluded) subtotal = subtotal.plus(line.amount);
  }
  subtotal = round4(subtotal);
  const factor = new Prisma.Decimal(1).plus(profitMarginPercent.div(100));
  const finalFob = round4(subtotal.plus(serviceCharge).times(factor));
  return { subtotal, finalFob };
}

export async function updateCostingVersion(
  userId: string,
  workspaceId: string,
  versionId: string,
  input: CostingVersionUpdateInput
) {
  requireUuid(versionId, 'The costing version could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.update',
    feature: 'module.costing',
    mode: 'write'
  });
  const data = parseUpdate(input);
  return withTenant(workspaceId, userId, async (tx) => {
    const existing = await tx.costingVersion.findFirst({
      where: { id: versionId, workspaceId },
      include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }, sheet: true }
    });
    if (!existing) throw new NotFoundError('The costing version could not be found in this workspace.');
    if (existing.status !== 'DRAFT') {
      throw new ConflictError(
        'Only draft costing versions can be edited. Create a new revision to change a submitted or approved version.',
        'COSTING_VERSION_LOCKED'
      );
    }
    const currency = data.currency ?? existing.currency;
    const quantity = data.quantity === undefined ? existing.quantity : data.quantity;
    const buyerTargetPrice =
      data.buyerTargetPrice === undefined
        ? existing.buyerTargetPrice
        : data.buyerTargetPrice === null
          ? null
          : new Prisma.Decimal(data.buyerTargetPrice);
    const factoryTargetPrice =
      data.factoryTargetPrice === undefined
        ? existing.factoryTargetPrice
        : data.factoryTargetPrice === null
          ? null
          : new Prisma.Decimal(data.factoryTargetPrice);
    const profitMarginPercent =
      data.profitMarginPercent === undefined
        ? existing.profitMarginPercent ?? new Prisma.Decimal(0)
        : data.profitMarginPercent === null
          ? new Prisma.Decimal(0)
          : new Prisma.Decimal(data.profitMarginPercent);
    const commissionPercent =
      data.commissionPercent === undefined
        ? existing.commissionPercent ?? new Prisma.Decimal(0)
        : data.commissionPercent === null
          ? new Prisma.Decimal(0)
          : new Prisma.Decimal(data.commissionPercent);
    const serviceCharge =
      data.serviceCharge === undefined
        ? existing.serviceCharge ?? new Prisma.Decimal(0)
        : data.serviceCharge === null
          ? new Prisma.Decimal(0)
          : new Prisma.Decimal(data.serviceCharge);

    const nextLinesInput =
      data.lines !== undefined
        ? data.lines
        : existing.lines.map((line) => ({
            category: line.category,
            label: line.label,
            consumption: line.consumption?.toString() ?? null,
            unit: line.unit,
            unitCost: line.unitCost?.toString() ?? null,
            isIncluded: line.isIncluded,
            sortOrder: line.sortOrder,
            notes: line.notes,
            supplierId: line.supplierId
          }));

    if (nextLinesInput.length === 0) {
      throw new ValidationError('Add at least one costing line.', { lines: 'A costing version needs at least one line.' });
    }

    const supplierIds = Array.from(
      new Set(nextLinesInput.map((line) => line.supplierId).filter((value): value is string => typeof value === 'string'))
    );
    if (supplierIds.length > 0) {
      const suppliers = await tx.supplier.findMany({
        where: { workspaceId, id: { in: supplierIds } },
        select: { id: true }
      });
      if (suppliers.length !== supplierIds.length) {
        throw new ValidationError('One or more suppliers could not be found in this workspace.', {
          lines: 'Choose suppliers from this workspace.'
        });
      }
    }

    const computedLines = nextLinesInput.map((line, index) => {
      const isIncluded = line.isIncluded ?? true;
      const consumption = line.consumption === null || line.consumption === undefined ? null : toDecimal(line.consumption);
      const unitCost = line.unitCost === null || line.unitCost === undefined ? null : toDecimal(line.unitCost);
      if (isIncluded && (consumption === null || unitCost === null)) {
        throw new ValidationError('Included cost lines need both consumption and unit cost.', {
          lines: 'Line "' + line.label + '" needs consumption and unit cost.'
        });
      }
      const amount = consumption !== null && unitCost !== null ? round4(consumption.times(unitCost)) : new Prisma.Decimal(0);
      return {
        category: line.category.trim().toUpperCase(),
        label: line.label.trim(),
        consumption,
        unit: line.unit?.trim() || null,
        unitCost,
        amount,
        isIncluded,
        sortOrder: line.sortOrder ?? index + 1,
        notes: line.notes ?? null,
        supplierId: line.supplierId ?? null
      };
    });
    const totals = calculateCostingTotals(computedLines, profitMarginPercent, serviceCharge);

    await tx.costingLine.deleteMany({ where: { workspaceId, costingVersionId: versionId } });
    await tx.costingLine.createMany({
      data: computedLines.map((line) => ({
        workspaceId,
        costingVersionId: versionId,
        category: line.category,
        label: line.label,
        consumption: line.consumption,
        unit: line.unit,
        unitCost: line.unitCost,
        amount: line.amount,
        isIncluded: line.isIncluded,
        sortOrder: line.sortOrder,
        notes: line.notes,
        supplierId: line.supplierId
      }))
    });
    const updated = await tx.costingVersion.update({
      where: { id: versionId },
      data: {
        currency,
        quantity,
        buyerTargetPrice,
        factoryTargetPrice,
        profitMarginPercent,
        commissionPercent,
        serviceCharge,
        subtotal: totals.subtotal,
        finalFob: totals.finalFob,
        remarks: data.remarks === undefined ? existing.remarks : data.remarks
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.costing_version_updated',
      eventType: 'COSTING_VERSION_UPDATED',
      title: 'Costing draft updated (v' + existing.versionNo + ')',
      summary: 'Subtotal ' + totals.subtotal.toString() + ' ' + currency + ', final FOB ' + totals.finalFob.toString(),
      inquiryId: existing.sheet.inquiryId,
      entityType: 'COSTING_VERSION',
      entityId: versionId,
      beforeData: {
        subtotal: existing.subtotal.toString(),
        finalFob: existing.finalFob?.toString() ?? null,
        profitMarginPercent: existing.profitMarginPercent?.toString() ?? null
      },
      afterData: {
        versionNo: updated.versionNo,
        currency,
        subtotal: totals.subtotal.toString(),
        profitMarginPercent: profitMarginPercent.toString(),
        commissionPercent: commissionPercent.toString(),
        serviceCharge: serviceCharge.toString(),
        finalFob: totals.finalFob.toString(),
        lineCount: computedLines.length
      }
    });
    return { id: updated.id, subtotal: totals.subtotal, finalFob: totals.finalFob };
  });
}

export async function createCostingRevision(
  userId: string,
  workspaceId: string,
  sheetId: string,
  input?: { sourceVersionId?: string | null }
) {
  requireUuid(sheetId, 'The costing sheet could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.update',
    feature: 'module.costing',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const sheet = await tx.costingSheet.findFirst({
      where: { id: sheetId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' }, include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } } } }
    });
    if (!sheet) throw new NotFoundError('The costing sheet could not be found in this workspace.');
    const latest = sheet.versions[0];
    if (!latest) throw new NotFoundError('The costing sheet has no version to revise.');
    if (latest.status === 'DRAFT' || latest.status === 'INTERNAL_REVIEW') {
      throw new ConflictError(
        'Finish or resolve the current draft or review before creating another costing revision.',
        'COSTING_VERSION_OPEN'
      );
    }
    const source = input?.sourceVersionId
      ? sheet.versions.find((version) => version.id === input.sourceVersionId)
      : latest;
    if (!source) throw new NotFoundError('The source costing version could not be found on this sheet.');
    const nextVersionNo = Math.max(...sheet.versions.map((version) => version.versionNo)) + 1;
    const version = await tx.costingVersion.create({
      data: {
        workspaceId,
        costingSheetId: sheet.id,
        versionNo: nextVersionNo,
        currency: source.currency,
        quantity: source.quantity,
        buyerTargetPrice: source.buyerTargetPrice,
        factoryTargetPrice: source.factoryTargetPrice,
        subtotal: source.subtotal,
        profitMarginPercent: source.profitMarginPercent,
        finalFob: source.finalFob,
        commissionPercent: source.commissionPercent,
        serviceCharge: source.serviceCharge,
        status: 'DRAFT',
        remarks: source.remarks,
        createdBy: userId,
        lines: {
          create: source.lines.map((line) => ({
            workspaceId,
            category: line.category,
            label: line.label,
            consumption: line.consumption,
            unit: line.unit,
            unitCost: line.unitCost,
            amount: line.amount,
            isIncluded: line.isIncluded,
            sortOrder: line.sortOrder,
            notes: line.notes,
            supplierId: line.supplierId
          }))
        }
      }
    });
    await tx.costingSheet.update({
      where: { id: sheet.id },
      data: { currentVersionNo: nextVersionNo }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.costing_revision_created',
      eventType: 'COSTING_REVISION_CREATED',
      title: 'Costing revision v' + nextVersionNo + ' created',
      summary: 'Based on v' + source.versionNo + ' (' + source.status + ')',
      inquiryId: sheet.inquiryId,
      entityType: 'COSTING_VERSION',
      entityId: version.id,
      metadata: { sourceVersionId: source.id, sourceVersionNo: source.versionNo }
    });
    return { id: sheet.id, versionId: version.id, versionNo: nextVersionNo };
  });
}

function recalcVersionLines(lines: Array<{ amount: Prisma.Decimal; isIncluded: boolean }>) {
  return calculateCostingTotals(lines, new Prisma.Decimal(0), new Prisma.Decimal(0));
}

export async function submitCostingVersion(userId: string, workspaceId: string, versionId: string) {
  requireUuid(versionId, 'The costing version could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.submit',
    feature: 'module.costing',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const version = await tx.costingVersion.findFirst({
      where: { id: versionId, workspaceId },
      include: { lines: true, sheet: { include: { inquiry: true } } }
    });
    if (!version) throw new NotFoundError('The costing version could not be found in this workspace.');
    assertTransition(version.status, 'INTERNAL_REVIEW', COSTING_TRANSITIONS, 'Costing version');
    const included = version.lines.filter((line) => line.isIncluded);
    if (included.length === 0) {
      throw new ValidationError('Include at least one cost line before submitting for approval.', {
        lines: 'At least one included cost line is required.'
      });
    }
    const subtotal = included.reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0));
    const roundedSubtotal = round4(subtotal);
    const margin = version.profitMarginPercent ?? new Prisma.Decimal(0);
    const service = version.serviceCharge ?? new Prisma.Decimal(0);
    const factor = new Prisma.Decimal(1).plus(margin.div(100));
    const finalFob = round4(roundedSubtotal.plus(service).times(factor));
    const updated = await tx.costingVersion.update({
      where: { id: version.id },
      data: {
        subtotal: roundedSubtotal,
        finalFob,
        status: 'INTERNAL_REVIEW',
        submittedAt: new Date()
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.costing_submitted',
      eventType: 'COSTING_SUBMITTED',
      title: 'Costing v' + version.versionNo + ' submitted for approval',
      summary: 'Final FOB ' + finalFob.toString() + ' ' + version.currency,
      inquiryId: version.sheet.inquiryId,
      entityType: 'COSTING_VERSION',
      entityId: version.id,
      beforeData: { status: version.status },
      afterData: { status: updated.status, subtotal: roundedSubtotal.toString(), finalFob: finalFob.toString() }
    });
    return { id: updated.id, status: updated.status, subtotal: roundedSubtotal, finalFob };
  });
}

export async function approveCostingVersion(userId: string, workspaceId: string, versionId: string) {
  requireUuid(versionId, 'The costing version could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.approve',
    feature: 'module.costing',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const version = await tx.costingVersion.findFirst({
      where: { id: versionId, workspaceId },
      include: { sheet: true }
    });
    if (!version) throw new NotFoundError('The costing version could not be found in this workspace.');
    assertTransition(version.status, 'APPROVED', COSTING_TRANSITIONS, 'Costing version');
    const now = new Date();
    await tx.costingVersion.updateMany({
      where: {
        workspaceId,
        costingSheetId: version.costingSheetId,
        id: { not: version.id },
        status: 'APPROVED'
      },
      data: { status: 'SUPERSEDED' }
    });
    const updated = await tx.costingVersion.update({
      where: { id: version.id },
      data: { status: 'APPROVED', approvedBy: userId, approvedAt: now, rejectedBy: null, rejectedAt: null }
    });
    await tx.costingSheet.update({
      where: { id: version.costingSheetId },
      data: { currentVersionNo: version.versionNo }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.costing_approved',
      eventType: 'COSTING_APPROVED',
      title: 'Costing v' + version.versionNo + ' approved',
      summary: 'Final FOB ' + updated.finalFob?.toString() + ' ' + updated.currency + ' on sheet ' + version.sheet.title,
      inquiryId: version.sheet.inquiryId,
      entityType: 'COSTING_VERSION',
      entityId: version.id,
      beforeData: { status: version.status },
      afterData: { status: updated.status, finalFob: updated.finalFob?.toString() ?? null, approvedAt: now }
    });
    return { id: updated.id, status: updated.status };
  });
}

export async function rejectCostingVersion(userId: string, workspaceId: string, versionId: string, reason: string) {
  requireUuid(versionId, 'The costing version could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'costing.reject',
    feature: 'module.costing',
    mode: 'write'
  });
  const note = String(reason ?? '').trim();
  if (!note) throw new ValidationError('Enter a reason for rejecting the costing version.', { reason: 'Reason is required.' });
  if (note.length > 2000) throw new ValidationError('Rejection reason is too long.', { reason: 'Use at most 2000 characters.' });
  return withTenant(workspaceId, userId, async (tx) => {
    const version = await tx.costingVersion.findFirst({
      where: { id: versionId, workspaceId },
      include: { sheet: true }
    });
    if (!version) throw new NotFoundError('The costing version could not be found in this workspace.');
    assertTransition(version.status, 'REJECTED', COSTING_TRANSITIONS, 'Costing version');
    const now = new Date();
    const updated = await tx.costingVersion.update({
      where: { id: version.id },
      data: { status: 'REJECTED', rejectedBy: userId, rejectedAt: now, decisionNote: note }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.costing_rejected',
      eventType: 'COSTING_REJECTED',
      title: 'Costing v' + version.versionNo + ' rejected',
      summary: note,
      inquiryId: version.sheet.inquiryId,
      entityType: 'COSTING_VERSION',
      entityId: version.id,
      beforeData: { status: version.status },
      afterData: { status: updated.status, decisionNote: note }
    });
    return { id: updated.id, status: updated.status };
  });
}

export { recalcVersionLines };

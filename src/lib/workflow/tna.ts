import { Prisma } from 'gmms-prisma-sqlite';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { parseStringList, serializeStringList } from '../db/json-fields';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { isUniqueViolation, optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import { seedTnaDefaults } from './defaults';
import type { WorkspaceAccess } from '../auth/access';
import {
  hasPermission,
  logWorkflowEvent,
  requireWorkflowAccess
} from './shared';
import { getWorkspaceMemberNameMap } from './shared';
import {
  getPhase4TnaAlerts,
  phase4AlertMatches,
  type Phase4TnaAlert
} from './phase4-tna';
import {
  addDaysToDateString,
  applyRiskToViews,
  computeActivityView,
  computeTnaRisk,
  dateOnlyString,
  parseDateOnly,
  todayInTimeZone,
  type TnaActivityView,
  type TnaDerivedStatus,
  type TnaRiskResult
} from './tna-calc';

export const TNA_SECTIONS = ['CONFIRMATION', 'DEVELOPMENT', 'MATERIALS', 'SAMPLING', 'PRODUCTION', 'QUALITY', 'SHIPMENT', 'DOCUMENTS'] as const;
export const TNA_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED'] as const;
export const TNA_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const TNA_APPROVAL_STATES = ['NOT_REQUIRED', 'PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const;
export const TNA_OFFSET_BASES = ['ORDER_CONFIRMATION', 'SHIPMENT_DATE', 'DELIVERY_DATE'] as const;

const dateOnlySchema = z.preprocess(
  (value) => {
    if (value === undefined) return undefined;
    if (value === '' || value === null) return null;
    if (value instanceof Date) return dateOnlyString(value) ?? value;
    if (typeof value === 'string') return dateOnlyString(value) ?? value;
    return value;
  },
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.').nullable().optional()
);

const requiredDateOnlySchema = z.preprocess(
  (value) => {
    if (value instanceof Date) return dateOnlyString(value) ?? value;
    if (typeof value === 'string') return dateOnlyString(value) ?? value;
    return value;
  },
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.')
);

const optionalUuid = z.preprocess(
  (value) => (value === undefined ? undefined : value === '' || value === null ? null : value),
  z.string().uuid('Select a valid record.').nullable().optional()
);

const lineSchema = z.object({
  code: requiredText(80, 'Activity code').transform((value) => value.toUpperCase().replace(/[^A-Z0-9_]+/g, '_')),
  name: requiredText(200, 'Activity name'),
  section: requiredText(60, 'Section').transform((value) => value.toUpperCase()),
  department: optionalText(80, 'Department'),
  offsetDays: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? 0 : typeof value === 'string' ? Number(value) : value),
    z.number().int('Offset days must be a whole number.').min(-365, 'Offset cannot be less than -365 days.').max(365, 'Offset cannot exceed 365 days.')
  ),
  offsetBasis: z.enum(TNA_OFFSET_BASES).optional(),
  durationDays: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? 1 : typeof value === 'string' ? Number(value) : value),
    z.number().int('Duration must be a whole number.').min(0, 'Duration cannot be negative.').max(365, 'Duration cannot exceed 365 days.')
  ),
  isCritical: z.boolean().optional(),
  requiresBuyerApproval: z.boolean().optional(),
  defaultPriority: z.enum(TNA_PRIORITIES).optional(),
  dependsOnCodes: z
    .preprocess(
      (value) => {
        if (value === undefined || value === null || value === '') return [];
        if (Array.isArray(value)) return value;
        if (typeof value === 'string') return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
        return value;
      },
      z.array(z.string().trim().min(1).transform((item) => item.toUpperCase().replace(/[^A-Z0-9_]+/g, '_')))
    )
    .default([])
});

const templateSchema = z.object({
  name: requiredText(160, 'Template name'),
  categoryId: optionalUuid,
  description: optionalText(2000, 'Description'),
  lines: z
    .array(lineSchema)
    .min(1, 'Add at least one T&A activity.')
    .max(120, 'A template can have at most 120 activities.')
});

export type TnaTemplateLineInput = z.input<typeof lineSchema>;
export type TnaTemplateInput = z.input<typeof templateSchema>;

function validateLineGraph(parsed: z.infer<typeof lineSchema>[]): void {
  const codes = new Set<string>();
  for (const line of parsed) {
    if (codes.has(line.code)) {
      throw new ValidationError('Activity codes must be unique within a template.', {
        lines: 'Duplicate activity code ' + line.code + '.'
      });
    }
    codes.add(line.code);
  }
  const byCode = new Map(parsed.map((line) => [line.code, line]));
  for (const line of parsed) {
    for (const dependency of line.dependsOnCodes) {
      if (dependency === line.code) {
        throw new ValidationError('An activity cannot depend on itself.', { lines: line.name + ' cannot depend on itself.' });
      }
      if (!byCode.has(dependency)) {
        throw new ValidationError('Every dependency must reference an activity in the same template.', {
          lines: line.name + ' depends on unknown activity ' + dependency + '.'
        });
      }
    }
  }
  // Cycle detection with three-colour DFS.
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (code: string) => {
    if (visited.has(code)) return;
    if (visiting.has(code)) {
      throw new ValidationError('Activity dependencies cannot form a cycle.', { lines: 'Remove the circular dependency around ' + code + '.' });
    }
    visiting.add(code);
    for (const dependency of byCode.get(code)?.dependsOnCodes ?? []) visit(dependency);
    visiting.delete(code);
    visited.add(code);
  };
  for (const line of parsed) visit(line.code);
}

function lineCreateData(workspaceId: string, templateId: string, line: z.infer<typeof lineSchema>, index: number) {
  return {
    workspaceId,
    templateId,
    code: line.code,
    name: line.name,
    section: line.section,
    department: line.department ?? 'MERCHANDISING',
    offsetDays: line.offsetDays,
    offsetBasis: line.offsetBasis ?? ('SHIPMENT_DATE' as const),
    durationDays: line.durationDays,
    isCritical: line.isCritical ?? false,
    requiresBuyerApproval: line.requiresBuyerApproval ?? false,
    defaultPriority: line.defaultPriority ?? ('MEDIUM' as const),
    dependsOnCodes: serializeStringList(line.dependsOnCodes),
    sortOrder: index + 1
  };
}

/** SQLite stores dependsOnCodes as JSON text; calculation and views expect string[]. */
function withDependencyCodes<T extends { dependsOnCodes: unknown }>(activity: T): Omit<T, 'dependsOnCodes'> & { dependsOnCodes: string[] } {
  return { ...activity, dependsOnCodes: parseStringList(activity.dependsOnCodes) };
}

/** Template lines have the same SQLite JSON-text shape as activities. */
function withTemplateLineCodes<T extends { lines: Array<{ dependsOnCodes: unknown }> }>(
  template: T
): Omit<T, 'lines'> & { lines: Array<Omit<T['lines'][number], 'dependsOnCodes'> & { dependsOnCodes: string[] }> } {
  return { ...template, lines: template.lines.map((line) => withDependencyCodes(line)) };
}

export async function listTnaTemplates(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'tna.read', feature: 'module.tna' });
  return withTenant(workspaceId, userId, async (tx) => {
    const count = await tx.tnaTemplate.count({ where: { workspaceId } });
    if (count === 0) await seedTnaDefaults(tx, workspaceId, userId);
    const templates = await tx.tnaTemplate.findMany({
      where: { workspaceId },
      include: {
        category: { select: { id: true, code: true, name: true } },
        _count: { select: { lines: true } },
        lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }
      },
      orderBy: [{ categoryId: 'asc' }, { name: 'asc' }]
    });
    return templates.map(withTemplateLineCodes);
  });
}

export async function getTnaTemplate(userId: string, workspaceId: string, templateId: string) {
  requireUuid(templateId, 'The T&A template could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'tna.read', feature: 'module.tna' });
  return withTenant(workspaceId, userId, async (tx) => {
    const count = await tx.tnaTemplate.count({ where: { workspaceId } });
    if (count === 0) await seedTnaDefaults(tx, workspaceId, userId);
    const template = await tx.tnaTemplate.findFirst({
      where: { id: templateId, workspaceId },
      include: {
        category: { select: { id: true, code: true, name: true } },
        lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }
      }
    });
    if (!template) throw new NotFoundError('The T&A template could not be found in this workspace.');
    return withTemplateLineCodes(template);
  });
}

export async function createTnaTemplate(userId: string, workspaceId: string, input: TnaTemplateInput) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'tna.manage_template',
    feature: 'module.tna',
    mode: 'write'
  });
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  validateLineGraph(data.lines);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      if (data.categoryId) {
        const category = await tx.productCategory.findFirst({ where: { id: data.categoryId, workspaceId }, select: { id: true } });
        if (!category) {
          throw new ValidationError('Select a category from this workspace.', { categoryId: 'Category not found.' });
        }
      }
      const template = await tx.tnaTemplate.create({
        data: {
          workspaceId,
          categoryId: data.categoryId ?? null,
          name: data.name,
          description: data.description ?? null,
          isSystem: false,
          isActive: true,
          createdBy: userId
        }
      });
      await tx.tnaTemplateLine.createMany({
        data: data.lines.map((line, index) => lineCreateData(workspaceId, template.id, line, index))
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.tna_template_created',
        eventType: 'TNA_TEMPLATE_CREATED',
        title: 'T&A template created',
        summary: template.name + ' - ' + data.lines.length + ' activities',
        entityType: 'TNA_TEMPLATE',
        entityId: template.id,
        afterData: { name: template.name, lineCount: data.lines.length, categoryId: template.categoryId }
      });
      return withTemplateLineCodes(
        await tx.tnaTemplate.findUniqueOrThrow({
          where: { id: template.id },
          include: {
            category: { select: { id: true, code: true, name: true } },
            lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }
          }
        })
      );
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('A T&A template with this name already exists.', 'TNA_TEMPLATE_NAME_TAKEN');
    }
    throw error;
  }
}

export async function updateTnaTemplate(userId: string, workspaceId: string, templateId: string, input: TnaTemplateInput) {
  requireUuid(templateId, 'The T&A template could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'tna.manage_template',
    feature: 'module.tna',
    mode: 'write'
  });
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  validateLineGraph(data.lines);
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const existing = await tx.tnaTemplate.findFirst({
        where: { id: templateId, workspaceId },
        include: { lines: true }
      });
      if (!existing) throw new NotFoundError('The T&A template could not be found in this workspace.');
      if (data.categoryId) {
        const category = await tx.productCategory.findFirst({ where: { id: data.categoryId, workspaceId }, select: { id: true } });
        if (!category) {
          throw new ValidationError('Select a category from this workspace.', { categoryId: 'Category not found.' });
        }
      }
      await tx.tnaTemplate.update({
        where: { id: existing.id },
        data: {
          name: data.name,
          categoryId: data.categoryId === undefined ? existing.categoryId : data.categoryId,
          description: data.description === undefined ? existing.description : data.description
        }
      });
      await tx.tnaTemplateLine.deleteMany({ where: { workspaceId, templateId: existing.id } });
      await tx.tnaTemplateLine.createMany({
        data: data.lines.map((line, index) => lineCreateData(workspaceId, existing.id, line, index))
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.tna_template_updated',
        eventType: 'TNA_TEMPLATE_UPDATED',
        title: 'T&A template updated',
        summary: data.name + ' - ' + data.lines.length + ' activities',
        entityType: 'TNA_TEMPLATE',
        entityId: existing.id,
        beforeData: { name: existing.name, lineCount: existing.lines.length, categoryId: existing.categoryId },
        afterData: { name: data.name, lineCount: data.lines.length, categoryId: data.categoryId ?? null }
      });
      return withTemplateLineCodes(
        await tx.tnaTemplate.findUniqueOrThrow({
          where: { id: existing.id },
          include: {
            category: { select: { id: true, code: true, name: true } },
            lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }
          }
        })
      );
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('A T&A template with this name already exists.', 'TNA_TEMPLATE_NAME_TAKEN');
    }
    throw error;
  }
}

export async function setTnaTemplateActive(userId: string, workspaceId: string, templateId: string, active: boolean) {
  requireUuid(templateId, 'The T&A template could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'tna.manage_template',
    feature: 'module.tna',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const existing = await tx.tnaTemplate.findFirst({ where: { id: templateId, workspaceId } });
    if (!existing) throw new NotFoundError('The T&A template could not be found in this workspace.');
    if (!active && existing.isSystem) {
      const otherActive = await tx.tnaTemplate.count({ where: { workspaceId, isActive: true, id: { not: existing.id } } });
      if (otherActive === 0) throw new ConflictError('At least one T&A template must remain active.', 'TNA_TEMPLATE_REQUIRED');
    }
    await tx.tnaTemplate.update({ where: { id: existing.id }, data: { isActive: active } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.tna_template_status_changed',
      eventType: 'TNA_TEMPLATE_STATUS_CHANGED',
      title: active ? 'T&A template activated' : 'T&A template deactivated',
      summary: existing.name,
      entityType: 'TNA_TEMPLATE',
      entityId: existing.id,
      beforeData: { isActive: existing.isActive },
      afterData: { isActive: active }
    });
    return withTemplateLineCodes(
      await tx.tnaTemplate.findUniqueOrThrow({
        where: { id: existing.id },
        include: {
          category: { select: { id: true, code: true, name: true } },
          lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }
        }
      })
    );
  });
}

type PlanOrderShape = {
  id: string;
  orderNo: string;
  categoryId: string | null;
  orderConfirmationDate: Date | null;
  shipmentDate: Date | null;
  deliveryDate: Date | null;
  assignedMerchandiserId: string;
  buyer: { id: string; name: string };
};

type PlanProductionShape = {
  id: string;
  productionOrderNo: string;
  shipmentDate: Date | null;
  deliveryDate: Date | null;
  assignedMerchandiserId: string | null;
  factory: { id: string; name: string };
};

type PlanSchedule = {
  template: { id: string; name: string } | null;
  anchorDateString: string;
  shipmentDateString: string;
  deliveryDateString: string;
  plannedDateByCode: Map<string, Date>;
  lines: Array<{
    id: string;
    code: string;
    name: string;
    section: string;
    department: string;
    offsetDays: number;
    offsetBasis: string;
    durationDays: number;
    isCritical: boolean;
    requiresBuyerApproval: boolean;
    defaultPriority: string;
    dependsOnCodes: string[];
    sortOrder: number;
  }>;
};

async function computePlanSchedule(
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    order: PlanOrderShape;
    production: PlanProductionShape;
    templateId?: string | null;
    timeZone?: string | null;
    now?: Date;
  }
): Promise<PlanSchedule> {
  const templateCount = await tx.tnaTemplate.count({ where: { workspaceId: input.workspaceId } });
  if (templateCount === 0) await seedTnaDefaults(tx, input.workspaceId, null);

  let template: { id: string; name: string } | null = null;
  if (input.templateId) {
    template = await tx.tnaTemplate.findFirst({
      where: { id: input.templateId, workspaceId: input.workspaceId },
      select: { id: true, name: true }
    });
    if (!template) throw new NotFoundError('The selected T&A template could not be found in this workspace.');
    const active = await tx.tnaTemplate.findFirst({
      where: { id: input.templateId, workspaceId: input.workspaceId, isActive: true },
      select: { id: true }
    });
    if (!active) throw new ConflictError('The selected T&A template is inactive.', 'TNA_TEMPLATE_INACTIVE');
  } else {
    if (input.order.categoryId) {
      template = await tx.tnaTemplate.findFirst({
        where: { workspaceId: input.workspaceId, categoryId: input.order.categoryId, isActive: true },
        orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, name: true }
      });
    }
    if (!template) {
      template = await tx.tnaTemplate.findFirst({
        where: { workspaceId: input.workspaceId, categoryId: null, isActive: true },
        orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, name: true }
      });
    }
    if (!template) {
      template = await tx.tnaTemplate.findFirst({
        where: { workspaceId: input.workspaceId, isActive: true },
        orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, name: true }
      });
    }
  }
  if (!template) throw new ConflictError('Add an active T&A template before generating a plan.', 'NO_TNA_TEMPLATE');

  const timeZone = input.timeZone ?? (await tx.workspace.findFirst({ where: { id: input.workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
  const anchorDateString =
    dateOnlyString(input.order.orderConfirmationDate) ??
    todayInTimeZone(timeZone, input.now ?? new Date());
  const shipmentDateString =
    dateOnlyString(input.production.shipmentDate) ??
    dateOnlyString(input.order.shipmentDate) ??
    dateOnlyString(input.production.deliveryDate) ??
    dateOnlyString(input.order.deliveryDate) ??
    addDaysToDateString(anchorDateString, 60);
  const deliveryDateString =
    dateOnlyString(input.production.deliveryDate) ??
    dateOnlyString(input.order.deliveryDate) ??
    shipmentDateString;

  const lines = (
    await tx.tnaTemplateLine.findMany({
      where: { workspaceId: input.workspaceId, templateId: template.id },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }]
    })
  ).map(withDependencyCodes);
  if (lines.length === 0) {
    throw new ConflictError('The selected T&A template has no activities.', 'TNA_TEMPLATE_EMPTY');
  }

  const plannedDateByCode = new Map<string, Date>();
  for (const line of lines) {
    let baseDate = anchorDateString;
    if (line.offsetBasis === 'SHIPMENT_DATE') baseDate = shipmentDateString;
    else if (line.offsetBasis === 'DELIVERY_DATE') baseDate = deliveryDateString;
    const plannedString = addDaysToDateString(baseDate, line.offsetDays);
    plannedDateByCode.set(line.code, parseDateOnly(plannedString)!);
  }

  return {
    template,
    anchorDateString,
    shipmentDateString,
    deliveryDateString,
    plannedDateByCode,
    lines
  };
}

export async function generateTnaPlanInTx(
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    orderId: string;
    productionOrderId: string;
    actorUserId: string | null;
    templateId?: string | null;
    timeZone?: string | null;
    now?: Date;
  }
): Promise<{ id: string; templateId: string | null; templateName: string; activityCount: number; created: boolean }> {
  const existing = await tx.tnaPlan.findFirst({
    where: { workspaceId: input.workspaceId, productionOrderId: input.productionOrderId },
    include: { activities: { select: { id: true } } }
  });
  if (existing) {
    return {
      id: existing.id,
      templateId: existing.templateId,
      templateName: existing.templateName,
      activityCount: existing.activities.length,
      created: false
    };
  }
  const production = await tx.productionOrder.findFirst({
    where: { id: input.productionOrderId, workspaceId: input.workspaceId },
    include: {
      factory: { select: { id: true, name: true } },
      order: {
        select: {
          id: true,
          orderNo: true,
          categoryId: true,
          orderConfirmationDate: true,
          shipmentDate: true,
          deliveryDate: true,
          assignedMerchandiserId: true,
          buyer: { select: { id: true, name: true } }
        }
      }
    }
  });
  if (!production) throw new NotFoundError('The production order could not be found in this workspace.');
  const order = production.order;
  const schedule = await computePlanSchedule(tx, {
    workspaceId: input.workspaceId,
    order: order as PlanOrderShape,
    production: production as unknown as PlanProductionShape,
    templateId: input.templateId,
    timeZone: input.timeZone,
    now: input.now
  });
  const plan = await tx.tnaPlan.create({
    data: {
      workspaceId: input.workspaceId,
      productionOrderId: production.id,
      orderId: order.id,
      templateId: schedule.template?.id ?? null,
      templateName: schedule.template?.name ?? 'T&A template',
      anchorDate: parseDateOnly(schedule.anchorDateString)!,
      shipmentDate: parseDateOnly(schedule.shipmentDateString),
      deliveryDate: parseDateOnly(schedule.deliveryDateString),
      generatedBy: input.actorUserId
    }
  });
  const responsibleUserId = production.assignedMerchandiserId ?? order.assignedMerchandiserId ?? null;
  await tx.tnaActivity.createMany({
    data: schedule.lines.map((line) => ({
      workspaceId: input.workspaceId,
      planId: plan.id,
      productionOrderId: production.id,
      orderId: order.id,
      templateLineId: line.id,
      code: line.code,
      name: line.name,
      section: line.section,
      department: line.department,
      sortOrder: line.sortOrder,
      plannedDate: schedule.plannedDateByCode.get(line.code) ?? null,
      responsibleUserId,
      status: 'NOT_STARTED' as const,
      priority: line.defaultPriority as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
      isCritical: line.isCritical,
      buyerApprovalState: line.requiresBuyerApproval ? ('PENDING' as const) : ('NOT_REQUIRED' as const),
      dependsOnCodes: serializeStringList(line.dependsOnCodes),
      durationDays: line.durationDays
    }))
  });
  await logWorkflowEvent(tx, {
    workspaceId: input.workspaceId,
    actorUserId: input.actorUserId,
    action: 'workflow.tna_plan_generated',
    eventType: 'TNA_PLAN_GENERATED',
    title: 'T&A plan generated for ' + production.productionOrderNo,
    summary: schedule.template?.name + ' - ' + schedule.lines.length + ' activities; anchor ' + schedule.anchorDateString,
    orderId: order.id,
    productionOrderId: production.id,
    entityType: 'TNA_PLAN',
    entityId: plan.id,
    afterData: {
      planId: plan.id,
      templateId: schedule.template?.id ?? null,
      templateName: schedule.template?.name ?? null,
      activityCount: schedule.lines.length,
      anchorDate: schedule.anchorDateString,
      shipmentDate: schedule.shipmentDateString
    }
  });
  return {
    id: plan.id,
    templateId: schedule.template?.id ?? null,
    templateName: schedule.template?.name ?? 'T&A template',
    activityCount: schedule.lines.length,
    created: true
  };
}

export async function regenerateTnaPlanInTx(
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    productionOrderId: string;
    actorUserId: string | null;
    templateId?: string | null;
    timeZone?: string | null;
    now?: Date;
  }
) {
  const { workspaceId, productionOrderId, actorUserId, templateId } = input;
  const timeZone =
    input.timeZone ??
    (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ??
    'UTC';
    const production = await tx.productionOrder.findFirst({
      where: { id: productionOrderId, workspaceId },
      include: {
        factory: { select: { id: true, name: true } },
        order: {
          select: {
            id: true,
            orderNo: true,
            categoryId: true,
            orderConfirmationDate: true,
            shipmentDate: true,
            deliveryDate: true,
            assignedMerchandiserId: true,
            buyer: { select: { id: true, name: true } }
          }
        },
        tnaPlan: true
      }
    });
    if (!production) throw new NotFoundError('The production order could not be found in this workspace.');
    if (!production.tnaPlan) {
      return generateTnaPlanInTx(tx, {
        workspaceId,
        orderId: production.orderId,
        productionOrderId: production.id,
        actorUserId: actorUserId,
        templateId: templateId ?? null,
        timeZone: timeZone
      });
    }
    const plan = production.tnaPlan;
    const schedule = await computePlanSchedule(tx, {
      workspaceId,
      order: production.order as PlanOrderShape,
      production: production as unknown as PlanProductionShape,
      templateId: templateId ?? plan.templateId,
      timeZone: timeZone
    });
    const existing = await tx.tnaActivity.findMany({ where: { workspaceId, planId: plan.id } });
    const existingByCode = new Map(existing.map((activity) => [activity.code, activity]));
    const templateCodes = new Set(schedule.lines.map((line) => line.code));
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const responsibleUserId = production.assignedMerchandiserId ?? production.order.assignedMerchandiserId ?? null;

    await tx.tnaPlan.update({
      where: { id: plan.id },
      data: {
        templateId: schedule.template?.id ?? null,
        templateName: schedule.template?.name ?? plan.templateName,
        anchorDate: parseDateOnly(schedule.anchorDateString)!,
        shipmentDate: parseDateOnly(schedule.shipmentDateString),
        deliveryDate: parseDateOnly(schedule.deliveryDateString),
        generatedBy: actorUserId
      }
    });

    for (const line of schedule.lines) {
      const plannedDate = schedule.plannedDateByCode.get(line.code) ?? null;
      const current = existingByCode.get(line.code);
      if (!current) {
        await tx.tnaActivity.create({
          data: {
            workspaceId,
            planId: plan.id,
            productionOrderId: production.id,
            orderId: production.orderId,
            templateLineId: line.id,
            code: line.code,
            name: line.name,
            section: line.section,
            department: line.department,
            sortOrder: line.sortOrder,
            plannedDate,
            responsibleUserId,
            status: 'NOT_STARTED',
            priority: line.defaultPriority as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
            isCritical: line.isCritical,
            buyerApprovalState: line.requiresBuyerApproval ? 'PENDING' : 'NOT_REQUIRED',
            dependsOnCodes: serializeStringList(line.dependsOnCodes),
            durationDays: line.durationDays
          }
        });
        createdCount += 1;
        continue;
      }
      const before = {
        plannedDate: current.plannedDate,
        name: current.name,
        section: current.section,
        department: current.department,
        isCritical: current.isCritical,
        dependsOnCodes: parseStringList(current.dependsOnCodes),
        durationDays: current.durationDays
      };
      const plannedBefore = dateOnlyString(current.plannedDate);
      const plannedAfter = dateOnlyString(plannedDate);
      const changed =
        plannedBefore !== plannedAfter ||
        current.name !== line.name ||
        current.section !== line.section ||
        current.department !== line.department ||
        current.isCritical !== line.isCritical ||
        current.durationDays !== line.durationDays ||
        JSON.stringify([...parseStringList(current.dependsOnCodes)].sort()) !== JSON.stringify([...line.dependsOnCodes].sort());
      await tx.tnaActivity.update({
        where: { id: current.id },
        data: {
          templateLineId: line.id,
          name: line.name,
          section: line.section,
          department: line.department,
          sortOrder: line.sortOrder,
          plannedDate,
          isCritical: line.isCritical,
          dependsOnCodes: serializeStringList(line.dependsOnCodes),
          durationDays: line.durationDays
        }
      });
      if (changed) {
        updatedCount += 1;
        await tx.tnaActivityChange.create({
          data: {
            workspaceId,
            activityId: current.id,
            changedBy: actorUserId,
            changeType: 'REGENERATED',
            beforeData: before as unknown as Prisma.InputJsonValue,
            afterData: {
              plannedDate,
              name: line.name,
              section: line.section,
              department: line.department,
              isCritical: line.isCritical,
              dependsOnCodes: line.dependsOnCodes,
              durationDays: line.durationDays
            } as unknown as Prisma.InputJsonValue,
            note: 'Plan regenerated from template'
          }
        });
      }
    }

    for (const current of existing) {
      if (templateCodes.has(current.code)) continue;
      if (current.status === 'COMPLETED' || current.status === 'SKIPPED') continue;
      await tx.tnaActivity.update({
        where: { id: current.id },
        data: { status: 'SKIPPED', remarks: current.remarks ? current.remarks + '\nRemoved by template regeneration.' : 'Removed by template regeneration.' }
      });
      await tx.tnaActivityChange.create({
        data: {
          workspaceId,
          activityId: current.id,
          changedBy: actorUserId,
          changeType: 'REGENERATED_REMOVED',
          beforeData: { status: current.status } as Prisma.InputJsonValue,
          afterData: { status: 'SKIPPED' } as Prisma.InputJsonValue,
          note: 'Activity no longer present in template'
        }
      });
      skippedCount += 1;
    }

    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: actorUserId,
      action: 'workflow.tna_plan_regenerated',
      eventType: 'TNA_PLAN_REGENERATED',
      title: 'T&A plan regenerated for ' + production.productionOrderNo,
      summary:
        'Template ' + (schedule.template?.name ?? '') + '; ' + createdCount + ' added, ' + updatedCount + ' updated, ' + skippedCount + ' skipped',
      orderId: production.orderId,
      productionOrderId: production.id,
      entityType: 'TNA_PLAN',
      entityId: plan.id,
      beforeData: { templateId: plan.templateId, templateName: plan.templateName },
      afterData: {
        templateId: schedule.template?.id ?? null,
        templateName: schedule.template?.name ?? plan.templateName,
        added: createdCount,
        updated: updatedCount,
        skipped: skippedCount
      }
    });

    return {
      id: plan.id,
      templateId: schedule.template?.id ?? null,
      templateName: schedule.template?.name ?? plan.templateName,
      activityCount: schedule.lines.length,
      created: false,
      added: createdCount,
      updated: updatedCount,
      skipped: skippedCount
    };

}

export async function regenerateTnaPlan(
  userId: string,
  workspaceId: string,
  productionOrderId: string,
  input?: { templateId?: string | null }
) {
  requireUuid(productionOrderId, 'The production order could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'tna.regenerate',
    feature: 'module.tna',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, (tx) =>
    regenerateTnaPlanInTx(tx, {
      workspaceId,
      productionOrderId,
      actorUserId: userId,
      templateId: input?.templateId ?? null,
      timeZone: access.workspace.timezone
    })
  );
}
export type TnaBoardFilters = {
  planId?: string;
  orderId?: string;
  productionOrderId?: string;
  section?: string;
  status?: string;
  priority?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
  assignedToMe?: boolean;
  worklist?: boolean;
};

export type TnaBoardItem = TnaActivityView & {
  orderId: string;
  productionOrderId: string;
  planId: string;
  orderNo: string;
  productionOrderNo: string;
  buyerName: string;
  factoryName: string;
  categoryName: string | null;
  shipmentDateString: string | null;
  deliveryDateString: string | null;
  assignedMerchandiserId: string;
  assignedToMe: boolean;
  responsibleName: string | null;
  projectedFinishDate: string | null;
  criticalAtRisk: boolean;
  threatensShipment: boolean;
  attachments: { id: string; title: string }[];
  phase4Alerts: Phase4TnaAlert[];
};

export type TnaCalendarGroup = { date: string; items: TnaBoardItem[] };
export type TnaGanttRow = TnaBoardItem & { startDate: string | null; endDate: string | null };

export async function getTnaBoard(userId: string, workspaceId: string, filters: TnaBoardFilters = {}) {
  const access = await requireWorkflowAccess(userId, workspaceId, { permission: 'tna.read', feature: 'module.tna' });
  const timeZone = access.workspace.timezone;
  const today = todayInTimeZone(timeZone);
  const result = await withTenant(workspaceId, userId, async (tx) => {
    const plans = await tx.tnaPlan.findMany({
      where: {
        workspaceId,
        ...(filters.planId ? { id: filters.planId } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {})
      },
      include: {
        activities: true,
        productionOrder: {
          select: {
            id: true,
            productionOrderNo: true,
            assignedMerchandiserId: true,
            factory: { select: { id: true, name: true } }
          }
        },
        order: {
          select: {
            id: true,
            orderNo: true,
            assignedMerchandiserId: true,
            buyer: { select: { id: true, name: true } },
            category: { select: { id: true, name: true } }
          }
        }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
    });
    const attachmentIds = Array.from(
      new Set(
        plans
          .flatMap((plan) => plan.activities)
          .map((activity) => activity.attachmentDocumentId)
          .filter((value): value is string => Boolean(value))
      )
    );
    const documents = attachmentIds.length
      ? await tx.document.findMany({
          where: { workspaceId, id: { in: attachmentIds } },
          select: { id: true, title: true }
        })
      : [];
    const documentMap = new Map(documents.map((document) => [document.id, document.title]));
    const phase4Alerts = await getPhase4TnaAlerts(tx, workspaceId, today);

    const items: TnaBoardItem[] = [];
    for (const plan of plans) {
      const shipmentDateString = dateOnlyString(plan.shipmentDate);
      const deliveryDateString = dateOnlyString(plan.deliveryDate);
      const activitiesForRisk = plan.activities.map(withDependencyCodes);
      const risk = computeTnaRisk(activitiesForRisk, { today, shipmentDate: plan.shipmentDate });
      const views = activitiesForRisk
        .map((activity) => computeActivityView(activity, today))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const viewsWithRisk = applyRiskToViews(views, risk);
      for (const view of viewsWithRisk) {
        const assignedMerchandiserId = plan.productionOrder.assignedMerchandiserId ?? plan.order.assignedMerchandiserId;
        const assignedToMe = assignedMerchandiserId === userId || view.responsibleUserId === userId;
        const item: TnaBoardItem = {
          ...view,
          orderId: plan.orderId,
          productionOrderId: plan.productionOrderId,
          planId: plan.id,
          orderNo: plan.order.orderNo,
          productionOrderNo: plan.productionOrder.productionOrderNo,
          buyerName: plan.order.buyer.name,
          factoryName: plan.productionOrder.factory.name,
          categoryName: plan.order.category?.name ?? null,
          shipmentDateString,
          deliveryDateString,
          assignedMerchandiserId,
          assignedToMe,
          responsibleName: null,
          projectedFinishDate: view.projectedFinishDate,
          criticalAtRisk: view.criticalAtRisk,
          threatensShipment: view.threatensShipment,
          attachments: view.attachmentDocumentId
            ? documentMap.has(view.attachmentDocumentId)
              ? [{ id: view.attachmentDocumentId, title: documentMap.get(view.attachmentDocumentId) ?? 'Attachment' }]
              : []
            : [],
          phase4Alerts: phase4Alerts.filter((alert) =>
            phase4AlertMatches(alert, {
              orderId: plan.orderId,
              productionOrderId: plan.productionOrderId,
              code: view.code
            })
          )
        };
        items.push(item);
      }
    }
    return { items };
  });

  const memberNames = await getWorkspaceMemberNameMap(workspaceId);
  let items = result.items.map((item) => ({
    ...item,
    responsibleName: item.responsibleUserId ? memberNames.get(item.responsibleUserId) ?? null : null,
    assignedMerchandiserName: memberNames.get(item.assignedMerchandiserId) ?? null
  }));

  if (filters.section) items = items.filter((item) => item.section === filters.section);
  if (filters.priority) items = items.filter((item) => item.priority === filters.priority);
  if (filters.status) items = items.filter((item) => item.derivedStatus === filters.status || item.status === filters.status);
  if (filters.assignedToMe) items = items.filter((item) => item.assignedToMe);
  if (filters.search) {
    const needle = filters.search.trim().toLowerCase();
    items = items.filter((item) =>
      [item.name, item.code, item.orderNo, item.productionOrderNo, item.buyerName, item.factoryName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    );
  }
  if (filters.fromDate) items = items.filter((item) => item.effectiveDate !== null && item.effectiveDate >= filters.fromDate!);
  if (filters.toDate) items = items.filter((item) => item.effectiveDate !== null && item.effectiveDate <= filters.toDate!);
  if (filters.worklist) {
    items = items.filter((item) => item.assignedToMe || item.derivedStatus === 'OVERDUE' || item.derivedStatus === 'DUE_TODAY');
  }

  items.sort((a, b) => {
    const dateA = a.effectiveDate ?? '9999-12-31';
    const dateB = b.effectiveDate ?? '9999-12-31';
    if (dateA !== dateB) return dateA < dateB ? -1 : 1;
    if (a.orderNo !== b.orderNo) return a.orderNo < b.orderNo ? -1 : 1;
    return a.sortOrder - b.sortOrder;
  });

  const calendarMap = new Map<string, TnaBoardItem[]>();
  for (const item of items) {
    if (!item.effectiveDate) continue;
    const list = calendarMap.get(item.effectiveDate) ?? [];
    list.push(item);
    calendarMap.set(item.effectiveDate, list);
  }
  const calendar: TnaCalendarGroup[] = Array.from(calendarMap.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, groupItems]) => ({ date, items: groupItems }));

  const gantt: TnaGanttRow[] = items.map((item) => ({
    ...item,
    startDate: item.actualDateString ?? item.effectiveDate,
    endDate: item.actualDateString ?? item.effectiveDate
  }));

  const timeline = items.map((item) => ({
    id: item.id,
    code: item.code,
    name: item.name,
    orderNo: item.orderNo,
    productionOrderNo: item.productionOrderNo,
    effectiveDate: item.effectiveDate,
    plannedDateString: item.plannedDateString,
    revisedDateString: item.revisedDateString,
    actualDateString: item.actualDateString,
    derivedStatus: item.derivedStatus,
    isCritical: item.isCritical,
    buyerApprovalState: item.buyerApprovalState,
    priority: item.priority
  }));

  const summary = {
    total: items.length,
    overdue: items.filter((item) => item.derivedStatus === 'OVERDUE').length,
    dueToday: items.filter((item) => item.derivedStatus === 'DUE_TODAY').length,
    upcoming: items.filter((item) => item.derivedStatus === 'UPCOMING').length,
    inProgress: items.filter((item) => item.derivedStatus === 'IN_PROGRESS').length,
    completed: items.filter((item) => item.derivedStatus === 'COMPLETED').length,
    skipped: items.filter((item) => item.derivedStatus === 'SKIPPED').length,
    notScheduled: items.filter((item) => item.derivedStatus === 'NOT_SCHEDULED').length,
    atRiskActivities: items.filter((item) => item.criticalAtRisk).length,
    approvalsWaiting: items.filter(
      (item) =>
        item.buyerApprovalState === 'PENDING' || item.buyerApprovalState === 'SUBMITTED'
    ).length,
    overdueCritical: items.filter((item) => item.isOverdue && item.isCritical).length,
    phase4Alerts: items.filter((item) => item.phase4Alerts.length > 0).length,
    approvalBlocked: items.filter((item) => item.phase4Alerts.some((alert) => alert.type === 'APPROVAL')).length,
    materialBlocked: items.filter((item) => item.phase4Alerts.some((alert) => alert.type === 'MATERIAL')).length
  };

  return {
    today,
    timeZone,
    items,
    calendar,
    gantt,
    timeline,
    summary
  };
}

export async function listTnaPlans(userId: string, workspaceId: string) {
  const access = await requireWorkflowAccess(userId, workspaceId, { permission: 'tna.read', feature: 'module.tna' });
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const plans = await tx.tnaPlan.findMany({
      where: { workspaceId },
      include: {
        activities: true,
        productionOrder: {
          select: {
            id: true,
            productionOrderNo: true,
            assignedMerchandiserId: true,
            factory: { select: { id: true, name: true } }
          }
        },
        order: {
          select: {
            id: true,
            orderNo: true,
            assignedMerchandiserId: true,
            buyer: { select: { id: true, name: true } }
          }
        }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
    });
    return plans.map((plan) => {
      const risk = computeTnaRisk(
        plan.activities.map(withDependencyCodes),
        { today, shipmentDate: plan.shipmentDate }
      );
      const views = plan.activities.map((activity) => computeActivityView(withDependencyCodes(activity), today));
      return {
        id: plan.id,
        orderId: plan.orderId,
        productionOrderId: plan.productionOrderId,
        orderNo: plan.order.orderNo,
        productionOrderNo: plan.productionOrder.productionOrderNo,
        buyerName: plan.order.buyer.name,
        factoryName: plan.productionOrder.factory.name,
        templateName: plan.templateName,
        anchorDate: dateOnlyString(plan.anchorDate),
        shipmentDate: dateOnlyString(plan.shipmentDate),
        deliveryDate: dateOnlyString(plan.deliveryDate),
        activityCount: plan.activities.length,
        overdue: views.filter((view) => view.derivedStatus === 'OVERDUE').length,
        dueToday: views.filter((view) => view.derivedStatus === 'DUE_TODAY').length,
        completed: views.filter((view) => view.derivedStatus === 'COMPLETED').length,
        atRisk: risk.atRisk,
        riskSeverity: risk.severity,
        blockingActivities: risk.blockingActivities,
        createdAt: plan.createdAt
      };
    });
  });
}

export async function getTnaPlanForProductionOrder(userId: string, workspaceId: string, productionOrderId: string) {
  requireUuid(productionOrderId, 'The production order could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, { permission: 'tna.read', feature: 'module.tna' });
  const timeZone = access.workspace.timezone;
  const today = todayInTimeZone(timeZone);
  const result = await withTenant(workspaceId, userId, async (tx) => {
    let plan = await tx.tnaPlan.findFirst({
      where: { workspaceId, productionOrderId },
      include: {
        activities: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          include: { changes: { orderBy: { createdAt: 'desc' }, take: 20 } }
        },
        productionOrder: {
          include: {
            factory: { select: { id: true, name: true, code: true } },
            order: { include: { buyer: { select: { id: true, name: true } }, category: { select: { id: true, name: true } } } }
          }
        },
        template: { select: { id: true, name: true } }
      }
    });
    if (!plan) {
      const production = await tx.productionOrder.findFirst({
        where: { id: productionOrderId, workspaceId },
        select: { id: true, orderId: true }
      });
      if (!production) return null;
      await generateTnaPlanInTx(tx, {
        workspaceId,
        orderId: production.orderId,
        productionOrderId: production.id,
        actorUserId: userId,
        timeZone: access.workspace.timezone
      });
      plan = await tx.tnaPlan.findFirst({
        where: { workspaceId, productionOrderId },
        include: {
          activities: {
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            include: { changes: { orderBy: { createdAt: 'desc' }, take: 20 } }
          },
          productionOrder: {
            include: {
              factory: { select: { id: true, name: true, code: true } },
              order: { include: { buyer: { select: { id: true, name: true } }, category: { select: { id: true, name: true } } } }
            }
          },
          template: { select: { id: true, name: true } }
        }
      });
    }
    if (!plan) return null;
    return {
      plan,
      risk: computeTnaRisk(
        plan.activities.map(withDependencyCodes),
        { today, shipmentDate: plan.shipmentDate }
      )
    };
  });
  if (!result) return null;
  const memberNames = await getWorkspaceMemberNameMap(workspaceId);
  const views = result.plan.activities.map((activity) => {
    const view = computeActivityView(withDependencyCodes(activity), today);
    const riskEntry = result.risk.riskByCode[activity.code];
    return {
      ...activity,
      ...view,
      responsibleName: activity.responsibleUserId ? memberNames.get(activity.responsibleUserId) ?? null : null,
      projectedFinishDate: riskEntry?.projectedFinishDate ?? null,
      criticalAtRisk: riskEntry?.criticalAtRisk ?? false,
      threatensShipment: riskEntry?.threatensShipment ?? false
    };
  });
  return {
    today,
    timeZone,
    plan: {
      ...result.plan,
      anchorDateString: dateOnlyString(result.plan.anchorDate),
      shipmentDateString: dateOnlyString(result.plan.shipmentDate),
      deliveryDateString: dateOnlyString(result.plan.deliveryDate),
      activities: views
    },
    risk: result.risk,
    summary: {
      total: views.length,
      overdue: views.filter((view) => view.derivedStatus === 'OVERDUE').length,
      dueToday: views.filter((view) => view.derivedStatus === 'DUE_TODAY').length,
      completed: views.filter((view) => view.derivedStatus === 'COMPLETED').length,
      approvalsWaiting: views.filter((view) => view.buyerApprovalState === 'PENDING' || view.buyerApprovalState === 'SUBMITTED').length
    }
  };
}

export async function getTnaActivity(userId: string, workspaceId: string, activityId: string) {
  requireUuid(activityId, 'The T&A activity could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, { permission: 'tna.read', feature: 'module.tna' });
  const today = todayInTimeZone(access.workspace.timezone);
  const result = await withTenant(workspaceId, userId, async (tx) => {
    const activity = await tx.tnaActivity.findFirst({
      where: { id: activityId, workspaceId },
      include: {
        changes: { orderBy: { createdAt: 'desc' }, take: 50 },
        plan: { include: { activities: true } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } }
      }
    });
    if (!activity) throw new NotFoundError('The T&A activity could not be found in this workspace.');
    const risk = computeTnaRisk(
      activity.plan.activities.map(withDependencyCodes),
      { today, shipmentDate: activity.plan.shipmentDate }
    );
    const allAlerts = await getPhase4TnaAlerts(tx, workspaceId, today);
    const alerts = allAlerts.filter((alert) =>
      phase4AlertMatches(alert, {
        orderId: activity.orderId,
        productionOrderId: activity.productionOrderId,
        code: activity.code
      })
    );
    return { activity, risk, alerts };
  });
  const memberNames = await getWorkspaceMemberNameMap(workspaceId);
  const activity = result.activity;
  const view = computeActivityView(withDependencyCodes(activity), today);
  const riskEntry = result.risk.riskByCode[activity.code];
  return {
    today,
    timeZone: access.workspace.timezone,
    ...activity,
    ...view,
    responsibleName: activity.responsibleUserId ? memberNames.get(activity.responsibleUserId) ?? null : null,
    projectedFinishDate: riskEntry?.projectedFinishDate ?? null,
    criticalAtRisk: riskEntry?.criticalAtRisk ?? false,
    threatensShipment: riskEntry?.threatensShipment ?? false,
    phase4Alerts: result.alerts,
    planRisk: result.risk
  };
}

const activityUpdateSchema = z.object({
  plannedDate: dateOnlySchema,
  revisedDate: dateOnlySchema,
  actualDate: dateOnlySchema,
  status: z.enum(TNA_STATUSES).optional(),
  priority: z.enum(TNA_PRIORITIES).optional(),
  delayReason: optionalText(4000, 'Delay reason'),
  remarks: optionalText(4000, 'Remarks'),
  responsibleUserId: optionalUuid,
  department: optionalText(80, 'Department'),
  buyerApprovalState: z.enum(TNA_APPROVAL_STATES).optional(),
  attachmentDocumentId: optionalUuid
});

export type TnaActivityUpdateInput = z.input<typeof activityUpdateSchema>;

export async function updateTnaActivity(
  userId: string,
  workspaceId: string,
  activityId: string,
  input: TnaActivityUpdateInput
) {
  requireUuid(activityId, 'The T&A activity could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'tna.update',
    feature: 'module.tna',
    mode: 'write'
  });
  const parsed = activityUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const today = todayInTimeZone(access.workspace.timezone);

  return withTenant(workspaceId, userId, async (tx) => {
    const activity = await tx.tnaActivity.findFirst({
      where: { id: activityId, workspaceId },
      include: { order: { select: { orderNo: true } }, productionOrder: { select: { productionOrderNo: true } } }
    });
    if (!activity) throw new NotFoundError('The T&A activity could not be found in this workspace.');

    if (data.responsibleUserId) {
      const member = await tx.workspaceMembership.findFirst({
        where: { workspaceId, userId: data.responsibleUserId, status: 'ACTIVE' },
        select: { id: true }
      });
      if (!member) {
        throw new ValidationError('Select an active workspace member as the responsible person.', {
          responsibleUserId: 'Member not found in this workspace.'
        });
      }
    }
    if (data.attachmentDocumentId) {
      const document = await tx.document.findFirst({
        where: { id: data.attachmentDocumentId, workspaceId },
        select: { id: true }
      });
      if (!document) {
        throw new ValidationError('Select a document from this workspace.', {
          attachmentDocumentId: 'Document not found in this workspace.'
        });
      }
    }
    if (
      data.buyerApprovalState &&
      (data.buyerApprovalState === 'APPROVED' || data.buyerApprovalState === 'REJECTED') &&
      data.buyerApprovalState !== activity.buyerApprovalState &&
      !hasPermission(access, 'tna.approve')
    ) {
      throw new PermissionError('You do not have permission to record a buyer approval decision.');
    }

    const update: Prisma.TnaActivityUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changedFields: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changedFields.push(field);
    };

    if (data.plannedDate !== undefined) {
      const nextDate = data.plannedDate ? parseDateOnly(data.plannedDate) : null;
      if (dateOnlyString(activity.plannedDate) !== dateOnlyString(nextDate)) {
        update.plannedDate = nextDate;
        track('plannedDate', dateOnlyString(activity.plannedDate), dateOnlyString(nextDate));
      }
    }
    if (data.revisedDate !== undefined) {
      const nextDate = data.revisedDate ? parseDateOnly(data.revisedDate) : null;
      if (dateOnlyString(activity.revisedDate) !== dateOnlyString(nextDate)) {
        update.revisedDate = nextDate;
        track('revisedDate', dateOnlyString(activity.revisedDate), dateOnlyString(nextDate));
      }
    }
    if (data.actualDate !== undefined) {
      const nextDate = data.actualDate ? parseDateOnly(data.actualDate) : null;
      if (dateOnlyString(activity.actualDate) !== dateOnlyString(nextDate)) {
        update.actualDate = nextDate;
        track('actualDate', dateOnlyString(activity.actualDate), dateOnlyString(nextDate));
      }
    }
    if (data.status !== undefined && data.status !== activity.status) {
      update.status = data.status;
      track('status', activity.status, data.status);
      if (data.status === 'COMPLETED' && data.actualDate === undefined && !activity.actualDate) {
        update.actualDate = parseDateOnly(today);
        track('actualDate', null, today);
      }
    }
    if (data.priority !== undefined && data.priority !== activity.priority) {
      update.priority = data.priority;
      track('priority', activity.priority, data.priority);
    }
    if (data.delayReason !== undefined && (data.delayReason ?? null) !== activity.delayReason) {
      update.delayReason = data.delayReason ?? null;
      track('delayReason', activity.delayReason, data.delayReason ?? null);
    }
    if (data.remarks !== undefined && (data.remarks ?? null) !== activity.remarks) {
      update.remarks = data.remarks ?? null;
      track('remarks', activity.remarks, data.remarks ?? null);
    }
    if (data.responsibleUserId !== undefined && (data.responsibleUserId ?? null) !== activity.responsibleUserId) {
      update.responsibleUserId = data.responsibleUserId ?? null;
      track('responsibleUserId', activity.responsibleUserId, data.responsibleUserId ?? null);
    }
    if (data.department !== undefined && (data.department ?? null) !== activity.department) {
      update.department = data.department ?? activity.department;
      track('department', activity.department, data.department ?? activity.department);
    }
    if (data.buyerApprovalState !== undefined && data.buyerApprovalState !== activity.buyerApprovalState) {
      update.buyerApprovalState = data.buyerApprovalState;
      track('buyerApprovalState', activity.buyerApprovalState, data.buyerApprovalState);
    }
    if (data.attachmentDocumentId !== undefined && (data.attachmentDocumentId ?? null) !== activity.attachmentDocumentId) {
      update.attachmentDocumentId = data.attachmentDocumentId ?? null;
      track('attachmentDocumentId', activity.attachmentDocumentId, data.attachmentDocumentId ?? null);
    }
    if (changedFields.length === 0) {
      const view = computeActivityView(withDependencyCodes(activity), today);
      return { ...activity, ...view, changedFields };
    }

    const updated = await tx.tnaActivity.update({ where: { id: activity.id }, data: update });
    await tx.tnaActivityChange.create({
      data: {
        workspaceId,
        activityId: activity.id,
        changedBy: userId,
        changeType: 'UPDATED',
        beforeData: before as Prisma.InputJsonValue,
        afterData: after as Prisma.InputJsonValue,
        note: changedFields.join(', ')
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.tna_activity_updated',
      eventType: 'TNA_ACTIVITY_UPDATED',
      title: activity.name + ' updated',
      summary:
        activity.productionOrder.productionOrderNo +
        ' / ' +
        activity.order.orderNo +
        ': ' +
        changedFields.join(', ') +
        (updated.delayReason ? ' - ' + updated.delayReason : ''),
      orderId: activity.orderId,
      productionOrderId: activity.productionOrderId,
      entityType: 'TNA_ACTIVITY',
      entityId: activity.id,
      beforeData: before,
      afterData: after
    });
    const view = computeActivityView(withDependencyCodes(updated), today);
    return { ...updated, ...view, changedFields };
  });
}

export async function getTnaNotificationCandidates(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  today: string
) {
  const plans = await tx.tnaPlan.findMany({
    where: { workspaceId },
    include: {
      activities: true,
      order: { select: { id: true, orderNo: true, assignedMerchandiserId: true } },
      productionOrder: { select: { id: true, productionOrderNo: true, assignedMerchandiserId: true } }
    }
  });
  return plans.flatMap((plan) => {
    const risk = computeTnaRisk(
      plan.activities.map(withDependencyCodes),
      { today, shipmentDate: plan.shipmentDate }
    );
    return plan.activities.map((activity) => {
      const view = computeActivityView(withDependencyCodes(activity), today);
      const assignedMerchandiserId =
        plan.productionOrder.assignedMerchandiserId ?? plan.order.assignedMerchandiserId;
      return {
        activity,
        view,
        riskEntry: risk.riskByCode[activity.code],
        orderId: plan.orderId,
        productionOrderId: plan.productionOrderId,
        orderNo: plan.order.orderNo,
        productionOrderNo: plan.productionOrder.productionOrderNo,
        responsibleUserId: activity.responsibleUserId ?? assignedMerchandiserId ?? null,
        defaultMerchandiserId: assignedMerchandiserId ?? null
      };
    });
  });
}

export type TnaRiskView = TnaRiskResult;
export type { TnaDerivedStatus };

export async function listTnaCategories(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'tna.read', feature: 'module.tna' });
  return withTenant(workspaceId, userId, async (tx) => {
    await seedTnaDefaults(tx, workspaceId, userId);
    return tx.productCategory.findMany({
      where: { workspaceId, isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }]
    });
  });
}

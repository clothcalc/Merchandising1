import { Prisma, type ProductionPlanStatus, type ProductionReportStatus, type ProductionSection } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  logWorkflowEvent,
  nextReference,
  optionalDateField,
  optionalNumber,
  requiredNumber,
  requireWorkflowAccess
} from './shared';
import {
  computeEfficiencyPercent,
  evaluateProductionRisk,
  summarizeProductionReports,
  type ProductionReportMetric,
  type ProductionRiskEvaluation,
  type ProductionSummary
} from './production-calc';
import { dateOnly, roundQuantity, toQuantityNumber } from './materials-calc';
import { addDaysToDateString, todayInTimeZone } from './tna-calc';

type Tx = Prisma.TransactionClient;

export const PRODUCTION_SECTIONS: ProductionSection[] = ['CUTTING', 'SEWING', 'FINISHING', 'PACKING'];
export const PRODUCTION_PLAN_STATUSES: ProductionPlanStatus[] = ['DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'];
export const PRODUCTION_REPORT_STATUSES: ProductionReportStatus[] = ['OPEN', 'CLOSED'];

function normalizeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

function dateString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export async function requireProductionAccess(
  userId: string,
  workspaceId: string,
  permission = 'production_report.read',
  mode: 'read' | 'write' = 'read'
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  return requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: 'module.production',
    mode
  });
}

async function workspaceToday(tx: Tx, workspaceId: string): Promise<string> {
  const timeZone =
    (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
  return todayInTimeZone(timeZone);
}

const planLineSchema = z.object({
  section: z.enum(PRODUCTION_SECTIONS as [ProductionSection, ...ProductionSection[]]),
  lineName: requiredText(120, 'Line name'),
  plannedQuantity: requiredNumber('Planned quantity', { positive: true, max: 999999999 }),
  targetEfficiencyPercent: optionalNumber('Target efficiency %', { min: 0, max: 500 }),
  plannedStartDate: optionalDateField,
  plannedEndDate: optionalDateField,
  remarks: optionalText(1000, 'Remarks')
});

export type ProductionPlanLineInput = z.input<typeof planLineSchema>;

const planCreateSchema = z.object({
  productionOrderId: z.string().uuid('Select a production order.'),
  plannedStartDate: optionalDateField,
  plannedShipDate: optionalDateField,
  status: z.enum(PRODUCTION_PLAN_STATUSES as [ProductionPlanStatus, ...ProductionPlanStatus[]]).optional(),
  notes: optionalText(3000, 'Notes'),
  lines: z
    .array(planLineSchema)
    .min(1, 'Add at least one production section line.')
    .max(60, 'A production plan can have at most 60 lines.')
});

export type ProductionPlanInput = z.input<typeof planCreateSchema>;

const planUpdateSchema = z.object({
  plannedStartDate: optionalDateField,
  plannedShipDate: optionalDateField,
  status: z.enum(PRODUCTION_PLAN_STATUSES as [ProductionPlanStatus, ...ProductionPlanStatus[]]).optional(),
  notes: optionalText(3000, 'Notes'),
  lines: z
    .array(planLineSchema)
    .min(1, 'Add at least one production section line.')
    .max(60, 'A production plan can have at most 60 lines.')
    .optional()
});

export type ProductionPlanUpdateInput = z.input<typeof planUpdateSchema>;

const reportCreateSchema = z.object({
  productionOrderId: z.string().uuid('Select a production order.'),
  reportDate: optionalDateField,
  section: z.enum(PRODUCTION_SECTIONS as [ProductionSection, ...ProductionSection[]]),
  lineName: optionalText(120, 'Line name'),
  planQuantity: requiredNumber('Plan quantity', { positive: true, max: 999999999 }),
  actualQuantity: requiredNumber('Actual quantity', { min: 0, max: 999999999 }),
  manpower: optionalNumber('Manpower', { min: 0, max: 100000 }),
  workingMinutes: optionalNumber('Working minutes', { min: 1, max: 1440 }),
  downtimeMinutes: optionalNumber('Downtime minutes', { min: 0, max: 1440 }),
  delayReason: optionalText(2000, 'Delay reason'),
  remarks: optionalText(2000, 'Remarks')
});

export type ProductionReportInput = z.input<typeof reportCreateSchema>;

const reportUpdateSchema = reportCreateSchema.omit({ productionOrderId: true }).partial();

export type ProductionReportUpdateInput = z.input<typeof reportUpdateSchema>;

function validateLines(lines: z.infer<typeof planLineSchema>[]) {
  const seen = new Set<string>();
  let plannedStartDate: Date | null = null;
  let plannedShipDate: Date | null = null;
  for (const line of lines) {
    const key = line.section + '|' + line.lineName.toLowerCase();
    if (seen.has(key)) {
      throw new ValidationError('Each section line name must be unique within the plan.', {
        lines: 'Duplicate line ' + line.lineName + ' in ' + line.section + '.'
      });
    }
    seen.add(key);
    const start = normalizeDate(line.plannedStartDate);
    const end = normalizeDate(line.plannedEndDate);
    if (start && end && start > end) {
      throw new ValidationError('Line planned end date must be on or after its start date.', {
        lines: line.lineName + ' has an end date before its start date.'
      });
    }
    if (start && (!plannedStartDate || start < plannedStartDate)) plannedStartDate = start;
    if (end && (!plannedShipDate || end > plannedShipDate)) plannedShipDate = end;
  }
  return { earliestStart: plannedStartDate, latestEnd: plannedShipDate };
}

function lineCreateData(workspaceId: string, planId: string, line: z.infer<typeof planLineSchema>) {
  return {
    workspaceId,
    planId,
    section: line.section,
    lineName: line.lineName,
    plannedQuantity: new Prisma.Decimal(line.plannedQuantity),
    targetEfficiencyPercent:
      line.targetEfficiencyPercent === null || line.targetEfficiencyPercent === undefined
        ? null
        : new Prisma.Decimal(line.targetEfficiencyPercent),
    plannedStartDate: normalizeDate(line.plannedStartDate),
    plannedEndDate: normalizeDate(line.plannedEndDate),
    remarks: line.remarks ?? null
  };
}

export type ProductionReportViewItem = ProductionReportMetric<{
  id: string;
  reportNo: string;
  reportDate: Date;
  section: ProductionSection;
  lineName: string | null;
  planQuantity: number;
  actualQuantity: number;
  manpower: number | null;
  workingMinutes: number;
  downtimeMinutes: number;
  delayReason: string | null;
  remarks: string | null;
  status: ProductionReportStatus;
  reportedBy: string | null;
  closedBy: string | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ProductionSectionSummary = {
  section: ProductionSection;
  lines: Array<{
    id: string;
    section: ProductionSection;
    lineName: string;
    plannedQuantity: number;
    targetEfficiencyPercent: number | null;
    plannedStartDateString: string | null;
    plannedEndDateString: string | null;
    remarks: string | null;
  }>;
  plannedQuantity: number;
  targetEfficiencyPercent: number | null;
  summary: ProductionSummary;
  reports: ProductionReportViewItem[];
  risk: ProductionRiskEvaluation;
};

export type ProductionDailyPoint = {
  date: string;
  planQuantity: number;
  actualQuantity: number;
  efficiencyPercent: number;
  cumulativePlanQuantity: number;
  cumulativeActualQuantity: number;
  cumulativeWipQuantity: number;
};

export type ProductionPlanView = {
  id: string;
  workspaceId: string;
  orderId: string;
  productionOrderId: string;
  planNo: string;
  plannedStartDate: Date | null;
  plannedShipDate: Date | null;
  status: ProductionPlanStatus;
  notes: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  lines: ProductionSectionSummary['lines'];
  reports: ProductionReportViewItem[];
  summary: ProductionSummary;
  sections: ProductionSectionSummary[];
  dailySeries: ProductionDailyPoint[];
  plannedLineTotal: number;
  progressPercent: number;
  targetEfficiencyPercent: number | null;
  risk: ProductionRiskEvaluation;
};

function weightedTarget(lines: Array<{ targetEfficiencyPercent: Prisma.Decimal | number | null; plannedQuantity: Prisma.Decimal | number }>): number | null {
  let weighted = 0;
  let total = 0;
  for (const line of lines) {
    if (line.targetEfficiencyPercent === null || line.targetEfficiencyPercent === undefined) continue;
    const qty = toQuantityNumber(line.plannedQuantity);
    weighted += Number(line.targetEfficiencyPercent.toString()) * Math.max(qty, 0);
    total += Math.max(qty, 0);
  }
  if (total <= 0) return null;
  return Math.round((weighted / total) * 100) / 100;
}

export function buildProductionPlanView(
  plan: {
    id: string;
    workspaceId: string;
    orderId: string;
    productionOrderId: string;
    planNo: string;
    plannedStartDate: Date | null;
    plannedShipDate: Date | null;
    status: ProductionPlanStatus;
    notes: string | null;
    createdBy: string | null;
    createdAt: Date;
    updatedAt: Date;
    lines: Array<{
      id: string;
      section: ProductionSection;
      lineName: string;
      plannedQuantity: Prisma.Decimal | number;
      targetEfficiencyPercent: Prisma.Decimal | number | null;
      plannedStartDate: Date | null;
      plannedEndDate: Date | null;
      remarks: string | null;
    }>;
    reports: Array<{
      id: string;
      reportNo: string;
      reportDate: Date;
      section: ProductionSection;
      lineName: string | null;
      planQuantity: Prisma.Decimal | number;
      actualQuantity: Prisma.Decimal | number;
      manpower: number | null;
      workingMinutes: number;
      downtimeMinutes: number;
      delayReason: string | null;
      remarks: string | null;
      status: ProductionReportStatus;
      reportedBy: string | null;
      closedBy: string | null;
      closedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }>;
  },
  today: string
): ProductionPlanView {
  const reports = summarizeProductionReports(
    plan.reports.map((report) => ({
      ...report,
      planQuantity: toQuantityNumber(report.planQuantity),
      actualQuantity: toQuantityNumber(report.actualQuantity)
    }))
  );
  const sectionList = Array.from(new Set(plan.lines.map((line) => line.section))) as ProductionSection[];
  const sections: ProductionSectionSummary[] = sectionList.map((section) => {
    const sectionLines = plan.lines.filter((line) => line.section === section);
    const sectionReports = summarizeProductionReports(
      plan.reports
        .filter((report) => report.section === section)
        .map((report) => ({
          ...report,
          planQuantity: toQuantityNumber(report.planQuantity),
          actualQuantity: toQuantityNumber(report.actualQuantity)
        }))
    );
    const plannedQuantity = roundQuantity(
      sectionLines.reduce((sum, line) => sum + toQuantityNumber(line.plannedQuantity), 0)
    );
    const target = weightedTarget(sectionLines);
    const risk = evaluateProductionRisk(sectionReports.summary, {
      status: plan.status,
      plannedShipDate: plan.plannedShipDate,
      today,
      targetEfficiencyPercent: target
    });
    return {
      section,
      lines: sectionLines.map((line) => ({
        id: line.id,
        section: line.section,
        lineName: line.lineName,
        plannedQuantity: toQuantityNumber(line.plannedQuantity),
        targetEfficiencyPercent:
          line.targetEfficiencyPercent === null || line.targetEfficiencyPercent === undefined
            ? null
            : Number(line.targetEfficiencyPercent.toString()),
        plannedStartDateString: dateString(line.plannedStartDate),
        plannedEndDateString: dateString(line.plannedEndDate),
        remarks: line.remarks
      })),
      plannedQuantity,
      targetEfficiencyPercent: target,
      summary: sectionReports.summary,
      reports: sectionReports.items,
      risk
    };
  });

  const plannedLineTotal = roundQuantity(
    plan.lines.reduce((sum, line) => sum + toQuantityNumber(line.plannedQuantity), 0)
  );
  const targetEfficiencyPercent = weightedTarget(plan.lines);
  const risk = evaluateProductionRisk(reports.summary, {
    status: plan.status,
    plannedShipDate: plan.plannedShipDate,
    today,
    targetEfficiencyPercent
  });

  const dailyMap = new Map<string, { plan: number; actual: number }>();
  for (const report of reports.items) {
    const existing = dailyMap.get(report.reportDateString) ?? { plan: 0, actual: 0 };
    existing.plan += report.planQuantityNumber;
    existing.actual += report.actualQuantityNumber;
    dailyMap.set(report.reportDateString, existing);
  }
  let cumPlan = 0;
  let cumActual = 0;
  const dailySeries: ProductionDailyPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, values]) => {
      const planQty = roundQuantity(values.plan);
      const actualQty = roundQuantity(values.actual);
      cumPlan = roundQuantity(cumPlan + planQty);
      cumActual = roundQuantity(cumActual + actualQty);
      return {
        date,
        planQuantity: planQty,
        actualQuantity: actualQty,
        efficiencyPercent: computeEfficiencyPercent(actualQty, planQty),
        cumulativePlanQuantity: cumPlan,
        cumulativeActualQuantity: cumActual,
        cumulativeWipQuantity: roundQuantity(Math.max(cumPlan - cumActual, 0))
      };
    });

  const progressPercent =
    plannedLineTotal > 0
      ? Math.round((reports.summary.totalActualQuantity / plannedLineTotal) * 1000) / 10
      : 0;

  return {
    ...plan,
    lines: plan.lines.map((line) => ({
      id: line.id,
      section: line.section,
      lineName: line.lineName,
      plannedQuantity: toQuantityNumber(line.plannedQuantity),
      targetEfficiencyPercent:
        line.targetEfficiencyPercent === null || line.targetEfficiencyPercent === undefined
          ? null
          : Number(line.targetEfficiencyPercent.toString()),
      plannedStartDateString: dateString(line.plannedStartDate),
      plannedEndDateString: dateString(line.plannedEndDate),
      remarks: line.remarks
    })),
    reports: reports.items,
    summary: reports.summary,
    sections,
    dailySeries,
    plannedLineTotal,
    progressPercent,
    targetEfficiencyPercent,
    risk
  };
}

export async function createProductionPlan(userId: string, workspaceId: string, input: ProductionPlanInput) {
  await requireProductionAccess(userId, workspaceId, 'production_report.create', 'write');
  const parsed = planCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const lineDates = validateLines(data.lines);
  return withTenant(workspaceId, userId, async (tx) => {
    const production = await tx.productionOrder.findFirst({
      where: { id: data.productionOrderId, workspaceId },
      select: {
        id: true,
        productionOrderNo: true,
        orderId: true,
        order: { select: { orderNo: true, sourceInquiryId: true } }
      }
    });
    if (!production) throw new NotFoundError('The production order could not be found in this workspace.');
    const existing = await tx.productionPlan.findUnique({ where: { productionOrderId: production.id }, select: { id: true } });
    if (existing) {
      throw new ConflictError('This production order already has a production plan.', 'PRODUCTION_PLAN_EXISTS');
    }
    const planNo = await nextReference(tx, workspaceId, 'production_plan', 'PPL');
    const plan = await tx.productionPlan.create({
      data: {
        workspaceId,
        orderId: production.orderId,
        productionOrderId: production.id,
        planNo,
        plannedStartDate: normalizeDate(data.plannedStartDate) ?? lineDates.earliestStart,
        plannedShipDate: normalizeDate(data.plannedShipDate) ?? lineDates.latestEnd,
        status: data.status ?? 'DRAFT',
        notes: data.notes ?? null,
        createdBy: userId
      }
    });
    await tx.productionPlanLine.createMany({
      data: data.lines.map((line) => lineCreateData(workspaceId, plan.id, line))
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.production_plan_created',
      eventType: 'PRODUCTION_PLAN_CREATED',
      title: 'Production plan created for ' + production.productionOrderNo,
      summary: plan.planNo + ' - ' + data.lines.length + ' line(s)',
      inquiryId: production.order.sourceInquiryId,
      orderId: production.orderId,
      productionOrderId: production.id,
      entityType: 'PRODUCTION_PLAN',
      entityId: plan.id,
      afterData: {
        planNo: plan.planNo,
        plannedStartDate: dateString(plan.plannedStartDate),
        plannedShipDate: dateString(plan.plannedShipDate),
        status: plan.status,
        lineCount: data.lines.length
      }
    });
    return { id: plan.id, planNo: plan.planNo };
  });
}

export async function updateProductionPlan(
  userId: string,
  workspaceId: string,
  planId: string,
  input: ProductionPlanUpdateInput
) {
  requireUuid(planId, 'The production plan could not be found.');
  await requireProductionAccess(userId, workspaceId, 'production_report.update', 'write');
  const parsed = planUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const lineDates = data.lines ? validateLines(data.lines) : null;
  return withTenant(workspaceId, userId, async (tx) => {
    const plan = await tx.productionPlan.findFirst({
      where: { id: planId, workspaceId },
      include: {
        lines: true,
        productionOrder: { select: { productionOrderNo: true } },
        order: { select: { sourceInquiryId: true } }
      }
    });
    if (!plan) throw new NotFoundError('The production plan could not be found in this workspace.');
    if (plan.status === 'CANCELLED') {
      throw new ConflictError('A cancelled production plan cannot be edited.', 'PRODUCTION_PLAN_CANCELLED');
    }
    const before: Record<string, unknown> = {
      plannedStartDate: dateString(plan.plannedStartDate),
      plannedShipDate: dateString(plan.plannedShipDate),
      status: plan.status,
      notes: plan.notes,
      lineCount: plan.lines.length
    };
    const update: Prisma.ProductionPlanUncheckedUpdateInput = {};
    if (data.status !== undefined && data.status !== plan.status) update.status = data.status;
    if (data.notes !== undefined && (data.notes ?? null) !== plan.notes) update.notes = data.notes ?? null;
    if (data.plannedStartDate !== undefined) {
      const next = normalizeDate(data.plannedStartDate) ?? lineDates?.earliestStart ?? null;
      if (dateString(plan.plannedStartDate) !== dateString(next)) update.plannedStartDate = next;
    }
    if (data.plannedShipDate !== undefined) {
      const next = normalizeDate(data.plannedShipDate) ?? lineDates?.latestEnd ?? null;
      if (dateString(plan.plannedShipDate) !== dateString(next)) update.plannedShipDate = next;
    }
    if (Object.keys(update).length === 0 && !data.lines) return { id: plan.id, planNo: plan.planNo, changed: false };
    const updated = await tx.productionPlan.update({ where: { id: plan.id }, data: update });
    if (data.lines) {
      await tx.productionPlanLine.deleteMany({ where: { workspaceId, planId: plan.id } });
      await tx.productionPlanLine.createMany({
        data: data.lines.map((line) => lineCreateData(workspaceId, plan.id, line))
      });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.production_plan_updated',
      eventType: 'PRODUCTION_PLAN_UPDATED',
      title: 'Production plan updated for ' + plan.productionOrder.productionOrderNo,
      summary:
        plan.planNo + ': ' +
        [
          data.status !== undefined ? 'status ' + data.status : null,
          data.plannedShipDate !== undefined ? 'ship date ' + dateString(updated.plannedShipDate) : null,
          data.lines ? 'lines replaced (' + data.lines.length + ')' : null
        ]
          .filter(Boolean)
          .join(', '),
      inquiryId: plan.order.sourceInquiryId,
      orderId: plan.orderId,
      productionOrderId: plan.productionOrderId,
      entityType: 'PRODUCTION_PLAN',
      entityId: plan.id,
      beforeData: before,
      afterData: {
        plannedStartDate: dateString(updated.plannedStartDate),
        plannedShipDate: dateString(updated.plannedShipDate),
        status: updated.status,
        notes: updated.notes,
        lineCount: data.lines ? data.lines.length : plan.lines.length
      }
    });
    return { id: updated.id, planNo: updated.planNo, changed: true };
  });
}

function validateReportValues(input: {
  planQuantity: number;
  actualQuantity: number;
  workingMinutes: number;
  downtimeMinutes: number;
  delayReason: string | null;
}) {
  if (input.workingMinutes < 1 || input.workingMinutes > 1440) {
    throw new ValidationError('Please check the highlighted fields.', {
      workingMinutes: 'Working minutes must be between 1 and 1440.'
    });
  }
  if (input.downtimeMinutes < 0 || input.downtimeMinutes > input.workingMinutes) {
    throw new ValidationError('Please check the highlighted fields.', {
      downtimeMinutes: 'Downtime minutes must be between 0 and working minutes.'
    });
  }
  if (input.actualQuantity < input.planQuantity && !input.delayReason) {
    throw new ValidationError('Please check the highlighted fields.', {
      delayReason: 'Delay reason is required when actual quantity is below plan.'
    });
  }
}

function resolveLineName(planLines: Array<{ section: ProductionSection; lineName: string }>, section: ProductionSection, lineName: string | null | undefined) {
  const sectionLines = planLines.filter((line) => line.section === section);
  if (sectionLines.length === 0) return lineName ?? null;
  if (lineName) {
    const matching = sectionLines.find((line) => line.lineName.toLowerCase() === lineName.toLowerCase());
    if (!matching) {
      throw new ValidationError('Select a line from the production plan for this section.', {
        lineName: 'Line not found in the plan for ' + section + '.'
      });
    }
    return matching.lineName;
  }
  if (sectionLines.length === 1) return sectionLines[0].lineName;
  throw new ValidationError('Select a line for this section.', { lineName: 'Line is required when multiple lines are planned.' });
}

export async function createProductionDailyReport(userId: string, workspaceId: string, input: ProductionReportInput) {
  await requireProductionAccess(userId, workspaceId, 'production_report.create', 'write');
  const parsed = reportCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const workingMinutes = data.workingMinutes === null || data.workingMinutes === undefined ? 480 : Math.round(data.workingMinutes);
  const downtimeMinutes = data.downtimeMinutes === null || data.downtimeMinutes === undefined ? 0 : Math.round(data.downtimeMinutes);
  validateReportValues({
    planQuantity: data.planQuantity,
    actualQuantity: data.actualQuantity,
    workingMinutes,
    downtimeMinutes,
    delayReason: data.delayReason ?? null
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const today = await workspaceToday(tx, workspaceId);
    const production = await tx.productionOrder.findFirst({
      where: { id: data.productionOrderId, workspaceId },
      select: { id: true }
    });
    if (!production) throw new NotFoundError('The production order could not be found in this workspace.');
    const plan = await tx.productionPlan.findUnique({
      where: { productionOrderId: data.productionOrderId },
      include: {
        lines: true,
        order: { select: { orderNo: true, sourceInquiryId: true } },
        productionOrder: { select: { productionOrderNo: true } }
      }
    });
    if (!plan || plan.workspaceId !== workspaceId) {
      throw new ConflictError('Create the production plan before adding daily reports.', 'PRODUCTION_PLAN_REQUIRED');
    }
    if (plan.status === 'CANCELLED') {
      throw new ConflictError('A cancelled production plan cannot receive daily reports.', 'PRODUCTION_PLAN_CANCELLED');
    }
    const lineName = resolveLineName(plan.lines, data.section, data.lineName);
    const reportDate = normalizeDate(data.reportDate) ?? new Date(today + 'T00:00:00.000Z');
    const reportNo = await nextReference(tx, workspaceId, 'production_daily_report', 'PDR');
    const report = await tx.productionDailyReport.create({
      data: {
        workspaceId,
        planId: plan.id,
        orderId: plan.orderId,
        productionOrderId: plan.productionOrderId,
        reportNo,
        reportDate,
        section: data.section,
        lineName,
        planQuantity: new Prisma.Decimal(data.planQuantity),
        actualQuantity: new Prisma.Decimal(data.actualQuantity),
        manpower: data.manpower === null || data.manpower === undefined ? null : Math.round(data.manpower),
        workingMinutes,
        downtimeMinutes,
        delayReason: data.delayReason ?? null,
        remarks: data.remarks ?? null,
        status: 'OPEN',
        reportedBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.production_report_created',
      eventType: 'PRODUCTION_REPORT_CREATED',
      title: 'Production daily report ' + report.reportNo,
      summary:
        plan.productionOrder.productionOrderNo + ' / ' + data.section +
        (lineName ? ' / ' + lineName : '') + ' - plan ' + data.planQuantity + ', actual ' + data.actualQuantity +
        ' (' + computeEfficiencyPercent(data.actualQuantity, data.planQuantity) + '%)',
      inquiryId: plan.order.sourceInquiryId,
      orderId: plan.orderId,
      productionOrderId: plan.productionOrderId,
      entityType: 'PRODUCTION_DAILY_REPORT',
      entityId: report.id,
      afterData: {
        reportNo: report.reportNo,
        reportDate: dateString(reportDate),
        section: data.section,
        lineName,
        planQuantity: data.planQuantity,
        actualQuantity: data.actualQuantity,
        efficiencyPercent: computeEfficiencyPercent(data.actualQuantity, data.planQuantity),
        delayReason: data.delayReason ?? null
      }
    });
    return report;
  });
}

export async function updateProductionDailyReport(
  userId: string,
  workspaceId: string,
  reportId: string,
  input: ProductionReportUpdateInput
) {
  requireUuid(reportId, 'The production report could not be found.');
  await requireProductionAccess(userId, workspaceId, 'production_report.update', 'write');
  const parsed = reportUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const report = await tx.productionDailyReport.findFirst({
      where: { id: reportId, workspaceId },
      include: {
        plan: { include: { lines: true } },
        order: { select: { sourceInquiryId: true } },
        productionOrder: { select: { productionOrderNo: true } }
      }
    });
    if (!report) throw new NotFoundError('The production report could not be found in this workspace.');
    if (report.status === 'CLOSED') {
      throw new ConflictError('A closed production report cannot be edited.', 'PRODUCTION_REPORT_CLOSED');
    }
    const nextSection = data.section ?? report.section;
    const nextLineName =
      data.section !== undefined || data.lineName !== undefined
        ? resolveLineName(report.plan.lines, nextSection, data.lineName ?? null)
        : report.lineName;
    const nextPlanQuantity = data.planQuantity ?? Number(report.planQuantity.toString());
    const nextActualQuantity = data.actualQuantity ?? Number(report.actualQuantity.toString());
    const nextWorkingMinutes =
      data.workingMinutes === undefined
        ? report.workingMinutes
        : data.workingMinutes === null
          ? report.workingMinutes
          : Math.round(data.workingMinutes);
    const nextDowntimeMinutes =
      data.downtimeMinutes === undefined
        ? report.downtimeMinutes
        : data.downtimeMinutes === null
          ? report.downtimeMinutes
          : Math.round(data.downtimeMinutes);
    const nextDelayReason = data.delayReason === undefined ? report.delayReason : data.delayReason ?? null;
    validateReportValues({
      planQuantity: nextPlanQuantity,
      actualQuantity: nextActualQuantity,
      workingMinutes: nextWorkingMinutes,
      downtimeMinutes: nextDowntimeMinutes,
      delayReason: nextDelayReason
    });
    const update: Prisma.ProductionDailyReportUncheckedUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changed: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changed.push(field);
    };
    if (data.reportDate !== undefined) {
      const next = normalizeDate(data.reportDate);
      if (!next) {
        throw new ValidationError('Please check the highlighted fields.', { reportDate: 'Report date is required.' });
      }
      if (dateString(report.reportDate) !== dateString(next)) {
        update.reportDate = next;
        track('reportDate', dateString(report.reportDate), dateString(next));
      }
    }
    if (nextSection !== report.section) {
      update.section = nextSection;
      track('section', report.section, nextSection);
    }
    if ((nextLineName ?? null) !== report.lineName) {
      update.lineName = nextLineName;
      track('lineName', report.lineName, nextLineName);
    }
    if (nextPlanQuantity !== Number(report.planQuantity.toString())) {
      update.planQuantity = new Prisma.Decimal(nextPlanQuantity);
      track('planQuantity', report.planQuantity.toString(), nextPlanQuantity);
    }
    if (nextActualQuantity !== Number(report.actualQuantity.toString())) {
      update.actualQuantity = new Prisma.Decimal(nextActualQuantity);
      track('actualQuantity', report.actualQuantity.toString(), nextActualQuantity);
    }
    if (data.manpower !== undefined) {
      const next = data.manpower === null || data.manpower === undefined ? null : Math.round(data.manpower);
      if (next !== report.manpower) {
        update.manpower = next;
        track('manpower', report.manpower, next);
      }
    }
    if (nextWorkingMinutes !== report.workingMinutes) {
      update.workingMinutes = nextWorkingMinutes;
      track('workingMinutes', report.workingMinutes, nextWorkingMinutes);
    }
    if (nextDowntimeMinutes !== report.downtimeMinutes) {
      update.downtimeMinutes = nextDowntimeMinutes;
      track('downtimeMinutes', report.downtimeMinutes, nextDowntimeMinutes);
    }
    if (nextDelayReason !== report.delayReason) {
      update.delayReason = nextDelayReason;
      track('delayReason', report.delayReason, nextDelayReason);
    }
    if (data.remarks !== undefined && (data.remarks ?? null) !== report.remarks) {
      update.remarks = data.remarks ?? null;
      track('remarks', report.remarks, data.remarks ?? null);
    }
    if (changed.length === 0) return report;
    const updated = await tx.productionDailyReport.update({ where: { id: report.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.production_report_updated',
      eventType: 'PRODUCTION_REPORT_UPDATED',
      title: 'Production report updated: ' + report.reportNo,
      summary: report.productionOrder.productionOrderNo + ': ' + changed.join(', '),
      inquiryId: report.order.sourceInquiryId,
      orderId: report.orderId,
      productionOrderId: report.productionOrderId,
      entityType: 'PRODUCTION_DAILY_REPORT',
      entityId: report.id,
      beforeData: before,
      afterData: after
    });
    return updated;
  });
}

export async function closeProductionDailyReport(userId: string, workspaceId: string, reportId: string) {
  requireUuid(reportId, 'The production report could not be found.');
  await requireProductionAccess(userId, workspaceId, 'production_report.close', 'write');
  return withTenant(workspaceId, userId, async (tx) => {
    const report = await tx.productionDailyReport.findFirst({
      where: { id: reportId, workspaceId },
      include: { order: { select: { sourceInquiryId: true } }, productionOrder: { select: { productionOrderNo: true } } }
    });
    if (!report) throw new NotFoundError('The production report could not be found in this workspace.');
    if (report.status === 'CLOSED') {
      throw new ConflictError('This production report is already closed.', 'PRODUCTION_REPORT_CLOSED');
    }
    const updated = await tx.productionDailyReport.update({
      where: { id: report.id },
      data: { status: 'CLOSED', closedBy: userId, closedAt: new Date() }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.production_report_closed',
      eventType: 'PRODUCTION_REPORT_CLOSED',
      title: 'Production report closed: ' + report.reportNo,
      summary: report.productionOrder.productionOrderNo + ' / ' + report.section + ' - actual ' + report.actualQuantity,
      inquiryId: report.order.sourceInquiryId,
      orderId: report.orderId,
      productionOrderId: report.productionOrderId,
      entityType: 'PRODUCTION_DAILY_REPORT',
      entityId: report.id
    });
    return updated;
  });
}

export async function getProductionReport(userId: string, workspaceId: string, reportId: string) {
  requireUuid(reportId, 'The production report could not be found.');
  const access = await requireProductionAccess(userId, workspaceId, 'production_report.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const report = await tx.productionDailyReport.findFirst({
      where: { id: reportId, workspaceId },
      include: {
        plan: { select: { id: true, planNo: true } },
        order: { select: { id: true, orderNo: true, sourceInquiryId: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } }
      }
    });
    if (!report) throw new NotFoundError('The production report could not be found in this workspace.');
    const allReports = await tx.productionDailyReport.findMany({
      where: { workspaceId, productionOrderId: report.productionOrderId }
    });
    const summary = summarizeProductionReports(
      allReports.map((item) => ({
        ...item,
        planQuantity: toQuantityNumber(item.planQuantity),
        actualQuantity: toQuantityNumber(item.actualQuantity)
      }))
    );
    const metric = summary.items.find((item) => item.id === report.id) ?? null;
    return {
      today,
      report: {
        ...report,
        planQuantity: toQuantityNumber(report.planQuantity),
        actualQuantity: toQuantityNumber(report.actualQuantity)
      },
      metric,
      planSummary: summary.summary
    };
  });
}

export async function listProductionReports(
  userId: string,
  workspaceId: string,
  filters: {
    orderId?: string | null;
    productionOrderId?: string | null;
    section?: string | null;
    status?: string | null;
    fromDate?: string | null;
    toDate?: string | null;
    search?: string | null;
    limit?: number;
  } = {}
) {
  const access = await requireProductionAccess(userId, workspaceId, 'production_report.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const sectionRaw = (filters.section ?? '').toUpperCase();
  const section = (PRODUCTION_SECTIONS as string[]).includes(sectionRaw) ? (sectionRaw as ProductionSection) : null;
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (PRODUCTION_REPORT_STATUSES as string[]).includes(statusRaw) ? (statusRaw as ProductionReportStatus) : null;
  const fromDate = filters.fromDate ? normalizeDate(filters.fromDate) : null;
  const toDate = filters.toDate ? normalizeDate(filters.toDate) : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 500, 1), 2000);
  return withTenant(workspaceId, userId, async (tx) => {
    const reports = await tx.productionDailyReport.findMany({
      where: {
        workspaceId,
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(fromDate ? { reportDate: { gte: fromDate } } : {}),
        ...(toDate ? { reportDate: { lte: toDate } } : {}),
        ...(search
          ? {
              OR: [
                { reportNo: { contains: search, mode: 'insensitive' } },
                { lineName: { contains: search, mode: 'insensitive' } },
                { delayReason: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { productionOrder: { productionOrderNo: { contains: search, mode: 'insensitive' } } }
              ]
            }
          : {})
      },
      include: {
        plan: { select: { id: true, planNo: true } },
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } }
      },
      orderBy: [{ reportDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const grouped = new Map<string, typeof reports>();
    for (const report of reports) {
      const list = grouped.get(report.productionOrderId) ?? [];
      list.push(report);
      grouped.set(report.productionOrderId, list);
    }
    const metricById = new Map<string, ProductionReportMetric>();
    const summaries = new Map<string, ProductionSummary>();
    for (const [productionOrderId, list] of grouped.entries()) {
      const summary = summarizeProductionReports(
        list.map((report) => ({
          ...report,
          planQuantity: toQuantityNumber(report.planQuantity),
          actualQuantity: toQuantityNumber(report.actualQuantity)
        }))
      );
      summaries.set(productionOrderId, summary.summary);
      for (const item of summary.items) metricById.set(item.id, item);
    }
    let items = reports.map((report) => {
      const metric = metricById.get(report.id);
      return {
        ...report,
        planQuantity: toQuantityNumber(report.planQuantity),
        actualQuantity: toQuantityNumber(report.actualQuantity),
        efficiencyPercent: metric?.efficiencyPercent ?? computeEfficiencyPercent(report.actualQuantity, report.planQuantity),
        varianceQuantity: metric?.varianceQuantity ?? 0,
        shortfallQuantity: metric?.shortfallQuantity ?? 0,
        dailyWipQuantity: metric?.dailyWipQuantity ?? 0,
        cumulativePlanQuantity: metric?.cumulativePlanQuantity ?? 0,
        cumulativeActualQuantity: metric?.cumulativeActualQuantity ?? 0,
        cumulativeWipQuantity: metric?.cumulativeWipQuantity ?? 0,
        cumulativeEfficiencyPercent: metric?.cumulativeEfficiencyPercent ?? 0,
        isShortfall: metric?.isShortfall ?? false
      };
    });
    if (section) items = items.filter((item) => item.section === section);
    if (status) items = items.filter((item) => item.status === status);
    const total = items.length;
    const totalPlan = roundQuantity(items.reduce((sum, item) => sum + item.planQuantity, 0));
    const totalActual = roundQuantity(items.reduce((sum, item) => sum + item.actualQuantity, 0));
    return {
      today,
      items,
      total,
      summary: {
        totalReportCount: total,
        openReportCount: items.filter((item) => item.status === 'OPEN').length,
        closedReportCount: items.filter((item) => item.status === 'CLOSED').length,
        shortfallReportCount: items.filter((item) => item.isShortfall).length,
        totalPlanQuantity: totalPlan,
        totalActualQuantity: totalActual,
        efficiencyPercent: computeEfficiencyPercent(totalActual, totalPlan),
        wipQuantity: roundQuantity(Math.max(totalPlan - totalActual, 0))
      }
    };
  });
}

export async function getProductionPlanOverview(userId: string, workspaceId: string, productionOrderId: string) {
  requireUuid(productionOrderId, 'The production order could not be found.');
  const access = await requireProductionAccess(userId, workspaceId, 'production_report.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const production = await tx.productionOrder.findFirst({
      where: { id: productionOrderId, workspaceId },
      include: {
        factory: { select: { id: true, name: true, code: true } },
        order: { select: { id: true, orderNo: true, styleNo: true, buyer: { select: { id: true, name: true } } } },
        productionPlan: {
          include: {
            lines: { orderBy: [{ section: 'asc' }, { lineName: 'asc' }] },
            reports: { orderBy: [{ reportDate: 'asc' }, { createdAt: 'asc' }] }
          }
        }
      }
    });
    if (!production) throw new NotFoundError('The production order could not be found in this workspace.');
    const plan = production.productionPlan ? buildProductionPlanView(production.productionPlan, today) : null;
    const { productionPlan: _ignored, ...productionOrder } = production;
    return { today, timeZone: access.workspace.timezone, productionOrder, plan };
  });
}

export async function listProductionPlans(
  userId: string,
  workspaceId: string,
  filters: { search?: string | null; status?: string | null; delayedOnly?: boolean; limit?: number } = {}
) {
  const access = await requireProductionAccess(userId, workspaceId, 'production_report.read');
  const today = todayInTimeZone(access.workspace.timezone);
  const search = (filters.search ?? '').trim().slice(0, 100);
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (PRODUCTION_PLAN_STATUSES as string[]).includes(statusRaw) ? (statusRaw as ProductionPlanStatus) : null;
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  return withTenant(workspaceId, userId, async (tx) => {
    const productionOrders = await tx.productionOrder.findMany({
      where: {
        workspaceId,
        ...(search
          ? {
              OR: [
                { productionOrderNo: { contains: search, mode: 'insensitive' } },
                { factoryPoNo: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { order: { buyer: { name: { contains: search, mode: 'insensitive' } } } },
                { factory: { name: { contains: search, mode: 'insensitive' } } }
              ]
            }
          : {})
      },
      include: {
        factory: { select: { id: true, name: true, code: true } },
        order: { select: { id: true, orderNo: true, styleNo: true, buyer: { select: { id: true, name: true } } } },
        productionPlan: {
          include: {
            lines: { orderBy: [{ section: 'asc' }, { lineName: 'asc' }] },
            reports: { orderBy: [{ reportDate: 'asc' }, { createdAt: 'asc' }] }
          }
        }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const items = productionOrders.map((production) => {
      const plan = production.productionPlan ? buildProductionPlanView(production.productionPlan, today) : null;
      const { productionPlan: _ignored, ...productionOrder } = production;
      return {
        productionOrder,
        plan,
        hasPlan: !!plan,
        riskSeverity: plan?.risk.severity ?? 'NONE'
      };
    });
    let filtered = items;
    if (status) filtered = filtered.filter((item) => item.plan?.status === status);
    if (filters.delayedOnly) filtered = filtered.filter((item) => item.plan && item.plan.risk.severity !== 'NONE');
    let todayPlanQuantity = 0;
    let todayActualQuantity = 0;
    for (const item of items) {
      if (!item.plan) continue;
      for (const report of item.plan.reports) {
        if (report.reportDateString !== today) continue;
        todayPlanQuantity += report.planQuantityNumber;
        todayActualQuantity += report.actualQuantityNumber;
      }
    }
    return {
      today,
      timeZone: access.workspace.timezone,
      items: filtered,
      total: filtered.length,
      summary: {
        productionOrders: items.length,
        withPlan: items.filter((item) => item.hasPlan).length,
        noPlan: items.filter((item) => !item.hasPlan).length,
        activePlans: items.filter((item) => item.plan?.status === 'ACTIVE').length,
        delayedPlans: items.filter((item) => item.plan && item.plan.risk.severity !== 'NONE').length,
        criticalPlans: items.filter((item) => item.plan?.risk.severity === 'CRITICAL').length,
        lowEfficiencyPlans: items.filter((item) => item.plan?.risk.lowEfficiency).length,
        todayEfficiencyPercent: computeEfficiencyPercent(todayActualQuantity, todayPlanQuantity)
      }
    };
  });
}

export function productionStatusLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function nextDefaultCorrectiveDueDate(today: string): string {
  return addDaysToDateString(today, 3);
}

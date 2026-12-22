import { Prisma, type DefectSeverity, type DefectStatus, type QualityInspectionStatus, type QualityInspectionType } from '@prisma/client';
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
  requiredDate,
  requiredNumber,
  requireWorkflowAccess
} from './shared';
import {
  computeDefectOverdueState,
  computeInspectionPassRate
} from './production-calc';
import { dateOnly, toQuantityNumber } from './materials-calc';
import { addDaysToDateString, todayInTimeZone } from './tna-calc';

type Tx = Prisma.TransactionClient;

export const QUALITY_INSPECTION_TYPES: QualityInspectionType[] = ['FABRIC', 'TRIMS', 'INLINE', 'MIDLINE', 'FINAL', 'OTHER'];
export const QUALITY_INSPECTION_STATUSES: QualityInspectionStatus[] = ['SCHEDULED', 'PASS', 'FAIL', 'PENDING_REINSPECTION', 'CANCELLED'];
export const DEFECT_SEVERITIES: DefectSeverity[] = ['MINOR', 'MAJOR', 'CRITICAL'];
export const DEFECT_STATUSES: DefectStatus[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'CANCELLED'];

function optionalUuid() {
  return z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value === null ? null : value),
    z.string().uuid('Select a valid record.').nullable().optional()
  );
}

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

export async function requireQualityAccess(
  userId: string,
  workspaceId: string,
  permission = 'quality_inspection.read',
  mode: 'read' | 'write' = 'read'
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  return requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: 'module.quality',
    mode
  });
}

async function workspaceToday(tx: Tx, workspaceId: string): Promise<string> {
  const timeZone =
    (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
  return todayInTimeZone(timeZone);
}

async function validateUser(tx: Tx, workspaceId: string, userId: string | null | undefined) {
  if (!userId) return null;
  const member = await tx.workspaceMembership.findFirst({
    where: { workspaceId, userId, status: 'ACTIVE' },
    select: { id: true, user: { select: { name: true } } }
  });
  if (!member) {
    throw new ValidationError('Select an active workspace member.', { responsibleUserId: 'Member not found in this workspace.' });
  }
  return member;
}

async function validateDocument(tx: Tx, workspaceId: string, documentId: string | null | undefined) {
  if (!documentId) return null;
  const document = await tx.document.findFirst({ where: { id: documentId, workspaceId }, select: { id: true } });
  if (!document) {
    throw new ValidationError('Select a document from this workspace.', { reportDocumentId: 'Document not found.' });
  }
  return document.id;
}

async function loadProductionForInspection(tx: Tx, workspaceId: string, productionOrderId: string) {
  const production = await tx.productionOrder.findFirst({
    where: { id: productionOrderId, workspaceId },
    select: {
      id: true,
      productionOrderNo: true,
      orderId: true,
      assignedMerchandiserId: true,
      order: { select: { orderNo: true, sourceInquiryId: true, assignedMerchandiserId: true, buyer: { select: { name: true } } } },
      factory: { select: { id: true, name: true } }
    }
  });
  if (!production) throw new NotFoundError('The production order could not be found in this workspace.');
  return production;
}

const inspectionCreateSchema = z.object({
  productionOrderId: z.string().uuid('Select a production order.'),
  fabricBookingId: optionalUuid(),
  trimBookingId: optionalUuid(),
  type: z.enum(QUALITY_INSPECTION_TYPES as [QualityInspectionType, ...QualityInspectionType[]]),
  scheduledDate: optionalDateField,
  lotQuantity: optionalNumber('Lot quantity', { min: 0, max: 999999999 }),
  inspectionQuantity: optionalNumber('Inspection quantity', { min: 0, max: 999999999 }),
  sampleSize: optionalNumber('Sample size', { min: 1, max: 999999 }),
  aqlStandard: optionalText(80, 'AQL standard'),
  inspectorName: optionalText(160, 'Inspector name'),
  inspectionCompany: optionalText(200, 'Inspection company'),
  remarks: optionalText(2000, 'Remarks'),
  reportDocumentId: optionalUuid()
});

export type InspectionInput = z.input<typeof inspectionCreateSchema>;

const inspectionUpdateSchema = inspectionCreateSchema.omit({ productionOrderId: true }).partial();

export type InspectionUpdateInput = z.input<typeof inspectionUpdateSchema>;

const defectSchema = z.object({
  code: requiredText(60, 'Defect code'),
  description: requiredText(2000, 'Defect description'),
  severity: z.enum(DEFECT_SEVERITIES as [DefectSeverity, ...DefectSeverity[]]).optional(),
  quantity: optionalNumber('Defect quantity', { min: 1, max: 999999 }),
  rootCause: optionalText(2000, 'Root cause'),
  correctiveAction: requiredText(2000, 'Corrective action'),
  responsibleUserId: optionalUuid(),
  responsibleParty: optionalText(200, 'Responsible party'),
  dueDate: requiredDate('Due date'),
  reInspectionDate: optionalDateField,
  evidenceDocumentId: optionalUuid()
});

export type DefectInput = z.input<typeof defectSchema>;

const standAloneDefectSchema = defectSchema.extend({
  inspectionId: z.string().uuid('Select an inspection.')
});

export type StandaloneDefectInput = z.input<typeof standAloneDefectSchema>;

const inspectionResultSchema = z.object({
  status: z.enum(['PASS', 'FAIL']),
  inspectionDate: optionalDateField,
  lotQuantity: optionalNumber('Lot quantity', { min: 0, max: 999999999 }),
  inspectionQuantity: requiredNumber('Inspection quantity', { positive: true, max: 999999999 }),
  sampleSize: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : typeof value === 'string' ? Number(value) : value),
    z.number().int('Sample size must be a whole number.').positive('Sample size must be greater than zero.').max(999999)
  ),
  aqlStandard: requiredText(80, 'AQL standard'),
  inspectorName: requiredText(160, 'Inspector name'),
  inspectionCompany: optionalText(200, 'Inspection company'),
  result: optionalText(2000, 'Result notes'),
  remarks: optionalText(2000, 'Remarks'),
  reportDocumentId: optionalUuid(),
  defects: z.array(defectSchema).max(50).optional(),
  correctiveAction: optionalText(2000, 'Corrective action'),
  responsibleUserId: optionalUuid(),
  responsibleParty: optionalText(200, 'Responsible party'),
  dueDate: optionalDateField,
  reInspectionDate: optionalDateField
});

export type InspectionResultInput = z.input<typeof inspectionResultSchema>;

const reinspectionSchema = z.object({
  scheduledDate: optionalDateField,
  inspectorName: optionalText(160, 'Inspector name'),
  inspectionCompany: optionalText(200, 'Inspection company'),
  remarks: optionalText(2000, 'Remarks')
});

export type ReinspectionInput = z.input<typeof reinspectionSchema>;

const defectUpdateSchema = defectSchema
  .omit({ code: true, dueDate: true })
  .partial()
  .extend({
    dueDate: optionalDateField,
    status: z.enum(DEFECT_STATUSES as [DefectStatus, ...DefectStatus[]]).optional()
  });

export type DefectUpdateInput = z.input<typeof defectUpdateSchema>;

export async function createInspection(userId: string, workspaceId: string, input: InspectionInput) {
  await requireQualityAccess(userId, workspaceId, 'quality_inspection.create', 'write');
  const parsed = inspectionCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const production = await loadProductionForInspection(tx, workspaceId, data.productionOrderId);
    if (data.fabricBookingId) {
      const booking = await tx.fabricBooking.findFirst({
        where: { id: data.fabricBookingId, workspaceId, productionOrderId: production.id },
        select: { id: true }
      });
      if (!booking) {
        throw new ValidationError('Select a fabric booking for this production order.', {
          fabricBookingId: 'Fabric booking not found for this production order.'
        });
      }
    }
    if (data.trimBookingId) {
      const booking = await tx.trimBooking.findFirst({
        where: { id: data.trimBookingId, workspaceId, productionOrderId: production.id },
        select: { id: true }
      });
      if (!booking) {
        throw new ValidationError('Select a trim booking for this production order.', {
          trimBookingId: 'Trim booking not found for this production order.'
        });
      }
    }
    await validateDocument(tx, workspaceId, data.reportDocumentId);
    const inspectionNo = await nextReference(tx, workspaceId, 'quality_inspection', 'QC');
    const inspection = await tx.qualityInspection.create({
      data: {
        workspaceId,
        inspectionNo,
        orderId: production.orderId,
        productionOrderId: production.id,
        fabricBookingId: data.fabricBookingId ?? null,
        trimBookingId: data.trimBookingId ?? null,
        type: data.type,
        status: 'SCHEDULED',
        scheduledDate: normalizeDate(data.scheduledDate),
        lotQuantity:
          data.lotQuantity === null || data.lotQuantity === undefined ? null : new Prisma.Decimal(data.lotQuantity),
        inspectionQuantity:
          data.inspectionQuantity === null || data.inspectionQuantity === undefined
            ? null
            : new Prisma.Decimal(data.inspectionQuantity),
        sampleSize: data.sampleSize === null || data.sampleSize === undefined ? null : Math.round(data.sampleSize),
        aqlStandard: data.aqlStandard ?? null,
        inspectorName: data.inspectorName ?? null,
        inspectionCompany: data.inspectionCompany ?? null,
        remarks: data.remarks ?? null,
        reportDocumentId: data.reportDocumentId ?? null,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quality_inspection_created',
      eventType: 'QUALITY_INSPECTION_SCHEDULED',
      title: 'Quality inspection scheduled: ' + inspection.inspectionNo,
      summary:
        production.productionOrderNo + ' / ' + production.order.orderNo + ' - ' + inspection.type +
        (inspection.scheduledDate ? ' on ' + dateString(inspection.scheduledDate) : ''),
      inquiryId: production.order.sourceInquiryId,
      orderId: production.orderId,
      productionOrderId: production.id,
      entityType: 'QUALITY_INSPECTION',
      entityId: inspection.id,
      afterData: {
        inspectionNo: inspection.inspectionNo,
        type: inspection.type,
        scheduledDate: dateString(inspection.scheduledDate),
        status: inspection.status
      }
    });
    return { id: inspection.id, inspectionNo: inspection.inspectionNo };
  });
}

export async function updateInspection(
  userId: string,
  workspaceId: string,
  inspectionId: string,
  input: InspectionUpdateInput
) {
  requireUuid(inspectionId, 'The quality inspection could not be found.');
  await requireQualityAccess(userId, workspaceId, 'quality_inspection.update', 'write');
  const parsed = inspectionUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const inspection = await tx.qualityInspection.findFirst({
      where: { id: inspectionId, workspaceId },
      include: { order: { select: { sourceInquiryId: true } }, productionOrder: { select: { productionOrderNo: true } } }
    });
    if (!inspection) throw new NotFoundError('The quality inspection could not be found in this workspace.');
    if (inspection.status !== 'SCHEDULED') {
      throw new ConflictError('Only a scheduled inspection can be edited; record its result through the QC result action.', 'INSPECTION_LOCKED');
    }
    if (data.fabricBookingId) {
      const booking = await tx.fabricBooking.findFirst({
        where: { id: data.fabricBookingId, workspaceId, productionOrderId: inspection.productionOrderId },
        select: { id: true }
      });
      if (!booking) {
        throw new ValidationError('Select a fabric booking for this production order.', {
          fabricBookingId: 'Fabric booking not found for this production order.'
        });
      }
    }
    if (data.trimBookingId) {
      const booking = await tx.trimBooking.findFirst({
        where: { id: data.trimBookingId, workspaceId, productionOrderId: inspection.productionOrderId },
        select: { id: true }
      });
      if (!booking) {
        throw new ValidationError('Select a trim booking for this production order.', {
          trimBookingId: 'Trim booking not found for this production order.'
        });
      }
    }
    if (data.reportDocumentId !== undefined) await validateDocument(tx, workspaceId, data.reportDocumentId);
    const update: Prisma.QualityInspectionUncheckedUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changed: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changed.push(field);
    };
    if (data.type !== undefined && data.type !== inspection.type) {
      update.type = data.type;
      track('type', inspection.type, data.type);
    }
    if (data.fabricBookingId !== undefined && (data.fabricBookingId ?? null) !== inspection.fabricBookingId) {
      update.fabricBookingId = data.fabricBookingId ?? null;
      track('fabricBookingId', inspection.fabricBookingId, data.fabricBookingId ?? null);
    }
    if (data.trimBookingId !== undefined && (data.trimBookingId ?? null) !== inspection.trimBookingId) {
      update.trimBookingId = data.trimBookingId ?? null;
      track('trimBookingId', inspection.trimBookingId, data.trimBookingId ?? null);
    }
    if (data.scheduledDate !== undefined) {
      const next = normalizeDate(data.scheduledDate);
      if (dateString(inspection.scheduledDate) !== dateString(next)) {
        update.scheduledDate = next;
        track('scheduledDate', dateString(inspection.scheduledDate), dateString(next));
      }
    }
    for (const field of ['lotQuantity', 'inspectionQuantity'] as const) {
      if (data[field] !== undefined) {
        const next = data[field] === null || data[field] === undefined ? null : new Prisma.Decimal(data[field]);
        const prev = inspection[field] ? Number(inspection[field].toString()) : null;
        if (prev !== (next ? Number(next.toString()) : null)) {
          update[field] = next;
          track(field, prev, next ? next.toString() : null);
        }
      }
    }
    if (data.sampleSize !== undefined) {
      const next = data.sampleSize === null || data.sampleSize === undefined ? null : Math.round(data.sampleSize);
      if (next !== inspection.sampleSize) {
        update.sampleSize = next;
        track('sampleSize', inspection.sampleSize, next);
      }
    }
    for (const field of ['aqlStandard', 'inspectorName', 'inspectionCompany', 'remarks'] as const) {
      if (data[field] !== undefined && (data[field] ?? null) !== inspection[field]) {
        update[field] = data[field] ?? null;
        track(field, inspection[field], data[field] ?? null);
      }
    }
    if (data.reportDocumentId !== undefined && (data.reportDocumentId ?? null) !== inspection.reportDocumentId) {
      update.reportDocumentId = data.reportDocumentId ?? null;
      track('reportDocumentId', inspection.reportDocumentId, data.reportDocumentId ?? null);
    }
    if (changed.length === 0) return inspection;
    const updated = await tx.qualityInspection.update({ where: { id: inspection.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quality_inspection_updated',
      eventType: 'QUALITY_INSPECTION_UPDATED',
      title: 'Quality inspection updated: ' + inspection.inspectionNo,
      summary: inspection.productionOrder.productionOrderNo + ': ' + changed.join(', '),
      inquiryId: inspection.order.sourceInquiryId,
      orderId: inspection.orderId,
      productionOrderId: inspection.productionOrderId,
      entityType: 'QUALITY_INSPECTION',
      entityId: inspection.id,
      beforeData: before,
      afterData: after
    });
    return updated;
  });
}

async function createDefectsForInspectionInTx(
  tx: Tx,
  params: {
    workspaceId: string;
    actorUserId: string;
    inspection: {
      id: string;
      orderId: string;
      productionOrderId: string;
      inspectionNo: string;
      createdBy: string | null;
    };
    defects: Array<z.infer<typeof defectSchema>>;
    fallback?: {
      description: string;
      quantity: number | null;
      correctiveAction: string | null;
      responsibleUserId: string | null;
      responsibleParty: string | null;
      dueDate: Date | null;
      reInspectionDate: Date | null;
    };
    defaultResponsibleUserId: string | null;
    today: string;
  }
) {
  const explicit = params.defects;
  const rows: Prisma.QualityDefectCreateManyInput[] = [];
  if (explicit.length > 0) {
    const seen = new Set<string>();
    for (const defect of explicit) {
      const code = defect.code.trim();
      if (seen.has(code.toLowerCase())) {
        throw new ValidationError('Defect codes must be unique for this inspection.', { defects: 'Duplicate defect code ' + code + '.' });
      }
      seen.add(code.toLowerCase());
      const member = await validateUser(tx, params.workspaceId, defect.responsibleUserId);
      await validateDocument(tx, params.workspaceId, defect.evidenceDocumentId);
      rows.push({
        workspaceId: params.workspaceId,
        inspectionId: params.inspection.id,
        orderId: params.inspection.orderId,
        productionOrderId: params.inspection.productionOrderId,
        code,
        description: defect.description,
        severity: defect.severity ?? 'MAJOR',
        quantity: defect.quantity === null || defect.quantity === undefined ? 1 : Math.round(defect.quantity),
        rootCause: defect.rootCause ?? null,
        correctiveAction: defect.correctiveAction,
        responsibleUserId: defect.responsibleUserId ?? null,
        responsibleParty: defect.responsibleParty ?? member?.user.name ?? null,
        dueDate: normalizeDate(defect.dueDate)!,
        status: 'OPEN',
        reInspectionDate: normalizeDate(defect.reInspectionDate),
        evidenceDocumentId: defect.evidenceDocumentId ?? null,
        createdBy: params.actorUserId
      });
    }
  } else if (params.fallback) {
    const member = await validateUser(tx, params.workspaceId, params.fallback.responsibleUserId);
    const dueDate = normalizeDate(params.fallback.dueDate) ?? new Date(addDaysToDateString(params.today, 3) + 'T00:00:00.000Z');
    rows.push({
      workspaceId: params.workspaceId,
      inspectionId: params.inspection.id,
      orderId: params.inspection.orderId,
      productionOrderId: params.inspection.productionOrderId,
      code: 'D1',
      description: params.fallback.description,
      severity: 'MAJOR',
      quantity: params.fallback.quantity ?? 1,
      rootCause: 'Failed inspection result',
      correctiveAction:
        params.fallback.correctiveAction ?? 'Correct the failed inspection points and submit for re-inspection.',
      responsibleUserId: params.fallback.responsibleUserId ?? params.defaultResponsibleUserId,
      responsibleParty:
        params.fallback.responsibleParty ??
        member?.user.name ??
        null,
      dueDate,
      status: 'OPEN',
      reInspectionDate: normalizeDate(params.fallback.reInspectionDate),
      createdBy: params.actorUserId
    });
  }
  for (const row of rows) {
    await tx.qualityDefect.create({ data: row });
    await logWorkflowEvent(tx, {
      workspaceId: params.workspaceId,
      actorUserId: params.actorUserId,
      action: 'workflow.defect_created',
      eventType: 'DEFECT_CORRECTIVE_ACTION_CREATED',
      title: 'Defective action created: ' + row.code,
      summary: row.description.slice(0, 180) + ' - due ' + dateString(row.dueDate),
      orderId: row.orderId,
      productionOrderId: row.productionOrderId,
      entityType: 'QUALITY_DEFECT',
      entityId: row.id ?? null,
      afterData: {
        code: row.code,
        severity: row.severity,
        correctiveAction: row.correctiveAction,
        dueDate: dateString(row.dueDate),
        status: row.status
      }
    });
  }
  return rows.length;
}

async function syncInspectionToTnaInTx(
  tx: Tx,
  params: {
    workspaceId: string;
    actorUserId: string;
    inspection: {
      id: string;
      productionOrderId: string;
      orderId: string;
      type: QualityInspectionType;
      inspectionNo: string;
      inspectionDate: Date | null;
      result: string | null;
    };
    inspectionStatus: 'PASS' | 'FAIL';
    today: string;
  }
) {
  const code = params.inspection.type === 'FABRIC' ? 'FABRIC_INSPECTION' : params.inspection.type === 'FINAL' ? 'FINAL_INSPECTION' : null;
  if (!code) return null;
  const activity = await tx.tnaActivity.findFirst({
    where: { workspaceId: params.workspaceId, productionOrderId: params.inspection.productionOrderId, code },
    include: { order: { select: { orderNo: true, sourceInquiryId: true } }, productionOrder: { select: { productionOrderNo: true } } }
  });
  if (!activity) return null;
  const update: Prisma.TnaActivityUpdateInput = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const track = (field: string, previous: unknown, next: unknown) => {
    before[field] = previous;
    after[field] = next;
  };
  if (params.inspectionStatus === 'PASS') {
    if (activity.status !== 'COMPLETED') {
      update.status = 'COMPLETED';
      track('status', activity.status, 'COMPLETED');
    }
    const date = params.inspection.inspectionDate ?? new Date(params.today + 'T00:00:00.000Z');
    if (!activity.actualDate) {
      update.actualDate = date;
      track('actualDate', null, dateString(date));
    }
    if (activity.delayReason && /inspection/i.test(activity.delayReason)) {
      update.delayReason = null;
      track('delayReason', activity.delayReason, null);
    }
  } else {
    const reason = 'Failed ' + params.inspection.type + ' inspection ' + params.inspection.inspectionNo +
      (params.inspection.result ? ': ' + params.inspection.result.slice(0, 300) : '');
    if (activity.delayReason !== reason) {
      update.delayReason = reason;
      track('delayReason', activity.delayReason, reason);
    }
    if (activity.status === 'COMPLETED') {
      update.status = 'IN_PROGRESS';
      track('status', activity.status, 'IN_PROGRESS');
    }
  }
  if (Object.keys(update).length === 0) return { activityId: activity.id, code };
  await tx.tnaActivity.update({ where: { id: activity.id }, data: update });
  await tx.tnaActivityChange.create({
    data: {
      workspaceId: params.workspaceId,
      activityId: activity.id,
      changedBy: params.actorUserId,
      changeType: 'QUALITY_SYNC',
      beforeData: before as Prisma.InputJsonValue,
      afterData: after as Prisma.InputJsonValue,
      note: 'Synced from quality inspection ' + params.inspection.inspectionNo + ' (' + params.inspectionStatus + ')'
    }
  });
  await logWorkflowEvent(tx, {
    workspaceId: params.workspaceId,
    actorUserId: params.actorUserId,
    action: 'workflow.tna_activity_quality_synced',
    eventType: 'TNA_ACTIVITY_QUALITY_SYNCED',
    title: activity.name + ' quality result synced',
    summary:
      activity.productionOrder.productionOrderNo + ' / ' + activity.order.orderNo + ': ' +
      params.inspectionStatus + ' (' + params.inspection.inspectionNo + ')',
    inquiryId: activity.order.sourceInquiryId,
    orderId: activity.orderId,
    productionOrderId: activity.productionOrderId,
    entityType: 'TNA_ACTIVITY',
    entityId: activity.id,
    beforeData: before,
    afterData: after
  });
  return { activityId: activity.id, code };
}

export async function recordInspectionResult(
  userId: string,
  workspaceId: string,
  inspectionId: string,
  input: InspectionResultInput
) {
  requireUuid(inspectionId, 'The quality inspection could not be found.');
  await requireQualityAccess(userId, workspaceId, 'quality_inspection.close', 'write');
  const parsed = inspectionResultSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const inspection = await tx.qualityInspection.findFirst({
      where: { id: inspectionId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true, assignedMerchandiserId: true } },
        productionOrder: { select: { productionOrderNo: true, assignedMerchandiserId: true } },
        reinspectionOf: { select: { id: true, status: true, inspectionNo: true } }
      }
    });
    if (!inspection) throw new NotFoundError('The quality inspection could not be found in this workspace.');
    if (inspection.status !== 'SCHEDULED') {
      throw new ConflictError(
        inspection.status === 'PASS' || inspection.status === 'FAIL'
          ? 'The inspection result has already been recorded.'
          : 'This inspection cannot receive a result in its current status.',
        'INSPECTION_RESULT_RECORDED'
      );
    }
    await validateDocument(tx, workspaceId, data.reportDocumentId);
    if (data.defects && data.defects.length > 0) {
      for (const defect of data.defects) {
        await validateUser(tx, workspaceId, defect.responsibleUserId);
        await validateDocument(tx, workspaceId, defect.evidenceDocumentId);
      }
    }
    const today = await workspaceToday(tx, workspaceId);
    const inspectionDate = normalizeDate(data.inspectionDate) ?? new Date(today + 'T00:00:00.000Z');
    const lotQuantity =
      data.lotQuantity === null || data.lotQuantity === undefined
        ? inspection.lotQuantity
        : new Prisma.Decimal(data.lotQuantity);
    const updated = await tx.qualityInspection.update({
      where: { id: inspection.id },
      data: {
        status: data.status,
        inspectionDate,
        lotQuantity,
        inspectionQuantity: new Prisma.Decimal(data.inspectionQuantity),
        sampleSize: data.sampleSize,
        aqlStandard: data.aqlStandard,
        inspectorName: data.inspectorName,
        inspectionCompany: data.inspectionCompany ?? inspection.inspectionCompany,
        result: data.result ?? null,
        remarks: data.remarks ?? inspection.remarks,
        reportDocumentId: data.reportDocumentId ?? inspection.reportDocumentId
      }
    });
    let defectCount = 0;
    if (data.status === 'FAIL') {
      const defaultResponsible =
        data.responsibleUserId ??
        inspection.productionOrder.assignedMerchandiserId ??
        inspection.order.assignedMerchandiserId ??
        inspection.createdBy;
      defectCount = await createDefectsForInspectionInTx(tx, {
        workspaceId,
        actorUserId: userId,
        inspection: {
          id: inspection.id,
          orderId: inspection.orderId,
          productionOrderId: inspection.productionOrderId,
          inspectionNo: inspection.inspectionNo,
          createdBy: inspection.createdBy
        },
        defects: data.defects ?? [],
        fallback:
          !data.defects || data.defects.length === 0
            ? {
                description: data.result ?? 'Failed ' + inspection.type.toLowerCase() + ' inspection ' + inspection.inspectionNo,
                quantity: data.sampleSize,
                correctiveAction: data.correctiveAction ?? null,
                responsibleUserId: data.responsibleUserId ?? null,
                responsibleParty: data.responsibleParty ?? null,
                dueDate: normalizeDate(data.dueDate),
                reInspectionDate: normalizeDate(data.reInspectionDate)
              }
            : undefined,
        defaultResponsibleUserId: defaultResponsible,
        today
      });
    }
    if (inspection.reinspectionOfId) {
      await tx.qualityInspection.update({
        where: { id: inspection.reinspectionOfId },
        data: { status: data.status === 'PASS' ? 'FAIL' : 'PENDING_REINSPECTION' }
      });
    }
    await syncInspectionToTnaInTx(tx, {
      workspaceId,
      actorUserId: userId,
      inspection: {
        id: inspection.id,
        productionOrderId: inspection.productionOrderId,
        orderId: inspection.orderId,
        type: inspection.type,
        inspectionNo: inspection.inspectionNo,
        inspectionDate,
        result: data.result ?? null
      },
      inspectionStatus: data.status,
      today
    });
    const score = Math.round((data.inspectionQuantity > 0 ? Math.min(data.sampleSize / data.inspectionQuantity, 1) : 0) * 100);
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quality_inspection_result_recorded',
      eventType: data.status === 'PASS' ? 'QUALITY_INSPECTION_PASSED' : 'QUALITY_INSPECTION_FAILED',
      title: 'Quality inspection ' + data.status.toLowerCase() + ': ' + inspection.inspectionNo,
      summary:
        inspection.productionOrder.productionOrderNo + ' / ' + inspection.order.orderNo + ' - ' +
        inspection.type + ' inspection - quantity ' + data.inspectionQuantity +
        ', sample ' + data.sampleSize + ', ' + data.aqlStandard +
        (defectCount > 0 ? ' - ' + defectCount + ' corrective action record(s) created' : ''),
      inquiryId: inspection.order.sourceInquiryId,
      orderId: inspection.orderId,
      productionOrderId: inspection.productionOrderId,
      entityType: 'QUALITY_INSPECTION',
      entityId: inspection.id,
      beforeData: { status: inspection.status },
      afterData: {
        status: data.status,
        inspectionDate: dateString(inspectionDate),
        inspectionQuantity: data.inspectionQuantity,
        sampleSize: data.sampleSize,
        aqlStandard: data.aqlStandard,
        defectCount,
        auditSampleScore: score
      }
    });
    return { ...updated, defectCount };
  });
}

export async function createReinspection(
  userId: string,
  workspaceId: string,
  originalInspectionId: string,
  input: ReinspectionInput = {}
) {
  requireUuid(originalInspectionId, 'The quality inspection could not be found.');
  await requireQualityAccess(userId, workspaceId, 'quality_inspection.create', 'write');
  const parsed = reinspectionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const original = await tx.qualityInspection.findFirst({
      where: { id: originalInspectionId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        productionOrder: { select: { productionOrderNo: true } },
        reinspections: { select: { id: true, status: true } }
      }
    });
    if (!original) throw new NotFoundError('The quality inspection could not be found in this workspace.');
    if (original.status !== 'FAIL' && original.status !== 'PENDING_REINSPECTION') {
      throw new ConflictError('Only a failed inspection can be re-inspected.', 'INSPECTION_NOT_FAILED');
    }
    if (original.reinspections.some((item) => item.status === 'SCHEDULED')) {
      throw new ConflictError('A re-inspection is already scheduled for this inspection.', 'REINSPECTION_ALREADY_OPEN');
    }
    const inspectionNo = await nextReference(tx, workspaceId, 'quality_inspection', 'QC');
    const reinspection = await tx.qualityInspection.create({
      data: {
        workspaceId,
        inspectionNo,
        orderId: original.orderId,
        productionOrderId: original.productionOrderId,
        fabricBookingId: original.fabricBookingId,
        trimBookingId: original.trimBookingId,
        type: original.type,
        status: 'SCHEDULED',
        scheduledDate: normalizeDate(data.scheduledDate) ?? new Date((await workspaceToday(tx, workspaceId)) + 'T00:00:00.000Z'),
        lotQuantity: original.lotQuantity,
        inspectionQuantity: original.inspectionQuantity,
        sampleSize: original.sampleSize,
        aqlStandard: original.aqlStandard,
        inspectorName: data.inspectorName ?? original.inspectorName,
        inspectionCompany: data.inspectionCompany ?? original.inspectionCompany,
        remarks: data.remarks ?? null,
        reinspectionOfId: original.id,
        createdBy: userId
      }
    });
    await tx.qualityInspection.update({ where: { id: original.id }, data: { status: 'PENDING_REINSPECTION' } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quality_reinspection_created',
      eventType: 'QUALITY_REINSPECTION_CREATED',
      title: 'Re-inspection scheduled: ' + reinspection.inspectionNo,
      summary: original.productionOrder.productionOrderNo + ' - re-inspection of ' + original.inspectionNo,
      inquiryId: original.order.sourceInquiryId,
      orderId: original.orderId,
      productionOrderId: original.productionOrderId,
      entityType: 'QUALITY_INSPECTION',
      entityId: reinspection.id,
      afterData: {
        inspectionNo: reinspection.inspectionNo,
        reinspectionOf: original.inspectionNo,
        scheduledDate: dateString(reinspection.scheduledDate)
      }
    });
    return { id: reinspection.id, inspectionNo: reinspection.inspectionNo, reinspectionOfId: original.id };
  });
}

export async function cancelInspection(userId: string, workspaceId: string, inspectionId: string, reason?: string | null) {
  requireUuid(inspectionId, 'The quality inspection could not be found.');
  await requireQualityAccess(userId, workspaceId, 'quality_inspection.update', 'write');
  const parsed = optionalText(1000, 'Cancellation reason').safeParse(reason ?? null);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  return withTenant(workspaceId, userId, async (tx) => {
    const inspection = await tx.qualityInspection.findFirst({
      where: { id: inspectionId, workspaceId },
      include: { order: { select: { sourceInquiryId: true } }, productionOrder: { select: { productionOrderNo: true } } }
    });
    if (!inspection) throw new NotFoundError('The quality inspection could not be found in this workspace.');
    if (inspection.status !== 'SCHEDULED') {
      throw new ConflictError('Only a scheduled inspection can be cancelled.', 'INSPECTION_LOCKED');
    }
    const updated = await tx.qualityInspection.update({ where: { id: inspection.id }, data: { status: 'CANCELLED' } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quality_inspection_cancelled',
      eventType: 'QUALITY_INSPECTION_CANCELLED',
      title: 'Quality inspection cancelled: ' + inspection.inspectionNo,
      summary: inspection.productionOrder.productionOrderNo + (parsed.data ? ' - ' + parsed.data : ''),
      inquiryId: inspection.order.sourceInquiryId,
      orderId: inspection.orderId,
      productionOrderId: inspection.productionOrderId,
      entityType: 'QUALITY_INSPECTION',
      entityId: inspection.id
    });
    return updated;
  });
}

export async function createDefect(userId: string, workspaceId: string, input: StandaloneDefectInput) {
  await requireQualityAccess(userId, workspaceId, 'defect.create', 'write');
  const parsed = standAloneDefectSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const inspection = await tx.qualityInspection.findFirst({
      where: { id: data.inspectionId, workspaceId },
      select: { id: true, orderId: true, productionOrderId: true, status: true, order: { select: { sourceInquiryId: true } }, productionOrder: { select: { productionOrderNo: true } } }
    });
    if (!inspection) throw new NotFoundError('The quality inspection could not be found in this workspace.');
    if (inspection.status === 'CANCELLED') {
      throw new ConflictError('A cancelled inspection cannot receive defects.', 'INSPECTION_CANCELLED');
    }
    const duplicate = await tx.qualityDefect.findFirst({
      where: { inspectionId: inspection.id, code: data.code },
      select: { id: true }
    });
    if (duplicate) {
      throw new ValidationError('Defect code must be unique for this inspection.', { code: 'This defect code already exists on the inspection.' });
    }
    const member = await validateUser(tx, workspaceId, data.responsibleUserId);
    await validateDocument(tx, workspaceId, data.evidenceDocumentId);
    const defect = await tx.qualityDefect.create({
      data: {
        workspaceId,
        inspectionId: inspection.id,
        orderId: inspection.orderId,
        productionOrderId: inspection.productionOrderId,
        code: data.code,
        description: data.description,
        severity: data.severity ?? 'MAJOR',
        quantity: data.quantity === null || data.quantity === undefined ? 1 : Math.round(data.quantity),
        rootCause: data.rootCause ?? null,
        correctiveAction: data.correctiveAction,
        responsibleUserId: data.responsibleUserId ?? null,
        responsibleParty: data.responsibleParty ?? member?.user.name ?? null,
        dueDate: normalizeDate(data.dueDate)!,
        status: 'OPEN',
        reInspectionDate: normalizeDate(data.reInspectionDate),
        evidenceDocumentId: data.evidenceDocumentId ?? null,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.defect_created',
      eventType: 'DEFECT_CORRECTIVE_ACTION_CREATED',
      title: 'Corrective action created: ' + defect.code,
      summary: inspection.productionOrder.productionOrderNo + ' - due ' + dateString(defect.dueDate),
      inquiryId: inspection.order.sourceInquiryId,
      orderId: inspection.orderId,
      productionOrderId: inspection.productionOrderId,
      entityType: 'QUALITY_DEFECT',
      entityId: defect.id,
      afterData: { code: defect.code, severity: defect.severity, correctiveAction: defect.correctiveAction, dueDate: dateString(defect.dueDate) }
    });
    return defect;
  });
}

export async function updateDefect(
  userId: string,
  workspaceId: string,
  defectId: string,
  input: DefectUpdateInput
) {
  requireUuid(defectId, 'The quality defect could not be found.');
  await requireQualityAccess(userId, workspaceId, 'defect.update', 'write');
  const parsed = defectUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const defect = await tx.qualityDefect.findFirst({
      where: { id: defectId, workspaceId },
      include: { inspection: { select: { inspectionNo: true } }, productionOrder: { select: { productionOrderNo: true } } }
    });
    if (!defect) throw new NotFoundError('The quality defect could not be found in this workspace.');
    if (defect.status === 'CLOSED' || defect.status === 'CANCELLED') {
      throw new ConflictError('A closed or cancelled defect cannot be edited.', 'DEFECT_CLOSED');
    }
    if (data.responsibleUserId !== undefined) await validateUser(tx, workspaceId, data.responsibleUserId);
    if (data.evidenceDocumentId !== undefined) await validateDocument(tx, workspaceId, data.evidenceDocumentId);
    let nextStatus: DefectStatus = defect.status;
    if (data.status && data.status !== defect.status) {
      const allowed: Record<DefectStatus, DefectStatus[]> = {
        OPEN: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
        IN_PROGRESS: ['OPEN', 'RESOLVED', 'CANCELLED'],
        RESOLVED: ['IN_PROGRESS', 'OPEN', 'CANCELLED'],
        CLOSED: [],
        CANCELLED: []
      };
      if (data.status === 'CLOSED') {
        throw new ConflictError('Use the close action to close a corrective action.', 'DEFECT_USE_CLOSE_ACTION');
      }
      if (!allowed[defect.status].includes(data.status)) {
        throw new ConflictError('Defect cannot move from ' + defect.status + ' to ' + data.status + '.', 'INVALID_STATUS_TRANSITION');
      }
      nextStatus = data.status;
    }
    const update: Prisma.QualityDefectUncheckedUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changed: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changed.push(field);
    };
    if (data.description !== undefined && data.description !== defect.description) {
      update.description = data.description;
      track('description', defect.description, data.description);
    }
    if (data.severity !== undefined && data.severity !== defect.severity) {
      update.severity = data.severity;
      track('severity', defect.severity, data.severity);
    }
    if (data.quantity !== undefined) {
      const next = data.quantity === null || data.quantity === undefined ? null : Math.round(data.quantity);
      if (next !== defect.quantity) {
        update.quantity = next;
        track('quantity', defect.quantity, next);
      }
    }
    if (data.rootCause !== undefined && (data.rootCause ?? null) !== defect.rootCause) {
      update.rootCause = data.rootCause ?? null;
      track('rootCause', defect.rootCause, data.rootCause ?? null);
    }
    if (data.correctiveAction !== undefined && data.correctiveAction !== defect.correctiveAction) {
      update.correctiveAction = data.correctiveAction;
      track('correctiveAction', defect.correctiveAction, data.correctiveAction);
    }
    if (data.responsibleUserId !== undefined && (data.responsibleUserId ?? null) !== defect.responsibleUserId) {
      update.responsibleUserId = data.responsibleUserId ?? null;
      track('responsibleUserId', defect.responsibleUserId, data.responsibleUserId ?? null);
    }
    if (data.responsibleParty !== undefined && (data.responsibleParty ?? null) !== defect.responsibleParty) {
      update.responsibleParty = data.responsibleParty ?? null;
      track('responsibleParty', defect.responsibleParty, data.responsibleParty ?? null);
    }
    if (data.dueDate !== undefined) {
      const next = normalizeDate(data.dueDate);
      if (!next) {
        throw new ValidationError('Please check the highlighted fields.', { dueDate: 'Due date is required.' });
      }
      if (dateString(defect.dueDate) !== dateString(next)) {
        update.dueDate = next;
        track('dueDate', dateString(defect.dueDate), dateString(next));
      }
    }
    if (data.reInspectionDate !== undefined) {
      const next = normalizeDate(data.reInspectionDate);
      if (dateString(defect.reInspectionDate) !== dateString(next)) {
        update.reInspectionDate = next;
        track('reInspectionDate', dateString(defect.reInspectionDate), dateString(next));
      }
    }
    if (data.evidenceDocumentId !== undefined && (data.evidenceDocumentId ?? null) !== defect.evidenceDocumentId) {
      update.evidenceDocumentId = data.evidenceDocumentId ?? null;
      track('evidenceDocumentId', defect.evidenceDocumentId, data.evidenceDocumentId ?? null);
    }
    if (nextStatus !== defect.status) {
      update.status = nextStatus;
      track('status', defect.status, nextStatus);
    }
    if (changed.length === 0) return defect;
    const updated = await tx.qualityDefect.update({ where: { id: defect.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.defect_updated',
      eventType: 'DEFECT_UPDATED',
      title: 'Corrective action updated: ' + defect.code,
      summary: defect.productionOrder.productionOrderNo + ' / ' + defect.inspection.inspectionNo + ': ' + changed.join(', '),
      orderId: defect.orderId,
      productionOrderId: defect.productionOrderId,
      entityType: 'QUALITY_DEFECT',
      entityId: defect.id,
      beforeData: before,
      afterData: after
    });
    return updated;
  });
}

export async function closeDefect(userId: string, workspaceId: string, defectId: string, note?: string | null) {
  requireUuid(defectId, 'The quality defect could not be found.');
  await requireQualityAccess(userId, workspaceId, 'defect.close', 'write');
  const parsed = optionalText(1000, 'Close note').safeParse(note ?? null);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  return withTenant(workspaceId, userId, async (tx) => {
    const defect = await tx.qualityDefect.findFirst({
      where: { id: defectId, workspaceId },
      include: { inspection: { select: { inspectionNo: true } }, productionOrder: { select: { productionOrderNo: true } } }
    });
    if (!defect) throw new NotFoundError('The quality defect could not be found in this workspace.');
    if (defect.status === 'CLOSED' || defect.status === 'CANCELLED') {
      throw new ConflictError('This corrective action is already closed or cancelled.', 'DEFECT_CLOSED');
    }
    const updated = await tx.qualityDefect.update({
      where: { id: defect.id },
      data: { status: 'CLOSED', closedBy: userId, closedAt: new Date() }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.defect_closed',
      eventType: 'DEFECT_CLOSED',
      title: 'Corrective action closed: ' + defect.code,
      summary: defect.productionOrder.productionOrderNo + ' / ' + defect.inspection.inspectionNo + (parsed.data ? ' - ' + parsed.data : ''),
      orderId: defect.orderId,
      productionOrderId: defect.productionOrderId,
      entityType: 'QUALITY_DEFECT',
      entityId: defect.id,
      beforeData: { status: defect.status },
      afterData: { status: 'CLOSED' }
    });
    return updated;
  });
}

export async function listInspections(
  userId: string,
  workspaceId: string,
  filters: {
    orderId?: string | null;
    productionOrderId?: string | null;
    type?: string | null;
    status?: string | null;
    fromDate?: string | null;
    toDate?: string | null;
    search?: string | null;
    limit?: number;
  } = {}
) {
  const access = await requireQualityAccess(userId, workspaceId, 'quality_inspection.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const typeRaw = (filters.type ?? '').toUpperCase();
  const type = (QUALITY_INSPECTION_TYPES as string[]).includes(typeRaw) ? (typeRaw as QualityInspectionType) : null;
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (QUALITY_INSPECTION_STATUSES as string[]).includes(statusRaw) ? (statusRaw as QualityInspectionStatus) : null;
  const fromDate = filters.fromDate ? normalizeDate(filters.fromDate) : null;
  const toDate = filters.toDate ? normalizeDate(filters.toDate) : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 300, 1), 1000);
  return withTenant(workspaceId, userId, async (tx) => {
    const inspections = await tx.qualityInspection.findMany({
      where: {
        workspaceId,
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(type ? { type } : {}),
        ...(status ? { status } : {}),
        ...(fromDate || toDate
          ? {
              inspectionDate: {
                ...(fromDate ? { gte: fromDate } : {}),
                ...(toDate ? { lte: toDate } : {})
              }
            }
          : {}),
        ...(search
          ? {
              OR: [
                { inspectionNo: { contains: search, mode: 'insensitive' } },
                { inspectorName: { contains: search, mode: 'insensitive' } },
                { inspectionCompany: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { productionOrder: { productionOrderNo: { contains: search, mode: 'insensitive' } } }
              ]
            }
          : {})
      },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        _count: { select: { defects: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const items = inspections.map((inspection) => ({
      ...inspection,
      scheduledDateString: dateString(inspection.scheduledDate),
      inspectionDateString: dateString(inspection.inspectionDate),
      isScheduledOverdue:
        inspection.status === 'SCHEDULED' &&
        !!inspection.scheduledDate &&
        dateString(inspection.scheduledDate)! < today
    }));
    const passRate = computeInspectionPassRate(inspections);
    return {
      today,
      items,
      total: items.length,
      summary: {
        total: items.length,
        scheduled: items.filter((item) => item.status === 'SCHEDULED').length,
        passed: passRate.passed,
        failed: passRate.failed,
        pendingReinspection: items.filter((item) => item.status === 'PENDING_REINSPECTION').length,
        cancelled: items.filter((item) => item.status === 'CANCELLED').length,
        overdueScheduled: items.filter((item) => item.isScheduledOverdue).length,
        failedFinal: items.filter((item) => item.type === 'FINAL' && (item.status === 'FAIL' || item.status === 'PENDING_REINSPECTION')).length,
        passRatePercent: passRate.passRatePercent
      }
    };
  });
}

export async function getInspection(userId: string, workspaceId: string, inspectionId: string) {
  requireUuid(inspectionId, 'The quality inspection could not be found.');
  const access = await requireQualityAccess(userId, workspaceId, 'quality_inspection.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const inspection = await tx.qualityInspection.findFirst({
      where: { id: inspectionId, workspaceId },
      include: {
        order: { select: { id: true, orderNo: true, styleNo: true, sourceInquiryId: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        fabricBooking: { select: { id: true, fabricBookingNo: true, fabricName: true } },
        trimBooking: { select: { id: true, trimBookingNo: true, itemName: true } },
        reinspectionOf: { select: { id: true, inspectionNo: true, status: true, inspectionDate: true } },
        reinspections: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, inspectionNo: true, status: true, scheduledDate: true, inspectionDate: true, result: true }
        },
        defects: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }
      }
    });
    if (!inspection) throw new NotFoundError('The quality inspection could not be found in this workspace.');
    const defectUserIds = new Set<string>();
    for (const defect of inspection.defects) {
      if (defect.responsibleUserId) defectUserIds.add(defect.responsibleUserId);
      if (defect.createdBy) defectUserIds.add(defect.createdBy);
      if (defect.closedBy) defectUserIds.add(defect.closedBy);
    }
    if (inspection.createdBy) defectUserIds.add(inspection.createdBy);
    const users = defectUserIds.size
      ? await tx.user.findMany({
          where: { id: { in: Array.from(defectUserIds) } },
          select: { id: true, name: true, email: true }
        })
      : [];
    const names = new Map(users.map((user) => [user.id, user.name]));
    return {
      today,
      timeZone: access.workspace.timezone,
      ...inspection,
      scheduledDateString: dateString(inspection.scheduledDate),
      inspectionDateString: dateString(inspection.inspectionDate),
      lotQuantity: inspection.lotQuantity ? toQuantityNumber(inspection.lotQuantity) : null,
      inspectionQuantity: inspection.inspectionQuantity ? toQuantityNumber(inspection.inspectionQuantity) : null,
      resultRecorded: inspection.status === 'PASS' || inspection.status === 'FAIL' || inspection.status === 'PENDING_REINSPECTION',
      defects: inspection.defects.map((defect) => ({
        ...defect,
        dueDateString: dateString(defect.dueDate),
        reInspectionDateString: dateString(defect.reInspectionDate),
        overdue: computeDefectOverdueState(defect.dueDate, defect.status, today),
        responsibleName: defect.responsibleUserId ? names.get(defect.responsibleUserId) ?? null : null,
        createdByName: defect.createdBy ? names.get(defect.createdBy) ?? null : null,
        closedByName: defect.closedBy ? names.get(defect.closedBy) ?? null : null
      }))
    };
  });
}

export async function listDefects(
  userId: string,
  workspaceId: string,
  filters: {
    inspectionId?: string | null;
    orderId?: string | null;
    productionOrderId?: string | null;
    status?: string | null;
    severity?: string | null;
    overdueOnly?: boolean;
    search?: string | null;
    limit?: number;
  } = {}
) {
  const access = await requireQualityAccess(userId, workspaceId, 'defect.read');
  if (filters.inspectionId) requireUuid(filters.inspectionId, 'The quality inspection could not be found.');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (DEFECT_STATUSES as string[]).includes(statusRaw) ? (statusRaw as DefectStatus) : null;
  const severityRaw = (filters.severity ?? '').toUpperCase();
  const severity = (DEFECT_SEVERITIES as string[]).includes(severityRaw) ? (severityRaw as DefectSeverity) : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 300, 1), 1000);
  return withTenant(workspaceId, userId, async (tx) => {
    const defects = await tx.qualityDefect.findMany({
      where: {
        workspaceId,
        ...(filters.inspectionId ? { inspectionId: filters.inspectionId } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(status ? { status } : {}),
        ...(severity ? { severity } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
                { correctiveAction: { contains: search, mode: 'insensitive' } },
                { responsibleParty: { contains: search, mode: 'insensitive' } },
                { inspection: { inspectionNo: { contains: search, mode: 'insensitive' } } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { productionOrder: { productionOrderNo: { contains: search, mode: 'insensitive' } } }
              ]
            }
          : {})
      },
      include: {
        inspection: { select: { id: true, inspectionNo: true, type: true, status: true } },
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const userIds = new Set<string>();
    for (const defect of defects) {
      if (defect.responsibleUserId) userIds.add(defect.responsibleUserId);
      if (defect.closedBy) userIds.add(defect.closedBy);
    }
    const users = userIds.size
      ? await tx.user.findMany({ where: { id: { in: Array.from(userIds) } }, select: { id: true, name: true } })
      : [];
    const names = new Map(users.map((user) => [user.id, user.name]));
    let items = defects.map((defect) => ({
      ...defect,
      dueDateString: dateString(defect.dueDate),
      reInspectionDateString: dateString(defect.reInspectionDate),
      overdue: computeDefectOverdueState(defect.dueDate, defect.status, today),
      responsibleName: defect.responsibleUserId ? names.get(defect.responsibleUserId) ?? null : null,
      closedByName: defect.closedBy ? names.get(defect.closedBy) ?? null : null
    }));
    if (filters.overdueOnly) items = items.filter((item) => item.overdue.isOverdue);
    return {
      today,
      items,
      total: items.length,
      summary: {
        total: defects.length,
        open: defects.filter((item) => item.status === 'OPEN').length,
        inProgress: defects.filter((item) => item.status === 'IN_PROGRESS').length,
        resolved: defects.filter((item) => item.status === 'RESOLVED').length,
        closed: defects.filter((item) => item.status === 'CLOSED').length,
        cancelled: defects.filter((item) => item.status === 'CANCELLED').length,
        overdue: defects.filter((item) => computeDefectOverdueState(item.dueDate, item.status, today).isOverdue).length,
        criticalOpen: defects.filter(
          (item) => item.severity === 'CRITICAL' && (item.status === 'OPEN' || item.status === 'IN_PROGRESS')
        ).length
      }
    };
  });
}

export async function getDefect(userId: string, workspaceId: string, defectId: string) {
  requireUuid(defectId, 'The quality defect could not be found.');
  const access = await requireQualityAccess(userId, workspaceId, 'defect.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const defect = await tx.qualityDefect.findFirst({
      where: { id: defectId, workspaceId },
      include: {
        inspection: { select: { id: true, inspectionNo: true, type: true, status: true, inspectionDate: true } },
        order: { select: { id: true, orderNo: true, sourceInquiryId: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } }
      }
    });
    if (!defect) throw new NotFoundError('The quality defect could not be found in this workspace.');
    const userIds = [defect.responsibleUserId, defect.createdBy, defect.closedBy].filter(
      (value): value is string => Boolean(value)
    );
    const users = userIds.length
      ? await tx.user.findMany({ where: { id: { in: Array.from(new Set(userIds)) } }, select: { id: true, name: true, email: true } })
      : [];
    const names = new Map(users.map((user) => [user.id, user.name]));
    return {
      today,
      timeZone: access.workspace.timezone,
      ...defect,
      dueDateString: dateString(defect.dueDate),
      reInspectionDateString: dateString(defect.reInspectionDate),
      overdue: computeDefectOverdueState(defect.dueDate, defect.status, today),
      responsibleName: defect.responsibleUserId ? names.get(defect.responsibleUserId) ?? null : null,
      createdByName: defect.createdBy ? names.get(defect.createdBy) ?? null : null,
      closedByName: defect.closedBy ? names.get(defect.closedBy) ?? null : null
    };
  });
}

export async function listQualityFormOptions(userId: string, workspaceId: string) {
  await requireQualityAccess(userId, workspaceId, 'quality_inspection.read');
  return withTenant(workspaceId, userId, async (tx) => {
    const productionOrders = await tx.productionOrder.findMany({
      where: { workspaceId },
      select: {
        id: true,
        productionOrderNo: true,
        orderId: true,
        order: { select: { orderNo: true, buyer: { select: { name: true } } } },
        factory: { select: { id: true, name: true } },
        fabricBookings: { select: { id: true, fabricBookingNo: true, fabricName: true } },
        trimBookings: { select: { id: true, trimBookingNo: true, itemName: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200
    });
    const memberships = await tx.workspaceMembership.findMany({
      where: { workspaceId, status: 'ACTIVE', user: { isActive: true } },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' }
    });
    return {
      productionOrders,
      members: memberships.map((membership) => membership.user)
    };
  });
}

export async function listInspectionFormOptions(userId: string, workspaceId: string) {
  return listQualityFormOptions(userId, workspaceId);
}

export function qualityStatusLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

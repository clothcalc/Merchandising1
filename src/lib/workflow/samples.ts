import { Prisma, type SampleCategory, type SampleStatus } from '@prisma/client';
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
  requireWorkflowAccess
} from './shared';
import {
  computeSampleTimelineState,
  sampleCategoryToApprovalType
} from './materials-calc';
import { todayInTimeZone, addDaysToDateString, dateOnlyString } from './tna-calc';
import {
  createApprovalRequestInTx,
  submitApprovalRequestInTx
} from './approvals';

type Tx = Prisma.TransactionClient;

export const SAMPLE_CATEGORIES: SampleCategory[] = [
  'DEVELOPMENT',
  'PROTO',
  'FIT',
  'SIZE_SET',
  'SALESMAN',
  'PHOTO',
  'PP',
  'TOP',
  'SHIPMENT',
  'REFERENCE'
];

export const SAMPLE_STATUSES: SampleStatus[] = [
  'REQUESTED',
  'IN_DEVELOPMENT',
  'SUBMITTED',
  'APPROVAL_PENDING',
  'APPROVED',
  'REJECTED',
  'REVISION_REQUESTED',
  'RESUBMITTED',
  'CANCELLED'
];

const EDITABLE_STATUSES: SampleStatus[] = ['REQUESTED', 'IN_DEVELOPMENT', 'REVISION_REQUESTED', 'RESUBMITTED'];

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

function dateString(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export async function requireSampleAccess(
  userId: string,
  workspaceId: string,
  permission = 'sample.read',
  mode: 'read' | 'write' = 'read'
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  return requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: 'module.samples',
    mode
  });
}

async function assertDomainReferences(
  tx: Tx,
  workspaceId: string,
  data: {
    orderId: string;
    productionOrderId?: string | null;
    responsibleUserId?: string | null;
  }
) {
  const order = await tx.order.findFirst({
    where: { id: data.orderId, workspaceId },
    select: { id: true, orderNo: true, sourceInquiryId: true, assignedMerchandiserId: true }
  });
  if (!order) throw new NotFoundError('The order could not be found in this workspace.');
  if (data.productionOrderId) {
    const production = await tx.productionOrder.findFirst({
      where: { id: data.productionOrderId, workspaceId, orderId: order.id },
      select: { id: true }
    });
    if (!production) {
      throw new ValidationError('Select a production order belonging to this order.', {
        productionOrderId: 'Production order not found for this order.'
      });
    }
  }
  if (data.responsibleUserId) {
    const member = await tx.workspaceMembership.findFirst({
      where: { workspaceId, userId: data.responsibleUserId, status: 'ACTIVE' },
      select: { id: true }
    });
    if (!member) {
      throw new ValidationError('Select an active workspace member as responsible.', {
        responsibleUserId: 'Member not found in this workspace.'
      });
    }
  }
  return {
    order,
    responsibleUserId: data.responsibleUserId ?? order.assignedMerchandiserId ?? null
  };
}

const createSampleSchema = z.object({
  orderId: z.string().uuid('Select an order.'),
  productionOrderId: optionalUuid(),
  category: z.enum(SAMPLE_CATEGORIES as [SampleCategory, ...SampleCategory[]]),
  title: requiredText(200, 'Sample title'),
  responsibleUserId: optionalUuid(),
  requestDate: optionalDateField,
  dueDate: optionalDateField,
  size: optionalText(120, 'Size'),
  quantity: optionalNumber('Quantity', { positive: true, max: 999999 }),
  sampleRoom: optionalText(120, 'Sample room'),
  courier: optionalText(120, 'Courier'),
  trackingNo: optionalText(160, 'Tracking number'),
  revisionReason: optionalText(1000, 'Notes')
});

export type SampleInput = z.input<typeof createSampleSchema>;

const updateSampleSchema = z.object({
  title: requiredText(200, 'Sample title').optional(),
  category: z.enum(SAMPLE_CATEGORIES as [SampleCategory, ...SampleCategory[]]).optional(),
  responsibleUserId: optionalUuid(),
  requestDate: optionalDateField,
  dueDate: optionalDateField,
  completionDate: optionalDateField,
  size: optionalText(120, 'Size'),
  quantity: optionalNumber('Quantity', { positive: true, max: 999999 }),
  sampleRoom: optionalText(120, 'Sample room'),
  courier: optionalText(120, 'Courier'),
  trackingNo: optionalText(160, 'Tracking number'),
  status: z.enum(SAMPLE_STATUSES as [SampleStatus, ...SampleStatus[]]).optional(),
  notes: optionalText(2000, 'Notes')
});

export type SampleUpdateInput = z.input<typeof updateSampleSchema>;

const reviseSampleSchema = z.object({
  revisionReason: requiredText(1000, 'Revision reason'),
  dueDate: optionalDateField,
  size: optionalText(120, 'Size'),
  quantity: optionalNumber('Quantity', { positive: true, max: 999999 }),
  sampleRoom: optionalText(120, 'Sample room'),
  courier: optionalText(120, 'Courier'),
  trackingNo: optionalText(160, 'Tracking number')
});

export type SampleRevisionInput = z.input<typeof reviseSampleSchema>;

const submitSampleSchema = z.object({
  deadline: optionalDateField
});

export type SampleSubmitInput = z.input<typeof submitSampleSchema>;

export async function createSample(userId: string, workspaceId: string, input: SampleInput) {
  await requireSampleAccess(userId, workspaceId, 'sample.create', 'write');
  const parsed = createSampleSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const refs = await assertDomainReferences(tx, workspaceId, data);
    const timeZone =
      (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
    const today = todayInTimeZone(timeZone);
    const sampleNo = await nextReference(tx, workspaceId, 'sample', 'SMP');
    const requestDate = normalizeDate(data.requestDate) ?? new Date(today + 'T00:00:00.000Z');
    const dueDate = normalizeDate(data.dueDate);
    const sample = await tx.sample.create({
      data: {
        workspaceId,
        sampleNo,
        orderId: data.orderId,
        productionOrderId: data.productionOrderId ?? null,
        category: data.category,
        title: data.title,
        responsibleUserId: refs.responsibleUserId,
        status: 'REQUESTED',
        currentRevisionNo: 1,
        createdBy: userId
      }
    });
    await tx.sampleRevision.create({
      data: {
        workspaceId,
        sampleId: sample.id,
        revisionNo: 1,
        status: 'REQUESTED',
        requestDate,
        dueDate,
        size: data.size ?? null,
        quantity: data.quantity === null || data.quantity === undefined ? null : Math.round(data.quantity),
        sampleRoom: data.sampleRoom ?? null,
        courier: data.courier ?? null,
        trackingNo: data.trackingNo ?? null,
        revisionReason: data.revisionReason ?? null,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.sample_created',
      eventType: 'SAMPLE_REQUESTED',
      title: 'Sample requested: ' + sample.title,
      summary: sample.sampleNo + ' - ' + sample.category + (dueDate ? ' - due ' + dateString(dueDate) : ''),
      inquiryId: refs.order.sourceInquiryId,
      orderId: sample.orderId,
      productionOrderId: sample.productionOrderId,
      entityType: 'SAMPLE',
      entityId: sample.id,
      afterData: {
        sampleNo: sample.sampleNo,
        category: sample.category,
        title: sample.title,
        dueDate: dateString(dueDate)
      }
    });
    return sample;
  });
}

async function loadSampleInTx(tx: Tx, workspaceId: string, sampleId: string) {
  const sample = await tx.sample.findFirst({
    where: { id: sampleId, workspaceId },
    include: {
      revisions: { orderBy: { revisionNo: 'desc' } },
      order: { select: { id: true, orderNo: true, sourceInquiryId: true, assignedMerchandiserId: true } }
    }
  });
  if (!sample) throw new NotFoundError('The sample could not be found in this workspace.');
  const latest = sample.revisions[0];
  if (!latest) throw new NotFoundError('The sample has no revisions.');
  return { sample, latest };
}

export async function updateSample(userId: string, workspaceId: string, sampleId: string, input: SampleUpdateInput) {
  requireUuid(sampleId, 'The sample could not be found.');
  await requireSampleAccess(userId, workspaceId, 'sample.update', 'write');
  const parsed = updateSampleSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const { sample, latest } = await loadSampleInTx(tx, workspaceId, sampleId);
    if (!EDITABLE_STATUSES.includes(latest.status)) {
      throw new ConflictError(
        'This sample is ' + latest.status.toLowerCase().replace(/_/g, ' ') + ' and cannot be edited. Revise a rejected sample instead.',
        'SAMPLE_LOCKED'
      );
    }
    if (data.responsibleUserId) {
      const member = await tx.workspaceMembership.findFirst({
        where: { workspaceId, userId: data.responsibleUserId, status: 'ACTIVE' },
        select: { id: true }
      });
      if (!member) {
        throw new ValidationError('Select an active workspace member as responsible.', {
          responsibleUserId: 'Member not found in this workspace.'
        });
      }
    }
    let nextStatus = latest.status;
    if (data.status && data.status !== latest.status) {
      const allowed: Record<SampleStatus, SampleStatus[]> = {
        REQUESTED: ['IN_DEVELOPMENT', 'CANCELLED'],
        IN_DEVELOPMENT: ['REQUESTED'],
        SUBMITTED: [],
        APPROVAL_PENDING: [],
        APPROVED: [],
        REJECTED: [],
        REVISION_REQUESTED: ['RESUBMITTED'],
        RESUBMITTED: ['IN_DEVELOPMENT'],
        CANCELLED: []
      };
      if (!allowed[latest.status].includes(data.status)) {
        throw new ConflictError(
          'Sample cannot move from ' + latest.status + ' to ' + data.status + '.',
          'INVALID_STATUS_TRANSITION'
        );
      }
      nextStatus = data.status;
    }

    const revisionUpdate: Prisma.SampleRevisionUpdateInput = {};
    const headerUpdate: Prisma.SampleUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changed: string[] = [];
    const track = (field: string, previous: unknown, next: unknown) => {
      before[field] = previous;
      after[field] = next;
      changed.push(field);
    };
    if (data.title !== undefined && data.title !== sample.title) {
      headerUpdate.title = data.title;
      track('title', sample.title, data.title);
    }
    if (data.category !== undefined && data.category !== sample.category) {
      headerUpdate.category = data.category;
      track('category', sample.category, data.category);
    }
    if (data.responsibleUserId !== undefined && (data.responsibleUserId ?? null) !== sample.responsibleUserId) {
      headerUpdate.responsibleUserId = data.responsibleUserId ?? null;
      track('responsibleUserId', sample.responsibleUserId, data.responsibleUserId ?? null);
    }
    if (data.requestDate !== undefined) {
      const next = normalizeDate(data.requestDate);
      if (dateString(latest.requestDate) !== dateString(next)) {
        revisionUpdate.requestDate = next;
        track('requestDate', dateString(latest.requestDate), dateString(next));
      }
    }
    if (data.dueDate !== undefined) {
      const next = normalizeDate(data.dueDate);
      if (dateString(latest.dueDate) !== dateString(next)) {
        revisionUpdate.dueDate = next;
        track('dueDate', dateString(latest.dueDate), dateString(next));
      }
    }
    if (data.completionDate !== undefined) {
      const next = normalizeDate(data.completionDate);
      if (dateString(latest.completionDate) !== dateString(next)) {
        revisionUpdate.completionDate = next;
        track('completionDate', dateString(latest.completionDate), dateString(next));
      }
    }
    if (data.size !== undefined && (data.size ?? null) !== latest.size) {
      revisionUpdate.size = data.size ?? null;
      track('size', latest.size, data.size ?? null);
    }
    if (data.quantity !== undefined) {
      const nextQty = data.quantity === null || data.quantity === undefined ? null : Math.round(data.quantity);
      if (nextQty !== latest.quantity) {
        revisionUpdate.quantity = nextQty;
        track('quantity', latest.quantity, nextQty);
      }
    }
    if (data.sampleRoom !== undefined && (data.sampleRoom ?? null) !== latest.sampleRoom) {
      revisionUpdate.sampleRoom = data.sampleRoom ?? null;
      track('sampleRoom', latest.sampleRoom, data.sampleRoom ?? null);
    }
    if (data.courier !== undefined && (data.courier ?? null) !== latest.courier) {
      revisionUpdate.courier = data.courier ?? null;
      track('courier', latest.courier, data.courier ?? null);
    }
    if (data.trackingNo !== undefined && (data.trackingNo ?? null) !== latest.trackingNo) {
      revisionUpdate.trackingNo = data.trackingNo ?? null;
      track('trackingNo', latest.trackingNo, data.trackingNo ?? null);
    }
    if (nextStatus !== latest.status) {
      revisionUpdate.status = nextStatus;
      headerUpdate.status = nextStatus;
      track('status', latest.status, nextStatus);
    }
    if (changed.length === 0) {
      return { ...sample, revision: latest, changedFields: [] };
    }
    const updatedRevision = await tx.sampleRevision.update({
      where: { id: latest.id },
      data: revisionUpdate
    });
    const updatedSample = await tx.sample.update({ where: { id: sample.id }, data: headerUpdate });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.sample_updated',
      eventType: 'SAMPLE_UPDATED',
      title: 'Sample updated: ' + updatedSample.title,
      summary: updatedSample.sampleNo + ' revision ' + updatedRevision.revisionNo + ': ' + changed.join(', '),
      inquiryId: sample.order.sourceInquiryId,
      orderId: sample.orderId,
      productionOrderId: sample.productionOrderId,
      entityType: 'SAMPLE',
      entityId: sample.id,
      beforeData: before,
      afterData: after
    });
    return { ...updatedSample, revision: updatedRevision, changedFields: changed };
  });
}

export async function reviseSample(userId: string, workspaceId: string, sampleId: string, input: SampleRevisionInput) {
  requireUuid(sampleId, 'The sample could not be found.');
  await requireSampleAccess(userId, workspaceId, 'sample.update', 'write');
  const parsed = reviseSampleSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const { sample, latest } = await loadSampleInTx(tx, workspaceId, sampleId);
    if (latest.status !== 'REJECTED' && latest.status !== 'REVISION_REQUESTED') {
      throw new ConflictError(
        'A new sample revision can only be created after a buyer rejection or revision request.',
        'SAMPLE_NOT_REJECTED'
      );
    }
    const timeZone =
      (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
    const today = todayInTimeZone(timeZone);
    const nextRevisionNo = sample.currentRevisionNo + 1;
    const revision = await tx.sampleRevision.create({
      data: {
        workspaceId,
        sampleId: sample.id,
        revisionNo: nextRevisionNo,
        status: 'REVISION_REQUESTED',
        requestDate: new Date(today + 'T00:00:00.000Z'),
        dueDate: data.dueDate !== undefined ? normalizeDate(data.dueDate) : latest.dueDate,
        size: data.size !== undefined ? data.size ?? null : latest.size,
        quantity: data.quantity !== undefined ? (data.quantity === null || data.quantity === undefined ? null : Math.round(data.quantity)) : latest.quantity,
        sampleRoom: data.sampleRoom !== undefined ? data.sampleRoom ?? null : latest.sampleRoom,
        courier: data.courier !== undefined ? data.courier ?? null : latest.courier,
        trackingNo: data.trackingNo !== undefined ? data.trackingNo ?? null : latest.trackingNo,
        revisionReason: data.revisionReason,
        createdBy: userId
      }
    });
    const updatedSample = await tx.sample.update({
      where: { id: sample.id },
      data: { currentRevisionNo: nextRevisionNo, status: 'REVISION_REQUESTED' }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.sample_revised',
      eventType: 'SAMPLE_REVISED',
      title: 'Sample revision ' + nextRevisionNo + ' created: ' + sample.title,
      summary: sample.sampleNo + ' - ' + data.revisionReason,
      inquiryId: sample.order.sourceInquiryId,
      orderId: sample.orderId,
      productionOrderId: sample.productionOrderId,
      entityType: 'SAMPLE',
      entityId: sample.id,
      afterData: { revisionNo: nextRevisionNo, revisionReason: data.revisionReason }
    });
    return { ...updatedSample, revision };
  });
}

export async function submitSample(
  userId: string,
  workspaceId: string,
  sampleId: string,
  input: SampleSubmitInput = {}
) {
  requireUuid(sampleId, 'The sample could not be found.');
  await requireSampleAccess(userId, workspaceId, 'sample.update', 'write');
  const parsed = submitSampleSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const { sample, latest } = await loadSampleInTx(tx, workspaceId, sampleId);
    if (!['REQUESTED', 'IN_DEVELOPMENT', 'SUBMITTED', 'REVISION_REQUESTED', 'RESUBMITTED'].includes(latest.status)) {
      throw new ConflictError(
        'This sample is ' + latest.status.toLowerCase().replace(/_/g, ' ') + ' and cannot be submitted.',
        'SAMPLE_NOT_SUBMITTABLE'
      );
    }
    const timeZone =
      (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
    const today = todayInTimeZone(timeZone);
    const deadline =
      normalizeDate(data.deadline) ??
      latest.dueDate ??
      new Date(addDaysToDateString(today, 7) + 'T00:00:00.000Z');
    const approvalType = sampleCategoryToApprovalType(sample.category);
    const request = await createApprovalRequestInTx(tx, {
      workspaceId,
      actorUserId: userId,
      orderId: sample.orderId,
      productionOrderId: sample.productionOrderId,
      sampleId: sample.id,
      sampleRevisionId: latest.id,
      type: approvalType,
      title: sample.title + ' (revision ' + latest.revisionNo + ')',
      deadline,
      responsibleUserId: sample.responsibleUserId,
      skipCreateAudit: false
    });
    await submitApprovalRequestInTx(tx, {
      workspaceId,
      actorUserId: userId,
      approvalRequestId: request.id
    });
    const todayDate = new Date(today + 'T00:00:00.000Z');
    const revisionUpdate: Prisma.SampleRevisionUpdateInput = {
      status: 'APPROVAL_PENDING',
      ...(latest.revisionNo > 1
        ? { resubmissionDate: todayDate, submissionDate: latest.submissionDate ?? todayDate }
        : { submissionDate: todayDate })
    };
    const updatedRevision = await tx.sampleRevision.update({ where: { id: latest.id }, data: revisionUpdate });
    const updatedSample = await tx.sample.update({
      where: { id: sample.id },
      data: { status: 'APPROVAL_PENDING' }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.sample_submitted',
      eventType: 'SAMPLE_SUBMITTED',
      title: 'Sample submitted: ' + sample.title,
      summary:
        sample.sampleNo + ' revision ' + latest.revisionNo + ' - approval ' + request.approvalNo +
        ' - deadline ' + dateString(deadline),
      inquiryId: sample.order.sourceInquiryId,
      orderId: sample.orderId,
      productionOrderId: sample.productionOrderId,
      entityType: 'SAMPLE',
      entityId: sample.id,
      afterData: {
        revisionNo: latest.revisionNo,
        approvalRequestId: request.id,
        deadline: dateString(deadline)
      }
    });
    return { ...updatedSample, revision: updatedRevision, approvalRequestId: request.id };
  });
}

export async function cancelSample(userId: string, workspaceId: string, sampleId: string, reason?: string | null) {
  requireUuid(sampleId, 'The sample could not be found.');
  await requireSampleAccess(userId, workspaceId, 'sample.update', 'write');
  const parsedNote = optionalText(1000, 'Cancellation reason').safeParse(reason ?? null);
  if (!parsedNote.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsedNote.error));
  }
  const note = parsedNote.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const { sample, latest } = await loadSampleInTx(tx, workspaceId, sampleId);
    if (sample.status === 'APPROVED' || sample.status === 'CANCELLED') {
      throw new ConflictError('An approved or cancelled sample cannot be cancelled.', 'SAMPLE_LOCKED');
    }
    await tx.sampleRevision.update({
      where: { id: latest.id },
      data: { status: 'CANCELLED' }
    });
    const updated = await tx.sample.update({ where: { id: sample.id }, data: { status: 'CANCELLED' } });
    const pendingRequests = await tx.approvalRequest.findMany({
      where: { workspaceId, sampleId: sample.id, status: { in: ['DRAFT_REQUEST', 'PENDING'] } },
      select: { id: true }
    });
    for (const pending of pendingRequests) {
      const latestSubmission = await tx.approvalSubmission.findFirst({
        where: { approvalRequestId: pending.id },
        orderBy: { revisionNo: 'desc' },
        select: { revisionNo: true }
      });
      await tx.approvalRequest.update({
        where: { id: pending.id },
        data: { status: 'EXPIRED', decidedAt: new Date(), rejectionReason: note ?? 'Sample cancelled' }
      });
      await tx.approvalSubmission.create({
        data: {
          workspaceId,
          approvalRequestId: pending.id,
          revisionNo: (latestSubmission?.revisionNo ?? 0) + 1,
          action: 'CANCELLED',
          status: 'EXPIRED',
          reason: note ?? 'Sample cancelled',
          actorUserId: userId
        }
      });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.sample_cancelled',
      eventType: 'SAMPLE_CANCELLED',
      title: 'Sample cancelled: ' + sample.title,
      summary: sample.sampleNo + (note ? ' - ' + note : ''),
      inquiryId: sample.order.sourceInquiryId,
      orderId: sample.orderId,
      productionOrderId: sample.productionOrderId,
      entityType: 'SAMPLE',
      entityId: sample.id
    });
    return updated;
  });
}

export async function listSamples(
  userId: string,
  workspaceId: string,
  filters: {
    category?: string | null;
    status?: string | null;
    orderId?: string | null;
    productionOrderId?: string | null;
    search?: string | null;
    dueState?: string | null;
    limit?: number;
  } = {}
) {
  const access = await requireSampleAccess(userId, workspaceId, 'sample.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const categoryRaw = (filters.category ?? '').toUpperCase();
  const category = (SAMPLE_CATEGORIES as string[]).includes(categoryRaw) ? (categoryRaw as SampleCategory) : null;
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (SAMPLE_STATUSES as string[]).includes(statusRaw) ? (statusRaw as SampleStatus) : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 1000);
  const dueState = (filters.dueState ?? '').toUpperCase();
  return withTenant(workspaceId, userId, async (tx) => {
    const samples = await tx.sample.findMany({
      where: {
        workspaceId,
        ...(category ? { category } : {}),
        ...(status ? { status } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(search
          ? {
              OR: [
                { sampleNo: { contains: search, mode: 'insensitive' } },
                { title: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { order: { buyer: { name: { contains: search, mode: 'insensitive' } } } }
              ]
            }
          : {})
      },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        revisions: {
          orderBy: { revisionNo: 'desc' },
          take: 1,
          include: {
            approvalRequest: {
              select: { id: true, approvalNo: true, status: true, deadline: true, rejectionReason: true }
            }
          }
        }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const items = samples.map((sample) => {
      const latest = sample.revisions[0] ?? null;
      const timeline = computeSampleTimelineState(sample.status, latest?.dueDate ?? null, today);
      return {
        ...sample,
        latestRevision: latest,
        timeline,
        derivedStatus: timeline.derivedStatus,
        overdueDays: timeline.overdueDays
      };
    });
    const filtered = dueState ? items.filter((item) => item.derivedStatus === dueState) : items;
    return {
      today,
      items: filtered,
      total: filtered.length,
      summary: {
        total: items.length,
        overdue: items.filter((item) => item.derivedStatus === 'OVERDUE').length,
        dueToday: items.filter((item) => item.derivedStatus === 'DUE_TODAY').length,
        upcoming: items.filter((item) => item.derivedStatus === 'UPCOMING').length,
        approvalsWaiting: items.filter((item) => item.status === 'APPROVAL_PENDING' || item.status === 'SUBMITTED').length,
        approved: items.filter((item) => item.status === 'APPROVED').length,
        rejected: items.filter((item) => item.status === 'REJECTED' || item.status === 'REVISION_REQUESTED').length,
        revisionRequested: items.filter((item) => item.status === 'REVISION_REQUESTED' || item.status === 'RESUBMITTED').length
      }
    };
  });
}

export async function getSample(userId: string, workspaceId: string, sampleId: string) {
  requireUuid(sampleId, 'The sample could not be found.');
  const access = await requireSampleAccess(userId, workspaceId, 'sample.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const sample = await tx.sample.findFirst({
      where: { id: sampleId, workspaceId },
      include: {
        order: {
          select: {
            id: true,
            orderNo: true,
            buyerPoNo: true,
            styleNo: true,
            sourceInquiryId: true,
            buyer: { select: { id: true, name: true, code: true } }
          }
        },
        productionOrder: { select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } } },
        revisions: {
          orderBy: { revisionNo: 'asc' },
          include: {
            approvalRequest: {
              include: {
                submissions: { orderBy: [{ revisionNo: 'asc' }, { createdAt: 'asc' }] }
              }
            }
          }
        }
      }
    });
    if (!sample) throw new NotFoundError('The sample could not be found in this workspace.');
    const latest = sample.revisions[sample.revisions.length - 1];
    const timeZone =
      (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
    const todayNow = todayInTimeZone(timeZone);
    const timeline = computeSampleTimelineState(sample.status, latest?.dueDate ?? null, todayNow);
    return {
      ...sample,
      latestRevision: latest,
      timeline,
      derivedStatus: timeline.derivedStatus,
      overdueDays: timeline.overdueDays,
      today: todayNow
    };
  });
}

export async function getSampleSummary(userId: string, workspaceId: string) {
  return listSamples(userId, workspaceId, { limit: 500 });
}

export async function listSampleFormOptions(userId: string, workspaceId: string) {
  await requireSampleAccess(userId, workspaceId, 'sample.read');
  return withTenant(workspaceId, userId, async (tx) => {
    const orders = await tx.order.findMany({
      where: { workspaceId, status: { not: 'CANCELLED' } },
      select: {
        id: true,
        orderNo: true,
        buyerPoNo: true,
        styleNo: true,
        status: true,
        buyer: { select: { id: true, name: true } },
        productionOrders: {
          select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' }
        }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 100
    });
    const memberships = await tx.workspaceMembership.findMany({
      where: { workspaceId, status: 'ACTIVE', user: { isActive: true } },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' }
    });
    return {
      orders,
      members: memberships.map((membership) => membership.user)
    };
  });
}

export function sampleStatusLabel(status: string): string {
  return status
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

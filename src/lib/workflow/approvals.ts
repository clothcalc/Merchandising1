import { Prisma, type ApprovalRequestStatus, type ApprovalType } from '@prisma/client';
import { z } from 'zod';
import { getSystemPrisma, withTenant } from '../prisma';
import { requireWorkspaceAccess, type WorkspaceAccess } from '../auth/access';
import {
  ConflictError,
  NotFoundError,
  SubscriptionAccessError,
  ValidationError
} from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  assertModeFeatureEnabled,
  logWorkflowEvent,
  nextReference,
  optionalDateField,
  requireWorkflowAccess
} from './shared';
import {
  approvalFeatureForType,
  computeApprovalTimelineState
} from './materials-calc';
import { todayInTimeZone } from './tna-calc';
import { syncApprovalToTnaInTx } from './phase4-tna';

type Tx = Prisma.TransactionClient;

export const APPROVAL_TYPES: ApprovalType[] = [
  'PRICE',
  'FABRIC',
  'LAB_DIP',
  'TRIM',
  'ARTWORK',
  'PRINT',
  'EMBROIDERY',
  'FIT_SAMPLE',
  'SIZE_SET',
  'PP_SAMPLE',
  'SHIPMENT_SAMPLE',
  'OTHER'
];

export const APPROVAL_REQUEST_STATUSES: ApprovalRequestStatus[] = [
  'DRAFT_REQUEST',
  'PENDING',
  'APPROVED',
  'REJECTED',
  'WAIVED',
  'EXPIRED'
];

export const APPROVAL_DECISION_STATUSES = ['APPROVED', 'REJECTED', 'WAIVED', 'EXPIRED'] as const;

const approvalCreateSchema = z.object({
  orderId: z.string().uuid('Select an order.'),
  productionOrderId: optionalUuidField(),
  sampleId: optionalUuidField(),
  labDipId: optionalUuidField(),
  fabricBookingId: optionalUuidField(),
  trimBookingId: optionalUuidField(),
  type: z.enum(APPROVAL_TYPES as [ApprovalType, ...ApprovalType[]]),
  title: requiredText(200, 'Approval title'),
  description: optionalText(3000, 'Description'),
  deadline: optionalDateField,
  responsibleUserId: optionalUuidField(),
  submitNow: z.boolean().optional()
});

function optionalUuidField() {
  return z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value === null ? null : value),
    z.string().uuid('Select a valid record.').nullable().optional()
  );
}

export type ApprovalRequestInput = z.input<typeof approvalCreateSchema>;

const submitSchema = z.object({
  deadline: optionalDateField,
  comments: optionalText(2000, 'Submission note')
});

export type ApprovalSubmitInput = z.input<typeof submitSchema>;

const decisionSchema = z.object({
  status: z.enum(APPROVAL_DECISION_STATUSES),
  comments: optionalText(3000, 'Buyer comments'),
  rejectionReason: optionalText(2000, 'Rejection reason')
});

export type ApprovalDecisionInput = z.input<typeof decisionSchema>;

function normalizeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

function dateString(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export async function requireApprovalReadAccess(
  userId: string,
  workspaceId: string,
  permission = 'approval.read'
): Promise<WorkspaceAccess> {
  requireUuid(workspaceId, 'The workspace could not be found.');
  const access = await requireApprovalAccessBase(userId, workspaceId, permission, 'read');
  const enabled =
    access.entitlement.features['module.samples']?.enabled === true ||
    access.entitlement.features['module.materials']?.enabled === true ||
    access.entitlement.features['module.orders']?.enabled === true;
  if (!enabled) {
    throw new SubscriptionAccessError(
      'Buyer approvals require the samples, materials or orders module on this workspace plan.',
      'FEATURE_NOT_ENABLED'
    );
  }
  return access;
}

async function requireApprovalAccessBase(
  userId: string,
  workspaceId: string,
  permission: string,
  mode: 'read' | 'write'
): Promise<WorkspaceAccess> {
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: 'module.orders',
    mode
  }).catch(async (error) => {
    // Order module might be disabled; fall back to a direct tenant permission
    // check and feature validation for the approval type itself.
    if (error instanceof SubscriptionAccessError) {
      const fallback = await requireWorkspaceAccess(userId, workspaceId, { permission, mode });
      assertModeFeatureEnabled(fallback);
      return fallback;
    }
    throw error;
  });
  return access;
}

function allowedApprovalTypes(access: WorkspaceAccess): ApprovalType[] {
  const features = access.entitlement.features;
  const allowed: ApprovalType[] = [];
  for (const type of APPROVAL_TYPES) {
    if (features[approvalFeatureForType(type)]?.enabled === true) allowed.push(type);
  }
  return allowed;
}

async function requireTypeAccess(
  userId: string,
  workspaceId: string,
  type: ApprovalType,
  permission: string,
  mode: 'read' | 'write'
): Promise<WorkspaceAccess> {
  const access = await requireApprovalAccessBase(userId, workspaceId, permission, mode);
  const feature = approvalFeatureForType(type);
  if (access.entitlement.features[feature]?.enabled !== true) {
    throw new SubscriptionAccessError(
      'The ' + feature + ' feature is not enabled on this workspace plan.',
      'FEATURE_NOT_ENABLED'
    );
  }
  return access;
}

async function resolveRequestType(workspaceId: string, approvalRequestId: string): Promise<ApprovalType> {
  const request = await getSystemPrisma().approvalRequest.findFirst({
    where: { id: approvalRequestId, workspaceId },
    select: { type: true }
  });
  if (!request) throw new NotFoundError('The approval request could not be found in this workspace.');
  return request.type;
}

async function nextSubmissionRevisionNo(tx: Tx, approvalRequestId: string): Promise<number> {
  const latest = await tx.approvalSubmission.findFirst({
    where: { approvalRequestId },
    orderBy: { revisionNo: 'desc' },
    select: { revisionNo: true }
  });
  return (latest?.revisionNo ?? 0) + 1;
}

async function validateReferences(
  tx: Tx,
  workspaceId: string,
  data: {
    orderId: string;
    productionOrderId?: string | null;
    sampleId?: string | null;
    sampleRevisionId?: string | null;
    labDipId?: string | null;
    labDipRoundId?: string | null;
    fabricBookingId?: string | null;
    trimBookingId?: string | null;
    responsibleUserId?: string | null;
  }
) {
  const order = await tx.order.findFirst({
    where: { id: data.orderId, workspaceId },
    select: { id: true, orderNo: true, sourceInquiryId: true, assignedMerchandiserId: true }
  });
  if (!order) throw new NotFoundError('The order could not be found in this workspace.');
  let productionOrderId = data.productionOrderId ?? null;
  if (productionOrderId) {
    const production = await tx.productionOrder.findFirst({
      where: { id: productionOrderId, workspaceId, orderId: order.id },
      select: { id: true }
    });
    if (!production) {
      throw new ValidationError('Select a production order belonging to this order.', {
        productionOrderId: 'Production order not found for this order.'
      });
    }
  }
  let sampleId = data.sampleId ?? null;
  if (data.sampleRevisionId) {
    const revision = await tx.sampleRevision.findFirst({
      where: { id: data.sampleRevisionId, workspaceId },
      select: { id: true, sampleId: true, sample: { select: { orderId: true, productionOrderId: true } } }
    });
    if (!revision) {
      throw new ValidationError('Select a valid sample revision.', { sampleRevisionId: 'Sample revision not found.' });
    }
    if (revision.sample.orderId !== order.id) {
      throw new ValidationError('The sample revision belongs to another order.', {
        sampleRevisionId: 'Sample revision does not belong to this order.'
      });
    }
    if (!sampleId) sampleId = revision.sampleId;
    if (sampleId !== revision.sampleId) {
      throw new ValidationError('The sample revision does not belong to the selected sample.', {
        sampleRevisionId: 'Sample revision mismatch.'
      });
    }
    if (!productionOrderId && revision.sample.productionOrderId) productionOrderId = revision.sample.productionOrderId;
  }
  if (sampleId) {
    const sample = await tx.sample.findFirst({
      where: { id: sampleId, workspaceId },
      select: { id: true, orderId: true, productionOrderId: true }
    });
    if (!sample) throw new ValidationError('Select a valid sample.', { sampleId: 'Sample not found.' });
    if (sample.orderId !== order.id) {
      throw new ValidationError('The sample belongs to another order.', { sampleId: 'Sample does not belong to this order.' });
    }
    if (!productionOrderId && sample.productionOrderId) productionOrderId = sample.productionOrderId;
  }
  let labDipId = data.labDipId ?? null;
  if (data.labDipRoundId) {
    const round = await tx.labDipRound.findFirst({
      where: { id: data.labDipRoundId, workspaceId },
      select: { id: true, labDipId: true, labDip: { select: { orderId: true, productionOrderId: true } } }
    });
    if (!round) throw new ValidationError('Select a valid lab dip round.', { labDipRoundId: 'Lab dip round not found.' });
    if (round.labDip.orderId !== order.id) {
      throw new ValidationError('The lab dip round belongs to another order.', {
        labDipRoundId: 'Lab dip round does not belong to this order.'
      });
    }
    if (!labDipId) labDipId = round.labDipId;
    if (labDipId !== round.labDipId) {
      throw new ValidationError('The lab dip round does not belong to the selected lab dip.', {
        labDipRoundId: 'Lab dip round mismatch.'
      });
    }
    if (!productionOrderId && round.labDip.productionOrderId) productionOrderId = round.labDip.productionOrderId;
  }
  if (labDipId) {
    const labDip = await tx.labDip.findFirst({
      where: { id: labDipId, workspaceId },
      select: { id: true, orderId: true, productionOrderId: true }
    });
    if (!labDip) throw new ValidationError('Select a valid lab dip.', { labDipId: 'Lab dip not found.' });
    if (labDip.orderId !== order.id) {
      throw new ValidationError('The lab dip belongs to another order.', { labDipId: 'Lab dip does not belong to this order.' });
    }
    if (!productionOrderId && labDip.productionOrderId) productionOrderId = labDip.productionOrderId;
  }
  if (data.fabricBookingId) {
    const booking = await tx.fabricBooking.findFirst({
      where: { id: data.fabricBookingId, workspaceId },
      select: { id: true, orderId: true, productionOrderId: true }
    });
    if (!booking) {
      throw new ValidationError('Select a valid fabric booking.', { fabricBookingId: 'Fabric booking not found.' });
    }
    if (booking.orderId !== order.id) {
      throw new ValidationError('The fabric booking belongs to another order.', {
        fabricBookingId: 'Fabric booking does not belong to this order.'
      });
    }
    if (!productionOrderId) productionOrderId = booking.productionOrderId;
  }
  if (data.trimBookingId) {
    const booking = await tx.trimBooking.findFirst({
      where: { id: data.trimBookingId, workspaceId },
      select: { id: true, orderId: true, productionOrderId: true }
    });
    if (!booking) {
      throw new ValidationError('Select a valid trim booking.', { trimBookingId: 'Trim booking not found.' });
    }
    if (booking.orderId !== order.id) {
      throw new ValidationError('The trim booking belongs to another order.', {
        trimBookingId: 'Trim booking does not belong to this order.'
      });
    }
    if (!productionOrderId) productionOrderId = booking.productionOrderId;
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
    productionOrderId,
    sampleId,
    labDipId,
    responsibleUserId: data.responsibleUserId ?? order.assignedMerchandiserId ?? null
  };
}

export async function createApprovalRequestInTx(
  tx: Tx,
  params: {
    workspaceId: string;
    actorUserId: string;
    orderId: string;
    productionOrderId?: string | null;
    sampleId?: string | null;
    sampleRevisionId?: string | null;
    labDipId?: string | null;
    labDipRoundId?: string | null;
    fabricBookingId?: string | null;
    trimBookingId?: string | null;
    type: ApprovalType;
    title: string;
    description?: string | null;
    deadline?: Date | string | null;
    responsibleUserId?: string | null;
    submitNow?: boolean;
    skipCreateAudit?: boolean;
  }
) {
  const refs = await validateReferences(tx, params.workspaceId, params);
  const approvalNo = await nextReference(tx, params.workspaceId, 'approval_request', 'APR');
  const deadline = normalizeDate(params.deadline);
  const created = await tx.approvalRequest.create({
    data: {
      workspaceId: params.workspaceId,
      approvalNo,
      orderId: params.orderId,
      productionOrderId: refs.productionOrderId,
      sampleId: refs.sampleId,
      sampleRevisionId: params.sampleRevisionId ?? null,
      labDipId: refs.labDipId,
      labDipRoundId: params.labDipRoundId ?? null,
      fabricBookingId: params.fabricBookingId ?? null,
      trimBookingId: params.trimBookingId ?? null,
      type: params.type,
      title: params.title,
      description: params.description ?? null,
      status: 'DRAFT_REQUEST',
      deadline,
      responsibleUserId: refs.responsibleUserId,
      createdBy: params.actorUserId
    }
  });
  await tx.approvalSubmission.create({
    data: {
      workspaceId: params.workspaceId,
      approvalRequestId: created.id,
      revisionNo: 1,
      action: 'CREATED',
      status: 'DRAFT_REQUEST',
      deadline,
      actorUserId: params.actorUserId
    }
  });
  if (!params.skipCreateAudit) {
    await logWorkflowEvent(tx, {
      workspaceId: params.workspaceId,
      actorUserId: params.actorUserId,
      action: 'workflow.approval_request_created',
      eventType: 'APPROVAL_REQUEST_CREATED',
      title: 'Buyer approval requested: ' + created.title,
      summary: created.approvalNo + ' - ' + created.type + (deadline ? ' - deadline ' + dateString(deadline) : ''),
      inquiryId: refs.order.sourceInquiryId,
      orderId: params.orderId,
      productionOrderId: refs.productionOrderId,
      entityType: 'APPROVAL_REQUEST',
      entityId: created.id,
      afterData: {
        approvalNo: created.approvalNo,
        type: created.type,
        title: created.title,
        deadline: dateString(deadline)
      }
    });
  }
  if (params.submitNow) {
    return submitApprovalRequestInTx(tx, {
      workspaceId: params.workspaceId,
      actorUserId: params.actorUserId,
      approvalRequestId: created.id
    });
  }
  return created;
}

export async function createApprovalRequest(
  userId: string,
  workspaceId: string,
  input: ApprovalRequestInput
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  const parsed = approvalCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  await requireTypeAccess(userId, workspaceId, data.type, 'approval.create', 'write');
  return withTenant(workspaceId, userId, async (tx) => {
    const created = await createApprovalRequestInTx(tx, {
      workspaceId,
      actorUserId: userId,
      orderId: data.orderId,
      productionOrderId: data.productionOrderId,
      sampleId: data.sampleId,
      labDipId: data.labDipId,
      fabricBookingId: data.fabricBookingId,
      trimBookingId: data.trimBookingId,
      type: data.type,
      title: data.title,
      description: data.description,
      deadline: data.deadline,
      responsibleUserId: data.responsibleUserId
    });
    if (data.submitNow) {
      return submitApprovalRequestInTx(tx, {
        workspaceId,
        actorUserId: userId,
        approvalRequestId: created.id
      });
    }
    return created;
  });
}

export async function submitApprovalRequestInTx(
  tx: Tx,
  params: {
    workspaceId: string;
    actorUserId: string;
    approvalRequestId: string;
    deadline?: Date | string | null;
    deadlineProvided?: boolean;
    comments?: string | null;
  }
) {
  const request = await tx.approvalRequest.findFirst({
    where: { id: params.approvalRequestId, workspaceId: params.workspaceId },
    include: {
      order: { select: { orderNo: true, sourceInquiryId: true } },
      sample: { select: { id: true, category: true, sampleNo: true } },
      sampleRevision: { select: { id: true, sampleId: true, status: true } },
      labDip: { select: { id: true, status: true, labDipNo: true } },
      labDipRound: { select: { id: true, labDipId: true, status: true } }
    }
  });
  if (!request) throw new NotFoundError('The approval request could not be found in this workspace.');
  if (request.status !== 'DRAFT_REQUEST' && request.status !== 'REJECTED') {
    throw new ConflictError(
      'Only a draft or rejected approval request can be submitted.',
      'APPROVAL_REQUEST_NOT_SUBMITTABLE'
    );
  }
  if (request.sample && request.sampleRevision) {
    const sampleHeader = await tx.sample.findFirst({ where: { id: request.sample.id, workspaceId: params.workspaceId } });
    if (sampleHeader?.status === 'CANCELLED') {
      throw new ConflictError('This sample is cancelled.', 'SAMPLE_CANCELLED');
    }
  }
  if (request.labDip && request.labDip.status === 'CANCELLED') {
    throw new ConflictError('This lab dip is cancelled.', 'LAB_DIP_CANCELLED');
  }
  const nextDeadline =
    params.deadlineProvided ? normalizeDate(params.deadline) : request.deadline;
  const wasRejected = request.status === 'REJECTED';
  const now = new Date();
  const updated = await tx.approvalRequest.update({
    where: { id: request.id },
    data: {
      status: 'PENDING',
      deadline: nextDeadline,
      submittedAt: now,
      decidedAt: null,
      rejectionReason: null,
      buyerComments: null
    }
  });
  const revisionNo = await nextSubmissionRevisionNo(tx, request.id);
  await tx.approvalSubmission.create({
    data: {
      workspaceId: params.workspaceId,
      approvalRequestId: request.id,
      revisionNo,
      action: wasRejected ? 'RESUBMITTED' : 'SUBMITTED',
      status: 'PENDING',
      deadline: nextDeadline,
      comments: params.comments ?? null,
      actorUserId: params.actorUserId
    }
  });

  if (request.sampleRevisionId && request.sampleRevision) {
    if (request.sampleRevision.status !== 'APPROVED' && request.sampleRevision.status !== 'CANCELLED') {
      await tx.sampleRevision.update({
        where: { id: request.sampleRevision.id },
        data: { status: 'APPROVAL_PENDING', ...(request.sampleRevision.status === 'RESUBMITTED' ? {} : {}) }
      });
      await tx.sample.update({
        where: { id: request.sampleRevision.sampleId },
        data: { status: 'APPROVAL_PENDING' }
      });
    }
  }
  if (request.labDipRoundId && request.labDipRound) {
    if (request.labDipRound.status !== 'APPROVED') {
      await tx.labDipRound.update({
        where: { id: request.labDipRound.id },
        data: { status: 'SUBMITTED' }
      });
      await tx.labDip.update({
        where: { id: request.labDipRound.labDipId },
        data: { status: 'SUBMITTED' }
      });
    }
  }

  const timeZone =
    (await tx.workspace.findFirst({ where: { id: params.workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
  const today = todayInTimeZone(timeZone);
  await syncApprovalToTnaInTx(tx, {
    workspaceId: params.workspaceId,
    actorUserId: params.actorUserId,
    orderId: request.orderId,
    productionOrderId: request.productionOrderId,
    type: request.type,
    sampleCategory: request.sample?.category ?? null,
    status: 'PENDING',
    title: request.title,
    deadline: nextDeadline,
    today
  });
  await logWorkflowEvent(tx, {
    workspaceId: params.workspaceId,
    actorUserId: params.actorUserId,
    action: wasRejected ? 'workflow.approval_resubmitted' : 'workflow.approval_submitted',
    eventType: wasRejected ? 'APPROVAL_RESUBMITTED' : 'APPROVAL_SUBMITTED',
    title: 'Buyer approval submitted: ' + request.title,
    summary:
      request.approvalNo + ' - ' + request.type +
      (nextDeadline ? ' - deadline ' + dateString(nextDeadline) : ''),
    inquiryId: request.order.sourceInquiryId,
    orderId: request.orderId,
    productionOrderId: request.productionOrderId,
    entityType: 'APPROVAL_REQUEST',
    entityId: request.id,
    beforeData: { status: request.status },
    afterData: { status: 'PENDING', deadline: dateString(nextDeadline), comments: params.comments ?? null }
  });
  return updated;
}

export async function submitApprovalRequest(
  userId: string,
  workspaceId: string,
  approvalRequestId: string,
  input: ApprovalSubmitInput = {}
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(approvalRequestId, 'The approval request could not be found.');
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const type = await resolveRequestType(workspaceId, approvalRequestId);
  await requireTypeAccess(userId, workspaceId, type, 'approval.submit', 'write');
  return withTenant(workspaceId, userId, (tx) =>
    submitApprovalRequestInTx(tx, {
      workspaceId,
      actorUserId: userId,
      approvalRequestId,
      deadline: data.deadline,
      deadlineProvided: data.deadline !== undefined,
      comments: data.comments ?? null
    })
  );
}

export async function decideApprovalRequest(
  userId: string,
  workspaceId: string,
  approvalRequestId: string,
  input: ApprovalDecisionInput
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(approvalRequestId, 'The approval request could not be found.');
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  if (data.status === 'REJECTED' && !data.rejectionReason) {
    throw new ValidationError('Please check the highlighted fields.', {
      rejectionReason: 'A rejection reason is required.'
    });
  }
  const type = await resolveRequestType(workspaceId, approvalRequestId);
  const permission = data.status === 'WAIVED' ? 'approval.waive' : 'approval.decide';
  await requireTypeAccess(userId, workspaceId, type, permission, 'write');
  return withTenant(workspaceId, userId, async (tx) => {
    const request = await tx.approvalRequest.findFirst({
      where: { id: approvalRequestId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        sample: { select: { id: true, category: true, sampleNo: true } },
        sampleRevision: { select: { id: true, sampleId: true, status: true, sample: { select: { category: true } } } },
        labDip: { select: { id: true, status: true, labDipNo: true } },
        labDipRound: { select: { id: true, labDipId: true, status: true } }
      }
    });
    if (!request) throw new NotFoundError('The approval request could not be found in this workspace.');
    if (request.status !== 'PENDING') {
      throw new ConflictError(
        'Only a pending approval request can receive a decision.',
        'APPROVAL_REQUEST_NOT_PENDING'
      );
    }
    const now = new Date();
    const updated = await tx.approvalRequest.update({
      where: { id: request.id },
      data: {
        status: data.status,
        decidedAt: now,
        buyerComments: data.comments ?? null,
        rejectionReason: data.status === 'REJECTED' ? data.rejectionReason ?? null : null
      }
    });
    const revisionNo = await nextSubmissionRevisionNo(tx, request.id);
    await tx.approvalSubmission.create({
      data: {
        workspaceId,
        approvalRequestId: request.id,
        revisionNo,
        action: data.status,
        status: data.status,
        deadline: request.deadline,
        comments: data.comments ?? null,
        reason: data.rejectionReason ?? null,
        actorUserId: userId
      }
    });

    const sampleStatus =
      data.status === 'APPROVED' || data.status === 'WAIVED'
        ? 'APPROVED'
        : data.status === 'REJECTED'
          ? 'REJECTED'
          : 'REVISION_REQUESTED';
    if (request.sampleRevisionId && request.sampleRevision) {
      await tx.sampleRevision.update({
        where: { id: request.sampleRevision.id },
        data: {
          status: sampleStatus,
          buyerComments: data.comments ?? null,
          rejectionReason: data.status === 'REJECTED' ? data.rejectionReason ?? null : null
        }
      });
      await tx.sample.update({
        where: { id: request.sampleRevision.sampleId },
        data: { status: sampleStatus }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.sample_status_updated',
        eventType:
          sampleStatus === 'APPROVED'
            ? 'SAMPLE_APPROVED'
            : sampleStatus === 'REJECTED'
              ? 'SAMPLE_REJECTED'
              : 'SAMPLE_REVISION_REQUESTED',
        title:
          'Sample ' +
          (request.sample?.sampleNo ?? 'revision') +
          ' ' +
          sampleStatus.toLowerCase().replace(/_/g, ' '),
        summary:
          request.title +
          (data.comments ? ' - ' + data.comments : '') +
          (data.rejectionReason ? ' - ' + data.rejectionReason : ''),
        inquiryId: request.order.sourceInquiryId,
        orderId: request.orderId,
        productionOrderId: request.productionOrderId,
        entityType: 'SAMPLE',
        entityId: request.sampleRevision.sampleId
      });
    } else if (request.sampleId && request.sample) {
      await tx.sample.update({
        where: { id: request.sample.id },
        data: { status: sampleStatus }
      });
    }

    const labDipStatus =
      data.status === 'APPROVED' || data.status === 'WAIVED'
        ? 'APPROVED'
        : data.status === 'REJECTED'
          ? 'REJECTED'
          : 'REVISION_REQUESTED';
    if (request.labDipRoundId && request.labDipRound) {
      const roundStatus =
        labDipStatus === 'APPROVED'
          ? 'APPROVED'
          : labDipStatus === 'REJECTED'
            ? 'REJECTED'
            : 'REVISION_REQUESTED';
      await tx.labDipRound.update({
        where: { id: request.labDipRound.id },
        data: {
          status: roundStatus,
          buyerComments: data.comments ?? null,
          rejectionReason: data.status === 'REJECTED' ? data.rejectionReason ?? null : null
        }
      });
      await tx.labDip.update({
        where: { id: request.labDipRound.labDipId },
        data: { status: labDipStatus }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.lab_dip_status_updated',
        eventType:
          labDipStatus === 'APPROVED'
            ? 'LAB_DIP_APPROVED'
            : labDipStatus === 'REJECTED'
              ? 'LAB_DIP_REJECTED'
              : 'LAB_DIP_REVISION_REQUESTED',
        title:
          'Lab dip ' + (request.labDip?.labDipNo ?? '') + ' ' + labDipStatus.toLowerCase().replace(/_/g, ' '),
        summary: request.title + (data.comments ? ' - ' + data.comments : '') + (data.rejectionReason ? ' - ' + data.rejectionReason : ''),
        inquiryId: request.order.sourceInquiryId,
        orderId: request.orderId,
        productionOrderId: request.productionOrderId,
        entityType: 'LAB_DIP',
        entityId: request.labDipRound.labDipId
      });
    } else if (request.labDipId && request.labDip) {
      await tx.labDip.update({
        where: { id: request.labDip.id },
        data: { status: labDipStatus }
      });
    }

    const timeZone =
      (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
    const today = todayInTimeZone(timeZone);
    await syncApprovalToTnaInTx(tx, {
      workspaceId,
      actorUserId: userId,
      orderId: request.orderId,
      productionOrderId: request.productionOrderId,
      type: request.type,
      sampleCategory: request.sample?.category ?? request.sampleRevision?.sample?.category ?? null,
      status: data.status,
      title: request.title,
      deadline: request.deadline,
      rejectionReason: data.rejectionReason ?? null,
      today
    });

    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.approval_decided',
      eventType: 'APPROVAL_' + data.status,
      title: 'Buyer approval ' + data.status.toLowerCase() + ': ' + request.title,
      summary:
        request.approvalNo + ' - ' + request.type +
        (data.comments ? ' - ' + data.comments : '') +
        (data.rejectionReason ? ' - ' + data.rejectionReason : ''),
      inquiryId: request.order.sourceInquiryId,
      orderId: request.orderId,
      productionOrderId: request.productionOrderId,
      entityType: 'APPROVAL_REQUEST',
      entityId: request.id,
      beforeData: { status: request.status },
      afterData: { status: data.status, comments: data.comments ?? null, rejectionReason: data.rejectionReason ?? null }
    });
    return updated;
  });
}

export async function resubmitApprovalRequest(
  userId: string,
  workspaceId: string,
  approvalRequestId: string,
  input: ApprovalSubmitInput = {}
) {
  return submitApprovalRequest(userId, workspaceId, approvalRequestId, input);
}

export async function requestApprovalChanges(
  userId: string,
  workspaceId: string,
  approvalRequestId: string,
  input: { reason: string }
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(approvalRequestId, 'The approval request could not be found.');
  const parsedReason = z.object({ reason: requiredText(2000, 'Reason') }).safeParse(input);
  if (!parsedReason.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsedReason.error));
  }
  const reason = parsedReason.data.reason;
  const type = await resolveRequestType(workspaceId, approvalRequestId);
  await requireTypeAccess(userId, workspaceId, type, 'approval.decide', 'write');
  return withTenant(workspaceId, userId, async (tx) => {
    const request = await tx.approvalRequest.findFirst({
      where: { id: approvalRequestId, workspaceId },
      include: {
        order: { select: { sourceInquiryId: true } },
        sample: { select: { category: true } },
        sampleRevision: { select: { id: true, sampleId: true } },
        labDip: { select: { id: true, labDipNo: true } },
        labDipRound: { select: { id: true, labDipId: true } }
      }
    });
    if (!request) throw new NotFoundError('The approval request could not be found in this workspace.');
    if (request.status !== 'PENDING') {
      throw new ConflictError('Only a pending approval request can be returned for changes.', 'APPROVAL_REQUEST_NOT_PENDING');
    }
    const updated = await tx.approvalRequest.update({
      where: { id: request.id },
      data: { status: 'REJECTED', decidedAt: new Date(), rejectionReason: reason }
    });
    const revisionNo = await nextSubmissionRevisionNo(tx, request.id);
    await tx.approvalSubmission.create({
      data: {
        workspaceId,
        approvalRequestId: request.id,
        revisionNo,
        action: 'REVISION_REQUESTED',
        status: 'REJECTED',
        deadline: request.deadline,
        reason,
        actorUserId: userId
      }
    });
    if (request.sampleRevision) {
      await tx.sampleRevision.update({
        where: { id: request.sampleRevision.id },
        data: { status: 'REVISION_REQUESTED', rejectionReason: reason }
      });
      await tx.sample.update({
        where: { id: request.sampleRevision.sampleId },
        data: { status: 'REVISION_REQUESTED' }
      });
    }
    if (request.labDipRound) {
      await tx.labDipRound.update({
        where: { id: request.labDipRound.id },
        data: { status: 'REVISION_REQUESTED', rejectionReason: reason }
      });
      await tx.labDip.update({
        where: { id: request.labDipRound.labDipId },
        data: { status: 'REVISION_REQUESTED' }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.lab_dip_status_updated',
        eventType: 'LAB_DIP_REVISION_REQUESTED',
        title: 'Lab dip ' + (request.labDip?.labDipNo ?? '') + ' revision requested',
        summary: request.title + ' - ' + reason,
        inquiryId: request.order.sourceInquiryId,
        orderId: request.orderId,
        productionOrderId: request.productionOrderId,
        entityType: 'LAB_DIP',
        entityId: request.labDipRound.labDipId
      });
    } else if (request.labDipId && request.labDip) {
      await tx.labDip.update({
        where: { id: request.labDip.id },
        data: { status: 'REVISION_REQUESTED' }
      });
    }
    const timeZone =
      (await tx.workspace.findFirst({ where: { id: workspaceId }, select: { timezone: true } }))?.timezone ?? 'UTC';
    const today = todayInTimeZone(timeZone);
    await syncApprovalToTnaInTx(tx, {
      workspaceId,
      actorUserId: userId,
      orderId: request.orderId,
      productionOrderId: request.productionOrderId,
      type: request.type,
      sampleCategory: request.sample?.category ?? null,
      status: 'REJECTED',
      title: request.title,
      deadline: request.deadline,
      rejectionReason: reason,
      today
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.approval_changes_requested',
      eventType: 'APPROVAL_REVISION_REQUESTED',
      title: 'Approval changes requested: ' + request.title,
      summary: request.approvalNo + ' - ' + reason,
      inquiryId: request.order.sourceInquiryId,
      orderId: request.orderId,
      productionOrderId: request.productionOrderId,
      entityType: 'APPROVAL_REQUEST',
      entityId: request.id
    });
    return updated;
  });
}

export type ApprovalListFilters = {
  status?: string | null;
  type?: string | null;
  orderId?: string | null;
  productionOrderId?: string | null;
  search?: string | null;
  overdueOnly?: boolean;
  page?: number | string | null;
  pageSize?: number | string | null;
};

export async function listApprovalRequests(
  userId: string,
  workspaceId: string,
  filters: ApprovalListFilters = {}
) {
  const access = await requireApprovalReadAccess(userId, workspaceId);
  const allowedTypes = allowedApprovalTypes(access);
  if (allowedTypes.length === 0) {
    throw new SubscriptionAccessError('No approval modules are enabled on this workspace plan.', 'FEATURE_NOT_ENABLED');
  }
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (APPROVAL_REQUEST_STATUSES as string[]).includes(statusRaw) ? (statusRaw as ApprovalRequestStatus) : null;
  const typeRaw = (filters.type ?? '').toUpperCase();
  const type =
    (APPROVAL_TYPES as string[]).includes(typeRaw) && allowedTypes.includes(typeRaw as ApprovalType)
      ? (typeRaw as ApprovalType)
      : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const rawPage = Number(filters.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(filters.pageSize ?? 50);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.floor(rawPageSize), 1), 200) : 50;

  return withTenant(workspaceId, userId, async (tx) => {
    const where: Prisma.ApprovalRequestWhereInput = {
      workspaceId,
      type: type ? type : { in: allowedTypes },
      ...(status ? { status } : {}),
      ...(filters.orderId ? { orderId: filters.orderId } : {}),
      ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
      ...(search
        ? {
            OR: [
              { approvalNo: { contains: search, mode: 'insensitive' } },
              { title: { contains: search, mode: 'insensitive' } },
              { order: { orderNo: { contains: search, mode: 'insensitive' } } },
              { order: { buyer: { name: { contains: search, mode: 'insensitive' } } } }
            ]
          }
        : {})
    };
    const all = await tx.approvalRequest.findMany({
      where,
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: {
          select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } }
        },
        sample: { select: { id: true, sampleNo: true, title: true, category: true, status: true } },
        labDip: { select: { id: true, labDipNo: true, colorName: true, status: true } },
        fabricBooking: { select: { id: true, fabricBookingNo: true, fabricName: true } },
        trimBooking: { select: { id: true, trimBookingNo: true, itemName: true } },
        _count: { select: { submissions: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
    });
    const withState = all.map((item) => {
      const timeline = computeApprovalTimelineState(item.status, item.deadline, today);
      return {
        ...item,
        deadlineString: dateString(item.deadline),
        submittedAtString: item.submittedAt ? item.submittedAt.toISOString() : null,
        decidedAtString: item.decidedAt ? item.decidedAt.toISOString() : null,
        timeline,
        isOverdue: timeline.isOverdue
      };
    });
    const filtered = filters.overdueOnly ? withState.filter((item) => item.isOverdue) : withState;
    const total = filtered.length;
    const summary = {
      pending: filtered.filter((item) => item.status === 'PENDING').length,
      overdue: filtered.filter((item) => item.isOverdue).length,
      approved: filtered.filter((item) => item.status === 'APPROVED' || item.status === 'WAIVED').length,
      rejected: filtered.filter((item) => item.status === 'REJECTED').length,
      draft: filtered.filter((item) => item.status === 'DRAFT_REQUEST').length
    };
    return {
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
      summary,
      today
    };
  });
}

export async function getApprovalRequest(userId: string, workspaceId: string, approvalRequestId: string) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(approvalRequestId, 'The approval request could not be found.');
  const type = await resolveRequestType(workspaceId, approvalRequestId);
  const access = await requireTypeAccess(userId, workspaceId, type, 'approval.read', 'read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const request = await tx.approvalRequest.findFirst({
      where: { id: approvalRequestId, workspaceId },
      include: {
        order: {
          select: {
            id: true,
            orderNo: true,
            buyerPoNo: true,
            styleNo: true,
            buyer: { select: { id: true, name: true, code: true } },
            sourceInquiryId: true,
            assignedMerchandiserId: true
          }
        },
        productionOrder: {
          select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } }
        },
        sample: { select: { id: true, sampleNo: true, category: true, title: true, status: true } },
        sampleRevision: { select: { id: true, revisionNo: true, status: true } },
        labDip: { select: { id: true, labDipNo: true, colorName: true, colorCode: true, status: true } },
        labDipRound: { select: { id: true, roundNo: true, status: true } },
        fabricBooking: { select: { id: true, fabricBookingNo: true, fabricName: true, requiredQuantity: true, unit: true } },
        trimBooking: { select: { id: true, trimBookingNo: true, itemName: true, requiredQuantity: true, unit: true } },
        submissions: { orderBy: [{ revisionNo: 'asc' }, { createdAt: 'asc' }] }
      }
    });
    if (!request) throw new NotFoundError('The approval request could not be found in this workspace.');
    const userIds = new Set<string>();
    if (request.responsibleUserId) userIds.add(request.responsibleUserId);
    if (request.createdBy) userIds.add(request.createdBy);
    for (const submission of request.submissions) {
      if (submission.actorUserId) userIds.add(submission.actorUserId);
    }
    const users = userIds.size
      ? await tx.user.findMany({ where: { id: { in: Array.from(userIds) } }, select: { id: true, name: true, email: true } })
      : [];
    const userName = new Map(users.map((user) => [user.id, user.name]));
    const timeline = computeApprovalTimelineState(request.status, request.deadline, today);
    return {
      ...request,
      deadlineString: dateString(request.deadline),
      submittedAtString: request.submittedAt ? request.submittedAt.toISOString() : null,
      decidedAtString: request.decidedAt ? request.decidedAt.toISOString() : null,
      responsibleName: request.responsibleUserId ? userName.get(request.responsibleUserId) ?? null : null,
      createdByName: request.createdBy ? userName.get(request.createdBy) ?? null : null,
      submissions: request.submissions.map((submission) => ({
        ...submission,
        actorName: submission.actorUserId ? userName.get(submission.actorUserId) ?? null : null
      })),
      timeline,
      isOverdue: timeline.isOverdue
    };
  });
}

export async function listApprovalTargetOptions(userId: string, workspaceId: string) {
  await requireApprovalReadAccess(userId, workspaceId);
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
        },
        samples: { select: { id: true, sampleNo: true, title: true, category: true, status: true }, orderBy: { createdAt: 'desc' } },
        labDips: { select: { id: true, labDipNo: true, colorName: true, status: true }, orderBy: { createdAt: 'desc' } },
        fabricBookings: { select: { id: true, fabricBookingNo: true, fabricName: true, productionOrderId: true }, orderBy: { createdAt: 'desc' } },
        trimBookings: { select: { id: true, trimBookingNo: true, itemName: true, productionOrderId: true }, orderBy: { createdAt: 'desc' } }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 100
    });
    const suppliers = await tx.supplier.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' }
    });
    const members = await tx.workspaceMembership.findMany({
      where: { workspaceId, status: 'ACTIVE', user: { isActive: true } },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' }
    });
    return {
      orders,
      suppliers,
      members: members.map((membership) => membership.user)
    };
  });
}

export function approvalStatusLabel(status: string): string {
  return status
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

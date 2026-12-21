import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import {
  ConflictError,
  NotFoundError,
  SubscriptionAccessError,
  ValidationError
} from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import { changeInquiryStatus } from './inquiries';
import {
  assertTransition,
  currencyField,
  logWorkflowEvent,
  nextReference,
  optionalDateField,
  optionalNumber,
  requiredDate,
  requiredNumber,
  requireWorkflowAccess,
  round4,
  toDecimal
} from './shared';

export const QUOTATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_NEGOTIATION',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'WITHDRAWN',
  'SUPERSEDED'
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

const QUOTATION_TRANSITIONS: Record<QuotationStatus, readonly QuotationStatus[]> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN', 'SUPERSEDED'],
  SUBMITTED: ['UNDER_NEGOTIATION', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'WITHDRAWN', 'SUPERSEDED'],
  UNDER_NEGOTIATION: ['SUBMITTED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'WITHDRAWN', 'SUPERSEDED'],
  ACCEPTED: [],
  REJECTED: [],
  EXPIRED: [],
  WITHDRAWN: ['SUPERSEDED'],
  SUPERSEDED: []
};

function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function assertNotPastDate(date: Date, field: string, label: string): void {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  if (day.getTime() < startOfTodayUtc().getTime()) {
    throw new ValidationError(label + ' cannot be in the past.', { [field]: 'Choose today or a future date.' });
  }
}

function assertValidityOpen(validityDate: Date | null): void {
  if (!validityDate) {
    throw new ConflictError('This quotation has no validity date. Add one before submitting or accepting.', 'VALIDITY_DATE_REQUIRED');
  }
  const day = new Date(Date.UTC(validityDate.getUTCFullYear(), validityDate.getUTCMonth(), validityDate.getUTCDate()));
  if (day.getTime() < startOfTodayUtc().getTime()) {
    throw new ConflictError('This quotation has passed its validity date and cannot be accepted or submitted.', 'QUOTATION_EXPIRED');
  }
}

export type QuotationCreateInput = {
  inquiryId: string;
  costingVersionId: string;
  validityDate: Date | string;
  incoterms?: string | null;
  notes?: string | null;
};

const createSchema = z.object({
  inquiryId: z.string().uuid('Select an inquiry.'),
  costingVersionId: z.string().uuid('Select an approved costing version.'),
  validityDate: requiredDate('Validity date'),
  incoterms: optionalText(80, 'Incoterms'),
  notes: optionalText(3000, 'Notes')
});

export type QuotationRevisionInput = {
  unitPrice: number | string;
  quantity?: number | string | null;
  validityDate?: Date | string | null;
  incoterms?: string | null;
  notes?: string | null;
  buyerTargetPrice?: number | string | null;
  outcome?: string | null;
  negotiationNote?: string | null;
};

const revisionSchema = z.object({
  unitPrice: requiredNumber('Quoted unit price', { positive: true, max: 999999999999 }),
  quantity: optionalNumber('Quantity', { positive: true, max: 999999999999 }).optional(),
  validityDate: optionalDateField,
  incoterms: optionalText(80, 'Incoterms'),
  notes: optionalText(3000, 'Notes'),
  buyerTargetPrice: optionalNumber('Buyer target price', { min: 0, max: 999999999999 }),
  outcome: optionalText(60, 'Outcome'),
  negotiationNote: optionalText(2000, 'Negotiation note')
});

export type NegotiationInput = {
  buyerTargetPrice?: number | string | null;
  quotedPrice?: number | string | null;
  proposedPrice?: number | string | null;
  stage?: string | null;
  outcome?: string | null;
  notes?: string | null;
  occurredAt?: Date | string | null;
};

const negotiationSchema = z.object({
  buyerTargetPrice: optionalNumber('Buyer target price', { min: 0, max: 999999999999 }),
  quotedPrice: optionalNumber('Quoted price', { min: 0, max: 999999999999 }),
  proposedPrice: optionalNumber('Proposed price', { min: 0, max: 999999999999 }),
  stage: optionalText(60, 'Stage'),
  outcome: optionalText(60, 'Outcome'),
  notes: optionalText(3000, 'Notes'),
  occurredAt: optionalDateField
});

export async function createQuotation(userId: string, workspaceId: string, input: QuotationCreateInput) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.create',
    feature: 'module.quotation',
    mode: 'write'
  });
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  assertNotPastDate(data.validityDate, 'validityDate', 'Validity date');
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({ where: { id: data.inquiryId, workspaceId } });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    if (inquiry.status === 'CONFIRMED' || inquiry.status === 'REJECTED') {
      throw new ConflictError('Cannot create a quotation for a closed inquiry.', 'INQUIRY_LOCKED');
    }
    const costingVersion = await tx.costingVersion.findFirst({
      where: { id: data.costingVersionId, workspaceId },
      include: { sheet: true }
    });
    if (!costingVersion) throw new NotFoundError('The costing version could not be found in this workspace.');
    if (costingVersion.sheet.inquiryId !== inquiry.id) {
      throw new ValidationError('The selected costing version belongs to another inquiry.', {
        costingVersionId: 'Choose an approved costing version from this inquiry.'
      });
    }
    if (costingVersion.status !== 'APPROVED') {
      throw new ConflictError('A quotation can only be created from an approved costing version.', 'COSTING_NOT_APPROVED');
    }
    if (costingVersion.finalFob === null) {
      throw new ConflictError('The approved costing version has no final FOB price.', 'COSTING_FINAL_FOB_MISSING');
    }
    const existingQuotation = await tx.quotation.findFirst({
      where: { workspaceId, inquiryId: inquiry.id },
      select: { id: true, reference: true }
    });
    if (existingQuotation) {
      throw new ConflictError(
        'This inquiry already has quotation ' + existingQuotation.reference + '. Add a new version to that quotation instead.',
        'QUOTATION_EXISTS_FOR_INQUIRY'
      );
    }
    const quantity = costingVersion.quantity ?? inquiry.quantity;
    const reference = await nextReference(tx, workspaceId, 'quotation', 'QTN');
    const quotation = await tx.quotation.create({
      data: {
        workspaceId,
        reference,
        inquiryId: inquiry.id,
        buyerId: inquiry.buyerId,
        currentVersionNo: 1,
        createdBy: userId,
        versions: {
          create: {
            workspaceId,
            versionNo: 1,
            quantity,
            unitPrice: costingVersion.finalFob,
            currency: costingVersion.currency,
            incoterms: data.incoterms,
            validityDate: data.validityDate,
            status: 'DRAFT',
            notes: data.notes,
            sourceCostingVersionId: costingVersion.id,
            commissionPercent: costingVersion.commissionPercent ?? new Prisma.Decimal(0),
            serviceCharge: costingVersion.serviceCharge ?? new Prisma.Decimal(0),
            marginPercent: costingVersion.profitMarginPercent ?? new Prisma.Decimal(0),
            createdBy: userId
          }
        }
      },
      include: { versions: true }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_created',
      eventType: 'QUOTATION_CREATED',
      title: 'Quotation ' + quotation.reference + ' created',
      summary: 'Draft v1 from costing v' + costingVersion.versionNo + ' — unit price ' + costingVersion.finalFob.toString() + ' ' + costingVersion.currency,
      inquiryId: inquiry.id,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      afterData: {
        reference: quotation.reference,
        versionId: quotation.versions[0].id,
        versionNo: 1,
        costingVersionId: costingVersion.id,
        unitPrice: costingVersion.finalFob.toString(),
        currency: costingVersion.currency,
        quantity: quantity.toString(),
        validityDate: data.validityDate,
        commissionPercent: (costingVersion.commissionPercent ?? new Prisma.Decimal(0)).toString(),
        serviceCharge: (costingVersion.serviceCharge ?? new Prisma.Decimal(0)).toString(),
        marginPercent: (costingVersion.profitMarginPercent ?? new Prisma.Decimal(0)).toString()
      }
    });
    return { id: quotation.id, reference: quotation.reference, versionId: quotation.versions[0].id };
  });
}

export async function getQuotation(userId: string, workspaceId: string, quotationId: string) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'quotation.read', feature: 'module.quotation' });
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: {
        inquiry: {
          select: {
            id: true,
            reference: true,
            styleNo: true,
            description: true,
            quantity: true,
            currency: true,
            targetDeliveryDate: true,
            status: true,
            buyer: { select: { id: true, name: true, code: true } },
            category: { select: { id: true, name: true } }
          }
        },
        buyer: { select: { id: true, name: true, code: true, paymentTerms: true, incoterms: true } },
        versions: {
          orderBy: { versionNo: 'desc' },
          include: {
            sourceCostingVersion: {
              select: { id: true, versionNo: true, finalFob: true, currency: true, subtotal: true, status: true }
            },
            order: { select: { id: true, orderNo: true, status: true } }
          }
        },
        negotiations: { orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }] }
      }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const timeline = await tx.timelineEvent.findMany({
      where: { workspaceId, OR: [{ inquiryId: quotation.inquiryId }, { entityType: 'QUOTATION', entityId: quotation.id }] },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: 100
    });
    return { ...quotation, timeline };
  });
}

export async function listQuotations(
  userId: string,
  workspaceId: string,
  input?: { search?: string | null; inquiryId?: string | null; page?: number | string | null; pageSize?: number | string | null }
) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'quotation.read', feature: 'module.quotation' });
  if (input?.inquiryId) requireUuid(input.inquiryId, 'The inquiry could not be found.');
  const search = (input?.search ?? '').trim().slice(0, 100);
  const rawPage = Number(input?.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(input?.pageSize ?? 25);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.floor(rawPageSize), 1), 100) : 25;
  return withTenant(workspaceId, userId, async (tx) => {
    const where: Prisma.QuotationWhereInput = {
      workspaceId,
      ...(input?.inquiryId ? { inquiryId: input.inquiryId } : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search, mode: 'insensitive' } },
              { inquiry: { reference: { contains: search, mode: 'insensitive' } } },
              { inquiry: { styleNo: { contains: search, mode: 'insensitive' } } },
              { buyer: { name: { contains: search, mode: 'insensitive' } } }
            ]
          }
        : {})
    };
    const total = await tx.quotation.count({ where });
    const clampedPage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    const items = await tx.quotation.findMany({
      where,
      include: {
        inquiry: { select: { id: true, reference: true, styleNo: true, status: true } },
        buyer: { select: { id: true, name: true, code: true } },
        versions: { orderBy: { versionNo: 'desc' }, take: 1 }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (clampedPage - 1) * pageSize,
      take: pageSize
    });
    return { items, total, page: clampedPage, pageSize, search };
  });
}

export async function submitQuotation(
  userId: string,
  workspaceId: string,
  quotationId: string,
  versionId?: string | null
) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.submit',
    feature: 'module.quotation',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' } }, inquiry: true }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const version = versionId
      ? quotation.versions.find((item) => item.id === versionId)
      : quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!version) throw new NotFoundError('The quotation version could not be found on this quotation.');
    if (version.versionNo !== quotation.currentVersionNo) {
      throw new ConflictError('Only the current quotation version can be submitted.', 'QUOTATION_VERSION_SUPERSEDED');
    }
    assertTransition(version.status, 'SUBMITTED', QUOTATION_TRANSITIONS, 'Quotation version');
    assertValidityOpen(version.validityDate);
    if (version.unitPrice === null || !version.unitPrice.greaterThan(0)) {
      throw new ConflictError('The quotation version needs a positive unit price.', 'QUOTATION_PRICE_REQUIRED');
    }
    const updated = await tx.quotationVersion.update({
      where: { id: version.id },
      data: { status: 'SUBMITTED', submittedAt: new Date() }
    });
    if (quotation.inquiry.status === 'COSTING_IN_PROGRESS' || quotation.inquiry.status === 'NEW' || quotation.inquiry.status === 'UNDER_REVIEW') {
      await changeInquiryStatus(tx, workspaceId, userId, quotation.inquiryId, 'QUOTATION_SUBMITTED', 'Quotation submitted: ' + quotation.reference);
    } else if (quotation.inquiry.status === 'NEGOTIATION') {
      await changeInquiryStatus(tx, workspaceId, userId, quotation.inquiryId, 'QUOTATION_SUBMITTED', 'Revised quotation submitted: ' + quotation.reference);
    } else if (quotation.inquiry.status === 'ON_HOLD') {
      throw new ConflictError('The inquiry is on hold. Resume it before submitting a quotation.', 'INQUIRY_ON_HOLD');
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_submitted',
      eventType: 'QUOTATION_SUBMITTED',
      title: 'Quotation ' + quotation.reference + ' v' + version.versionNo + ' submitted',
      summary: 'Unit price ' + version.unitPrice?.toString() + ' ' + version.currency + ', valid until ' + version.validityDate?.toISOString().slice(0, 10),
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      beforeData: { status: version.status },
      afterData: { versionId: version.id, versionNo: updated.versionNo, status: updated.status, submittedAt: updated.submittedAt }
    });
    return { id: updated.id, status: updated.status };
  });
}

export async function reviseQuotation(
  userId: string,
  workspaceId: string,
  quotationId: string,
  input: QuotationRevisionInput
) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.update',
    feature: 'module.quotation',
    mode: 'write'
  });
  const parsed = revisionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  if (data.validityDate) assertNotPastDate(data.validityDate, 'validityDate', 'Validity date');
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: {
        versions: { orderBy: { versionNo: 'desc' } },
        inquiry: { select: { quantity: true, currency: true } }
      }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const current = quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!current) throw new NotFoundError('The current quotation version could not be found.');
    if (current.status === 'ACCEPTED') {
      throw new ConflictError('An accepted quotation cannot be revised. Its version history is locked.', 'QUOTATION_ACCEPTED');
    }
    const nextVersionNo = Math.max(...quotation.versions.map((version) => version.versionNo)) + 1;
    const newQuantity =
      data.quantity === null || data.quantity === undefined
        ? current.quantity ?? quotation.inquiry.quantity
        : toDecimal(data.quantity);
    const newValidity = data.validityDate ?? current.validityDate;
    const newUnitPrice = toDecimal(data.unitPrice);
    let superseded = false;
    if (current.status === 'DRAFT' || current.status === 'SUBMITTED' || current.status === 'UNDER_NEGOTIATION') {
      await tx.quotationVersion.update({ where: { id: current.id }, data: { status: 'SUPERSEDED' } });
      superseded = true;
    }
    const version = await tx.quotationVersion.create({
      data: {
        workspaceId,
        quotationId: quotation.id,
        versionNo: nextVersionNo,
        quantity: newQuantity,
        unitPrice: newUnitPrice,
        currency: current.currency,
        incoterms: data.incoterms === null ? null : data.incoterms ?? current.incoterms,
        validityDate: newValidity,
        status: 'DRAFT',
        notes: data.notes === null ? null : data.notes ?? current.notes,
        sourceCostingVersionId: current.sourceCostingVersionId,
        commissionPercent: current.commissionPercent,
        serviceCharge: current.serviceCharge,
        marginPercent: current.marginPercent,
        createdBy: userId
      }
    });
    await tx.quotation.update({ where: { id: quotation.id }, data: { currentVersionNo: nextVersionNo } });
    const negotiation = await tx.quotationNegotiation.create({
      data: {
        workspaceId,
        quotationId: quotation.id,
        versionNo: current.versionNo,
        stage: 'PRICE_REVISION',
        buyerTargetPrice: data.buyerTargetPrice === null || data.buyerTargetPrice === undefined ? null : toDecimal(data.buyerTargetPrice),
        quotedPrice: current.unitPrice,
        proposedPrice: newUnitPrice,
        outcome: data.outcome ?? 'REVISED',
        notes: data.negotiationNote ?? null,
        occurredAt: new Date(),
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_revised',
      eventType: 'QUOTATION_REVISED',
      title: 'Quotation ' + quotation.reference + ' revised to v' + nextVersionNo,
      summary: 'Quoted price ' + (current.unitPrice?.toString() ?? '—') + ' → ' + newUnitPrice.toString(),
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      beforeData: { versionNo: current.versionNo, unitPrice: current.unitPrice?.toString() ?? null, status: current.status, superseded },
      afterData: {
        versionId: version.id,
        versionNo: nextVersionNo,
        unitPrice: newUnitPrice.toString(),
        quantity: newQuantity.toString(),
        validityDate: newValidity,
        negotiationId: negotiation.id
      }
    });
    return { id: quotation.id, versionId: version.id, versionNo: nextVersionNo, negotiationId: negotiation.id };
  });
}

export async function recordQuotationNegotiation(
  userId: string,
  workspaceId: string,
  quotationId: string,
  input: NegotiationInput
) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.update',
    feature: 'module.quotation',
    mode: 'write'
  });
  const parsed = negotiationSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' } }, inquiry: true }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const current = quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!current) throw new NotFoundError('The current quotation version could not be found.');
    if (current.status !== 'SUBMITTED' && current.status !== 'UNDER_NEGOTIATION') {
      throw new ConflictError('Negotiation can only be recorded for a submitted or under-negotiation quotation.', 'INVALID_STATUS_TRANSITION');
    }
    if (current.status === 'SUBMITTED') {
      assertTransition(current.status, 'UNDER_NEGOTIATION', QUOTATION_TRANSITIONS, 'Quotation version');
      await tx.quotationVersion.update({ where: { id: current.id }, data: { status: 'UNDER_NEGOTIATION' } });
      if (quotation.inquiry.status === 'QUOTATION_SUBMITTED') {
        await changeInquiryStatus(tx, workspaceId, userId, quotation.inquiryId, 'NEGOTIATION', 'Buyer negotiation started: ' + quotation.reference);
      }
    }
    const negotiation = await tx.quotationNegotiation.create({
      data: {
        workspaceId,
        quotationId: quotation.id,
        versionNo: current.versionNo,
        stage: data.stage ?? 'BUYER_FEEDBACK',
        buyerTargetPrice: data.buyerTargetPrice === null || data.buyerTargetPrice === undefined ? null : toDecimal(data.buyerTargetPrice),
        quotedPrice: data.quotedPrice === null || data.quotedPrice === undefined ? current.unitPrice : toDecimal(data.quotedPrice),
        proposedPrice: data.proposedPrice === null || data.proposedPrice === undefined ? null : toDecimal(data.proposedPrice),
        outcome: data.outcome ?? 'OPEN',
        notes: data.notes ?? null,
        occurredAt: data.occurredAt ?? new Date(),
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_negotiation_recorded',
      eventType: 'QUOTATION_NEGOTIATION',
      title: 'Negotiation recorded for ' + quotation.reference + ' v' + current.versionNo,
      summary: data.notes ?? data.outcome ?? 'Buyer feedback recorded',
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      afterData: {
        negotiationId: negotiation.id,
        versionNo: current.versionNo,
        buyerTargetPrice: negotiation.buyerTargetPrice?.toString() ?? null,
        quotedPrice: negotiation.quotedPrice?.toString() ?? null,
        proposedPrice: negotiation.proposedPrice?.toString() ?? null,
        outcome: negotiation.outcome
      }
    });
    return { id: negotiation.id, quotationId: quotation.id, versionNo: current.versionNo };
  });
}

export async function approveQuotation(
  userId: string,
  workspaceId: string,
  quotationId: string,
  versionId?: string | null
) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.approve',
    feature: 'module.quotation',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' } } }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const version = versionId
      ? quotation.versions.find((item) => item.id === versionId)
      : quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!version) throw new NotFoundError('The quotation version could not be found on this quotation.');
    if (version.versionNo !== quotation.currentVersionNo) {
      throw new ConflictError('Only the current quotation version can be approved.', 'QUOTATION_VERSION_SUPERSEDED');
    }
    if (version.status !== 'SUBMITTED' && version.status !== 'UNDER_NEGOTIATION') {
      throw new ConflictError('Only a submitted quotation version can be internally approved.', 'INVALID_STATUS_TRANSITION');
    }
    if (version.approvedBy) {
      throw new ConflictError('This quotation version is already approved.', 'QUOTATION_ALREADY_APPROVED');
    }
    const now = new Date();
    const updated = await tx.quotationVersion.update({
      where: { id: version.id },
      data: { approvedBy: userId, approvedAt: now }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_approved',
      eventType: 'QUOTATION_APPROVED',
      title: 'Quotation ' + quotation.reference + ' v' + version.versionNo + ' approved internally',
      summary: 'Approved for buyer decision at ' + (version.unitPrice?.toString() ?? '—') + ' ' + version.currency,
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      beforeData: { approvedBy: null },
      afterData: { versionId: updated.id, versionNo: updated.versionNo, approvedBy: userId, approvedAt: now }
    });
    return { id: updated.id, approvedBy: updated.approvedBy };
  });
}

export async function acceptQuotation(
  userId: string,
  workspaceId: string,
  quotationId: string,
  input?: { versionId?: string | null; buyerResponse?: string | null }
) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.approve',
    feature: 'module.quotation',
    mode: 'write'
  });
  const buyerResponse = input?.buyerResponse?.trim().slice(0, 3000) || null;
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' } }, inquiry: true }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const version = input?.versionId
      ? quotation.versions.find((item) => item.id === input.versionId)
      : quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!version) throw new NotFoundError('The quotation version could not be found on this quotation.');
    if (version.versionNo !== quotation.currentVersionNo) {
      throw new ConflictError('Only the current quotation version can be accepted.', 'QUOTATION_VERSION_SUPERSEDED');
    }
    assertTransition(version.status, 'ACCEPTED', QUOTATION_TRANSITIONS, 'Quotation version');
    if (!version.approvedBy) {
      throw new ConflictError('Approve the quotation internally before recording buyer acceptance.', 'QUOTATION_NOT_APPROVED');
    }
    assertValidityOpen(version.validityDate);
    const now = new Date();
    const updated = await tx.quotationVersion.update({
      where: { id: version.id },
      data: {
        status: 'ACCEPTED',
        decidedBy: userId,
        decidedAt: now,
        buyerResponse,
        approvedBy: version.approvedBy ?? userId,
        approvedAt: version.approvedAt ?? now
      }
    });
    await changeInquiryStatus(
      tx,
      workspaceId,
      userId,
      quotation.inquiryId,
      'CONFIRMED',
      'Buyer accepted quotation ' + quotation.reference + ' v' + version.versionNo,
      'QUOTATION_ACCEPTED'
    );
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_accepted',
      eventType: 'QUOTATION_ACCEPTED',
      title: 'Quotation ' + quotation.reference + ' v' + version.versionNo + ' accepted',
      summary: buyerResponse ?? 'Buyer accepted the quotation.',
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      beforeData: { status: version.status },
      afterData: {
        versionId: updated.id,
        versionNo: updated.versionNo,
        status: updated.status,
        unitPrice: updated.unitPrice?.toString() ?? null,
        quantity: updated.quantity?.toString() ?? null,
        decidedBy: userId,
        decidedAt: now
      }
    });
    return { id: updated.id, status: updated.status, quotationId: quotation.id };
  });
}

export async function rejectQuotation(
  userId: string,
  workspaceId: string,
  quotationId: string,
  input: { reason: string }
) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.approve',
    feature: 'module.quotation',
    mode: 'write'
  });
  const reason = String(input.reason ?? '').trim();
  if (!reason) throw new ValidationError('Enter the buyer rejection reason.', { reason: 'Rejection reason is required.' });
  if (reason.length > 3000) throw new ValidationError('Rejection reason is too long.', { reason: 'Use at most 3000 characters.' });
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' } } }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const version = quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!version) throw new NotFoundError('The current quotation version could not be found.');
    assertTransition(version.status, 'REJECTED', QUOTATION_TRANSITIONS, 'Quotation version');
    const now = new Date();
    const updated = await tx.quotationVersion.update({
      where: { id: version.id },
      data: { status: 'REJECTED', decidedBy: userId, decidedAt: now, buyerResponse: reason }
    });
    await changeInquiryStatus(tx, workspaceId, userId, quotation.inquiryId, 'REJECTED', 'Buyer rejected quotation: ' + reason, 'QUOTATION_REJECTED');
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_rejected',
      eventType: 'QUOTATION_REJECTED',
      title: 'Quotation ' + quotation.reference + ' rejected',
      summary: reason,
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      beforeData: { status: version.status },
      afterData: { versionId: updated.id, status: updated.status, buyerResponse: reason }
    });
    return { id: updated.id, status: updated.status };
  });
}

export async function withdrawQuotation(userId: string, workspaceId: string, quotationId: string) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.update',
    feature: 'module.quotation',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' } }, inquiry: true }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const version = quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!version) throw new NotFoundError('The current quotation version could not be found.');
    assertTransition(version.status, 'WITHDRAWN', QUOTATION_TRANSITIONS, 'Quotation version');
    const updated = await tx.quotationVersion.update({
      where: { id: version.id },
      data: { status: 'WITHDRAWN' }
    });
    if (
      quotation.inquiry.status === 'QUOTATION_SUBMITTED' ||
      quotation.inquiry.status === 'NEGOTIATION' ||
      quotation.inquiry.status === 'COSTING_IN_PROGRESS'
    ) {
      await changeInquiryStatus(tx, workspaceId, userId, quotation.inquiryId, 'ON_HOLD', 'Quotation ' + quotation.reference + ' withdrawn');
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_withdrawn',
      eventType: 'QUOTATION_WITHDRAWN',
      title: 'Quotation ' + quotation.reference + ' v' + version.versionNo + ' withdrawn',
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      beforeData: { status: version.status },
      afterData: { versionId: updated.id, status: updated.status }
    });
    return { id: updated.id, status: updated.status };
  });
}

export async function expireQuotation(userId: string, workspaceId: string, quotationId: string) {
  requireUuid(quotationId, 'The quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.update',
    feature: 'module.quotation',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const quotation = await tx.quotation.findFirst({
      where: { id: quotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' } }, inquiry: true }
    });
    if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
    const version = quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
    if (!version) throw new NotFoundError('The current quotation version could not be found.');
    assertTransition(version.status, 'EXPIRED', QUOTATION_TRANSITIONS, 'Quotation version');
    if (version.validityDate && version.validityDate.getTime() >= startOfTodayUtc().getTime()) {
      throw new ConflictError('The quotation is still within its validity period.', 'QUOTATION_NOT_EXPIRED');
    }
    const updated = await tx.quotationVersion.update({
      where: { id: version.id },
      data: { status: 'EXPIRED', decidedAt: new Date() }
    });
    if (quotation.inquiry.status === 'QUOTATION_SUBMITTED' || quotation.inquiry.status === 'NEGOTIATION' || quotation.inquiry.status === 'COSTING_IN_PROGRESS') {
      await changeInquiryStatus(tx, workspaceId, userId, quotation.inquiryId, 'ON_HOLD', 'Quotation ' + quotation.reference + ' expired');
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.quotation_expired',
      eventType: 'QUOTATION_EXPIRED',
      title: 'Quotation ' + quotation.reference + ' v' + version.versionNo + ' expired',
      inquiryId: quotation.inquiryId,
      entityType: 'QUOTATION',
      entityId: quotation.id,
      beforeData: { status: version.status },
      afterData: { versionId: updated.id, status: updated.status }
    });
    return { id: updated.id, status: updated.status };
  });
}

export async function convertQuotationToOrder(
  userId: string,
  workspaceId: string,
  quotationId: string,
  input?: { versionId?: string | null }
): Promise<{ id: string; orderNo: string; created: boolean }> {
  requireUuid(quotationId, 'The quotation could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'quotation.convert',
    feature: 'module.quotation',
    mode: 'write',
    extraPermissions: ['order.create']
  });
  if (!access.entitlement.features['module.orders']?.enabled) {
    throw new SubscriptionAccessError('The orders module is not enabled on this workspace plan.', 'FEATURE_NOT_ENABLED');
  }
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const quotation = await tx.quotation.findFirst({
        where: { id: quotationId, workspaceId },
        include: {
          versions: { orderBy: { versionNo: 'desc' } },
          inquiry: { include: { style: true, buyer: true } }
        }
      });
      if (!quotation) throw new NotFoundError('The quotation could not be found in this workspace.');
      const version = input?.versionId
        ? quotation.versions.find((item) => item.id === input.versionId)
        : quotation.versions.find((item) => item.versionNo === quotation.currentVersionNo);
      if (!version) throw new NotFoundError('The quotation version could not be found on this quotation.');
      const existing = await tx.order.findUnique({
        where: { sourceQuotationVersionId: version.id }
      });
      if (existing) {
        if (existing.workspaceId !== workspaceId) throw new NotFoundError('The converted order could not be found in this workspace.');
        return { id: existing.id, orderNo: existing.orderNo, created: false };
      }
      if (version.status !== 'ACCEPTED') {
        throw new ConflictError('Only an accepted quotation version can be converted to an order.', 'QUOTATION_NOT_ACCEPTED');
      }
      if (version.versionNo !== quotation.currentVersionNo) {
        throw new ConflictError('Only the current accepted quotation version can be converted.', 'QUOTATION_VERSION_SUPERSEDED');
      }
      const quantity = version.quantity ?? quotation.inquiry.quantity;
      if (!quantity.greaterThan(0)) {
        throw new ConflictError('The accepted quotation quantity is not valid.', 'QUOTATION_QUANTITY_INVALID');
      }
      const unitPrice = version.unitPrice;
      if (unitPrice === null || !unitPrice.greaterThan(0)) {
        throw new ConflictError('The accepted quotation has no valid unit price.', 'QUOTATION_PRICE_REQUIRED');
      }
      const orderNo = await nextReference(tx, workspaceId, 'order', 'ORD');
      const orderValue = round4(quantity.times(unitPrice));
      const order = await tx.order.create({
        data: {
          workspaceId,
          orderNo,
          buyerId: quotation.buyerId,
          buyerPoNo: null,
          styleId: quotation.inquiry.styleId,
          styleNo: quotation.inquiry.styleNo,
          styleName: quotation.inquiry.style?.name ?? null,
          description: quotation.inquiry.description,
          categoryId: quotation.inquiry.categoryId,
          quantity,
          unitPrice,
          currency: version.currency ?? quotation.inquiry.currency,
          orderValue,
          deliveryDate: quotation.inquiry.targetDeliveryDate,
          shipmentDate: null,
          paymentTerms: quotation.inquiry.buyer.paymentTerms,
          incoterms: version.incoterms ?? quotation.inquiry.buyer.incoterms,
          orderConfirmationDate: null,
          status: 'DRAFT',
          sourceInquiryId: quotation.inquiryId,
          sourceQuotationVersionId: version.id,
          assignedMerchandiserId: quotation.inquiry.assignedMerchandiserId,
          createdBy: userId
        }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.order_created_from_quotation',
        eventType: 'ORDER_CREATED',
        title: 'Order ' + order.orderNo + ' created from accepted quotation ' + quotation.reference,
        summary: 'Quantity ' + quantity.toString() + ' × ' + unitPrice.toString() + ' ' + order.currency + ' = ' + orderValue.toString(),
        inquiryId: quotation.inquiryId,
        orderId: order.id,
        entityType: 'ORDER',
        entityId: order.id,
        afterData: {
          orderNo: order.orderNo,
          quotationId: quotation.id,
          quotationVersionId: version.id,
          sourceCostingVersionId: version.sourceCostingVersionId,
          quantity: quantity.toString(),
          unitPrice: unitPrice.toString(),
          orderValue: orderValue.toString(),
          currency: order.currency,
          status: order.status
        }
      });
      return { id: order.id, orderNo: order.orderNo, created: true };
    });
  } catch (error) {
    // Concurrent double clicks can race on the unique source quotation version.
    // Return the already-created order instead of creating a duplicate.
    if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002') {
      const existing = await withTenant(workspaceId, userId, async (tx) => {
        const quotation = await tx.quotation.findFirst({ where: { id: quotationId, workspaceId } });
        if (!quotation) return null;
        const versions = await tx.quotationVersion.findMany({ where: { workspaceId, quotationId: quotation.id } });
        const versionId = input?.versionId ?? versions.find((v) => v.versionNo === quotation.currentVersionNo)?.id;
        if (!versionId) return null;
        return tx.order.findFirst({ where: { workspaceId, sourceQuotationVersionId: versionId } });
      });
      if (existing) return { id: existing.id, orderNo: existing.orderNo, created: false };
    }
    throw error;
  }
}

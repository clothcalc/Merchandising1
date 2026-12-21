import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import {
  ConflictError,
  NotFoundError,
  PermissionError,
  ValidationError
} from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  assertTransition,
  currencyField,
  logWorkflowEvent,
  nextReference,
  optionalDateField,
  optionalNumber,
  parseStringArray,
  requiredDate,
  requiredNumber,
  requireWorkflowAccess
} from './shared';

export const INQUIRY_STATUSES = [
  'NEW',
  'UNDER_REVIEW',
  'COSTING_IN_PROGRESS',
  'QUOTATION_SUBMITTED',
  'NEGOTIATION',
  'CONFIRMED',
  'REJECTED',
  'ON_HOLD'
] as const;

export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

const INQUIRY_TRANSITIONS: Record<InquiryStatus, readonly InquiryStatus[]> = {
  NEW: ['UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'QUOTATION_SUBMITTED', 'ON_HOLD', 'REJECTED'],
  UNDER_REVIEW: ['COSTING_IN_PROGRESS', 'QUOTATION_SUBMITTED', 'ON_HOLD', 'REJECTED'],
  COSTING_IN_PROGRESS: ['QUOTATION_SUBMITTED', 'ON_HOLD', 'REJECTED'],
  QUOTATION_SUBMITTED: ['NEGOTIATION', 'CONFIRMED', 'REJECTED', 'ON_HOLD'],
  NEGOTIATION: ['QUOTATION_SUBMITTED', 'CONFIRMED', 'REJECTED', 'ON_HOLD'],
  ON_HOLD: ['UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'REJECTED'],
  CONFIRMED: [],
  REJECTED: []
};

const MANUAL_TRANSITIONS: Record<InquiryStatus, readonly InquiryStatus[]> = {
  NEW: ['UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'ON_HOLD', 'REJECTED'],
  UNDER_REVIEW: ['COSTING_IN_PROGRESS', 'ON_HOLD', 'REJECTED'],
  COSTING_IN_PROGRESS: ['ON_HOLD', 'REJECTED'],
  QUOTATION_SUBMITTED: ['ON_HOLD'],
  NEGOTIATION: ['ON_HOLD'],
  ON_HOLD: ['UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'REJECTED'],
  CONFIRMED: [],
  REJECTED: []
};

export type InquiryInput = {
  reference?: string | null;
  buyerId: string;
  buyerContactId?: string | null;
  styleId?: string | null;
  styleNo?: string | null;
  description: string;
  categoryId: string;
  fabricComposition?: string | null;
  fabricConstruction?: string | null;
  gsm?: number | string | null;
  colors?: string | string[] | null;
  sizeRange?: string | null;
  quantity: number | string;
  targetFob: number | string;
  currency: string;
  targetDeliveryDate: Date | string;
  sampleRequirements?: string | null;
  receivedAt?: Date | string | null;
  quotationDeadline?: Date | string | null;
  assignedMerchandiserId: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  buyerInstructions?: string | null;
};

const inquiryBaseSchema = z.object({
  reference: optionalText(80, 'Inquiry reference'),
  buyerId: z.string().uuid('Select a buyer.'),
  buyerContactId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid buyer contact.').nullable()
  ),
  styleId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid style.').nullable()
  ),
  styleNo: optionalText(80, 'Style number'),
  description: requiredText(5000, 'Product description'),
  categoryId: z.string().uuid('Select a product category.'),
  fabricComposition: optionalText(240, 'Fabric composition'),
  fabricConstruction: optionalText(240, 'Fabric construction'),
  gsm: optionalNumber('GSM', { min: 0, max: 100000 }),
  colors: z.preprocess((value) => parseStringArray(value), z.array(z.string().max(80)).max(80).nullable()),
  sizeRange: optionalText(160, 'Size range'),
  quantity: requiredNumber('Quantity', { positive: true, max: 999999999999 }),
  targetFob: requiredNumber('Target FOB', { min: 0, max: 999999999999 }),
  currency: currencyField,
  targetDeliveryDate: requiredDate('Target delivery date'),
  sampleRequirements: optionalText(5000, 'Sample requirements'),
  receivedAt: optionalDateField,
  quotationDeadline: optionalDateField,
  assignedMerchandiserId: z.string().uuid('Select an assigned merchandiser.'),
  priority: z.preprocess(
    (value) => (value === '' || value === undefined ? 'MEDIUM' : String(value).toUpperCase()),
    z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'])
  ),
  buyerInstructions: optionalText(5000, 'Buyer instructions')
});

function parseInquiryInput(input: InquiryInput) {
  const parsed = inquiryBaseSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

async function validateInquiryReferences(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  data: z.infer<typeof inquiryBaseSchema>,
  excludeInquiryId?: string
) {
  const buyer = await tx.buyer.findFirst({ where: { id: data.buyerId, workspaceId } });
  if (!buyer) {
    throw new ValidationError('Select a buyer from this workspace.', { buyerId: 'Buyer not found in this workspace.' });
  }
  if (buyer.status !== 'ACTIVE') {
    throw new ConflictError('Choose an active buyer for this inquiry.', 'CRM_PARENT_ARCHIVED');
  }
  if (data.buyerContactId) {
    const contact = await tx.buyerContact.findFirst({
      where: { id: data.buyerContactId, workspaceId, buyerId: buyer.id }
    });
    if (!contact) {
      throw new ValidationError('Select a contact belonging to this buyer.', {
        buyerContactId: 'Contact not found for this buyer.'
      });
    }
    if (!contact.isActive) {
      throw new ConflictError('Choose an active buyer contact.', 'CONTACT_ARCHIVED');
    }
  }
  const category = await tx.productCategory.findFirst({
    where: { id: data.categoryId, workspaceId, isActive: true }
  });
  if (!category) {
    throw new ValidationError('Select an active product category.', {
      categoryId: 'Category not found in this workspace.'
    });
  }
  const membership = await tx.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: data.assignedMerchandiserId } },
    select: { status: true }
  });
  if (!membership || membership.status !== 'ACTIVE') {
    throw new ValidationError('Select an active member to assign this inquiry.', {
      assignedMerchandiserId: 'Assigned merchandiser must be an active workspace member.'
    });
  }

  let style: { id: string; styleNo: string; categoryId: string | null } | null = null;
  if (data.styleId) {
    style = await tx.style.findFirst({
      where: { id: data.styleId, workspaceId, buyerId: buyer.id },
      select: { id: true, styleNo: true, categoryId: true }
    });
    if (!style) {
      throw new ValidationError('Select a style belonging to this buyer.', {
        styleId: 'Style not found for this buyer.'
      });
    }
    if (data.styleNo && style.styleNo.toUpperCase() !== data.styleNo.toUpperCase()) {
      throw new ValidationError('The style number does not match the selected style record.', {
        styleNo: 'Use the selected style record number or choose another style.'
      });
    }
  } else {
    const styleNo = data.styleNo?.toUpperCase();
    if (!styleNo) {
      throw new ValidationError('Enter a style number or choose an existing style.', {
        styleNo: 'Style number is required.'
      });
    }
    style = await tx.style.findFirst({
      where: { workspaceId, buyerId: buyer.id, styleNo: { equals: styleNo, mode: 'insensitive' } },
      select: { id: true, styleNo: true, categoryId: true }
    });
    if (style) {
      if (data.categoryId && style.categoryId && style.categoryId !== data.categoryId) {
        style = await tx.style.update({
          where: { id: style.id },
          data: { categoryId: data.categoryId },
          select: { id: true, styleNo: true, categoryId: true }
        });
      }
    } else {
      style = await tx.style.create({
        data: {
          workspaceId,
          buyerId: buyer.id,
          styleNo,
          categoryId: data.categoryId,
          createdBy: data.assignedMerchandiserId
        },
        select: { id: true, styleNo: true, categoryId: true }
      });
    }
  }

  let reference = data.reference;
  if (reference) {
    const duplicate = await tx.inquiry.findFirst({
      where: {
        workspaceId,
        reference: { equals: reference, mode: 'insensitive' },
        ...(excludeInquiryId ? { id: { not: excludeInquiryId } } : {})
      },
      select: { id: true }
    });
    if (duplicate) {
      throw new ConflictError('An inquiry with this reference already exists.', 'INQUIRY_REFERENCE_TAKEN', {
        reference: 'This inquiry reference is already in use.'
      });
    }
  }
  return { buyer, category, style, reference };
}

export async function listInquiries(
  userId: string,
  workspaceId: string,
  input?: { search?: string | null; status?: string | null; buyerId?: string | null; page?: number | string | null; pageSize?: number | string | null }
) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'inquiry.read', feature: 'module.inquiry' });
  const search = (input?.search ?? '').trim().slice(0, 100);
  const statusRaw = (input?.status ?? 'ALL').toUpperCase();
  const status = statusRaw === 'ALL' || !(INQUIRY_STATUSES as readonly string[]).includes(statusRaw) ? null : (statusRaw as InquiryStatus);
  const buyerId = input?.buyerId && typeof input.buyerId === 'string' ? input.buyerId : null;
  if (buyerId) requireUuid(buyerId, 'The buyer could not be found.');
  const rawPage = Number(input?.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(input?.pageSize ?? 25);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.floor(rawPageSize), 1), 100) : 25;

  return withTenant(workspaceId, userId, async (tx) => {
    const where: Prisma.InquiryWhereInput = {
      workspaceId,
      ...(status ? { status } : {}),
      ...(buyerId ? { buyerId } : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search, mode: 'insensitive' } },
              { styleNo: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { buyer: { name: { contains: search, mode: 'insensitive' } } },
              { buyer: { code: { contains: search, mode: 'insensitive' } } }
            ]
          }
        : {})
    };
    const total = await tx.inquiry.count({ where });
    const clampedPage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    const items = await tx.inquiry.findMany({
      where,
      include: {
        buyer: { select: { id: true, code: true, name: true } },
        category: { select: { id: true, code: true, name: true } },
        _count: { select: { costingSheets: true, quotations: true, rfqs: true, factoryQuotations: true } }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (clampedPage - 1) * pageSize,
      take: pageSize
    });
    return { items, total, page: clampedPage, pageSize, search, status };
  });
}

export async function getInquiry(userId: string, workspaceId: string, inquiryId: string) {
  requireUuid(inquiryId, 'The inquiry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'inquiry.read', feature: 'module.inquiry' });
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({
      where: { id: inquiryId, workspaceId },
      include: {
        buyer: { select: { id: true, code: true, name: true, countryCode: true } },
        category: true,
        style: true,
        rfqs: {
          include: {
            factory: { select: { id: true, code: true, name: true, auditStatus: true, complianceStatus: true, isOwnFactory: true } },
            factoryQuotations: { select: { id: true, reference: true, currentVersionNo: true } }
          },
          orderBy: { createdAt: 'desc' }
        },
        costingSheets: {
          include: {
            template: { select: { id: true, name: true } },
            versions: {
              orderBy: { versionNo: 'desc' },
              select: {
                id: true,
                versionNo: true,
                currency: true,
                subtotal: true,
                profitMarginPercent: true,
                finalFob: true,
                commissionPercent: true,
                serviceCharge: true,
                status: true,
                createdAt: true,
                approvedAt: true
              }
            }
          },
          orderBy: { createdAt: 'desc' }
        },
        quotations: {
          include: {
            versions: {
              orderBy: { versionNo: 'desc' },
              select: {
                id: true,
                versionNo: true,
                quantity: true,
                unitPrice: true,
                currency: true,
                validityDate: true,
                status: true,
                submittedAt: true,
                approvedAt: true,
                decidedAt: true
              }
            }
          },
          orderBy: { createdAt: 'desc' }
        },
        factoryQuotations: {
          include: {
            factory: { select: { id: true, code: true, name: true } },
            versions: { orderBy: { versionNo: 'desc' } }
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    const timeline = await tx.timelineEvent.findMany({
      where: { workspaceId, inquiryId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: 100
    });
    return { ...inquiry, timeline };
  });
}

export async function createInquiry(userId: string, workspaceId: string, input: InquiryInput): Promise<{ id: string; reference: string }> {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'inquiry.create',
    feature: 'module.inquiry',
    mode: 'write'
  });
  const data = parseInquiryInput(input);
  return withTenant(workspaceId, userId, async (tx) => {
    const resolved = await validateInquiryReferences(tx, workspaceId, data);
    const reference = resolved.reference ?? (await nextReference(tx, workspaceId, 'inquiry', 'INQ'));
    const inquiry = await tx.inquiry.create({
      data: {
        workspaceId,
        reference,
        buyerId: data.buyerId,
        buyerContactId: data.buyerContactId,
        styleId: resolved.style.id,
        styleNo: resolved.style.styleNo,
        description: data.description,
        categoryId: data.categoryId,
        fabricComposition: data.fabricComposition,
        fabricConstruction: data.fabricConstruction,
        gsm: data.gsm === null ? null : data.gsm.toString(),
        colorsJson: data.colors ? (data.colors as Prisma.InputJsonValue) : Prisma.DbNull,
        sizeRange: data.sizeRange,
        quantity: data.quantity.toString(),
        targetFob: data.targetFob.toString(),
        currency: data.currency,
        targetDeliveryDate: data.targetDeliveryDate,
        sampleRequirements: data.sampleRequirements,
        receivedAt: data.receivedAt,
        quotationDeadline: data.quotationDeadline,
        assignedMerchandiserId: data.assignedMerchandiserId,
        status: 'NEW',
        priority: data.priority,
        buyerInstructions: data.buyerInstructions,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.inquiry_created',
      eventType: 'INQUIRY_CREATED',
      title: 'Inquiry created: ' + inquiry.reference,
      summary: inquiry.styleNo + ' for ' + resolved.buyer.name + ' — quantity ' + inquiry.quantity.toString(),
      inquiryId: inquiry.id,
      entityType: 'INQUIRY',
      entityId: inquiry.id,
      afterData: {
        reference: inquiry.reference,
        buyerId: inquiry.buyerId,
        styleNo: inquiry.styleNo,
        categoryId: inquiry.categoryId,
        quantity: inquiry.quantity.toString(),
        targetFob: inquiry.targetFob?.toString() ?? null,
        currency: inquiry.currency,
        status: inquiry.status
      }
    });
    return { id: inquiry.id, reference: inquiry.reference };
  });
}

export async function updateInquiry(userId: string, workspaceId: string, inquiryId: string, input: InquiryInput): Promise<{ id: string }> {
  requireUuid(inquiryId, 'The inquiry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'inquiry.update',
    feature: 'module.inquiry',
    mode: 'write'
  });
  const data = parseInquiryInput(input);
  return withTenant(workspaceId, userId, async (tx) => {
    const existing = await tx.inquiry.findFirst({ where: { id: inquiryId, workspaceId } });
    if (!existing) throw new NotFoundError('The inquiry could not be found in this workspace.');
    if (existing.status === 'CONFIRMED' || existing.status === 'REJECTED') {
      throw new ConflictError('A confirmed or rejected inquiry cannot be edited.', 'INQUIRY_LOCKED');
    }
    if (existing.status === 'QUOTATION_SUBMITTED' || existing.status === 'NEGOTIATION') {
      throw new ConflictError('An inquiry under quotation negotiation cannot be edited.', 'INQUIRY_LOCKED');
    }
    const resolved = await validateInquiryReferences(tx, workspaceId, data, inquiryId);
    const reference = resolved.reference ?? existing.reference;
    const updated = await tx.inquiry.update({
      where: { id: inquiryId },
      data: {
        reference,
        buyerId: data.buyerId,
        buyerContactId: data.buyerContactId,
        styleId: resolved.style.id,
        styleNo: resolved.style.styleNo,
        description: data.description,
        categoryId: data.categoryId,
        fabricComposition: data.fabricComposition,
        fabricConstruction: data.fabricConstruction,
        gsm: data.gsm === null ? null : data.gsm.toString(),
        colorsJson: data.colors ? (data.colors as Prisma.InputJsonValue) : Prisma.DbNull,
        sizeRange: data.sizeRange,
        quantity: data.quantity.toString(),
        targetFob: data.targetFob.toString(),
        currency: data.currency,
        targetDeliveryDate: data.targetDeliveryDate,
        sampleRequirements: data.sampleRequirements,
        receivedAt: data.receivedAt,
        quotationDeadline: data.quotationDeadline,
        assignedMerchandiserId: data.assignedMerchandiserId,
        priority: data.priority,
        buyerInstructions: data.buyerInstructions
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.inquiry_updated',
      eventType: 'INQUIRY_UPDATED',
      title: 'Inquiry updated: ' + updated.reference,
      inquiryId: updated.id,
      entityType: 'INQUIRY',
      entityId: updated.id,
      beforeData: {
        buyerId: existing.buyerId,
        styleNo: existing.styleNo,
        quantity: existing.quantity.toString(),
        targetFob: existing.targetFob?.toString() ?? null,
        targetDeliveryDate: existing.targetDeliveryDate,
        priority: existing.priority,
        assignedMerchandiserId: existing.assignedMerchandiserId
      },
      afterData: {
        buyerId: updated.buyerId,
        styleNo: updated.styleNo,
        quantity: updated.quantity.toString(),
        targetFob: updated.targetFob?.toString() ?? null,
        targetDeliveryDate: updated.targetDeliveryDate,
        priority: updated.priority,
        assignedMerchandiserId: updated.assignedMerchandiserId
      }
    });
    return { id: updated.id };
  });
}

export async function changeInquiryStatus(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  userId: string | null,
  inquiryId: string,
  to: InquiryStatus,
  reason: string,
  eventType = 'INQUIRY_STATUS_CHANGED'
): Promise<void> {
  const inquiry = await tx.inquiry.findFirst({ where: { id: inquiryId, workspaceId } });
  if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
  const from = inquiry.status as InquiryStatus;
  if (from === to) return;
  assertTransition(from, to, INQUIRY_TRANSITIONS, 'Inquiry');
  await tx.inquiry.update({ where: { id: inquiry.id }, data: { status: to } });
  await logWorkflowEvent(tx, {
    workspaceId,
    actorUserId: userId,
    action: 'workflow.inquiry_status_changed',
    eventType,
    title: 'Inquiry ' + from + ' → ' + to,
    summary: reason,
    inquiryId: inquiry.id,
    entityType: 'INQUIRY',
    entityId: inquiry.id,
    beforeData: { status: from },
    afterData: { status: to, reason }
  });
}

export async function transitionInquiry(
  userId: string,
  workspaceId: string,
  inquiryId: string,
  input: { status: string; note?: string | null }
): Promise<{ id: string; status: InquiryStatus }> {
  requireUuid(inquiryId, 'The inquiry could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'inquiry.update',
    feature: 'module.inquiry',
    mode: 'write'
  });
  const statusRaw = String(input.status ?? '').toUpperCase();
  if (!(INQUIRY_STATUSES as readonly string[]).includes(statusRaw)) {
    throw new ValidationError('Choose a valid inquiry status.', { status: 'Select a valid status.' });
  }
  const to = statusRaw as InquiryStatus;
  const note = (input.note ?? '').trim().slice(0, 500);
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({ where: { id: inquiryId, workspaceId } });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    const from = inquiry.status as InquiryStatus;
    if (from === to) return { id: inquiry.id, status: from };
    if (to === 'CONFIRMED') {
      throw new ConflictError(
        'An inquiry is confirmed only through an accepted quotation or confirmed order.',
        'INVALID_STATUS_TRANSITION'
      );
    }
    if (to === 'QUOTATION_SUBMITTED' || to === 'NEGOTIATION') {
      throw new ConflictError(
        'Quotation and negotiation statuses are set by the quotation workflow, not by manual status edits.',
        'INVALID_STATUS_TRANSITION'
      );
    }
    assertTransition(from, to, MANUAL_TRANSITIONS, 'Inquiry');
    if (to === 'REJECTED' && !access.permissions.has('inquiry.reject')) {
      throw new PermissionError('You do not have permission to reject an inquiry.');
    }
    await changeInquiryStatus(tx, workspaceId, userId, inquiry.id, to, note || 'Manual inquiry status transition');
    return { id: inquiry.id, status: to };
  });
}

// ---------------------------------------------------------------------------
// RFQs
// ---------------------------------------------------------------------------

export type RfqInput = {
  factoryId: string;
  dueAt?: Date | string | null;
  notes?: string | null;
};

const rfqSchema = z.object({
  factoryId: z.string().uuid('Select a factory.'),
  dueAt: optionalDateField,
  notes: optionalText(3000, 'RFQ notes')
});

export async function createRfq(userId: string, workspaceId: string, inquiryId: string, input: RfqInput) {
  requireUuid(inquiryId, 'The inquiry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'rfq.create',
    feature: 'module.inquiry',
    mode: 'write',
    workspaceMode: 'BUYING_HOUSE'
  });
  const parsed = rfqSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({ where: { id: inquiryId, workspaceId } });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    if (inquiry.status === 'CONFIRMED' || inquiry.status === 'REJECTED') {
      throw new ConflictError('Cannot send an RFQ for a closed inquiry.', 'INQUIRY_LOCKED');
    }
    const factory = await tx.factory.findFirst({ where: { id: data.factoryId, workspaceId } });
    if (!factory) {
      throw new ValidationError('Select a factory from this workspace.', { factoryId: 'Factory not found in this workspace.' });
    }
    if (factory.status !== 'ACTIVE') {
      throw new ConflictError('Choose an active factory for this RFQ.', 'CRM_PARENT_ARCHIVED');
    }
    const duplicate = await tx.inquiryRfq.findFirst({
      where: { workspaceId, inquiryId, factoryId: factory.id, status: { in: ['DRAFT', 'SENT'] } },
      select: { id: true }
    });
    if (duplicate) {
      throw new ConflictError('An open RFQ already exists for this factory on this inquiry.', 'RFQ_ALREADY_OPEN');
    }
    const reference = await nextReference(tx, workspaceId, 'rfq', 'RFQ');
    const rfq = await tx.inquiryRfq.create({
      data: {
        workspaceId,
        inquiryId: inquiry.id,
        factoryId: factory.id,
        reference,
        sentAt: new Date(),
        dueAt: data.dueAt,
        status: 'SENT',
        notes: data.notes,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.rfq_created',
      eventType: 'RFQ_SENT',
      title: 'RFQ sent to ' + factory.name,
      summary: reference + ' for inquiry ' + inquiry.reference,
      inquiryId: inquiry.id,
      entityType: 'INQUIRY_RFQ',
      entityId: rfq.id,
      afterData: { reference, factoryId: factory.id, dueAt: rfq.dueAt }
    });
    return { id: rfq.id, reference: rfq.reference };
  });
}

export async function cancelRfq(userId: string, workspaceId: string, rfqId: string) {
  requireUuid(rfqId, 'The RFQ could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'rfq.cancel',
    feature: 'module.inquiry',
    mode: 'write',
    workspaceMode: 'BUYING_HOUSE'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const rfq = await tx.inquiryRfq.findFirst({ where: { id: rfqId, workspaceId } });
    if (!rfq) throw new NotFoundError('The RFQ could not be found in this workspace.');
    if (rfq.status === 'CANCELLED') return { id: rfq.id, status: rfq.status };
    if (rfq.status === 'QUOTED') {
      throw new ConflictError('An RFQ that already received quotations cannot be cancelled.', 'RFQ_ALREADY_QUOTED');
    }
    await tx.inquiryRfq.update({ where: { id: rfq.id }, data: { status: 'CANCELLED' } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.rfq_cancelled',
      eventType: 'RFQ_CANCELLED',
      title: 'RFQ cancelled: ' + rfq.reference,
      inquiryId: rfq.inquiryId,
      entityType: 'INQUIRY_RFQ',
      entityId: rfq.id,
      beforeData: { status: rfq.status },
      afterData: { status: 'CANCELLED' }
    });
    return { id: rfq.id, status: 'CANCELLED' };
  });
}

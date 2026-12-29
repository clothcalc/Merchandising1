import { Prisma } from 'gmms-prisma-sqlite';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  currencyField,
  logWorkflowEvent,
  nextReference,
  optionalCurrencyField,
  optionalDateField,
  optionalNumber,
  requireWorkflowAccess
} from './shared';

export type FactoryQuotationInput = {
  inquiryId: string;
  rfqId?: string | null;
  factoryId: string;
  fobPrice: number | string;
  currency?: string | null;
  moq?: number | string | null;
  leadTimeDays?: number | string | null;
  capacityNotes?: string | null;
  validUntil?: Date | string | null;
  notes?: string | null;
  documentId?: string | null;
};

export type FactoryQuotationRevisionInput = Omit<FactoryQuotationInput, 'inquiryId' | 'rfqId' | 'factoryId'>;

const createSchema = z.object({
  inquiryId: z.string().uuid('Select an inquiry.'),
  rfqId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid RFQ.').nullable()
  ),
  factoryId: z.string().uuid('Select a factory.'),
  fobPrice: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : Number(value)),
    z.number({ required_error: 'Factory FOB price is required.', invalid_type_error: 'Enter a valid FOB price.' }).positive('Factory FOB price must be greater than zero.')
  ),
  currency: optionalCurrencyField,
  moq: optionalNumber('MOQ', { min: 0, max: 999999999999 }),
  leadTimeDays: optionalNumber('Lead time', { min: 0, max: 3650 }),
  capacityNotes: optionalText(3000, 'Capacity notes'),
  validUntil: optionalDateField,
  notes: optionalText(3000, 'Notes'),
  documentId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.string().uuid('Select a valid document.').nullable()
  )
});

const revisionSchema = createSchema.omit({ inquiryId: true, rfqId: true, factoryId: true });

function prepareNumbers<T extends { leadTimeDays?: number | null }>(data: T): T {
  if (data.leadTimeDays !== null && data.leadTimeDays !== undefined && !Number.isInteger(data.leadTimeDays)) {
    throw new ValidationError('Lead time must be a whole number of days.', {
      leadTimeDays: 'Enter a whole number of days.'
    });
  }
  return data;
}

export async function createFactoryQuotation(
  userId: string,
  workspaceId: string,
  input: FactoryQuotationInput
) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'factory_quotation.create',
    feature: 'module.quotation',
    mode: 'write',
    workspaceMode: 'BUYING_HOUSE'
  });
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = prepareNumbers(parsed.data);
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({ where: { id: data.inquiryId, workspaceId } });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    if (inquiry.status === 'CONFIRMED' || inquiry.status === 'REJECTED') {
      throw new ConflictError('Cannot record a factory quotation for a closed inquiry.', 'INQUIRY_LOCKED');
    }
    const factory = await tx.factory.findFirst({ where: { id: data.factoryId, workspaceId } });
    if (!factory) {
      throw new ValidationError('Select a factory from this workspace.', { factoryId: 'Factory not found in this workspace.' });
    }
    if (factory.status !== 'ACTIVE') {
      throw new ConflictError('Choose an active factory.', 'CRM_PARENT_ARCHIVED');
    }
    if (data.rfqId) {
      const rfq = await tx.inquiryRfq.findFirst({ where: { id: data.rfqId, workspaceId, inquiryId: inquiry.id } });
      if (!rfq) {
        throw new ValidationError('Select an RFQ belonging to this inquiry.', { rfqId: 'RFQ not found for this inquiry.' });
      }
      if (rfq.factoryId !== factory.id) {
        throw new ValidationError('The RFQ was sent to a different factory.', { rfqId: 'Choose the matching factory RFQ.' });
      }
      if (rfq.status === 'CANCELLED') {
        throw new ConflictError('Cannot quote against a cancelled RFQ.', 'RFQ_CANCELLED');
      }
    }
    if (data.documentId) {
      const existingDocument = await tx.document.findFirst({
        where: { id: data.documentId, workspaceId },
        select: { id: true }
      });
      if (!existingDocument) {
        throw new ValidationError('Select a document from this workspace.', { documentId: 'Document not found.' });
      }
    }
    const reference = await nextReference(tx, workspaceId, 'factory_quotation', 'FQT');
    const now = new Date();
    const quotation = await tx.factoryQuotation.create({
      data: {
        workspaceId,
        inquiryId: inquiry.id,
        rfqId: data.rfqId,
        factoryId: factory.id,
        reference,
        currentVersionNo: 1,
        createdBy: userId,
        versions: {
          create: {
            workspaceId,
            versionNo: 1,
            fobPrice: data.fobPrice.toString(),
            currency: data.currency ?? inquiry.currency,
            moq: data.moq === null ? null : data.moq.toString(),
            leadTimeDays: data.leadTimeDays,
            capacityNotes: data.capacityNotes,
            validUntil: data.validUntil,
            status: 'RECEIVED',
            notes: data.notes,
            receivedAt: now,
            documentId: data.documentId,
            createdBy: userId
          }
        }
      },
      include: { versions: true }
    });
    if (data.rfqId) {
      await tx.inquiryRfq.update({
        where: { id: data.rfqId },
        data: { status: 'QUOTED' }
      });
    }
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.factory_quotation_created',
      eventType: 'FACTORY_QUOTATION_RECEIVED',
      title: 'Factory quotation received from ' + factory.name,
      summary: reference + ' — FOB ' + data.fobPrice + ' ' + (data.currency ?? inquiry.currency),
      inquiryId: inquiry.id,
      entityType: 'FACTORY_QUOTATION',
      entityId: quotation.id,
      afterData: {
        reference,
        factoryId: factory.id,
        rfqId: data.rfqId,
        versionNo: 1,
        fobPrice: data.fobPrice.toString(),
        currency: data.currency ?? inquiry.currency,
        leadTimeDays: data.leadTimeDays
      }
    });
    return { id: quotation.id, reference: quotation.reference, versionId: quotation.versions[0].id };
  });
}

export async function reviseFactoryQuotation(
  userId: string,
  workspaceId: string,
  factoryQuotationId: string,
  input: FactoryQuotationRevisionInput
) {
  requireUuid(factoryQuotationId, 'The factory quotation could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'factory_quotation.update',
    feature: 'module.quotation',
    mode: 'write',
    workspaceMode: 'BUYING_HOUSE'
  });
  const parsed = revisionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = prepareNumbers(parsed.data);
  return withTenant(workspaceId, userId, async (tx) => {
    const parent = await tx.factoryQuotation.findFirst({
      where: { id: factoryQuotationId, workspaceId },
      include: { versions: { orderBy: { versionNo: 'desc' }, take: 1 }, inquiry: true }
    });
    if (!parent) throw new NotFoundError('The factory quotation could not be found in this workspace.');
    if (parent.inquiry.status === 'CONFIRMED' || parent.inquiry.status === 'REJECTED') {
      throw new ConflictError('Cannot revise a factory quotation for a closed inquiry.', 'INQUIRY_LOCKED');
    }
    if (data.documentId) {
      const existingDocument = await tx.document.findFirst({
        where: { id: data.documentId, workspaceId },
        select: { id: true }
      });
      if (!existingDocument) {
        throw new ValidationError('Select a document from this workspace.', { documentId: 'Document not found.' });
      }
    }
    const nextVersionNo = (parent.versions[0]?.versionNo ?? 0) + 1;
    await tx.factoryQuotationVersion.updateMany({
      where: { workspaceId, factoryQuotationId: parent.id, status: 'RECEIVED' },
      data: { status: 'SUPERSEDED' }
    });
    const version = await tx.factoryQuotationVersion.create({
      data: {
        workspaceId,
        factoryQuotationId: parent.id,
        versionNo: nextVersionNo,
        fobPrice: data.fobPrice.toString(),
        currency: data.currency ?? parent.versions[0]?.currency ?? parent.inquiry.currency,
        moq: data.moq === null ? null : data.moq.toString(),
        leadTimeDays: data.leadTimeDays,
        capacityNotes: data.capacityNotes,
        validUntil: data.validUntil,
        status: 'RECEIVED',
        notes: data.notes,
        receivedAt: new Date(),
        documentId: data.documentId,
        createdBy: userId
      }
    });
    await tx.factoryQuotation.update({
      where: { id: parent.id },
      data: { currentVersionNo: nextVersionNo }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.factory_quotation_revised',
      eventType: 'FACTORY_QUOTATION_REVISED',
      title: 'Factory quotation ' + parent.reference + ' revised to v' + nextVersionNo,
      summary: 'FOB ' + data.fobPrice + ' ' + version.currency,
      inquiryId: parent.inquiryId,
      entityType: 'FACTORY_QUOTATION',
      entityId: parent.id,
      beforeData: parent.versions[0]
        ? { versionNo: parent.versions[0].versionNo, fobPrice: parent.versions[0].fobPrice.toString(), leadTimeDays: parent.versions[0].leadTimeDays }
        : null,
      afterData: { versionNo: nextVersionNo, fobPrice: data.fobPrice.toString(), leadTimeDays: data.leadTimeDays }
    });
    return { id: parent.id, versionId: version.id, versionNo: nextVersionNo };
  });
}

export async function listFactoryQuotations(userId: string, workspaceId: string, inquiryId?: string | null) {
  if (inquiryId) requireUuid(inquiryId, 'The inquiry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'factory_quotation.read',
    feature: 'module.quotation',
    workspaceMode: 'BUYING_HOUSE'
  });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.factoryQuotation.findMany({
      where: { workspaceId, ...(inquiryId ? { inquiryId } : {}) },
      include: {
        factory: { select: { id: true, code: true, name: true, countryCode: true, auditStatus: true, complianceStatus: true } },
        rfq: true,
        versions: { orderBy: { versionNo: 'desc' } }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }]
    })
  );
}

export type FactoryComparisonEntry = {
  factoryQuotationId: string;
  reference: string;
  factory: { id: string; code: string; name: string; countryCode: string | null; auditStatus: string | null; complianceStatus: string | null };
  versionId: string;
  versionNo: number;
  fobPrice: Prisma.Decimal;
  currency: string;
  moq: Prisma.Decimal | null;
  leadTimeDays: number | null;
  validUntil: Date | null;
  capacityNotes: string | null;
  receivedAt: Date | null;
  isLowestPrice: boolean;
  isFastest: boolean;
  priceDifferenceFromLowest: Prisma.Decimal;
  leadTimeDifferenceFromFastest: number | null;
};

export async function compareFactoryQuotations(
  userId: string,
  workspaceId: string,
  inquiryId: string
): Promise<{
  inquiryId: string;
  entries: FactoryComparisonEntry[];
  lowestFob: Prisma.Decimal | null;
  shortestLeadTimeDays: number | null;
}> {
  requireUuid(inquiryId, 'The inquiry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'factory_quotation.read',
    feature: 'module.quotation',
    workspaceMode: 'BUYING_HOUSE'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const inquiry = await tx.inquiry.findFirst({
      where: { id: inquiryId, workspaceId },
      select: { id: true, currency: true }
    });
    if (!inquiry) throw new NotFoundError('The inquiry could not be found in this workspace.');
    const quotations = await tx.factoryQuotation.findMany({
      where: { workspaceId, inquiryId },
      include: {
        factory: { select: { id: true, code: true, name: true, countryCode: true, auditStatus: true, complianceStatus: true } },
        versions: { where: { status: 'RECEIVED' }, orderBy: { versionNo: 'desc' }, take: 1 }
      }
    });
    const candidates = quotations
      .map((quotation) => ({ quotation, version: quotation.versions[0] }))
      .filter((item): item is typeof item & { version: NonNullable<typeof item.version> } => Boolean(item.version));
    if (candidates.length === 0) {
      return { inquiryId, entries: [], lowestFob: null, shortestLeadTimeDays: null };
    }
    let lowest = candidates[0].version.fobPrice;
    let shortest: number | null = null;
    for (const candidate of candidates) {
      if (candidate.version.fobPrice.lessThan(lowest)) lowest = candidate.version.fobPrice;
      if (candidate.version.leadTimeDays !== null) {
        shortest = shortest === null ? candidate.version.leadTimeDays : Math.min(shortest, candidate.version.leadTimeDays);
      }
    }
    const entries: FactoryComparisonEntry[] = candidates
      .map(({ quotation, version }) => ({
        factoryQuotationId: quotation.id,
        reference: quotation.reference,
        factory: quotation.factory,
        versionId: version.id,
        versionNo: version.versionNo,
        fobPrice: version.fobPrice,
        currency: version.currency,
        moq: version.moq,
        leadTimeDays: version.leadTimeDays,
        validUntil: version.validUntil,
        capacityNotes: version.capacityNotes,
        receivedAt: version.receivedAt,
        isLowestPrice: version.fobPrice.equals(lowest),
        isFastest: shortest !== null && version.leadTimeDays !== null && version.leadTimeDays === shortest,
        priceDifferenceFromLowest: version.fobPrice.minus(lowest),
        leadTimeDifferenceFromFastest:
          shortest !== null && version.leadTimeDays !== null ? version.leadTimeDays - shortest : null
      }))
      .sort((a, b) => {
        const price = a.fobPrice.comparedTo(b.fobPrice);
        if (price !== 0) return price;
        const aLead = a.leadTimeDays ?? Number.MAX_SAFE_INTEGER;
        const bLead = b.leadTimeDays ?? Number.MAX_SAFE_INTEGER;
        return aLead - bLead;
      });
    return { inquiryId, entries, lowestFob: lowest, shortestLeadTimeDays: shortest };
  });
}

import { z } from 'zod';
import type { Communication, CommunicationDirection, CommunicationLink, CommunicationType, Prisma } from '@prisma/client';
import { withTenant } from '../prisma';
import { writeAudit } from '../audit';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { requireUuid } from '../team/shared';
import {
  canReadTarget,
  clampPageAfterCount,
  normalizeCrmListInput,
  optionalDate,
  optionalText,
  requireCrmAccess,
  targetReadPermission,
  type CrmListInput,
  type CrmListResult,
  type CrmTargetType
} from './shared';

export type CommunicationTargetInput = { targetType: CrmTargetType; targetId: string };

export type CommunicationInput = {
  type: CommunicationType;
  direction?: CommunicationDirection | null;
  occurredAt: Date | string;
  subject?: string | null;
  summary?: string | null;
  decision?: string | null;
  pendingAction?: string | null;
  nextFollowUpAt?: Date | string | null;
  links: CommunicationTargetInput[];
};

export type CommunicationLinkView = {
  targetType: CrmTargetType;
  targetId: string;
  label: string;
  code: string | null;
};

export type CommunicationView = {
  id: string;
  workspaceId: string;
  type: CommunicationType;
  direction: CommunicationDirection | null;
  occurredAt: Date;
  subject: string | null;
  summary: string | null;
  decision: string | null;
  pendingAction: string | null;
  nextFollowUpAt: Date | null;
  archivedAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  links: CommunicationLinkView[];
};

export type CommunicationListInput = CrmListInput & {
  targetType?: CrmTargetType | null;
  targetId?: string | null;
};

const requiredDate = (label: string) =>
  z.preprocess(
    (value) => {
      if (value instanceof Date) return value;
      if (typeof value === 'string' && value.trim() !== '') return new Date(value);
      return value;
    },
    z.date({
      required_error: label + ' is required.',
      invalid_type_error: 'Enter a valid date and time.'
    })
  );

const communicationInputSchema = z.object({
  type: z.enum(['EMAIL', 'CALL', 'MEETING', 'WHATSAPP', 'OTHER']),
  direction: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.enum(['INBOUND', 'OUTBOUND']).nullable()
  ),
  occurredAt: requiredDate('Date and time'),
  subject: optionalText(240, 'Subject'),
  summary: optionalText(5000, 'Summary'),
  decision: optionalText(5000, 'Decision'),
  pendingAction: optionalText(5000, 'Pending action'),
  nextFollowUpAt: optionalDate,
  links: z
    .array(
      z.object({
        targetType: z.enum(['BUYER', 'FACTORY', 'SUPPLIER']),
        targetId: z.string().trim().uuid('Select a valid linked record.')
      })
    )
    .min(1, 'Link this communication to at least one buyer, factory or supplier.')
    .max(20, 'Link no more than 20 CRM records.')
});

function parseCommunicationInput(input: CommunicationInput): z.infer<typeof communicationInputSchema> {
  const parsed = communicationInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const uniqueLinks = Array.from(
    new Map(parsed.data.links.map((link) => [link.targetType + ':' + link.targetId, link])).values()
  );
  if (uniqueLinks.length === 0) {
    throw new ValidationError('Link this communication to at least one buyer, factory or supplier.', {
      links: 'Select at least one CRM record.'
    });
  }
  return { ...parsed.data, links: uniqueLinks };
}

function targetKey(targetType: string, targetId: string): string {
  return targetType + ':' + targetId;
}

function assertTargetType(value: string): asserts value is CrmTargetType {
  if (value !== 'BUYER' && value !== 'FACTORY' && value !== 'SUPPLIER') {
    throw new ValidationError('Choose a valid CRM record type.');
  }
}

function assertCanReadLink(access: Awaited<ReturnType<typeof requireCrmAccess>>, targetType: CrmTargetType): void {
  if (!access.permissions.has(targetReadPermission(targetType))) {
    throw new PermissionError(
      'You do not have permission to view or link ' + targetType.toLowerCase() + ' records.'
    );
  }
}

type LinkLabel = { label: string; code: string | null };

async function loadVisibleLinkLabels(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  links: Array<Pick<CommunicationLink, 'targetType' | 'targetId'>>,
  access: Awaited<ReturnType<typeof requireCrmAccess>>
): Promise<{ visibleLinks: CommunicationLinkView[] }> {
  const visible = links.filter((link) => canReadTarget(access, link.targetType));
  const labels = new Map<string, LinkLabel>();
  const buyerIds = visible.filter((link) => link.targetType === 'BUYER').map((link) => link.targetId);
  const factoryIds = visible.filter((link) => link.targetType === 'FACTORY').map((link) => link.targetId);
  const supplierIds = visible.filter((link) => link.targetType === 'SUPPLIER').map((link) => link.targetId);
  if (buyerIds.length > 0) {
    const buyers = await tx.buyer.findMany({
      where: { workspaceId, id: { in: buyerIds } },
      select: { id: true, name: true, code: true }
    });
    for (const buyer of buyers) labels.set(targetKey('BUYER', buyer.id), { label: buyer.name, code: buyer.code });
  }
  if (factoryIds.length > 0) {
    const factories = await tx.factory.findMany({
      where: { workspaceId, id: { in: factoryIds } },
      select: { id: true, name: true, code: true }
    });
    for (const factory of factories) labels.set(targetKey('FACTORY', factory.id), { label: factory.name, code: factory.code });
  }
  if (supplierIds.length > 0) {
    const suppliers = await tx.supplier.findMany({
      where: { workspaceId, id: { in: supplierIds } },
      select: { id: true, name: true, code: true }
    });
    for (const supplier of suppliers) labels.set(targetKey('SUPPLIER', supplier.id), { label: supplier.name, code: supplier.code });
  }
  return {
    visibleLinks: visible.map((link) => {
      const label = labels.get(targetKey(link.targetType, link.targetId));
      return {
        targetType: link.targetType,
        targetId: link.targetId,
        label: label?.label ?? 'Unavailable CRM record',
        code: label?.code ?? null
      };
    })
  };
}

async function validateNewLinks(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  links: CommunicationTargetInput[]
): Promise<void> {
  const buyerIds = links.filter((link) => link.targetType === 'BUYER').map((link) => link.targetId);
  const factoryIds = links.filter((link) => link.targetType === 'FACTORY').map((link) => link.targetId);
  const supplierIds = links.filter((link) => link.targetType === 'SUPPLIER').map((link) => link.targetId);
  const archived: string[] = [];
  if (buyerIds.length > 0) {
    const buyers = await tx.buyer.findMany({
      where: { workspaceId, id: { in: buyerIds } },
      select: { id: true, status: true }
    });
    if (buyers.length !== new Set(buyerIds).size) {
      throw new ValidationError('One or more linked buyers could not be found in this workspace.', {
        links: 'Choose buyers from this workspace.'
      });
    }
    archived.push(...buyers.filter((buyer) => buyer.status !== 'ACTIVE').map((buyer) => 'buyer:' + buyer.id));
  }
  if (factoryIds.length > 0) {
    const factories = await tx.factory.findMany({
      where: { workspaceId, id: { in: factoryIds } },
      select: { id: true, status: true }
    });
    if (factories.length !== new Set(factoryIds).size) {
      throw new ValidationError('One or more linked factories could not be found in this workspace.', {
        links: 'Choose factories from this workspace.'
      });
    }
    archived.push(...factories.filter((factory) => factory.status !== 'ACTIVE').map((factory) => 'factory:' + factory.id));
  }
  if (supplierIds.length > 0) {
    const suppliers = await tx.supplier.findMany({
      where: { workspaceId, id: { in: supplierIds } },
      select: { id: true, status: true }
    });
    if (suppliers.length !== new Set(supplierIds).size) {
      throw new ValidationError('One or more linked suppliers could not be found in this workspace.', {
        links: 'Choose suppliers from this workspace.'
      });
    }
    archived.push(...suppliers.filter((supplier) => supplier.status !== 'ACTIVE').map((supplier) => 'supplier:' + supplier.id));
  }
  if (archived.length > 0) {
    throw new ConflictError(
      'One or more linked CRM records are archived. Choose active records.',
      'CRM_TARGET_ARCHIVED',
      { links: 'Linked records must be active.' }
    );
  }
}

function mapCommunication(
  communication: Communication,
  links: CommunicationLinkView[]
): CommunicationView {
  return {
    id: communication.id,
    workspaceId: communication.workspaceId,
    type: communication.type,
    direction: communication.direction,
    occurredAt: communication.occurredAt,
    subject: communication.subject,
    summary: communication.summary,
    decision: communication.decision,
    pendingAction: communication.pendingAction,
    nextFollowUpAt: communication.nextFollowUpAt,
    archivedAt: communication.archivedAt,
    createdBy: communication.createdBy,
    createdAt: communication.createdAt,
    updatedAt: communication.updatedAt,
    links
  };
}

function auditCommunication(
  communication: Communication,
  links: Array<{ targetType: CrmTargetType; targetId: string }>
) {
  return {
    type: communication.type,
    direction: communication.direction,
    occurredAt: communication.occurredAt,
    subject: communication.subject,
    summary: communication.summary,
    decision: communication.decision,
    pendingAction: communication.pendingAction,
    nextFollowUpAt: communication.nextFollowUpAt,
    archivedAt: communication.archivedAt,
    links: links.map((link) => ({ targetType: link.targetType, targetId: link.targetId }))
  };
}

export async function listCommunications(
  userId: string,
  workspaceId: string,
  input?: CommunicationListInput
): Promise<CrmListResult<CommunicationView>> {
  requireUuid(workspaceId);
  const access = await requireCrmAccess(userId, workspaceId, 'communication', 'read', 'read');
  const filters = normalizeCrmListInput(input);
  let targetType: CrmTargetType | null = null;
  let targetId: string | null = null;
  if (input?.targetType || input?.targetId) {
    const rawType = String(input.targetType ?? '');
    assertTargetType(rawType);
    if (!input.targetId) {
      throw new ValidationError('Choose a linked record to filter communications.');
    }
    if (!z.string().uuid().safeParse(input.targetId).success) {
      throw new ValidationError('Choose a valid linked record to filter communications.');
    }
    targetType = rawType;
    targetId = input.targetId;
    assertCanReadLink(access, targetType);
  }
  return withTenant(workspaceId, userId, async (tx) => {
    const where: Prisma.CommunicationWhereInput = {
      workspaceId,
      ...(filters.status === 'ACTIVE' ? { archivedAt: null } : {}),
      ...(filters.status === 'ARCHIVED' ? { archivedAt: { not: null } } : {}),
      ...(filters.search
        ? {
            OR: [
              { subject: { contains: filters.search, mode: 'insensitive' } },
              { summary: { contains: filters.search, mode: 'insensitive' } },
              { decision: { contains: filters.search, mode: 'insensitive' } },
              { pendingAction: { contains: filters.search, mode: 'insensitive' } }
            ]
          }
        : {}),
      ...(targetType && targetId
        ? {
            links: {
              some: { workspaceId, targetType, targetId }
            }
          }
        : {})
    };
    const total = await tx.communication.count({ where });
    const page = clampPageAfterCount(total, filters.page, filters.pageSize);
    const communications = await tx.communication.findMany({
      where,
      include: { links: true },
      orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * filters.pageSize,
      take: filters.pageSize
    });
    const items: CommunicationView[] = [];
    for (const communication of communications) {
      const { visibleLinks } = await loadVisibleLinkLabels(tx, workspaceId, communication.links, access);
      items.push(mapCommunication(communication, visibleLinks));
    }
    return {
      items,
      total,
      page,
      pageSize: filters.pageSize,
      search: filters.search,
      status: filters.status
    };
  });
}

export async function getCommunication(
  userId: string,
  workspaceId: string,
  communicationId: string
): Promise<CommunicationView> {
  requireUuid(workspaceId);
  requireUuid(communicationId, 'The communication could not be found.');
  const access = await requireCrmAccess(userId, workspaceId, 'communication', 'read', 'read');
  return withTenant(workspaceId, userId, async (tx) => {
    const communication = await tx.communication.findFirst({
      where: { id: communicationId, workspaceId },
      include: { links: true }
    });
    if (!communication) throw new NotFoundError('The communication could not be found in this workspace.');
    const { visibleLinks } = await loadVisibleLinkLabels(tx, workspaceId, communication.links, access);
    return mapCommunication(communication, visibleLinks);
  });
}

export async function createCommunication(
  userId: string,
  workspaceId: string,
  input: CommunicationInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  const access = await requireCrmAccess(userId, workspaceId, 'communication', 'create', 'write');
  const data = parseCommunicationInput(input);
  for (const link of data.links) assertCanReadLink(access, link.targetType);
  return withTenant(workspaceId, userId, async (tx) => {
    await validateNewLinks(tx, workspaceId, data.links);
    const communication = await tx.communication.create({
      data: {
        workspaceId,
        type: data.type,
        direction: data.direction,
        occurredAt: data.occurredAt,
        subject: data.subject,
        summary: data.summary,
        decision: data.decision,
        pendingAction: data.pendingAction,
        nextFollowUpAt: data.nextFollowUpAt,
        createdBy: userId
      }
    });
    await tx.communicationLink.createMany({
      data: data.links.map((link) => ({
        workspaceId,
        communicationId: communication.id,
        targetType: link.targetType,
        targetId: link.targetId
      }))
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.communication_created',
      entityType: 'COMMUNICATION',
      entityId: communication.id,
      afterData: auditCommunication(communication, data.links.map((link) => ({
        targetType: link.targetType,
        targetId: link.targetId
      })))
    });
    return { id: communication.id };
  });
}

export async function updateCommunication(
  userId: string,
  workspaceId: string,
  communicationId: string,
  input: CommunicationInput
): Promise<{ id: string }> {
  requireUuid(workspaceId);
  requireUuid(communicationId, 'The communication could not be found.');
  const access = await requireCrmAccess(userId, workspaceId, 'communication', 'update', 'write');
  const data = parseCommunicationInput(input);
  return withTenant(workspaceId, userId, async (tx) => {
    const communication = await tx.communication.findFirst({
      where: { id: communicationId, workspaceId },
      include: { links: true }
    });
    if (!communication) throw new NotFoundError('The communication could not be found in this workspace.');
    if (communication.archivedAt) {
      throw new ConflictError('Restore this communication before editing it.', 'COMMUNICATION_ARCHIVED');
    }
    for (const link of communication.links) {
      if (!access.permissions.has(targetReadPermission(link.targetType))) {
        throw new PermissionError(
          'You cannot edit this communication because it is linked to CRM records you cannot view.'
        );
      }
    }
    for (const link of data.links) assertCanReadLink(access, link.targetType);
    await validateNewLinks(tx, workspaceId, data.links);
    const updated = await tx.communication.update({
      where: { id: communicationId },
      data: {
        type: data.type,
        direction: data.direction,
        occurredAt: data.occurredAt,
        subject: data.subject,
        summary: data.summary,
        decision: data.decision,
        pendingAction: data.pendingAction,
        nextFollowUpAt: data.nextFollowUpAt
      }
    });
    await tx.communicationLink.deleteMany({ where: { workspaceId, communicationId } });
    await tx.communicationLink.createMany({
      data: data.links.map((link) => ({
        workspaceId,
        communicationId,
        targetType: link.targetType,
        targetId: link.targetId
      }))
    });
    const newLinks = data.links.map((link) => ({ targetType: link.targetType, targetId: link.targetId }));
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.communication_updated',
      entityType: 'COMMUNICATION',
      entityId: communicationId,
      beforeData: auditCommunication(communication, communication.links),
      afterData: auditCommunication(updated, newLinks)
    });
    return { id: communicationId };
  });
}

export async function archiveCommunication(
  userId: string,
  workspaceId: string,
  communicationId: string
): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(communicationId, 'The communication could not be found.');
  await requireCrmAccess(userId, workspaceId, 'communication', 'archive', 'write');
  await withTenant(workspaceId, userId, async (tx) => {
    const communication = await tx.communication.findFirst({
      where: { id: communicationId, workspaceId },
      include: { links: true }
    });
    if (!communication) throw new NotFoundError('The communication could not be found in this workspace.');
    if (communication.archivedAt) return;
    const updated = await tx.communication.update({
      where: { id: communicationId },
      data: { archivedAt: new Date() }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.communication_archived',
      entityType: 'COMMUNICATION',
      entityId: communicationId,
      beforeData: auditCommunication(communication, communication.links),
      afterData: auditCommunication(updated, communication.links)
    });
  });
}

export async function restoreCommunication(
  userId: string,
  workspaceId: string,
  communicationId: string
): Promise<void> {
  requireUuid(workspaceId);
  requireUuid(communicationId, 'The communication could not be found.');
  await requireCrmAccess(userId, workspaceId, 'communication', 'archive', 'write');
  await withTenant(workspaceId, userId, async (tx) => {
    const communication = await tx.communication.findFirst({
      where: { id: communicationId, workspaceId },
      include: { links: true }
    });
    if (!communication) throw new NotFoundError('The communication could not be found in this workspace.');
    if (!communication.archivedAt) return;
    const updated = await tx.communication.update({
      where: { id: communicationId },
      data: { archivedAt: null }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'crm.communication_restored',
      entityType: 'COMMUNICATION',
      entityId: communicationId,
      beforeData: auditCommunication(communication, communication.links),
      afterData: auditCommunication(updated, communication.links)
    });
  });
}

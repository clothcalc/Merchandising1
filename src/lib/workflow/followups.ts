import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import { requireWorkflowAccess } from './shared';
import { logWorkflowEvent } from './shared';
import {
  addDaysToDateString,
  dateOnlyString,
  parseDateOnly,
  todayInTimeZone
} from './tna-calc';

export const FOLLOW_UP_CATEGORIES = [
  'GENERAL',
  'TECH_PACK',
  'SAMPLE',
  'LAB_DIP',
  'FABRIC',
  'TRIMS',
  'PRODUCTION',
  'QUALITY',
  'INSPECTION',
  'SHIPMENT',
  'DOCUMENTATION',
  'PAYMENT'
] as const;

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

const occurredAtSchema = z.preprocess(
  (value) => {
    if (value === undefined) return undefined;
    if (value === '' || value === null) return undefined;
    if (value instanceof Date) return value;
    if (typeof value === 'string') {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? value : parsed;
    }
    return value;
  },
  z.date({ invalid_type_error: 'Enter a valid date and time.' }).optional()
);

const optionalUuid = z.preprocess(
  (value) => (value === undefined ? undefined : value === '' || value === null ? null : value),
  z.string().uuid('Select a valid record.').nullable().optional()
);

const followUpSchema = z.object({
  orderId: z.string().uuid('Select an order.'),
  productionOrderId: optionalUuid,
  category: requiredText(60, 'Category').transform((value) => value.toUpperCase()),
  subject: requiredText(200, 'Subject'),
  discussion: requiredText(8000, 'Discussion'),
  personContacted: optionalText(200, 'Person contacted'),
  nextAction: optionalText(4000, 'Next action'),
  nextFollowUpDate: dateOnlySchema,
  responsibleUserId: optionalUuid,
  attachmentDocumentId: optionalUuid,
  occurredAt: occurredAtSchema
});

export type FollowUpEntryInput = {
  orderId: string;
  productionOrderId?: string | null;
  category: string;
  subject: string;
  discussion: string;
  personContacted?: string | null;
  nextAction?: string | null;
  nextFollowUpDate?: string | Date | null;
  responsibleUserId?: string | null;
  attachmentDocumentId?: string | null;
  occurredAt?: string | Date | null;
};

const correctionSchema = z.object({
  productionOrderId: optionalUuid,
  category: requiredText(60, 'Category').optional(),
  subject: requiredText(200, 'Subject').optional(),
  discussion: requiredText(8000, 'Discussion').optional(),
  personContacted: optionalText(200, 'Person contacted'),
  nextAction: optionalText(4000, 'Next action'),
  nextFollowUpDate: dateOnlySchema,
  responsibleUserId: optionalUuid,
  attachmentDocumentId: optionalUuid,
  occurredAt: occurredAtSchema,
  correctionReason: optionalText(1000, 'Correction reason')
});

export type FollowUpEntryCorrectionInput = {
  productionOrderId?: string | null;
  category?: string;
  subject?: string;
  discussion?: string;
  personContacted?: string | null;
  nextAction?: string | null;
  nextFollowUpDate?: string | Date | null;
  responsibleUserId?: string | null;
  attachmentDocumentId?: string | null;
  occurredAt?: string | Date | null;
  correctionReason?: string | null;
};

type Tx = Prisma.TransactionClient;

async function assertValidReferences(
  tx: Tx,
  workspaceId: string,
  data: {
    orderId: string;
    productionOrderId?: string | null;
    responsibleUserId?: string | null;
    attachmentDocumentId?: string | null;
  }
): Promise<{ order: { id: string; sourceInquiryId: string | null; assignedMerchandiserId: string }; productionOrderId: string | null; responsibleUserId: string | null }> {
  const order = await tx.order.findFirst({
    where: { id: data.orderId, workspaceId },
    select: { id: true, sourceInquiryId: true, assignedMerchandiserId: true }
  });
  if (!order) throw new NotFoundError('The order could not be found in this workspace.');
  let productionOrderId: string | null = data.productionOrderId ?? null;
  let productionAssigned: string | null = null;
  if (productionOrderId) {
    const production = await tx.productionOrder.findFirst({
      where: { id: productionOrderId, workspaceId, orderId: order.id },
      select: { id: true, assignedMerchandiserId: true }
    });
    if (!production) {
      throw new ValidationError('Select a production order belonging to this order.', {
        productionOrderId: 'Production order not found for this order.'
      });
    }
    productionOrderId = production.id;
    productionAssigned = production.assignedMerchandiserId;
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
  const responsibleUserId = data.responsibleUserId ?? productionAssigned ?? order.assignedMerchandiserId ?? null;
  return { order, productionOrderId, responsibleUserId };
}

export async function createFollowUpEntry(
  userId: string,
  workspaceId: string,
  input: FollowUpEntryInput
) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'followup.create',
    feature: 'module.tna',
    mode: 'write'
  });
  const parsed = followUpSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;

  return withTenant(workspaceId, userId, async (tx) => {
    const refs = await assertValidReferences(tx, workspaceId, data);
    const nextFollowUpDate = data.nextFollowUpDate ? parseDateOnly(data.nextFollowUpDate) : null;
    const occurredAt = data.occurredAt ?? new Date();
    const entry = await tx.followUpEntry.create({
      data: {
        workspaceId,
        orderId: data.orderId,
        productionOrderId: refs.productionOrderId,
        category: data.category,
        subject: data.subject,
        discussion: data.discussion,
        personContacted: data.personContacted ?? null,
        nextAction: data.nextAction ?? null,
        nextFollowUpDate,
        responsibleUserId: refs.responsibleUserId,
        attachmentDocumentId: data.attachmentDocumentId ?? null,
        occurredAt,
        createdBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.follow_up_created',
      eventType: 'FOLLOW_UP_LOGGED',
      title: 'Follow-up: ' + entry.subject,
      summary:
        entry.category +
        (entry.personContacted ? ' with ' + entry.personContacted : '') +
        (nextFollowUpDate ? ' - next follow-up ' + dateOnlyString(nextFollowUpDate) : '') +
        (entry.nextAction ? ' - ' + entry.nextAction : ''),
      inquiryId: refs.order.sourceInquiryId,
      orderId: data.orderId,
      productionOrderId: refs.productionOrderId,
      entityType: 'FOLLOW_UP_ENTRY',
      entityId: entry.id,
      afterData: {
        followUpId: entry.id,
        category: entry.category,
        subject: entry.subject,
        nextFollowUpDate: dateOnlyString(nextFollowUpDate),
        responsibleUserId: entry.responsibleUserId
      }
    });
    return entry;
  });
}

export async function correctFollowUpEntry(
  userId: string,
  workspaceId: string,
  entryId: string,
  input: FollowUpEntryCorrectionInput
) {
  requireUuid(entryId, 'The follow-up entry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'followup.correct',
    feature: 'module.tna',
    mode: 'write'
  });
  const parsed = correctionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;

  return withTenant(workspaceId, userId, async (tx) => {
    const original = await tx.followUpEntry.findFirst({ where: { id: entryId, workspaceId } });
    if (!original) throw new NotFoundError('The follow-up entry could not be found in this workspace.');
    const superseding = await tx.followUpEntry.findFirst({
      where: { workspaceId, supersedesId: original.id },
      select: { id: true }
    });
    if (superseding) {
      throw new ConflictError(
        'This follow-up has already been corrected. Correct the latest version instead.',
        'FOLLOW_UP_NOT_CURRENT'
      );
    }
    const merged = followUpSchema.safeParse({
      orderId: original.orderId,
      productionOrderId: data.productionOrderId === undefined ? original.productionOrderId : data.productionOrderId,
      category: data.category ?? original.category,
      subject: data.subject ?? original.subject,
      discussion: data.discussion ?? original.discussion,
      personContacted: data.personContacted === undefined ? original.personContacted : data.personContacted,
      nextAction: data.nextAction === undefined ? original.nextAction : data.nextAction,
      nextFollowUpDate:
        data.nextFollowUpDate === undefined ? dateOnlyString(original.nextFollowUpDate) : data.nextFollowUpDate,
      responsibleUserId:
        data.responsibleUserId === undefined ? original.responsibleUserId : data.responsibleUserId,
      attachmentDocumentId:
        data.attachmentDocumentId === undefined ? original.attachmentDocumentId : data.attachmentDocumentId,
      occurredAt: data.occurredAt === undefined ? original.occurredAt : data.occurredAt
    });
    if (!merged.success) {
      throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(merged.error));
    }
    const mergedData = merged.data;
    const refs = await assertValidReferences(tx, workspaceId, {
      orderId: original.orderId,
      productionOrderId: mergedData.productionOrderId,
      responsibleUserId: mergedData.responsibleUserId,
      attachmentDocumentId: mergedData.attachmentDocumentId
    });
    const nextFollowUpDate = mergedData.nextFollowUpDate ? parseDateOnly(mergedData.nextFollowUpDate) : null;
    const occurredAt = mergedData.occurredAt ?? original.occurredAt;
    const correction = await tx.followUpEntry.create({
      data: {
        workspaceId,
        orderId: original.orderId,
        productionOrderId: refs.productionOrderId,
        category: mergedData.category,
        subject: mergedData.subject,
        discussion: mergedData.discussion,
        personContacted: mergedData.personContacted ?? null,
        nextAction: mergedData.nextAction ?? null,
        nextFollowUpDate,
        responsibleUserId: refs.responsibleUserId,
        attachmentDocumentId: mergedData.attachmentDocumentId ?? null,
        occurredAt,
        createdBy: userId,
        supersedesId: original.id
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.follow_up_corrected',
      eventType: 'FOLLOW_UP_CORRECTED',
      title: 'Follow-up corrected: ' + correction.subject,
      summary:
        'Replaced entry ' + original.id.slice(0, 8) +
        (data.correctionReason ? ' - ' + data.correctionReason : ''),
      inquiryId: refs.order.sourceInquiryId,
      orderId: original.orderId,
      productionOrderId: refs.productionOrderId,
      entityType: 'FOLLOW_UP_ENTRY',
      entityId: correction.id,
      beforeData: {
        followUpId: original.id,
        category: original.category,
        subject: original.subject,
        discussion: original.discussion,
        nextFollowUpDate: dateOnlyString(original.nextFollowUpDate),
        responsibleUserId: original.responsibleUserId
      },
      afterData: {
        followUpId: correction.id,
        supersedesId: original.id,
        category: correction.category,
        subject: correction.subject,
        discussion: correction.discussion,
        nextFollowUpDate: dateOnlyString(nextFollowUpDate),
        responsibleUserId: correction.responsibleUserId,
        correctionReason: data.correctionReason ?? null
      }
    });
    return { ...correction, supersedesId: original.id, previous: original };
  });
}

export type FollowUpFilters = {
  orderId?: string | null;
  productionOrderId?: string | null;
  category?: string | null;
  responsibleUserId?: string | null;
  currentOnly?: boolean;
  search?: string | null;
  limit?: number;
};

async function decorateEntries(
  workspaceId: string,
  entries: Array<Prisma.FollowUpEntryGetPayload<{
    include: {
      order: { select: { id: true; orderNo: true; buyer: { select: { id: true; name: true } } } };
      productionOrder: { select: { id: true; productionOrderNo: true; factory: { select: { id: true; name: true } } } };
    };
  }>>,
  tx: Tx
) {
  const ids = entries.map((entry) => entry.id);
  if (ids.length === 0) return [];
  const supersessions = await tx.followUpEntry.findMany({
    where: { workspaceId, supersedesId: { in: ids } },
    select: { id: true, supersedesId: true }
  });
  const supersededBy = new Map(supersessions.map((row) => [row.supersedesId as string, row.id]));
  const memberIds = Array.from(
    new Set(
      entries
        .flatMap((entry) => [entry.responsibleUserId, entry.createdBy])
        .filter((value): value is string => Boolean(value))
    )
  );
  const users = memberIds.length
    ? await tx.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, name: true, email: true } })
    : [];
  const userMap = new Map(users.map((user) => [user.id, user.name]));
  return entries.map((entry) => ({
    ...entry,
    supersededById: supersededBy.get(entry.id) ?? null,
    isCurrent: !supersededBy.has(entry.id),
    responsibleName: entry.responsibleUserId ? userMap.get(entry.responsibleUserId) ?? null : null,
    createdByName: entry.createdBy ? userMap.get(entry.createdBy) ?? null : null,
    nextFollowUpDateString: dateOnlyString(entry.nextFollowUpDate)
  }));
}

export async function listFollowUpEntries(
  userId: string,
  workspaceId: string,
  filters: FollowUpFilters = {}
) {
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  if (filters.productionOrderId) requireUuid(filters.productionOrderId, 'The production order could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'followup.read', feature: 'module.tna' });
  return withTenant(workspaceId, userId, async (tx) => {
    const entries = await tx.followUpEntry.findMany({
      where: {
        workspaceId,
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(filters.productionOrderId ? { productionOrderId: filters.productionOrderId } : {}),
        ...(filters.category ? { category: filters.category.toUpperCase() } : {}),
        ...(filters.responsibleUserId ? { responsibleUserId: filters.responsibleUserId } : {}),
        ...(filters.search
          ? {
              OR: [
                { subject: { contains: filters.search, mode: 'insensitive' as const } },
                { discussion: { contains: filters.search, mode: 'insensitive' as const } },
                { personContacted: { contains: filters.search, mode: 'insensitive' as const } }
              ]
            }
          : {})
      },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: {
          select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } }
        }
      },
      orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(filters.limit ?? 200, 1), 500)
    });
    const decorated = await decorateEntries(workspaceId, entries, tx);
    return filters.currentOnly ? decorated.filter((entry) => entry.isCurrent) : decorated;
  });
}

export async function getFollowUpEntry(userId: string, workspaceId: string, entryId: string) {
  requireUuid(entryId, 'The follow-up entry could not be found.');
  await requireWorkflowAccess(userId, workspaceId, { permission: 'followup.read', feature: 'module.tna' });
  return withTenant(workspaceId, userId, async (tx) => {
    const requested = await tx.followUpEntry.findFirst({ where: { id: entryId, workspaceId } });
    if (!requested) throw new NotFoundError('The follow-up entry could not be found in this workspace.');
    type EntryWithRelations = Prisma.FollowUpEntryGetPayload<{
      include: {
        order: { select: { id: true; orderNo: true; buyer: { select: { id: true; name: true } } } };
        productionOrder: { select: { id: true; productionOrderNo: true; factory: { select: { id: true; name: true } } } };
      };
    }>;
    const entries: EntryWithRelations[] = await tx.followUpEntry.findMany({
      where: { workspaceId, orderId: requested.orderId },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: {
          select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } }
        }
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    });
    const byId = new Map(entries.map((row) => [row.id, row]));
    const childBySupersedes = new Map<string, EntryWithRelations>();
    for (const row of entries) {
      if (row.supersedesId) childBySupersedes.set(row.supersedesId, row);
    }
    const requestedRow = byId.get(requested.id);
    if (!requestedRow) throw new NotFoundError('The follow-up entry could not be found in this workspace.');
    let root: EntryWithRelations = requestedRow;
    const guard = new Set<string>();
    while (root.supersedesId && byId.has(root.supersedesId) && !guard.has(root.id)) {
      guard.add(root.id);
      root = byId.get(root.supersedesId) as EntryWithRelations;
    }
    const chain: EntryWithRelations[] = [root];
    const forwardGuard = new Set<string>([root.id]);
    let cursor = root;
    while (childBySupersedes.has(cursor.id)) {
      const next = childBySupersedes.get(cursor.id) as EntryWithRelations;
      if (forwardGuard.has(next.id)) break;
      forwardGuard.add(next.id);
      chain.push(next);
      cursor = next;
    }
    const chainIds = new Set(chain.map((row) => row.id));
    const unrelatedCount = entries.filter((row) => !chainIds.has(row.id)).length;
    const decoratedHistory = await decorateEntries(workspaceId, chain, tx);
    const current = decoratedHistory[decoratedHistory.length - 1];
    return {
      ...current,
      history: decoratedHistory,
      otherOrderEntryCount: unrelatedCount
    };
  });
}

export async function getFollowUpWorklist(
  userId: string,
  workspaceId: string,
  options: { daysAhead?: number } = {}
) {
  const access = await requireWorkflowAccess(userId, workspaceId, { permission: 'followup.read', feature: 'module.tna' });
  const today = todayInTimeZone(access.workspace.timezone);
  const daysAhead = Math.min(Math.max(options.daysAhead ?? 7, 0), 60);
  const horizon = addDaysToDateString(today, daysAhead);
  const result = await withTenant(workspaceId, userId, async (tx) => {
    const replaced = await tx.followUpEntry.findMany({
      where: { workspaceId, supersedesId: { not: null } },
      select: { supersedesId: true }
    });
    const replacedIds = new Set(replaced.map((row) => row.supersedesId as string));
    const entries = await tx.followUpEntry.findMany({
      where: { workspaceId, nextFollowUpDate: { not: null } },
      include: {
        order: { select: { id: true, orderNo: true, buyer: { select: { id: true, name: true } } } },
        productionOrder: {
          select: { id: true, productionOrderNo: true, factory: { select: { id: true, name: true } } }
        }
      },
      orderBy: [{ nextFollowUpDate: 'asc' }, { occurredAt: 'desc' }]
    });
    const current = entries.filter((entry) => !replacedIds.has(entry.id));
    return decorateEntries(workspaceId, current, tx);
  });
  const items = result
    .filter((entry) => entry.nextFollowUpDateString !== null)
    .map((entry) => {
      const date = entry.nextFollowUpDateString as string;
      const status = date < today ? 'OVERDUE' : date === today ? 'DUE_TODAY' : date <= horizon ? 'UPCOMING' : 'LATER';
      return { ...entry, status, daysUntil: diffDays(today, date) };
    })
    .filter((entry) => entry.status !== 'LATER');
  const summary = {
    overdue: items.filter((item) => item.status === 'OVERDUE').length,
    dueToday: items.filter((item) => item.status === 'DUE_TODAY').length,
    upcoming: items.filter((item) => item.status === 'UPCOMING').length,
    assignedToMe: items.filter((item) => item.responsibleUserId === userId).length,
    total: items.length
  };
  return { today, horizon, items, summary };
}

function diffDays(from: string, to: string): number {
  const fromMs = Date.parse(from + 'T00:00:00.000Z');
  const toMs = Date.parse(to + 'T00:00:00.000Z');
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
}

export async function getFollowUpNotificationCandidates(
  tx: Tx,
  workspaceId: string,
  today: string
) {
  const replaced = await tx.followUpEntry.findMany({
    where: { workspaceId, supersedesId: { not: null } },
    select: { supersedesId: true }
  });
  const replacedIds = new Set(replaced.map((row) => row.supersedesId as string));
  const entries = await tx.followUpEntry.findMany({
    where: { workspaceId, nextFollowUpDate: { not: null } },
    include: {
      order: { select: { id: true, orderNo: true, sourceInquiryId: true, assignedMerchandiserId: true } },
      productionOrder: { select: { id: true, productionOrderNo: true, assignedMerchandiserId: true } }
    }
  });
  return entries
    .filter((entry) => !replacedIds.has(entry.id))
    .map((entry) => {
      const date = dateOnlyString(entry.nextFollowUpDate);
      return {
        entry,
        dueDate: date,
        daysUntil: date ? diffDays(today, date) : null,
        orderId: entry.orderId,
        productionOrderId: entry.productionOrderId,
        orderNo: entry.order.orderNo,
        productionOrderNo: entry.productionOrder?.productionOrderNo ?? null,
        responsibleUserId:
          entry.responsibleUserId ??
          entry.productionOrder?.assignedMerchandiserId ??
          entry.order.assignedMerchandiserId ??
          entry.createdBy ??
          null,
        sourceInquiryId: entry.order.sourceInquiryId
      };
    });
}

export async function listFollowUpTargetOptions(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, { permission: 'followup.read', feature: 'module.tna' });
  const orders = await withTenant(workspaceId, userId, (tx) =>
    tx.order.findMany({
      where: { workspaceId, status: { notIn: ['CANCELLED'] } },
      select: {
        id: true,
        orderNo: true,
        status: true,
        buyer: { select: { name: true } },
        assignedMerchandiserId: true,
        productionOrders: {
          select: { id: true, productionOrderNo: true, assignedMerchandiserId: true },
          orderBy: { createdAt: 'asc' }
        }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 300
    })
  );
  const memberMap = await getWorkspaceMemberNames(userId, workspaceId);
  return orders.map((order) => ({
    ...order,
    buyerName: order.buyer.name,
    assignedMerchandiserName: memberMap.get(order.assignedMerchandiserId) ?? null,
    productionOrders: order.productionOrders.map((production) => ({
      ...production,
      assignedMerchandiserName: production.assignedMerchandiserId
        ? memberMap.get(production.assignedMerchandiserId) ?? null
        : null
    }))
  }));
}

async function getWorkspaceMemberNames(userId: string, workspaceId: string): Promise<Map<string, string>> {
  const users = await withTenant(workspaceId, userId, (tx) =>
    tx.workspaceMembership.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      select: { user: { select: { id: true, name: true } } }
    })
  );
  return new Map(users.map((row) => [row.user.id, row.user.name]));
}

import type { Prisma } from '@prisma/client';
import { writeAudit } from '../audit';
import { getSystemPrisma, withTenant } from '../prisma';
import { hmacSha256Hex, safeEqual } from './signature';

/**
 * Inbound email association.
 *
 * Outbound mail sets Reply-To to `reply+<workspaceId>@<INBOUND_EMAIL_DOMAIN>`
 * when configured; the provider posts replies to the webhook route. The route
 * verifies the shared secret or HMAC-SHA256 signature over the raw body, routes
 * the message to its workspace by address, matches the sender against active
 * buyer/factory/supplier contacts (and an order number in the subject/body),
 * then records an INBOUND EMAIL communication linked to those CRM records.
 */

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const ORDER_NO_PATTERN = /\bORD-\d{4}-\d{4,}\b/i;
const MAX_SUBJECT = 240;
const MAX_SUMMARY = 5000;

export type InboundEmailPayload = {
  from?: string;
  to?: string | string[];
  subject?: string;
  text?: string;
  html?: string;
  messageId?: string;
  receivedAt?: string;
};

export type InboundEmailOutcome = {
  httpStatus: number;
  body: Record<string, unknown>;
};

type InboundLink = { targetType: 'BUYER' | 'FACTORY' | 'SUPPLIER'; targetId: string };

export function verifyInboundRequest(
  rawBody: string,
  headers: Headers,
  secret: string | undefined
): { ok: boolean; reason?: string } {
  if (!secret || secret.trim().length < 16) {
    return { ok: false, reason: 'Inbound email secret is not configured.' };
  }
  const direct = headers.get('x-inbound-secret');
  if (direct && safeEqual(direct, secret)) return { ok: true };
  const signature = headers.get('x-inbound-signature');
  if (signature) {
    const expected = hmacSha256Hex(secret, rawBody);
    const provided = signature.replace(/^sha256=/i, '').trim().toLowerCase();
    if (safeEqual(provided, expected)) return { ok: true };
  }
  return { ok: false, reason: 'Invalid inbound email signature.' };
}

function addressList(to: InboundEmailPayload['to']): string[] {
  if (!to) return [];
  const raw = Array.isArray(to) ? to : to.split(',');
  return raw
    .map((entry) => {
      const match = String(entry).match(/<([^>]+)>/);
      return (match ? match[1] : String(entry)).trim().toLowerCase();
    })
    .filter(Boolean);
}

function extractWorkspaceId(addresses: string[]): string | null {
  for (const address of addresses) {
    const match = address.match(/^reply\+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})@/i);
    if (match) return match[1];
  }
  return null;
}

function parseOccurredAt(value: string | undefined, now: Date): Date {
  if (!value) return now;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return now;
  // Never let an inbound payload place a communication in the far future.
  if (parsed.getTime() > now.getTime() + 24 * 60 * 60 * 1000) return now;
  return parsed;
}

export function extractInboundWorkspaceId(to: InboundEmailPayload['to']): string | null {
  return extractWorkspaceId(addressList(to));
}

export async function processInboundEmail(
  rawBody: string,
  headers: Headers,
  options: { now?: Date; secret?: string } = {}
): Promise<InboundEmailOutcome> {
  const now = options.now ?? new Date();
  const secret = options.secret ?? process.env.INBOUND_EMAIL_SECRET;
  if (!secret || secret.trim().length < 16) {
    return { httpStatus: 503, body: { error: { code: 'INBOUND_NOT_CONFIGURED', message: 'Inbound email is not configured.' } } };
  }
  const verification = verifyInboundRequest(rawBody, headers, secret);
  if (!verification.ok) {
    return { httpStatus: 401, body: { error: { code: 'INVALID_SIGNATURE', message: verification.reason ?? 'Invalid signature.' } } };
  }

  let payload: InboundEmailPayload;
  try {
    payload = JSON.parse(rawBody) as InboundEmailPayload;
  } catch {
    return { httpStatus: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'Provide a JSON email payload.' } } };
  }
  if (!payload || typeof payload !== 'object') {
    return { httpStatus: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'Provide a JSON email payload.' } } };
  }

  const fromAddresses = addressList(payload.from);
  const from = fromAddresses[0] ?? '';
  if (!EMAIL_PATTERN.test(from)) {
    return { httpStatus: 422, body: { error: { code: 'VALIDATION_ERROR', message: 'A valid sender address is required.' } } };
  }
  const toAddresses = addressList(payload.to);
  const workspaceId = extractWorkspaceId(toAddresses);
  if (!workspaceId) {
    return { httpStatus: 202, body: { status: 'IGNORED', reason: 'No workspace reply address found in recipients.' } };
  }
  const subject = typeof payload.subject === 'string' ? payload.subject.trim().slice(0, MAX_SUBJECT) : '';
  const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, MAX_SUMMARY) : '';
  if (!subject && !text) {
    return { httpStatus: 422, body: { error: { code: 'VALIDATION_ERROR', message: 'An inbound email needs a subject or body.' } } };
  }

  const system = getSystemPrisma();
  const workspace = await system.workspace.findUnique({ where: { id: workspaceId }, select: { id: true, status: true } });
  if (!workspace || workspace.status !== 'ACTIVE') {
    return { httpStatus: 202, body: { status: 'IGNORED', reason: 'Workspace is not available.' } };
  }
  const actor = await system.workspaceMembership.findFirst({
    where: { workspaceId, status: 'ACTIVE', user: { isActive: true } },
    orderBy: { createdAt: 'asc' },
    select: { userId: true }
  });
  if (!actor) {
    return { httpStatus: 202, body: { status: 'IGNORED', reason: 'No active workspace member is available for tenant context.' } };
  }

  const occurredAt = parseOccurredAt(payload.receivedAt, now);
  const orderMatch = (subject + '\n' + text).match(ORDER_NO_PATTERN);

  const created = await withTenant(workspaceId, actor.userId, async (tx) => {
    const links: InboundLink[] = [];
    const pushLink = (targetType: InboundLink['targetType'], targetId: string) => {
      if (!links.some((link) => link.targetType === targetType && link.targetId === targetId)) {
        links.push({ targetType, targetId });
      }
    };

    const buyerContact = await tx.buyerContact.findFirst({
      where: { workspaceId, isActive: true, email: { equals: from, mode: 'insensitive' } },
      select: { buyerId: true }
    });
    if (buyerContact) pushLink('BUYER', buyerContact.buyerId);
    const factoryContact = await tx.factoryContact.findFirst({
      where: { workspaceId, isActive: true, email: { equals: from, mode: 'insensitive' } },
      select: { factoryId: true }
    });
    if (factoryContact) pushLink('FACTORY', factoryContact.factoryId);
    const supplierContact = await tx.supplierContact.findFirst({
      where: { workspaceId, isActive: true, email: { equals: from, mode: 'insensitive' } },
      select: { supplierId: true }
    });
    if (supplierContact) pushLink('SUPPLIER', supplierContact.supplierId);

    let matchedOrderId: string | null = null;
    if (orderMatch) {
      const order = await tx.order.findFirst({
        where: { workspaceId, orderNo: orderMatch[0].toUpperCase() },
        select: { id: true, buyerId: true, productionOrders: { select: { factoryId: true }, take: 1 } }
      });
      if (order) {
        matchedOrderId = order.id;
        pushLink('BUYER', order.buyerId);
        const factoryId = order.productionOrders[0]?.factoryId;
        if (factoryId) pushLink('FACTORY', factoryId);
      }
    }

    if (links.length === 0) return null;

    const communication = await tx.communication.create({
      data: {
        workspaceId,
        type: 'EMAIL',
        direction: 'INBOUND',
        occurredAt,
        subject: subject || '(no subject)',
        summary: text || null,
        createdBy: null,
        links: {
          createMany: {
            data: links.map((link) => ({ workspaceId, targetType: link.targetType, targetId: link.targetId }))
          }
        }
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorType: 'SYSTEM',
      action: 'communication.inbound_email_recorded',
      entityType: 'COMMUNICATION',
      entityId: communication.id,
      afterData: {
        from,
        to: toAddresses.slice(0, 10),
        subject: communication.subject,
        orderId: matchedOrderId,
        links,
        messageId: typeof payload.messageId === 'string' ? payload.messageId.slice(0, 200) : null
      } as Prisma.InputJsonValue
    });
    return { communicationId: communication.id, links, matchedOrderId };
  });

  if (!created) {
    return { httpStatus: 202, body: { status: 'IGNORED', reason: 'No matching CRM contact or order.' } };
  }
  return {
    httpStatus: 201,
    body: {
      status: 'CREATED',
      workspaceId,
      communicationId: created.communicationId,
      orderId: created.matchedOrderId,
      links: created.links
    }
  };
}

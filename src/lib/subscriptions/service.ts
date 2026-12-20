import { withTenant } from '../prisma';
import { requireWorkspaceAccess } from '../auth/access';
import { addSeats, lockSubscription, revokeAvailableSeats } from './seats';
import { writeAudit } from '../audit';
import { AppError, ConflictError, PermissionError, ValidationError } from '../errors';

export async function adjustSeatQuantity(
  userId: string,
  workspaceId: string,
  quantity: number,
  reason?: string | null
): Promise<{ seatQuantity: number; changed: boolean }> {
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'license.manage',
    feature: 'module.team',
    mode: 'write'
  });
  if (access.workspace.type !== 'COMPANY') {
    throw new PermissionError('Seat management is available only in company workspaces.');
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
    throw new ValidationError('Enter a valid whole number of seats.', {
      quantity: 'Enter a whole number between 1 and 10,000.'
    });
  }

  return withTenant(workspaceId, userId, async (tx) => {
    const currentSubscription = await tx.subscription.findFirst({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      select: { id: true }
    });
    if (!currentSubscription) {
      throw new AppError('SUBSCRIPTION_NOT_FOUND', 'The workspace subscription could not be found.', { httpStatus: 404 });
    }
    await lockSubscription(tx, currentSubscription.id, workspaceId);
    const subscription = await tx.subscription.findUnique({
      where: { id: currentSubscription.id },
      include: { planVersion: true }
    });
    if (!subscription) {
      throw new AppError('SUBSCRIPTION_NOT_FOUND', 'The workspace subscription could not be found.', { httpStatus: 404 });
    }
    const planVersion = subscription.planVersion;
    const minimum = Math.max(planVersion.minSeats, 1);
    const maximum = planVersion.maxSeats;
    if (quantity < minimum) {
      throw new ValidationError(
        'This plan requires at least ' + minimum + ' seat' + (minimum === 1 ? '' : 's') + '.',
        { quantity: 'Minimum for this plan: ' + minimum + '.' }
      );
    }
    if (maximum !== null && quantity > maximum) {
      throw new ValidationError(
        'This plan allows at most ' + maximum + ' seat' + (maximum === 1 ? '' : 's') + '.',
        { quantity: 'Maximum for this plan: ' + maximum + '.' }
      );
    }

    const grouped = await tx.licenseSeat.groupBy({
      by: ['status'],
      where: { workspaceId, subscriptionId: subscription.id },
      _count: { id: true }
    });
    let occupied = 0;
    for (const row of grouped) {
      if (row.status === 'ASSIGNED' || row.status === 'RESERVED') occupied += row._count.id;
    }
    if (quantity < occupied) {
      throw new ConflictError(
        'The seat quantity cannot be set to ' + quantity + ' because ' + occupied + ' seats are assigned to active members or reserved for pending invitations. Release a seat first.',
        'SEAT_REDUCTION_BLOCKED'
      );
    }

    const previousQuantity = subscription.seatQuantity;
    if (quantity === previousQuantity) {
      return { seatQuantity: quantity, changed: false };
    }

    const delta = quantity - previousQuantity;
    if (delta > 0) {
      await addSeats(tx, subscription.id, workspaceId, delta);
    } else {
      await revokeAvailableSeats(tx, subscription.id, workspaceId, Math.abs(delta));
    }
    await tx.subscription.update({
      where: { id: subscription.id },
      data: { seatQuantity: quantity }
    });
    const now = new Date();
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        workspaceId,
        eventType: 'SEAT_QUANTITY_CHANGED',
        toStatus: subscription.status,
        effectiveAt: now,
        actorUserId: userId,
        reason: reason && reason.trim().length > 0 ? reason.trim().slice(0, 500) : 'Seat quantity updated by a workspace administrator',
        metadata: { fromQuantity: previousQuantity, toQuantity: quantity, delta }
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'subscription.seats_changed',
      entityType: 'SUBSCRIPTION',
      entityId: subscription.id,
      beforeData: { seatQuantity: previousQuantity },
      afterData: { seatQuantity: quantity, delta }
    });
    return { seatQuantity: quantity, changed: true };
  });
}

export type BillingOverview = {
  subscriptionEvents: Array<{
    id: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    effectiveAt: Date | null;
    reason: string | null;
    createdAt: Date;
    metadata: unknown;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    status: string;
    currency: string;
    total: string;
    amountDue: string;
    issuedAt: Date | null;
    dueAt: Date | null;
    createdAt: Date;
  }>;
  billingAccount: {
    id: string;
    legalName: string;
    billingEmail: string;
    countryCode: string | null;
    currency: string;
    addressLine1: string | null;
    city: string | null;
    stateRegion: string | null;
    postalCode: string | null;
    taxId: string | null;
  } | null;
};

export async function getBillingOverview(
  userId: string,
  workspaceId: string
): Promise<BillingOverview> {
  await requireWorkspaceAccess(userId, workspaceId, { permission: 'subscription.read', mode: 'read' });
  return withTenant(workspaceId, userId, async (tx) => {
    const [subscriptionEvents, invoices, billingAccount] = await Promise.all([
      tx.subscriptionEvent.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 25
      }),
      tx.invoice.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 25
      }),
      tx.billingAccount.findUnique({ where: { workspaceId } })
    ]);
    return {
      subscriptionEvents: subscriptionEvents.map((event) => ({
        id: event.id,
        eventType: event.eventType,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        effectiveAt: event.effectiveAt,
        reason: event.reason,
        createdAt: event.createdAt,
        metadata: event.metadata
      })),
      invoices: invoices.map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        status: invoice.status,
        currency: invoice.currency,
        total: invoice.total.toString(),
        amountDue: invoice.amountDue.toString(),
        issuedAt: invoice.issuedAt,
        dueAt: invoice.dueAt,
        createdAt: invoice.createdAt
      })),
      billingAccount: billingAccount
        ? {
            id: billingAccount.id,
            legalName: billingAccount.legalName,
            billingEmail: billingAccount.billingEmail,
            countryCode: billingAccount.countryCode,
            currency: billingAccount.currency,
            addressLine1: billingAccount.addressLine1,
            city: billingAccount.city,
            stateRegion: billingAccount.stateRegion,
            postalCode: billingAccount.postalCode,
            taxId: billingAccount.taxId
          }
        : null
    };
  });
}

import type { Prisma } from '@prisma/client';
import { AppError, ConflictError, SeatLimitError } from '../errors';

type Tx = Prisma.TransactionClient;

export async function lockSubscription(tx: Tx, subscriptionId: string, workspaceId: string): Promise<void> {
  const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
    "SELECT \"id\" FROM \"subscriptions\" WHERE \"id\" = $1::uuid AND \"workspace_id\" = $2::uuid FOR UPDATE",
    subscriptionId,
    workspaceId
  );
  if (rows.length === 0) {
    throw new AppError('SUBSCRIPTION_NOT_FOUND', 'The workspace subscription could not be found.', { httpStatus: 404 });
  }
}

export async function reserveAvailableSeat(
  tx: Tx,
  subscriptionId: string,
  workspaceId: string
): Promise<string> {
  await lockSubscription(tx, subscriptionId, workspaceId);
  const seats = await tx.$queryRawUnsafe<Array<{ id: string }>>(
    "SELECT \"id\" FROM \"license_seats\" WHERE \"subscription_id\" = $1::uuid AND \"workspace_id\" = $2::uuid AND \"status\" = 'AVAILABLE' ORDER BY \"created_at\" ASC, \"id\" ASC LIMIT 1 FOR UPDATE SKIP LOCKED",
    subscriptionId,
    workspaceId
  );
  const seat = seats[0];
  if (!seat) {
    throw new SeatLimitError();
  }
  await tx.licenseSeat.update({
    where: { id: seat.id },
    data: { status: 'RESERVED', assignedMembershipId: null, assignedAt: null, assignedBy: null }
  });
  return seat.id;
}

export async function releaseReservedSeat(tx: Tx, seatId: string, workspaceId: string): Promise<boolean> {
  const result = await tx.licenseSeat.updateMany({
    where: { id: seatId, workspaceId, status: 'RESERVED' },
    data: { status: 'AVAILABLE', assignedMembershipId: null, assignedAt: null, assignedBy: null }
  });
  return result.count > 0;
}

export async function releaseAssignedSeatForMembership(
  tx: Tx,
  membershipId: string,
  workspaceId: string
): Promise<string | null> {
  const seat = await tx.licenseSeat.findFirst({
    where: { assignedMembershipId: membershipId, workspaceId },
    select: { id: true }
  });
  if (!seat) return null;
  await tx.licenseSeat.updateMany({
    where: { id: seat.id, workspaceId, status: 'ASSIGNED' },
    data: { status: 'AVAILABLE', assignedMembershipId: null, assignedAt: null, assignedBy: null }
  });
  return seat.id;
}

export async function assignReservedSeatToMembership(
  tx: Tx,
  seatId: string,
  membershipId: string,
  workspaceId: string,
  actorUserId: string
): Promise<void> {
  const result = await tx.licenseSeat.updateMany({
    where: { id: seatId, workspaceId, status: 'RESERVED', assignedMembershipId: null },
    data: {
      status: 'ASSIGNED',
      assignedMembershipId: membershipId,
      assignedAt: new Date(),
      assignedBy: actorUserId
    }
  });
  if (result.count === 0) {
    throw new ConflictError('The reserved licence seat is no longer available. Refresh and try again.', 'SEAT_ASSIGNMENT_FAILED');
  }
}

export async function assignAvailableSeatToMembership(
  tx: Tx,
  subscriptionId: string,
  workspaceId: string,
  membershipId: string,
  actorUserId: string
): Promise<string> {
  const seatId = await reserveAvailableSeat(tx, subscriptionId, workspaceId);
  await assignReservedSeatToMembership(tx, seatId, membershipId, workspaceId, actorUserId);
  return seatId;
}

export async function revokeAvailableSeats(
  tx: Tx,
  subscriptionId: string,
  workspaceId: string,
  quantity: number
): Promise<string[]> {
  if (quantity <= 0) return [];
  const seats = await tx.licenseSeat.findMany({
    where: { subscriptionId, workspaceId, status: 'AVAILABLE' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: quantity,
    select: { id: true }
  });
  if (seats.length < quantity) {
    throw new ConflictError(
      'The seat quantity cannot be reduced because too few seats are unused. Release seats from members or pending invitations first.',
      'SEAT_REDUCTION_BLOCKED'
    );
  }
  const ids = seats.map((seat) => seat.id);
  await tx.licenseSeat.updateMany({
    where: { id: { in: ids }, subscriptionId, workspaceId, status: 'AVAILABLE' },
    data: { status: 'REVOKED', revokedAt: new Date() }
  });
  return ids;
}

export async function addSeats(
  tx: Tx,
  subscriptionId: string,
  workspaceId: string,
  quantity: number
): Promise<number> {
  if (quantity <= 0) return 0;
  const data: Prisma.LicenseSeatCreateManyInput[] = Array.from({ length: quantity }, () => ({
    subscriptionId,
    workspaceId,
    source: 'EXTRA' as const,
    status: 'AVAILABLE' as const
  }));
  await tx.licenseSeat.createMany({ data });
  return quantity;
}
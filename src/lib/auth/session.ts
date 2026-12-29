import type { Session, User } from 'gmms-prisma-sqlite';
import { getSystemPrisma, type DbClient } from '../prisma';
import { env } from '../env';
import { addDays } from '../dates';
import { generateOpaqueToken, hashOpaqueToken } from '../crypto';
import { normalizeIpAddress, type RequestContext } from './context';

export const SESSION_COOKIE_NAME = 'gmms_session';

export type SessionWithUser = Session & { user: User };

export type CreatedSession = {
  sessionId: string;
  token: string;
  expiresAt: Date;
};

export async function createSessionRecord(
  db: DbClient,
  userId: string,
  context?: RequestContext
): Promise<CreatedSession> {
  const token = generateOpaqueToken();
  const expiresAt = addDays(new Date(), env.SESSION_TTL_DAYS);
  const session = await db.session.create({
    data: {
      userId,
      tokenHash: hashOpaqueToken(token),
      expiresAt,
      ipAddress: normalizeIpAddress(context?.ipAddress),
      userAgent: context?.userAgent ? context.userAgent.slice(0, 1000) : null,
      lastSeenAt: new Date()
    }
  });
  return { sessionId: session.id, token, expiresAt };
}

export async function getSessionByToken(token: string): Promise<SessionWithUser | null> {
  if (!token) return null;
  const session = await getSystemPrisma().session.findUnique({
    where: { tokenHash: hashOpaqueToken(token) },
    include: { user: true }
  });
  if (!session) return null;
  const now = new Date();
  if (session.revokedAt || session.expiresAt.getTime() <= now.getTime() || !session.user.isActive) {
    return null;
  }
  return session;
}

export async function touchSessionIfStale(session: Pick<Session, 'id' | 'lastSeenAt'>): Promise<void> {
  const now = new Date();
  if (session.lastSeenAt && now.getTime() - session.lastSeenAt.getTime() < 5 * 60 * 1000) return;
  try {
    await getSystemPrisma().session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastSeenAt: now }
    });
  } catch (error) {
    console.error('Could not update session last-seen timestamp', error);
  }
}

export async function revokeSessionByToken(token: string): Promise<void> {
  if (!token) return;
  await getSystemPrisma().session.updateMany({
    where: { tokenHash: hashOpaqueToken(token), revokedAt: null },
    data: { revokedAt: new Date() }
  });
}

export async function revokeSessionForUser(userId: string, sessionId: string): Promise<boolean> {
  const result = await getSystemPrisma().session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() }
  });
  return result.count > 0;
}

export async function revokeOtherSessionsForUser(userId: string, keepSessionId: string): Promise<number> {
  const result = await getSystemPrisma().session.updateMany({
    where: { userId, revokedAt: null, id: { not: keepSessionId } },
    data: { revokedAt: new Date() }
  });
  return result.count;
}

export async function revokeAllSessionsForUser(
  db: DbClient,
  userId: string,
  exceptSessionId?: string | null
): Promise<number> {
  const result = await db.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {})
    },
    data: { revokedAt: new Date() }
  });
  return result.count;
}

export type SessionSummary = {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  lastSeenAt: Date | null;
  ipAddress: string | null;
  userAgent: string | null;
};

export async function listSessionsForUser(userId: string): Promise<SessionSummary[]> {
  const sessions = await getSystemPrisma().session.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      createdAt: true,
      expiresAt: true,
      revokedAt: true,
      lastSeenAt: true,
      ipAddress: true,
      userAgent: true
    }
  });
  return sessions;
}

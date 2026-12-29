import type { Session, User } from 'gmms-prisma-sqlite';
import { getSystemPrisma, type DbClient } from '../prisma';
import { asBool, asDate, asOptionalText, asText } from '../db/sql-batch';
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
  // One joined statement instead of the session lookup plus its user relation.
  const rows = (await getSystemPrisma().$queryRawUnsafe(
    'SELECT s.id AS "sessionId", s.user_id AS "sessionUserId", s.session_token_hash AS "tokenHash", s.expires_at AS "expiresAt", s.revoked_at AS "revokedAt", s.ip_address AS "ipAddress", s.user_agent AS "userAgent", s.last_seen_at AS "lastSeenAt", s.created_at AS "sessionCreatedAt", ' +
      'u.id AS "userId", u.email AS "email", u.email_verified_at AS "emailVerifiedAt", u.name AS "name", u.password_hash AS "passwordHash", u.phone AS "phone", u.avatar_url AS "avatarUrl", u.locale AS "locale", u.timezone AS "timezone", u.is_active AS "isActive", u.last_login_at AS "lastLoginAt", u.created_at AS "userCreatedAt", u.updated_at AS "userUpdatedAt" ' +
      'FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.session_token_hash = ? LIMIT 1',
    hashOpaqueToken(token)
  )) as Array<Record<string, unknown>>;
  const row = rows[0];
  if (!row) return null;
  const now = new Date();
  const revokedAt = asDate(row.revokedAt);
  const expiresAt = asDate(row.expiresAt);
  const isActive = asBool(row.isActive);
  if (revokedAt || !expiresAt || expiresAt.getTime() <= now.getTime() || !isActive) {
    return null;
  }
  return {
    id: asText(row.sessionId),
    userId: asText(row.sessionUserId),
    tokenHash: asText(row.tokenHash),
    expiresAt,
    revokedAt: null,
    ipAddress: asOptionalText(row.ipAddress),
    userAgent: asOptionalText(row.userAgent),
    lastSeenAt: asDate(row.lastSeenAt),
    createdAt: asDate(row.sessionCreatedAt)!,
    user: {
      id: asText(row.userId),
      email: asText(row.email),
      emailVerifiedAt: asDate(row.emailVerifiedAt),
      name: asText(row.name),
      passwordHash: asText(row.passwordHash),
      phone: asOptionalText(row.phone),
      avatarUrl: asOptionalText(row.avatarUrl),
      locale: asText(row.locale),
      timezone: asText(row.timezone),
      isActive,
      lastLoginAt: asDate(row.lastLoginAt),
      createdAt: asDate(row.userCreatedAt)!,
      updatedAt: asDate(row.userUpdatedAt)!
    }
  };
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

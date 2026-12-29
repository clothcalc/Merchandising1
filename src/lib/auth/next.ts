import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from '../env';
import { normalizeIpAddress, type RequestContext } from './context';
import {
  SESSION_COOKIE_NAME,
  getSessionByToken,
  touchSessionIfStale,
  type SessionWithUser
} from './session';

export async function getCurrentSession(): Promise<SessionWithUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await getSessionByToken(token);
  if (!session) return null;
  // Best-effort touch: it only refreshes an analytics timestamp, so it must not
  // add a write round trip to the critical path of every page navigation. On
  // Workers the request stays alive long enough for the write to finish.
  void touchSessionIfStale(session).catch((error) => {
    console.error('Could not update session last-seen timestamp', error);
  });
  return session;
}

export async function requireCurrentSession(nextPath?: string): Promise<SessionWithUser> {
  const session = await getCurrentSession();
  if (!session) {
    redirect(nextPath ? '/login?next=' + encodeURIComponent(nextPath) : '/login');
  }
  return session;
}

export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.APP_URL.startsWith('https://'),
    path: '/',
    expires: expiresAt
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.APP_URL.startsWith('https://'),
    path: '/',
    maxAge: 0
  });
}

export async function getRequestContextFromHeaders(): Promise<RequestContext> {
  const headerStore = await headers();
  const forwarded = headerStore.get('x-forwarded-for');
  return {
    ipAddress: forwarded ? normalizeIpAddress(forwarded) : normalizeIpAddress(headerStore.get('x-real-ip')),
    userAgent: headerStore.get('user-agent') ?? undefined
  };
}

'use server';

import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { env } from '@/lib/env';
import {
  login,
  registerAccount,
  resendVerificationEmail,
  resetPassword,
  requestPasswordReset,
  verifyEmail
} from '@/lib/auth/auth-service';
import { getUserWorkspaces } from '@/lib/auth/access';
import { getCurrentSession, getRequestContextFromHeaders, setSessionCookie, clearSessionCookie, getSessionToken } from '@/lib/auth/next';
import { revokeSessionByToken } from '@/lib/auth/session';
import { acceptInvitation } from '@/lib/team/invitations';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function safeNextPath(value: string): string | null {
  if (!value) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (value.startsWith('/login') || value.startsWith('/register') || value.startsWith('/verify-email')) return null;
  return value;
}

async function landingPathFor(userId: string): Promise<string> {
  const workspaces = await getUserWorkspaces(userId);
  const first = workspaces[0];
  return first ? '/app/' + first.workspaceId + '/dashboard' : '/workspaces';
}

export async function registerAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const password = text(formData, 'password');
  const confirmPassword = text(formData, 'confirmPassword');
  if (password !== confirmPassword) {
    return {
      status: 'error',
      message: 'The passwords do not match.',
      code: 'PASSWORD_MISMATCH',
      fieldErrors: { confirmPassword: 'Enter the same password again.' }
    };
  }
  const accountType = text(formData, 'accountType');
  const mode = text(formData, 'mode');
  let destination: string;
  try {
    const result = await registerAccount({
      name: text(formData, 'name'),
      email: text(formData, 'email'),
      password,
      accountType: (accountType === 'COMPANY' ? 'COMPANY' : 'INDIVIDUAL') as 'INDIVIDUAL' | 'COMPANY',
      mode: (mode === 'BUYING_HOUSE' ? 'BUYING_HOUSE' : 'FACTORY') as 'FACTORY' | 'BUYING_HOUSE',
      companyName: accountType === 'COMPANY' ? text(formData, 'companyName') : undefined,
      countryCode: text(formData, 'countryCode') || undefined,
      baseCurrency: text(formData, 'baseCurrency') || 'USD',
      timezone: text(formData, 'timezone') || 'UTC'
    });
    destination = '/register/check-email?email=' + encodeURIComponent(result.email) + (result.companyWorkspaceId ? '&company=1' : '');
  } catch (error) {
    return toActionState(error);
  }
  redirect(destination);
}

export async function loginAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const context = await getRequestContextFromHeaders();
  const next = safeNextPath(text(formData, 'next'));
  let destination: string;
  try {
    const result = await login(
      { email: text(formData, 'email'), password: text(formData, 'password') },
      context
    );
    await setSessionCookie(result.token, result.expiresAt);
    // The login transaction already resolved the landing workspace, so signing
    // in does not need a separate membership query before the redirect.
    destination = next ?? (result.firstWorkspaceId ? '/app/' + result.firstWorkspaceId + '/dashboard' : '/workspaces');
  } catch (error) {
    return toActionState(error);
  }
  redirect(destination);
}

export async function logoutAction(formData?: FormData): Promise<void> {
  const next = formData ? safeNextPath(text(formData, 'next')) : null;
  const token = await getSessionToken();
  if (token) {
    try {
      await revokeSessionByToken(token);
    } catch (error) {
      console.error('Could not revoke session during logout', error);
    }
  }
  await clearSessionCookie();
  redirect(next ?? '/login');
}

export async function verifyEmailAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const context = await getRequestContextFromHeaders();
  const token = text(formData, 'token');
  let destination: string;
  try {
    const result = await verifyEmail(token, context);
    await setSessionCookie(result.session.token, result.session.expiresAt);
    destination = await landingPathFor(result.userId);
  } catch (error) {
    return toActionState(error);
  }
  redirect(destination);
}

export async function resendVerificationAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const context = await getRequestContextFromHeaders();
  try {
    await resendVerificationEmail(text(formData, 'email'), context);
    return {
      status: 'success',
      message: 'If that address still needs verification, a new verification link has been queued.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function requestPasswordResetAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const context = await getRequestContextFromHeaders();
  try {
    await requestPasswordReset(text(formData, 'email'), context);
    return {
      status: 'success',
      message: env.ENABLE_DEV_MAILBOX
        ? 'If an active account matches that email, a reset link has been queued in the local development mailbox.'
        : 'If an active account matches that email, a reset link is on its way.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function resetPasswordAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const newPassword = text(formData, 'newPassword');
  const confirmPassword = text(formData, 'confirmPassword');
  if (newPassword !== confirmPassword) {
    return {
      status: 'error',
      message: 'The passwords do not match.',
      code: 'PASSWORD_MISMATCH',
      fieldErrors: { confirmPassword: 'Enter the same password again.' }
    };
  }
  const context = await getRequestContextFromHeaders();
  try {
    await resetPassword(text(formData, 'token'), newPassword, context);
  } catch (error) {
    return toActionState(error);
  }
  redirect('/login?reset=1');
}

export async function acceptInvitationAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const context = await getRequestContextFromHeaders();
  const session = await getCurrentSession();
  const token = text(formData, 'token');
  let destination: string;
  try {
    const result = await acceptInvitation({
      token,
      actorUserId: session?.userId ?? null,
      context,
      newAccount: session
        ? null
        : { name: text(formData, 'name'), password: text(formData, 'password') }
    });
    if (result.session) {
      await setSessionCookie(result.session.token, result.session.expiresAt);
    }
    destination = '/app/' + result.workspaceId + '/dashboard';
  } catch (error) {
    return toActionState(error);
  }
  redirect(destination);
}
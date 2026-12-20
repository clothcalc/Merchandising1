'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState, ValidationError } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import { changePassword } from '@/lib/auth/auth-service';
import { revokeOtherSessionsForUser, revokeSessionForUser } from '@/lib/auth/session';
import { updateAccountProfile } from '@/lib/account/service';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

export async function updateAccountProfileAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateAccountProfile(session.userId, {
      name: text(formData, 'name'),
      phone: text(formData, 'phone') || null,
      timezone: text(formData, 'timezone')
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath('/', 'layout');
  revalidatePath('/account');
  return { status: 'success', message: 'Profile saved.' };
}

export async function changePasswordAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const newPassword = text(formData, 'newPassword');
  const confirmPassword = text(formData, 'confirmPassword');
  if (newPassword !== confirmPassword) {
    return { status: 'error', message: 'New passwords do not match.', fieldErrors: { confirmPassword: 'Enter the same new password again.' } };
  }
  let revokedSessions = 0;
  try {
    const result = await changePassword(session.userId, text(formData, 'currentPassword'), newPassword, session.id);
    revokedSessions = result.revokedSessions;
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath('/account');
  return { status: 'success', message: revokedSessions > 0 ? 'Password changed and ' + revokedSessions + ' other session' + (revokedSessions === 1 ? '' : 's') + ' signed out.' : 'Password changed.' };
}

export async function revokeOtherSessionsAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const count = await revokeOtherSessionsForUser(session.userId, session.id);
    revalidatePath('/account');
    return { status: 'success', message: count === 0 ? 'There were no other active sessions.' : count + ' other session' + (count === 1 ? '' : 's') + ' signed out.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function revokeAccountSessionAction(sessionId: string, _previous: ActionState, _formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  if (sessionId === session.id) {
    return toActionState(new ValidationError('Use Sign out to end your current session.', { sessionId: 'This is your current session.' }));
  }
  try {
    const revoked = await revokeSessionForUser(session.userId, sessionId);
    revalidatePath('/account');
    return revoked ? { status: 'success', message: 'Session signed out.' } : { status: 'success', message: 'That session was already ended.' };
  } catch (error) {
    return toActionState(error);
  }
}

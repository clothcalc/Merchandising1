'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import { formatDate } from '@/lib/dates';
import {
  extendWorkspaceTrial,
  grantWorkspaceFreeAccess,
  setWorkspaceTrialEnd
} from '@/lib/platform/workspaces';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

function revalidatePlatformViews(workspaceId: string): void {
  revalidatePath('/platform/workspaces');
  revalidatePath('/platform/analytics');
  revalidatePath('/app/' + workspaceId, 'layout');
}

export async function extendWorkspaceTrialAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const rawDays = text(formData, 'days').trim();
    const days = rawDays.length > 0 ? Number(rawDays) : 0;
    const result = await extendWorkspaceTrial(session.userId, text(formData, 'workspaceId').trim(), { days });
    revalidatePlatformViews(result.workspaceId);
    return {
      status: 'success',
      message:
        'Trial extended by ' +
        days +
        ' days — ' +
        result.workspaceName +
        ' is now on trial until ' +
        formatDate(result.trialEnd, 'UTC') +
        ' UTC.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function setWorkspaceTrialEndAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await setWorkspaceTrialEnd(session.userId, text(formData, 'workspaceId').trim(), {
      trialEndDate: text(formData, 'trialEndDate')
    });
    revalidatePlatformViews(result.workspaceId);
    return {
      status: 'success',
      message:
        'Trial end date set — ' +
        result.workspaceName +
        ' is now on trial until ' +
        formatDate(result.trialEnd, 'UTC') +
        ' UTC.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function grantWorkspaceFreeAccessAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await grantWorkspaceFreeAccess(session.userId, text(formData, 'workspaceId').trim());
    revalidatePlatformViews(result.workspaceId);
    return {
      status: 'success',
      message: result.changed
        ? 'Free access granted — ' + result.workspaceName + ' is active with no end date.'
        : result.workspaceName + ' already has free access.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

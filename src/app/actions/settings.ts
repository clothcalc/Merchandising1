'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import { updateWorkspaceSettings } from '@/lib/workspaces/settings';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

export async function updateWorkspaceSettingsAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateWorkspaceSettings(session.userId, workspaceId, {
      name: text(formData, 'name'),
      legalName: text(formData, 'legalName') || null,
      countryCode: text(formData, 'countryCode') || null,
      baseCurrency: text(formData, 'baseCurrency'),
      timezone: text(formData, 'timezone'),
      billingEmail: text(formData, 'billingEmail') || null
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath('/app/' + workspaceId, 'layout');
  revalidatePath('/', 'layout');
  return { status: 'success', message: 'Workspace settings saved.' };
}

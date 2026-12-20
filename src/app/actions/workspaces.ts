'use server';

import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import { createCompanyWorkspace } from '@/lib/workspaces/create';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

export async function createCompanyWorkspaceAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) {
    return { status: 'error', message: 'Your session has ended. Sign in again to create a workspace.', code: 'AUTH_REQUIRED' };
  }
  const mode = text(formData, 'mode');
  let destination: string;
  try {
    const result = await createCompanyWorkspace(session.userId, {
      name: text(formData, 'name'),
      legalName: text(formData, 'legalName') || null,
      mode: (mode === 'BUYING_HOUSE' ? 'BUYING_HOUSE' : 'FACTORY') as 'FACTORY' | 'BUYING_HOUSE',
      countryCode: text(formData, 'countryCode') || null,
      baseCurrency: text(formData, 'baseCurrency') || 'USD',
      timezone: text(formData, 'timezone') || session.user.timezone || 'UTC'
    });
    destination = '/app/' + result.workspaceId + '/dashboard';
  } catch (error) {
    return toActionState(error);
  }
  redirect(destination);
}

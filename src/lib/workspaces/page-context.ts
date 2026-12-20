import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { getWorkspaceAccess } from '../auth/access';
import { requireCurrentSession } from '../auth/next';
import { isUuid } from '../validation';

export const getWorkspacePageContext = cache(async (workspaceId: string) => {
  const session = await requireCurrentSession();
  if (!isUuid(workspaceId)) {
    return { session, access: null };
  }
  const access = await getWorkspaceAccess(session.userId, workspaceId);
  return { session, access };
});

export async function requireWorkspacePageAccess(workspaceId: string) {
  const context = await getWorkspacePageContext(workspaceId);
  if (!context.access) {
    redirect('/workspaces');
  }
  return { session: context.session, access: context.access };
}

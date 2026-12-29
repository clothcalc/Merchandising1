import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { getWorkspaceAccess, getUserWorkspaces, type UserWorkspaceSummary } from '../auth/access';
import { requireCurrentSession } from '../auth/next';
import { isUuid } from '../validation';

/**
 * Per-render cache for the workspace page context.
 *
 * The workspace layout needs three things for every navigation: the session,
 * the access check and the list of workspaces shown in the switcher. The
 * session has to resolve first (it decides whether the request is signed in at
 * all), but the access check and the workspace list are independent, so they
 * run together. That turns three sequential database round trips into two,
 * which is the difference the user feels when clicking between tabs.
 */
export const getWorkspacePageContext = cache(async (workspaceId: string) => {
  const session = await requireCurrentSession();
  if (!isUuid(workspaceId)) {
    const workspaces = await getUserWorkspaces(session.userId);
    return { session, access: null, workspaces };
  }
  const [access, workspaces] = await Promise.all([
    getWorkspaceAccess(session.userId, workspaceId),
    getUserWorkspaces(session.userId)
  ]);
  return { session, access, workspaces };
});

export type WorkspacePageContext = {
  session: Awaited<ReturnType<typeof requireCurrentSession>>;
  access: Awaited<ReturnType<typeof getWorkspaceAccess>>;
  workspaces: UserWorkspaceSummary[];
};

export async function requireWorkspacePageAccess(workspaceId: string) {
  const context = await getWorkspacePageContext(workspaceId);
  if (!context.access) {
    redirect('/workspaces');
  }
  return { session: context.session, access: context.access, workspaces: context.workspaces };
}

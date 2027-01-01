import Link from 'next/link';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { buildNavigation } from '@/components/app/nav';
import { AppShell } from '@/components/app/app-shell';
import { WorkspaceHeader } from '@/components/app/workspace-header';

const statusLabel: Record<string, string> = {
  ACTIVE: 'Active',
  TRIALING: 'Trialing',
  GRACE: 'Grace period',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
  PAUSED: 'Paused',
  NONE: 'No subscription'
};

export default async function WorkspaceLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { session, access, workspaces } = await requireWorkspacePageAccess(workspaceId);
  if (!access.entitlement.access.read) {
    const subscriptionStatus = access.entitlement.subscription?.effectiveStatus ?? 'NONE';
    return (
      <div className="min-h-screen">
        <WorkspaceHeader user={session.user} />
        <main className="mx-auto max-w-2xl px-4 py-16 sm:px-8">
          <div className="gmms-card p-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Workspace access</p>
            <h1 className="mt-3 font-display text-[2.15rem] font-semibold leading-tight tracking-[-0.02em] text-ink">{access.workspace.name} is not available right now</h1>
            <p className="mt-4 text-sm leading-6 text-muted">
              {access.workspace.status === 'SUSPENDED'
                ? 'This workspace is temporarily suspended. Reading and changing its data is blocked until GMMS support restores it.'
                : access.workspace.status === 'CLOSED'
                  ? 'This workspace has been closed by GMMS platform support. Reading and changing its data is blocked.'
                  : 'The current subscription does not allow reading this workspace. Subscription: ' + (statusLabel[subscriptionStatus] ?? subscriptionStatus) + '.'}
            </p>
            <p className="mt-3 text-sm leading-6 text-muted">
              If you are a workspace owner, review the subscription and access policy. Otherwise, ask the workspace owner to restore access.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/workspaces" className="gmms-button">Choose another workspace</Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const navGroups = buildNavigation(workspaceId, access);
  const subscriptionStatus = access.entitlement.subscription?.effectiveStatus ?? 'NONE';
  const planLabel = access.entitlement.plan
    ? access.entitlement.plan.name + ' · v' + access.entitlement.plan.versionNo
    : null;
  const restrictions: string[] = [];
  if (!access.entitlement.access.writes) restrictions.push('changing data');
  if (!access.entitlement.access.invites) restrictions.push('team invitations');
  if (!access.entitlement.access.newOrders) restrictions.push('new orders');
  if (!access.entitlement.access.automation) restrictions.push('automation');
  const restrictionBanner = restrictions.length
    ? 'This workspace is under a ' + (statusLabel[subscriptionStatus] ?? subscriptionStatus).toLowerCase() + ' subscription. Unavailable right now: ' + restrictions.join(', ') + '. Read access remains available.'
    : null;

  return (
    <AppShell
      workspaceId={workspaceId}
      workspaceName={access.workspace.name}
      workspaceType={access.workspace.type}
      workspaceMode={access.workspace.mode}
      userName={session.user.name}
      userEmail={session.user.email}
      roleNames={access.roles.map((role) => role.name)}
      planLabel={planLabel}
      subscriptionStatus={subscriptionStatus}
      restrictionBanner={restrictionBanner}
      navGroups={navGroups}
      workspaces={workspaces.map((workspace) => ({
        workspaceId: workspace.workspaceId,
        workspaceName: workspace.workspaceName,
        type: workspace.type,
        mode: workspace.mode,
        status: workspace.status
      }))}
    >
      {children}
    </AppShell>
  );
}

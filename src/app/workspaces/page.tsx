import Link from 'next/link';
import type { Metadata } from 'next';
import { requireCurrentSession } from '@/lib/auth/next';
import { getUserWorkspaces } from '@/lib/auth/access';
import { getPlatformRole, platformRoleLabel } from '@/lib/platform/analytics';
import { WorkspaceHeader } from '@/components/app/workspace-header';

export const metadata: Metadata = { title: 'Workspaces' };

const typeLabel: Record<string, string> = { PERSONAL: 'Personal workspace', COMPANY: 'Company workspace' };
const modeLabel: Record<string, string> = { FACTORY: 'Factory merchandising', BUYING_HOUSE: 'Buying house merchandising' };

export default async function WorkspacesPage() {
  const session = await requireCurrentSession('/workspaces');
  const [workspaces, platformRole] = await Promise.all([
    getUserWorkspaces(session.userId),
    getPlatformRole(session.userId)
  ]);
  const platformStaff = platformRole !== null;
  const platformAdmin = platformRole === 'SUPER_ADMIN';
  const platformLabel = platformRoleLabel(platformRole);
  const ordered = [...workspaces].sort((a, b) => (a.type === b.type ? 0 : a.type === 'COMPANY' ? -1 : 1));
  return (
    <div className="min-h-screen">
      <WorkspaceHeader user={session.user} />
      <main className="mx-auto max-w-5xl px-4 pb-16 pt-10 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Workspace chooser</p>
            <h1 className="mt-2 font-display text-[2.4rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Choose where you&apos;re working</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">Each workspace has its own people, records, roles and subscription. Your personal workspace stays private; company workspaces are shared with the team you invite.</p>
          </div>
          <Link href="/workspaces/new" className="gmms-button">Create company workspace</Link>
        </div>
        {platformStaff ? (
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-white/50 px-4 py-3 text-sm">
            <span className="text-muted">You have {platformLabel} access.</span>
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Link href="/platform/workspaces" className="font-semibold text-ink underline-offset-4 hover:underline">
                Workspaces &amp; access
              </Link>
              <Link href="/platform/analytics" className="font-semibold text-ink underline-offset-4 hover:underline">
                Subscription analytics
              </Link>
              <Link href="/platform/activity" className="font-semibold text-ink underline-offset-4 hover:underline">
                Activity log
              </Link>
              {platformAdmin ? (
                <Link href="/platform/staff" className="font-semibold text-ink underline-offset-4 hover:underline">
                  Platform staff
                </Link>
              ) : null}
            </span>
          </div>
        ) : null}
        {ordered.length === 0 ? (
          <div className="gmms-card mt-10 p-8">
            <h2 className="font-display text-xl text-ink">No active workspaces found</h2>
            <p className="mt-2 text-sm text-muted">Create a company workspace to get started, or ask a workspace administrator to invite you.</p>
          </div>
        ) : (
          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {ordered.map((workspace) => {
              const suspended = workspace.status === 'SUSPENDED';
              return (
                <Link
                  key={workspace.workspaceId}
                  href={'/app/' + workspace.workspaceId + '/dashboard'}
                  className={
                    'group gmms-card flex flex-col p-6 transition ' +
                    (suspended
                      ? 'border-amber/30 bg-amberSoft/40 hover:border-amber/50'
                      : 'hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift')
                  }
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="gmms-chip">{workspace.type === 'COMPANY' ? 'Company' : 'Personal'}</span>
                    {suspended ? (
                      <span className="rounded-full border border-amber/30 bg-amberSoft px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E4E14]">
                        Suspended
                      </span>
                    ) : workspace.status !== 'ACTIVE' ? (
                      <span className="rounded-full bg-redSoft px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-red">{workspace.status}</span>
                    ) : null}
                  </div>
                  <h2 className="mt-5 font-display text-[1.65rem] font-semibold leading-tight tracking-[-0.01em] text-ink group-hover:text-accent">{workspace.workspaceName}</h2>
                  <p className="mt-2 text-sm text-muted">{modeLabel[workspace.mode] ?? workspace.mode} · {typeLabel[workspace.type] ?? workspace.type}</p>
                  <div className="mt-6 flex flex-wrap gap-1.5">
                    {workspace.roleNames.length > 0 ? workspace.roleNames.map((role) => (
                      <span key={role} className="rounded-full border border-line bg-white/40 px-2.5 py-1 text-[11px] text-muted">{role}</span>
                    )) : <span className="text-xs text-faint">No roles assigned</span>}
                  </div>
                  <span className={'mt-8 text-sm font-semibold transition ' + (suspended ? 'text-[#6E4E14]' : 'text-ink group-hover:text-accent')}>
                    {suspended ? 'Temporarily suspended · view status' : 'Open workspace'} <span aria-hidden="true">→</span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
        <p className="mt-8 text-xs leading-5 text-faint">Workspace type and operating mode are fixed after creation. Contact a workspace owner if you need a different operating mode.</p>
      </main>
    </div>
  );
}

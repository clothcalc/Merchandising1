import Link from 'next/link';
import type { Metadata } from 'next';
import { requireCurrentSession } from '@/lib/auth/next';
import { getPlatformActor } from '@/lib/platform/analytics';
import { listPlatformAudit, listPlatformStaff } from '@/lib/platform/workspaces';
import { formatDateTime } from '@/lib/dates';
import { PageHeader } from '@/components/app/page-header';
import { StaffGrantForm, StaffRevokeButton } from '@/components/platform/platform-staff-controls';

export const metadata: Metadata = { title: 'Platform staff' };
export const dynamic = 'force-dynamic';

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  SUPPORT_ADMIN: 'Support Admin',
  MODERATOR: 'Moderator'
};

function roleDescription(role: string): string {
  if (role === 'SUPER_ADMIN') {
    return 'Full platform control: workspaces, trial and free access, workspace and user status, deletions and platform staff.';
  }
  if (role === 'MODERATOR') {
    return 'Day-to-day operations: extend trials, set trial end dates, suspend and reactivate workspaces. Cannot grant free access, close workspaces, change users or manage staff.';
  }
  return 'View-only platform access: workspace and user lists, analytics and platform activity. No changes.';
}

export default async function PlatformStaffPage() {
  await requireCurrentSession('/platform/staff');
  let actor;
  try {
    actor = await getPlatformActor(['SUPER_ADMIN']);
  } catch {
    return (
      <div className="mx-auto max-w-xl p-8">
        <div className="gmms-card p-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Platform</p>
          <h1 className="mt-3 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
            Super Admin access required
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted">
            Managing platform staff is limited to users holding an active Super Admin assignment.
          </p>
          <div className="mt-6">
            <Link href="/platform/workspaces" className="gmms-button">
              Back to workspaces
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const [staff, activity] = await Promise.all([
    listPlatformStaff(),
    listPlatformAudit({ limit: 50 })
  ]);
  const staffActivity = activity.filter(
    (entry) => entry.action === 'platform.staff_role_granted' || entry.action === 'platform.staff_role_revoked'
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <PageHeader
        overline="Platform · Super Admin"
        title="Platform staff"
        description="People who can operate the GMMS platform itself. Support Admins can view workspaces, users, analytics and activity; Moderators can also extend trials and suspend or reactivate workspaces; Super Admins can change everything and manage staff."
        actions={
          <Link href="/platform/workspaces" className="gmms-button-secondary">
            Workspaces &amp; access
          </Link>
        }
      />

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="gmms-card p-5">
          <p className="gmms-label">Super Admin</p>
          <p className="mt-2 text-sm leading-6 text-muted">{roleDescription('SUPER_ADMIN')}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Moderator</p>
          <p className="mt-2 text-sm leading-6 text-muted">{roleDescription('MODERATOR')}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Support Admin</p>
          <p className="mt-2 text-sm leading-6 text-muted">{roleDescription('SUPPORT_ADMIN')}</p>
        </div>
      </section>

      <section className="gmms-card overflow-hidden" aria-label="Current platform staff">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-xl tracking-tight text-ink">
            Current platform staff ({staff.length})
          </h2>
          <p className="mt-1 text-xs text-faint">
            Active platform role assignments. Revoking a role takes effect immediately; the last Super Admin cannot be
            revoked.
          </p>
        </div>
        {staff.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">No platform staff assignments are active.</p>
        ) : (
          <ul className="divide-y divide-line/70">
            {staff.map((member) => (
              <li key={member.assignmentId} className="px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">{member.name}</h3>
                      <span
                        className={
                          'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ' +
                          (member.role === 'SUPER_ADMIN'
                            ? 'border-accent/25 bg-[#FBEAE4] text-accentDark'
                            : member.role === 'MODERATOR'
                              ? 'border-green/25 bg-greenSoft text-green'
                              : 'border-blue/20 bg-blueSoft text-blue')
                        }
                      >
                        {ROLE_LABEL[member.role] ?? member.role}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">{member.email}</p>
                    <p className="mt-1 text-[11px] text-faint">
                      Granted {formatDateTime(member.grantedAt, 'UTC')}
                      {member.lastLoginAt ? ' · last sign-in ' + formatDateTime(member.lastLoginAt, 'UTC') : ''}
                    </p>
                  </div>
                  {member.userId !== actor.userId || member.role !== 'SUPER_ADMIN' ? (
                    <StaffRevokeButton userId={member.userId} email={member.email} role={member.role} />
                  ) : (
                    <span className="text-[11px] text-faint">This is you</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="gmms-card p-5 sm:p-6" aria-label="Grant platform role">
        <h2 className="font-display text-xl tracking-tight text-ink">Grant a platform role</h2>
        <p className="mt-1 text-xs text-faint">
          The person must already have a registered GMMS account. Choose Support Admin for view-only staff, Moderator
          for trial and suspend operations, or Super Admin for full platform control.
        </p>
        <div className="mt-5">
          <StaffGrantForm />
        </div>
      </section>

      <section className="gmms-card overflow-hidden" aria-label="Staff changes">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-xl tracking-tight text-ink">Staff changes</h2>
          <p className="mt-1 text-xs text-faint">Who granted or revoked which platform role, and when.</p>
        </div>
        {staffActivity.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">No platform role changes have been recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="gmms-table min-w-[720px]">
              <thead>
                <tr>
                  <th>When</th>
                  <th>By</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {staffActivity.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap text-xs text-muted">{formatDateTime(entry.createdAt, 'UTC')}</td>
                    <td className="text-xs">
                      <span className="block font-medium text-ink">{entry.actorName ?? entry.actorType}</span>
                      {entry.actorEmail ? <span className="block text-faint">{entry.actorEmail}</span> : null}
                    </td>
                    <td className="font-mono text-[11px] text-ink2">
                      {entry.action}
                      {entry.entityId ? <span className="block text-faint">user {entry.entityId}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-[11px] text-faint">
        Signed in as {actor.email} · generated {new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC
      </p>
    </div>
  );
}

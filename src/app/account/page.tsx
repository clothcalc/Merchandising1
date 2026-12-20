import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCurrentSession } from '@/lib/auth/next';
import { getAccountProfile } from '@/lib/account/service';
import { listSessionsForUser } from '@/lib/auth/session';
import { formatDateTime } from '@/lib/dates';
import { PageHeader } from '@/components/app/page-header';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { AccountProfileForm, ChangePasswordForm } from '@/components/account/account-forms';
import { changePasswordAction, revokeAccountSessionAction, revokeOtherSessionsAction, updateAccountProfileAction } from '@/app/actions/account';

export const metadata: Metadata = { title: 'Account' };

function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  return userAgent.length > 110 ? userAgent.slice(0, 107) + '…' : userAgent;
}

export default async function AccountPage() {
  const session = await requireCurrentSession('/account');
  const profile = await getAccountProfile(session.userId);
  const allSessions = await listSessionsForUser(session.userId);
  const now = Date.now();
  const activeSessions = allSessions.filter((item) => !item.revokedAt && item.expiresAt.getTime() > now);
  const otherActiveCount = activeSessions.filter((item) => item.id !== session.id).length;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Profile & security"
        title="Your account"
        description="Personal details, password and signed-in devices. Workspace-specific settings, roles and subscriptions stay inside each workspace."
        actions={<Link href="/workspaces" className="gmms-button-secondary">All workspaces</Link>}
      />

      <section className="gmms-card p-5 sm:p-6">
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-xs text-muted">
          <span>Email <strong className="text-ink">{profile.email}</strong></span>
          <span>Verified <strong className="text-ink">{profile.emailVerifiedAt ? formatDateTime(profile.emailVerifiedAt, profile.timezone) : 'Not yet'}</strong></span>
          <span>Last sign-in <strong className="text-ink">{profile.lastLoginAt ? formatDateTime(profile.lastLoginAt, profile.timezone) : 'Not recorded'}</strong></span>
          <span>Member since <strong className="text-ink">{formatDateTime(profile.createdAt, profile.timezone)}</strong></span>
        </div>
        <div className="mt-6">
          <AccountProfileForm action={updateAccountProfileAction} initial={{ name: profile.name, phone: profile.phone, timezone: profile.timezone }} />
        </div>
      </section>

      <section className="gmms-card p-5 sm:p-6">
        <ChangePasswordForm action={changePasswordAction} />
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Signed-in sessions</h2>
            <p className="mt-1 text-xs text-faint">Sessions are stored in the database and can be revoked individually.</p>
          </div>
          {otherActiveCount > 0 ? (
            <InlineActionForm
              action={revokeOtherSessionsAction}
              label="Sign out other sessions"
              pendingText="Signing out…"
              confirmMessage="Sign out every other active session? This session stays signed in."
            />
          ) : null}
        </div>
        <ul className="divide-y divide-line/70">
          {activeSessions.map((item) => {
            const current = item.id === session.id;
            return (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 sm:px-6">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-ink">{deviceLabel(item.userAgent)}</p>
                    {current ? <span className="rounded-full border border-green/20 bg-greenSoft px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-green">This session</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-faint">
                    IP {item.ipAddress ?? 'unknown'} · Started {formatDateTime(item.createdAt, profile.timezone)} · Last seen {formatDateTime(item.lastSeenAt ?? item.createdAt, profile.timezone)}
                  </p>
                  <p className="mt-0.5 text-xs text-faint">Expires {formatDateTime(item.expiresAt, profile.timezone)}</p>
                </div>
                {!current ? (
                  <InlineActionForm
                    action={revokeAccountSessionAction.bind(null, item.id)}
                    label="Sign out"
                    pendingText="Signing out…"
                    confirmMessage="Sign out this session?"
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        {otherActiveCount === 0 ? <p className="border-t border-line px-5 py-3 text-xs text-muted sm:px-6">No other active sessions. Use Sign out in the header to end this session.</p> : null}
      </section>
    </div>
  );
}

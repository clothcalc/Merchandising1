import Link from 'next/link';
import type { Metadata } from 'next';
import { requireCurrentSession } from '@/lib/auth/next';
import { getPlatformActor } from '@/lib/platform/analytics';
import {
  getPlatformWorkspaceOverview,
  type PlatformWorkspaceRow
} from '@/lib/platform/workspaces';
import { formatDate } from '@/lib/dates';
import { listPlatformAudit } from '@/lib/platform/workspaces';
import { capabilitiesForRole, type PlatformCapability } from '@/lib/platform/roles';
import { PageHeader } from '@/components/app/page-header';
import { WorkspaceAccessControls } from '@/components/platform/workspace-access-controls';
import { UserActiveButton } from '@/components/platform/user-active-button';
import { WorkspaceDeleteButton } from '@/components/platform/workspace-delete-button';
import { UserDeleteButton } from '@/components/platform/user-delete-button';

export const metadata: Metadata = { title: 'Platform workspaces' };
export const dynamic = 'force-dynamic';

function accessLabel(row: PlatformWorkspaceRow): string {
  const subscription = row.subscription;
  if (!subscription) return 'No subscription';
  if (subscription.freeAccess) return 'Free access';
  switch (subscription.effectiveStatus) {
    case 'TRIALING':
      return 'Trial';
    case 'ACTIVE':
      return 'Active';
    case 'PAST_DUE':
      return 'Past due';
    case 'GRACE':
      return 'Grace period';
    case 'EXPIRED':
      return 'Expired';
    case 'SUSPENDED':
      return 'Suspended';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return String(subscription.effectiveStatus).replace(/_/g, ' ').toLowerCase();
  }
}

function statusTone(row: PlatformWorkspaceRow): string {
  const subscription = row.subscription;
  if (!subscription) return 'border-line bg-surface2 text-muted';
  if (
    subscription.freeAccess ||
    subscription.effectiveStatus === 'ACTIVE' ||
    subscription.effectiveStatus === 'TRIALING'
  ) {
    return 'border-green/20 bg-greenSoft text-green';
  }
  if (
    subscription.effectiveStatus === 'PAST_DUE' ||
    subscription.effectiveStatus === 'GRACE' ||
    subscription.effectiveStatus === 'SUSPENDED'
  ) {
    return 'border-amber/25 bg-amberSoft text-[#6E4E14]';
  }
  return 'border-red/20 bg-redSoft text-red';
}

function accessEnd(row: PlatformWorkspaceRow): { label: string; value: string } {
  const subscription = row.subscription;
  if (!subscription) return { label: 'Trial ends', value: '—' };
  if (subscription.trialEnd) return { label: 'Trial ends', value: formatDate(subscription.trialEnd, 'UTC') };
  if (subscription.currentPeriodEnd) {
    return { label: 'Period ends', value: formatDate(subscription.currentPeriodEnd, 'UTC') };
  }
  return { label: 'Trial ends', value: subscription.freeAccess ? 'No end date' : '—' };
}

export default async function PlatformWorkspacesPage() {
  await requireCurrentSession('/platform/workspaces');
  let actor;
  try {
    actor = await getPlatformActor(['SUPER_ADMIN', 'MODERATOR', 'SUPPORT_ADMIN']);
  } catch {
    return (
      <div className="mx-auto max-w-xl p-8">
        <div className="gmms-card p-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Platform</p>
          <h1 className="mt-3 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
            Platform access required
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted">
            Workspace access controls list every account and workspace on the platform, so they are limited to users
            holding an active Super Admin, Moderator or Support Admin assignment.
          </p>
          <div className="mt-6">
            <Link href="/workspaces" className="gmms-button">
              Back to workspaces
            </Link>
          </div>
        </div>
      </div>
    );
  }
  const capabilities = new Set<PlatformCapability>(capabilitiesForRole(actor.role));
  const can = (capability: PlatformCapability) => capabilities.has(capability);
  const isSuperAdmin = actor.role === 'SUPER_ADMIN';
  const isModerator = actor.role === 'MODERATOR';
  const canManageAccess = can('MANAGE_TRIAL') || can('MANAGE_WORKSPACE_STATUS');
  const canDelete = can('DELETE');
  const canManageUsers = can('MANAGE_USERS');
  const canCloseWorkspace = can('CLOSE_WORKSPACE');
  const canGrantFreeAccess = can('GRANT_FREE_ACCESS');

  const overview = await getPlatformWorkspaceOverview(new Date(), { includeDeleteChecks: canDelete });
  const platformAudit = await listPlatformAudit({ limit: 30 });
  const today = overview.generatedAt.toISOString().slice(0, 10);
  const roleLabel = actor.role === 'SUPER_ADMIN' ? 'Super Admin' : actor.role === 'MODERATOR' ? 'Moderator' : 'Support Admin';

  const cards = [
    { label: 'Registered users', value: overview.users.total },
    { label: 'Verified emails', value: overview.users.verified },
    { label: 'Unverified emails', value: overview.users.unverified },
    {
      label: 'New signups · ' + overview.signupWindowDays + 'd',
      value: overview.users.newLast30Days,
      sub: overview.users.newVerifiedLast30Days + ' verified'
    },
    { label: 'Company workspaces', value: overview.workspaces.company },
    { label: 'Personal workspaces', value: overview.workspaces.personal },
    { label: 'Workspaces on trial', value: overview.workspaces.trialing },
    { label: 'Free access workspaces', value: overview.workspaces.freeAccess },
    { label: 'Suspended / closed', value: overview.workspaces.suspended + overview.workspaces.closed }
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <PageHeader
        overline={'Platform · ' + roleLabel}
        title="Workspaces & access"
        description="Registered accounts, company and personal workspaces, trial dates and manual access controls. Every change is written to the subscription history and audit log."
        actions={
          <div className="flex flex-wrap gap-2">
            {isSuperAdmin ? (
              <Link href="/platform/staff" className="gmms-button">
                Platform staff
              </Link>
            ) : null}
            <Link href="/platform/activity" className="gmms-button-secondary">
              Activity log
            </Link>
            <Link href="/platform/analytics" className="gmms-button-secondary">
              Subscription analytics
            </Link>
          </div>
        }
      />

      <section aria-label="Platform totals" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="gmms-card p-5">
            <p className="gmms-label">{card.label}</p>
            <p className="mt-2 font-display text-[2rem] font-semibold leading-none tracking-[-0.03em] text-ink">
              {card.value}
            </p>
            {card.sub ? <p className="mt-2 text-xs text-faint">{card.sub}</p> : null}
          </div>
        ))}
      </section>

      <section aria-label="Workspaces" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">
              {overview.workspaces.total} workspace{overview.workspaces.total === 1 ? '' : 's'}
            </h2>
            <p className="mt-1 text-xs text-faint">
              Newest first. Dates are shown in UTC; trial end dates are inclusive to 23:59 UTC.
            </p>
          </div>
        </div>

        {overview.rows.length === 0 ? (
          <div className="gmms-card p-6">
            <p className="text-sm text-muted">No workspaces have been created yet.</p>
          </div>
        ) : (
          <ul className="space-y-5">
            {overview.rows.map((row) => {
              const subscription = row.subscription;
              const end = accessEnd(row);
              const ownerText = row.ownerName
                ? row.ownerEmail
                  ? row.ownerName + ' · ' + row.ownerEmail
                  : row.ownerName
                : row.ownerEmail ?? '—';
              return (
                <li key={row.workspaceId}>
                  <article className="gmms-card p-5 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-xl tracking-tight text-ink">{row.name}</h3>
                          <span className="rounded-full border border-line bg-surface2 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                            {row.type === 'COMPANY' ? 'Company' : 'Personal'}
                          </span>
                          <span className="rounded-full border border-line bg-white/60 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                            {row.mode === 'FACTORY' ? 'Factory' : 'Buying house'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-faint">
                          Created {formatDate(row.createdAt, 'UTC')}
                          {row.countryCode ? ' · ' + row.countryCode : ''}
                          {row.subscription
                            ? ' · ' + row.subscription.planName + ' v' + row.subscription.planVersionNo
                            : ' · no plan'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {row.status !== 'ACTIVE' ? (
                          <span className="rounded-full border border-red/20 bg-redSoft px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-red">
                            {row.status === 'CLOSED' ? 'Workspace closed' : 'Workspace suspended'}
                          </span>
                        ) : null}
                        <span
                          className={
                            'rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ' +
                            statusTone(row)
                          }
                        >
                          {accessLabel(row)}
                        </span>
                      </div>
                    </div>

                    <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-md border border-line bg-white/50 px-3 py-2.5">
                        <dt className="gmms-label">{end.label}</dt>
                        <dd className="mt-1 text-sm font-semibold text-ink">{end.value}</dd>
                      </div>
                      <div className="rounded-md border border-line bg-white/50 px-3 py-2.5">
                        <dt className="gmms-label">Members</dt>
                        <dd className="mt-1 text-sm font-semibold text-ink">
                          {row.memberCount} active
                        </dd>
                      </div>
                      <div className="rounded-md border border-line bg-white/50 px-3 py-2.5">
                        <dt className="gmms-label">Seats</dt>
                        <dd className="mt-1 text-sm font-semibold text-ink">
                          {subscription
                            ? subscription.assignedSeats + ' assigned of ' + subscription.seatQuantity
                            : '—'}
                        </dd>
                      </div>
                      <div className="rounded-md border border-line bg-white/50 px-3 py-2.5">
                        <dt className="gmms-label">Owner</dt>
                        <dd className="mt-1 break-words text-sm font-semibold text-ink">{ownerText}</dd>
                      </div>
                    </dl>

                    {canManageAccess ? (
                      <div className="mt-4 border-t border-line pt-4">
                        <WorkspaceAccessControls
                          workspaceId={row.workspaceId}
                          workspaceName={row.name}
                          today={today}
                          isFreeAccess={subscription?.freeAccess ?? false}
                          workspaceStatus={row.status}
                          canManageAccess={canManageAccess}
                          canGrantFreeAccess={canGrantFreeAccess}
                          canCloseWorkspace={canCloseWorkspace}
                        />
                        {canDelete ? (
                          <div className="mt-4 border-t border-line pt-4">
                            {overview.deleteChecks?.workspaces[row.workspaceId]?.length ? (
                              <div className="space-y-1">
                                <p className="text-xs font-semibold text-ink">Permanent delete unavailable</p>
                                <p className="text-xs leading-5 text-muted">
                                  This workspace has{' '}
                                  {overview.deleteChecks.workspaces[row.workspaceId]
                                    .map((blocker) => blocker.label + ' (' + blocker.count + ')')
                                    .join(', ')}
                                  . Close it instead to keep the data.
                                </p>
                              </div>
                            ) : (
                              <WorkspaceDeleteButton
                                workspaceId={row.workspaceId}
                                workspaceName={row.name}
                                workspaceType={row.type}
                              />
                            )}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <p className="mt-5 border-t border-line pt-4 text-xs leading-5 text-muted">
                        {isModerator
                          ? 'Your Moderator role can extend trials and suspend or reactivate workspaces, but cannot grant free access, close workspaces or delete them. Ask a Super Admin.'
                          : 'Support Admins can view workspace access but cannot change trials, free access, workspace status or delete anything. Ask a Super Admin.'}
                      </p>
                    )}
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="gmms-card overflow-hidden" aria-label="Users">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-xl tracking-tight text-ink">
            Registered users ({overview.usersList.length})
          </h2>
          <p className="mt-1 text-xs text-faint">
            Every account on the platform, newest first. Deactivating signs the user out everywhere and blocks sign-in
            until reactivated; records are kept.
          </p>
        </div>
        {overview.usersList.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">No registered users yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="gmms-table min-w-[860px]">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Status</th>
                  <th>Platform role</th>
                  <th>Joined</th>
                  <th>Last sign-in</th>
                  {canManageUsers ? <th className="text-right">Access</th> : null}
                </tr>
              </thead>
              <tbody>
                {overview.usersList.map((user) => {
                  const userBlockers = overview.deleteChecks?.users[user.userId] ?? [];
                  return (
                    <tr key={user.userId}>
                      <td>
                        <span className="block text-sm font-medium text-ink">{user.name}</span>
                        <span className="block text-xs text-muted">{user.email}</span>
                        {user.companyWorkspaces.length > 0 ? (
                          <span className="mt-0.5 block text-[10px] text-faint">
                            Company: {user.companyWorkspaces.map((workspace) => workspace.name).join(', ')}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <span
                          className={
                            'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ' +
                            (user.isActive
                              ? 'border-green/20 bg-greenSoft text-green'
                              : 'border-red/20 bg-redSoft text-red')
                          }
                        >
                          {user.isActive ? 'Active' : 'Deactivated'}
                        </span>
                        <span className="mt-1 block text-[10px] text-faint">
                          {user.emailVerified ? 'Email verified' : 'Email unverified'}
                        </span>
                      </td>
                      <td className="text-xs">
                        {user.platformRoles.length === 0 ? (
                          <span className="text-faint">—</span>
                        ) : (
                          <span className="flex flex-wrap gap-1">
                            {user.platformRoles.map((role) => (
                              <span
                                key={role}
                                className={
                                  'rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ' +
                                  (role === 'SUPER_ADMIN'
                                    ? 'border-accent/25 bg-[#FBEAE4] text-accentDark'
                                    : role === 'MODERATOR'
                                      ? 'border-green/20 bg-greenSoft text-green'
                                      : 'border-blue/20 bg-blueSoft text-blue')
                                }
                              >
                                {role === 'SUPER_ADMIN' ? 'Super Admin' : role === 'MODERATOR' ? 'Moderator' : 'Support Admin'}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted">{formatDate(user.createdAt, 'UTC')}</td>
                      <td className="whitespace-nowrap text-xs text-muted">
                        {user.lastLoginAt ? formatDate(user.lastLoginAt, 'UTC') : '—'}
                      </td>
                      {canManageUsers ? (
                        <td className="text-right">
                          <div className="flex flex-col items-end gap-2">
                            <UserActiveButton
                              userId={user.userId}
                              name={user.name}
                              email={user.email}
                              isActive={user.isActive}
                              canDeactivate={user.userId !== actor.userId}
                            />
                            {canDelete ? (
                              userBlockers.length > 0 ? (
                                <p className="max-w-[280px] text-left text-[10px] leading-4 text-faint">
                                  {userBlockers.join(' ')}
                                </p>
                              ) : (
                                <UserDeleteButton
                                  userId={user.userId}
                                  name={user.name}
                                  email={user.email}
                                  personalWorkspaceName={user.personalWorkspaceName}
                                />
                              )
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="gmms-card overflow-hidden" aria-label="Platform activity">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-xl tracking-tight text-ink">Platform activity</h2>
          <p className="mt-1 text-xs text-faint">
            Recent platform-staff actions across every workspace: trial changes, free access, workspace and user status
            and staff role changes.
          </p>
        </div>
        {platformAudit.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">No platform activity has been recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="gmms-table min-w-[720px]">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Staff</th>
                  <th>Action</th>
                  <th>Workspace</th>
                </tr>
              </thead>
              <tbody>
                {platformAudit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap text-xs text-muted">
                      {formatDate(entry.createdAt, 'UTC')}
                    </td>
                    <td className="text-xs">
                      <span className="block font-medium text-ink">
                        {entry.actorName ?? entry.actorType}
                      </span>
                      {entry.actorEmail ? (
                        <span className="block text-faint">{entry.actorEmail}</span>
                      ) : null}
                    </td>
                    <td className="font-mono text-[11px] text-ink2">{entry.action}</td>
                    <td className="text-xs text-muted">
                      {entry.workspaceName ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="gmms-card p-5">
        <h2 className="font-display text-lg tracking-tight text-ink">How access changes work</h2>
        <ul className="mt-3 space-y-1.5 text-xs leading-5 text-muted">
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-faint">—</span>
            <span>
              Extending a trial adds days to a still-active trial end date, or to today when the trial has already
              ended, and returns the subscription to Trial.
            </span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-faint">—</span>
            <span>
              A custom end date must be today or later and within ten years; it ends at 23:59 UTC on the chosen date.
            </span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-faint">—</span>
            <span>
              Grant free access sets the subscription active with no trial or period end date. It does not create
              invoices or change the plan price.
            </span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-faint">—</span>
            <span>
              Suspend is a temporary pause: members are blocked and signed out, but the workspace stays in their
              workspace chooser with a Suspended label and can be reactivated at any time.
            </span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-faint">—</span>
            <span>
              Close is a deliberate closure: it requires a reason, removes the workspace from members&rsquo; chooser and
              sign-in landing workspace, blocks access and signs everyone out. Data is kept and a Super Admin can
              reactivate it later.
            </span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-faint">—</span>
            <span>
              Each change records a SubscriptionEvent and an AuditLog entry with actorType PLATFORM_ADMIN and the
              Super Admin user id.
            </span>
          </li>
        </ul>
        <p className="mt-3 text-[11px] text-faint">
          Signed in as {actor.email} ({roleLabel}) · generated{' '}
          {overview.generatedAt.toISOString().replace('T', ' ').slice(0, 19)} UTC
        </p>
      </section>
    </div>
  );
}

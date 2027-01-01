import Link from 'next/link';
import type { Metadata } from 'next';
import { requireCurrentSession } from '@/lib/auth/next';
import { getPlatformActor } from '@/lib/platform/analytics';
import { getPlatformActivityFilterOptions, listPlatformActivity } from '@/lib/platform/workspaces';
import { formatDateTime } from '@/lib/dates';
import { PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Platform activity' };
export const dynamic = 'force-dynamic';

const ACTION_LABELS: Record<string, string> = {
  'platform.trial_extended': 'Trial extended',
  'platform.trial_end_set': 'Trial end date set',
  'platform.free_access_granted': 'Free access granted',
  'platform.workspace_suspended': 'Workspace suspended',
  'platform.workspace_closed': 'Workspace closed',
  'platform.workspace_reactivated': 'Workspace reactivated',
  'platform.workspace_deleted': 'Workspace deleted',
  'platform.user_deactivated': 'User deactivated',
  'platform.user_reactivated': 'User reactivated',
  'platform.user_deleted': 'User deleted',
  'platform.staff_role_granted': 'Staff role granted',
  'platform.staff_role_revoked': 'Staff role revoked'
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

function actionTone(action: string): string {
  if (action.includes('deleted') || action.includes('closed')) return 'border-red/20 bg-redSoft text-red';
  if (action.includes('granted') || action.includes('reactivated')) return 'border-green/20 bg-greenSoft text-green';
  if (action.includes('revoked') || action.includes('deactivated') || action.includes('suspended')) {
    return 'border-amber/25 bg-amberSoft text-[#6E4E14]';
  }
  return 'border-line bg-surface2 text-muted';
}

function preview(value: unknown): string {
  if (value === null || value === undefined) return '—';
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return text.length > 140 ? text.slice(0, 137) + '…' : text;
  } catch {
    return String(value);
  }
}

export default async function PlatformActivityPage({
  searchParams
}: {
  searchParams: Promise<{
    search?: string;
    action?: string;
    workspaceId?: string;
    actorUserId?: string;
    from?: string;
    to?: string;
    page?: string;
  }>;
}) {
  await requireCurrentSession('/platform/activity');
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
            The platform activity log is limited to users holding an active Super Admin, Moderator or Support Admin
            assignment.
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

  const query = await searchParams;
  const [result, options] = await Promise.all([
    listPlatformActivity({
      search: query.search,
      action: query.action,
      workspaceId: query.workspaceId,
      actorUserId: query.actorUserId,
      from: query.from,
      to: query.to,
      page: query.page,
      pageSize: 50
    }),
    getPlatformActivityFilterOptions()
  ]);
  const basePath = '/platform/activity';
  const filterParams = new URLSearchParams();
  if (result.search) filterParams.set('search', result.search);
  if (result.action) filterParams.set('action', result.action);
  if (result.workspaceId) filterParams.set('workspaceId', result.workspaceId);
  if (result.actorUserId) filterParams.set('actorUserId', result.actorUserId);
  if (result.from) filterParams.set('from', result.from);
  if (result.to) filterParams.set('to', result.to);
  const pageHref = (page: number) => {
    const params = new URLSearchParams(filterParams);
    if (page > 1) params.set('page', String(page));
    const suffix = params.toString();
    return suffix ? basePath + '?' + suffix : basePath;
  };
  const exportHref =
    '/platform/activity/export' + (filterParams.toString() ? '?' + filterParams.toString() : '');
  const hasFilters = Boolean(
    result.search || result.action || result.workspaceId || result.actorUserId || result.from || result.to
  );
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.total, result.page * result.pageSize);
  const roleLabel =
    actor.role === 'SUPER_ADMIN' ? 'Super Admin' : actor.role === 'MODERATOR' ? 'Moderator' : 'Support Admin';
  const selectedWorkspaceKnown =
    !result.workspaceId || options.workspaces.some((workspace) => workspace.id === result.workspaceId);
  const selectedActorKnown =
    !result.actorUserId || options.actors.some((option) => option.id === result.actorUserId);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <PageHeader
        overline={'Platform · ' + roleLabel}
        title="Activity log"
        description="Every recorded action across all workspaces, including platform-staff changes. Search and filter by user, action, workspace and date, then export the matching rows as CSV."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={exportHref} className="gmms-button-secondary" download>
              Export CSV
            </a>
            <Link href="/platform/workspaces" className="gmms-button-secondary">
              Workspaces &amp; access
            </Link>
          </div>
        }
      />

      <section className="gmms-card overflow-hidden" aria-label="Global activity log">
        <form
          method="get"
          action={basePath}
          className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-4 sm:px-5"
        >
          <div className="min-w-[200px] flex-1">
            <label htmlFor="activity-search" className="gmms-label">
              Search
            </label>
            <input
              id="activity-search"
              name="search"
              defaultValue={result.search}
              placeholder="User name, email, action or entity"
              className="gmms-input"
            />
          </div>
          <div className="w-full sm:w-44">
            <label htmlFor="activity-action" className="gmms-label">
              Action
            </label>
            <input
              id="activity-action"
              name="action"
              list="activity-action-options"
              defaultValue={result.action}
              placeholder="e.g. trial"
              className="gmms-input"
            />
            <datalist id="activity-action-options">
              {options.actions.map((action) => (
                <option key={action} value={action} />
              ))}
            </datalist>
          </div>
          <div className="w-full sm:w-56">
            <label htmlFor="activity-workspace" className="gmms-label">
              Workspace
            </label>
            <select
              id="activity-workspace"
              name="workspaceId"
              defaultValue={result.workspaceId}
              className="gmms-input"
            >
              <option value="">All workspaces</option>
              {!selectedWorkspaceKnown ? (
                <option value={result.workspaceId}>Workspace {result.workspaceId}</option>
              ) : null}
              {options.workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name} ({workspace.type === 'COMPANY' ? 'Company' : 'Personal'})
                </option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-56">
            <label htmlFor="activity-actor" className="gmms-label">
              User
            </label>
            <select id="activity-actor" name="actorUserId" defaultValue={result.actorUserId} className="gmms-input">
              <option value="">All users</option>
              {!selectedActorKnown ? (
                <option value={result.actorUserId}>User {result.actorUserId}</option>
              ) : null}
              {options.actors.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name} ({option.email})
                </option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-40">
            <label htmlFor="activity-from" className="gmms-label">
              From
            </label>
            <input
              id="activity-from"
              name="from"
              type="date"
              defaultValue={result.from}
              className="gmms-input"
            />
          </div>
          <div className="w-full sm:w-40">
            <label htmlFor="activity-to" className="gmms-label">
              To
            </label>
            <input id="activity-to" name="to" type="date" defaultValue={result.to} className="gmms-input" />
          </div>
          <button type="submit" className="gmms-button">
            Apply
          </button>
          {hasFilters ? (
            <Link href={basePath} className="gmms-button-secondary">
              Clear
            </Link>
          ) : null}
        </form>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-xs text-muted sm:px-5">
          <span>
            {result.total} action{result.total === 1 ? '' : 's'}
            {result.total > 0 ? ' · showing ' + from + '–' + to : ''}
          </span>
          <span className="flex items-center gap-3">
            {result.page > 1 ? (
              <Link href={pageHref(result.page - 1)} className="font-semibold text-ink underline-offset-4 hover:underline">
                Previous
              </Link>
            ) : null}
            <span>
              Page {result.page} of {totalPages}
            </span>
            {result.page < totalPages ? (
              <Link href={pageHref(result.page + 1)} className="font-semibold text-ink underline-offset-4 hover:underline">
                Next
              </Link>
            ) : null}
          </span>
        </div>
        {result.items.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted">No activity matches these filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="gmms-table min-w-[860px]">
              <thead>
                <tr>
                  <th>When (UTC)</th>
                  <th>User</th>
                  <th>Action</th>
                  <th>Workspace</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap text-xs text-muted">
                      {formatDateTime(entry.createdAt, 'UTC')}
                    </td>
                    <td className="text-xs">
                      <span className="block font-medium text-ink">
                        {entry.actorName ?? entry.actorEmail ?? entry.actorType}
                      </span>
                      {entry.actorName && entry.actorEmail ? (
                        <span className="block text-faint">{entry.actorEmail}</span>
                      ) : null}
                      {entry.actorType !== 'USER' ? (
                        <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
                          {entry.actorType.replace(/_/g, ' ').toLowerCase()}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <span
                        className={
                          'inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ' +
                          actionTone(entry.action)
                        }
                      >
                        {actionLabel(entry.action)}
                      </span>
                      <span className="mt-1 block font-mono text-[10px] text-faint">{entry.action}</span>
                    </td>
                    <td className="text-xs text-muted">
                      {entry.workspaceName ??
                        (entry.workspaceId
                          ? entry.workspaceId
                          : entry.action === 'platform.workspace_deleted'
                            ? 'Deleted workspace'
                            : '—')}
                      <span className="mt-0.5 block font-mono text-[10px] text-faint">
                        {entry.entityType}
                        {entry.entityId ? ' · ' + entry.entityId.slice(0, 8) : ''}
                      </span>
                    </td>
                    <td className="max-w-[300px] break-words text-[11px] text-muted">
                      {preview(entry.afterData ?? entry.beforeData)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-[11px] text-faint">
        Signed in as {actor.email} ({roleLabel}) · CSV export includes the current filters
      </p>
    </div>
  );
}

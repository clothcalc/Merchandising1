import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  FOLLOW_UP_CATEGORIES,
  getFollowUpWorklist,
  listFollowUpEntries
} from '@/lib/workflow/followups';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Daily follow-up' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function worklistTone(status: string): string {
  if (status === 'OVERDUE') return 'border-red/20 bg-redSoft text-red';
  if (status === 'DUE_TODAY') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

export default async function FollowUpsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'followup.read', 'module.tna')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const category = first(query.category).toUpperCase();
  const search = first(query.search);
  const daysAhead = Number(first(query.days) || '7');
  const [worklist, entries] = await Promise.all([
    getFollowUpWorklist(session.userId, workspaceId, {
      daysAhead: Number.isFinite(daysAhead) ? daysAhead : 7
    }),
    listFollowUpEntries(session.userId, workspaceId, {
      category: category || null,
      search: search || null,
      currentOnly: true,
      limit: 100
    })
  ]);
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canCreate = canWorkflowPage(access, 'followup.create', 'module.tna', 'write');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Daily follow-up"
        title="Follow-up worklist"
        description={
          'Every order conversation with a next action and due date. Today is ' + worklist.today +
          ' (' + timezone + '); the worklist shows due, overdue and the next ' + worklist.horizon.slice(0, 10) + '.'
        }
        actions={
          <>
            {canCreate ? <Link href={base + '/follow-ups/new'} className="gmms-button">Log a follow-up</Link> : null}
            <Link href={base + '/tna'} className="gmms-button-secondary">T&A board</Link>
          </>
        }
      />

      <section aria-label="Follow-up worklist summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="gmms-card p-5">
          <p className="gmms-label">Overdue</p>
          <p className="mt-1 font-display text-3xl font-semibold text-red">{worklist.summary.overdue}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Due today</p>
          <p className="mt-1 font-display text-3xl font-semibold text-[#6E4E14]">{worklist.summary.dueToday}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Upcoming</p>
          <p className="mt-1 font-display text-3xl font-semibold text-accent">{worklist.summary.upcoming}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Assigned to me</p>
          <p className="mt-1 font-display text-3xl font-semibold text-ink">{worklist.summary.assignedToMe}</p>
        </div>
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Due and overdue</h2>
            <p className="mt-1 text-xs text-faint">Current follow-up entries (corrected entries are replaced by their latest version)</p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="followup-days" className="gmms-label">Horizon (days)</label>
              <input id="followup-days" name="days" type="number" min="0" max="60" defaultValue={daysAhead} className="gmms-input w-24" />
            </div>
            <button type="submit" className="gmms-button-secondary gmms-button-small">Apply</button>
          </form>
        </div>
        {worklist.items.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted sm:px-6">No follow-ups are due or overdue in this window.</p>
        ) : (
          <ul className="divide-y divide-line/70">
            {worklist.items.map((item) => (
              <li key={item.id}>
                <Link href={base + '/follow-ups/' + item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-surface2/70 sm:px-6">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{item.subject}</p>
                    <p className="mt-1 text-xs text-faint">
                      {statusLabel(item.category)} - {item.order.orderNo}
                      {item.productionOrder ? ' / ' + item.productionOrder.productionOrderNo : ''}
                      {item.responsibleName ? ' - ' + item.responsibleName : ''}
                    </p>
                    {item.nextAction ? <p className="mt-1 line-clamp-2 text-xs text-muted">{item.nextAction}</p> : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + worklistTone(item.status)}>
                      {statusLabel(item.status)}
                    </span>
                    <span className="text-xs font-semibold text-ink">{item.nextFollowUpDateString}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Recent follow-up log</h2>
            <p className="mt-1 text-xs text-faint">The latest current entries across orders; open an entry for its full correction history</p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="followup-search" className="gmms-label">Search</label>
              <input id="followup-search" name="search" defaultValue={search} placeholder="Subject, discussion, person" className="gmms-input" />
            </div>
            <div>
              <label htmlFor="followup-category" className="gmms-label">Category</label>
              <select id="followup-category" name="category" defaultValue={category} className="gmms-input">
                <option value="">All categories</option>
                {FOLLOW_UP_CATEGORIES.map((option) => (
                  <option key={option} value={option}>{statusLabel(option)}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          </form>
        </div>
        {entries.length === 0 ? (
          <div className="px-5 py-8 sm:px-6">
            <EmptyState
              title="No follow-up entries yet"
              description="Log what was discussed with the buyer, factory or supplier and set the next action and date so it appears on the daily worklist."
              action={canCreate ? <Link href={base + '/follow-ups/new'} className="gmms-button">Log the first follow-up</Link> : undefined}
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Link href={base + '/follow-ups/' + entry.id} className="block px-5 py-4 hover:bg-surface2/70 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{entry.subject}</p>
                      <p className="mt-1 text-xs text-faint">
                        {statusLabel(entry.category)} - {entry.order.orderNo}
                        {entry.productionOrder ? ' / ' + entry.productionOrder.productionOrderNo : ''}
                        {entry.personContacted ? ' - with ' + entry.personContacted : ''}
                      </p>
                      <p className="mt-1 line-clamp-2 text-sm text-ink2">{entry.discussion}</p>
                      {entry.nextAction ? <p className="mt-1 text-xs text-muted">Next action: {entry.nextAction}</p> : null}
                    </div>
                    <div className="shrink-0 text-right text-xs">
                      <p className="text-faint">{formatDateTime(entry.occurredAt, timezone)}</p>
                      {entry.nextFollowUpDateString ? <p className="mt-1 font-semibold text-ink">Next: {entry.nextFollowUpDateString}</p> : null}
                      {entry.createdByName ? <p className="mt-1 text-faint">{entry.createdByName}</p> : null}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  getTnaBoard,
  TNA_PRIORITIES,
  TNA_SECTIONS,
  type TnaBoardFilters
} from '@/lib/workflow/tna';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'T&A board' };

const VIEWS = [
  { value: 'list', label: 'List' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'gantt', label: 'Gantt' },
  { value: 'timeline', label: 'Timeline' }
] as const;

const DERIVED_STATUSES = [
  'OVERDUE',
  'DUE_TODAY',
  'UPCOMING',
  'IN_PROGRESS',
  'COMPLETED',
  'SKIPPED',
  'NOT_SCHEDULED'
];

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function statusTone(status: string): string {
  if (status === 'OVERDUE') return 'border-red/20 bg-redSoft text-red';
  if (status === 'DUE_TODAY') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (status === 'COMPLETED') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'SKIPPED') return 'border-line bg-surface2 text-muted';
  if (status === 'IN_PROGRESS') return 'border-accent/30 bg-accentSoft text-accent';
  return 'border-line bg-surface2 text-muted';
}

function shortDate(value: string | null): string {
  if (!value) return '-';
  return value;
}

export default async function TnaBoardPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'tna.read', 'module.tna')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }

  const view = ['list', 'calendar', 'gantt', 'timeline'].includes(first(query.view))
    ? first(query.view)
    : 'list';
  const filters: TnaBoardFilters = {
    section: first(query.section) || undefined,
    status: first(query.status) || undefined,
    priority: first(query.priority) || undefined,
    search: first(query.search) || undefined,
    orderId: first(query.orderId) || undefined,
    productionOrderId: first(query.productionOrderId) || undefined,
    worklist: first(query.worklist) === '1',
    assignedToMe: first(query.mine) === '1'
  };
  const board = await getTnaBoard(session.userId, workspaceId, filters);
  const base = '/app/' + workspaceId;
  const canManage = canWorkflowPage(access, 'tna.regenerate', 'module.tna', 'write');
  const canLogFollowUp = canWorkflowPage(access, 'followup.create', 'module.tna', 'write');
  const canTemplates = canWorkflowPage(access, 'tna.read', 'module.tna');

  const queryString = (overrides: Record<string, string | undefined>): string => {
    const params = new URLSearchParams();
    if (overrides.view ?? (view !== 'list' ? view : undefined)) params.set('view', overrides.view ?? view);
    const section = overrides.section ?? filters.section;
    const status = overrides.status ?? filters.status;
    const priority = overrides.priority ?? filters.priority;
    const search = overrides.search ?? filters.search;
    const worklist = overrides.worklist ?? (filters.worklist ? '1' : undefined);
    const mine = overrides.mine ?? (filters.assignedToMe ? '1' : undefined);
    const orderId = overrides.orderId ?? filters.orderId;
    const productionOrderId = overrides.productionOrderId ?? filters.productionOrderId;
    if (section) params.set('section', section);
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (search) params.set('search', search);
    if (worklist) params.set('worklist', worklist);
    if (mine) params.set('mine', mine);
    if (orderId) params.set('orderId', orderId);
    if (productionOrderId) params.set('productionOrderId', productionOrderId);
    const text = params.toString();
    return text ? '?' + text : '';
  };

  const summary = board.summary;
  const earliest = board.gantt.reduce<string | null>((min, row) => {
    const start = row.startDate ?? row.effectiveDate;
    if (!start) return min;
    return !min || start < min ? start : min;
  }, null);
  const latest = board.gantt.reduce<string | null>((max, row) => {
    const end = row.endDate ?? row.effectiveDate;
    if (!end) return max;
    return !max || end > max ? end : max;
  }, null);
  const rangeStart = earliest ? Date.parse(earliest + 'T00:00:00.000Z') : 0;
  const rangeEnd = latest ? Date.parse(latest + 'T00:00:00.000Z') : 0;
  const rangeDays = Math.max(Math.round((rangeEnd - rangeStart) / 86400000) + 1, 1);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="T&A and daily follow-up"
        title="T&A board"
        description={
          'One schedule for every production order: planned, revised and actual dates with delay and critical-path risk. Today is ' +
          board.today + ' (' + board.timeZone + ').'
        }
        actions={
          <>
            {canLogFollowUp ? <Link href={base + '/follow-ups/new'} className="gmms-button">Log a follow-up</Link> : null}
            {canTemplates ? <Link href={base + '/templates'} className="gmms-button-secondary">T&A templates</Link> : null}
            <Link href={base + '/follow-ups'} className="gmms-button-secondary">Follow-up worklist</Link>
          </>
        }
      />

      <section aria-label="T&A summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <div className="gmms-card p-4">
          <p className="gmms-label">Activities</p>
          <p className="mt-1 font-display text-3xl font-semibold text-ink">{summary.total}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Overdue</p>
          <p className="mt-1 font-display text-3xl font-semibold text-red">{summary.overdue}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Due today</p>
          <p className="mt-1 font-display text-3xl font-semibold text-[#6E4E14]">{summary.dueToday}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">In progress</p>
          <p className="mt-1 font-display text-3xl font-semibold text-accent">{summary.inProgress}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Critical at risk</p>
          <p className="mt-1 font-display text-3xl font-semibold text-red">{summary.atRiskActivities}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Approvals waiting</p>
          <p className="mt-1 font-display text-3xl font-semibold text-ink">{summary.approvalsWaiting}</p>
        </div>
      </section>

      <section className="gmms-card p-5 sm:p-6">
        <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label htmlFor="tna-search" className="gmms-label">Search</label>
            <input id="tna-search" name="search" defaultValue={filters.search ?? ''} placeholder="Activity, order, buyer, factory" className="gmms-input" />
          </div>
          <div>
            <label htmlFor="tna-section" className="gmms-label">Section</label>
            <select id="tna-section" name="section" defaultValue={filters.section ?? ''} className="gmms-input">
              <option value="">All sections</option>
              {TNA_SECTIONS.map((section) => (
                <option key={section} value={section}>{statusLabel(section)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tna-status" className="gmms-label">Status</label>
            <select id="tna-status" name="status" defaultValue={filters.status ?? ''} className="gmms-input">
              <option value="">All statuses</option>
              {DERIVED_STATUSES.map((status) => (
                <option key={status} value={status}>{statusLabel(status)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tna-priority" className="gmms-label">Priority</label>
            <select id="tna-priority" name="priority" defaultValue={filters.priority ?? ''} className="gmms-input">
              <option value="">All priorities</option>
              {TNA_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>{statusLabel(priority)}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <input type="hidden" name="view" value={view} />
            <button type="submit" className="gmms-button-secondary gmms-button-small">Apply</button>
            <Link href={base + '/tna' + (view !== 'list' ? '?view=' + view : '')} className="text-xs font-semibold text-muted underline-offset-4 hover:underline">Reset</Link>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-6">
            <Link href={base + '/tna' + queryString({ worklist: first(query.worklist) === '1' ? '' : '1' })} className={filters.worklist ? 'gmms-chip bg-accentSoft text-accent' : 'gmms-chip'}>
              My worklist &amp; exceptions
            </Link>
            <Link href={base + '/tna' + queryString({ mine: first(query.mine) === '1' ? '' : '1' })} className={filters.assignedToMe ? 'gmms-chip bg-accentSoft text-accent' : 'gmms-chip'}>
              Assigned to me
            </Link>
            {board.items.length > 0 ? (
              <span className="text-xs text-faint">
                Showing {board.items.length} of {summary.total} activities
              </span>
            ) : null}
          </div>
        </form>
      </section>

      <nav aria-label="T&A views" className="flex flex-wrap gap-2">
        {VIEWS.map((item) => (
          <Link
            key={item.value}
            href={base + '/tna' + queryString({ view: item.value })}
            className={view === item.value ? 'gmms-button gmms-button-small' : 'gmms-button-secondary gmms-button-small'}
          >
            {item.label}
          </Link>
        ))}
        <span className="ml-auto self-center text-xs text-faint">
          Same data, four views: {board.calendar.length} calendar date(s), {board.gantt.length} Gantt row(s), {board.timeline.length} timeline item(s).
        </span>
      </nav>

      {board.items.length === 0 ? (
        <EmptyState
          title="No T&A activities match this view"
          description={
            canManage
              ? 'Confirm an order to generate its T&A plan automatically, regenerate from a production order, or clear the filters above.'
              : 'Clear the filters or ask a merchandiser to confirm or generate the production order T&A plan.'
          }
          action={<Link href={base + '/orders'} className="gmms-button">Open orders</Link>}
        />
      ) : view === 'list' ? (
        <section className="gmms-card overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
              <tr>
                <th className="px-4 py-3">Effective date</th>
                <th className="px-4 py-3">Activity</th>
                <th className="px-4 py-3">Order / production</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Responsible</th>
                <th className="px-4 py-3">Approval</th>
                <th className="px-4 py-3">Flags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {board.items.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <Link href={base + '/tna/' + item.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                      {shortDate(item.effectiveDate)}
                    </Link>
                    {item.revisedDateString ? <p className="mt-0.5 text-[11px] text-faint">planned {item.plannedDateString ?? '-'} / revised</p> : null}
                    {item.actualDateString ? <p className="mt-0.5 text-[11px] text-green">actual {item.actualDateString}</p> : null}
                  </td>
                  <td className="px-4 py-3">
                    <Link href={base + '/tna/' + item.id} className="font-semibold text-ink underline-offset-4 hover:underline">{item.name}</Link>
                    <p className="mt-0.5 text-xs text-faint">{item.code} - {statusLabel(item.section)} - {item.department}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <Link href={base + '/orders/' + item.orderId} className="font-semibold text-ink underline-offset-4 hover:underline">{item.orderNo}</Link>
                    <p className="mt-0.5 text-faint">{item.productionOrderNo} - {item.factoryName}</p>
                    <p className="mt-0.5 text-faint">{item.buyerName}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + statusTone(item.derivedStatus)}>
                      {statusLabel(item.derivedStatus)}
                    </span>
                    {item.overdueDays > 0 ? <p className="mt-1 text-[11px] font-semibold text-red">{item.overdueDays}d overdue</p> : null}
                    {item.lateCompletionDays > 0 ? <p className="mt-1 text-[11px] text-red">{item.lateCompletionDays}d late</p> : null}
                  </td>
                  <td className="px-4 py-3 text-xs">{statusLabel(item.priority)}</td>
                  <td className="px-4 py-3 text-xs">{item.responsibleName ?? item.assignedMerchandiserName ?? '-'}</td>
                  <td className="px-4 py-3 text-xs">{statusLabel(item.buyerApprovalState)}</td>
                  <td className="px-4 py-3 text-xs">
                    {item.isCritical ? <span className="gmms-chip">Critical path</span> : null}
                    {item.criticalAtRisk ? <span className="ml-1 inline-flex rounded-full border border-red/20 bg-redSoft px-2 py-0.5 text-[11px] font-semibold text-red">At risk</span> : null}
                    {item.threatensShipment ? <span className="ml-1 inline-flex rounded-full border border-amber/30 bg-amberSoft px-2 py-0.5 text-[11px] font-semibold text-[#6E4E14]">Shipment risk</span> : null}
                    {item.phase4Alerts.length > 0 ? (
                      <span className={item.phase4Alerts.some((alert) => alert.severity === 'CRITICAL') ? 'ml-1 inline-flex rounded-full border border-red/20 bg-redSoft px-2 py-0.5 text-[11px] font-semibold text-red' : 'ml-1 inline-flex rounded-full border border-amber/30 bg-amberSoft px-2 py-0.5 text-[11px] font-semibold text-[#6E4E14]'}>
                        {item.phase4Alerts.some((alert) => alert.type === 'APPROVAL') ? 'Approval alert' : 'Material alert'}
                      </span>
                    ) : null}
                    {item.attachments.length > 0 ? <span className="ml-1 text-faint">Attachment</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : view === 'calendar' ? (
        <section className="grid gap-4 lg:grid-cols-2">
          {board.calendar.map((group) => (
            <div key={group.date} className="gmms-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <h2 className="font-display text-lg text-ink">{group.date}</h2>
                <span className="gmms-chip">{group.items.length} due</span>
              </div>
              <ul className="divide-y divide-line/70">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <Link href={base + '/tna/' + item.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 hover:bg-surface2/70">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{item.name}</p>
                        <p className="mt-0.5 text-xs text-faint">{item.orderNo} - {item.productionOrderNo} - {item.code}</p>
                      </div>
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + statusTone(item.derivedStatus)}>
                        {statusLabel(item.derivedStatus)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : view === 'gantt' ? (
        <section className="gmms-card overflow-x-auto p-5 sm:p-6">
          <p className="text-xs text-faint">
            Range {earliest ?? '-'} to {latest ?? '-'} ({rangeDays} day{rangeDays === 1 ? '' : 's'}). Bars use the effective date; overdue critical items are marked red.
          </p>
          <div className="mt-4 min-w-[760px] space-y-2">
            {board.gantt.map((row) => {
              const date = row.endDate ?? row.effectiveDate;
              const offset = date ? Math.round((Date.parse(date + 'T00:00:00.000Z') - rangeStart) / 86400000) : 0;
              const left = Math.max(0, Math.min(100, (offset / rangeDays) * 100));
              const width = Math.max(100 / rangeDays, 2);
              return (
                <div key={row.id} className="grid grid-cols-[minmax(220px,320px)_1fr] items-center gap-3 text-xs">
                  <Link href={base + '/tna/' + row.id} className="truncate font-semibold text-ink underline-offset-4 hover:underline">
                    {row.orderNo} / {row.productionOrderNo} - {row.name}
                  </Link>
                  <div className="relative h-6 rounded bg-surface2">
                    <div
                      className={
                        'absolute top-1 h-4 rounded px-1 text-[10px] font-semibold leading-4 text-white ' +
                        (row.derivedStatus === 'OVERDUE'
                          ? 'bg-red'
                          : row.derivedStatus === 'COMPLETED'
                            ? 'bg-green'
                            : row.derivedStatus === 'DUE_TODAY'
                              ? 'bg-amber'
                              : 'bg-accent')
                      }
                      style={{ left: left + '%', width: 'calc(' + width + '% + 10px)', minWidth: '10px' }}
                      title={(row.effectiveDate ?? 'Not scheduled') + ' - ' + statusLabel(row.derivedStatus)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="gmms-card overflow-hidden">
          <ol className="divide-y divide-line/70">
            {board.timeline.map((item) => (
              <li key={item.id}>
                <Link href={base + '/tna/' + item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-surface2/70 sm:px-6">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{item.name}</p>
                    <p className="mt-1 text-xs text-faint">
                      {item.orderNo} - {item.productionOrderNo} - {item.code}
                      {' '}
                      planned {item.plannedDateString ?? '-'}
                      {item.revisedDateString ? ' - revised ' + item.revisedDateString : ''}
                      {item.actualDateString ? ' - actual ' + item.actualDateString : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.isCritical ? <span className="gmms-chip">Critical</span> : null}
                    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + statusTone(item.derivedStatus)}>
                      {statusLabel(item.derivedStatus)}
                    </span>
                    <span className="text-xs text-faint">{item.effectiveDate ?? '-'}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

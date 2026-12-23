import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { isReportKey } from '@/lib/reports/catalog';
import {
  buildReport,
  loadReportFilterOptions,
  type ReportFilterOptions
} from '@/lib/reports/service';
import {
  describeFilters,
  parseReportFilters,
  parseReportGrouping,
  parseReportPeriod,
  presetRange,
  reportFilterQuery,
  type ReportFilters,
  type ReportGrouping,
  type ReportPeriod
} from '@/lib/reports/filters';
import type { ReportTable } from '@/lib/reports/types';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader, SectionCard } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Reports' };

const PERIOD_OPTIONS: Array<{ value: ReportPeriod; label: string }> = [
  { value: 'ALL', label: 'All time' },
  { value: 'DAY', label: 'Today' },
  { value: 'WEEK', label: 'Last 7 days' },
  { value: 'MONTH', label: 'This month' },
  { value: 'YEAR', label: 'This year' }
];

const GROUPING_OPTIONS: Array<{ value: ReportGrouping; label: string }> = [
  { value: 'DAY', label: 'Daily' },
  { value: 'WEEK', label: 'Weekly' },
  { value: 'MONTH', label: 'Monthly' }
];

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function toneClass(tone: 'default' | 'good' | 'warn' | 'bad' | undefined): string {
  if (tone === 'good') return 'text-green';
  if (tone === 'warn') return 'text-[#6E4E14]';
  if (tone === 'bad') return 'text-red';
  return 'text-ink';
}

function cellText(table: ReportTable, key: string, value: string | number | null): string {
  if (value === null || value === undefined) return '';
  const column = table.columns.find((item) => item.key === key);
  if (!column) return String(value);
  if (column.kind === 'money') {
    const fixed = Number(value).toFixed(2);
    const [whole, cents] = fixed.split('.');
    return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + cents;
  }
  if (column.kind === 'percent') return Number(value).toFixed(2) + '%';
  if (column.kind === 'quantity') {
    const rounded = Math.round(Number(value) * 10000) / 10000;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  }
  return String(value);
}

function FilterBar({
  workspaceId,
  filters,
  options,
  reportKey,
  grouping,
  period
}: {
  workspaceId: string;
  filters: ReportFilters;
  options: ReportFilterOptions;
  reportKey: string;
  grouping: ReportGrouping;
  period: ReportPeriod;
}) {
  return (
    <form
      method="get"
      action={'/app/' + workspaceId + '/reports'}
      className="gmms-card space-y-4 p-4 sm:p-5"
      aria-label="Report filters"
    >
      <input type="hidden" name="report" value={reportKey} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="gmms-label">From</span>
          <input type="date" name="from" defaultValue={filters.from} className="gmms-input mt-1" />
        </label>
        <label className="block">
          <span className="gmms-label">To</span>
          <input type="date" name="to" defaultValue={filters.to} className="gmms-input mt-1" />
        </label>
        <label className="block">
          <span className="gmms-label">Buyer</span>
          <select name="buyerId" defaultValue={filters.buyerId} className="gmms-input mt-1">
            <option value="">All buyers</option>
            {options.buyers.map((buyer) => (
              <option key={buyer.id} value={buyer.id}>{buyer.name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="gmms-label">Factory</span>
          <select name="factoryId" defaultValue={filters.factoryId} className="gmms-input mt-1">
            <option value="">All factories</option>
            {options.factories.map((factory) => (
              <option key={factory.id} value={factory.id}>{factory.name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="gmms-label">Merchandiser</span>
          <select name="merchandiserId" defaultValue={filters.merchandiserId} className="gmms-input mt-1">
            <option value="">All merchandisers</option>
            {options.merchandisers.map((member) => (
              <option key={member.id} value={member.id}>{member.name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="gmms-label">Order</span>
          <select name="orderId" defaultValue={filters.orderId} className="gmms-input mt-1">
            <option value="">All orders</option>
            {options.orders.map((order) => (
              <option key={order.id} value={order.id}>{order.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="gmms-label">Department</span>
          <select name="department" defaultValue={filters.department} className="gmms-input mt-1">
            <option value="">All departments</option>
            {options.departments.map((department) => (
              <option key={department} value={department}>{department}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="gmms-label">Order status</span>
          <select name="status" defaultValue={filters.status} className="gmms-input mt-1">
            <option value="">All statuses</option>
            {options.statuses.map((status) => (
              <option key={status} value={status}>{status.replace(/_/g, ' ').toLowerCase()}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="gmms-label">Search</span>
          <input
            type="search"
            name="search"
            defaultValue={filters.search}
            placeholder="Order, PO, style"
            className="gmms-input mt-1"
          />
        </label>
        <label className="block">
          <span className="gmms-label">Quick period</span>
          <select name="period" defaultValue={period} className="gmms-input mt-1">
            {PERIOD_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="gmms-label">Grouping</span>
          <select name="grouping" defaultValue={grouping} className="gmms-input mt-1">
            {GROUPING_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="gmms-button">Apply filters</button>
        <Link href={'/app/' + workspaceId + '/reports?report=' + reportKey} className="gmms-button-secondary">
          Clear
        </Link>
        <span className="text-xs text-faint">Quick period overwrites the date fields when applied.</span>
      </div>
    </form>
  );
}

function ReportTableCard({ table, workspaceId }: { table: ReportTable; workspaceId: string }) {
  if (table.rows.length === 0) {
    return (
      <SectionCard title={table.title} description={table.dateBasis}>
        <div className="p-8 text-center">
          <p className="text-sm text-muted">{table.emptyMessage}</p>
        </div>
      </SectionCard>
    );
  }
  return (
    <SectionCard title={table.title} description={table.dateBasis}>
      <div className="grid gap-px bg-line/60 sm:grid-cols-2 lg:grid-cols-4">
        {table.summary.map((item) => (
          <div key={item.label} className="bg-paper px-5 py-3">
            <p className="gmms-label">{item.label}</p>
            <p className={'mt-1 font-display text-lg font-semibold ' + toneClass(item.tone)}>{item.value}</p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line bg-surface2/60">
              {table.columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={
                    'whitespace-nowrap px-3 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-faint ' +
                    (column.align === 'right' ? 'text-right' : 'text-left')
                  }
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className="border-b border-line/60 last:border-0 hover:bg-surface2/40">
                {table.columns.map((column) => (
                  <td
                    key={column.key}
                    className={
                      'px-3 py-2 text-ink2 ' + (column.align === 'right' ? 'text-right tabular-nums' : 'text-left')
                    }
                  >
                    {cellText(table, column.key, row[column.key] ?? null)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.currencyTotals.length > 0 ? (
        <div className="border-t border-line px-5 py-3 sm:px-6">
          <p className="gmms-label">Per-currency totals (never summed across currencies)</p>
          <div className="mt-2 flex flex-wrap gap-4">
            {table.currencyTotals.map((totals) => (
              <div key={totals.currency} className="rounded-md border border-line bg-surface2/50 px-3 py-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-faint">{totals.currency}</p>
                <p className="text-xs text-ink2">
                  {totals.orderCount} orders · value {totals.orderValue.toFixed(2)} · received{' '}
                  {totals.confirmedReceived.toFixed(2)} · outstanding {totals.outstanding.toFixed(2)}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 sm:px-6">
        <p className="text-xs text-faint">{table.rows.length} row{table.rows.length === 1 ? '' : 's'}</p>
        <p className="text-xs text-faint">
          <Link href={'/app/' + workspaceId + '/reports?report=' + table.key} className="underline-offset-4 hover:underline">
            Report home
          </Link>
        </p>
      </div>
    </SectionCard>
  );
}

export default async function ReportsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const allowed =
    canAccess(access, { permission: 'report.read', mode: 'read' }) &&
    access.entitlement.features['module.reports']?.enabled === true;
  if (!allowed) {
    return <AccessDenied workspaceId={workspaceId} />;
  }

  const period = parseReportPeriod(query.period);
  const reportKey = isReportKey(first(query.report)) ? first(query.report) : 'buyer-wise';
  const options = await loadReportFilterOptions(session.userId, workspaceId);
  const definition = (() => {
    for (const family of options.families) {
      const match = family.reports.find((report) => report.key === reportKey);
      if (match) return match;
    }
    return options.families[0].reports[0];
  })();

  const preset = period === 'ALL' ? { from: '', to: '' } : presetRange(period, new Date().toISOString().slice(0, 10));
  const filters = parseReportFilters(query, preset);
  const grouping = parseReportGrouping(query.grouping, 'WEEK');

  const bundle = await buildReport({
    userId: session.userId,
    workspaceId,
    filters,
    grouping,
    keys: [reportKey]
  });
  const table = bundle.tables[0];
  const filterSummary = describeFilters(filters, bundle.labels);

  const canExport = access.permissions.has('report.export');
  const exportQuery = reportFilterQuery(filters, { report: reportKey, grouping });

  return (
    <div className="space-y-6">
      <PageHeader
        overline="Reports and exports"
        title={definition.label}
        description="Management, merchandising and commercial reports computed from the live ledger. Totals always reconcile with the underlying transactions, and exports carry the same figures you see here."
        actions={
          canExport ? (
            <>
              <a href={'/api/workspaces/' + workspaceId + '/exports/reports' + exportQuery + (exportQuery ? '&' : '?') + 'format=csv'} className="gmms-button-secondary">
                Export CSV
              </a>
              <a href={'/api/workspaces/' + workspaceId + '/exports/reports' + exportQuery + (exportQuery ? '&' : '?') + 'format=xlsx'} className="gmms-button-secondary">
                Export Excel
              </a>
              <a href={'/api/workspaces/' + workspaceId + '/exports/reports' + exportQuery + (exportQuery ? '&' : '?') + 'format=pdf'} className="gmms-button">
                Export PDF
              </a>
            </>
          ) : undefined
        }
      />

      <nav aria-label="Report families" className="space-y-3">
        {options.families.map((family) => (
          <div key={family.key} className="flex flex-wrap items-center gap-2">
            <span className="w-32 shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
              {family.label}
            </span>
            {family.reports.map((report) => (
              <Link
                key={report.key}
                href={'/app/' + workspaceId + '/reports' + reportFilterQuery(filters, { report: report.key, grouping })}
                className={
                  report.key === reportKey
                    ? 'rounded-full border border-ink bg-ink px-3 py-1 text-xs font-semibold text-paper'
                    : 'rounded-full border border-line bg-surface2 px-3 py-1 text-xs font-semibold text-muted hover:text-ink'
                }
              >
                {report.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <FilterBar
        workspaceId={workspaceId}
        filters={filters}
        options={options}
        reportKey={reportKey}
        grouping={grouping}
        period={period}
      />

      <section aria-label="Applied filters" className="gmms-card flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-xs text-muted sm:px-5">
        <span className="font-semibold text-ink">Applied:</span>
        {filterSummary.map((line) => (
          <span key={line}>{line}</span>
        ))}
        <span className="ml-auto text-faint">Generated {bundle.generatedAt.toISOString().replace('T', ' ').slice(0, 19)} UTC</span>
      </section>

      {bundle.tables.length === 0 ? (
        <EmptyState
          title="No report selected"
          description="Pick a report from the families above to load its figures."
          action={<Link href={'/app/' + workspaceId + '/reports?report=buyer-wise'} className="gmms-button">Open buyer-wise performance</Link>}
        />
      ) : (
        <ReportTableCard table={table} workspaceId={workspaceId} />
      )}

      <p className="text-xs leading-5 text-faint">
        Money is grouped by currency and never converted or summed across currencies. The date filter applies to each
        report&rsquo;s own date basis, shown under the report title.
      </p>
    </div>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  listProductionPlans,
  PRODUCTION_PLAN_STATUSES
} from '@/lib/workflow/production';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Production' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function riskTone(severity: string): string {
  if (severity === 'CRITICAL') return 'border-red/20 bg-redSoft text-red';
  if (severity === 'WARNING') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

export default async function ProductionPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'production_report.read', 'module.production')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = first(query.search);
  const status = first(query.status).toUpperCase();
  const delayedOnly = first(query.delayed) === '1';
  const list = await listProductionPlans(session.userId, workspaceId, {
    search: search || null,
    status: status || null,
    delayedOnly
  });
  const base = '/app/' + workspaceId;
  const canCreate = canWorkflowPage(access, 'production_report.create', 'module.production', 'write');
  const summary = list.summary;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Production monitoring"
        title="Production plans & daily output"
        description={
          'Plans for cutting, sewing, finishing and packing with daily line reports, efficiency, cumulative output and WIP. Today is ' +
          list.today + ' (' + list.timeZone + ').'
        }
        actions={
          <>
            <Link href={base + '/production-orders'} className="gmms-button-secondary">Production orders</Link>
            <Link href={base + '/quality'} className="gmms-button-secondary">Quality</Link>
          </>
        }
      />

      <section aria-label="Production summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {[
          { label: 'Production orders', value: summary.productionOrders, cls: 'text-ink' },
          { label: 'Planned', value: summary.withPlan, cls: 'text-ink' },
          { label: 'No plan', value: summary.noPlan, cls: 'text-muted' },
          { label: 'Active plans', value: summary.activePlans, cls: 'text-accent' },
          { label: 'Delayed / short', value: summary.delayedPlans, cls: 'text-[#6E4E14]' },
          { label: 'Critical risk', value: summary.criticalPlans, cls: 'text-red' },
          { label: "Today's efficiency", value: summary.todayEfficiencyPercent + '%', cls: 'text-ink' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-3xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      <section className="gmms-card p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Production plans</h2>
            <p className="mt-1 text-xs text-faint">Open a production order to create or update its plan, enter daily reports and view progress charts.</p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="production-search" className="gmms-label">Search</label>
              <input id="production-search" name="search" defaultValue={search} placeholder="Production order, order, buyer, factory" className="gmms-input" />
            </div>
            <div>
              <label htmlFor="production-status" className="gmms-label">Plan status</label>
              <select id="production-status" name="status" defaultValue={status} className="gmms-input">
                <option value="">All</option>
                {PRODUCTION_PLAN_STATUSES.map((item) => (
                  <option key={item} value={item}>{statusLabel(item)}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-xs text-muted">
              <input type="checkbox" name="delayed" value="1" defaultChecked={delayedOnly} className="h-4 w-4" />
              Delayed only
            </label>
            <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          </form>
        </div>
      </section>

      {list.items.length === 0 ? (
        <EmptyState
          title="No production orders match this view"
          description={
            canCreate
              ? 'Confirm a factory order or allocate a buying-house production order, then open it to create its production plan.'
              : 'Clear the filters or ask a production team member to create production plans.'
          }
          action={<Link href={base + '/production-orders'} className="gmms-button">Production orders</Link>}
        />
      ) : (
        <section className="gmms-card overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
              <tr>
                <th className="px-4 py-3">Production order</th>
                <th className="px-4 py-3">Order / buyer</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3">Plan / actual</th>
                <th className="px-4 py-3">Efficiency</th>
                <th className="px-4 py-3">WIP / short</th>
                <th className="px-4 py-3">Latest report</th>
                <th className="px-4 py-3">Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {list.items.map(({ productionOrder, plan, riskSeverity }) => (
                <tr key={productionOrder.id} className="align-top hover:bg-surface2/60">
                  <td className="px-4 py-3">
                    <Link href={base + '/production/' + productionOrder.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                      {productionOrder.productionOrderNo}
                    </Link>
                    <p className="mt-0.5 text-xs text-faint">{productionOrder.factory.name}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">
                    <Link href={base + '/orders/' + productionOrder.orderId} className="font-semibold text-ink underline-offset-4 hover:underline">
                      {productionOrder.order.orderNo}
                    </Link>
                    <p className="mt-0.5 text-faint">{productionOrder.order.buyer.name}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {plan ? (
                      <>
                        <span className="font-semibold text-ink">{plan.planNo}</span>
                        <p className="mt-0.5 text-faint">{statusLabel(plan.status)} - ship {plan.plannedShipDate ? plan.plannedShipDate.toISOString().slice(0, 10) : '-'}</p>
                      </>
                    ) : (
                      <span className="text-faint">No plan yet</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {plan ? (
                      <div className="w-36">
                        <div className="h-2 overflow-hidden rounded-full bg-surface2">
                          <div
                            className={plan.risk.severity === 'CRITICAL' ? 'h-full rounded-full bg-red' : plan.risk.severity === 'WARNING' ? 'h-full rounded-full bg-amber' : 'h-full rounded-full bg-accent'}
                            style={{ width: Math.max(0, Math.min(100, plan.progressPercent)) + '%' }}
                          />
                        </div>
                        <p className="mt-1 text-[11px] text-faint">{plan.progressPercent}% of planned qty</p>
                      </div>
                    ) : (
                      <span className="text-xs text-faint">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {plan ? (
                      <>
                        <span className="font-semibold text-ink">{plan.summary.totalActualQuantity}</span> / {plan.summary.totalPlanQuantity}
                      </>
                    ) : '-'}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">{plan ? plan.summary.overallEfficiencyPercent + '%' : '-'}</td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {plan ? (
                      <>
                        <span className={plan.summary.totalWipQuantity > 0 ? 'font-semibold text-red' : 'font-semibold text-green'}>{plan.summary.totalWipQuantity}</span>
                        <span className="block text-faint">{plan.summary.shortfallReportCount} shortfall report(s)</span>
                      </>
                    ) : '-'}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">{plan?.summary.lastReportDate ?? '-'}</td>
                  <td className="px-4 py-3">
                    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + riskTone(riskSeverity)}>
                      {riskSeverity === 'NONE' ? 'On track' : statusLabel(riskSeverity)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

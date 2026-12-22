import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  listDefects,
  listInspections,
  QUALITY_INSPECTION_STATUSES,
  QUALITY_INSPECTION_TYPES
} from '@/lib/workflow/quality';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader, SectionCard } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Quality' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function statusTone(status: string, overdue = false): string {
  if (overdue) return 'border-red/20 bg-redSoft text-red';
  if (status === 'PASS') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'FAIL' || status === 'PENDING_REINSPECTION') return 'border-red/20 bg-redSoft text-red';
  if (status === 'SCHEDULED') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

export default async function QualityPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const canReadInspections = canWorkflowPage(access, 'quality_inspection.read', 'module.quality');
  const canReadDefects = canWorkflowPage(access, 'defect.read', 'module.quality');
  if (!canReadInspections) {
    if (canReadDefects) redirect('/app/' + workspaceId + '/quality/defects');
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = first(query.search);
  const status = first(query.status).toUpperCase();
  const type = first(query.type).toUpperCase();
  const productionOrderId = first(query.productionOrderId);
  const base = '/app/' + workspaceId;
  const list = await listInspections(session.userId, workspaceId, {
    search: search || null,
    status: status || null,
    type: type || null,
    productionOrderId: productionOrderId || null
  });
  const defectSummary = canReadDefects
    ? (
        await listDefects(session.userId, workspaceId, { productionOrderId: productionOrderId || null, limit: 1 })
      ).summary
    : null;
  const canCreate = canWorkflowPage(access, 'quality_inspection.create', 'module.quality', 'write');
  const summary = list.summary;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Quality control"
        title="Inspections & corrective actions"
        description={
          'Fabric, trims, inline, midline and final inspections with AQL, sample size, pass/fail results, corrective actions and re-inspection. Today is ' +
          list.today + '.'
        }
        actions={
          <>
            <Link href={base + '/quality/defects'} className="gmms-button-secondary">Corrective actions</Link>
            <Link href={base + '/risk'} className="gmms-button-secondary">Order risk</Link>
            {canCreate ? <Link href={base + '/quality/new'} className="gmms-button">New inspection</Link> : null}
          </>
        }
      />

      {productionOrderId ? (
        <div className="gmms-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="text-muted">Filtered to one production order.</span>
          <Link href={base + '/quality'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Clear production order filter</Link>
        </div>
      ) : null}

      <section aria-label="Quality summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {[
          { label: 'Inspections', value: summary.total, cls: 'text-ink' },
          { label: 'Scheduled', value: summary.scheduled, cls: 'text-ink' },
          { label: 'Scheduled overdue', value: summary.overdueScheduled, cls: 'text-red' },
          { label: 'Passed', value: summary.passed, cls: 'text-green' },
          { label: 'Failed / pending re-inspection', value: summary.failed, cls: 'text-red' },
          { label: 'Pass rate', value: summary.passRatePercent + '%', cls: 'text-ink' },
          { label: 'Failed final', value: summary.failedFinal, cls: 'text-red' },
          defectSummary
            ? { label: 'Open corrective actions', value: defectSummary.open + defectSummary.inProgress + ' / ' + defectSummary.overdue + ' overdue', cls: 'text-ink' }
            : { label: 'Cancelled', value: summary.cancelled, cls: 'text-muted' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-2xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      <section className="gmms-card p-5 sm:p-6">
        <form method="get" className="flex flex-wrap items-end gap-3">
          {productionOrderId ? <input type="hidden" name="productionOrderId" value={productionOrderId} /> : null}
          <div className="min-w-[220px] flex-1">
            <label htmlFor="quality-search" className="gmms-label">Search</label>
            <input id="quality-search" name="search" defaultValue={search} placeholder="Inspection no, inspector, order, production order" className="gmms-input" />
          </div>
          <div>
            <label htmlFor="quality-type" className="gmms-label">Type</label>
            <select id="quality-type" name="type" defaultValue={type} className="gmms-input">
              <option value="">All types</option>
              {QUALITY_INSPECTION_TYPES.map((item) => (
                <option key={item} value={item}>{statusLabel(item)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="quality-status" className="gmms-label">Status</label>
            <select id="quality-status" name="status" defaultValue={status} className="gmms-input">
              <option value="">All statuses</option>
              {QUALITY_INSPECTION_STATUSES.map((item) => (
                <option key={item} value={item}>{statusLabel(item)}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          <Link href={base + '/quality'} className="gmms-button-secondary gmms-button-small">Reset</Link>
        </form>
      </section>

      {list.items.length === 0 ? (
        <EmptyState
          title="No quality inspections match this view"
          description={
            canCreate
              ? 'Schedule a fabric, trims, inline, midline or final inspection against a production order.'
              : 'Clear the filters or ask a quality team member to schedule inspections.'
          }
          action={canCreate ? <Link href={base + '/quality/new'} className="gmms-button">New inspection</Link> : undefined}
        />
      ) : (
        <SectionCard title="Inspections" description="Sorted by most recently created">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Inspection</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Order / production</th>
                  <th className="px-4 py-3">Scheduled</th>
                  <th className="px-4 py-3">Inspected</th>
                  <th className="px-4 py-3">Lot / qty / sample</th>
                  <th className="px-4 py-3">AQL</th>
                  <th className="px-4 py-3">Defects</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {list.items.map((inspection) => (
                  <tr key={inspection.id} className="align-top hover:bg-surface2/60">
                    <td className="px-4 py-3">
                      <Link href={base + '/quality/' + inspection.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {inspection.inspectionNo}
                      </Link>
                      <p className="mt-0.5 text-xs text-faint">{inspection.inspectorName ?? 'Inspector not assigned'}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{statusLabel(inspection.type)}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <Link href={base + '/orders/' + inspection.order.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {inspection.order.orderNo}
                      </Link>
                      <p className="mt-0.5 text-faint">{inspection.order.buyer.name}</p>
                      <Link href={base + '/production/' + inspection.productionOrder.id} className="mt-0.5 block text-faint underline-offset-4 hover:underline">
                        {inspection.productionOrder.productionOrderNo} / {inspection.productionOrder.factory.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <span className={inspection.isScheduledOverdue ? 'font-semibold text-red' : ''}>
                        {inspection.scheduledDateString ?? '-'}
                      </span>
                      {inspection.isScheduledOverdue ? <span className="block text-[11px] text-red">Overdue</span> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{inspection.inspectionDateString ?? '-'}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {inspection.lotQuantity ? inspection.lotQuantity.toString() : '-'} /{' '}
                      {inspection.inspectionQuantity ? inspection.inspectionQuantity.toString() : '-'} /{' '}
                      {inspection.sampleSize ?? '-'}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{inspection.aqlStandard ?? '-'}</td>
                    <td className="px-4 py-3 text-xs text-muted">{inspection._count.defects}</td>
                    <td className="px-4 py-3">
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + statusTone(inspection.status, inspection.isScheduledOverdue)}>
                        {statusLabel(inspection.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}

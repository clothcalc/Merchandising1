import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { DEFECT_SEVERITIES, DEFECT_STATUSES, listDefects, qualityStatusLabel } from '@/lib/workflow/quality';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader, SectionCard } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Corrective actions' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function severityTone(severity: string): string {
  if (severity === 'CRITICAL') return 'border-red/20 bg-redSoft text-red';
  if (severity === 'MAJOR') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

function defectStatusTone(status: string, overdue: boolean): string {
  if (overdue) return 'border-red/20 bg-redSoft text-red';
  if (status === 'CLOSED' || status === 'RESOLVED') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'CANCELLED') return 'border-line bg-surface2 text-muted';
  return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
}

export default async function DefectsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'defect.read', 'module.quality')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = first(query.search);
  const status = first(query.status).toUpperCase();
  const severity = first(query.severity).toUpperCase();
  const overdueOnly = first(query.overdue) === '1';
  const base = '/app/' + workspaceId;
  const list = await listDefects(session.userId, workspaceId, {
    search: search || null,
    status: status || null,
    severity: severity || null,
    overdueOnly
  });
  const summary = list.summary;
  const canReadInspections = canWorkflowPage(access, 'quality_inspection.read', 'module.quality');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Quality control"
        title="Defects & corrective actions"
        description={
          'Corrective actions raised from failed inspections with severity, due dates, responsibility, re-inspection dates and closure. Today is ' +
          list.today + '.'
        }
        actions={
          <>
            <Link href={base + '/quality'} className="gmms-button-secondary">Inspections</Link>
            <Link href={base + '/risk'} className="gmms-button-secondary">Order risk</Link>
          </>
        }
      />

      <section aria-label="Corrective action summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {[
          { label: 'Total actions', value: summary.total, cls: 'text-ink' },
          { label: 'Open', value: summary.open, cls: 'text-ink' },
          { label: 'In progress', value: summary.inProgress, cls: 'text-ink' },
          { label: 'Resolved', value: summary.resolved, cls: 'text-green' },
          { label: 'Closed', value: summary.closed, cls: 'text-muted' },
          { label: 'Overdue', value: summary.overdue, cls: 'text-red' },
          { label: 'Critical open', value: summary.criticalOpen, cls: 'text-red' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-2xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      <section className="gmms-card p-5 sm:p-6">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="defect-search" className="gmms-label">Search</label>
            <input id="defect-search" name="search" defaultValue={search} placeholder="Code, description, corrective action, order" className="gmms-input" />
          </div>
          <div>
            <label htmlFor="defect-severity" className="gmms-label">Severity</label>
            <select id="defect-severity" name="severity" defaultValue={severity} className="gmms-input">
              <option value="">All severities</option>
              {DEFECT_SEVERITIES.map((item) => (
                <option key={item} value={item}>{statusLabel(item)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="defect-status" className="gmms-label">Status</label>
            <select id="defect-status" name="status" defaultValue={status} className="gmms-input">
              <option value="">All statuses</option>
              {DEFECT_STATUSES.map((item) => (
                <option key={item} value={item}>{statusLabel(item)}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-xs text-muted">
            <input type="checkbox" name="overdue" value="1" defaultChecked={overdueOnly} className="h-4 w-4" />
            Overdue only
          </label>
          <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          <Link href={base + '/quality/defects'} className="gmms-button-secondary gmms-button-small">Reset</Link>
        </form>
      </section>

      {list.items.length === 0 ? (
        <EmptyState
          title="No corrective actions match this view"
          description="Failed inspections create corrective actions automatically, or add one from an inspection record."
          action={<Link href={base + '/quality'} className="gmms-button">Go to inspections</Link>}
        />
      ) : (
        <SectionCard title="Corrective action register" description="Sorted by most recently created">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Defect</th>
                  <th className="px-4 py-3">Inspection</th>
                  <th className="px-4 py-3">Order / production</th>
                  <th className="px-4 py-3">Severity</th>
                  <th className="px-4 py-3">Due / re-inspection</th>
                  <th className="px-4 py-3">Responsible</th>
                  <th className="px-4 py-3">Corrective action</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {list.items.map((defect) => (
                  <tr key={defect.id} className="align-top hover:bg-surface2/60">
                    <td className="px-4 py-3">
                      <Link href={base + '/quality/defects/' + defect.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {defect.code}
                      </Link>
                      <p className="mt-0.5 max-w-xs text-xs text-muted">{defect.description}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {canReadInspections ? (
                        <Link href={base + '/quality/' + defect.inspection.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                          {defect.inspection.inspectionNo}
                        </Link>
                      ) : (
                        defect.inspection.inspectionNo
                      )}
                      <p className="mt-0.5 text-faint">{qualityStatusLabel(defect.inspection.type)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <Link href={base + '/orders/' + defect.order.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {defect.order.orderNo}
                      </Link>
                      <p className="mt-0.5 text-faint">{defect.order.buyer.name}</p>
                      <p className="mt-0.5 text-faint">
                        {defect.productionOrder.productionOrderNo} / {defect.productionOrder.factory.name}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + severityTone(defect.severity)}>
                        {qualityStatusLabel(defect.severity)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <span className={defect.overdue.isOverdue ? 'font-semibold text-red' : ''}>{defect.dueDateString}</span>
                      {defect.overdue.isOverdue ? <span className="block text-[11px] text-red">{defect.overdue.overdueDays}d overdue</span> : null}
                      {defect.reInspectionDateString ? <span className="block text-faint">Re-inspect {defect.reInspectionDateString}</span> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{defect.responsibleName ?? defect.responsibleParty ?? '-'}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <span className="line-clamp-3 max-w-xs">{defect.correctiveAction}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + defectStatusTone(defect.status, defect.overdue.isOverdue)}>
                        {qualityStatusLabel(defect.status)}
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

import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import {
  getProductionPlanOverview,
  PRODUCTION_PLAN_STATUSES,
  PRODUCTION_SECTIONS,
  productionStatusLabel
} from '@/lib/workflow/production';
import { listOrderTimeline } from '@/lib/workflow/timeline';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader, SectionCard } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { PlanLinesEditor, type PlanLineEditorValue } from '@/components/forms/plan-lines-editor';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { ProductionChart } from '@/components/workflow/production-chart';
import { TimelineList } from '@/components/workflow/timeline-list';
import {
  closeProductionReportAction,
  createProductionPlanAction,
  createProductionReportAction,
  updateProductionPlanAction,
  updateProductionReportAction
} from '@/app/actions/phase5';

export const metadata: Metadata = { title: 'Production plan' };

function riskTone(severity: string): string {
  if (severity === 'CRITICAL') return 'border-red/20 bg-redSoft text-red';
  if (severity === 'WARNING') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

function num(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

export default async function ProductionPlanDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; productionOrderId: string }>;
}) {
  const { workspaceId, productionOrderId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'production_report.read', 'module.production')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let overview: Awaited<ReturnType<typeof getProductionPlanOverview>>;
  try {
    overview = await getProductionPlanOverview(session.userId, workspaceId, productionOrderId);
  } catch {
    notFound();
  }
  const { productionOrder, plan, today, timeZone } = overview;
  const base = '/app/' + workspaceId;
  const canCreatePlan = canWorkflowPage(access, 'production_report.create', 'module.production', 'write');
  const canUpdate = canWorkflowPage(access, 'production_report.update', 'module.production', 'write');
  const canCloseReport = canWorkflowPage(access, 'production_report.close', 'module.production', 'write');
  const canCreateReport = canCreatePlan;
  const planEditable = !!plan && plan.status !== 'CANCELLED';
  let timeline: Awaited<ReturnType<typeof listOrderTimeline>> = [];
  if (access.permissions.has('order.read') && access.entitlement.features['module.orders']?.enabled) {
    try {
      timeline = await listOrderTimeline(session.userId, workspaceId, productionOrder.orderId, 60);
    } catch {
      timeline = [];
    }
  }

  const lineEditorDefaults: PlanLineEditorValue[] | undefined = plan
    ? plan.lines.map((line) => ({
        section: line.section,
        lineName: line.lineName,
        plannedQuantity: num(line.plannedQuantity),
        targetEfficiencyPercent: num(line.targetEfficiencyPercent),
        plannedStartDate: line.plannedStartDateString ?? '',
        plannedEndDate: line.plannedEndDateString ?? '',
        remarks: line.remarks ?? ''
      }))
    : undefined;

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Production order ' + productionOrder.productionOrderNo}
        title={
          plan
            ? 'Production plan ' + plan.planNo
            : 'Create a production plan for ' + productionOrder.productionOrderNo
        }
        description={
          'Order ' + productionOrder.order.orderNo + ' / buyer ' + productionOrder.order.buyer.name +
          ' / factory ' + productionOrder.factory.name + '. Today is ' + today + ' (' + timeZone + ').'
        }
        actions={
          <>
            <Link href={base + '/production'} className="gmms-button-secondary">All production plans</Link>
            <Link href={base + '/production-orders'} className="gmms-button-secondary">Production orders</Link>
            <Link href={base + '/orders/' + productionOrder.orderId} className="gmms-button-secondary">Open order</Link>
            {access.entitlement.features['module.quality']?.enabled && access.permissions.has('quality_inspection.read') ? (
              <Link href={base + '/quality?productionOrderId=' + productionOrder.id} className="gmms-button-secondary">Quality inspections</Link>
            ) : null}
            {canCreatePlan ? (
              <Link href={base + '/quality/new?productionOrderId=' + productionOrder.id} className="gmms-button-secondary">Schedule inspection</Link>
            ) : null}
          </>
        }
      />

      {!plan ? (
        canCreatePlan ? (
          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Plan cutting, sewing, finishing and packing</h2>
            <p className="mt-1 text-xs text-faint">
              Allocate lines per section with planned quantities, target efficiency and dates. One plan is kept per production order; cancelled plans cannot receive reports.
            </p>
            <ActionForm action={createProductionPlanAction.bind(null, workspaceId)} className="mt-5 space-y-5">
              <input type="hidden" name="productionOrderId" value={productionOrder.id} />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <TextField name="plannedStartDate" label="Plan start date" type="date" defaultValue={today} />
                <TextField name="plannedShipDate" label="Planned ship date" type="date" />
                <SelectField
                  name="status"
                  label="Status"
                  defaultValue="DRAFT"
                  options={PRODUCTION_PLAN_STATUSES.filter((item) => item !== 'CANCELLED' && item !== 'COMPLETED').map((item) => ({
                    value: item,
                    label: productionStatusLabel(item)
                  }))}
                />
                <TextField name="notes" label="Plan notes" maxLength={3000} />
              </div>
              <PlanLinesEditor />
              <SubmitButton>Create production plan</SubmitButton>
            </ActionForm>
          </section>
        ) : (
          <section className="gmms-card p-8 text-center sm:p-10">
            <h2 className="font-display text-xl font-semibold text-ink">No production plan yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Ask a production team member with plan creation access to allocate lines and planned quantities.
            </p>
          </section>
        )
      ) : (
        <>
          <section aria-label="Production summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            {[
              { label: 'Plan status', value: productionStatusLabel(plan.status), cls: 'text-ink text-xl' },
              { label: 'Planned qty', value: plan.plannedLineTotal, cls: 'text-ink' },
              { label: 'Reported actual', value: plan.summary.totalActualQuantity, cls: 'text-ink' },
              { label: 'Progress', value: plan.progressPercent + '%', cls: 'text-accent' },
              { label: 'Overall efficiency', value: plan.summary.overallEfficiencyPercent + '%', cls: plan.risk.lowEfficiency ? 'text-red' : 'text-ink' },
              { label: 'WIP / short', value: plan.summary.totalWipQuantity, cls: plan.summary.totalWipQuantity > 0 ? 'text-red' : 'text-green' },
              { label: 'Planned ship', value: plan.plannedShipDate ? plan.plannedShipDate.toISOString().slice(0, 10) : '-', cls: 'text-ink text-xl' }
            ].map((card) => (
              <div key={card.label} className="gmms-card p-4">
                <p className="gmms-label">{card.label}</p>
                <p className={'mt-1 font-display text-3xl font-semibold ' + card.cls}>{card.value}</p>
              </div>
            ))}
          </section>

          <section className="gmms-card flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
            <div>
              <p className="gmms-label">Production risk</p>
              <p className="mt-2 flex flex-wrap items-center gap-2">
                <span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + riskTone(plan.risk.severity)}>
                  {plan.risk.severity === 'NONE' ? 'On track' : statusLabel(plan.risk.severity)}
                </span>
                <span className="text-sm text-muted">{plan.risk.message}</span>
              </p>
              <p className="mt-2 text-xs text-faint">
                {plan.summary.reportCount} report(s), {plan.summary.shortfallReportCount} shortfall report(s)
                {plan.targetEfficiencyPercent !== null ? ', weighted target efficiency ' + plan.targetEfficiencyPercent + '%' : ''}
                {plan.notes ? ' - ' + plan.notes : ''}
              </p>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-faint">{plan.planNo}</span>
          </section>

          <SectionCard
            title="Plan vs actual"
            description="Daily plan and actual output with cumulative actual output from recorded production reports"
          >
            <div className="p-5 sm:p-6">
              <ProductionChart points={plan.dailySeries} />
            </div>
          </SectionCard>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.9fr)]">
            <div className="space-y-6">
              {plan.sections.map((section) => (
                <SectionCard
                  key={section.section}
                  title={productionStatusLabel(section.section)}
                  description={
                    'Planned ' + section.plannedQuantity + ' pcs - actual ' + section.summary.totalActualQuantity +
                    ' - efficiency ' + section.summary.overallEfficiencyPercent + '%' +
                    (section.targetEfficiencyPercent !== null ? ' (target ' + section.targetEfficiencyPercent + '%)' : '') +
                    ' - WIP ' + section.summary.totalWipQuantity
                  }
                  actions={
                    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + riskTone(section.risk.severity)}>
                      {section.risk.severity === 'NONE' ? 'On track' : statusLabel(section.risk.severity)}
                    </span>
                  }
                >
                  <div className="overflow-x-auto border-b border-line">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="bg-surface2/60 text-[11px] uppercase tracking-wide text-faint">
                        <tr>
                          <th className="px-4 py-2.5">Line</th>
                          <th className="px-4 py-2.5">Planned qty</th>
                          <th className="px-4 py-2.5">Target eff.</th>
                          <th className="px-4 py-2.5">Start</th>
                          <th className="px-4 py-2.5">End</th>
                          <th className="px-4 py-2.5">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line/70">
                        {section.lines.map((line) => (
                          <tr key={line.id}>
                            <td className="px-4 py-2.5 font-semibold text-ink">{line.lineName}</td>
                            <td className="px-4 py-2.5 tabular-nums text-ink">{line.plannedQuantity}</td>
                            <td className="px-4 py-2.5 text-muted">{line.targetEfficiencyPercent !== null ? line.targetEfficiencyPercent + '%' : '-'}</td>
                            <td className="px-4 py-2.5 text-muted">{line.plannedStartDateString ?? '-'}</td>
                            <td className="px-4 py-2.5 text-muted">{line.plannedEndDateString ?? '-'}</td>
                            <td className="px-4 py-2.5 text-muted">{line.remarks ?? '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {section.reports.length === 0 ? (
                    <p className="px-5 py-4 text-sm text-muted sm:px-6">No daily reports recorded for this section yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[760px] text-left text-xs">
                        <thead className="bg-surface2/40 text-[11px] uppercase tracking-wide text-faint">
                          <tr>
                            <th className="px-4 py-2.5">Date</th>
                            <th className="px-4 py-2.5">Line</th>
                            <th className="px-4 py-2.5">Plan</th>
                            <th className="px-4 py-2.5">Actual</th>
                            <th className="px-4 py-2.5">Eff.</th>
                            <th className="px-4 py-2.5">Cum. WIP</th>
                            <th className="px-4 py-2.5">Downtime / reason</th>
                            <th className="px-4 py-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/70">
                          {section.reports.map((report) => (
                            <tr key={report.id} className="align-top">
                              <td className="px-4 py-2.5 text-muted">{report.reportDateString}</td>
                              <td className="px-4 py-2.5 text-ink">{report.lineName ?? '-'}</td>
                              <td className="px-4 py-2.5 tabular-nums text-ink">{report.planQuantityNumber}</td>
                              <td className="px-4 py-2.5 tabular-nums font-semibold text-ink">{report.actualQuantityNumber}</td>
                              <td className={'px-4 py-2.5 tabular-nums font-semibold ' + (report.isShortfall ? 'text-red' : 'text-green')}>{report.efficiencyPercent}%</td>
                              <td className="px-4 py-2.5 tabular-nums text-muted">{report.cumulativeWipQuantity}</td>
                              <td className="px-4 py-2.5 text-muted">
                                {report.downtimeMinutes} min{report.delayReason ? ' - ' + report.delayReason : ''}
                              </td>
                              <td className="px-4 py-2.5">
                                <span className="gmms-chip">{statusLabel(report.status)}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </SectionCard>
              ))}

              <SectionCard
                title="Daily production reports"
                description="Edit open reports, close reports to lock them, and record downtime or delay reasons"
              >
                {plan.reports.length === 0 ? (
                  <p className="px-5 py-4 text-sm text-muted sm:px-6">No reports yet. Add the first daily report from the panel on the right.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {plan.reports.slice().reverse().map((report) => (
                      <li key={report.id} className="px-5 py-4 sm:px-6">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-ink">
                              {report.reportNo} - {report.reportDateString} - {productionStatusLabel(report.section)}
                              {report.lineName ? ' / ' + report.lineName : ''}
                            </p>
                            <p className="mt-0.5 text-xs text-faint">
                              Plan {report.planQuantityNumber} / actual {report.actualQuantityNumber} ({report.efficiencyPercent}%)
                              {report.manpower !== null ? ' - manpower ' + report.manpower : ''}
                              {' - working ' + report.workingMinutes + ' min, downtime ' + report.downtimeMinutes + ' min'}
                              {report.delayReason ? ' - delay: ' + report.delayReason : ''}
                            </p>
                            {report.remarks ? <p className="mt-0.5 text-xs text-muted">{report.remarks}</p> : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="gmms-chip">{statusLabel(report.status)}</span>
                            {report.status === 'OPEN' && canCloseReport ? (
                              <InlineActionForm
                                action={closeProductionReportAction.bind(null, workspaceId, report.id)}
                                label="Close report"
                                confirmMessage="Close this daily report? Closed reports cannot be edited."
                              />
                            ) : null}
                          </div>
                        </div>
                        {report.status === 'OPEN' && canUpdate ? (
                          <details className="mt-3">
                            <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Edit report</summary>
                            <ActionForm
                              action={updateProductionReportAction.bind(null, workspaceId, report.id)}
                              className="mt-3 space-y-3"
                            >
                              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                                <TextField name="reportDate" label="Report date" type="date" defaultValue={report.reportDateString} />
                                <SelectField
                                  name="section"
                                  label="Section"
                                  defaultValue={report.section}
                                  options={PRODUCTION_SECTIONS.map((section) => ({ value: section, label: productionStatusLabel(section) }))}
                                />
                                <TextField name="lineName" label="Line name" defaultValue={report.lineName ?? ''} />
                                <TextField name="planQuantity" label="Plan quantity" type="number" step="0.0001" min="0" defaultValue={report.planQuantityNumber} />
                                <TextField name="actualQuantity" label="Actual quantity" type="number" step="0.0001" min="0" defaultValue={report.actualQuantityNumber} />
                                <TextField name="manpower" label="Manpower" type="number" min="0" defaultValue={num(report.manpower)} />
                                <TextField name="workingMinutes" label="Working minutes" type="number" min="1" max="1440" defaultValue={report.workingMinutes} />
                                <TextField name="downtimeMinutes" label="Downtime minutes" type="number" min="0" max="1440" defaultValue={report.downtimeMinutes} />
                                <TextField name="delayReason" label="Delay reason" defaultValue={report.delayReason ?? ''} />
                                <TextField name="remarks" label="Remarks" defaultValue={report.remarks ?? ''} />
                              </div>
                              <SubmitButton className="gmms-button-secondary gmms-button-small">Save report</SubmitButton>
                            </ActionForm>
                          </details>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            </div>

            <div className="space-y-6">
              {canCreateReport && planEditable ? (
                <section className="gmms-card p-5 sm:p-6">
                  <h2 className="font-display text-xl tracking-tight text-ink">Record daily report</h2>
                  <p className="mt-1 text-xs text-faint">
                    Report plan vs actual per section and line. A delay reason is required when actual is below plan.
                  </p>
                  <ActionForm action={createProductionReportAction.bind(null, workspaceId)} className="mt-4 space-y-3">
                    <input type="hidden" name="productionOrderId" value={productionOrder.id} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <TextField name="reportDate" label="Report date" type="date" defaultValue={today} />
                      <SelectField
                        name="section"
                        label="Section"
                        required
                        defaultValue={plan.sections[0]?.section ?? 'CUTTING'}
                        options={(plan.sections.length > 0 ? plan.sections.map((item) => item.section) : PRODUCTION_SECTIONS).map((section) => ({
                          value: section,
                          label: productionStatusLabel(section)
                        }))}
                      />
                      <TextField name="lineName" label="Line name" placeholder="Optional - defaults to section line" />
                      <TextField name="planQuantity" label="Plan quantity" type="number" step="0.0001" min="0" required />
                      <TextField name="actualQuantity" label="Actual quantity" type="number" step="0.0001" min="0" required />
                      <TextField name="manpower" label="Manpower" type="number" min="0" />
                      <TextField name="workingMinutes" label="Working minutes" type="number" min="1" max="1440" defaultValue="480" />
                      <TextField name="downtimeMinutes" label="Downtime minutes" type="number" min="0" max="1440" defaultValue="0" />
                    </div>
                    <TextAreaField name="delayReason" label="Delay / downtime reason" rows={2} hint="Required whenever actual quantity is below plan quantity." />
                    <TextAreaField name="remarks" label="Remarks" rows={2} />
                    <SubmitButton>Record daily report</SubmitButton>
                  </ActionForm>
                </section>
              ) : null}

              {canUpdate && planEditable ? (
                <section className="gmms-card p-5 sm:p-6">
                  <h2 className="font-display text-xl tracking-tight text-ink">Update plan</h2>
                  <p className="mt-1 text-xs text-faint">Change plan status, dates, notes or revise the section line allocation.</p>
                  <ActionForm action={updateProductionPlanAction.bind(null, workspaceId, plan.id)} className="mt-4 space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <SelectField
                        name="status"
                        label="Plan status"
                        defaultValue={plan.status}
                        options={PRODUCTION_PLAN_STATUSES.map((item) => ({ value: item, label: productionStatusLabel(item) }))}
                      />
                      <TextField name="plannedStartDate" label="Plan start date" type="date" defaultValue={isoDateInput(plan.plannedStartDate)} />
                      <TextField name="plannedShipDate" label="Planned ship date" type="date" defaultValue={isoDateInput(plan.plannedShipDate)} />
                    </div>
                    <TextAreaField name="notes" label="Plan notes" rows={2} defaultValue={plan.notes} />
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Revise section lines</summary>
                      <div className="mt-4">
                        <PlanLinesEditor defaultLines={lineEditorDefaults} />
                      </div>
                    </details>
                    <SubmitButton className="gmms-button-secondary">Save plan changes</SubmitButton>
                  </ActionForm>
                </section>
              ) : null}

              {timeline.length > 0 ? (
                <section className="gmms-card overflow-hidden">
                  <div className="border-b border-line px-5 py-4 sm:px-6">
                    <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
                    <p className="mt-1 text-xs text-faint">Audit trail for this order and its production orders</p>
                  </div>
                  <TimelineList events={timeline} timezone={timeZone} />
                </section>
              ) : null}
            </div>
          </div>
        </>
      )}

      {!plan && timeline.length > 0 ? (
        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4 sm:px-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
            <p className="mt-1 text-xs text-faint">Audit trail for this order and its production orders</p>
          </div>
          <TimelineList events={timeline} timezone={timeZone} />
        </section>
      ) : null}
    </div>
  );
}

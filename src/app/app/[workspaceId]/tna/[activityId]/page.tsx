import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import {
  getTnaActivity,
  TNA_APPROVAL_STATES,
  TNA_PRIORITIES,
  TNA_STATUSES
} from '@/lib/workflow/tna';
import { listWorkspaceMemberOptions } from '@/lib/workflow/shared';
import { listDocumentsForTarget } from '@/lib/workflow/documents';
import { listFollowUpEntries } from '@/lib/workflow/followups';
import { getOrder } from '@/lib/workflow/orders';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { TimelineList } from '@/components/workflow/timeline-list';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { updateTnaActivityAction } from '@/app/actions/phase3';

export const metadata: Metadata = { title: 'T&A activity' };

function statusTone(status: string): string {
  if (status === 'OVERDUE') return 'border-red/20 bg-redSoft text-red';
  if (status === 'DUE_TODAY') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (status === 'COMPLETED') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'SKIPPED') return 'border-line bg-surface2 text-muted';
  if (status === 'IN_PROGRESS') return 'border-accent/30 bg-accentSoft text-accent';
  return 'border-line bg-surface2 text-muted';
}

function formatSnapshot(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export default async function TnaActivityPage({
  params
}: {
  params: Promise<{ workspaceId: string; activityId: string }>;
}) {
  const { workspaceId, activityId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'tna.read', 'module.tna')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let detail: Awaited<ReturnType<typeof getTnaActivity>>;
  try {
    detail = await getTnaActivity(session.userId, workspaceId, activityId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canUpdate = canWorkflowPage(access, 'tna.update', 'module.tna', 'write');
  const canApprove = access.permissions.has('tna.approve');
  const canUpload = canWorkflowPage(access, 'document.upload', 'module.tna', 'write');
  const members = await listWorkspaceMemberOptions(workspaceId);
  let documents: Array<{ id: string; title: string; versionCount: number }> = [];
  try {
    documents = await listDocumentsForTarget(session.userId, workspaceId, 'TNA_ACTIVITY', activityId);
    documents = documents.map((doc) => ({ id: doc.id, title: doc.title, versionCount: doc.versionCount }));
  } catch {
    documents = [];
  }
  let orderTimeline: Awaited<ReturnType<typeof getOrder>> | null = null;
  try {
    orderTimeline = await getOrder(session.userId, workspaceId, detail.orderId);
  } catch {
    orderTimeline = null;
  }
  let followUps: Awaited<ReturnType<typeof listFollowUpEntries>> = [];
  if (canWorkflowPage(access, 'followup.read', 'module.tna')) {
    try {
      followUps = await listFollowUpEntries(session.userId, workspaceId, {
        productionOrderId: detail.productionOrderId,
        currentOnly: true,
        limit: 10
      });
    } catch {
      followUps = [];
    }
  }
  const attachmentOptions = documents.map((doc) => ({
    value: doc.id,
    label: doc.title + ' (' + doc.versionCount + ' version' + (doc.versionCount === 1 ? '' : 's') + ')'
  }));

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'T&A activity - ' + detail.code}
        title={detail.name}
        description={
          'Order ' + detail.order.orderNo + ' / production ' + detail.productionOrder.productionOrderNo +
          ' / factory ' + detail.productionOrder.factory.name + ' / buyer ' + detail.order.buyer.name +
          '. Section ' + statusLabel(detail.section) + ', department ' + detail.department + '.'
        }
        actions={
          <>
            <Link href={base + '/tna' + '?orderId=' + detail.orderId} className="gmms-button-secondary">Order T&A board</Link>
            <Link href={base + '/orders/' + detail.orderId} className="gmms-button-secondary">Open order</Link>
            <Link href={base + '/follow-ups/new?orderId=' + detail.orderId + '&productionOrderId=' + detail.productionOrderId} className="gmms-button">Log follow-up</Link>
          </>
        }
      />

      <section className="grid gap-4 lg:grid-cols-4">
        <div className="gmms-card p-5">
          <p className="gmms-label">Derived status</p>
          <p className="mt-2">
            <span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + statusTone(detail.derivedStatus)}>
              {statusLabel(detail.derivedStatus)}
            </span>
          </p>
          <p className="mt-3 text-xs text-faint">Recorded status: {statusLabel(detail.status)}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Dates</p>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted">Planned</dt><dd className="font-medium text-ink">{detail.plannedDateString ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Revised</dt><dd className="font-medium text-ink">{detail.revisedDateString ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Actual</dt><dd className="font-medium text-ink">{detail.actualDateString ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Effective</dt><dd className="font-semibold text-ink">{detail.effectiveDate ?? '-'}</dd></div>
          </dl>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Delay and risk</p>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted">Overdue days</dt><dd className="font-medium text-ink">{detail.overdueDays}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Late completion</dt><dd className="font-medium text-ink">{detail.lateCompletionDays}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Projected finish</dt><dd className="font-medium text-ink">{detail.projectedFinishDate ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Critical path</dt><dd className="font-medium text-ink">{detail.isCritical ? 'Yes' : 'No'}</dd></div>
          </dl>
          {detail.criticalAtRisk ? <p className="mt-3 text-xs font-semibold text-red">Flagged as blocking the shipment.</p> : null}
          {detail.threatensShipment && !detail.criticalAtRisk ? <p className="mt-3 text-xs font-semibold text-[#6E4E14]">Projected to finish after shipment.</p> : null}
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Responsibility</p>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted">Responsible</dt><dd className="text-right font-medium text-ink">{detail.responsibleName ?? 'Assigned merchandiser'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Priority</dt><dd className="font-medium text-ink">{statusLabel(detail.priority)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Buyer approval</dt><dd className="font-medium text-ink">{statusLabel(detail.buyerApprovalState)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Depends on</dt><dd className="text-right font-medium text-ink">{detail.dependsOnCodes.length > 0 ? detail.dependsOnCodes.join(', ') : '-'}</dd></div>
          </dl>
        </div>
      </section>

      {detail.delayReason || detail.remarks ? (
        <section className="gmms-card space-y-2 p-5 text-sm sm:p-6">
          {detail.delayReason ? <p><span className="gmms-label">Delay reason</span><br />{detail.delayReason}</p> : null}
          {detail.remarks ? <p><span className="gmms-label">Remarks</span><br />{detail.remarks}</p> : null}
        </section>
      ) : null}

      {detail.phase4Alerts.length > 0 ? (
        <section className="gmms-card space-y-3 p-5 sm:p-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Sample, approval &amp; material alerts</h2>
          <p className="text-xs text-faint">Linked buyer approvals, lab dips and material shortages block or warn this T&amp;A activity.</p>
          <ul className="space-y-2">
            {detail.phase4Alerts.map((alert) => (
              <li key={alert.id} className={alert.severity === 'CRITICAL' ? 'rounded-md border border-red/25 bg-redSoft px-3 py-2 text-xs text-red' : 'rounded-md border border-amber/30 bg-amberSoft px-3 py-2 text-xs text-[#6E4E14]'}>
                <span className="font-semibold uppercase tracking-wide">{alert.severity} {alert.type}</span>
                {' - '}{alert.sourceLabel}: {alert.message}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canUpdate ? (
        <section className="gmms-card p-5 sm:p-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Update activity</h2>
          <p className="mt-1 text-xs text-faint">Every change is recorded in the activity history and the order timeline.</p>
          <ActionForm action={updateTnaActivityAction.bind(null, workspaceId, activityId)} className="mt-5 space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <TextField name="plannedDate" label="Planned date" type="date" defaultValue={isoDateInput(detail.plannedDate)} />
              <TextField name="revisedDate" label="Revised date" type="date" defaultValue={isoDateInput(detail.revisedDate)} />
              <TextField name="actualDate" label="Actual date" type="date" defaultValue={isoDateInput(detail.actualDate)} />
              <SelectField
                name="status"
                label="Status"
                defaultValue={detail.status}
                options={TNA_STATUSES.map((item) => ({ value: item, label: statusLabel(item) }))}
                hint="Completing without an actual date records today."
              />
              <SelectField
                name="priority"
                label="Priority"
                defaultValue={detail.priority}
                options={TNA_PRIORITIES.map((item) => ({ value: item, label: statusLabel(item) }))}
              />
              <TextField name="department" label="Department" defaultValue={detail.department} maxLength={80} />
              <SelectField
                name="responsibleUserId"
                label="Responsible person"
                defaultValue={detail.responsibleUserId ?? ''}
                placeholder="Use assigned merchandiser"
                options={members.map((member) => ({ value: member.id, label: member.name }))}
              />
              <SelectField
                name="buyerApprovalState"
                label="Buyer approval state"
                defaultValue={detail.buyerApprovalState}
                options={TNA_APPROVAL_STATES.map((item) => ({ value: item, label: statusLabel(item) }))}
                hint={canApprove ? 'Final approval decisions are recorded with your approval permission.' : 'Recording APPROVED or REJECTED requires tna.approve permission.'}
              />
              <SelectField
                name="attachmentDocumentId"
                label="Attachment document"
                defaultValue={detail.attachmentDocumentId ?? ''}
                placeholder="No attachment"
                options={attachmentOptions}
                hint="Upload files in the Documents panel below, then link one here."
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextAreaField name="delayReason" label="Delay reason" defaultValue={detail.delayReason ?? ''} rows={2} />
              <TextAreaField name="remarks" label="Remarks" defaultValue={detail.remarks ?? ''} rows={2} />
            </div>
            <SubmitButton>Save activity update</SubmitButton>
          </ActionForm>
        </section>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <div className="space-y-6">
          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Change history</h2>
              <p className="mt-1 text-xs text-faint">Immutable before and after snapshots for this activity</p>
            </div>
            {detail.changes.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted sm:px-6">No changes have been recorded yet.</p>
            ) : (
              <ul className="divide-y divide-line/70">
                {detail.changes.map((change) => (
                  <li key={change.id} className="px-5 py-4 text-sm sm:px-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink">{statusLabel(change.changeType)}</p>
                      <p className="text-xs text-faint">{formatDateTime(change.createdAt, timezone)}</p>
                    </div>
                    {change.note ? <p className="mt-1 text-xs text-muted">{change.note}</p> : null}
                    <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                      <div className="rounded-md border border-line bg-surface2/40 p-2">
                        <p className="gmms-label">Before</p>
                        <p className="mt-1 break-all text-ink2">{formatSnapshot(change.beforeData)}</p>
                      </div>
                      <div className="rounded-md border border-line bg-surface2/40 p-2">
                        <p className="gmms-label">After</p>
                        <p className="mt-1 break-all text-ink2">{formatSnapshot(change.afterData)}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="TNA_ACTIVITY"
            targetId={activityId}
            canRead={canWorkflowPage(access, 'document.read', 'module.tna')}
            canUpload={canUpload}
            canUploadVersion={canUpload}
            timezone={timezone}
            heading="Activity documents"
          />
        </div>

        <aside className="space-y-6">
          <section className="gmms-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Production follow-ups</h2>
                <p className="mt-1 text-xs text-faint">Latest current entries for this production order</p>
              </div>
              <Link href={base + '/follow-ups?productionOrderId=' + detail.productionOrderId} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">All</Link>
            </div>
            {followUps.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">No follow-ups logged for this production order yet.</p>
            ) : (
              <ul className="divide-y divide-line/70">
                {followUps.map((entry) => (
                  <li key={entry.id} className="px-5 py-3 text-sm sm:px-6">
                    <p className="font-semibold text-ink">{entry.subject}</p>
                    <p className="mt-1 text-xs text-faint">{statusLabel(entry.category)} - {formatDateTime(entry.occurredAt, timezone)}</p>
                    {entry.nextFollowUpDateString ? <p className="mt-1 text-xs text-ink2">Next follow-up: {entry.nextFollowUpDateString}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
              <p className="mt-1 text-xs text-faint">Automatic history across order and production events</p>
            </div>
            <div className="p-4 sm:p-5">
              {orderTimeline ? (
                <TimelineList events={orderTimeline.timeline.slice(0, 15)} timezone={timezone} />
              ) : (
                <p className="text-sm text-muted">Order timeline is not available.</p>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

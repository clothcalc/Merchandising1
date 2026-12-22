import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import {
  getInspection,
  listInspectionFormOptions,
  QUALITY_INSPECTION_TYPES,
  qualityStatusLabel
} from '@/lib/workflow/quality';
import { nextDefaultCorrectiveDueDate } from '@/lib/workflow/production';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader, SectionCard } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import {
  cancelInspectionAction,
  closeDefectAction,
  createDefectAction,
  createReinspectionAction,
  recordInspectionResultAction,
  updateInspectionAction
} from '@/app/actions/phase5';

export const metadata: Metadata = { title: 'Quality inspection' };

function statusTone(status: string): string {
  if (status === 'PASS') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'FAIL' || status === 'PENDING_REINSPECTION') return 'border-red/20 bg-redSoft text-red';
  if (status === 'SCHEDULED') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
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

export default async function InspectionDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; inspectionId: string }>;
}) {
  const { workspaceId, inspectionId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'quality_inspection.read', 'module.quality')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let inspection: Awaited<ReturnType<typeof getInspection>>;
  try {
    inspection = await getInspection(session.userId, workspaceId, inspectionId);
  } catch {
    notFound();
  }
  const options = await listInspectionFormOptions(session.userId, workspaceId);
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const today = inspection.today;
  const canUpdate = canWorkflowPage(access, 'quality_inspection.update', 'module.quality', 'write');
  const canRecordResult = canWorkflowPage(access, 'quality_inspection.close', 'module.quality', 'write');
  const canReinspect = canWorkflowPage(access, 'quality_inspection.create', 'module.quality', 'write');
  const canCreateDefect = canWorkflowPage(access, 'defect.create', 'module.quality', 'write');
  const canCloseDefect = canWorkflowPage(access, 'defect.close', 'module.quality', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.quality');
  const canUploadDocs = canWorkflowPage(access, 'document.upload', 'module.quality', 'write');
  const scheduled = inspection.status === 'SCHEDULED';
  const openReinspection = inspection.reinspections.some((item) => item.status === 'SCHEDULED');
  const canScheduleReinspection =
    canReinspect && (inspection.status === 'FAIL' || inspection.status === 'PENDING_REINSPECTION') && !openReinspection;
  const memberOptions = options.members.map((member) => ({ value: member.id, label: member.name }));

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Quality inspection ' + inspection.inspectionNo}
        title={qualityStatusLabel(inspection.type) + ' inspection'}
        description={
          'Order ' + inspection.order.orderNo + ' / buyer ' + inspection.order.buyer.name + ' / production ' +
          inspection.productionOrder.productionOrderNo + ' / factory ' + inspection.productionOrder.factory.name + '.'
        }
        actions={
          <>
            <Link href={base + '/quality'} className="gmms-button-secondary">All inspections</Link>
            <Link href={base + '/production/' + inspection.productionOrder.id} className="gmms-button-secondary">Production plan</Link>
            <Link href={base + '/orders/' + inspection.order.id} className="gmms-button-secondary">Open order</Link>
            {inspection.reinspectionOf ? (
              <Link href={base + '/quality/' + inspection.reinspectionOf.id} className="gmms-button-secondary">
                Original {inspection.reinspectionOf.inspectionNo}
              </Link>
            ) : null}
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="gmms-card p-5">
          <p className="gmms-label">Status</p>
          <p className="mt-2">
            <span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + statusTone(inspection.status)}>
              {qualityStatusLabel(inspection.status)}
            </span>
          </p>
          <p className="mt-3 text-xs text-faint">
            {inspection.reinspectionOf ? 'Re-inspection of ' + inspection.reinspectionOf.inspectionNo : 'Initial inspection'}
            {inspection.reinspectionOfId ? ' - original result ' + (inspection.reinspectionOf?.status ?? '-') : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Scheduled date</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{inspection.scheduledDateString ?? '-'}</p>
          <p className="mt-3 text-xs text-faint">
            Inspected {inspection.inspectionDateString ?? '-'}
            {inspection.scheduledDateString && scheduled && inspection.scheduledDateString < today ? ' - schedule overdue' : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Quantities &amp; AQL</p>
          <dl className="mt-2 space-y-1 text-xs text-muted">
            <div className="flex justify-between gap-2"><dt>Lot</dt><dd className="font-semibold text-ink">{inspection.lotQuantity ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt>Inspection qty</dt><dd className="font-semibold text-ink">{inspection.inspectionQuantity ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt>Sample size</dt><dd className="font-semibold text-ink">{inspection.sampleSize ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt>AQL</dt><dd className="font-semibold text-ink">{inspection.aqlStandard ?? '-'}</dd></div>
          </dl>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Inspector</p>
          <p className="mt-2 text-sm font-semibold text-ink">{inspection.inspectorName ?? 'Not assigned'}</p>
          <p className="mt-1 text-xs text-faint">{inspection.inspectionCompany ?? 'Internal quality team'}</p>
          <p className="mt-3 text-xs text-faint">Created {formatDateTime(inspection.createdAt, timezone)}</p>
        </div>
      </section>

      {(inspection.result || inspection.remarks || inspection.fabricBooking || inspection.trimBooking) ? (
        <section className="gmms-card grid gap-4 p-5 text-sm sm:grid-cols-2 sm:p-6">
          {inspection.result ? <div><p className="gmms-label">Result notes</p><p className="mt-1 text-muted">{inspection.result}</p></div> : null}
          {inspection.remarks ? <div><p className="gmms-label">Remarks</p><p className="mt-1 text-muted">{inspection.remarks}</p></div> : null}
          {inspection.fabricBooking ? (
            <div>
              <p className="gmms-label">Linked fabric booking</p>
              <Link href={base + '/materials/fabric/' + inspection.fabricBooking.id} className="mt-1 block font-semibold text-ink underline-offset-4 hover:underline">
                {inspection.fabricBooking.fabricBookingNo} - {inspection.fabricBooking.fabricName}
              </Link>
            </div>
          ) : null}
          {inspection.trimBooking ? (
            <div>
              <p className="gmms-label">Linked trim booking</p>
              <Link href={base + '/materials/trims/' + inspection.trimBooking.id} className="mt-1 block font-semibold text-ink underline-offset-4 hover:underline">
                {inspection.trimBooking.trimBookingNo} - {inspection.trimBooking.itemName}
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          {scheduled && canRecordResult ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Record inspection result</h2>
              <p className="mt-1 text-xs text-faint">
                A failing result creates a corrective action ({inspection.defects.length === 0 ? 'a default D1 unless you add defects on the record' : 'in addition to any existing defects'}) with a due date.
                {inspection.type === 'FABRIC' || inspection.type === 'FINAL'
                  ? ' PASS/FAIL updates the linked T&A inspection activity and timeline.'
                  : ''}
              </p>
              <ActionForm action={recordInspectionResultAction.bind(null, workspaceId, inspectionId)} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <SelectField
                    name="status"
                    label="Result"
                    required
                    options={[
                      { value: 'PASS', label: 'Pass' },
                      { value: 'FAIL', label: 'Fail' }
                    ]}
                  />
                  <TextField name="inspectionDate" label="Inspection date" type="date" defaultValue={today} />
                  <TextField name="lotQuantity" label="Lot quantity" type="number" min="0" step="0.0001" defaultValue={inspection.lotQuantity ?? ''} />
                  <TextField
                    name="inspectionQuantity"
                    label="Inspection quantity"
                    type="number"
                    min="0"
                    step="0.0001"
                    required
                    defaultValue={inspection.inspectionQuantity ?? inspection.lotQuantity ?? ''}
                  />
                  <TextField name="sampleSize" label="Sample size" type="number" min="1" step="1" required defaultValue={inspection.sampleSize ?? ''} />
                  <TextField name="aqlStandard" label="AQL standard" required defaultValue={inspection.aqlStandard ?? 'ISO 2859-1 AQL 2.5'} maxLength={80} />
                  <TextField name="inspectorName" label="Inspector name" required defaultValue={inspection.inspectorName ?? session.user.name} maxLength={160} />
                  <TextField name="inspectionCompany" label="Inspection company / team" defaultValue={inspection.inspectionCompany ?? ''} maxLength={200} />
                  <TextField name="dueDate" label="Corrective action due date (if fail)" type="date" defaultValue={nextDefaultCorrectiveDueDate(today)} />
                </div>
                <TextAreaField name="result" label="Result notes / findings" rows={2} />
                <TextAreaField name="remarks" label="Remarks" rows={2} />
                <div className="rounded-md border border-line bg-surface2/40 p-4">
                  <p className="text-sm font-semibold text-ink">If failed: default corrective action</p>
                  <p className="mt-1 text-xs text-faint">
                    Used when no explicit defects are added. A D1 corrective action is created with these instructions and due date.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <TextAreaField name="correctiveAction" label="Corrective action" rows={2} />
                    <SelectField name="responsibleUserId" label="Responsible person" placeholder="Assigned merchandiser" options={memberOptions} />
                    <TextField name="responsibleParty" label="Responsible party" maxLength={200} />
                    <TextField name="reInspectionDate" label="Planned re-inspection date" type="date" />
                  </div>
                </div>
                <SubmitButton>Record result</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          <SectionCard
            title="Defects & corrective actions"
            description={inspection.defects.length === 0 ? 'No defect or corrective action recorded on this inspection.' : inspection.defects.length + ' corrective action(s) on this inspection'}
          >
            {inspection.defects.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted sm:px-6">
                {scheduled ? 'Record a failing result or add a corrective action below.' : 'No defects recorded.'}
              </p>
            ) : (
              <ul className="divide-y divide-line/70">
                {inspection.defects.map((defect) => (
                  <li key={defect.id} className="px-5 py-4 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">
                          <Link href={base + '/quality/defects/' + defect.id} className="underline-offset-4 hover:underline">
                            {defect.code}
                          </Link>
                          {' - '}{defect.description}
                        </p>
                        <p className="mt-1 text-xs text-faint">
                          Due {defect.dueDateString}
                          {defect.quantity ? ' - qty ' + defect.quantity : ''}
                          {defect.responsibleName || defect.responsibleParty ? ' - ' + (defect.responsibleName ?? defect.responsibleParty) : ''}
                          {defect.reInspectionDateString ? ' - re-inspection ' + defect.reInspectionDateString : ''}
                        </p>
                        <p className="mt-1 text-xs text-muted">Corrective action: {defect.correctiveAction}</p>
                        {defect.rootCause ? <p className="mt-0.5 text-xs text-muted">Root cause: {defect.rootCause}</p> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + severityTone(defect.severity)}>
                          {qualityStatusLabel(defect.severity)}
                        </span>
                        <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + defectStatusTone(defect.status, defect.overdue.isOverdue)}>
                          {defect.overdue.isOverdue ? defect.overdue.overdueDays + 'd overdue' : qualityStatusLabel(defect.status)}
                        </span>
                        {canCloseDefect && defect.status !== 'CLOSED' && defect.status !== 'CANCELLED' ? (
                          <InlineActionForm
                            action={closeDefectAction.bind(null, workspaceId, defect.id)}
                            label="Close"
                            confirmMessage="Close this corrective action?"
                          />
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {inspection.defects.length > 0 ? (
            <p className="text-xs text-faint">
              Open a corrective action to edit its due date, responsible person, status or evidence, or to close it with a note.
            </p>
          ) : null}
        </div>

        <div className="space-y-6">
          {canScheduleReinspection ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Schedule re-inspection</h2>
              <p className="mt-1 text-xs text-faint">
                Creates a linked re-inspection and moves this inspection to pending re-inspection. A passing re-inspection resolves the failed risk flag.
              </p>
              <ActionForm action={createReinspectionAction.bind(null, workspaceId, inspectionId)} className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="scheduledDate" label="Re-inspection date" type="date" defaultValue={today} />
                  <TextField name="inspectorName" label="Inspector" defaultValue={inspection.inspectorName ?? ''} />
                  <TextField name="inspectionCompany" label="Inspection company / team" defaultValue={inspection.inspectionCompany ?? ''} />
                </div>
                <TextAreaField name="remarks" label="Instructions" rows={2} />
                <SubmitButton>Schedule re-inspection</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {inspection.reinspections.length > 0 ? (
            <section className="gmms-card overflow-hidden">
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <h2 className="font-display text-xl tracking-tight text-ink">Re-inspections</h2>
              </div>
              <ul className="divide-y divide-line/70">
                {inspection.reinspections.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm sm:px-6">
                    <div>
                      <Link href={base + '/quality/' + item.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {item.inspectionNo}
                      </Link>
                      <p className="mt-0.5 text-xs text-faint">
                        Scheduled {item.scheduledDate ? isoDateInput(item.scheduledDate) : '-'}
                        {item.inspectionDate ? ' - inspected ' + isoDateInput(item.inspectionDate) : ''}
                      </p>
                    </div>
                    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + statusTone(item.status)}>
                      {qualityStatusLabel(item.status)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {canCreateDefect && inspection.status !== 'CANCELLED' ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Add corrective action</h2>
              <p className="mt-1 text-xs text-faint">Add a specific defect with its own due date and re-inspection date.</p>
              <ActionForm action={createDefectAction.bind(null, workspaceId, inspectionId)} className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="code" label="Defect code" required placeholder="D2" maxLength={60} />
                  <SelectField
                    name="severity"
                    label="Severity"
                    defaultValue="MAJOR"
                    options={[
                      { value: 'MINOR', label: 'Minor' },
                      { value: 'MAJOR', label: 'Major' },
                      { value: 'CRITICAL', label: 'Critical' }
                    ]}
                  />
                  <TextField name="quantity" label="Defect quantity" type="number" min="1" step="1" />
                  <TextField name="dueDate" label="Due date" type="date" required defaultValue={nextDefaultCorrectiveDueDate(today)} />
                  <SelectField name="responsibleUserId" label="Responsible person" placeholder="Assigned merchandiser" options={memberOptions} />
                  <TextField name="responsibleParty" label="Responsible party" maxLength={200} />
                  <TextField name="reInspectionDate" label="Re-inspection date" type="date" />
                </div>
                <TextAreaField name="description" label="Defect description" rows={2} />
                <TextAreaField name="rootCause" label="Root cause" rows={2} />
                <TextAreaField name="correctiveAction" label="Corrective action" rows={2} />
                <SubmitButton className="gmms-button-secondary">Create corrective action</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {scheduled && canUpdate ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Edit scheduled inspection</h2>
              <ActionForm action={updateInspectionAction.bind(null, workspaceId, inspectionId)} className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectField
                    name="type"
                    label="Inspection type"
                    defaultValue={inspection.type}
                    options={QUALITY_INSPECTION_TYPES.map((type) => ({ value: type, label: statusLabel(type) }))}
                  />
                  <TextField name="scheduledDate" label="Scheduled date" type="date" defaultValue={inspection.scheduledDateString ?? ''} />
                  <TextField name="lotQuantity" label="Lot quantity" type="number" min="0" step="0.0001" defaultValue={inspection.lotQuantity ?? ''} />
                  <TextField name="inspectionQuantity" label="Inspection quantity" type="number" min="0" step="0.0001" defaultValue={inspection.inspectionQuantity ?? ''} />
                  <TextField name="sampleSize" label="Sample size" type="number" min="1" step="1" defaultValue={inspection.sampleSize ?? ''} />
                  <TextField name="aqlStandard" label="AQL standard" defaultValue={inspection.aqlStandard ?? ''} maxLength={80} />
                  <TextField name="inspectorName" label="Inspector name" defaultValue={inspection.inspectorName ?? ''} maxLength={160} />
                  <TextField name="inspectionCompany" label="Inspection company / team" defaultValue={inspection.inspectionCompany ?? ''} maxLength={200} />
                </div>
                <TextAreaField name="remarks" label="Remarks" rows={2} defaultValue={inspection.remarks} />
                <SubmitButton className="gmms-button-secondary">Save inspection</SubmitButton>
              </ActionForm>
              {canUpdate ? (
                <details className="mt-4 border-t border-line pt-4">
                  <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Cancel inspection</summary>
                  <ActionForm action={cancelInspectionAction.bind(null, workspaceId, inspectionId)} className="mt-3 space-y-3">
                    <TextField name="reason" label="Cancellation reason" maxLength={1000} />
                    <SubmitButton className="gmms-button-secondary gmms-button-small">Cancel inspection</SubmitButton>
                  </ActionForm>
                </details>
              ) : null}
            </section>
          ) : null}

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="QUALITY_INSPECTION"
            targetId={inspection.id}
            canRead={canReadDocs}
            canUpload={canUploadDocs}
            canUploadVersion={canUploadDocs}
            timezone={timezone}
            heading="Inspection reports & attachments"
          />
        </div>
      </div>
    </div>
  );
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput } from '@/lib/workflow/page-access';
import {
  DEFECT_SEVERITIES,
  getDefect,
  listQualityFormOptions,
  qualityStatusLabel
} from '@/lib/workflow/quality';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { closeDefectAction, updateDefectAction } from '@/app/actions/phase5';

export const metadata: Metadata = { title: 'Corrective action' };

function severityTone(severity: string): string {
  if (severity === 'CRITICAL') return 'border-red/20 bg-redSoft text-red';
  if (severity === 'MAJOR') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

export default async function DefectDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; defectId: string }>;
}) {
  const { workspaceId, defectId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'defect.read', 'module.quality')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let defect: Awaited<ReturnType<typeof getDefect>>;
  try {
    defect = await getDefect(session.userId, workspaceId, defectId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canReadInspection = canWorkflowPage(access, 'quality_inspection.read', 'module.quality');
  const canUpdate = canWorkflowPage(access, 'defect.update', 'module.quality', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.quality');
  const canUploadDocs = canWorkflowPage(access, 'document.upload', 'module.quality', 'write');
  const editable = canUpdate && defect.status !== 'CLOSED' && defect.status !== 'CANCELLED';
  const canClose = canWorkflowPage(access, 'defect.close', 'module.quality', 'write') && defect.status !== 'CLOSED' && defect.status !== 'CANCELLED';

  let members: Array<{ id: string; name: string }> = [];
  if (canReadInspection) {
    try {
      members = (await listQualityFormOptions(session.userId, workspaceId)).members;
    } catch {
      members = [];
    }
  }
  const statusTransitions: Record<string, Array<{ value: string; label: string }>> = {
    OPEN: [
      { value: 'IN_PROGRESS', label: 'In progress' },
      { value: 'RESOLVED', label: 'Resolved' },
      { value: 'CANCELLED', label: 'Cancelled' }
    ],
    IN_PROGRESS: [
      { value: 'OPEN', label: 'Open' },
      { value: 'RESOLVED', label: 'Resolved' },
      { value: 'CANCELLED', label: 'Cancelled' }
    ],
    RESOLVED: [
      { value: 'IN_PROGRESS', label: 'In progress' },
      { value: 'OPEN', label: 'Open' },
      { value: 'CANCELLED', label: 'Cancelled' }
    ]
  };
  const statusOptions = statusTransitions[defect.status] ?? [];

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Corrective action ' + defect.code}
        title={defect.description}
        description={
          'Inspection ' + defect.inspection.inspectionNo + ' / order ' + defect.order.orderNo +
          ' / production ' + defect.productionOrder.productionOrderNo +
          ' / factory ' + defect.productionOrder.factory.name + '.'
        }
        actions={
          <>
            <Link href={base + '/quality/defects'} className="gmms-button-secondary">All corrective actions</Link>
            {canReadInspection ? (
              <Link href={base + '/quality/' + defect.inspection.id} className="gmms-button-secondary">
                Open inspection {defect.inspection.inspectionNo}
              </Link>
            ) : null}
            <Link href={base + '/orders/' + defect.order.id} className="gmms-button-secondary">Open order</Link>
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="gmms-card p-5">
          <p className="gmms-label">Status</p>
          <p className="mt-2">
            <span className="inline-flex rounded-full border border-line bg-surface2 px-3 py-1 text-xs font-semibold text-ink">
              {qualityStatusLabel(defect.status)}
            </span>
          </p>
          <p className="mt-3 text-xs text-faint">
            Created {formatDateTime(defect.createdAt, timezone)}{defect.createdByName ? ' by ' + defect.createdByName : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Severity</p>
          <p className="mt-2">
            <span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + severityTone(defect.severity)}>
              {qualityStatusLabel(defect.severity)}
            </span>
          </p>
          <p className="mt-3 text-xs text-faint">
            {defect.quantity !== null ? 'Quantity ' + defect.quantity : 'Quantity not set'}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Due date</p>
          <p className={'mt-2 font-display text-2xl font-semibold ' + (defect.overdue.isOverdue ? 'text-red' : 'text-ink')}>
            {defect.dueDateString ?? '-'}
          </p>
          <p className="mt-3 text-xs text-faint">
            {defect.overdue.isOverdue
              ? defect.overdue.overdueDays + ' day(s) overdue'
              : defect.status === 'CLOSED' || defect.status === 'RESOLVED' || defect.status === 'CANCELLED'
                ? 'No longer overdue'
                : 'Within due date'}
            {defect.reInspectionDateString ? ' - re-inspection ' + defect.reInspectionDateString : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Responsibility</p>
          <p className="mt-2 text-sm font-semibold text-ink">{defect.responsibleName ?? defect.responsibleParty ?? 'Unassigned'}</p>
          <p className="mt-3 text-xs text-faint">
            {defect.closedAt ? 'Closed ' + formatDateTime(defect.closedAt, timezone) + (defect.closedByName ? ' by ' + defect.closedByName : '') : 'Open corrective action'}
          </p>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          <section className="gmms-card space-y-3 p-5 text-sm sm:p-6">
            <div>
              <p className="gmms-label">Defect description</p>
              <p className="mt-1 text-ink2">{defect.description}</p>
            </div>
            <div>
              <p className="gmms-label">Root cause</p>
              <p className="mt-1 text-ink2">{defect.rootCause ?? 'Not recorded'}</p>
            </div>
            <div>
              <p className="gmms-label">Corrective action</p>
              <p className="mt-1 text-ink2">{defect.correctiveAction}</p>
            </div>
            {defect.reInspectionDateString ? (
              <div>
                <p className="gmms-label">Re-inspection date</p>
                <p className="mt-1 text-ink2">{defect.reInspectionDateString}</p>
              </div>
            ) : null}
          </section>

          {editable ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Update corrective action</h2>
              <p className="mt-1 text-xs text-faint">Adjust responsibility, due date, status and corrective instructions. Closing requires the close action.</p>
              <ActionForm action={updateDefectAction.bind(null, workspaceId, defect.id)} className="mt-4 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectField
                    name="severity"
                    label="Severity"
                    defaultValue={defect.severity}
                    options={DEFECT_SEVERITIES.map((item) => ({ value: item, label: qualityStatusLabel(item) }))}
                  />
                  <TextField name="quantity" label="Quantity" type="number" min="1" step="1" defaultValue={defect.quantity ?? ''} />
                  <TextField name="dueDate" label="Due date" type="date" defaultValue={defect.dueDateString ?? ''} />
                  <TextField name="reInspectionDate" label="Re-inspection date" type="date" defaultValue={defect.reInspectionDateString ?? ''} />
                  <SelectField
                    name="responsibleUserId"
                    label="Responsible person"
                    placeholder="Keep current"
                    defaultValue={defect.responsibleUserId ?? undefined}
                    options={members.map((member) => ({ value: member.id, label: member.name }))}
                  />
                  <TextField name="responsibleParty" label="Responsible party" defaultValue={defect.responsibleParty ?? ''} maxLength={200} />
                  {statusOptions.length > 0 ? (
                    <SelectField
                      name="status"
                      label="Status change"
                      placeholder="Keep current status"
                      options={statusOptions}
                      hint="Use the close action to close this corrective action."
                    />
                  ) : null}
                </div>
                <TextAreaField name="description" label="Defect description" rows={2} defaultValue={defect.description} />
                <TextAreaField name="rootCause" label="Root cause" rows={2} defaultValue={defect.rootCause} />
                <TextAreaField name="correctiveAction" label="Corrective action" rows={2} defaultValue={defect.correctiveAction} />
                <SubmitButton className="gmms-button-secondary">Save corrective action</SubmitButton>
              </ActionForm>
            </section>
          ) : null}
        </div>

        <div className="space-y-6">
          {canClose ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Close corrective action</h2>
              <p className="mt-1 text-xs text-faint">Marks the action closed, records the closing user and removes it from open risk.</p>
              <ActionForm action={closeDefectAction.bind(null, workspaceId, defect.id)} className="mt-4 space-y-3">
                <TextField name="note" label="Closure note" maxLength={1000} />
                <SubmitButton>Close corrective action</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="QUALITY_DEFECT"
            targetId={defect.id}
            canRead={canReadDocs}
            canUpload={canUploadDocs}
            canUploadVersion={canUploadDocs}
            timezone={timezone}
            heading="Corrective action evidence"
          />
        </div>
      </div>
    </div>
  );
}

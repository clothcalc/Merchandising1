import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getLabDip, listMaterialFormOptions } from '@/lib/workflow/materials';
import { listDocumentsForTarget } from '@/lib/workflow/documents';
import { getOrder } from '@/lib/workflow/orders';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { TimelineList } from '@/components/workflow/timeline-list';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import {
  cancelLabDipAction,
  createLabDipRoundAction,
  updateLabDipAction
} from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'Lab dip' };

function tone(status: string, overdue?: boolean): string {
  if (overdue || status === 'REJECTED' || status === 'REVISION_REQUESTED' || status === 'CANCELLED') return 'border-red/20 bg-redSoft text-red';
  if (status === 'SUBMITTED' || status === 'PENDING') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (status === 'APPROVED') return 'border-green/20 bg-greenSoft text-green';
  return 'border-line bg-surface2 text-muted';
}

export default async function LabDipDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; labDipId: string }>;
}) {
  const { workspaceId, labDipId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'lab_dip.read', 'module.materials')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let labDip: Awaited<ReturnType<typeof getLabDip>>;
  try {
    labDip = await getLabDip(session.userId, workspaceId, labDipId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canUpdate = canWorkflowPage(access, 'lab_dip.update', 'module.materials', 'write');
  const canUpload = canWorkflowPage(access, 'document.upload', 'module.materials', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.materials');
  let options: Awaited<ReturnType<typeof listMaterialFormOptions>> | null = null;
  if (canUpdate) {
    try {
      options = await listMaterialFormOptions(session.userId, workspaceId, 'lab_dip.read');
    } catch {
      options = null;
    }
  }
  let orderTimeline: Awaited<ReturnType<typeof getOrder>> | null = null;
  try {
    orderTimeline = await getOrder(session.userId, workspaceId, orderIdOf(labDip));
  } catch {
    orderTimeline = null;
  }
  let documentCount = 0;
  if (canReadDocs) {
    try {
      documentCount = (await listDocumentsForTarget(session.userId, workspaceId, 'LAB_DIP', labDipId)).length;
    } catch {
      documentCount = 0;
    }
  }
  const canStartRound =
    canUpdate &&
    labDip.status !== 'CANCELLED' &&
    labDip.status !== 'SUBMITTED' &&
    labDip.status !== 'APPROVED' &&
    !(labDip.status === 'PENDING' && labDip.currentRoundNo > 0);
  const canCancel = canUpdate && labDip.status !== 'APPROVED' && labDip.status !== 'CANCELLED' && labDip.status !== 'SUBMITTED';
  const round1 = labDip.rounds[0] ?? null;

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Lab dip ' + labDip.labDipNo}
        title={labDip.colorName}
        description={
          'Order ' + labDip.order.orderNo + ' / production ' + labDip.productionOrder?.productionOrderNo +
          (labDip.productionOrder ? ' / factory ' + labDip.productionOrder.factory.name : '') +
          (labDip.fabricBooking ? ' / fabric ' + labDip.fabricBooking.fabricBookingNo : '') +
          (labDip.colorCode ? ' / color ' + labDip.colorCode : '') + '.'
        }
        actions={
          <>
            <Link href={base + '/materials'} className="gmms-button-secondary">Materials dashboard</Link>
            <Link href={base + '/orders/' + labDip.orderId} className="gmms-button-secondary">Open order</Link>
            {round1?.approvalRequest ? (
              <Link href={base + '/approvals/' + round1.approvalRequest.id} className="gmms-button">Latest approval</Link>
            ) : null}
          </>
        }
      />

      <section className="grid gap-4 lg:grid-cols-4">
        <div className="gmms-card p-5">
          <p className="gmms-label">Decision state</p>
          <p className="mt-2"><span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + tone(labDip.status, labDip.isOverdue)}>{statusLabel(labDip.status)}</span></p>
          <p className="mt-3 text-xs text-faint">
            {labDip.isOverdue ? labDip.overdueDays + ' day(s) overdue' : 'Rounds submitted: ' + labDip.currentRoundNo}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Target / deadline</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{labDip.targetDate ? isoDateInput(labDip.targetDate) : '-'}</p>
          <p className="mt-3 text-xs text-faint">{labDip.deadlineString ? 'Approval deadline ' + labDip.deadlineString : 'No approval deadline yet'}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Responsibility</p>
          <p className="mt-2 text-sm font-semibold text-ink">{labDip.responsibleName ?? 'Assigned merchandiser'}</p>
          <p className="mt-3 text-xs text-faint">Supplier {labDip.supplier?.name ?? '-'}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Documents</p>
          <p className="mt-2 font-display text-3xl font-semibold text-ink">{documentCount}</p>
          <p className="mt-2 text-xs text-faint">Lab dip photos and reports use workspace document storage.</p>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)]">
        <div className="space-y-6">
          {canStartRound ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">
                {labDip.currentRoundNo === 0 ? 'Submit round 1 for approval' : 'Submit lab dip round ' + (labDip.currentRoundNo + 1)}
              </h2>
              <p className="mt-1 text-xs text-faint">Each round creates a linked buyer approval request. A rejected round remains in history and you can submit a new round.</p>
              <ActionForm action={createLabDipRoundAction.bind(null, workspaceId, labDipId)} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField name="submittedDate" label="Submitted date" type="date" hint="Defaults to today" />
                  <TextField name="deadline" label="Buyer approval deadline" type="date" defaultValue={isoDateInput(labDip.targetDate)} />
                </div>
                <TextAreaField name="notes" label="Submission note" rows={2} />
                <SubmitButton>Submit {labDip.currentRoundNo === 0 ? 'round 1' : 'round ' + (labDip.currentRoundNo + 1)}</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Round history</h2>
              <p className="mt-1 text-xs text-faint">Every round keeps its approval record and buyer comments</p>
            </div>
            {labDip.rounds.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">No rounds have been submitted yet.</p>
            ) : (
              <ul className="divide-y divide-line/70">
                {labDip.rounds
                  .slice()
                  .reverse()
                  .map((round) => (
                    <li key={round.id} className="space-y-2 px-5 py-4 text-sm sm:px-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-ink">
                          Round {round.roundNo}
                          {round.roundNo === labDip.currentRoundNo ? <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-accent">Current</span> : null}
                        </p>
                        <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + tone(round.status)}>
                          {statusLabel(round.status)}
                        </span>
                      </div>
                      <p className="text-xs text-faint">
                        Submitted {round.submittedDate ? isoDateInput(round.submittedDate) : '-'}
                        {round.approvalRequest?.deadline ? ' - deadline ' + isoDateInput(round.approvalRequest.deadline) : ''}
                      </p>
                      {round.approvalRequest ? (
                        <p className="text-xs">
                          <Link href={base + '/approvals/' + round.approvalRequest.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                            {round.approvalRequest.approvalNo} - {statusLabel(round.approvalRequest.status)}
                          </Link>
                        </p>
                      ) : null}
                      {round.buyerComments ? <p className="text-xs text-muted"><span className="font-semibold">Buyer comments:</span> {round.buyerComments}</p> : null}
                      {round.rejectionReason ? <p className="text-xs font-medium text-red"><span className="font-semibold">Rejection reason:</span> {round.rejectionReason}</p> : null}
                      {round.approvalRequest?.submissions && round.approvalRequest.submissions.length > 0 ? (
                        <ul className="mt-2 space-y-1 rounded-md border border-line bg-surface2/40 p-2 text-xs text-muted">
                          {round.approvalRequest.submissions.map((submission) => (
                            <li key={submission.id}>
                              #{submission.revisionNo} {statusLabel(submission.action)} - {formatDateTime(submission.createdAt, timezone)}
                              {submission.comments ? ' - ' + submission.comments : ''}
                              {submission.reason ? ' - ' + submission.reason : ''}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
              </ul>
            )}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
                <p className="mt-1 text-xs text-faint">Lab dip creation and submission rounds are written to the order timeline</p>
              </div>
              {orderTimeline ? <Link href={base + '/orders/' + labDip.orderId} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Order</Link> : null}
            </div>
            {orderTimeline ? <TimelineList events={orderTimeline.timeline.slice(0, 15)} timezone={timezone} /> : <p className="px-5 py-5 text-sm text-muted sm:px-6">Order timeline is not available for this role.</p>}
          </section>
        </div>

        <div className="space-y-6">
          {canUpdate && labDip.status !== 'CANCELLED' ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-lg tracking-tight text-ink">Update lab dip</h2>
              <ActionForm action={updateLabDipAction.bind(null, workspaceId, labDipId)} className="mt-4 space-y-3">
                <TextField name="colorName" label="Color name" required defaultValue={labDip.colorName} maxLength={160} />
                <TextField name="colorCode" label="Color code / Pantone" defaultValue={labDip.colorCode ?? ''} maxLength={80} />
                <TextField name="targetDate" label="Target approval date" type="date" defaultValue={isoDateInput(labDip.targetDate)} />
                <SelectField
                  name="fabricBookingId"
                  label="Fabric booking"
                  defaultValue={labDip.fabricBookingId ?? ''}
                  placeholder="Not linked"
                  options={(options?.fabricBookings ?? []).filter((item) => item.productionOrderId === labDip.productionOrderId).map((booking) => ({ value: booking.id, label: booking.fabricBookingNo + ' - ' + booking.fabricName }))}
                />
                <SelectField
                  name="supplierId"
                  label="Supplier / mill"
                  defaultValue={labDip.supplierId ?? ''}
                  placeholder="Not assigned"
                  options={(options?.suppliers ?? []).map((supplier) => ({ value: supplier.id, label: supplier.code + ' - ' + supplier.name }))}
                />
                <SelectField
                  name="responsibleUserId"
                  label="Responsible person"
                  defaultValue={labDip.responsibleUserId ?? ''}
                  placeholder="Assigned merchandiser"
                  options={(options?.members ?? []).map((member) => ({ value: member.id, label: member.name }))}
                />
                <TextAreaField name="remarks" label="Remarks" defaultValue={labDip.remarks ?? ''} rows={2} />
                <SubmitButton>Save lab dip</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {canCancel ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-lg tracking-tight text-ink">Cancel lab dip</h2>
              <p className="mt-1 text-xs text-faint">Cancelled lab dips stay in history and cannot be edited.</p>
              <ActionForm action={cancelLabDipAction.bind(null, workspaceId, labDipId)} className="mt-4 space-y-3">
                <TextField name="reason" label="Cancellation reason" maxLength={500} />
                <SubmitButton className="gmms-button-secondary">Cancel lab dip</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="LAB_DIP"
            targetId={labDipId}
            canRead={canReadDocs}
            canUpload={canUpload}
            canUploadVersion={canUpload}
            timezone={timezone}
            heading="Lab dip photos & documents"
          />
        </div>
      </div>
    </div>
  );
}

function orderIdOf(labDip: { orderId: string }): string {
  return labDip.orderId;
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getApprovalRequest } from '@/lib/workflow/approvals';
import { approvalFeatureForType } from '@/lib/workflow/materials-calc';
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
  decideApprovalRequestAction,
  requestApprovalChangesAction,
  submitApprovalRequestAction
} from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'Approval request' };

function tone(status: string, overdue?: boolean): string {
  if (overdue) return 'border-red/20 bg-redSoft text-red';
  if (status === 'APPROVED' || status === 'WAIVED') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'REJECTED' || status === 'EXPIRED') return 'border-red/20 bg-redSoft text-red';
  if (status === 'PENDING') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

export default async function ApprovalDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; approvalId: string }>;
}) {
  const { workspaceId, approvalId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'approval.read', 'module.samples') && !canWorkflowPage(access, 'approval.read', 'module.materials') && !canWorkflowPage(access, 'approval.read', 'module.orders')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let approval: Awaited<ReturnType<typeof getApprovalRequest>>;
  try {
    approval = await getApprovalRequest(session.userId, workspaceId, approvalId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const feature = approvalFeatureForType(approval.type);
  const canReadModule = canWorkflowPage(access, 'approval.read', feature);
  const canSubmit = canReadModule && canWorkflowPage(access, 'approval.submit', feature, 'write');
  const canDecide = canReadModule && canWorkflowPage(access, 'approval.decide', feature, 'write');
  const canWaive = canReadModule && canWorkflowPage(access, 'approval.waive', feature, 'write');
  const canUpload = canReadModule && canWorkflowPage(access, 'document.upload', feature, 'write');
  const canReadDocs = canReadModule && canWorkflowPage(access, 'document.read', feature);
  const submittable = approval.status === 'DRAFT_REQUEST' || approval.status === 'REJECTED';
  const pending = approval.status === 'PENDING';
  const decisionOptions = [
    ...(canDecide
      ? [
          { value: 'APPROVED', label: 'Approved' },
          { value: 'REJECTED', label: 'Rejected' },
          { value: 'EXPIRED', label: 'Expired' }
        ]
      : []),
    ...(canWaive ? [{ value: 'WAIVED', label: 'Waived' }] : [])
  ];
  let orderTimeline: Awaited<ReturnType<typeof getOrder>> | null = null;
  try {
    orderTimeline = await getOrder(session.userId, workspaceId, approval.orderId);
  } catch {
    orderTimeline = null;
  }

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Buyer approval ' + approval.approvalNo}
        title={approval.title}
        description={
          'Order ' + approval.order.orderNo + ' / buyer ' + approval.order.buyer.name +
          (approval.productionOrder ? ' / production ' + approval.productionOrder.productionOrderNo + ' / factory ' + approval.productionOrder.factory.name : '') +
          '. Type ' + statusLabel(approval.type) + '.'
        }
        actions={
          <>
            <Link href={base + '/approvals'} className="gmms-button-secondary">All approvals</Link>
            {approval.sample ? <Link href={base + '/samples/' + approval.sample.id} className="gmms-button-secondary">Open sample</Link> : null}
            {approval.labDip ? <Link href={base + '/materials/lab-dips/' + approval.labDip.id} className="gmms-button-secondary">Open lab dip</Link> : null}
            {approval.fabricBooking ? <Link href={base + '/materials/fabric/' + approval.fabricBooking.id} className="gmms-button-secondary">Open fabric booking</Link> : null}
            {approval.trimBooking ? <Link href={base + '/materials/trims/' + approval.trimBooking.id} className="gmms-button-secondary">Open trim booking</Link> : null}
          </>
        }
      />

      <section className="grid gap-4 lg:grid-cols-4">
        <div className="gmms-card p-5">
          <p className="gmms-label">Decision state</p>
          <p className="mt-2">
            <span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + tone(approval.status, approval.isOverdue)}>
              {statusLabel(approval.status)}
            </span>
          </p>
          <p className="mt-3 text-xs text-faint">
            {approval.timeline.isOverdue
              ? approval.timeline.overdueDays + ' day(s) overdue'
              : approval.timeline.daysUntilDue !== null
                ? approval.timeline.daysUntilDue + ' day(s) until deadline'
                : 'No deadline set'}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Deadline</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{approval.deadlineString ?? '-'}</p>
          <p className="mt-3 text-xs text-faint">Submitted {approval.submittedAt ? formatDateTime(approval.submittedAt, timezone) : '-'}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Responsible</p>
          <p className="mt-2 text-sm font-semibold text-ink">{approval.responsibleName ?? 'Assigned merchandiser'}</p>
          <p className="mt-3 text-xs text-faint">Created by {approval.createdByName ?? '-'}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Linked record</p>
          <dl className="mt-2 space-y-1 text-sm">
            {approval.sample ? <div className="flex justify-between gap-2"><dt className="text-muted">Sample</dt><dd className="font-medium text-ink">{approval.sample.sampleNo}</dd></div> : null}
            {approval.labDip ? <div className="flex justify-between gap-2"><dt className="text-muted">Lab dip</dt><dd className="font-medium text-ink">{approval.labDip.labDipNo}</dd></div> : null}
            {approval.fabricBooking ? <div className="flex justify-between gap-2"><dt className="text-muted">Fabric</dt><dd className="font-medium text-ink">{approval.fabricBooking.fabricBookingNo}</dd></div> : null}
            {approval.trimBooking ? <div className="flex justify-between gap-2"><dt className="text-muted">Trim</dt><dd className="font-medium text-ink">{approval.trimBooking.trimBookingNo}</dd></div> : null}
            {!approval.sample && !approval.labDip && !approval.fabricBooking && !approval.trimBooking ? (
              <p className="text-xs text-faint">Order-level approval (no linked sample or material record).</p>
            ) : null}
          </dl>
        </div>
      </section>

      {approval.description || approval.buyerComments || approval.rejectionReason ? (
        <section className="gmms-card space-y-2 p-5 text-sm sm:p-6">
          {approval.description ? <p><span className="gmms-label">Description</span><br />{approval.description}</p> : null}
          {approval.buyerComments ? <p><span className="gmms-label">Buyer comments</span><br />{approval.buyerComments}</p> : null}
          {approval.rejectionReason ? <p className="text-red"><span className="gmms-label">Rejection / change reason</span><br />{approval.rejectionReason}</p> : null}
        </section>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          {canSubmit && submittable ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">{approval.status === 'REJECTED' ? 'Resubmit to buyer' : 'Submit to buyer'}</h2>
              <p className="mt-1 text-xs text-faint">Moves the request to pending, appends a submission entry and synchronises the linked T&A approval activity.</p>
              <ActionForm action={submitApprovalRequestAction.bind(null, workspaceId, approvalId)} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField name="deadline" label="Deadline" type="date" defaultValue={isoDateInput(approval.deadline)} />
                </div>
                <TextAreaField name="comments" label="Submission note" rows={2} />
                <SubmitButton>{approval.status === 'REJECTED' ? 'Resubmit approval' : 'Submit approval'}</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {pending && (canDecide || canWaive) ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Record buyer decision</h2>
              <p className="mt-1 text-xs text-faint">
                Approving clears the linked T&amp;A approval activity; rejecting keeps it open and flags the delay with your reason.
                {!canDecide ? ' Your role can waive but not approve/reject.' : ''}
              </p>
              <ActionForm action={decideApprovalRequestAction.bind(null, workspaceId, approvalId)} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SelectField
                    name="status"
                    label="Decision"
                    required
                    options={decisionOptions}
                  />
                  <TextField name="rejectionReason" label="Rejection reason (required when rejected)" maxLength={2000} />
                </div>
                <TextAreaField name="comments" label="Buyer comments" rows={2} />
                <SubmitButton>Record decision</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {pending && canDecide ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-lg tracking-tight text-ink">Return for changes</h2>
              <p className="mt-1 text-xs text-faint">Records a revision request on the approval history and moves a linked sample into revision requested.</p>
              <ActionForm action={requestApprovalChangesAction.bind(null, workspaceId, approvalId)} className="mt-4 space-y-3">
                <TextAreaField name="reason" label="Reason for changes" rows={2} />
                <SubmitButton className="gmms-button-secondary">Request changes</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Submission &amp; decision history</h2>
              <p className="mt-1 text-xs text-faint">Append-only history of every submission, resubmission and buyer decision</p>
            </div>
            <ul className="divide-y divide-line/70">
              {approval.submissions.map((submission) => (
                <li key={submission.id} className="px-5 py-4 text-sm sm:px-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-ink">
                      #{submission.revisionNo} - {statusLabel(submission.action)}
                    </p>
                    <span className="text-xs text-faint">{formatDateTime(submission.createdAt, timezone)}</span>
                  </div>
                  <p className="mt-1 text-xs text-faint">
                    Status: {statusLabel(submission.status)}
                    {submission.deadline ? ' - deadline ' + isoDateInput(submission.deadline) : ''}
                    {submission.actorName ? ' - by ' + submission.actorName : ''}
                  </p>
                  {submission.comments ? <p className="mt-1 text-xs text-muted">Comments: {submission.comments}</p> : null}
                  {submission.reason ? <p className="mt-1 text-xs text-muted">Reason: {submission.reason}</p> : null}
                </li>
              ))}
            </ul>
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
                <p className="mt-1 text-xs text-faint">Approval submissions and decisions are written to the order timeline</p>
              </div>
              {orderTimeline ? <Link href={base + '/orders/' + approval.orderId} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Order</Link> : null}
            </div>
            {orderTimeline ? (
              <TimelineList events={orderTimeline.timeline.slice(0, 15)} timezone={timezone} />
            ) : (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">Order timeline is not available for this role.</p>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="APPROVAL_REQUEST"
            targetId={approvalId}
            canRead={canReadDocs}
            canUpload={canUpload}
            canUploadVersion={canUpload}
            timezone={timezone}
            heading="Approval evidence & documents"
          />
        </div>
      </div>
    </div>
  );
}

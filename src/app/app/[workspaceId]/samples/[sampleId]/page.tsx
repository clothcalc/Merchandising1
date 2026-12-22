import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getSample, SAMPLE_STATUSES, listSampleFormOptions } from '@/lib/workflow/samples';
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
  cancelSampleAction,
  reviseSampleAction,
  submitSampleAction,
  updateSampleAction
} from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'Sample' };

function tone(status: string): string {
  if (status === 'OVERDUE' || status === 'REJECTED') return 'border-red/20 bg-redSoft text-red';
  if (status === 'DUE_TODAY' || status === 'REVISION_REQUESTED') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (status === 'APPROVED') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'APPROVAL_PENDING' || status === 'SUBMITTED') return 'border-accent/30 bg-accentSoft text-accent';
  return 'border-line bg-surface2 text-muted';
}

export default async function SampleDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; sampleId: string }>;
}) {
  const { workspaceId, sampleId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'sample.read', 'module.samples')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let sample: Awaited<ReturnType<typeof getSample>>;
  try {
    sample = await getSample(session.userId, workspaceId, sampleId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canUpdate = canWorkflowPage(access, 'sample.update', 'module.samples', 'write');
  const canUpload = canWorkflowPage(access, 'document.upload', 'module.samples', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.samples');
  const latest = sample.latestRevision;
  const editable = latest && ['REQUESTED', 'IN_DEVELOPMENT', 'REVISION_REQUESTED', 'RESUBMITTED'].includes(latest.status);
  const submittable = latest && ['REQUESTED', 'IN_DEVELOPMENT', 'SUBMITTED', 'REVISION_REQUESTED', 'RESUBMITTED'].includes(latest.status);
  const revisable = latest && ['REJECTED', 'REVISION_REQUESTED'].includes(latest.status);
  const cancellable = sample.status !== 'APPROVED' && sample.status !== 'CANCELLED' && latest?.status !== 'APPROVAL_PENDING';
  let orderTimeline: Awaited<ReturnType<typeof getOrder>> | null = null;
  try {
    orderTimeline = await getOrder(session.userId, workspaceId, sample.orderId);
  } catch {
    orderTimeline = null;
  }
  let options: Awaited<ReturnType<typeof listSampleFormOptions>> | null = null;
  if (canUpdate) {
    try {
      options = await listSampleFormOptions(session.userId, workspaceId);
    } catch {
      options = null;
    }
  }
  let documentCount = 0;
  if (canReadDocs) {
    try {
      documentCount = (await listDocumentsForTarget(session.userId, workspaceId, 'SAMPLE', sampleId)).length;
    } catch {
      documentCount = 0;
    }
  }

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Sample ' + sample.sampleNo}
        title={sample.title}
        description={
          'Order ' + sample.order.orderNo + ' / buyer ' + sample.order.buyer.name +
          (sample.productionOrder ? ' / production ' + sample.productionOrder.productionOrderNo + ' / factory ' + sample.productionOrder.factory.name : '') +
          '. Category ' + statusLabel(sample.category) + ', revision ' + sample.currentRevisionNo + '.'
        }
        actions={
          <>
            <Link href={base + '/samples'} className="gmms-button-secondary">Samples</Link>
            <Link href={base + '/orders/' + sample.orderId} className="gmms-button-secondary">Open order</Link>
            {latest?.approvalRequest ? (
              <Link href={base + '/approvals/' + latest.approvalRequest.id} className="gmms-button">Open approval</Link>
            ) : null}
          </>
        }
      />

      <section className="grid gap-4 lg:grid-cols-4">
        <div className="gmms-card p-5">
          <p className="gmms-label">Lifecycle status</p>
          <p className="mt-2">
            <span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + tone(sample.status)}>
              {statusLabel(sample.status)}
            </span>
          </p>
          <p className="mt-3 text-xs text-faint">
            Due state: {statusLabel(sample.derivedStatus)}
            {sample.derivedStatus === 'OVERDUE' ? ' (' + sample.overdueDays + 'd overdue)' : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Latest revision</p>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted">Revision</dt><dd className="font-medium text-ink">{latest?.revisionNo ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Requested</dt><dd className="font-medium text-ink">{latest?.requestDate ? isoDateInput(latest.requestDate) : '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Due</dt><dd className="font-semibold text-ink">{latest?.dueDate ? isoDateInput(latest.dueDate) : '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Completed</dt><dd className="font-medium text-ink">{latest?.completionDate ? isoDateInput(latest.completionDate) : '-'}</dd></div>
          </dl>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Sample details</p>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted">Size</dt><dd className="font-medium text-ink">{latest?.size ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Quantity</dt><dd className="font-medium text-ink">{latest?.quantity ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Sample room</dt><dd className="font-medium text-ink">{latest?.sampleRoom ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Courier</dt><dd className="text-right font-medium text-ink">{latest?.courier ?? '-'}{latest?.trackingNo ? ' / ' + latest.trackingNo : ''}</dd></div>
          </dl>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Attachments & docs</p>
          <p className="mt-2 font-display text-3xl font-semibold text-ink">{documentCount}</p>
          <p className="mt-2 text-xs text-faint">Photos, tech packs and buyer comments use the workspace document storage quota.</p>
        </div>
      </section>

      {(latest?.buyerComments || latest?.rejectionReason || latest?.revisionReason) ? (
        <section className="gmms-card space-y-2 p-5 text-sm sm:p-6">
          {latest?.revisionReason ? <p><span className="gmms-label">Revision note</span><br />{latest.revisionReason}</p> : null}
          {latest?.buyerComments ? <p><span className="gmms-label">Buyer comments</span><br />{latest.buyerComments}</p> : null}
          {latest?.rejectionReason ? <p><span className="gmms-label">Rejection reason</span><br />{latest.rejectionReason}</p> : null}
        </section>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          {canUpdate && editable && latest ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Update sample</h2>
              <p className="mt-1 text-xs text-faint">Editable while requested, in development, revision requested or resubmitted. Locked once submitted for approval.</p>
              <ActionForm action={updateSampleAction.bind(null, workspaceId, sampleId)} className="mt-5 space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <TextField name="title" label="Sample title" defaultValue={sample.title} required maxLength={200} />
                  <TextField name="requestDate" label="Request date" type="date" defaultValue={isoDateInput(latest.requestDate)} />
                  <TextField name="dueDate" label="Due date" type="date" defaultValue={isoDateInput(latest.dueDate)} />
                  <TextField name="completionDate" label="Completion date" type="date" defaultValue={isoDateInput(latest.completionDate)} />
                  <TextField name="size" label="Size" defaultValue={latest.size ?? ''} maxLength={120} />
                  <TextField name="quantity" label="Quantity" type="number" min="1" step="1" defaultValue={latest.quantity ?? ''} />
                  <TextField name="sampleRoom" label="Sample room" defaultValue={latest.sampleRoom ?? ''} maxLength={120} />
                  <TextField name="courier" label="Courier" defaultValue={latest.courier ?? ''} maxLength={120} />
                  <TextField name="trackingNo" label="Tracking number" defaultValue={latest.trackingNo ?? ''} maxLength={160} />
                  <SelectField
                    name="status"
                    label="Status"
                    defaultValue={latest.status}
                    options={SAMPLE_STATUSES.filter((status) =>
                      status === latest.status ||
                      (latest.status === 'REQUESTED' && (status === 'IN_DEVELOPMENT' || status === 'CANCELLED')) ||
                      (latest.status === 'IN_DEVELOPMENT' && status === 'REQUESTED') ||
                      (latest.status === 'REVISION_REQUESTED' && status === 'RESUBMITTED') ||
                      (latest.status === 'RESUBMITTED' && status === 'IN_DEVELOPMENT')
                    ).map((status) => ({ value: status, label: statusLabel(status) }))}
                  />
                  <SelectField
                    name="responsibleUserId"
                    label="Responsible person"
                    defaultValue={sample.responsibleUserId ?? ''}
                    placeholder="Use assigned merchandiser"
                    options={(options?.members ?? []).map((member) => ({ value: member.id, label: member.name }))}
                  />
                </div>
                <SubmitButton>Save sample</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {canUpdate && submittable && latest ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Submit for buyer approval</h2>
              <p className="mt-1 text-xs text-faint">Creates a unified buyer approval request linked to this sample revision and updates the linked T&A approval activity.</p>
              <ActionForm action={submitSampleAction.bind(null, workspaceId, sampleId)} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField name="deadline" label="Buyer approval deadline" type="date" defaultValue={isoDateInput(latest.dueDate)} />
                </div>
                <SubmitButton>Submit sample</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {canUpdate && revisable ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Create new revision</h2>
              <p className="mt-1 text-xs text-faint">Rejected samples are preserved. A new revision copies the latest details so you can rework and resubmit without overwriting history.</p>
              <ActionForm action={reviseSampleAction.bind(null, workspaceId, sampleId)} className="mt-5 space-y-4">
                <TextAreaField name="revisionReason" label="Revision reason" rows={2} placeholder="What is being changed after buyer comments?" />
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <TextField name="dueDate" label="New due date" type="date" />
                  <TextField name="size" label="Size" defaultValue={latest?.size ?? ''} maxLength={120} />
                  <TextField name="quantity" label="Quantity" type="number" min="1" step="1" defaultValue={latest?.quantity ?? ''} />
                  <TextField name="sampleRoom" label="Sample room" defaultValue={latest?.sampleRoom ?? ''} maxLength={120} />
                  <TextField name="courier" label="Courier" defaultValue={latest?.courier ?? ''} maxLength={120} />
                  <TextField name="trackingNo" label="Tracking number" defaultValue={latest?.trackingNo ?? ''} maxLength={160} />
                </div>
                <SubmitButton>Create revision</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Sample history</h2>
              <p className="mt-1 text-xs text-faint">Every revision remains visible with its own buyer approval record</p>
            </div>
            <ul className="divide-y divide-line/70">
              {sample.revisions
                .slice()
                .reverse()
                .map((revision) => (
                  <li key={revision.id} className="space-y-2 px-5 py-4 text-sm sm:px-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink">
                        Revision {revision.revisionNo}
                        {revision.revisionNo === sample.currentRevisionNo ? <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-accent">Current</span> : null}
                      </p>
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + tone(revision.status)}>
                        {statusLabel(revision.status)}
                      </span>
                    </div>
                    <div className="grid gap-2 text-xs text-muted sm:grid-cols-3">
                      <p>Requested: {isoDateInput(revision.requestDate) || '-'}</p>
                      <p>Due: {isoDateInput(revision.dueDate) || '-'}</p>
                      <p>Submitted: {isoDateInput(revision.submissionDate) || '-'}{revision.resubmissionDate ? ' / resubmitted ' + isoDateInput(revision.resubmissionDate) : ''}</p>
                      <p>Size: {revision.size ?? '-'}</p>
                      <p>Quantity: {revision.quantity ?? '-'}</p>
                      <p>Sample room: {revision.sampleRoom ?? '-'}</p>
                    </div>
                    {revision.revisionReason ? <p className="text-xs text-muted"><span className="font-semibold">Revision note:</span> {revision.revisionReason}</p> : null}
                    {revision.buyerComments ? <p className="text-xs text-muted"><span className="font-semibold">Buyer comments:</span> {revision.buyerComments}</p> : null}
                    {revision.rejectionReason ? <p className="text-xs font-medium text-red"><span className="font-semibold">Rejection:</span> {revision.rejectionReason}</p> : null}
                    {revision.approvalRequest ? (
                      <p className="text-xs">
                        <Link href={base + '/approvals/' + revision.approvalRequest.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                          {revision.approvalRequest.approvalNo} - {statusLabel(revision.approvalRequest.status)}
                        </Link>
                        {revision.approvalRequest.deadline ? ' - deadline ' + isoDateInput(revision.approvalRequest.deadline) : ''}
                      </p>
                    ) : null}
                  </li>
                ))}
            </ul>
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
                <p className="mt-1 text-xs text-faint">Sample events are written to the order timeline automatically</p>
              </div>
              {orderTimeline ? <Link href={base + '/orders/' + sample.orderId} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Order</Link> : null}
            </div>
            {orderTimeline ? (
              <TimelineList events={orderTimeline.timeline.slice(0, 15)} timezone={timezone} />
            ) : (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">Order timeline is not available for this role.</p>
            )}
          </section>
        </div>

        <div className="space-y-6">
          {canUpdate && cancellable ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-lg tracking-tight text-ink">Cancel sample</h2>
              <p className="mt-1 text-xs text-faint">Cancelling keeps the sample and its revisions in history and expires any open approval request.</p>
              <ActionForm action={cancelSampleAction.bind(null, workspaceId, sampleId)} className="mt-4 space-y-3">
                <TextField name="reason" label="Cancellation reason" maxLength={500} />
                <SubmitButton className="gmms-button-secondary">Cancel sample</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {latest?.approvalRequest ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-lg tracking-tight text-ink">Buyer approval</h2>
              <p className="mt-2 text-sm text-muted">
                {latest.approvalRequest.approvalNo} - {statusLabel(latest.approvalRequest.status)}
              </p>
              {latest.approvalRequest.deadline ? (
                <p className="mt-1 text-xs text-faint">Deadline {isoDateInput(latest.approvalRequest.deadline)}</p>
              ) : null}
              <Link href={base + '/approvals/' + latest.approvalRequest.id} className="gmms-button-secondary gmms-button-small mt-4 inline-flex">
                Open approval request
              </Link>
            </section>
          ) : null}

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="SAMPLE"
            targetId={sampleId}
            canRead={canReadDocs}
            canUpload={canUpload}
            canUploadVersion={canUpload}
            timezone={timezone}
            heading="Sample photos & documents"
          />
        </div>
      </div>
      <p className="text-xs text-faint">
        Last updated {latest ? formatDateTime(latest.updatedAt, timezone) : '-'}
      </p>
    </div>
  );
}

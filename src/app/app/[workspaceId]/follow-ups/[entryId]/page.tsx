import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import {
  FOLLOW_UP_CATEGORIES,
  getFollowUpEntry,
  listFollowUpTargetOptions
} from '@/lib/workflow/followups';
import { listWorkspaceMemberOptions } from '@/lib/workflow/shared';
import { getOrder } from '@/lib/workflow/orders';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { TimelineList } from '@/components/workflow/timeline-list';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { correctFollowUpEntryAction } from '@/app/actions/phase3';

export const metadata: Metadata = { title: 'Follow-up entry' };

export default async function FollowUpEntryPage({
  params
}: {
  params: Promise<{ workspaceId: string; entryId: string }>;
}) {
  const { workspaceId, entryId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'followup.read', 'module.tna')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let entry: Awaited<ReturnType<typeof getFollowUpEntry>>;
  try {
    entry = await getFollowUpEntry(session.userId, workspaceId, entryId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canCorrect = canWorkflowPage(access, 'followup.correct', 'module.tna', 'write');
  const canUpload = canWorkflowPage(access, 'document.upload', 'module.tna', 'write');
  const canUploadVersion = canWorkflowPage(access, 'document.manage', 'module.tna', 'write');
  const [members, targets] = await Promise.all([
    listWorkspaceMemberOptions(workspaceId),
    canCorrect ? listFollowUpTargetOptions(session.userId, workspaceId) : Promise.resolve([])
  ]);
  const orderTarget = targets.find((item) => item.id === entry.orderId);
  const productionOptions = (orderTarget?.productionOrders ?? []).map((production) => ({
    value: production.id,
    label: production.productionOrderNo + (production.assignedMerchandiserName ? ' - ' + production.assignedMerchandiserName : '')
  }));
  let orderDetail: Awaited<ReturnType<typeof getOrder>> | null = null;
  try {
    orderDetail = await getOrder(session.userId, workspaceId, entry.orderId);
  } catch {
    orderDetail = null;
  }
  const history = entry.history;
  const latestId = history[history.length - 1]?.id;

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Follow-up - ' + statusLabel(entry.category)}
        title={entry.subject}
        description={
          'Order ' + entry.order.orderNo + ' / buyer ' + entry.order.buyer.name +
          (entry.productionOrder ? ' / production ' + entry.productionOrder.productionOrderNo + ' (' + entry.productionOrder.factory.name + ')' : '') +
          '. Recorded ' + formatDateTime(entry.occurredAt, timezone) +
          (entry.createdByName ? ' by ' + entry.createdByName : '') + '.'
        }
        actions={
          <>
            <Link href={base + '/follow-ups'} className="gmms-button-secondary">All follow-ups</Link>
            <Link href={base + '/orders/' + entry.orderId} className="gmms-button-secondary">Open order</Link>
            {entry.productionOrderId ? (
              <Link href={base + '/tna?productionOrderId=' + entry.productionOrderId} className="gmms-button-secondary">Production T&amp;A</Link>
            ) : null}
          </>
        }
      />

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="gmms-card p-5 lg:col-span-2">
          <p className="gmms-label">Discussion</p>
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink2">{entry.discussion}</p>
          {entry.nextAction ? (
            <>
              <p className="gmms-label mt-4">Next action</p>
              <p className="mt-1 text-sm text-ink">{entry.nextAction}</p>
            </>
          ) : null}
          {entry.personContacted ? <p className="mt-4 text-xs text-faint">Person contacted: {entry.personContacted}</p> : null}
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Schedule and ownership</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted">Next follow-up</dt><dd className="font-semibold text-ink">{entry.nextFollowUpDateString ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Responsible</dt><dd className="text-right font-medium text-ink">{entry.responsibleName ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Recorded by</dt><dd className="text-right font-medium text-ink">{entry.createdByName ?? '-'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Version</dt><dd className="text-right font-medium text-ink">{history.length === 1 ? 'Original' : entry.isCurrent ? 'Current (v' + history.length + ')' : 'Superseded (v' + history.length + ')'}</dd></div>
          </dl>
          {entry.supersedesId ? <p className="mt-3 text-xs text-faint">This version supersedes an earlier entry; the original remains visible in history.</p> : null}
        </div>
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="border-b border-line px-5 py-4 sm:px-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Immutable history</h2>
          <p className="mt-1 text-xs text-faint">Corrections append a new entry linked to the original. Earlier entries are never overwritten or deleted.</p>
        </div>
        <ol className="divide-y divide-line/70">
          {history.map((version, index) => (
            <li key={version.id} className="px-5 py-4 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {version.subject}
                    {version.id === latestId ? <span className="ml-2 rounded-full border border-green/20 bg-greenSoft px-2 py-0.5 text-[10px] font-semibold text-green">Current</span> : <span className="ml-2 rounded-full border border-line bg-surface2 px-2 py-0.5 text-[10px] font-semibold text-muted">Superseded</span>}
                  </p>
                  <p className="mt-1 text-xs text-faint">
                    Version {index + 1} - {statusLabel(version.category)} - recorded {formatDateTime(version.occurredAt, timezone)}
                    {version.createdByName ? ' by ' + version.createdByName : ''}
                    {version.supersedesId ? ' - corrects ' + version.supersedesId.slice(0, 8) : ' - original'}
                  </p>
                </div>
                <div className="text-right text-xs text-faint">
                  {version.nextFollowUpDateString ? <p className="font-semibold text-ink">Next: {version.nextFollowUpDateString}</p> : null}
                  {version.responsibleName ? <p>{version.responsibleName}</p> : null}
                </div>
              </div>
              <p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink2">{version.discussion}</p>
              {version.nextAction ? <p className="mt-1 text-xs text-muted">Next action: {version.nextAction}</p> : null}
            </li>
          ))}
        </ol>
      </section>

      {canCorrect ? (
        <section className="gmms-card p-5 sm:p-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Add a correction</h2>
          <p className="mt-1 text-xs text-faint">
            The form is prefilled from the current version. Saving creates a new entry that supersedes it; the earlier version stays in history and on the order timeline.
          </p>
          <ActionForm action={correctFollowUpEntryAction.bind(null, workspaceId, entry.id)} className="mt-5 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                name="productionOrderId"
                label="Production order (optional)"
                defaultValue={entry.productionOrderId ?? ''}
                placeholder="Order-level follow-up"
                options={productionOptions}
              />
              <SelectField
                name="category"
                label="Category"
                defaultValue={entry.category}
                options={FOLLOW_UP_CATEGORIES.map((category) => ({ value: category, label: statusLabel(category) }))}
              />
              <TextField name="subject" label="Subject" defaultValue={entry.subject} maxLength={200} />
              <TextField name="personContacted" label="Person contacted" defaultValue={entry.personContacted ?? ''} maxLength={200} />
              <SelectField
                name="responsibleUserId"
                label="Responsible person"
                defaultValue={entry.responsibleUserId ?? ''}
                placeholder="Assigned merchandiser"
                options={members.map((member) => ({ value: member.id, label: member.name }))}
              />
              <TextField name="nextFollowUpDate" label="Next follow-up date" type="date" defaultValue={isoDateInput(entry.nextFollowUpDate)} />
            </div>
            <TextAreaField name="discussion" label="Discussion" rows={4} defaultValue={entry.discussion} />
            <TextAreaField name="nextAction" label="Next action" rows={2} defaultValue={entry.nextAction ?? ''} />
            <TextAreaField name="correctionReason" label="Correction reason" rows={2} placeholder="Why is this correction needed?" />
            <SubmitButton>Save correction as new entry</SubmitButton>
          </ActionForm>
        </section>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <DocumentsPanel
          workspaceId={workspaceId}
          userId={session.userId}
          targetType="FOLLOW_UP"
          targetId={entry.id}
          canRead={canWorkflowPage(access, 'document.read', 'module.tna')}
          canUpload={canUpload}
          canUploadVersion={canUploadVersion || canUpload}
          timezone={timezone}
          heading="Follow-up documents"
        />
        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4 sm:px-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
            <p className="mt-1 text-xs text-faint">Follow-up creation and corrections appear automatically</p>
          </div>
          <div className="p-4 sm:p-5">
            {orderDetail ? (
              <TimelineList events={orderDetail.timeline.slice(0, 15)} timezone={timezone} />
            ) : (
              <p className="text-sm text-muted">Order timeline is not available.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

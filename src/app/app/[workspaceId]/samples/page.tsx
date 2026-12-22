import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  SAMPLE_CATEGORIES,
  SAMPLE_STATUSES,
  listSampleFormOptions,
  listSamples
} from '@/lib/workflow/samples';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createSampleAction } from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'Samples' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function tone(status: string): string {
  if (status === 'OVERDUE' || status === 'REJECTED') return 'border-red/20 bg-redSoft text-red';
  if (status === 'DUE_TODAY' || status === 'REVISION_REQUESTED') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (status === 'APPROVED' || status === 'COMPLETED') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'APPROVAL_PENDING' || status === 'SUBMITTED') return 'border-accent/30 bg-accentSoft text-accent';
  return 'border-line bg-surface2 text-muted';
}

export default async function SamplesPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'sample.read', 'module.samples')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = first(query.search);
  const category = first(query.category).toUpperCase();
  const status = first(query.status).toUpperCase();
  const dueState = first(query.dueState).toUpperCase();
  const canCreate = canWorkflowPage(access, 'sample.create', 'module.samples', 'write');
  const [list, options] = await Promise.all([
    listSamples(session.userId, workspaceId, {
      search: search || null,
      category: category || null,
      status: status || null,
      dueState: dueState || null,
      limit: 300
    }),
    canCreate
      ? listSampleFormOptions(session.userId, workspaceId)
      : Promise.resolve({ orders: [], members: [] })
  ]);
  const base = '/app/' + workspaceId;
  const summary = list.summary;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Product development"
        title="Samples"
        description={
          'Sample requests, revisions and buyer decisions. Today is ' + list.today + ' (' +
          access.workspace.timezone + '). Rejections create a new revision; old revisions remain in history.'
        }
        actions={
          <>
            <Link href={base + '/approvals'} className="gmms-button-secondary">Buyer approvals</Link>
            <Link href={base + '/dashboard'} className="gmms-button-secondary">Dashboard</Link>
          </>
        }
      />

      <section aria-label="Sample summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {[
          { label: 'Samples', value: summary.total, cls: 'text-ink' },
          { label: 'Overdue', value: summary.overdue, cls: 'text-red' },
          { label: 'Due today', value: summary.dueToday, cls: 'text-[#6E4E14]' },
          { label: 'Upcoming', value: summary.upcoming, cls: 'text-accent' },
          { label: 'Approvals waiting', value: summary.approvalsWaiting, cls: 'text-ink' },
          { label: 'Approved', value: summary.approved, cls: 'text-green' },
          { label: 'Revisions', value: summary.revisionRequested, cls: 'text-[#6E4E14]' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-3xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      {canCreate ? (
        <section className="gmms-card p-5 sm:p-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Request a sample</h2>
          <p className="mt-1 text-xs text-faint">Create the request with its due date, size and quantity. Submit it later to create a buyer approval request.</p>
          {options.orders.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No active orders are available yet. Confirm an order before requesting samples.</p>
          ) : (
            <ActionForm action={createSampleAction.bind(null, workspaceId)} className="mt-5 space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <SelectField
                  name="orderId"
                  label="Order"
                  required
                  placeholder="Select an order"
                  options={options.orders.map((order) => ({
                    value: order.id,
                    label: order.orderNo + ' - ' + order.buyer.name + (order.styleNo ? ' (' + order.styleNo + ')' : '')
                  }))}
                />
                <SelectField
                  name="productionOrderId"
                  label="Production order"
                  placeholder="Order-level sample"
                  options={options.orders.flatMap((order) =>
                    order.productionOrders.map((production) => ({
                      value: production.id,
                      label: production.productionOrderNo + ' - ' + order.orderNo + ' / ' + production.factory.name
                    }))
                  )}
                />
                <SelectField
                  name="category"
                  label="Sample category"
                  required
                  defaultValue="FIT"
                  options={SAMPLE_CATEGORIES.map((item) => ({ value: item, label: statusLabel(item) }))}
                />
                <TextField name="title" label="Sample title" required placeholder="Fit sample - style 123" maxLength={200} />
                <TextField name="size" label="Size / size set" placeholder="M, L, XL" maxLength={120} />
                <TextField name="quantity" label="Quantity (pcs)" type="number" min="1" step="1" />
                <TextField name="requestDate" label="Request date" type="date" />
                <TextField name="dueDate" label="Due date" type="date" />
                <TextField name="sampleRoom" label="Sample room" maxLength={120} />
                <TextField name="courier" label="Courier" maxLength={120} />
                <TextField name="trackingNo" label="Tracking number" maxLength={160} />
                <SelectField
                  name="responsibleUserId"
                  label="Responsible person"
                  placeholder="Assigned merchandiser"
                  options={options.members.map((member) => ({ value: member.id, label: member.name }))}
                />
              </div>
              <TextAreaField name="revisionReason" label="Notes" rows={2} />
              <SubmitButton>Create sample request</SubmitButton>
            </ActionForm>
          )}
        </section>
      ) : null}

      <section className="gmms-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Sample register</h2>
            <p className="mt-1 text-xs text-faint">Latest revision per sample with buyer approval state</p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="sample-search" className="gmms-label">Search</label>
              <input id="sample-search" name="search" defaultValue={search} placeholder="Sample no, title, order, buyer" className="gmms-input" />
            </div>
            <div>
              <label htmlFor="sample-category" className="gmms-label">Category</label>
              <select id="sample-category" name="category" defaultValue={category} className="gmms-input">
                <option value="">All</option>
                {SAMPLE_CATEGORIES.map((item) => (
                  <option key={item} value={item}>{statusLabel(item)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sample-status" className="gmms-label">Status</label>
              <select id="sample-status" name="status" defaultValue={status} className="gmms-input">
                <option value="">All</option>
                {SAMPLE_STATUSES.map((item) => (
                  <option key={item} value={item}>{statusLabel(item)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sample-due-state" className="gmms-label">Due state</label>
              <select id="sample-due-state" name="dueState" defaultValue={dueState} className="gmms-input">
                <option value="">All</option>
                <option value="OVERDUE">Overdue</option>
                <option value="DUE_TODAY">Due today</option>
                <option value="UPCOMING">Upcoming</option>
                <option value="CLOSED">Closed</option>
              </select>
            </div>
            <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          </form>
        </div>
        {list.items.length === 0 ? (
          <div className="px-5 py-8 sm:px-6">
            <EmptyState
              title="No samples match this view"
              description="Request a sample from an active order or clear the filters above."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Sample</th>
                  <th className="px-4 py-3">Order / production</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Due</th>
                  <th className="px-4 py-3">Revision</th>
                  <th className="px-4 py-3">Approval</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {list.items.map((sample) => (
                  <tr key={sample.id} className="hover:bg-surface2/60">
                    <td className="px-4 py-3">
                      <Link href={base + '/samples/' + sample.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {sample.sampleNo}
                      </Link>
                      <p className="mt-0.5 max-w-[220px] truncate text-xs text-faint">{sample.title}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {sample.order.orderNo} / {sample.order.buyer.name}
                      {sample.productionOrder ? <span className="block text-faint">{sample.productionOrder.productionOrderNo}</span> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{statusLabel(sample.category)}</td>
                    <td className="px-4 py-3">
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + tone(sample.status)}>
                        {statusLabel(sample.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {sample.latestRevision?.dueDate ? sample.latestRevision.dueDate.toISOString().slice(0, 10) : '-'}
                      {sample.derivedStatus === 'OVERDUE' ? <span className="block font-semibold text-red">{sample.overdueDays}d overdue</span> : null}
                      {sample.derivedStatus === 'DUE_TODAY' ? <span className="block font-semibold text-[#6E4E14]">Due today</span> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">Rev {sample.currentRevisionNo}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {sample.latestRevision?.approvalRequest ? (
                        <Link
                          href={base + '/approvals/' + sample.latestRevision.approvalRequest.id}
                          className="font-semibold text-ink underline-offset-4 hover:underline"
                        >
                          {sample.latestRevision.approvalRequest.approvalNo} - {statusLabel(sample.latestRevision.approvalRequest.status)}
                        </Link>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

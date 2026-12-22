import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  APPROVAL_REQUEST_STATUSES,
  APPROVAL_TYPES,
  listApprovalRequests
} from '@/lib/workflow/approvals';
import { approvalFeatureForType } from '@/lib/workflow/materials-calc';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Buyer approvals' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function tone(status: string, overdue?: boolean): string {
  if (overdue) return 'border-red/20 bg-redSoft text-red';
  if (status === 'APPROVED' || status === 'WAIVED') return 'border-green/20 bg-greenSoft text-green';
  if (status === 'REJECTED' || status === 'EXPIRED') return 'border-red/20 bg-redSoft text-red';
  if (status === 'PENDING') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

export default async function ApprovalsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'approval.read', 'module.samples') && !canWorkflowPage(access, 'approval.read', 'module.materials') && !canWorkflowPage(access, 'approval.read', 'module.orders')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = first(query.search);
  const status = first(query.status).toUpperCase();
  const type = first(query.type).toUpperCase();
  const overdueOnly = first(query.overdue) === '1';
  const page = Number(first(query.page) || '1');
  const list = await listApprovalRequests(session.userId, workspaceId, {
    search: search || null,
    status: status || null,
    type: type || null,
    overdueOnly,
    page: Number.isFinite(page) ? page : 1,
    pageSize: 50
  });
  const base = '/app/' + workspaceId;
  const features = access.entitlement.features;
  const allowedTypes = APPROVAL_TYPES.filter((item) => features[approvalFeatureForType(item)]?.enabled === true);
  const canCreate = canWorkflowPage(access, 'approval.create', 'module.samples', 'write') ||
    canWorkflowPage(access, 'approval.create', 'module.materials', 'write') ||
    canWorkflowPage(access, 'approval.create', 'module.orders', 'write');
  const summary = list.summary;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Buyer decisions"
        title="Buyer approvals"
        description={
          'One record for every buyer decision: fit, size set, PP and shipment samples, lab dips, fabric, trims, artwork, print, embroidery and price. Today is ' +
          list.today + '.'
        }
        actions={
          <>
            {canCreate ? <Link href={base + '/approvals/new'} className="gmms-button">New approval request</Link> : null}
            <Link href={base + '/samples'} className="gmms-button-secondary">Samples</Link>
            <Link href={base + '/materials'} className="gmms-button-secondary">Materials</Link>
          </>
        }
      />

      <section aria-label="Approval summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="gmms-card p-4">
          <p className="gmms-label">Pending</p>
          <p className="mt-1 font-display text-3xl font-semibold text-ink">{summary.pending}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Overdue</p>
          <p className="mt-1 font-display text-3xl font-semibold text-red">{summary.overdue}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Approved</p>
          <p className="mt-1 font-display text-3xl font-semibold text-green">{summary.approved}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Rejected</p>
          <p className="mt-1 font-display text-3xl font-semibold text-red">{summary.rejected}</p>
        </div>
        <div className="gmms-card p-4">
          <p className="gmms-label">Drafts</p>
          <p className="mt-1 font-display text-3xl font-semibold text-muted">{summary.draft}</p>
        </div>
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Approval register</h2>
            <p className="mt-1 text-xs text-faint">Submission and decision history is preserved for each request</p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="approval-search" className="gmms-label">Search</label>
              <input id="approval-search" name="search" defaultValue={search} placeholder="Approval no, title, order, buyer" className="gmms-input" />
            </div>
            <div>
              <label htmlFor="approval-status" className="gmms-label">Status</label>
              <select id="approval-status" name="status" defaultValue={status} className="gmms-input">
                <option value="">All</option>
                {APPROVAL_REQUEST_STATUSES.map((item) => (
                  <option key={item} value={item}>{statusLabel(item)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="approval-type" className="gmms-label">Type</label>
              <select id="approval-type" name="type" defaultValue={type} className="gmms-input">
                <option value="">All</option>
                {allowedTypes.map((item) => (
                  <option key={item} value={item}>{statusLabel(item)}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-xs text-muted">
              <input type="checkbox" name="overdue" value="1" defaultChecked={overdueOnly} className="h-4 w-4" />
              Overdue only
            </label>
            <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          </form>
        </div>
        {list.items.length === 0 ? (
          <div className="px-5 py-8 sm:px-6">
            <EmptyState
              title="No approval requests match this view"
              description="Create a buyer approval request directly or submit a sample/lab dip to generate one automatically."
              action={canCreate ? <Link href={base + '/approvals/new'} className="gmms-button">New approval request</Link> : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Approval</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Order / factory</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {list.items.map((item) => (
                  <tr key={item.id} className="hover:bg-surface2/60">
                    <td className="px-4 py-3">
                      <Link href={base + '/approvals/' + item.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {item.approvalNo}
                      </Link>
                      <p className="mt-0.5 max-w-[230px] truncate text-xs text-faint">{item.title}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {item.sample ? item.sample.sampleNo + ' / ' + item.sample.title : null}
                      {item.labDip ? item.labDip.labDipNo + ' / ' + item.labDip.colorName : null}
                      {item.fabricBooking ? item.fabricBooking.fabricBookingNo + ' / ' + item.fabricBooking.fabricName : null}
                      {item.trimBooking ? item.trimBooking.trimBookingNo + ' / ' + item.trimBooking.itemName : null}
                      {!item.sample && !item.labDip && !item.fabricBooking && !item.trimBooking ? '-' : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {item.order.orderNo} / {item.order.buyer.name}
                      {item.productionOrder ? <span className="block text-faint">{item.productionOrder.productionOrderNo} / {item.productionOrder.factory.name}</span> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{statusLabel(item.type)}</td>
                    <td className="px-4 py-3">
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + tone(item.status, item.isOverdue)}>
                        {statusLabel(item.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {item.deadlineString ?? '-'}
                      {item.timeline.isOverdue ? <span className="block font-semibold text-red">{item.timeline.overdueDays}d overdue</span> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{item._count.submissions} entries</td>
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

import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { getOrderActiveUsage, listOrders } from '@/lib/workflow/orders';
import { formatAmount } from '@/lib/workflow/shared';
import { formatDate } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Orders' };

const STATUSES = ['ALL', 'DRAFT', 'CONFIRMED', 'ON_HOLD', 'IN_PRODUCTION', 'READY_TO_SHIP', 'PARTIALLY_SHIPPED', 'SHIPPED', 'COMPLETED', 'CANCELLED'];

export default async function OrdersPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ search?: string; status?: string; page?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'order.read', 'module.orders')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = (query.search ?? '').trim();
  const status = (query.status ?? 'ALL').toUpperCase();
  const page = Math.max(1, Number(query.page ?? 1) || 1);
  const [result, usage] = await Promise.all([
    listOrders(session.userId, workspaceId, { search, status, page, pageSize: 25 }),
    getOrderActiveUsage(session.userId, workspaceId)
  ]);
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canExport = canWorkflowPage(access, 'order.export', 'module.orders', 'read');
  const canReadQuotations = canWorkflowPage(access, 'quotation.read', 'module.quotation');
  const exportQuery = '?search=' + encodeURIComponent(search) + '&status=' + encodeURIComponent(status);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Merchandising"
        title="Orders"
        description="Buyer orders converted from accepted quotations, confirmed with revision history and colour/size breakdowns, then produced or allocated to factories."
        actions={
          <>
            {canExport ? (
              <>
                <a href={'/api/workspaces/' + workspaceId + '/exports/orders' + exportQuery} className="gmms-button-secondary">Export CSV</a>
                <a href={'/api/workspaces/' + workspaceId + '/exports/orders' + exportQuery + '&format=xlsx'} className="gmms-button-secondary">Export Excel</a>
                <a href={'/api/workspaces/' + workspaceId + '/exports/orders' + exportQuery + '&format=pdf'} className="gmms-button-secondary">Export PDF</a>
              </>
            ) : null}
            {canReadQuotations ? <Link href={base + '/quotations'} className="gmms-button">Accepted quotations</Link> : null}
          </>
        }
      />

      <section aria-label="Active order usage" className="gmms-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div>
          <p className="gmms-label">Active order limit</p>
          <p className="mt-1 font-display text-2xl font-semibold tracking-tight text-ink">
            {usage.active} active
            {usage.limit !== null ? <span className="text-muted"> / {usage.limit} allowed</span> : <span className="text-muted"> · unlimited on {usage.planName ?? 'this plan'}</span>}
          </p>
          <p className="mt-1 text-xs text-faint">Active statuses: confirmed, on hold, in production, ready to ship, partially shipped and shipped.</p>
        </div>
        {usage.limit !== null && usage.active >= usage.limit ? (
          <span className="rounded-full border border-red/25 bg-redSoft px-3 py-1.5 text-xs font-semibold text-red">Active order limit reached</span>
        ) : (
          <span className="rounded-full border border-green/25 bg-greenSoft px-3 py-1.5 text-xs font-semibold text-green">Capacity available</span>
        )}
      </section>

      <form method="get" className="gmms-card grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end sm:p-6">
        <div>
          <label htmlFor="order-search" className="gmms-label">Search</label>
          <input id="order-search" name="search" defaultValue={search} placeholder="Order number, buyer PO, style or buyer" className="gmms-input" />
        </div>
        <div>
          <label htmlFor="order-status" className="gmms-label">Status</label>
          <select id="order-status" name="status" defaultValue={status} className="gmms-input">
            {STATUSES.map((item) => (
              <option key={item} value={item}>{item === 'ALL' ? 'All statuses' : statusLabel(item)}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="gmms-button">Filter</button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          title={search || status !== 'ALL' ? 'No orders match these filters' : 'No orders yet'}
          description={search || status !== 'ALL' ? 'Adjust the filters to see other orders.' : 'Accept a buyer quotation and convert it into an order to get started.'}
          action={canReadQuotations ? <Link href={base + '/quotations'} className="gmms-button">Open quotations</Link> : undefined}
        />
      ) : (
        <section className="gmms-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-sm">
              <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-5 py-3 font-semibold">Order</th>
                  <th className="px-4 py-3 font-semibold">Buyer</th>
                  <th className="px-4 py-3 font-semibold">Buyer PO</th>
                  <th className="px-4 py-3 font-semibold">Style</th>
                  <th className="px-4 py-3 font-semibold">Quantity</th>
                  <th className="px-4 py-3 font-semibold">Unit price</th>
                  <th className="px-4 py-3 font-semibold">Order value</th>
                  <th className="px-4 py-3 font-semibold">Delivery</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Production</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {result.items.map((item) => (
                  <tr key={item.id} className="transition hover:bg-surface2/40">
                    <td className="px-5 py-3 font-semibold text-ink">
                      <Link href={base + '/orders/' + item.id} className="underline-offset-4 hover:underline">{item.orderNo}</Link>
                    </td>
                    <td className="px-4 py-3 text-ink2">{item.buyer.name}</td>
                    <td className="px-4 py-3 text-ink2">{item.buyerPoNo ?? '—'}</td>
                    <td className="px-4 py-3 text-ink2">{item.styleNo ?? '—'}</td>
                    <td className="px-4 py-3 tabular-nums text-ink2">{item.quantity.toString()}</td>
                    <td className="px-4 py-3 tabular-nums text-ink2">{formatAmount(item.unitPrice)} {item.currency}</td>
                    <td className="px-4 py-3 tabular-nums text-ink2">{formatAmount(item.orderValue)} {item.currency}</td>
                    <td className="px-4 py-3 text-ink2">{formatDate(item.deliveryDate, timezone)}</td>
                    <td className="px-4 py-3"><span className="gmms-chip">{statusLabel(item.status)}</span></td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {item.productionOrders.length === 0
                        ? '—'
                        : item.productionOrders.map((productionOrder) => productionOrder.productionOrderNo).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-xs text-faint">
            <span>{result.total} order{result.total === 1 ? '' : 's'}</span>
            <div className="flex gap-2">
              {result.page > 1 ? (
                <Link href={base + '/orders?search=' + encodeURIComponent(search) + '&status=' + encodeURIComponent(status) + '&page=' + (result.page - 1)} className="gmms-button-secondary gmms-button-small">Previous</Link>
              ) : null}
              {result.page * result.pageSize < result.total ? (
                <Link href={base + '/orders?search=' + encodeURIComponent(search) + '&status=' + encodeURIComponent(status) + '&page=' + (result.page + 1)} className="gmms-button-secondary gmms-button-small">Next</Link>
              ) : null}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

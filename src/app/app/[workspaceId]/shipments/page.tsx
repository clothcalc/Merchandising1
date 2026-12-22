import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { listShipments, SHIPMENT_STATUSES } from '@/lib/workflow/shipments';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader, SectionCard } from '@/components/app/page-header';
import { quantity, shipmentStatusTone, StatusBadge } from '@/components/workflow/phase6-ui';

export const metadata: Metadata = { title: 'Shipments' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function ShipmentsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'shipment.read', 'module.shipment')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = first(query.search);
  const status = first(query.status).toUpperCase();
  const orderId = first(query.orderId);
  const base = '/app/' + workspaceId;
  const canCreate = canWorkflowPage(access, 'shipment.create', 'module.shipment', 'write');
  const list = await listShipments(session.userId, workspaceId, {
    search: search || null,
    status: status || null,
    orderId: orderId || null
  });
  const summary = list.summary;
  const today = isoDateInput(new Date());

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Logistics"
        title="Shipments"
        description="Partial, consolidated and balance shipments across one or more production orders, with over-shipment exceptions, buyer confirmation records and printable shipping documents."
        actions={
          <>
            {canWorkflowPage(access, 'commercial_invoice.read', 'module.shipment') ? (
              <Link href={base + '/invoices'} className="gmms-button-secondary">Commercial invoices</Link>
            ) : null}
            {canWorkflowPage(access, 'payment_receipt.read', 'module.payments') ? (
              <Link href={base + '/payments'} className="gmms-button-secondary">Payments</Link>
            ) : null}
            <Link href={base + '/risk'} className="gmms-button-secondary">Order risk</Link>
            {canCreate ? <Link href={base + '/shipments/new'} className="gmms-button">New shipment</Link> : null}
          </>
        }
      />

      {orderId ? (
        <div className="gmms-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="text-muted">Filtered to one order.</span>
          <Link href={base + '/shipments'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Clear order filter</Link>
        </div>
      ) : null}

      <section aria-label="Shipment summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {[
          { label: 'Shipments', value: summary.draft + summary.booked + summary.inTransit + summary.delivered + summary.cancelled, cls: 'text-ink' },
          { label: 'Draft', value: summary.draft, cls: 'text-ink' },
          { label: 'Booked', value: summary.booked, cls: 'text-ink' },
          { label: 'In transit', value: summary.inTransit, cls: 'text-blue' },
          { label: 'Delivered', value: summary.delivered, cls: 'text-green' },
          { label: 'Pending buyer confirmation', value: summary.pendingConfirmation, cls: summary.pendingConfirmation > 0 ? 'text-[#6E4E14]' : 'text-ink' },
          { label: 'Allocated quantity', value: quantity(summary.totalAllocatedQuantity), cls: 'text-ink' },
          { label: 'Cancelled', value: summary.cancelled, cls: 'text-muted' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-2xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      <section className="gmms-card p-5 sm:p-6">
        <form method="get" className="flex flex-wrap items-end gap-3">
          {orderId ? <input type="hidden" name="orderId" value={orderId} /> : null}
          <div className="min-w-[220px] flex-1">
            <label htmlFor="shipment-search" className="gmms-label">Search</label>
            <input id="shipment-search" name="search" defaultValue={search} placeholder="Shipment no, BL, container, order, buyer" className="gmms-input" />
          </div>
          <div>
            <label htmlFor="shipment-status" className="gmms-label">Status</label>
            <select id="shipment-status" name="status" defaultValue={status} className="gmms-input">
              <option value="">All statuses</option>
              {SHIPMENT_STATUSES.map((item) => (
                <option key={item} value={item}>{statusLabel(item)}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          <Link href={base + '/shipments'} className="gmms-button-secondary gmms-button-small">Reset</Link>
        </form>
      </section>

      {list.items.length === 0 ? (
        <EmptyState
          title="No shipments match this view"
          description={
            canCreate
              ? 'Create a shipment for a confirmed order, allocate one or more production orders and then book it.'
              : 'Clear the filters or ask a logistics team member to record shipments.'
          }
          action={canCreate ? <Link href={base + '/shipments/new'} className="gmms-button">New shipment</Link> : undefined}
        />
      ) : (
        <SectionCard title="Shipments" description="Newest first - draft, booked, in transit, delivered and cancelled">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1140px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Shipment</th>
                  <th className="px-4 py-3">Order / buyer</th>
                  <th className="px-4 py-3">Type / mode</th>
                  <th className="px-4 py-3">ETD / ETA</th>
                  <th className="px-4 py-3">Quantity / cartons</th>
                  <th className="px-4 py-3">Production orders</th>
                  <th className="px-4 py-3">Buyer confirmation</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {list.items.map((shipment) => {
                  const etd = isoDateInput(shipment.etd);
                  const eta = isoDateInput(shipment.eta);
                  const overdue =
                    ((shipment.status === 'DRAFT' || shipment.status === 'BOOKED') && !!etd && etd < today) ||
                    (shipment.status === 'IN_TRANSIT' && !!eta && eta < today);
                  return (
                    <tr key={shipment.id} className="align-top hover:bg-surface2/60">
                      <td className="px-4 py-3">
                        <Link href={base + '/shipments/' + shipment.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                          {shipment.shipmentNo}
                        </Link>
                        <p className="mt-0.5 text-xs text-faint">{shipment.blNo ?? shipment.forwarderName ?? 'No BL yet'}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        <Link href={base + '/orders/' + shipment.order.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                          {shipment.order.orderNo}
                        </Link>
                        <p className="mt-0.5">{shipment.order.buyer.name}</p>
                        <p className="mt-0.5 text-faint">{shipment.order.styleNo}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {statusLabel(shipment.shipmentType)}
                        <p className="mt-0.5 text-faint">{statusLabel(shipment.mode)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        <span className={overdue ? 'font-semibold text-red' : ''}>{etd || '-'}</span>
                        <p className={overdue ? 'mt-0.5 text-red' : 'mt-0.5 text-faint'}>{eta || '-'}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {quantity(shipment.totalShippedQuantity)} units
                        <p className="mt-0.5 text-faint">{shipment.totalCartons ?? 0} cartons</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {shipment.productionOrderCount}
                        {shipment.pendingExceptionCount > 0 ? (
                          <p className="mt-0.5 font-semibold text-[#6E4E14]">{shipment.pendingExceptionCount} exception(s) pending</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={shipment.buyerConfirmationStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={shipment.status} tone={shipmentStatusTone(shipment.status, overdue)} />
                        {overdue ? <p className="mt-1 text-[11px] font-semibold text-red">Overdue</p> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}

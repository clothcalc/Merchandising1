import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canBuyingHouse, canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listProductionOrders, PRODUCTION_ORDER_STATUSES } from '@/lib/workflow/orders';
import { formatAmount } from '@/lib/workflow/shared';
import { formatDate } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { updateProductionOrderAction } from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Production orders' };

export default async function ProductionOrdersPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'production_order.read', 'module.orders')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const productionOrders = await listProductionOrders(session.userId, workspaceId);
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const buyingHouse = canBuyingHouse(access);
  const canUpdate = buyingHouse && canWorkflowPage(access, 'production_order.update', 'module.orders', 'write');
  const canClose = access.permissions.has('production_order.close');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Merchandising"
        title="Production orders"
        description={
          buyingHouse
            ? 'Factory allocations created from confirmed buyer orders. Factory PO numbers, quantities and status are tracked per allocation.'
            : 'Production orders created automatically when buyer orders are confirmed in factory mode.'
        }
        actions={<Link href={base + '/orders'} className="gmms-button-secondary">Open orders</Link>}
      />

      {productionOrders.length === 0 ? (
        <EmptyState
          title="No production orders yet"
          description={
            buyingHouse
              ? 'Confirm an order and allocate its quantity to one or more factories.'
              : 'Confirm an order to automatically create its production order.'
          }
          action={<Link href={base + '/orders'} className="gmms-button">Open orders</Link>}
        />
      ) : (
        <div className="space-y-4">
          {productionOrders.map((productionOrder) => (
            <section key={productionOrder.id} className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-display text-lg tracking-tight text-ink">
                    {productionOrder.productionOrderNo} · {productionOrder.factory.name}
                  </h2>
                  <p className="mt-1 text-xs text-faint">
                    Order{' '}
                    <Link href={base + '/orders/' + productionOrder.order.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                      {productionOrder.order.orderNo}
                    </Link>
                    {' '}· buyer PO {productionOrder.order.buyerPoNo ?? '—'} · factory code {productionOrder.factory.code}
                    {productionOrder.factory.countryCode ? ' · ' + productionOrder.factory.countryCode : ''}
                  </p>
                </div>
                <span className="gmms-chip">{statusLabel(productionOrder.status)}</span>
              </div>
              <dl className="grid gap-4 px-5 py-4 text-sm sm:grid-cols-3 sm:px-6 lg:grid-cols-5">
                <div>
                  <dt className="gmms-label">Quantity</dt>
                  <dd className="mt-1 tabular-nums text-ink">{productionOrder.quantity.toString()} pcs</dd>
                </div>
                <div>
                  <dt className="gmms-label">Factory PO</dt>
                  <dd className="mt-1 text-ink">{productionOrder.factoryPoNo ?? '—'}</dd>
                </div>
                <div>
                  <dt className="gmms-label">Factory price</dt>
                  <dd className="mt-1 tabular-nums text-ink">{formatAmount(productionOrder.unitPrice)} {productionOrder.currency ?? ''}</dd>
                </div>
                <div>
                  <dt className="gmms-label">Delivery</dt>
                  <dd className="mt-1 text-ink">{formatDate(productionOrder.deliveryDate, timezone)}</dd>
                </div>
                <div>
                  <dt className="gmms-label">Source factory quotation</dt>
                  <dd className="mt-1 text-ink">
                    {productionOrder.sourceFactoryQuotationVersion
                      ? 'v' + productionOrder.sourceFactoryQuotationVersion.versionNo + ' · ' + formatAmount(productionOrder.sourceFactoryQuotationVersion.fobPrice) + ' ' + productionOrder.sourceFactoryQuotationVersion.currency
                      : '—'}
                  </dd>
                </div>
              </dl>
              {productionOrder.sourceFactoryQuotationVersion?.leadTimeDays !== null && productionOrder.sourceFactoryQuotationVersion?.leadTimeDays !== undefined ? (
                <p className="px-5 pb-3 text-xs text-faint sm:px-6">Quoted lead time: {productionOrder.sourceFactoryQuotationVersion.leadTimeDays} days</p>
              ) : null}

              {canUpdate ? (
                <details className="border-t border-line px-5 py-4 sm:px-6">
                  <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Update production order</summary>
                  <ActionForm action={updateProductionOrderAction.bind(null, workspaceId, productionOrder.id)} className="mt-4 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <TextField name="factoryPoNo" label="Factory PO number" defaultValue={productionOrder.factoryPoNo ?? ''} />
                      <TextField name="factoryStyleNo" label="Factory style number" defaultValue={productionOrder.factoryStyleNo ?? ''} />
                      <TextField name="unitPrice" label="Factory unit price" type="number" step="0.0001" min="0" defaultValue={productionOrder.unitPrice?.toString() ?? ''} />
                      <TextField name="currency" label="Currency" maxLength={3} defaultValue={productionOrder.currency ?? ''} />
                      <TextField name="deliveryDate" label="Delivery date" type="date" defaultValue={productionOrder.deliveryDate ? productionOrder.deliveryDate.toISOString().slice(0, 10) : ''} />
                      <TextField name="shipmentDate" label="Shipment date" type="date" defaultValue={productionOrder.shipmentDate ? productionOrder.shipmentDate.toISOString().slice(0, 10) : ''} />
                    </div>
                    {productionOrder.status !== 'COMPLETED' && productionOrder.status !== 'CANCELLED' ? (
                      <SelectField
                        name="status"
                        label="Status transition"
                        placeholder="Keep current status"
                        options={PRODUCTION_ORDER_STATUSES.filter((item) => {
                          if (item === productionOrder.status) return false;
                          if (productionOrder.status === 'PLANNED') return item === 'IN_PROGRESS' || item === 'CANCELLED';
                          if (productionOrder.status === 'IN_PROGRESS') return item === 'COMPLETED' || item === 'CANCELLED';
                          return false;
                        }).filter((item) => item !== 'CANCELLED' && item !== 'COMPLETED' ? true : canClose).map((item) => ({ value: item, label: statusLabel(item) }))}
                        hint={canClose ? 'Completed and cancelled statuses require production close permission.' : 'Only in-progress is available without production close permission.'}
                      />
                    ) : null}
                    <SubmitButton className="gmms-button-secondary gmms-button-small">Save production order</SubmitButton>
                  </ActionForm>
                </details>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

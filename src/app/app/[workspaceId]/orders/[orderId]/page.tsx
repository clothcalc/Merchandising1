import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canBuyingHouse, canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getOrder, PRODUCTION_ORDER_STATUSES } from '@/lib/workflow/orders';
import { getOrderShipmentSummary, listShipments } from '@/lib/workflow/shipments';
import { ACTIVE_COMMERCIAL_INVOICE_STATUSES, listCommercialInvoices } from '@/lib/workflow/commercial-documents';
import { listFactoryOptions, listProductCategories, listSuppressibleCategories } from '@/lib/workflow/catalog';
import { compareFactoryQuotations } from '@/lib/workflow/factory-quotations';
import { formatAmount, getWorkspaceMemberNameMap, listWorkspaceMemberOptions } from '@/lib/workflow/shared';
import { formatDate, formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { TimelineList } from '@/components/workflow/timeline-list';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import {
  allocateProductionOrderAction,
  cancelOrderAction,
  changeOrderStatusAction,
  confirmOrderAction,
  setOrderBreakdownsAction,
  updateOrderAction,
  updateProductionOrderAction
} from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Order' };

const MANUAL_NEXT: Record<string, string[]> = {
  CONFIRMED: ['ON_HOLD', 'IN_PRODUCTION'],
  ON_HOLD: ['CONFIRMED', 'IN_PRODUCTION'],
  IN_PRODUCTION: ['ON_HOLD', 'READY_TO_SHIP'],
  READY_TO_SHIP: ['ON_HOLD'],
  SHIPPED: ['COMPLETED']
};

const CANCELLABLE = ['DRAFT', 'CONFIRMED', 'ON_HOLD', 'IN_PRODUCTION'];

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="gmms-label">{label}</dt>
      <dd className="mt-1 break-words text-sm text-ink">{value}</dd>
    </div>
  );
}

export default async function OrderDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string; orderId: string }>;
  searchParams: Promise<{ notice?: string }>;
}) {
  const { workspaceId, orderId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'order.read', 'module.orders')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let order: Awaited<ReturnType<typeof getOrder>>;
  try {
    order = await getOrder(session.userId, workspaceId, orderId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const buyingHouse = canBuyingHouse(access);
  const memberNames = await getWorkspaceMemberNameMap(workspaceId);

  const canOperational = canWorkflowPage(access, 'order.update.operational', 'module.orders', 'write');
  const canCommercial = access.permissions.has('order.update.commercial');
  const canApprove = canWorkflowPage(access, 'order.approve', 'module.orders', 'newOrder');
  const canCancel = canWorkflowPage(access, 'order.cancel', 'module.orders', 'write');
  const canExport = canWorkflowPage(access, 'order.export', 'module.orders', 'read');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.orders');
  const canUploadDocs = canWorkflowPage(access, 'document.upload', 'module.orders', 'write');
  const canAllocate = buyingHouse && canWorkflowPage(access, 'production_order.allocate', 'module.orders', 'newOrder');
  const canUpdateProduction = buyingHouse && canWorkflowPage(access, 'production_order.update', 'module.orders', 'write');
  const canCloseProduction = access.permissions.has('production_order.close');
  const status = order.status;
  const closedForEdit = status === 'CANCELLED' || status === 'COMPLETED';
  const shipped = status === 'SHIPPED' || status === 'PARTIALLY_SHIPPED';
  const showCommercialFields = canCommercial && !shipped;
  const canEdit = canOperational && !closedForEdit;
  const canEditBreakdowns = canOperational && status !== 'CANCELLED' && status !== 'COMPLETED' && status !== 'SHIPPED';
  const nextStatuses = MANUAL_NEXT[status] ?? [];
  const canConfirm = status === 'DRAFT' && canApprove;
  const canAllocateNow = canAllocate && status !== 'DRAFT' && status !== 'CANCELLED' && status !== 'COMPLETED';

  const members = await listWorkspaceMemberOptions(workspaceId);
  let categories: Array<{ id: string; name: string }> = [];
  if (canWorkflowPage(access, 'inquiry.read', 'module.inquiry')) {
    try {
      categories = await listSuppressibleCategories(session.userId, workspaceId);
    } catch {
      categories = [];
    }
  } else if (canWorkflowPage(access, 'costing.read', 'module.costing')) {
    try {
      categories = await listProductCategories(session.userId, workspaceId);
    } catch {
      categories = [];
    }
  }
  const factories = canAllocateNow ? await listFactoryOptions(session.userId, workspaceId).catch(() => []) : [];
  let factoryQuoteVersions: Awaited<ReturnType<typeof compareFactoryQuotations>>['entries'] = [];
  if (canAllocateNow && order.sourceInquiryId && buyingHouse && canWorkflowPage(access, 'factory_quotation.read', 'module.quotation')) {
    factoryQuoteVersions = await compareFactoryQuotations(session.userId, workspaceId, order.sourceInquiryId).then((result) => result.entries).catch(() => []);
  }

  const canReadShipments = canWorkflowPage(access, 'shipment.read', 'module.shipment');
  const canCreateShipment = canWorkflowPage(access, 'shipment.create', 'module.shipment', 'write');
  const canReadInvoices = canWorkflowPage(access, 'commercial_invoice.read', 'module.shipment');
  const canCreateInvoice = canWorkflowPage(access, 'commercial_invoice.create', 'module.shipment', 'write');
  let shipmentSummary: Awaited<ReturnType<typeof getOrderShipmentSummary>> | null = null;
  let orderShipments: Awaited<ReturnType<typeof listShipments>>['items'] = [];
  if (canReadShipments) {
    shipmentSummary = await getOrderShipmentSummary(session.userId, workspaceId, order.id).catch(() => null);
    orderShipments = await listShipments(session.userId, workspaceId, { orderId: order.id, limit: 20 })
      .then((result) => result.items)
      .catch(() => []);
  }
  let orderInvoices: Awaited<ReturnType<typeof listCommercialInvoices>>['items'] = [];
  if (canReadInvoices) {
    orderInvoices = await listCommercialInvoices(session.userId, workspaceId, { orderId: order.id, limit: 50 })
      .then((result) => result.items)
      .catch(() => []);
  }
  const activeInvoice =
    orderInvoices.find((invoice) => (ACTIVE_COMMERCIAL_INVOICE_STATUSES as string[]).includes(invoice.status)) ?? null;
  const previousInvoices = orderInvoices.filter((invoice) => invoice.id !== activeInvoice?.id);

  const editRows = [
    ...order.breakdowns.map((row) => ({ color: row.color, size: row.size, quantity: row.quantity.toString() })),
    ...(canEditBreakdowns ? [{ color: '', size: '', quantity: '' }] : [])
  ];

  return (
    <div className="space-y-7">
      <div>
        <Link href={base + '/orders'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to orders</Link>
        <div className="mt-5">
          <PageHeader
            overline={'Order · ' + order.buyer.name}
            title={order.orderNo}
            description={order.description ?? (order.styleNo ? order.styleNo + (order.styleName ? ' — ' + order.styleName : '') : '')}
            actions={
              canExport ? (
                <>
                  <a href={'/api/workspaces/' + workspaceId + '/exports/orders?search=' + encodeURIComponent(order.orderNo) + '&format=csv'} className="gmms-button-secondary">CSV</a>
                  <a href={'/api/workspaces/' + workspaceId + '/exports/orders?search=' + encodeURIComponent(order.orderNo) + '&format=xlsx'} className="gmms-button-secondary">Excel</a>
                  <a href={'/api/workspaces/' + workspaceId + '/exports/orders?search=' + encodeURIComponent(order.orderNo) + '&format=pdf'} className="gmms-button">PDF</a>
                </>
              ) : undefined
            }
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="gmms-chip">{statusLabel(status)}</span>
            <span className="gmms-chip">Buyer PO {order.buyerPoNo ?? 'not recorded'}</span>
            <span className="gmms-chip">{order.quantity.toString()} pcs</span>
            <span className="gmms-chip">{formatAmount(order.unitPrice)} {order.currency} / unit</span>
            <span className="gmms-chip">Order value {formatAmount(order.orderValue)} {order.currency}</span>
          </div>
        </div>
      </div>

      {query.notice ? (
        <div role="status" className="rounded-md border border-green/30 bg-greenSoft px-4 py-3 text-sm text-green">{query.notice}</div>
      ) : null}

      {canConfirm ? (
        <section className="gmms-card border-accent/30 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl tracking-tight text-ink">Confirm buyer order</h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                Confirmation locks the order as active against the plan&apos;s active-order limit.
                {buyingHouse
                  ? ' In buying-house mode you then allocate production to one or more factories.'
                  : ' In factory mode a production order is created automatically for your factory.'}
              </p>
            </div>
            {canApprove ? (
              <ActionForm action={confirmOrderAction.bind(null, workspaceId, order.id)} className="space-y-3">
                <TextField name="orderConfirmationDate" label="Order confirmation date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
                <SubmitButton>Confirm order</SubmitButton>
              </ActionForm>
            ) : (
              <p className="max-w-sm text-xs leading-5 text-amber">Your role cannot confirm orders (order.approve permission is required).</p>
            )}
          </div>
        </section>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl tracking-tight text-ink">Order details</h2>
              <span className="gmms-chip">Revision history: {order.revisions.length} entr{order.revisions.length === 1 ? 'y' : 'ies'}</span>
            </div>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label="Buyer" value={order.buyer.name + ' (' + order.buyer.code + ')'} />
              <Fact label="Buyer PO number" value={order.buyerPoNo ?? '—'} />
              <Fact label="Style" value={(order.styleNo ?? '—') + (order.styleName ? ' · ' + order.styleName : '')} />
              <Fact label="Category" value={order.category?.name ?? '—'} />
              <Fact label="Quantity" value={order.quantity.toString() + ' pcs'} />
              <Fact label="Unit price" value={formatAmount(order.unitPrice) + ' ' + order.currency} />
              <Fact label="Order value" value={formatAmount(order.orderValue) + ' ' + order.currency} />
              <Fact label="Delivery date" value={formatDate(order.deliveryDate, timezone)} />
              <Fact label="Shipment date" value={formatDate(order.shipmentDate, timezone)} />
              <Fact label="Confirmation date" value={formatDate(order.orderConfirmationDate, timezone)} />
              <Fact label="Payment terms" value={order.paymentTerms ?? '—'} />
              <Fact label="Incoterms" value={order.incoterms ?? '—'} />
              <Fact label="Assigned merchandiser" value={memberNames.get(order.assignedMerchandiserId) ?? order.assignedMerchandiserId} />
              <Fact label="Created" value={formatDateTime(order.createdAt, timezone)} />
              <Fact
                label="Source"
                value={
                  order.sourceQuotationVersion ? (
                    <Link href={base + '/quotations/' + order.sourceQuotationVersion.quotation.id} className="font-semibold underline-offset-4 hover:underline">
                      {order.sourceQuotationVersion.quotation.reference} v{order.sourceQuotationVersion.versionNo}
                    </Link>
                  ) : (
                    '—'
                  )
                }
              />
              {order.sourceQuotationVersion?.sourceCostingVersion ? (
                <Fact
                  label="Source costing"
                  value={
                    'Costing v' + order.sourceQuotationVersion.sourceCostingVersion.versionNo + ' · ' +
                    formatAmount(order.sourceQuotationVersion.sourceCostingVersion.finalFob) + ' ' +
                    order.sourceQuotationVersion.sourceCostingVersion.currency
                  }
                />
              ) : null}
            </dl>
            <div className="mt-4 flex flex-wrap gap-4 border-t border-line pt-4 text-xs">
              {order.sourceInquiryId ? (
                <Link href={base + '/inquiries/' + order.sourceInquiryId} className="font-semibold text-ink underline-offset-4 hover:underline">Open source inquiry →</Link>
              ) : null}
              {order.sourceQuotationVersion ? (
                <Link href={base + '/quotations/' + order.sourceQuotationVersion.quotation.id} className="font-semibold text-ink underline-offset-4 hover:underline">Open quotation →</Link>
              ) : null}
            </div>

            {canEdit ? (
              <details className="mt-5 border-t border-line pt-4">
                <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Edit order fields</summary>
                <ActionForm action={updateOrderAction.bind(null, workspaceId, order.id)} className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <TextField name="buyerPoNo" label="Buyer PO number" defaultValue={order.buyerPoNo ?? ''} />
                    <TextField name="styleNo" label="Style number" defaultValue={order.styleNo ?? ''} />
                    <TextField name="styleName" label="Style name" defaultValue={order.styleName ?? ''} />
                    <SelectField name="categoryId" label="Product category" placeholder="No category" defaultValue={order.categoryId ?? ''} options={categories.map((category) => ({ value: category.id, label: category.name }))} />
                    <TextField name="deliveryDate" label="Delivery date" type="date" defaultValue={isoDateInput(order.deliveryDate)} />
                    <TextField name="shipmentDate" label="Shipment date" type="date" defaultValue={isoDateInput(order.shipmentDate)} />
                    <TextField name="paymentTerms" label="Payment terms" defaultValue={order.paymentTerms ?? ''} />
                    <TextField name="incoterms" label="Incoterms" defaultValue={order.incoterms ?? ''} />
                    <SelectField name="assignedMerchandiserId" label="Assigned merchandiser" defaultValue={order.assignedMerchandiserId} options={members.map((member) => ({ value: member.id, label: member.name }))} />
                    {showCommercialFields ? (
                      <>
                        <TextField name="quantity" label="Quantity" type="number" step="1" min="1" defaultValue={order.quantity.toString()} hint="Must equal the colour/size breakdown total when one is recorded." />
                        <TextField name="unitPrice" label="Unit price" type="number" step="0.0001" min="0" defaultValue={order.unitPrice?.toString() ?? ''} />
                        <TextField name="currency" label="Currency" maxLength={3} defaultValue={order.currency} />
                      </>
                    ) : null}
                  </div>
                  <TextAreaField name="description" label="Description" rows={2} defaultValue={order.description ?? ''} />
                  <TextAreaField name="reason" label="Revision reason" rows={2} placeholder="Why is this order being revised?" />
                  <SubmitButton className="gmms-button-secondary">Save order revision</SubmitButton>
                  {!showCommercialFields ? (
                    <p className="text-xs text-faint">
                      {shipped ? 'Commercial fields cannot be changed after shipment has started.' : 'Your role can edit operational fields only; commercial fields are locked.'}
                    </p>
                  ) : null}
                </ActionForm>
              </details>
            ) : null}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Colour / size breakdown</h2>
              <p className="mt-1 text-xs text-faint">Allocation matrix whose quantities must add up to the order quantity ({order.quantity.toString()} pcs).</p>
            </div>
            {order.breakdowns.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">No breakdown recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-left text-sm">
                  <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                    <tr>
                      <th className="px-5 py-2.5 font-semibold">Colour</th>
                      <th className="px-4 py-2.5 font-semibold">Size</th>
                      <th className="px-4 py-2.5 font-semibold">Quantity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {order.breakdowns.map((row) => (
                      <tr key={row.id}>
                        <td className="px-5 py-2.5 text-ink2">{row.color || '—'}</td>
                        <td className="px-4 py-2.5 text-ink2">{row.size || '—'}</td>
                        <td className="px-4 py-2.5 tabular-nums text-ink2">{row.quantity.toString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canEditBreakdowns ? (
              <details className="border-t border-line px-5 py-4 sm:px-6" open={order.breakdowns.length === 0}>
                <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Set breakdown rows</summary>
                <ActionForm action={setOrderBreakdownsAction.bind(null, workspaceId, order.id)} className="mt-4 space-y-3">
                  <input type="hidden" name="rowCount" value={editRows.length} />
                  {editRows.map((row, index) => (
                    <div key={index} className="grid gap-3 sm:grid-cols-3">
                      <TextField name={'rowColor_' + index} label={'Colour #' + (index + 1)} defaultValue={row.color} />
                      <TextField name={'rowSize_' + index} label={'Size #' + (index + 1)} defaultValue={row.size} />
                      <TextField name={'rowQuantity_' + index} label={'Quantity #' + (index + 1)} type="number" step="1" min="1" defaultValue={row.quantity} />
                    </div>
                  ))}
                  <p className="text-xs text-faint">Blank rows are ignored. Saving replaces the breakdown; totals are validated on the server.</p>
                  <SubmitButton className="gmms-button-secondary">Save breakdown</SubmitButton>
                </ActionForm>
              </details>
            ) : null}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Production orders & factory allocation</h2>
                <p className="mt-1 text-xs text-faint">
                  {buyingHouse
                    ? 'Allocations to factories with factory PO numbers and over-allocation protection.'
                    : 'Automatic production order raised when the buyer order is confirmed.'}
                </p>
              </div>
              <span className="gmms-chip">{order.productionOrders.length} production order{order.productionOrders.length === 1 ? '' : 's'}</span>
            </div>
            <div className="space-y-4 p-5 sm:p-6">
              {order.productionOrders.length === 0 ? (
                <p className="text-sm text-muted">
                  {status === 'DRAFT'
                    ? 'Production orders are created after the order is confirmed.'
                    : buyingHouse
                      ? 'No factory allocations yet. Allocate the order quantity to one or more factories below.'
                      : 'No production order was created for this order.'}
                </p>
              ) : (
                <ul className="space-y-3">
                  {order.productionOrders.map((productionOrder) => (
                    <li key={productionOrder.id} className="rounded-md border border-line p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-ink">
                            {productionOrder.productionOrderNo} · {productionOrder.factory.name}
                          </p>
                          <p className="mt-1 text-xs text-faint">
                            Factory PO {productionOrder.factoryPoNo ?? '—'} · style {productionOrder.factoryStyleNo ?? '—'} · {productionOrder.quantity.toString()} pcs
                            {productionOrder.unitPrice ? ' · ' + formatAmount(productionOrder.unitPrice) + ' ' + (productionOrder.currency ?? '') : ''}
                          </p>
                          <p className="mt-1 text-xs text-faint">
                            Delivery {formatDate(productionOrder.deliveryDate, timezone)} · shipment {formatDate(productionOrder.shipmentDate, timezone)}
                            {productionOrder.sourceFactoryQuotationVersion
                              ? ' · source quotation v' + productionOrder.sourceFactoryQuotationVersion.versionNo
                              : ''}
                          </p>
                        </div>
                        <span className="gmms-chip">{statusLabel(productionOrder.status)}</span>
                      </div>
                      {canUpdateProduction ? (
                        <details className="mt-3">
                          <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Update production order</summary>
                          <ActionForm action={updateProductionOrderAction.bind(null, workspaceId, productionOrder.id)} className="mt-3 space-y-3">
                            <div className="grid gap-3 sm:grid-cols-3">
                              <TextField name="factoryPoNo" label="Factory PO number" defaultValue={productionOrder.factoryPoNo ?? ''} />
                              <TextField name="factoryStyleNo" label="Factory style number" defaultValue={productionOrder.factoryStyleNo ?? ''} />
                              <TextField name="unitPrice" label="Factory unit price" type="number" step="0.0001" min="0" defaultValue={productionOrder.unitPrice?.toString() ?? ''} />
                              <TextField name="currency" label="Currency" maxLength={3} defaultValue={productionOrder.currency ?? ''} />
                              <TextField name="deliveryDate" label="Delivery date" type="date" defaultValue={isoDateInput(productionOrder.deliveryDate)} />
                              <TextField name="shipmentDate" label="Shipment date" type="date" defaultValue={isoDateInput(productionOrder.shipmentDate)} />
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
                                })
                                  .filter((item) => (item === 'CANCELLED' || item === 'COMPLETED' ? canCloseProduction : true))
                                  .map((item) => ({ value: item, label: statusLabel(item) }))}
                              />
                            ) : null}
                            <SubmitButton className="gmms-button-secondary gmms-button-small">Save production order</SubmitButton>
                          </ActionForm>
                        </details>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              {canAllocateNow ? (
                <div className="rounded-md border border-line bg-surface2/40 p-4">
                  <h3 className="text-sm font-semibold text-ink">Allocate production to a factory</h3>
                  <p className="mt-1 text-xs text-faint">Allocation cannot exceed the order quantity minus quantities already allocated.</p>
                  {factories.length === 0 ? (
                    <p className="mt-3 text-sm text-muted">Add an active factory in CRM (and view permission for inquiries) before allocating production.</p>
                  ) : (
                    <ActionForm action={allocateProductionOrderAction.bind(null, workspaceId, order.id)} className="mt-4 space-y-4">
                      <div className="grid gap-4 sm:grid-cols-3">
                        <SelectField name="factoryId" label="Factory" required placeholder="Select factory" options={factories.map((factory) => ({ value: factory.id, label: factory.name + ' (' + factory.code + ')' + (factory.isOwnFactory ? ' · own factory' : '') }))} />
                        <TextField name="quantity" label="Allocation quantity" type="number" step="1" min="1" required />
                        <TextField name="unitPrice" label="Factory unit price" type="number" step="0.0001" min="0" />
                        <TextField name="currency" label="Currency" maxLength={3} defaultValue={order.currency} />
                        <TextField name="factoryPoNo" label="Factory PO number" hint="Leave blank to generate the next FPO reference." />
                        <TextField name="factoryStyleNo" label="Factory style number" defaultValue={order.styleNo ?? ''} />
                        <TextField name="deliveryDate" label="Delivery date" type="date" defaultValue={isoDateInput(order.deliveryDate)} />
                        <TextField name="shipmentDate" label="Shipment date" type="date" defaultValue={isoDateInput(order.shipmentDate)} />
                        <SelectField name="assignedMerchandiserId" label="Assigned merchandiser" defaultValue={order.assignedMerchandiserId} options={members.map((member) => ({ value: member.id, label: member.name }))} />
                        {factoryQuoteVersions.length > 0 ? (
                          <SelectField
                            name="sourceFactoryQuotationVersionId"
                            label="Source factory quotation version"
                            placeholder="No linked factory quotation"
                            options={factoryQuoteVersions.map((entry) => ({
                              value: entry.versionId,
                              label: entry.factory.name + ' · ' + entry.reference + ' v' + entry.versionNo + ' · FOB ' + formatAmount(entry.fobPrice) + ' ' + entry.currency
                            }))}
                            hint="Must belong to the selected factory and this order's inquiry."
                          />
                        ) : null}
                      </div>
                      <SubmitButton className="gmms-button-secondary">Allocate production</SubmitButton>
                    </ActionForm>
                  )}
                </div>
              ) : buyingHouse && status !== 'DRAFT' && (status === 'CONFIRMED' || status === 'ON_HOLD' || status === 'IN_PRODUCTION' || status === 'READY_TO_SHIP' || status === 'PARTIALLY_SHIPPED') ? (
                <p className="text-xs leading-5 text-faint">Your role can view allocations but needs production_order.allocate permission (and new-order access) to allocate production.</p>
              ) : null}
            </div>
          </section>

          {canReadShipments || canReadInvoices ? (
            <section className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Shipments &amp; commercial documents</h2>
                  <p className="mt-1 text-xs text-faint">
                    Partial or consolidated shipments across production orders, commercial invoices and payment follow-up.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canReadShipments && status !== 'DRAFT' && status !== 'CANCELLED' && status !== 'COMPLETED' ? (
                    <Link href={base + '/shipments?orderId=' + order.id} className="gmms-button-secondary gmms-button-small">All shipments</Link>
                  ) : null}
                  {canCreateShipment && status !== 'DRAFT' && status !== 'CANCELLED' && status !== 'COMPLETED' ? (
                    <Link href={base + '/shipments/new?orderId=' + order.id} className="gmms-button gmms-button-small">New shipment</Link>
                  ) : null}
                  {canReadInvoices ? (
                    <Link href={base + '/invoices?orderId=' + order.id} className="gmms-button-secondary gmms-button-small">All invoices</Link>
                  ) : null}
                </div>
              </div>

              {canReadShipments && shipmentSummary ? (
                <div className="border-b border-line px-5 py-4 sm:px-6">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div>
                      <p className="gmms-label">Order quantity</p>
                      <p className="mt-1 text-sm font-semibold text-ink">{shipmentSummary.quantity.toLocaleString('en-US')} pcs</p>
                    </div>
                    <div>
                      <p className="gmms-label">Shipped (active)</p>
                      <p className="mt-1 text-sm font-semibold text-ink">{shipmentSummary.shippedQuantity.toLocaleString('en-US')} pcs</p>
                    </div>
                    <div>
                      <p className="gmms-label">Balance</p>
                      <p className="mt-1 text-sm font-semibold text-ink">{shipmentSummary.balanceQuantity.toLocaleString('en-US')} pcs</p>
                    </div>
                    <div>
                      <p className="gmms-label">Short / excess</p>
                      <p className="mt-1 text-sm font-semibold text-ink">
                        {shipmentSummary.shortQuantity.toLocaleString('en-US')} / {shipmentSummary.excessQuantity.toLocaleString('en-US')}
                      </p>
                    </div>
                    <div>
                      <p className="gmms-label">Progress</p>
                      <p className="mt-1 text-sm font-semibold text-ink">
                        {shipmentSummary.progressPercent}% · {shipmentSummary.shipmentCount} shipment(s)
                        {shipmentSummary.pendingExceptionCount > 0 ? ' · ' + shipmentSummary.pendingExceptionCount + ' exception(s) pending' : ''}
                      </p>
                    </div>
                  </div>
                  {orderShipments.length > 0 ? (
                    <ul className="mt-4 space-y-2 border-t border-line pt-3">
                      {orderShipments.map((shipment) => (
                        <li key={shipment.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <Link href={base + '/shipments/' + shipment.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                            {shipment.shipmentNo}
                          </Link>
                          <span className="text-muted">
                            {statusLabel(shipment.status)} · {shipment.totalShippedQuantity.toLocaleString('en-US')} pcs · {shipment.totalCartons} cartons
                            {shipment.etd ? ' · ETD ' + isoDateInput(shipment.etd) : ''}
                            {shipment.eta ? ' · ETA ' + isoDateInput(shipment.eta) : ''}
                            {shipment.blNo ? ' · BL ' + shipment.blNo : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 border-t border-line pt-3 text-xs text-faint">
                      No shipments recorded for this order yet.
                    </p>
                  )}
                </div>
              ) : null}

              {canReadInvoices ? (
                <div className="px-5 py-4 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="gmms-label">Commercial invoice</p>
                      {activeInvoice ? (
                        <div className="mt-1 text-sm">
                          <Link href={base + '/invoices/' + activeInvoice.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                            {activeInvoice.invoiceNo}
                          </Link>
                          <span className="ml-2 text-xs text-muted">
                            {statusLabel(activeInvoice.status)} · Rev {activeInvoice.revisionNo} · {activeInvoice.currency}{' '}
                            {formatAmount(activeInvoice.totalAmount)} · outstanding {formatAmount(activeInvoice.payments.outstandingAmount)}
                            {activeInvoice.aging.isOverdue ? ' · overdue' : ''}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-1 text-sm text-muted">No active commercial invoice for this order.</p>
                      )}
                    </div>
                    {canCreateInvoice && status !== 'DRAFT' && status !== 'CANCELLED' && status !== 'COMPLETED' && !activeInvoice ? (
                      <Link href={base + '/invoices/new?orderId=' + order.id} className="gmms-button-secondary gmms-button-small">Create invoice</Link>
                    ) : null}
                  </div>
                  {previousInvoices.length > 0 ? (
                    <div className="mt-3 border-t border-line pt-3">
                      <p className="gmms-label">Invoice history</p>
                      <ul className="mt-2 space-y-1.5">
                        {previousInvoices.map((invoice) => (
                          <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <Link href={base + '/invoices/' + invoice.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                              {invoice.invoiceNo} · Rev {invoice.revisionNo}
                            </Link>
                            <span className="text-muted">
                              {statusLabel(invoice.status)} · {invoice.currency} {formatAmount(invoice.totalAmount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Revision history</h2>
              <p className="mt-1 text-xs text-faint">Field-level order changes with reason and actor.</p>
            </div>
            {order.revisions.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">No revisions recorded yet.</p>
            ) : (
              <ul className="divide-y divide-line/70">
                {order.revisions.map((revision) => (
                  <li key={revision.id} className="px-5 py-3 text-sm sm:px-6">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold text-ink">
                        Rev {revision.revisionNo} · {statusLabel(revision.changeType)}{revision.fieldName ? ' · ' + revision.fieldName : ''}
                      </span>
                      <span className="text-xs text-faint">{formatDateTime(revision.createdAt, timezone)}</span>
                    </div>
                    <p className="mt-1 text-xs text-ink2">
                      <span className="text-faint line-through">{revision.previousValue ?? '—'}</span>
                      {' → '}
                      <span className="font-medium">{revision.newValue ?? '—'}</span>
                    </p>
                    {revision.reason ? <p className="mt-1 text-xs text-muted">Reason: {revision.reason}</p> : null}
                    {revision.createdBy ? <p className="mt-1 text-[10px] uppercase tracking-wide text-faint">{memberNames.get(revision.createdBy) ?? revision.createdBy}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="ORDER"
            targetId={order.id}
            canRead={canReadDocs}
            canUpload={canUploadDocs && !closedForEdit}
            canUploadVersion={canUploadDocs}
            timezone={timezone}
            heading="Order documents"
          />
        </div>

        <aside className="space-y-6">
          {(nextStatuses.length > 0 && (canOperational || status === 'SHIPPED')) || (canCancel && CANCELLABLE.includes(status)) ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Order status actions</h2>
              <p className="mt-1 text-xs text-faint">Current: {statusLabel(status)}. Confirmation, cancellation and shipment statuses follow dedicated rules.</p>
              {nextStatuses.length > 0 && canOperational ? (
                <ActionForm action={changeOrderStatusAction.bind(null, workspaceId, order.id)} className="mt-4 space-y-3">
                  <SelectField name="status" label="Move to" required options={nextStatuses.map((item) => ({ value: item, label: statusLabel(item) }))} />
                  <TextAreaField name="note" label="Note" rows={2} />
                  <SubmitButton className="gmms-button-secondary">Update status</SubmitButton>
                </ActionForm>
              ) : null}
              {canCancel && CANCELLABLE.includes(status) ? (
                <details className="mt-4 border-t border-line pt-4">
                  <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Cancel order</summary>
                  <ActionForm action={cancelOrderAction.bind(null, workspaceId, order.id)} className="mt-3 space-y-3">
                    <TextAreaField name="reason" label="Cancellation reason" rows={2} />
                    <SubmitButton className="gmms-button-secondary gmms-button-small">Cancel order</SubmitButton>
                  </ActionForm>
                </details>
              ) : null}
            </section>
          ) : null}

          {order.productionOrders.length > 0 ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Allocation summary</h2>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-muted">Order quantity</dt><dd className="tabular-nums font-medium text-ink">{order.quantity.toString()}</dd></div>
                {order.productionOrders.map((productionOrder) => (
                  <div key={productionOrder.id} className="flex justify-between gap-3">
                    <dt className="text-muted">{productionOrder.factory.name}</dt>
                    <dd className="tabular-nums font-medium text-ink">{productionOrder.quantity.toString()} · {statusLabel(productionOrder.status)}</dd>
                  </div>
                ))}
              </dl>
              <Link href={base + '/production-orders'} className="mt-4 inline-flex text-xs font-semibold text-ink underline-offset-4 hover:underline">Open production orders →</Link>
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Timeline & audit</h2>
              <p className="mt-1 text-xs text-faint">Order, revision, confirmation, allocation and production events.</p>
            </div>
            <TimelineList events={order.timeline} timezone={timezone} memberNames={memberNames} />
          </section>
        </aside>
      </div>
    </div>
  );
}

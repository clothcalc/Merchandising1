import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ShipmentStatus } from 'gmms-prisma-sqlite';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import {
  getShipment,
  SHIPMENT_CONFIRMATION_STATUSES,
  SHIPMENT_MODES,
  SHIPMENT_TYPES
} from '@/lib/workflow/shipments';
import { listShipmentTimeline } from '@/lib/workflow/timeline';
import { getWorkspaceMemberNameMap } from '@/lib/workflow/shared';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader, SectionCard } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { TimelineList } from '@/components/workflow/timeline-list';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { quantity, shipmentStatusTone, StatusBadge, toNumber } from '@/components/workflow/phase6-ui';
import {
  changeShipmentStatusAction,
  decideShipmentExceptionAction,
  recordBuyerConfirmationAction,
  requestShipmentExceptionAction,
  updateShipmentAction,
  updateShipmentAllocationsAction
} from '@/app/actions/phase6';

export const metadata: Metadata = { title: 'Shipment' };

export default async function ShipmentDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; shipmentId: string }>;
}) {
  const { workspaceId, shipmentId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'shipment.read', 'module.shipment')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let detail: Awaited<ReturnType<typeof getShipment>>;
  try {
    detail = await getShipment(session.userId, workspaceId, shipmentId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const today = isoDateInput(new Date());
  const shipment = detail.shipment;
  const order = shipment.order;
  const etd = isoDateInput(shipment.etd);
  const eta = isoDateInput(shipment.eta);
  const overdueEtd = (shipment.status === 'DRAFT' || shipment.status === 'BOOKED') && !!etd && etd < today;
  const overdueEta = shipment.status === 'IN_TRANSIT' && !!eta && eta < today;
  const canUpdate = canWorkflowPage(access, 'shipment.update', 'module.shipment', 'write');
  const canConfirm = canWorkflowPage(access, 'shipment.confirm', 'module.shipment', 'write');
  const canCancel = canWorkflowPage(access, 'shipment.cancel', 'module.shipment', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.shipment');
  const canUploadDocs = canWorkflowPage(access, 'document.upload', 'module.shipment', 'write');
  const canCreateInvoice = canWorkflowPage(access, 'commercial_invoice.create', 'module.shipment', 'write');
  const closed = shipment.status === 'CANCELLED' || shipment.status === 'DELIVERED';
  const editable = !closed && canUpdate;
  const allocationsEditable = editable && shipment.status === 'DRAFT';
  const nextStatuses = detail.availableStatuses.filter((status) => status !== 'CANCELLED');
  const canCancelShipment = canCancel && detail.availableStatuses.includes('CANCELLED');
  const pendingExceptions = detail.exceptions.filter((exception) => exception.status === 'PENDING');

  let timeline: Awaited<ReturnType<typeof listShipmentTimeline>> = [];
  try {
    timeline = await listShipmentTimeline(session.userId, workspaceId, shipment.id);
  } catch {
    timeline = [];
  }
  let memberNames = new Map<string, string>();
  try {
    memberNames = await getWorkspaceMemberNameMap(workspaceId);
  } catch {
    memberNames = new Map<string, string>();
  }

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Shipment ' + shipment.shipmentNo}
        title={order.orderNo + ' - ' + order.buyer.name}
        description={
          statusLabel(shipment.shipmentType) + ' shipment via ' + statusLabel(shipment.mode) +
          '. Order quantity ' + quantity(order.quantity) + ' ' + order.currency +
          ', shipped ' + quantity(detail.orderState.shippedQuantity) + ', balance ' + quantity(detail.orderState.balanceQuantity) + '.'
        }
        actions={
          <>
            <Link href={base + '/shipments'} className="gmms-button-secondary">All shipments</Link>
            <Link href={base + '/orders/' + order.id} className="gmms-button-secondary">Open order</Link>
            <Link href={base + '/shipments/' + shipment.id + '/advice'} className="gmms-button-secondary">Shipment advice</Link>
            <Link href={base + '/shipments/' + shipment.id + '/packing-list'} className="gmms-button-secondary">Packing list</Link>
            {canCreateInvoice ? (
              <Link href={base + '/invoices/new?orderId=' + order.id} className="gmms-button-secondary">New invoice</Link>
            ) : null}
          </>
        }
      />

      <section aria-label="Shipment summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <div className="gmms-card p-5">
          <p className="gmms-label">Status</p>
          <p className="mt-2">
            <StatusBadge status={shipment.status} tone={shipmentStatusTone(shipment.status, overdueEtd || overdueEta)} />
          </p>
          <p className="mt-3 text-xs text-faint">
            {overdueEtd ? 'ETD overdue' : overdueEta ? 'ETA overdue' : shipment.actualShipmentDate ? 'Actual ' + isoDateInput(shipment.actualShipmentDate) : 'Not yet dispatched'}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">ETD / ETA</p>
          <p className={'mt-2 font-display text-xl font-semibold ' + (overdueEtd || overdueEta ? 'text-red' : 'text-ink')}>
            {etd || '-'} / {eta || '-'}
          </p>
          <p className="mt-2 text-xs text-faint">Ex-factory {isoDateInput(shipment.exFactoryDate) || '-'} / handover {isoDateInput(shipment.cargoHandoverDate) || '-'}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Allocated quantity</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{quantity(shipment.totalShippedQuantity)}</p>
          <p className="mt-2 text-xs text-faint">
            {shipment.totalAllocationCartons} cartons across {shipment.productionOrderCount} production order(s)
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Order progress</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{detail.orderState.progressPercent}%</p>
          <p className="mt-2 text-xs text-faint">
            Balanced {quantity(detail.orderState.balanceQuantity)}
            {detail.orderState.excessQuantity > 0 ? ' / excess ' + quantity(detail.orderState.excessQuantity) : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Buyer confirmation</p>
          <p className="mt-2">
            <StatusBadge status={shipment.buyerConfirmationStatus} />
          </p>
          <p className="mt-3 text-xs text-faint">
            {shipment.buyerConfirmedBy ?? 'Buyer'}{shipment.buyerConfirmedAt ? ' - ' + formatDateTime(shipment.buyerConfirmedAt, timezone) : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Approved exceptions</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">
            {quantity(shipment.approvedOrderExceptionQuantity)}
          </p>
          <p className="mt-2 text-xs text-faint">{pendingExceptions.length} pending request(s)</p>
        </div>
      </section>

      {shipment.status === 'CANCELLED' && shipment.cancelReason ? (
        <div className="rounded-md border border-red/20 bg-redSoft px-4 py-3 text-sm text-red">
          Cancelled {shipment.cancelledAt ? formatDateTime(shipment.cancelledAt, timezone) : ''}: {shipment.cancelReason}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          <SectionCard
            title="Production order allocations"
            description={
              allocationsEditable
                ? 'Split shipped quantities across production orders. Leave a quantity blank to remove that allocation. Over-shipment is blocked until an exception is approved.'
                : 'Allocations are locked once the shipment leaves draft. Quantities below reflect recorded allocations.'
            }
          >
            {shipment.allocations.length === 0 && !allocationsEditable ? (
              <p className="px-5 py-4 text-sm text-muted">No production orders are allocated to this shipment.</p>
            ) : allocationsEditable ? (
              <ActionForm action={updateShipmentAllocationsAction.bind(null, workspaceId, shipment.id)} className="space-y-4">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[920px] text-left text-sm">
                    <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                      <tr>
                        <th className="px-4 py-3">Production order</th>
                        <th className="px-4 py-3">Ordered</th>
                        <th className="px-4 py-3">Shipped elsewhere</th>
                        <th className="px-4 py-3">Approved exception</th>
                        <th className="px-4 py-3">This shipment qty</th>
                        <th className="px-4 py-3">Cartons</th>
                        <th className="px-4 py-3">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/70">
                      {detail.allocationOptions.map((option) => (
                        <tr key={option.productionOrderId} className="align-top">
                          <td className="px-4 py-3 text-xs">
                            <p className="font-semibold text-ink">{option.productionOrderNo}</p>
                            <p className="mt-0.5 text-faint">{option.factoryName}{option.factoryPoNo ? ' / ' + option.factoryPoNo : ''}</p>
                            <p className="mt-0.5 text-faint">
                              Remaining before this shipment: {quantity(option.remainingQuantity)}
                              {option.projectedExcessQuantity > 0 ? ' / projected excess ' + quantity(option.projectedExcessQuantity) : ''}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted">{quantity(option.orderedQuantity)}</td>
                          <td className="px-4 py-3 text-xs text-muted">{quantity(option.otherShippedQuantity)}</td>
                          <td className="px-4 py-3 text-xs text-muted">{quantity(option.approvedExceptionQuantity)}</td>
                          <td className="px-4 py-3">
                            <input
                              name={'qty_' + option.productionOrderId}
                              type="number"
                              min="0"
                              step="0.0001"
                              defaultValue={option.currentShipmentQuantity > 0 ? option.currentShipmentQuantity : ''}
                              className="gmms-input min-w-[110px]"
                              aria-label={'Shipped quantity for ' + option.productionOrderNo}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <input
                              name={'cartons_' + option.productionOrderId}
                              type="number"
                              min="0"
                              step="1"
                              defaultValue={option.currentCartons ?? ''}
                              className="gmms-input min-w-[80px]"
                              aria-label={'Cartons for ' + option.productionOrderNo}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <input
                              name={'remarks_' + option.productionOrderId}
                              type="text"
                              maxLength={1000}
                              defaultValue={option.currentRemarks ?? ''}
                              className="gmms-input min-w-[140px]"
                              aria-label={'Remarks for ' + option.productionOrderNo}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-2 text-xs text-faint">
                  <span>
                    Current: {quantity(shipment.totalShippedQuantity)} units / {shipment.totalAllocationCartons} cartons across {shipment.allocationCount} production order(s).
                  </span>
                </div>
                {detail.allocationOptions.length === 0 ? (
                  <p className="px-4 py-2 text-sm text-muted">No active production orders exist on this order.</p>
                ) : (
                  <div className="px-4 pb-4">
                    <SubmitButton>Save allocations</SubmitButton>
                  </div>
                )}
              </ActionForm>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                    <tr>
                      <th className="px-4 py-3">Production order</th>
                      <th className="px-4 py-3">Factory</th>
                      <th className="px-4 py-3">Shipped quantity</th>
                      <th className="px-4 py-3">Cartons</th>
                      <th className="px-4 py-3">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {shipment.allocations.map((allocation) => (
                      <tr key={allocation.id}>
                        <td className="px-4 py-3 text-xs">
                          <Link href={base + '/production/' + allocation.productionOrder.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                            {allocation.productionOrder.productionOrderNo}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted">{allocation.productionOrder.factory.name}</td>
                        <td className="px-4 py-3 text-xs text-muted">{quantity(allocation.shippedQuantity)}</td>
                        <td className="px-4 py-3 text-xs text-muted">{allocation.cartons ?? '-'}</td>
                        <td className="px-4 py-3 text-xs text-muted">{allocation.remarks ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Over-shipment exceptions"
            description="Any quantity above the production order or order balance requires an approved exception before the shipment can be booked."
          >
            <div className="space-y-4 p-5 sm:p-6">
              {detail.exceptions.length === 0 ? (
                <p className="text-sm text-muted">No exceptions requested for this shipment.</p>
              ) : (
                <ul className="divide-y divide-line/70 rounded-md border border-line">
                  {detail.exceptions.map((exception) => {
                    const production = detail.allocationOptions.find(
                      (option) => option.productionOrderId === exception.productionOrderId
                    );
                    return (
                      <li key={exception.id} className="px-4 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-ink">
                              {quantity(exception.excessQuantity)} unit excess
                              {production ? ' on ' + production.productionOrderNo : ' at order level'}
                            </p>
                            <p className="mt-1 text-xs text-muted">{exception.reason}</p>
                            <p className="mt-1 text-[11px] text-faint">
                              Requested {exception.requestedByName ?? 'team member'} - {formatDateTime(exception.createdAt, timezone)}
                              {exception.decidedAt
                                ? ' / decided by ' + (exception.decidedByName ?? 'team member') + ' ' + formatDateTime(exception.decidedAt, timezone)
                                : ''}
                            </p>
                            {exception.decisionNote ? <p className="mt-1 text-xs text-muted">Decision note: {exception.decisionNote}</p> : null}
                          </div>
                          <StatusBadge status={exception.status} />
                        </div>
                        {canConfirm && exception.status === 'PENDING' ? (
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            <ActionForm
                              action={decideShipmentExceptionAction.bind(null, workspaceId, exception.id, 'APPROVED')}
                              className="space-y-2"
                            >
                              <TextField name="decisionNote" label="Approval note" placeholder="Optional note" maxLength={2000} />
                              <SubmitButton className="gmms-button gmms-button-small">Approve exception</SubmitButton>
                            </ActionForm>
                            <ActionForm
                              action={decideShipmentExceptionAction.bind(null, workspaceId, exception.id, 'REJECTED')}
                              className="space-y-2"
                            >
                              <TextField name="decisionNote" label="Rejection note" placeholder="Why is the excess rejected?" maxLength={2000} />
                              <SubmitButton className="gmms-button-secondary gmms-button-small">Reject exception</SubmitButton>
                            </ActionForm>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}

              {editable && canUpdate ? (
                <details className="rounded-md border border-line bg-surface2/50 p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-ink">Request an over-shipment exception</summary>
                  <ActionForm
                    action={requestShipmentExceptionAction.bind(null, workspaceId, shipment.id)}
                    className="mt-4 space-y-4"
                  >
                    <div className="grid gap-4 sm:grid-cols-2">
                      <SelectField
                        name="productionOrderId"
                        label="Scope"
                        placeholder="Whole order (order level)"
                        options={detail.allocationOptions.map((option) => ({
                          value: option.productionOrderId,
                          label: option.productionOrderNo + ' - ' + option.factoryName
                        }))}
                      />
                      <TextField name="excessQuantity" label="Excess quantity" type="number" min="0.0001" step="0.0001" required />
                    </div>
                    <TextAreaField name="reason" label="Reason" rows={2} required />
                    <SubmitButton className="gmms-button-secondary gmms-button-small">Submit exception request</SubmitButton>
                  </ActionForm>
                </details>
              ) : null}
            </div>
          </SectionCard>

          {editable ? (
            <SectionCard title="Shipment details" description="Carrier, routing, container, weights and milestone dates.">
              <details className="p-5 sm:p-6" open={false}>
                <summary className="cursor-pointer text-sm font-semibold text-ink">Edit logistics details</summary>
                <ActionForm action={updateShipmentAction.bind(null, workspaceId, shipment.id)} className="mt-5 space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <SelectField
                      name="mode"
                      label="Mode"
                      defaultValue={shipment.mode}
                      options={SHIPMENT_MODES.map((mode) => ({ value: mode, label: statusLabel(mode) }))}
                    />
                    <SelectField
                      name="shipmentType"
                      label="Shipment type"
                      defaultValue={shipment.shipmentType}
                      options={SHIPMENT_TYPES.map((type) => ({ value: type, label: statusLabel(type) }))}
                    />
                    <TextField name="forwarderName" label="Forwarder" defaultValue={shipment.forwarderName} maxLength={200} />
                    <TextField name="carrierName" label="Carrier" defaultValue={shipment.carrierName} maxLength={200} />
                    <TextField name="vesselName" label="Vessel / flight" defaultValue={shipment.vesselName} maxLength={200} />
                    <TextField name="voyageNo" label="Voyage / flight no" defaultValue={shipment.voyageNo} maxLength={80} />
                    <TextField name="containerNo" label="Container no" defaultValue={shipment.containerNo} maxLength={80} />
                    <TextField name="sealNo" label="Seal no" defaultValue={shipment.sealNo} maxLength={80} />
                    <TextField name="blNo" label="Bill of lading no" defaultValue={shipment.blNo} maxLength={80} />
                    <TextField name="blDate" label="BL date" type="date" defaultValue={isoDateInput(shipment.blDate)} />
                    <TextField name="portOfLoading" label="Port of loading" defaultValue={shipment.portOfLoading} maxLength={120} />
                    <TextField name="portOfDischarge" label="Port of discharge" defaultValue={shipment.portOfDischarge} maxLength={120} />
                    <TextField name="destinationCountry" label="Destination country" defaultValue={shipment.destinationCountry} maxLength={120} />
                    <TextField name="incoterms" label="Incoterms" defaultValue={shipment.incoterms} maxLength={80} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    <TextField name="exFactoryDate" label="Ex-factory date" type="date" defaultValue={isoDateInput(shipment.exFactoryDate)} />
                    <TextField name="cargoHandoverDate" label="Cargo handover" type="date" defaultValue={isoDateInput(shipment.cargoHandoverDate)} />
                    <TextField name="etd" label="ETD" type="date" defaultValue={etd} />
                    <TextField name="eta" label="ETA" type="date" defaultValue={eta} />
                    <TextField name="actualShipmentDate" label="Actual shipment" type="date" defaultValue={isoDateInput(shipment.actualShipmentDate)} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <TextField name="cartons" label="Total cartons" type="number" min="0" step="1" defaultValue={shipment.cartons ?? ''} />
                    <TextField name="grossWeightKg" label="Gross weight (kg)" type="number" min="0" step="0.0001" defaultValue={shipment.grossWeightKg ? toNumber(shipment.grossWeightKg) : ''} />
                    <TextField name="netWeightKg" label="Net weight (kg)" type="number" min="0" step="0.0001" defaultValue={shipment.netWeightKg ? toNumber(shipment.netWeightKg) : ''} />
                    <TextField name="cbm" label="CBM" type="number" min="0" step="0.0001" defaultValue={shipment.cbm ? toNumber(shipment.cbm) : ''} />
                  </div>
                  <TextAreaField name="notes" label="Notes" rows={3} defaultValue={shipment.notes} />
                  <SubmitButton>Save shipment details</SubmitButton>
                </ActionForm>
              </details>
            </SectionCard>
          ) : null}

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="SHIPMENT"
            targetId={shipment.id}
            canRead={canReadDocs}
            canUpload={canUploadDocs && !closed}
            canUploadVersion={canUploadDocs}
            timezone={timezone}
            heading="Shipping documents"
          />
        </div>

        <aside className="space-y-6">
          {nextStatuses.length > 0 && canUpdate ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Status actions</h2>
              <p className="mt-1 text-xs text-faint">Draft to booked requires at least one allocation. Booked shipments move to in transit, then delivered.</p>
              <div className="mt-4 space-y-2">
                {nextStatuses.map((status) => (
                  <div key={status} className="flex items-center justify-between gap-3 rounded-md border border-line bg-surface2/50 px-3 py-2">
                    <span className="text-sm font-semibold text-ink">{statusLabel(status)}</span>
                    <InlineActionForm
                      action={changeShipmentStatusAction.bind(null, workspaceId, shipment.id, status as ShipmentStatus)}
                      label={'Mark ' + statusLabel(status).toLowerCase()}
                      pendingText="Updating..."
                      confirmMessage={'Change shipment status to ' + statusLabel(status) + '?'}
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {canCancelShipment ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Cancel shipment</h2>
              <p className="mt-1 text-xs text-faint">Cancelling releases the allocated quantity back to the order balance. A reason is required.</p>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-red">Cancel this shipment</summary>
                <ActionForm
                  action={changeShipmentStatusAction.bind(null, workspaceId, shipment.id, 'CANCELLED' as ShipmentStatus)}
                  className="mt-3 space-y-3"
                >
                  <TextAreaField name="cancelReason" label="Cancellation reason" rows={2} required />
                  <SubmitButton className="gmms-button-danger gmms-button-small">Cancel shipment</SubmitButton>
                </ActionForm>
              </details>
            </section>
          ) : null}

          {canConfirm && shipment.status !== 'CANCELLED' ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Buyer shipment confirmation</h2>
              <p className="mt-1 text-xs text-faint">
                Current record: {statusLabel(shipment.buyerConfirmationStatus)}
                {shipment.buyerConfirmedBy ? ' by ' + shipment.buyerConfirmedBy : ''}
                {shipment.buyerConfirmationNote ? ' - ' + shipment.buyerConfirmationNote : ''}
              </p>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-ink">Record buyer confirmation</summary>
                <ActionForm
                  action={recordBuyerConfirmationAction.bind(null, workspaceId, shipment.id)}
                  className="mt-3 space-y-3"
                >
                  <SelectField
                    name="status"
                    label="Confirmation status"
                    defaultValue={shipment.buyerConfirmationStatus === 'DISPUTED' ? 'DISPUTED' : 'CONFIRMED'}
                    options={SHIPMENT_CONFIRMATION_STATUSES.filter((status) => status !== 'PENDING').map((status) => ({
                      value: status,
                      label: statusLabel(status)
                    }))}
                  />
                  <TextField name="confirmedBy" label="Confirmed by" defaultValue={shipment.buyerConfirmedBy} maxLength={200} />
                  <TextField name="confirmedAt" label="Confirmed at" type="date" defaultValue={today} />
                  <TextAreaField name="note" label="Note" rows={2} defaultValue={shipment.buyerConfirmationNote} />
                  <SubmitButton className="gmms-button-secondary gmms-button-small">Save confirmation</SubmitButton>
                </ActionForm>
              </details>
            </section>
          ) : null}

          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Order fulfilment</h2>
            <dl className="mt-3 space-y-1.5 text-xs text-muted">
              <div className="flex justify-between gap-2"><dt>Order quantity</dt><dd className="font-semibold text-ink">{quantity(order.quantity)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Shipped (active)</dt><dd className="font-semibold text-ink">{quantity(detail.orderState.shippedQuantity)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Balance</dt><dd className="font-semibold text-ink">{quantity(detail.orderState.balanceQuantity)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Short</dt><dd className="font-semibold text-ink">{quantity(detail.orderState.shortQuantity)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Excess</dt><dd className="font-semibold text-ink">{quantity(detail.orderState.excessQuantity)}</dd></div>
            </dl>
            <ul className="mt-4 space-y-2 border-t border-line pt-3 text-xs text-muted">
              {detail.orderState.productionOrders.map((production) => {
                const option = detail.allocationOptions.find(
                  (item) => item.productionOrderId === production.productionOrderId
                );
                return (
                  <li key={production.productionOrderId}>
                    <p className="font-semibold text-ink">{option?.productionOrderNo ?? 'Production order'}</p>
                    <p className="mt-0.5">
                      {quantity(production.shippedQuantity)} / {quantity(production.orderedQuantity)} shipped
                      {production.excessQuantity > 0 ? ' / excess ' + quantity(production.excessQuantity) : ''}
                      {production.balanceQuantity > 0 ? ' / balance ' + quantity(production.balanceQuantity) : ''}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Shipment timeline</h2>
              <p className="mt-1 text-xs text-faint">Shipment and exception events for this order</p>
            </div>
            <TimelineList events={timeline} timezone={timezone} memberNames={memberNames} />
          </section>
        </aside>
      </div>
    </div>
  );
}

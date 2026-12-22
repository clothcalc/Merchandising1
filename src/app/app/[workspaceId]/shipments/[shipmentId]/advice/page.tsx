import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getShipmentPrintData } from '@/lib/workflow/commercial-documents';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PrintButton } from '@/components/workflow/print-button';
import { quantity, toNumber } from '@/components/workflow/phase6-ui';

export const metadata: Metadata = { title: 'Shipment advice' };

function addressLines(address: string | null | undefined): string[] {
  if (!address) return [];
  return address.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 6);
}

export default async function ShipmentAdvicePrintPage({
  params
}: {
  params: Promise<{ workspaceId: string; shipmentId: string }>;
}) {
  const { workspaceId, shipmentId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'shipment.read', 'module.shipment')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let data: Awaited<ReturnType<typeof getShipmentPrintData>>;
  try {
    data = await getShipmentPrintData(session.userId, workspaceId, shipmentId);
  } catch {
    notFound();
  }
  const { shipment, workspace, totals } = data;
  const order = shipment.order;
  const buyer = order.buyer;
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const sellerName = workspace.legalName || workspace.name;
  const buyerAddress = addressLines(buyer.address);

  return (
    <div className="space-y-5">
      <div className="print-hidden flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Link href={base + '/shipments/' + shipment.id} className="gmms-button-secondary">Back to shipment</Link>
          <Link href={base + '/shipments/' + shipment.id + '/packing-list'} className="gmms-button-secondary">Packing list</Link>
          <Link href={base + '/orders/' + order.id} className="gmms-button-secondary">Open order</Link>
        </div>
        <PrintButton />
      </div>

      <article className="gmms-card print-sheet bg-white p-7 sm:p-10">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-ink pb-5">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">{sellerName}</p>
            {workspace.countryCode ? <p className="mt-1 text-xs text-muted">{workspace.countryCode}</p> : null}
          </div>
          <div className="text-right">
            <h1 className="font-display text-2xl font-semibold uppercase tracking-[0.06em] text-ink">Shipment advice</h1>
            <p className="mt-1 text-xs text-muted">Cover sheet &amp; shipping instructions</p>
            <p className="mt-2 font-mono text-sm font-semibold text-ink">{shipment.shipmentNo}</p>
          </div>
        </header>

        <section className="print-avoid-break mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="gmms-label">Shipper / seller</p>
            <p className="text-sm font-semibold text-ink">{sellerName}</p>
            {workspace.countryCode ? <p className="text-xs text-muted">{workspace.countryCode}</p> : null}
          </div>
          <div>
            <p className="gmms-label">Consignee / buyer</p>
            <p className="text-sm font-semibold text-ink">{buyer.name}</p>
            {buyer.code ? <p className="text-xs text-muted">Buyer code: {buyer.code}</p> : null}
            {buyerAddress.map((line) => (
              <p key={line} className="text-xs text-muted">{line}</p>
            ))}
            {buyer.countryCode ? <p className="text-xs text-muted">{buyer.countryCode}</p> : null}
          </div>
        </section>

        <section className="print-avoid-break mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="gmms-label">Order reference</p>
            <dl className="space-y-1 text-xs text-muted">
              <div className="flex justify-between gap-3"><dt>Order no</dt><dd className="font-semibold text-ink">{order.orderNo}</dd></div>
              <div className="flex justify-between gap-3"><dt>Buyer PO</dt><dd className="font-semibold text-ink">{order.buyerPoNo ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Style</dt><dd className="font-semibold text-ink">{order.styleNo ?? '-'}{order.styleName ? ' / ' + order.styleName : ''}</dd></div>
              <div className="flex justify-between gap-3"><dt>Order quantity</dt><dd className="font-semibold text-ink">{quantity(order.quantity)} units</dd></div>
              <div className="flex justify-between gap-3"><dt>Incoterms</dt><dd className="font-semibold text-ink">{shipment.incoterms ?? order.incoterms ?? buyer.incoterms ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Payment terms</dt><dd className="font-semibold text-ink">{order.paymentTerms ?? buyer.paymentTerms ?? '-'}</dd></div>
            </dl>
          </div>
          <div>
            <p className="gmms-label">Shipment routing</p>
            <dl className="space-y-1 text-xs text-muted">
              <div className="flex justify-between gap-3"><dt>Shipment type</dt><dd className="font-semibold text-ink">{statusLabel(shipment.shipmentType)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Mode</dt><dd className="font-semibold text-ink">{statusLabel(shipment.mode)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Forwarder</dt><dd className="font-semibold text-ink">{shipment.forwarderName ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Carrier</dt><dd className="font-semibold text-ink">{shipment.carrierName ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Vessel / flight</dt><dd className="font-semibold text-ink">{[shipment.vesselName, shipment.voyageNo].filter(Boolean).join(' / ') || '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>BL no / date</dt><dd className="font-semibold text-ink">{[shipment.blNo, isoDateInput(shipment.blDate)].filter(Boolean).join(' / ') || '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Container / seal</dt><dd className="font-semibold text-ink">{[shipment.containerNo, shipment.sealNo].filter(Boolean).join(' / ') || '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Port of loading</dt><dd className="font-semibold text-ink">{shipment.portOfLoading ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Port of discharge</dt><dd className="font-semibold text-ink">{shipment.portOfDischarge ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Destination</dt><dd className="font-semibold text-ink">{shipment.destinationCountry ?? buyer.countryCode ?? '-'}</dd></div>
            </dl>
          </div>
        </section>

        <section className="print-avoid-break mt-6">
          <p className="gmms-label">Milestone dates</p>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
            {[
              { label: 'Ex-factory', value: isoDateInput(shipment.exFactoryDate) },
              { label: 'Cargo handover', value: isoDateInput(shipment.cargoHandoverDate) },
              { label: 'ETD', value: isoDateInput(shipment.etd) },
              { label: 'ETA', value: isoDateInput(shipment.eta) },
              { label: 'Actual shipment', value: isoDateInput(shipment.actualShipmentDate) }
            ].map((item) => (
              <div key={item.label} className="rounded border border-line px-2.5 py-2">
                <p className="text-[10px] uppercase tracking-wide text-faint">{item.label}</p>
                <p className="mt-0.5 font-semibold text-ink">{item.value || '-'}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-6">
          <p className="gmms-label">Allocated production orders</p>
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line text-[10px] uppercase tracking-wide text-faint">
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Production order</th>
                <th className="py-2 pr-3">Factory</th>
                <th className="py-2 pr-3">Factory PO</th>
                <th className="py-2 pr-3 text-right">PO qty</th>
                <th className="py-2 pr-3 text-right">Shipped qty</th>
                <th className="py-2 pr-3 text-right">Cartons</th>
                <th className="py-2">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {shipment.allocations.map((allocation, index) => (
                <tr key={allocation.id} className="border-b border-line/60 align-top">
                  <td className="py-2 pr-3 text-muted">{index + 1}</td>
                  <td className="py-2 pr-3 font-semibold text-ink">{allocation.productionOrder.productionOrderNo}</td>
                  <td className="py-2 pr-3 text-muted">{allocation.productionOrder.factory.name}</td>
                  <td className="py-2 pr-3 text-muted">{allocation.productionOrder.factoryPoNo ?? '-'}</td>
                  <td className="py-2 pr-3 text-right text-muted">{quantity(allocation.productionOrder.quantity)}</td>
                  <td className="py-2 pr-3 text-right font-semibold text-ink">{quantity(allocation.shippedQuantity)}</td>
                  <td className="py-2 pr-3 text-right text-muted">{allocation.cartons ?? '-'}</td>
                  <td className="py-2 text-muted">{allocation.remarks ?? '-'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-ink font-semibold text-ink">
                <td className="py-2 pr-3" colSpan={5}>Totals</td>
                <td className="py-2 pr-3 text-right">{quantity(totals.allocatedQuantity)}</td>
                <td className="py-2 pr-3 text-right">{totals.shipmentCartons}</td>
                <td className="py-2"></td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section className="print-avoid-break mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="gmms-label">Cargo summary</p>
            <dl className="space-y-1 text-xs text-muted">
              <div className="flex justify-between gap-3"><dt>Allocated quantity</dt><dd className="font-semibold text-ink">{quantity(totals.allocatedQuantity)}</dd></div>
              <div className="flex justify-between gap-3">
                <dt>Total cartons</dt>
                <dd className="font-semibold text-ink">
                  {totals.shipmentCartons}
                  {totals.cartonSource === 'ALLOCATIONS' ? ' (sum of allocations)' : ''}
                </dd>
              </div>
              <div className="flex justify-between gap-3"><dt>Gross weight</dt><dd className="font-semibold text-ink">{shipment.grossWeightKg ? quantity(toNumber(shipment.grossWeightKg)) + ' kg' : '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Net weight</dt><dd className="font-semibold text-ink">{shipment.netWeightKg ? quantity(toNumber(shipment.netWeightKg)) + ' kg' : '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>CBM</dt><dd className="font-semibold text-ink">{shipment.cbm ? quantity(toNumber(shipment.cbm)) : '-'}</dd></div>
              {totals.approvedExceptionQuantity > 0 ? (
                <div className="flex justify-between gap-3"><dt>Approved excess</dt><dd className="font-semibold text-ink">{quantity(totals.approvedExceptionQuantity)}</dd></div>
              ) : null}
            </dl>
          </div>
          <div>
            <p className="gmms-label">Buyer confirmation record</p>
            <p className="text-xs text-muted">Status: <span className="font-semibold text-ink">{statusLabel(shipment.buyerConfirmationStatus)}</span></p>
            {shipment.buyerConfirmedBy ? <p className="mt-1 text-xs text-muted">Confirmed by: {shipment.buyerConfirmedBy}</p> : null}
            {shipment.buyerConfirmedAt ? <p className="mt-1 text-xs text-muted">Recorded: {formatDateTime(shipment.buyerConfirmedAt, timezone)}</p> : null}
            {shipment.buyerConfirmationNote ? <p className="mt-1 text-xs text-muted">{shipment.buyerConfirmationNote}</p> : null}
          </div>
        </section>

        {shipment.notes ? (
          <section className="print-avoid-break mt-6">
            <p className="gmms-label">Notes</p>
            <p className="whitespace-pre-line text-xs leading-5 text-muted">{shipment.notes}</p>
          </section>
        ) : null}

        <footer className="print-avoid-break mt-10 grid gap-8 border-t border-line pt-5 text-xs text-muted sm:grid-cols-2">
          <div>
            <p className="font-semibold text-ink">Prepared by</p>
            <p className="mt-1">{session.user.name}</p>
            <p className="mt-6 border-t border-line pt-1 text-faint">Signature / date</p>
          </div>
          <div>
            <p className="font-semibold text-ink">For and on behalf of {sellerName}</p>
            <p className="mt-6 border-t border-line pt-1 text-faint">Authorised signature / company stamp</p>
          </div>
        </footer>
        <p className="mt-5 text-[10px] text-faint">
          Generated {formatDateTime(new Date(), timezone)} - Shipment {shipment.shipmentNo} - Order {order.orderNo}
        </p>
      </article>
    </div>
  );
}

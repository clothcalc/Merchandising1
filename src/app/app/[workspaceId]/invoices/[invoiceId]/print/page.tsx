import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getCommercialInvoice } from '@/lib/workflow/commercial-documents';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PrintButton } from '@/components/workflow/print-button';
import { money } from '@/components/workflow/phase6-ui';

export const metadata: Metadata = { title: 'Commercial invoice print view' };

export default async function CommercialInvoicePrintPage({
  params
}: {
  params: Promise<{ workspaceId: string; invoiceId: string }>;
}) {
  const { workspaceId, invoiceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'commercial_invoice.read', 'module.shipment')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let detail: Awaited<ReturnType<typeof getCommercialInvoice>>;
  try {
    detail = await getCommercialInvoice(session.userId, workspaceId, invoiceId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const invoice = detail.invoice;
  const order = invoice.order;
  const buyer = order.buyer;
  const workspace = detail.workspace;
  const sellerName = workspace.legalName || workspace.name;
  const payments = invoice.payments;

  return (
    <div className="space-y-5">
      <div className="print-hidden flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Link href={base + '/invoices/' + invoice.id} className="gmms-button-secondary">Back to invoice</Link>
          <Link href={base + '/orders/' + order.id} className="gmms-button-secondary">Open order</Link>
          {detail.shipments[0] ? (
            <Link href={base + '/shipments/' + detail.shipments[0].id + '/packing-list'} className="gmms-button-secondary">Packing list</Link>
          ) : null}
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
            <h1 className="font-display text-2xl font-semibold uppercase tracking-[0.06em] text-ink">Commercial invoice</h1>
            <p className="mt-2 font-mono text-sm font-semibold text-ink">
              {invoice.invoiceNo}
              {invoice.revisionNo > 1 ? ' / Rev ' + invoice.revisionNo : ''}
            </p>
            <p className="mt-1 text-xs text-muted">Status: {statusLabel(invoice.status)}</p>
          </div>
        </header>

        <section className="print-avoid-break mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="gmms-label">Seller / exporter</p>
            <p className="text-sm font-semibold text-ink">{sellerName}</p>
            {workspace.countryCode ? <p className="text-xs text-muted">{workspace.countryCode}</p> : null}
          </div>
          <div>
            <p className="gmms-label">Buyer / consignee</p>
            <p className="text-sm font-semibold text-ink">{buyer.name}</p>
            {buyer.code ? <p className="text-xs text-muted">Buyer code: {buyer.code}</p> : null}
            {buyer.address ? <p className="mt-1 whitespace-pre-line text-xs text-muted">{buyer.address}</p> : null}
            {buyer.countryCode ? <p className="text-xs text-muted">{buyer.countryCode}</p> : null}
          </div>
        </section>

        <section className="print-avoid-break mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="gmms-label">Invoice details</p>
            <dl className="space-y-1 text-xs text-muted">
              <div className="flex justify-between gap-3"><dt>Invoice date</dt><dd className="font-semibold text-ink">{isoDateInput(invoice.issueDate) || '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Due date</dt><dd className="font-semibold text-ink">{isoDateInput(invoice.dueDate) || '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Payment terms</dt><dd className="font-semibold text-ink">{invoice.paymentTerms ?? order.paymentTerms ?? buyer.paymentTerms ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Buyer reference</dt><dd className="font-semibold text-ink">{invoice.buyerReference ?? order.buyerPoNo ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Currency</dt><dd className="font-semibold text-ink">{invoice.currency}</dd></div>
            </dl>
          </div>
          <div>
            <p className="gmms-label">Order &amp; shipment reference</p>
            <dl className="space-y-1 text-xs text-muted">
              <div className="flex justify-between gap-3"><dt>Order no</dt><dd className="font-semibold text-ink">{order.orderNo}</dd></div>
              <div className="flex justify-between gap-3"><dt>Buyer PO</dt><dd className="font-semibold text-ink">{order.buyerPoNo ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Style</dt><dd className="font-semibold text-ink">{[order.styleNo, order.styleName].filter(Boolean).join(' / ') || '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Incoterms</dt><dd className="font-semibold text-ink">{order.incoterms ?? buyer.incoterms ?? '-'}</dd></div>
              <div className="flex justify-between gap-3">
                <dt>Shipments</dt>
                <dd className="font-semibold text-ink">
                  {detail.shipments.length > 0
                    ? detail.shipments.map((shipment) => shipment.shipmentNo + (shipment.blNo ? ' / BL ' + shipment.blNo : '')).join('; ')
                    : '-'}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="mt-6">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line text-[10px] uppercase tracking-wide text-faint">
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Description</th>
                <th className="py-2 pr-3">Style</th>
                <th className="py-2 pr-3 text-right">Quantity</th>
                <th className="py-2 pr-3">Unit</th>
                <th className="py-2 pr-3 text-right">Unit price</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {detail.lines.map((line, index) => (
                <tr key={line.id} className="border-b border-line/60 align-top">
                  <td className="py-2 pr-3 text-muted">{index + 1}</td>
                  <td className="py-2 pr-3 font-semibold text-ink">{line.description}</td>
                  <td className="py-2 pr-3 text-muted">{line.styleNo ?? '-'}</td>
                  <td className="py-2 pr-3 text-right text-muted">{money(line.quantity, 4)}</td>
                  <td className="py-2 pr-3 text-muted">{line.unit}</td>
                  <td className="py-2 pr-3 text-right text-muted">{money(line.unitPrice, 4)}</td>
                  <td className="py-2 text-right font-semibold text-ink">{money(line.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-ink font-semibold text-ink">
                <td className="py-2 pr-3" colSpan={6}>Invoice total ({invoice.currency})</td>
                <td className="py-2 text-right">{money(invoice.totalAmount)}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section className="print-avoid-break mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="gmms-label">Payment position</p>
            <dl className="space-y-1 text-xs text-muted">
              <div className="flex justify-between gap-3"><dt>Confirmed receipts</dt><dd className="font-semibold text-ink">{invoice.currency} {money(payments.confirmedPaidAmount)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Outstanding balance</dt><dd className="font-semibold text-ink">{invoice.currency} {money(payments.outstandingAmount)}</dd></div>
              {invoice.aging.isOverdue ? (
                <div className="flex justify-between gap-3"><dt>Overdue</dt><dd className="font-semibold text-red">{invoice.aging.overdueDays} day(s) / {invoice.agingLabel}</dd></div>
              ) : null}
              {invoice.status === 'CANCELLED' && invoice.cancelReason ? (
                <div className="text-xs text-red">Cancelled: {invoice.cancelReason}</div>
              ) : null}
            </dl>
          </div>
          <div>
            <p className="gmms-label">Notes</p>
            {invoice.notes ? (
              <p className="whitespace-pre-line text-xs leading-5 text-muted">{invoice.notes}</p>
            ) : (
              <p className="text-xs text-muted">-</p>
            )}
          </div>
        </section>

        <footer className="print-avoid-break mt-10 grid gap-8 border-t border-line pt-5 text-xs text-muted sm:grid-cols-2">
          <div>
            <p className="font-semibold text-ink">Beneficiary / seller</p>
            <p className="mt-1">{sellerName}</p>
            <p className="mt-6 border-t border-line pt-1 text-faint">Authorised signature / company stamp</p>
          </div>
          <div>
            <p className="font-semibold text-ink">Buyer acknowledgement</p>
            <p className="mt-6 border-t border-line pt-1 text-faint">Name / signature / date</p>
          </div>
        </footer>
        <p className="mt-5 text-[10px] text-faint">
          Generated {formatDateTime(new Date(), timezone)} - Invoice {invoice.invoiceNo} (Rev {invoice.revisionNo}) - Order {order.orderNo}
        </p>
      </article>
    </div>
  );
}

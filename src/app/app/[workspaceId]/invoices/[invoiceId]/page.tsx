import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getCommercialInvoice } from '@/lib/workflow/commercial-documents';
import {
  PAYMENT_METHODS,
  paymentMethodLabel
} from '@/lib/workflow/payments';
import { listCommercialInvoiceTimeline } from '@/lib/workflow/timeline';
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
import { invoiceStatusTone, money, StatusBadge, toNumber } from '@/components/workflow/phase6-ui';
import {
  cancelInvoiceAction,
  cancelReceiptAction,
  confirmReceiptAction,
  createReceiptAction,
  issueInvoiceAction,
  reviseInvoiceAction,
  updateInvoiceAction
} from '@/app/actions/phase6';

export const metadata: Metadata = { title: 'Commercial invoice' };

export default async function CommercialInvoiceDetailPage({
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
  const payments = invoice.payments;
  const capabilities = detail.capabilities;
  const canUpdate = canWorkflowPage(access, 'commercial_invoice.update', 'module.shipment', 'write');
  const canIssue = canWorkflowPage(access, 'commercial_invoice.confirm', 'module.shipment', 'write') && capabilities.canIssue;
  const canCancel = canWorkflowPage(access, 'commercial_invoice.cancel', 'module.shipment', 'write') && capabilities.canCancel;
  const canEdit = canUpdate && capabilities.canEdit;
  const canRevise = canUpdate && capabilities.canRevise;
  const canCreateReceipt =
    capabilities.paymentsEnabled &&
    capabilities.canReceivePayments &&
    canWorkflowPage(access, 'payment_receipt.create', 'module.payments', 'write');
  const canConfirmReceipt = canWorkflowPage(access, 'payment_receipt.confirm', 'module.payments', 'write');
  const canCancelReceipt = canWorkflowPage(access, 'payment_receipt.cancel', 'module.payments', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.shipment');
  const canUploadDocs = canWorkflowPage(access, 'document.upload', 'module.shipment', 'write');

  let timeline: Awaited<ReturnType<typeof listCommercialInvoiceTimeline>> = [];
  try {
    timeline = await listCommercialInvoiceTimeline(session.userId, workspaceId, invoice.id);
  } catch {
    timeline = [];
  }
  let memberNames = new Map<string, string>();
  try {
    memberNames = await getWorkspaceMemberNameMap(workspaceId);
  } catch {
    memberNames = new Map<string, string>();
  }

  const history = [invoice, ...detail.revisions].slice().sort((a, b) => a.revisionNo - b.revisionNo);

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Commercial invoice ' + invoice.invoiceNo}
        title={order.orderNo + ' - ' + order.buyer.name}
        description={
          'Revision ' + invoice.revisionNo + ' in ' + invoice.currency + '. ' +
          (invoice.status === 'DRAFT'
            ? 'Draft invoices can be edited and issued.'
            : invoice.status === 'ISSUED' || invoice.status === 'PARTIALLY_PAID'
              ? 'Issue a revision to change issued details. Record buyer receipts to reduce the outstanding balance.'
              : 'This invoice is ' + invoice.status.toLowerCase() + '.')
        }
        actions={
          <>
            <Link href={base + '/invoices'} className="gmms-button-secondary">All invoices</Link>
            <Link href={base + '/orders/' + order.id} className="gmms-button-secondary">Open order</Link>
            <Link href={base + '/invoices/' + invoice.id + '/print'} className="gmms-button-secondary">Print invoice</Link>
            {canWorkflowPage(access, 'payment_receipt.read', 'module.payments') ? (
              <Link href={base + '/payments'} className="gmms-button-secondary">Payments</Link>
            ) : null}
          </>
        }
      />

      <section aria-label="Invoice summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="gmms-card p-5">
          <p className="gmms-label">Status</p>
          <p className="mt-2">
            <StatusBadge status={invoice.status} tone={invoiceStatusTone(invoice.status)} />
          </p>
          <p className="mt-3 text-xs text-faint">
            Issued {isoDateInput(invoice.issueDate) || '-'}
            {invoice.issuedAt ? ' / ' + formatDateTime(invoice.issuedAt, timezone) : ''}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Invoice total</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{money(invoice.totalAmount)}</p>
          <p className="mt-2 text-xs text-faint">{invoice.currency} - due {isoDateInput(invoice.dueDate) || '-'}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Confirmed paid</p>
          <p className="mt-2 font-display text-2xl font-semibold text-green">{money(payments.confirmedPaidAmount)}</p>
          <p className="mt-2 text-xs text-faint">{payments.confirmedReceiptCount} confirmed receipt(s)</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Outstanding</p>
          <p className={'mt-2 font-display text-2xl font-semibold ' + (invoice.aging.isOverdue ? 'text-red' : 'text-ink')}>
            {money(payments.outstandingAmount)}
          </p>
          <p className="mt-2 text-xs text-faint">
            {invoice.aging.isOverdue ? 'Overdue ' + invoice.aging.overdueDays + ' day(s)' : 'Not overdue'}
          </p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Draft receipts</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{money(payments.draftReceiptAmount)}</p>
          <p className="mt-2 text-xs text-faint">Awaiting confirmation</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Aging bucket</p>
          <p className="mt-2 font-display text-xl font-semibold text-ink">{invoice.agingLabel}</p>
          <p className="mt-2 text-xs text-faint">Due date {isoDateInput(invoice.dueDate) || '-'}</p>
        </div>
      </section>

      {invoice.status === 'CANCELLED' && invoice.cancelReason ? (
        <div className="rounded-md border border-red/20 bg-redSoft px-4 py-3 text-sm text-red">
          Cancelled {formatDateTime(invoice.cancelledAt, timezone)}: {invoice.cancelReason}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          <SectionCard
            title="Invoice lines"
            description={invoice.currency + ' amounts; line amounts are quantity x unit price, rounded to 4 decimals.'}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Style</th>
                    <th className="px-4 py-3 text-right">Quantity</th>
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3 text-right">Unit price</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {detail.lines.map((line, index) => (
                    <tr key={line.id} className="align-top">
                      <td className="px-4 py-3 text-xs text-muted">{index + 1}</td>
                      <td className="px-4 py-3 text-sm font-semibold text-ink">{line.description}</td>
                      <td className="px-4 py-3 text-xs text-muted">{line.styleNo ?? '-'}</td>
                      <td className="px-4 py-3 text-right text-xs text-muted">{money(line.quantity, 4)}</td>
                      <td className="px-4 py-3 text-xs text-muted">{line.unit}</td>
                      <td className="px-4 py-3 text-right text-xs text-muted">{money(line.unitPrice, 4)}</td>
                      <td className="px-4 py-3 text-right text-sm font-semibold text-ink">{money(line.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line">
                    <td className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted" colSpan={6}>Invoice total</td>
                    <td className="px-4 py-3 text-right text-sm font-semibold text-ink">{invoice.currency} {money(invoice.totalAmount)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </SectionCard>

          {canEdit ? (
            <SectionCard title="Edit draft invoice" description="Update dates, terms, references or line values. Clear description, quantity and price to remove a line.">
              <div className="p-5 sm:p-6">
                <ActionForm action={updateInvoiceAction.bind(null, workspaceId, invoice.id)} className="space-y-5">
                  <input type="hidden" name="lineCount" value={detail.lines.length} />
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <TextField name="issueDate" label="Issue date" type="date" defaultValue={isoDateInput(invoice.issueDate)} />
                    <TextField name="dueDate" label="Due date" type="date" defaultValue={isoDateInput(invoice.dueDate)} />
                    <TextField name="paymentTerms" label="Payment terms" defaultValue={invoice.paymentTerms} maxLength={200} />
                    <TextField name="buyerReference" label="Buyer reference" defaultValue={invoice.buyerReference} maxLength={120} />
                  </div>
                  <div className="overflow-x-auto rounded-md border border-line">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-line uppercase tracking-wide text-faint">
                        <tr>
                          <th className="px-3 py-2">Description</th>
                          <th className="px-3 py-2">Style</th>
                          <th className="px-3 py-2">Qty</th>
                          <th className="px-3 py-2">Unit</th>
                          <th className="px-3 py-2">Unit price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line/70">
                        {detail.lines.map((line, index) => (
                          <tr key={line.id}>
                            <td className="px-3 py-2">
                              <input name={'line_description_' + index} defaultValue={line.description} maxLength={500} className="gmms-input min-w-[180px]" aria-label={'Line ' + (index + 1) + ' description'} />
                            </td>
                            <td className="px-3 py-2">
                              <input name={'line_styleNo_' + index} defaultValue={line.styleNo ?? ''} maxLength={120} className="gmms-input min-w-[90px]" aria-label={'Line ' + (index + 1) + ' style'} />
                            </td>
                            <td className="px-3 py-2">
                              <input name={'line_quantity_' + index} type="number" step="0.0001" min="0" defaultValue={toNumber(line.quantity)} className="gmms-input min-w-[90px]" aria-label={'Line ' + (index + 1) + ' quantity'} />
                            </td>
                            <td className="px-3 py-2">
                              <input name={'line_unit_' + index} defaultValue={line.unit} maxLength={40} className="gmms-input min-w-[70px]" aria-label={'Line ' + (index + 1) + ' unit'} />
                            </td>
                            <td className="px-3 py-2">
                              <input name={'line_unitPrice_' + index} type="number" step="0.0001" min="0" defaultValue={toNumber(line.unitPrice)} className="gmms-input min-w-[100px]" aria-label={'Line ' + (index + 1) + ' unit price'} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <TextAreaField name="notes" label="Notes" rows={3} defaultValue={invoice.notes} />
                  <SubmitButton>Save draft invoice</SubmitButton>
                </ActionForm>
              </div>
            </SectionCard>
          ) : null}

          <SectionCard
            title="Payment receipts"
            description="Draft receipts reserve against the outstanding balance. Confirmed receipts update the invoice status to partially paid or paid."
            actions={
              canCreateReceipt ? (
                <Link href={base + '/payments'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">
                  All payments
                </Link>
              ) : null
            }
          >
            <div className="space-y-4 p-5 sm:p-6">
              {detail.receipts.length === 0 ? (
                <p className="text-sm text-muted">No payment receipts recorded for this invoice.</p>
              ) : (
                <ul className="divide-y divide-line/70 rounded-md border border-line">
                  {detail.receipts.map((receipt) => (
                    <li key={receipt.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">
                            {receipt.receiptNo} - {receipt.currency} {money(receipt.amount)}
                          </p>
                          <p className="mt-1 text-xs text-muted">
                            {paymentMethodLabel(receipt.method)} / received {isoDateInput(receipt.receivedDate)}
                            {receipt.reference ? ' / ref ' + receipt.reference : ''}
                            {receipt.bankName ? ' / ' + receipt.bankName : ''}
                          </p>
                          {receipt.notes ? <p className="mt-1 text-xs text-muted">{receipt.notes}</p> : null}
                          {receipt.status === 'CANCELLED' && receipt.cancelReason ? (
                            <p className="mt-1 text-xs text-red">Cancelled: {receipt.cancelReason}</p>
                          ) : null}
                        </div>
                        <StatusBadge status={receipt.status} />
                      </div>
                      <div className="mt-3 flex flex-wrap items-start gap-3">
                        {receipt.status === 'DRAFT' && canConfirmReceipt ? (
                          <InlineActionForm
                            action={confirmReceiptAction.bind(null, workspaceId, receipt.id)}
                            label="Confirm receipt"
                            pendingText="Confirming..."
                            confirmMessage={'Confirm receipt ' + receipt.receiptNo + ' for ' + receipt.currency + ' ' + money(receipt.amount) + '?'}
                          />
                        ) : null}
                        {receipt.status !== 'CANCELLED' && canCancelReceipt ? (
                          <details className="min-w-[240px] flex-1">
                            <summary className="cursor-pointer text-xs font-semibold text-red">Cancel receipt</summary>
                            <ActionForm action={cancelReceiptAction.bind(null, workspaceId, receipt.id)} className="mt-2 space-y-2">
                              <TextAreaField name="cancelReason" label="Cancellation reason" rows={2} required />
                              <SubmitButton className="gmms-button-secondary gmms-button-small">Cancel receipt</SubmitButton>
                            </ActionForm>
                          </details>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {canCreateReceipt ? (
                <details className="rounded-md border border-line bg-surface2/50 p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-ink">Record a payment receipt</summary>
                  <ActionForm action={createReceiptAction.bind(null, workspaceId, invoice.id)} className="mt-4 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <TextField name="receiptNo" label="Receipt number" placeholder="Auto-generated when blank" maxLength={80} />
                      <TextField name="amount" label={'Amount (' + invoice.currency + ')'} type="number" min="0.0001" step="0.0001" required defaultValue={payments.outstandingAmount > 0 ? payments.outstandingAmount : ''} hint={'Outstanding ' + money(payments.outstandingAmount) + ' ' + invoice.currency} />
                      <TextField name="receivedDate" label="Received date" type="date" required defaultValue={detail.today} />
                      <SelectField
                        name="method"
                        label="Payment method"
                        defaultValue="BANK_TRANSFER"
                        options={PAYMENT_METHODS.map((method) => ({ value: method, label: paymentMethodLabel(method) }))}
                      />
                      <TextField name="reference" label="Reference" maxLength={200} />
                      <TextField name="bankName" label="Bank name" maxLength={200} />
                    </div>
                    <TextAreaField name="notes" label="Notes" rows={2} />
                    <SubmitButton className="gmms-button-secondary gmms-button-small">Record draft receipt</SubmitButton>
                  </ActionForm>
                </details>
              ) : !capabilities.paymentsEnabled ? (
                <p className="text-xs text-faint">Payment receipts require the payments module and payment receipt permissions.</p>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard title="Invoice metadata" description="Order, terms and related records">
            <dl className="grid gap-x-8 gap-y-2 p-5 text-xs text-muted sm:grid-cols-2 sm:p-6">
              <div className="flex justify-between gap-3"><dt>Order</dt><dd className="font-semibold text-ink">{order.orderNo}</dd></div>
              <div className="flex justify-between gap-3"><dt>Buyer PO</dt><dd className="font-semibold text-ink">{order.buyerPoNo ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Buyer</dt><dd className="font-semibold text-ink">{order.buyer.name}</dd></div>
              <div className="flex justify-between gap-3"><dt>Style</dt><dd className="font-semibold text-ink">{[order.styleNo, order.styleName].filter(Boolean).join(' / ') || '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Payment terms</dt><dd className="font-semibold text-ink">{invoice.paymentTerms ?? order.paymentTerms ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Buyer reference</dt><dd className="font-semibold text-ink">{invoice.buyerReference ?? '-'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Currency</dt><dd className="font-semibold text-ink">{invoice.currency}</dd></div>
              <div className="flex justify-between gap-3"><dt>Incoterms</dt><dd className="font-semibold text-ink">{order.incoterms ?? '-'}</dd></div>
            </dl>
            {invoice.notes ? (
              <div className="border-t border-line px-5 py-4 text-xs text-muted sm:px-6">
                <p className="gmms-label">Notes</p>
                <p className="whitespace-pre-line">{invoice.notes}</p>
              </div>
            ) : null}
            {detail.shipments.length > 0 ? (
              <div className="border-t border-line px-5 py-4 sm:px-6">
                <p className="gmms-label">Shipments on this order</p>
                <ul className="space-y-1 text-xs text-muted">
                  {detail.shipments.map((shipment) => (
                    <li key={shipment.id} className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={base + '/shipments/' + shipment.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {shipment.shipmentNo}
                      </Link>
                      <span>
                        {statusLabel(shipment.status)} / {isoDateInput(shipment.etd) || '-'} / BL {shipment.blNo ?? '-'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </SectionCard>

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="COMMERCIAL_INVOICE"
            targetId={invoice.id}
            canRead={canReadDocs}
            canUpload={canUploadDocs}
            canUploadVersion={canUploadDocs}
            timezone={timezone}
            heading="Invoice attachments"
          />
        </div>

        <aside className="space-y-6">
          {(canIssue || canCancel || canRevise) && invoice.status !== 'SUPERSEDED' && invoice.status !== 'CANCELLED' ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Invoice actions</h2>
              <div className="mt-4 space-y-4">
                {canIssue ? (
                  <details open>
                    <summary className="cursor-pointer text-sm font-semibold text-ink">Issue invoice</summary>
                    <ActionForm action={issueInvoiceAction.bind(null, workspaceId, invoice.id)} className="mt-3 space-y-3">
                      <TextField name="issueDate" label="Issue date" type="date" defaultValue={isoDateInput(invoice.issueDate) || detail.today} />
                      <TextField name="dueDate" label="Due date" type="date" defaultValue={isoDateInput(invoice.dueDate)} />
                      <TextField name="paymentTerms" label="Payment terms" defaultValue={invoice.paymentTerms} maxLength={200} />
                      <TextField name="buyerReference" label="Buyer reference" defaultValue={invoice.buyerReference} maxLength={120} />
                      <SubmitButton className="gmms-button gmms-button-small">Issue invoice</SubmitButton>
                    </ActionForm>
                  </details>
                ) : null}

                {canRevise ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold text-ink">
                      {invoice.status === 'DRAFT' ? 'Revise (issue next revision)' : 'Issue a revision'}
                    </summary>
                    <p className="mt-1 text-xs text-faint">
                      Marks this invoice superseded and creates revision {invoice.revisionNo + 1} with the same lines.
                    </p>
                    <ActionForm action={reviseInvoiceAction.bind(null, workspaceId, invoice.id)} className="mt-3 space-y-3">
                      <TextField name="invoiceNo" label="New invoice number" placeholder="Auto-generated when blank" maxLength={80} />
                      <TextField name="issueDate" label="Issue date" type="date" defaultValue={detail.today} />
                      <TextField name="dueDate" label="Due date" type="date" defaultValue={isoDateInput(invoice.dueDate)} />
                      <TextField name="paymentTerms" label="Payment terms" defaultValue={invoice.paymentTerms} maxLength={200} />
                      <TextField name="buyerReference" label="Buyer reference" defaultValue={invoice.buyerReference} maxLength={120} />
                      <TextAreaField name="reason" label="Revision reason" rows={2} />
                      <SubmitButton className="gmms-button-secondary gmms-button-small">Create revision</SubmitButton>
                    </ActionForm>
                  </details>
                ) : capabilities.canRevise && !canUpdate ? (
                  <p className="text-xs text-faint">Revision requires the commercial invoice update permission.</p>
                ) : capabilities.hasConfirmedReceipts ? (
                  <p className="text-xs text-faint">Confirmed receipts exist; the invoice cannot be revised or cancelled.</p>
                ) : !capabilities.canRevise ? (
                  <p className="text-xs text-faint">Draft receipts exist; cancel or confirm them before revising or cancelling the invoice.</p>
                ) : null}

                {canCancel ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold text-red">Cancel invoice</summary>
                    <ActionForm action={cancelInvoiceAction.bind(null, workspaceId, invoice.id)} className="mt-3 space-y-3">
                      <TextAreaField name="cancelReason" label="Cancellation reason" rows={2} required />
                      <SubmitButton className="gmms-button-danger gmms-button-small">Cancel invoice</SubmitButton>
                    </ActionForm>
                  </details>
                ) : null}
              </div>
            </section>
          ) : null}

          {invoice.status === 'SUPERSEDED' || history.length > 1 || invoice.supersedes ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Revision history</h2>
              {invoice.supersedes ? (
                <p className="mt-2 text-xs text-muted">
                  Supersedes{' '}
                  <Link href={base + '/invoices/' + invoice.supersedes.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                    {invoice.supersedes.invoiceNo} (Rev {invoice.supersedes.revisionNo})
                  </Link>
                </p>
              ) : null}
              <ul className="mt-3 space-y-2">
                {history.map((revision) => (
                  <li key={revision.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface2/40 px-3 py-2 text-xs">
                    <Link href={base + '/invoices/' + revision.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                      Rev {revision.revisionNo} - {revision.invoiceNo}
                    </Link>
                    <span className="flex items-center gap-2 text-faint">
                      {revision.id === invoice.id ? <span className="font-semibold text-ink">Current view</span> : null}
                      <StatusBadge status={revision.status} tone={invoiceStatusTone(revision.status)} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Invoice timeline</h2>
              <p className="mt-1 text-xs text-faint">Invoice and receipt events</p>
            </div>
            <TimelineList events={timeline} timezone={timezone} memberNames={memberNames} />
          </section>
        </aside>
      </div>
    </div>
  );
}

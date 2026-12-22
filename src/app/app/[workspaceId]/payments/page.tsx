import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput } from '@/lib/workflow/page-access';
import { getPaymentsOverview, paymentMethodLabel } from '@/lib/workflow/payments';
import { invoiceAgingBucketLabel } from '@/lib/workflow/shipment-calc';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader, SectionCard } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { TextAreaField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { invoiceStatusTone, money, StatusBadge } from '@/components/workflow/phase6-ui';
import { cancelReceiptAction, confirmReceiptAction } from '@/app/actions/phase6';

export const metadata: Metadata = { title: 'Payments' };

export default async function PaymentsPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'payment_receipt.read', 'module.payments')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const base = '/app/' + workspaceId;
  const overview = await getPaymentsOverview(session.userId, workspaceId);
  const summary = overview.summary;
  const canConfirm = canWorkflowPage(access, 'payment_receipt.confirm', 'module.payments', 'write');
  const canCancel = canWorkflowPage(access, 'payment_receipt.cancel', 'module.payments', 'write');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Finance follow-up"
        title="Payments & receipts"
        description={
          'Outstanding commercial invoice balances, overdue aging and buyer payment receipts. Only confirmed receipts reduce the invoice balance. Today is ' +
          overview.today + '.'
        }
        actions={
          <>
            <Link href={base + '/invoices'} className="gmms-button-secondary">Commercial invoices</Link>
            <Link href={base + '/shipments'} className="gmms-button-secondary">Shipments</Link>
            <Link href={base + '/risk'} className="gmms-button-secondary">Order risk</Link>
          </>
        }
      />

      <section aria-label="Payment summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {[
          { label: 'Invoiced (all currencies)', value: money(summary.invoicedTotal), cls: 'text-ink' },
          { label: 'Outstanding', value: money(summary.outstandingTotal), cls: 'text-ink' },
          { label: 'Overdue invoices', value: summary.overdueInvoiceCount, cls: summary.overdueInvoiceCount > 0 ? 'text-red' : 'text-ink' },
          { label: 'Overdue amount', value: money(summary.overdueAmount), cls: summary.overdueInvoiceCount > 0 ? 'text-red' : 'text-ink' },
          { label: 'Confirmed receipts', value: money(summary.confirmedReceiptAmount), cls: 'text-green' },
          { label: 'Draft receipts', value: money(summary.draftReceiptAmount), cls: 'text-ink' },
          { label: 'Receipts recorded', value: summary.receiptCounts.confirmed + summary.receiptCounts.draft + summary.receiptCounts.cancelled, cls: 'text-ink' },
          { label: 'Awaiting confirmation', value: summary.receiptCounts.draft, cls: summary.receiptCounts.draft > 0 ? 'text-[#6E4E14]' : 'text-ink' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-2xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      <section aria-label="Receivables aging" className="gmms-card overflow-hidden">
        <div className="border-b border-line px-5 py-3.5 sm:px-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Receivables aging</h2>
          <p className="mt-1 text-xs text-faint">Issued and partially paid invoices with outstanding balances, by days past due</p>
        </div>
        <div className="grid min-w-[720px] grid-cols-5 divide-x divide-line overflow-x-auto">
          {overview.aging.buckets.map((bucket) => (
            <div key={bucket.bucket} className="px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{invoiceAgingBucketLabel(bucket.bucket)}</p>
              <p className={'mt-1 font-display text-xl font-semibold ' + (bucket.bucket === 'CURRENT' ? 'text-ink' : 'text-red')}>
                {money(bucket.outstandingAmount)}
              </p>
              <p className="mt-0.5 text-xs text-faint">
                {bucket.invoiceCount} invoice(s){bucket.overdueAmount > 0 ? ' - ' + money(bucket.overdueAmount) + ' overdue' : ''}
              </p>
            </div>
          ))}
        </div>
      </section>

      <SectionCard title="Outstanding invoices" description="Sorted by due date; overdue invoices first">
        {overview.invoices.length === 0 ? (
          <div className="p-5 sm:p-6">
            <EmptyState
              title="No issued commercial invoices yet"
              description="Issue a commercial invoice from the invoices module to start tracking receivables and receipts."
              action={<Link href={base + '/invoices'} className="gmms-button">Commercial invoices</Link>}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Order / buyer</th>
                  <th className="px-4 py-3">Due date</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Confirmed paid</th>
                  <th className="px-4 py-3 text-right">Draft</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Aging</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {overview.invoices.map((invoice) => (
                  <tr key={invoice.id} className="align-top hover:bg-surface2/60">
                    <td className="px-4 py-3">
                      <Link href={base + '/invoices/' + invoice.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {invoice.invoiceNo}
                      </Link>
                      <p className="mt-0.5 text-xs text-faint">Rev {invoice.revisionNo}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <Link href={base + '/orders/' + invoice.orderId} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {invoice.orderNo}
                      </Link>
                      <p className="mt-0.5">{invoice.buyerName}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={invoice.aging.isOverdue ? 'font-semibold text-red' : 'text-muted'}>{invoice.dueDate ?? '-'}</span>
                      {invoice.aging.isOverdue ? <p className="mt-0.5 text-[11px] text-red">{invoice.aging.overdueDays} day(s) overdue</p> : null}
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-semibold text-ink">{invoice.currency} {money(invoice.totalAmount)}</td>
                    <td className="px-4 py-3 text-right text-xs text-muted">{money(invoice.payments.confirmedPaidAmount)}</td>
                    <td className="px-4 py-3 text-right text-xs text-muted">{money(invoice.payments.draftReceiptAmount)}</td>
                    <td className="px-4 py-3 text-right text-xs font-semibold text-ink">{money(invoice.payments.outstandingAmount)}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className={invoice.aging.isOverdue ? 'font-semibold text-red' : 'text-muted'}>{invoice.agingLabel}</span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={invoice.status} tone={invoiceStatusTone(invoice.status)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Recent payment receipts"
        description="Latest 20 receipts recorded across invoices - draft receipts require confirmation"
        actions={canConfirm || canCancel ? undefined : <span className="text-xs text-faint">Read-only view</span>}
      >
        {overview.recentReceipts.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted sm:px-6">No payment receipts recorded yet. Open an issued invoice to record a receipt.</p>
        ) : (
          <ul className="divide-y divide-line/70">
            {overview.recentReceipts.map((receipt) => (
              <li key={receipt.id} className="px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      {receipt.receiptNo} - {receipt.currency} {money(receipt.amount)}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      <Link href={base + '/invoices/' + receipt.invoice.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {receipt.invoice.invoiceNo}
                      </Link>{' '}
                      / {receipt.order.orderNo} - {receipt.order.buyer.name} / {paymentMethodLabel(receipt.method)} / received {isoDateInput(receipt.receivedDate)}
                      {receipt.reference ? ' / ref ' + receipt.reference : ''}
                    </p>
                    {receipt.status === 'CANCELLED' && receipt.cancelReason ? (
                      <p className="mt-1 text-xs text-red">Cancelled: {receipt.cancelReason}</p>
                    ) : null}
                  </div>
                  <StatusBadge status={receipt.status} />
                </div>
                {receipt.status !== 'CANCELLED' && (canConfirm || canCancel) ? (
                  <div className="mt-3 flex flex-wrap items-start gap-3">
                    {receipt.status === 'DRAFT' && canConfirm ? (
                      <InlineActionForm
                        action={confirmReceiptAction.bind(null, workspaceId, receipt.id)}
                        label="Confirm receipt"
                        pendingText="Confirming..."
                        confirmMessage={'Confirm receipt ' + receipt.receiptNo + ' for ' + receipt.currency + ' ' + money(receipt.amount) + '?'}
                      />
                    ) : null}
                    {canCancel ? (
                      <details className="min-w-[240px] flex-1">
                        <summary className="cursor-pointer text-xs font-semibold text-red">Cancel receipt</summary>
                        <ActionForm action={cancelReceiptAction.bind(null, workspaceId, receipt.id)} className="mt-2 space-y-2">
                          <TextAreaField name="cancelReason" label="Cancellation reason" rows={2} required />
                          <SubmitButton className="gmms-button-secondary gmms-button-small">Cancel receipt</SubmitButton>
                        </ActionForm>
                      </details>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

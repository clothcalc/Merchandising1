import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import {
  COMMERCIAL_INVOICE_STATUSES,
  listCommercialInvoices
} from '@/lib/workflow/commercial-documents';
import { invoiceAgingBucketLabel } from '@/lib/workflow/shipment-calc';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader, SectionCard } from '@/components/app/page-header';
import { invoiceStatusTone, money, StatusBadge } from '@/components/workflow/phase6-ui';

export const metadata: Metadata = { title: 'Commercial invoices' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function CommercialInvoicesPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'commercial_invoice.read', 'module.shipment')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = first(query.search);
  const status = first(query.status).toUpperCase();
  const orderId = first(query.orderId);
  const base = '/app/' + workspaceId;
  const canCreate = canWorkflowPage(access, 'commercial_invoice.create', 'module.shipment', 'write');
  const list = await listCommercialInvoices(session.userId, workspaceId, {
    search: search || null,
    status: status || null,
    orderId: orderId || null
  });
  const summary = list.summary;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Commercial documents"
        title="Commercial invoices"
        description={
          'One active commercial invoice per order with revisions, outstanding balances, payment aging and receipts. Today is ' +
          list.today + '.'
        }
        actions={
          <>
            <Link href={base + '/shipments'} className="gmms-button-secondary">Shipments</Link>
            {canWorkflowPage(access, 'payment_receipt.read', 'module.payments') ? (
              <Link href={base + '/payments'} className="gmms-button-secondary">Payments</Link>
            ) : null}
            <Link href={base + '/risk'} className="gmms-button-secondary">Order risk</Link>
            {canCreate ? <Link href={base + '/invoices/new'} className="gmms-button">New invoice</Link> : null}
          </>
        }
      />

      {orderId ? (
        <div className="gmms-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="text-muted">Filtered to one order.</span>
          <Link href={base + '/invoices'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Clear order filter</Link>
        </div>
      ) : null}

      <section aria-label="Invoice summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {[
          { label: 'Draft', value: summary.draft, cls: 'text-ink' },
          { label: 'Issued', value: summary.issued, cls: 'text-blue' },
          { label: 'Partially paid', value: summary.partiallyPaid, cls: 'text-[#6E4E14]' },
          { label: 'Paid', value: summary.paid, cls: 'text-green' },
          { label: 'Superseded', value: summary.superseded, cls: 'text-muted' },
          { label: 'Cancelled', value: summary.cancelled, cls: 'text-muted' },
          { label: 'Outstanding (all currencies)', value: money(summary.outstandingTotal), cls: 'text-ink' },
          { label: 'Overdue invoices', value: summary.overdueInvoiceCount + ' / ' + money(summary.overdueAmount), cls: summary.overdueInvoiceCount > 0 ? 'text-red' : 'text-ink' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-2xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      <section aria-label="Invoice aging" className="gmms-card overflow-x-auto">
        <div className="border-b border-line px-5 py-3.5 sm:px-6">
          <h2 className="font-display text-lg tracking-tight text-ink">Outstanding aging</h2>
          <p className="mt-0.5 text-xs text-faint">Based on issued and partially paid invoices with confirmed receipts applied</p>
        </div>
        <div className="grid min-w-[720px] grid-cols-5 divide-x divide-line">
          {summary.aging.map((bucket) => (
            <div key={bucket.bucket} className="px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{invoiceAgingBucketLabel(bucket.bucket)}</p>
              <p className={'mt-1 font-display text-xl font-semibold ' + (bucket.bucket === 'CURRENT' ? 'text-ink' : 'text-red')}>
                {money(bucket.outstandingAmount)}
              </p>
              <p className="mt-0.5 text-xs text-faint">{bucket.invoiceCount} invoice(s){bucket.overdueAmount > 0 ? ' - ' + money(bucket.overdueAmount) + ' overdue' : ''}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="gmms-card p-5 sm:p-6">
        <form method="get" className="flex flex-wrap items-end gap-3">
          {orderId ? <input type="hidden" name="orderId" value={orderId} /> : null}
          <div className="min-w-[220px] flex-1">
            <label htmlFor="invoice-search" className="gmms-label">Search</label>
            <input id="invoice-search" name="search" defaultValue={search} placeholder="Invoice no, buyer ref, order, buyer" className="gmms-input" />
          </div>
          <div>
            <label htmlFor="invoice-status" className="gmms-label">Status</label>
            <select id="invoice-status" name="status" defaultValue={status} className="gmms-input">
              <option value="">All statuses</option>
              {COMMERCIAL_INVOICE_STATUSES.map((item) => (
                <option key={item} value={item}>{statusLabel(item)}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="gmms-button-secondary gmms-button-small">Filter</button>
          <Link href={base + '/invoices'} className="gmms-button-secondary gmms-button-small">Reset</Link>
        </form>
      </section>

      {list.items.length === 0 ? (
        <EmptyState
          title="No commercial invoices match this view"
          description={
            canCreate
              ? 'Create a commercial invoice for a confirmed order. Only one active invoice can exist per order; use revisions for changes after issue.'
              : 'Clear the filters or ask a commercial team member to issue invoices.'
          }
          action={canCreate ? <Link href={base + '/invoices/new'} className="gmms-button">New invoice</Link> : undefined}
        />
      ) : (
        <SectionCard title="Commercial invoices" description="Newest first">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Order / buyer</th>
                  <th className="px-4 py-3">Issue / due</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Confirmed paid</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Aging</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {list.items.map((invoice) => (
                  <tr key={invoice.id} className="align-top hover:bg-surface2/60">
                    <td className="px-4 py-3">
                      <Link href={base + '/invoices/' + invoice.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {invoice.invoiceNo}
                      </Link>
                      <p className="mt-0.5 text-xs text-faint">
                        Rev {invoice.revisionNo}
                        {invoice.buyerReference ? ' - ' + invoice.buyerReference : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <Link href={base + '/orders/' + invoice.order.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {invoice.order.orderNo}
                      </Link>
                      <p className="mt-0.5">{invoice.order.buyer.name}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {isoDateInput(invoice.issueDate) || '-'}
                      <p className={invoice.aging.isOverdue ? 'mt-0.5 font-semibold text-red' : 'mt-0.5 text-faint'}>
                        {isoDateInput(invoice.dueDate) || '-'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-semibold text-ink">
                      {invoice.currency} {money(invoice.totalAmount)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-muted">{money(invoice.payments.confirmedPaidAmount)}</td>
                    <td className="px-4 py-3 text-right text-xs text-muted">
                      {money(invoice.payments.outstandingAmount)}
                      {invoice.payments.draftReceiptAmount > 0 ? (
                        <p className="mt-0.5 text-faint">+{money(invoice.payments.draftReceiptAmount)} draft</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {invoice.aging.isOverdue ? (
                        <span className="font-semibold text-red">{invoice.agingLabel} ({invoice.aging.overdueDays}d)</span>
                      ) : (
                        <span className="text-muted">{invoice.agingLabel}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={invoice.status} tone={invoiceStatusTone(invoice.status)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}

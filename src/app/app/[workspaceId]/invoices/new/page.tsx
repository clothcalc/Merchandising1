import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { listInvoiceOrderOptions } from '@/lib/workflow/commercial-documents';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { money, quantity } from '@/components/workflow/phase6-ui';
import { createInvoiceAction } from '@/app/actions/phase6';

export const metadata: Metadata = { title: 'New commercial invoice' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function NewCommercialInvoicePage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'commercial_invoice.create', 'module.shipment', 'write')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const base = '/app/' + workspaceId;
  const preselect = first(query.orderId);
  const orders = await listInvoiceOrderOptions(session.userId, workspaceId);
  const selected = preselect ? orders.find((order) => order.id === preselect) ?? null : null;

  if (!selected) {
    return (
      <div className="space-y-7">
        <PageHeader
          overline="Commercial documents"
          title="Create a commercial invoice"
          description="Choose a confirmed order. Each order can have one active commercial invoice; use invoice revisions for changes after issue."
          actions={
            <>
              <Link href={base + '/invoices'} className="gmms-button-secondary">All invoices</Link>
              <Link href={base + '/orders'} className="gmms-button-secondary">Orders</Link>
            </>
          }
        />
        {orders.length === 0 ? (
          <section className="gmms-card p-8 text-center sm:p-10">
            <h2 className="font-display text-xl font-semibold text-ink">No confirmed orders available</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Confirm a buyer order before raising a commercial invoice.
            </p>
            <div className="mt-5 flex justify-center">
              <Link href={base + '/orders'} className="gmms-button">Orders</Link>
            </div>
          </section>
        ) : (
          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Select an order</h2>
              <p className="mt-1 text-xs text-faint">Orders already holding an active invoice link to that invoice instead.</p>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Buyer</th>
                  <th className="px-4 py-3">Style</th>
                  <th className="px-4 py-3">Qty / unit price</th>
                  <th className="px-4 py-3">Terms</th>
                  <th className="px-4 py-3">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {orders.map((order) => (
                  <tr key={order.id} className="align-top hover:bg-surface2/60">
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold text-ink">{order.orderNo}</span>
                      <p className="mt-0.5 text-faint">{order.buyerPoNo ?? '-'}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{order.buyerName}</td>
                    <td className="px-4 py-3 text-xs text-muted">{order.styleLabel}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {quantity(order.quantity)} {order.currency}
                      <p className="mt-0.5 text-faint">@ {money(order.unitPrice, 4)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {order.paymentTerms ?? '-'}
                      <p className="mt-0.5 text-faint">Ship {isoDateInput(order.shipmentDate) || '-'}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {order.hasActiveInvoice && order.activeInvoice ? (
                        <Link href={base + '/invoices/' + order.activeInvoice.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                          {order.activeInvoice.invoiceNo} ({statusLabel(order.activeInvoice.status)})
                        </Link>
                      ) : (
                        <Link href={base + '/invoices/new?orderId=' + order.id} className="gmms-button gmms-button-small">
                          Create invoice
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Commercial documents"
        title={'New invoice for ' + selected.orderNo}
        description={
          selected.buyerName + ' - ' + selected.styleLabel + ' - ' + quantity(selected.quantity) + ' units in ' + selected.currency +
          '. The invoice total comes from quantity x unit price on its lines.'
        }
        actions={
          <>
            <Link href={base + '/invoices'} className="gmms-button-secondary">All invoices</Link>
            <Link href={base + '/invoices/new'} className="gmms-button-secondary">Choose another order</Link>
            <Link href={base + '/orders/' + selected.id} className="gmms-button-secondary">Open order</Link>
          </>
        }
      />

      {selected.hasActiveInvoice && selected.activeInvoice ? (
        <section className="gmms-card p-6">
          <h2 className="font-display text-lg text-ink">This order already has an active invoice</h2>
          <p className="mt-2 text-sm text-muted">
            Only one active commercial invoice is allowed per order. Open {selected.activeInvoice.invoiceNo} to revise or cancel it.
          </p>
          <div className="mt-4">
            <Link href={base + '/invoices/' + selected.activeInvoice.id} className="gmms-button">Open {selected.activeInvoice.invoiceNo}</Link>
          </div>
        </section>
      ) : (
        <section className="gmms-card p-5 sm:p-6">
          <ActionForm action={createInvoiceAction.bind(null, workspaceId)} className="space-y-6">
            <input type="hidden" name="orderId" value={selected.id} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <TextField name="invoiceNo" label="Invoice number" placeholder="Auto-generated when blank" maxLength={80} />
              <TextField name="issueDate" label="Issue date" type="date" hint="Can be set when issuing" />
              <TextField name="dueDate" label="Due date" type="date" />
              <TextField name="paymentTerms" label="Payment terms" defaultValue={selected.paymentTerms ?? ''} maxLength={200} />
              <TextField name="buyerReference" label="Buyer reference" defaultValue={selected.buyerPoNo ?? ''} maxLength={120} />
            </div>
            <div>
              <h2 className="font-display text-lg tracking-tight text-ink">Invoice line</h2>
              <p className="mt-1 text-xs text-faint">Draft invoices can have their lines adjusted before issue. Totals use the order currency ({selected.currency}).</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="lg:col-span-2">
                  <TextField name="description" label="Description" required defaultValue={selected.styleLabel + ' - ' + selected.orderNo} maxLength={500} />
                </div>
                <TextField name="styleNo" label="Style no" defaultValue={selected.styleNo ?? ''} maxLength={120} />
                <TextField name="quantity" label="Quantity" type="number" min="0.0001" step="0.0001" required defaultValue={selected.quantity} />
                <TextField name="unit" label="Unit" defaultValue="PCS" maxLength={40} />
                <TextField name="unitPrice" label="Unit price" type="number" min="0" step="0.0001" required defaultValue={selected.unitPrice} />
              </div>
            </div>
            <TextAreaField name="notes" label="Notes" rows={3} />
            <SubmitButton>Create draft invoice</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}

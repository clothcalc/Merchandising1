import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import { getQuotation } from '@/lib/workflow/quotations';
import { formatAmount, getWorkspaceMemberNameMap } from '@/lib/workflow/shared';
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
  acceptQuotationAction,
  approveQuotationAction,
  convertQuotationToOrderAction,
  recordNegotiationAction,
  rejectQuotationAction,
  reviseQuotationAction,
  submitQuotationAction,
  withdrawQuotationAction
} from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Quotation' };

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="gmms-label">{label}</dt>
      <dd className="mt-1 break-words text-sm text-ink">{value}</dd>
    </div>
  );
}

export default async function QuotationDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; quotationId: string }>;
}) {
  const { workspaceId, quotationId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'quotation.read', 'module.quotation')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let quotation: Awaited<ReturnType<typeof getQuotation>>;
  try {
    quotation = await getQuotation(session.userId, workspaceId, quotationId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const current = quotation.versions.find((version) => version.versionNo === quotation.currentVersionNo) ?? quotation.versions[0];
  const memberNames = await getWorkspaceMemberNameMap(workspaceId);

  const canUpdate = canWorkflowPage(access, 'quotation.update', 'module.quotation', 'write');
  const canSubmit = canWorkflowPage(access, 'quotation.submit', 'module.quotation', 'write');
  const canApprove = canWorkflowPage(access, 'quotation.approve', 'module.quotation', 'write');
  const canReject = canWorkflowPage(access, 'quotation.approve', 'module.quotation', 'write');
  const canConvert = canWorkflowPage(access, 'quotation.convert', 'module.quotation', 'write', 'order.create');
  const canExport = canWorkflowPage(access, 'quotation.export', 'module.quotation', 'read');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.quotation');
  const canUploadDocs = canWorkflowPage(access, 'document.upload', 'module.quotation', 'write');
  const ordersEnabled = Boolean(access.entitlement.features['module.orders']?.enabled);
  const exportQuery = '?search=' + encodeURIComponent(quotation.reference);

  const status = current?.status ?? 'DRAFT';
  const open = status === 'SUBMITTED' || status === 'UNDER_NEGOTIATION';
  const canRevise = canUpdate && current && status !== 'ACCEPTED';
  const existingOrder = current?.order ?? null;

  return (
    <div className="space-y-7">
      <div>
        <Link href={base + '/quotations'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to quotations</Link>
        <div className="mt-5">
          <PageHeader
            overline={'Quotation · ' + quotation.buyer.name}
            title={quotation.reference}
            description={'Inquiry ' + quotation.inquiry.reference + ' · ' + quotation.inquiry.styleNo + ' — ' + quotation.inquiry.description}
            actions={
              canExport ? (
                <>
                  <a href={'/api/workspaces/' + workspaceId + '/exports/quotations' + exportQuery + '&format=csv'} className="gmms-button-secondary">CSV</a>
                  <a href={'/api/workspaces/' + workspaceId + '/exports/quotations' + exportQuery + '&format=xlsx'} className="gmms-button-secondary">Excel</a>
                  <a href={'/api/workspaces/' + workspaceId + '/exports/quotations' + exportQuery + '&format=pdf'} className="gmms-button">PDF</a>
                </>
              ) : undefined
            }
          />
          {current ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="gmms-chip">Current v{current.versionNo} · {statusLabel(status)}</span>
              <span className="gmms-chip">Unit price {formatAmount(current.unitPrice)} {current.currency ?? quotation.inquiry.currency}</span>
              <span className="gmms-chip">Valid until {formatDate(current.validityDate, timezone)}</span>
              {current.approvedAt ? <span className="gmms-chip">Internally approved</span> : null}
              {existingOrder ? <span className="gmms-chip">Order {existingOrder.orderNo}</span> : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Current version v{current?.versionNo ?? 1}</h2>
              <p className="mt-1 text-xs text-faint">Prices, validity and status are stored on the version and never overwritten.</p>
            </div>
            {current ? (
              <>
                <dl className="grid gap-4 p-5 sm:grid-cols-3 sm:p-6">
                  <Fact label="Unit price" value={formatAmount(current.unitPrice) + ' ' + (current.currency ?? '')} />
                  <Fact label="Quantity" value={current.quantity?.toString() ?? quotation.inquiry.quantity.toString()} />
                  <Fact label="Order value" value={current.unitPrice && current.quantity ? formatAmount(current.unitPrice.times(current.quantity)) + ' ' + (current.currency ?? '') : '—'} />
                  <Fact label="Incoterms" value={current.incoterms ?? '—'} />
                  <Fact label="Validity date" value={formatDate(current.validityDate, timezone)} />
                  <Fact label="Source costing" value={current.sourceCostingVersion ? 'Costing v' + current.sourceCostingVersion.versionNo + ' · ' + formatAmount(current.sourceCostingVersion.finalFob) + ' ' + current.sourceCostingVersion.currency : '—'} />
                  <Fact label="Commission %" value={formatAmount(current.commissionPercent)} />
                  <Fact label="Service charge" value={formatAmount(current.serviceCharge)} />
                  <Fact label="Margin %" value={formatAmount(current.marginPercent)} />
                  <Fact label="Submitted" value={current.submittedAt ? formatDateTime(current.submittedAt, timezone) : '—'} />
                  <Fact label="Approved internally" value={current.approvedAt ? formatDateTime(current.approvedAt, timezone) : '—'} />
                  <Fact label="Buyer decision" value={current.decidedAt ? formatDateTime(current.decidedAt, timezone) : '—'} />
                </dl>
                {current.notes || current.buyerResponse ? (
                  <div className="space-y-4 border-t border-line px-5 py-4 sm:px-6">
                    {current.notes ? (
                      <div>
                        <p className="gmms-label">Notes</p>
                        <p className="mt-1 whitespace-pre-line text-sm leading-6 text-ink2">{current.notes}</p>
                      </div>
                    ) : null}
                    {current.buyerResponse ? (
                      <div>
                        <p className="gmms-label">Buyer response</p>
                        <p className="mt-1 whitespace-pre-line text-sm leading-6 text-ink2">{current.buyerResponse}</p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4 sm:px-6">
                  {status === 'DRAFT' && canSubmit ? (
                    <InlineActionForm action={submitQuotationAction.bind(null, workspaceId, quotation.id)} label="Submit to buyer" pendingText="Submitting…" className="gmms-button" />
                  ) : null}
                  {open && canApprove && !current.approvedBy ? (
                    <InlineActionForm action={approveQuotationAction.bind(null, workspaceId, quotation.id)} label="Approve internally" pendingText="Approving…" className="gmms-button" />
                  ) : null}
                  {open && canApprove && current.approvedBy ? (
                    <InlineActionForm action={acceptQuotationAction.bind(null, workspaceId, quotation.id)} label="Record buyer acceptance" pendingText="Recording…" className="gmms-button" />
                  ) : null}
                  {canUpdate && (status === 'DRAFT' || open) ? (
                    <InlineActionForm action={withdrawQuotationAction.bind(null, workspaceId, quotation.id)} label="Withdraw quotation" pendingText="Withdrawing…" confirmMessage="Withdraw this quotation version?" />
                  ) : null}
                  {status === 'ACCEPTED' && canConvert && !existingOrder && ordersEnabled ? (
                    <InlineActionForm
                      action={convertQuotationToOrderAction.bind(null, workspaceId, quotation.id)}
                      label="Convert to order"
                      pendingText="Converting…"
                      className="gmms-button"
                      confirmMessage="Create the buyer order from this accepted quotation?"
                    />
                  ) : null}
                  {existingOrder ? (
                    <Link href={base + '/orders/' + existingOrder.id} className="gmms-button">Open order {existingOrder.orderNo}</Link>
                  ) : null}
                </div>

                {open && current.approvedBy && canApprove ? (
                  <div className="border-t border-line px-5 py-4 sm:px-6">
                    <ActionForm action={acceptQuotationAction.bind(null, workspaceId, quotation.id)} className="space-y-3">
                      <TextAreaField name="buyerResponse" label="Buyer acceptance note / PO reference" rows={2} />
                      <SubmitButton className="gmms-button">Accept with note</SubmitButton>
                    </ActionForm>
                  </div>
                ) : null}

                {open && canReject ? (
                  <details className="border-t border-line px-5 py-4 sm:px-6">
                    <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Record buyer rejection</summary>
                    <ActionForm action={rejectQuotationAction.bind(null, workspaceId, quotation.id)} className="mt-3 space-y-3">
                      <TextAreaField name="reason" label="Rejection reason" rows={2} />
                      <SubmitButton className="gmms-button-secondary gmms-button-small">Record rejection</SubmitButton>
                    </ActionForm>
                  </details>
                ) : null}

                {canRevise ? (
                  <details className="border-t border-line px-5 py-4 sm:px-6">
                    <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Revise quotation (new version)</summary>
                    <ActionForm action={reviseQuotationAction.bind(null, workspaceId, quotation.id)} className="mt-4 space-y-4">
                      <div className="grid gap-4 sm:grid-cols-3">
                        <TextField name="unitPrice" label="New unit price" type="number" step="0.0001" min="0" required defaultValue={current.unitPrice?.toString() ?? ''} />
                        <TextField name="quantity" label="Quantity" type="number" step="1" min="1" defaultValue={current.quantity?.toString() ?? ''} />
                        <TextField name="validityDate" label="Validity date" type="date" defaultValue={isoDateInput(current.validityDate)} />
                        <TextField name="incoterms" label="Incoterms" defaultValue={current.incoterms ?? ''} />
                        <TextField name="buyerTargetPrice" label="Buyer target price" type="number" step="0.0001" min="0" />
                        <SelectField name="outcome" label="Negotiation outcome" defaultValue="REVISED" options={['REVISED', 'BUYER_COUNTER', 'INTERNAL_MARGIN', 'OTHER'].map((item) => ({ value: item, label: statusLabel(item) }))} />
                      </div>
                      <TextAreaField name="notes" label="Quotation notes" rows={2} defaultValue={current.notes ?? ''} />
                      <TextAreaField name="negotiationNote" label="Negotiation note" rows={2} placeholder="What prompted this revision?" />
                      <SubmitButton>Create revision draft</SubmitButton>
                    </ActionForm>
                  </details>
                ) : null}
              </>
            ) : null}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Version history</h2>
              <p className="mt-1 text-xs text-faint">Every submitted, negotiated, accepted, rejected or superseded version.</p>
            </div>
            <ul className="divide-y divide-line/70">
              {quotation.versions.map((version) => (
                <li key={version.id} className="px-5 py-3.5 sm:px-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">v{version.versionNo}</span>
                      <span className="gmms-chip">{statusLabel(version.status)}</span>
                      {version.versionNo === quotation.currentVersionNo ? <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">Current</span> : null}
                      {version.approvedAt ? <span className="text-[10px] font-semibold uppercase tracking-wide text-green">Approved internally</span> : null}
                    </div>
                    <span className="text-xs tabular-nums text-muted">{formatAmount(version.unitPrice)} {version.currency ?? ''} × {version.quantity?.toString() ?? '—'}</span>
                  </div>
                  <p className="mt-1 text-xs text-faint">
                    Valid until {formatDate(version.validityDate, timezone)}
                    {version.incoterms ? ' · ' + version.incoterms : ''}
                    {version.sourceCostingVersion ? ' · from costing v' + version.sourceCostingVersion.versionNo : ''}
                    {version.submittedAt ? ' · submitted ' + formatDateTime(version.submittedAt, timezone) : ''}
                  </p>
                  {version.notes ? <p className="mt-1 text-xs text-muted">{version.notes}</p> : null}
                  {version.buyerResponse ? <p className="mt-1 text-xs text-muted">Buyer: {version.buyerResponse}</p> : null}
                </li>
              ))}
            </ul>
          </section>

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="QUOTATION"
            targetId={quotation.id}
            canRead={canReadDocs}
            canUpload={canUploadDocs}
            canUploadVersion={canUploadDocs}
            timezone={timezone}
            heading="Quotation documents"
          />
        </div>

        <aside className="space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Inquiry & buyer</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Inquiry</dt>
                <dd className="text-right font-medium text-ink">
                  <Link href={base + '/inquiries/' + quotation.inquiry.id} className="underline-offset-4 hover:underline">{quotation.inquiry.reference}</Link>
                </dd>
              </div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Buyer</dt><dd className="text-right font-medium text-ink">{quotation.buyer.name} ({quotation.buyer.code})</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Style</dt><dd className="text-right font-medium text-ink">{quotation.inquiry.styleNo}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Category</dt><dd className="text-right font-medium text-ink">{quotation.inquiry.category?.name ?? 'General'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Inquiry status</dt><dd className="text-right font-medium text-ink">{statusLabel(quotation.inquiry.status)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Buyer payment terms</dt><dd className="text-right font-medium text-ink">{quotation.buyer.paymentTerms ?? '—'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Buyer incoterms</dt><dd className="text-right font-medium text-ink">{quotation.buyer.incoterms ?? '—'}</dd></div>
            </dl>
            <Link href={base + '/inquiries/' + quotation.inquiry.id} className="mt-4 inline-flex text-xs font-semibold text-ink underline-offset-4 hover:underline">Open inquiry →</Link>
          </section>

          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Negotiation history</h2>
            <p className="mt-1 text-xs text-faint">Buyer feedback, counter-offers and outcomes.</p>
            {quotation.negotiations.length === 0 ? (
              <p className="mt-4 text-sm text-muted">No negotiation entries yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {quotation.negotiations.map((entry) => (
                  <li key={entry.id} className="rounded-md border border-line p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{entry.stage ?? 'Negotiation'}{entry.outcome ? ' · ' + statusLabel(entry.outcome) : ''}</span>
                      <span className="text-faint">{formatDateTime(entry.occurredAt, timezone)}</span>
                    </div>
                    <p className="mt-1 text-muted">
                      {entry.versionNo ? 'v' + entry.versionNo : ''}
                      {entry.buyerTargetPrice ? ' · buyer target ' + formatAmount(entry.buyerTargetPrice) : ''}
                      {entry.quotedPrice ? ' · quoted ' + formatAmount(entry.quotedPrice) : ''}
                      {entry.proposedPrice ? ' · proposed ' + formatAmount(entry.proposedPrice) : ''}
                    </p>
                    {entry.notes ? <p className="mt-1 whitespace-pre-line text-ink2">{entry.notes}</p> : null}
                  </li>
                ))}
              </ul>
            )}
            {open && canUpdate ? (
              <details className="mt-5" open={quotation.negotiations.length === 0}>
                <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Record negotiation entry</summary>
                <ActionForm action={recordNegotiationAction.bind(null, workspaceId, quotation.id)} className="mt-3 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField name="buyerTargetPrice" label="Buyer target price" type="number" step="0.0001" min="0" />
                    <TextField name="proposedPrice" label="Proposed price" type="number" step="0.0001" min="0" />
                    <SelectField name="stage" label="Stage" defaultValue="BUYER_FEEDBACK" options={['BUYER_FEEDBACK', 'COUNTER_OFFER', 'FINAL_ROUND', 'OTHER'].map((item) => ({ value: item, label: statusLabel(item) }))} />
                    <SelectField name="outcome" label="Outcome" defaultValue="OPEN" options={['OPEN', 'PENDING', 'AGREED', 'DECLINED', 'REVISED'].map((item) => ({ value: item, label: statusLabel(item) }))} />
                  </div>
                  <TextAreaField name="notes" label="Notes" rows={2} />
                  <SubmitButton className="gmms-button-secondary gmms-button-small">Record negotiation</SubmitButton>
                </ActionForm>
              </details>
            ) : null}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Timeline & audit</h2>
              <p className="mt-1 text-xs text-faint">Quotation and inquiry events.</p>
            </div>
            <TimelineList events={quotation.timeline} timezone={timezone} memberNames={memberNames} />
          </section>
        </aside>
      </div>
    </div>
  );
}

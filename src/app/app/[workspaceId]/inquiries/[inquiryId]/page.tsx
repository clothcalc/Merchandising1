import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, canBuyingHouse, statusLabel, isoDateInput } from '@/lib/workflow/page-access';
import { getInquiry } from '@/lib/workflow/inquiries';
import { listBuyerOptions, listFactoryOptions, listCostingTemplates } from '@/lib/workflow/catalog';
import { compareFactoryQuotations } from '@/lib/workflow/factory-quotations';
import { getWorkspaceMemberNameMap } from '@/lib/workflow/shared';
import { formatAmount } from '@/lib/workflow/shared';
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
  cancelRfqAction,
  createCostingSheetAction,
  createFactoryQuotationAction,
  createQuotationAction,
  createRfqAction,
  reviseFactoryQuotationAction,
  transitionInquiryAction
} from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Inquiry' };

const MANUAL_NEXT: Record<string, string[]> = {
  NEW: ['UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'ON_HOLD', 'REJECTED'],
  UNDER_REVIEW: ['COSTING_IN_PROGRESS', 'ON_HOLD', 'REJECTED'],
  COSTING_IN_PROGRESS: ['ON_HOLD', 'REJECTED'],
  QUOTATION_SUBMITTED: ['ON_HOLD'],
  NEGOTIATION: ['ON_HOLD'],
  ON_HOLD: ['UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'REJECTED']
};

const EDITABLE_STATUSES = ['NEW', 'UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'ON_HOLD'];

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="gmms-label">{label}</dt>
      <dd className="mt-1 break-words text-sm text-ink">{value}</dd>
    </div>
  );
}

export default async function InquiryDetailPage({ params }: { params: Promise<{ workspaceId: string; inquiryId: string }> }) {
  const { workspaceId, inquiryId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'inquiry.read', 'module.inquiry')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let inquiry: Awaited<ReturnType<typeof getInquiry>>;
  try {
    inquiry = await getInquiry(session.userId, workspaceId, inquiryId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const buyingHouse = canBuyingHouse(access);
  const memberNames = await getWorkspaceMemberNameMap(workspaceId);
  const canExport = canWorkflowPage(access, 'inquiry.export', 'module.inquiry', 'read');
  const canTransition = canWorkflowPage(access, 'inquiry.update', 'module.inquiry', 'write');
  const canEdit = canTransition && EDITABLE_STATUSES.includes(inquiry.status);
  const canReject = access.permissions.has('inquiry.reject');
  const nextStatuses = (MANUAL_NEXT[inquiry.status] ?? []).filter((item) => item !== 'REJECTED' || canReject);

  const canCostingRead = canWorkflowPage(access, 'costing.read', 'module.costing');
  const canCostingCreate = canWorkflowPage(access, 'costing.create', 'module.costing', 'write');
  const templates = canCostingCreate ? await listCostingTemplates(session.userId, workspaceId) : [];

  const canQuotationRead = canWorkflowPage(access, 'quotation.read', 'module.quotation');
  const canQuotationCreate = canWorkflowPage(access, 'quotation.create', 'module.quotation', 'write');
  const approvedVersions = canQuotationCreate
    ? inquiry.costingSheets.flatMap((sheet) =>
        sheet.versions
          .filter((version) => version.status === 'APPROVED')
          .map((version) => ({
            id: version.id,
            label: sheet.title + ' · v' + version.versionNo + ' · FOB ' + formatAmount(version.finalFob) + ' ' + version.currency
          }))
      )
    : [];
  const inquiryClosed = inquiry.status === 'CONFIRMED' || inquiry.status === 'REJECTED';
  const existingQuotation = inquiry.quotations[0] ?? null;

  const canRfqRead = buyingHouse && canWorkflowPage(access, 'rfq.read', 'module.inquiry');
  const canRfqCreate = buyingHouse && !inquiryClosed && canWorkflowPage(access, 'rfq.create', 'module.inquiry', 'write');
  const canRfqCancel = buyingHouse && canWorkflowPage(access, 'rfq.cancel', 'module.inquiry', 'write');
  const factories = canRfqCreate || (buyingHouse && canWorkflowPage(access, 'factory_quotation.create', 'module.quotation', 'write'))
    ? await listFactoryOptions(session.userId, workspaceId)
    : [];
  const canFactoryQuotationRead = buyingHouse && canWorkflowPage(access, 'factory_quotation.read', 'module.quotation');
  const canFactoryQuotationCreate =
    buyingHouse && !inquiryClosed && canWorkflowPage(access, 'factory_quotation.create', 'module.quotation', 'write');
  const canFactoryQuotationUpdate =
    buyingHouse && !inquiryClosed && canWorkflowPage(access, 'factory_quotation.update', 'module.quotation', 'write');
  const comparison =
    canFactoryQuotationRead && buyingHouse
      ? await compareFactoryQuotations(session.userId, workspaceId, inquiry.id)
      : null;

  const colors = Array.isArray(inquiry.colorsJson) ? inquiry.colorsJson.join(', ') : null;

  return (
    <div className="space-y-7">
      <div>
        <Link href={base + '/inquiries'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to inquiries</Link>
        <div className="mt-5">
          <PageHeader
            overline={'Inquiry · ' + inquiry.buyer.name}
            title={inquiry.reference + ' · ' + inquiry.styleNo}
            description={inquiry.description}
            actions={
              <>
                {canEdit ? (
                  <Link href={base + '/inquiries/' + inquiry.id + '/edit'} className="gmms-button-secondary">Edit inquiry</Link>
                ) : null}
                {canQuotationCreate && !existingQuotation && !inquiryClosed ? (
                  <a href="#create-quotation" className="gmms-button">Create quotation</a>
                ) : null}
                {existingQuotation && canQuotationRead ? (
                  <Link href={base + '/quotations/' + existingQuotation.id} className="gmms-button">Open quotation</Link>
                ) : null}
                {canExport ? (
                  <a href={'/api/workspaces/' + workspaceId + '/exports/inquiries?search=' + encodeURIComponent(inquiry.reference)} className="gmms-button-secondary">Export</a>
                ) : null}
              </>
            }
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="gmms-chip">{statusLabel(inquiry.status)}</span>
            <span className="gmms-chip">{statusLabel(inquiry.priority)} priority</span>
            <span className="gmms-chip">Qty {inquiry.quantity.toString()} pcs</span>
            <span className="gmms-chip">Target {formatAmount(inquiry.targetFob)} {inquiry.currency}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.8fr)]">
        <div className="space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Inquiry details</h2>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label="Buyer" value={inquiry.buyer.name + ' (' + inquiry.buyer.code + ')'} />
              <Fact label="Category" value={inquiry.category?.name ?? 'General'} />
              <Fact label="Style number" value={inquiry.styleNo} />
              <Fact label="Quantity" value={inquiry.quantity.toString() + ' pcs'} />
              <Fact label="Target FOB" value={formatAmount(inquiry.targetFob) + ' ' + inquiry.currency} />
              <Fact label="Target delivery" value={formatDate(inquiry.targetDeliveryDate, timezone)} />
              <Fact label="Assigned merchandiser" value={memberNames.get(inquiry.assignedMerchandiserId) ?? inquiry.assignedMerchandiserId} />
              <Fact label="Received" value={formatDate(inquiry.receivedAt, timezone)} />
              <Fact label="Quotation deadline" value={formatDate(inquiry.quotationDeadline, timezone)} />
              <Fact label="Fabric composition" value={inquiry.fabricComposition ?? '—'} />
              <Fact label="Fabric construction" value={inquiry.fabricConstruction ?? '—'} />
              <Fact label="GSM" value={inquiry.gsm ? inquiry.gsm.toString() : '—'} />
              <Fact label="Colors" value={colors ?? '—'} />
              <Fact label="Size range" value={inquiry.sizeRange ?? '—'} />
              <Fact label="Created" value={formatDateTime(inquiry.createdAt, timezone)} />
            </dl>
            {inquiry.sampleRequirements ? (
              <div className="mt-5 border-t border-line pt-4">
                <p className="gmms-label">Sample requirements</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-6 text-ink2">{inquiry.sampleRequirements}</p>
              </div>
            ) : null}
            {inquiry.buyerInstructions ? (
              <div className="mt-4 border-t border-line pt-4">
                <p className="gmms-label">Buyer instructions</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-6 text-ink2">{inquiry.buyerInstructions}</p>
              </div>
            ) : null}
          </section>

          {canCostingRead ? (
            <section className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Costing sheets</h2>
                  <p className="mt-1 text-xs text-faint">Each sheet keeps every costing version and approval decision.</p>
                </div>
              </div>
              <div className="space-y-5 p-5 sm:p-6">
                {inquiry.costingSheets.length === 0 ? (
                  <p className="text-sm text-muted">No costing sheet has been created for this inquiry.</p>
                ) : (
                  <ul className="space-y-3">
                    {inquiry.costingSheets.map((sheet) => (
                      <li key={sheet.id} className="rounded-md border border-line p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Link href={base + '/costing/' + sheet.id} className="text-sm font-semibold text-ink underline-offset-4 hover:underline">{sheet.title}</Link>
                          <span className="text-xs text-faint">{sheet.template?.name ?? 'Copied lines'}</span>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {sheet.versions.map((version) => (
                            <span key={version.id} className="gmms-chip">
                              v{version.versionNo} · {statusLabel(version.status)} · {formatAmount(version.finalFob)} {version.currency}
                            </span>
                          ))}
                        </div>
                        <div className="mt-3">
                          <Link href={base + '/costing/' + sheet.id} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open costing sheet</Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {canCostingCreate && !inquiryClosed ? (
                  <div className="rounded-md border border-line bg-surface2/40 p-4">
                    <ActionForm action={createCostingSheetAction.bind(null, workspaceId, inquiry.id)} className="space-y-3">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <SelectField
                          name="templateId"
                          label="Costing template"
                          placeholder="Auto-select for category"
                          options={templates.map((template) => ({ value: template.id, label: template.name + (template.category ? ' · ' + template.category.name : '') }))}
                        />
                        <TextField name="title" label="Sheet title" placeholder={inquiry.styleNo + ' costing'} />
                      </div>
                      <SubmitButton>Create costing sheet</SubmitButton>
                    </ActionForm>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {canQuotationRead ? (
            <section className="gmms-card overflow-hidden">
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <h2 className="font-display text-xl tracking-tight text-ink">Quotations</h2>
                <p className="mt-1 text-xs text-faint">One buyer quotation per inquiry; later changes create versions.</p>
              </div>
              <div className="space-y-4 p-5 sm:p-6">
                {inquiry.quotations.length === 0 ? (
                  <p className="text-sm text-muted">No buyer quotation has been created yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {inquiry.quotations.map((quotation) => {
                      const current = quotation.versions.find((version) => version.versionNo === quotation.currentVersionNo) ?? quotation.versions[0];
                      return (
                        <li key={quotation.id} className="rounded-md border border-line p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Link href={base + '/quotations/' + quotation.id} className="text-sm font-semibold text-ink underline-offset-4 hover:underline">{quotation.reference}</Link>
                            <span className="gmms-chip">{current ? statusLabel(current.status) : 'No version'}</span>
                          </div>
                          {current ? (
                            <p className="mt-2 text-xs text-muted">
                              Current v{current.versionNo} · {formatAmount(current.unitPrice)} {current.currency} · valid until {formatDate(current.validityDate, timezone)}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {canQuotationCreate && !existingQuotation && !inquiryClosed ? (
                  <div id="create-quotation" className="rounded-md border border-line bg-surface2/40 p-4">
                    <h3 className="text-sm font-semibold text-ink">Create buyer quotation</h3>
                    {approvedVersions.length === 0 ? (
                      <p className="mt-2 text-xs leading-5 text-muted">Approve a costing version for this inquiry before creating the quotation.</p>
                    ) : (
                      <ActionForm action={createQuotationAction.bind(null, workspaceId)} className="mt-3 space-y-4">
                        <input type="hidden" name="inquiryId" value={inquiry.id} />
                        <div className="grid gap-4 sm:grid-cols-2">
                          <SelectField name="costingVersionId" label="Approved costing version" required placeholder="Select approved version" options={approvedVersions.map((version) => ({ value: version.id, label: version.label }))} />
                          <TextField name="validityDate" label="Validity date" type="date" required />
                          <TextField name="incoterms" label="Incoterms" defaultValue={inquiry.buyer.code ? '' : ''} placeholder="FOB" />
                        </div>
                        <TextAreaField name="notes" label="Quotation notes" rows={2} />
                        <SubmitButton>Create quotation</SubmitButton>
                      </ActionForm>
                    )}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {buyingHouse && (canRfqRead || canFactoryQuotationRead) ? (
            <section className="gmms-card overflow-hidden">
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <h2 className="font-display text-xl tracking-tight text-ink">Factory sourcing</h2>
                <p className="mt-1 text-xs text-faint">Buying-house sourcing: RFQs, factory quotations and comparison. Never shown in factory workspaces.</p>
              </div>
              <div className="space-y-6 p-5 sm:p-6">
                {canRfqRead ? (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">RFQs</h3>
                    {inquiry.rfqs.length === 0 ? (
                      <p className="mt-2 text-sm text-muted">No RFQs sent for this inquiry.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-line/70 rounded-md border border-line">
                        {inquiry.rfqs.map((rfq) => (
                          <li key={rfq.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                            <div>
                              <span className="font-semibold text-ink">{rfq.reference}</span>
                              <span className="text-muted"> · {rfq.factory.name}</span>
                              <span className="ml-2 gmms-chip">{statusLabel(rfq.status)}</span>
                              <p className="mt-1 text-xs text-faint">
                                {rfq.sentAt ? 'Sent ' + formatDate(rfq.sentAt, timezone) : 'Draft'}
                                {rfq.dueAt ? ' · due ' + formatDate(rfq.dueAt, timezone) : ''}
                              </p>
                            </div>
                            {canRfqCancel && rfq.status === 'SENT' ? (
                              <InlineActionForm action={cancelRfqAction.bind(null, workspaceId, rfq.id)} label="Cancel RFQ" confirmMessage="Cancel this RFQ?" />
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                    {canRfqCreate ? (
                      <ActionForm action={createRfqAction.bind(null, workspaceId, inquiry.id)} className="mt-4 space-y-3 rounded-md border border-line bg-surface2/40 p-4">
                        <div className="grid gap-4 sm:grid-cols-3">
                          <SelectField name="factoryId" label="Factory" required placeholder="Select factory" options={factories.map((factory) => ({ value: factory.id, label: factory.name + ' (' + factory.code + ')' }))} />
                          <TextField name="dueAt" label="Response due" type="date" />
                          <TextField name="notes" label="Notes" />
                        </div>
                        <SubmitButton className="gmms-button-secondary">Send RFQ</SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                ) : null}

                {canFactoryQuotationRead ? (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">Factory quotations</h3>
                    {inquiry.factoryQuotations.length === 0 ? (
                      <p className="mt-2 text-sm text-muted">No factory quotations received yet.</p>
                    ) : (
                      <ul className="mt-3 space-y-3">
                        {inquiry.factoryQuotations.map((quotation) => {
                          const current = quotation.versions[0];
                          return (
                            <li key={quotation.id} className="rounded-md border border-line p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold text-ink">{quotation.reference} · {quotation.factory.name}</p>
                                  <p className="mt-1 text-xs text-muted">
                                    {current
                                      ? 'v' + current.versionNo + ' · FOB ' + formatAmount(current.fobPrice) + ' ' + current.currency +
                                        (current.leadTimeDays !== null ? ' · ' + current.leadTimeDays + ' days' : '') +
                                        (current.moq !== null ? ' · MOQ ' + formatAmount(current.moq) : '') +
                                        (current.validUntil ? ' · valid until ' + formatDate(current.validUntil, timezone) : '')
                                      : 'No version'}
                                  </p>
                                </div>
                                <span className="gmms-chip">{current ? statusLabel(current.status) : '—'}</span>
                              </div>
                              {current?.capacityNotes ? <p className="mt-2 text-xs text-muted">{current.capacityNotes}</p> : null}
                              {canFactoryQuotationUpdate && current ? (
                                <details className="mt-3">
                                  <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Revise factory quotation</summary>
                                  <ActionForm action={reviseFactoryQuotationAction.bind(null, workspaceId, quotation.id)} className="mt-3 space-y-3">
                                    <div className="grid gap-3 sm:grid-cols-3">
                                      <TextField name="fobPrice" label="Factory FOB" type="number" step="0.0001" min="0" required defaultValue={current.fobPrice.toString()} />
                                      <TextField name="currency" label="Currency" defaultValue={current.currency} maxLength={3} />
                                      <TextField name="moq" label="MOQ" type="number" step="1" min="0" defaultValue={current.moq?.toString() ?? ''} />
                                      <TextField name="leadTimeDays" label="Lead time (days)" type="number" step="1" min="0" defaultValue={current.leadTimeDays ?? ''} />
                                      <TextField name="validUntil" label="Valid until" type="date" defaultValue={isoDateInput(current.validUntil)} />
                                      <TextField name="notes" label="Notes" defaultValue={current.notes ?? ''} />
                                    </div>
                                    <TextAreaField name="capacityNotes" label="Capacity notes" rows={2} defaultValue={current.capacityNotes ?? ''} />
                                    <SubmitButton className="gmms-button-secondary gmms-button-small">Save revision</SubmitButton>
                                  </ActionForm>
                                </details>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {canFactoryQuotationCreate ? (
                      <ActionForm action={createFactoryQuotationAction.bind(null, workspaceId, inquiry.id)} className="mt-4 space-y-3 rounded-md border border-line bg-surface2/40 p-4">
                        <div className="grid gap-4 sm:grid-cols-3">
                          <SelectField name="factoryId" label="Factory" required placeholder="Select factory" options={factories.map((factory) => ({ value: factory.id, label: factory.name + ' (' + factory.code + ')' }))} />
                          <SelectField name="rfqId" label="RFQ (optional)" placeholder="No linked RFQ" options={inquiry.rfqs.filter((rfq) => rfq.status !== 'CANCELLED').map((rfq) => ({ value: rfq.id, label: rfq.reference + ' · ' + rfq.factory.name }))} />
                          <TextField name="fobPrice" label="Factory FOB" type="number" step="0.0001" min="0" required />
                          <TextField name="currency" label="Currency" defaultValue={inquiry.currency} maxLength={3} />
                          <TextField name="moq" label="MOQ" type="number" step="1" min="0" />
                          <TextField name="leadTimeDays" label="Lead time (days)" type="number" step="1" min="0" />
                          <TextField name="validUntil" label="Valid until" type="date" />
                        </div>
                        <TextAreaField name="capacityNotes" label="Capacity notes" rows={2} />
                        <TextAreaField name="notes" label="Notes" rows={2} />
                        <SubmitButton className="gmms-button-secondary">Record factory quotation</SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                ) : null}

                {comparison && comparison.entries.length > 0 ? (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">Factory comparison</h3>
                    <p className="mt-1 text-xs text-faint">Indicative comparison only; no quotation is overwritten.</p>
                    <div className="mt-3 overflow-x-auto rounded-md border border-line">
                      <table className="w-full min-w-[720px] text-left text-sm">
                        <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Factory</th>
                            <th className="px-3 py-2 font-semibold">FOB</th>
                            <th className="px-3 py-2 font-semibold">Lead time</th>
                            <th className="px-3 py-2 font-semibold">MOQ</th>
                            <th className="px-3 py-2 font-semibold">Audit / compliance</th>
                            <th className="px-3 py-2 font-semibold">Flags</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/70">
                          {comparison.entries.map((entry) => (
                            <tr key={entry.versionId}>
                              <td className="px-3 py-2">
                                <p className="font-semibold text-ink">{entry.factory.name}</p>
                                <p className="text-xs text-faint">{entry.reference} · v{entry.versionNo}</p>
                              </td>
                              <td className="px-3 py-2 tabular-nums">{formatAmount(entry.fobPrice)} {entry.currency}{!entry.priceDifferenceFromLowest.isZero() ? <span className="block text-xs text-faint">+{formatAmount(entry.priceDifferenceFromLowest)} vs lowest</span> : null}</td>
                              <td className="px-3 py-2">{entry.leadTimeDays !== null ? entry.leadTimeDays + ' days' : '—'}</td>
                              <td className="px-3 py-2">{entry.moq !== null ? formatAmount(entry.moq) : '—'}</td>
                              <td className="px-3 py-2 text-xs text-muted">{(entry.factory.auditStatus ?? '—') + ' / ' + (entry.factory.complianceStatus ?? '—')}</td>
                              <td className="px-3 py-2 text-xs">
                                {entry.isLowestPrice ? <span className="gmms-chip mr-1">Lowest price</span> : null}
                                {entry.isFastest ? <span className="gmms-chip">Fastest</span> : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="INQUIRY"
            targetId={inquiry.id}
            canRead={canWorkflowPage(access, 'document.read', 'module.inquiry')}
            canUpload={!inquiryClosed && canWorkflowPage(access, 'document.upload', 'module.inquiry', 'write')}
            canUploadVersion={canWorkflowPage(access, 'document.upload', 'module.inquiry', 'write')}
            timezone={timezone}
          />
        </div>

        <aside className="space-y-6">
          {canTransition && nextStatuses.length > 0 ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Inquiry status</h2>
              <p className="mt-1 text-xs text-faint">Current: {statusLabel(inquiry.status)}. Quotation and confirmation statuses are driven by the quotation workflow.</p>
              <ActionForm action={transitionInquiryAction.bind(null, workspaceId, inquiry.id)} name="inquiryTransition" className="mt-4 space-y-3">
                <input type="hidden" name="workspaceId" value={workspaceId} />
                <input type="hidden" name="inquiryId" value={inquiry.id} />
                <SelectField name="status" label="Move to" required options={nextStatuses.map((item) => ({ value: item, label: statusLabel(item) }))} />
                <TextAreaField name="note" label="Note" rows={2} />
                <SubmitButton className="gmms-button-secondary">Update status</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Timeline & audit</h2>
              <p className="mt-1 text-xs text-faint">Every status, costing, quotation, sourcing and order event.</p>
            </div>
            <TimelineList events={inquiry.timeline} timezone={timezone} memberNames={memberNames} />
          </section>
        </aside>
      </div>
    </div>
  );
}

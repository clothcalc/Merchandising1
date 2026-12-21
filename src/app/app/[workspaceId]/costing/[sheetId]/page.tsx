import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { getCostingSheet } from '@/lib/workflow/costing';
import { formatAmount } from '@/lib/workflow/shared';
import { formatDate, formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { CheckboxField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import {
  approveCostingVersionAction,
  createCostingRevisionAction,
  rejectCostingVersionAction,
  submitCostingVersionAction,
  updateCostingDraftAction
} from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Costing sheet' };

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="gmms-label">{label}</dt>
      <dd className="mt-1 break-words text-sm text-ink">{value}</dd>
    </div>
  );
}

export default async function CostingSheetPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string; sheetId: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { workspaceId, sheetId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'costing.read', 'module.costing')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let sheet: Awaited<ReturnType<typeof getCostingSheet>>;
  try {
    sheet = await getCostingSheet(session.userId, workspaceId, sheetId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const current = sheet.versions.find((version) => version.versionNo === sheet.currentVersionNo) ?? sheet.versions[0];
  const selected = (query.v && sheet.versions.find((version) => version.id === query.v)) || current;
  if (!selected) notFound();

  const canUpdate = canWorkflowPage(access, 'costing.update', 'module.costing', 'write');
  const canSubmit = canWorkflowPage(access, 'costing.submit', 'module.costing', 'write');
  const canApprove = canWorkflowPage(access, 'costing.approve', 'module.costing', 'write');
  const canReject = canWorkflowPage(access, 'costing.reject', 'module.costing', 'write');
  const canExport = canWorkflowPage(access, 'costing.export', 'module.costing', 'read');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.costing');
  const canUploadDocs = canWorkflowPage(access, 'document.upload', 'module.costing', 'write');
  const latest = sheet.versions[0];
  const canCreateRevision = canUpdate && latest && latest.status !== 'DRAFT' && latest.status !== 'INTERNAL_REVIEW';
  const editable = selected.status === 'DRAFT' && canUpdate;
  const exportQuery = '?sheetId=' + sheet.id + '&versionId=' + selected.id;
  const editRows = editable
    ? [
        ...selected.lines.map((line) => ({
          category: line.category,
          label: line.label,
          consumption: line.consumption?.toString() ?? '',
          unit: line.unit ?? '',
          unitCost: line.unitCost?.toString() ?? '',
          isIncluded: line.isIncluded,
          notes: line.notes ?? ''
        })),
        { category: '', label: '', consumption: '', unit: '', unitCost: '', isIncluded: false, notes: '' }
      ]
    : [];

  return (
    <div className="space-y-7">
      <div>
        <Link href={base + '/costing'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to costing</Link>
        <div className="mt-5">
          <PageHeader
            overline={'Costing sheet · ' + sheet.inquiry.reference}
            title={sheet.title ?? sheet.inquiry.styleNo + ' costing'}
            description={sheet.inquiry.description}
            actions={
              <>
                {canExport ? (
                  <>
                    <a href={'/api/workspaces/' + workspaceId + '/exports/costings' + exportQuery + '&format=csv'} className="gmms-button-secondary">CSV</a>
                    <a href={'/api/workspaces/' + workspaceId + '/exports/costings' + exportQuery + '&format=xlsx'} className="gmms-button-secondary">Excel</a>
                    <a href={'/api/workspaces/' + workspaceId + '/exports/costings' + exportQuery + '&format=pdf'} className="gmms-button">PDF</a>
                  </>
                ) : null}
              </>
            }
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {selected.status === 'DRAFT' ? <span className="gmms-chip">v{selected.versionNo} · {statusLabel(selected.status)}</span> : null}
            <span className="gmms-chip">{sheet.inquiry.buyer.name} ({sheet.inquiry.buyer.code})</span>
            <span className="gmms-chip">{sheet.inquiry.category?.name ?? 'General'}</span>
            <span className="gmms-chip">Template: {sheet.template?.name ?? 'Copied lines'}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]">
        <div className="space-y-6">
          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Version history</h2>
              <p className="mt-1 text-xs text-faint">Approved versions are immutable; revisions start as a new draft copy.</p>
            </div>
            <ul className="divide-y divide-line/70">
              {sheet.versions.map((version) => {
                const active = version.id === selected.id;
                return (
                  <li key={version.id} className={active ? 'bg-surface2/60 px-5 py-3.5 sm:px-6' : 'px-5 py-3.5 sm:px-6'}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={base + '/costing/' + sheet.id + '?v=' + version.id} className="text-sm font-semibold text-ink underline-offset-4 hover:underline">v{version.versionNo}</Link>
                        <span className="gmms-chip">{statusLabel(version.status)}</span>
                        {version.id === current?.id ? <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">Current</span> : null}
                      </div>
                      <span className="text-xs tabular-nums text-muted">{formatAmount(version.finalFob)} {version.currency}</span>
                    </div>
                    <p className="mt-1 text-xs text-faint">
                      {version.submittedAt ? 'Submitted ' + formatDateTime(version.submittedAt, timezone) : 'Draft'}
                      {version.approvedAt ? ' · approved ' + formatDateTime(version.approvedAt, timezone) : ''}
                      {version.rejectedAt ? ' · rejected ' + formatDateTime(version.rejectedAt, timezone) : ''}
                    </p>
                  </li>
                );
              })}
            </ul>
            {canCreateRevision ? (
              <div className="border-t border-line px-5 py-4 sm:px-6">
                <InlineActionForm action={createCostingRevisionAction.bind(null, workspaceId, sheet.id)} label="Create revision draft" pendingText="Creating…" />
                <p className="mt-2 text-xs text-faint">Copies the latest version (v{latest?.versionNo}) into a new editable draft.</p>
              </div>
            ) : null}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Version v{selected.versionNo} cost sheet</h2>
                <p className="mt-1 text-xs text-faint">
                  {selected.remarks ? selected.remarks : 'Cost lines are calculated server-side; final FOB applies margin and service charge.'}
                </p>
              </div>
              <span className="gmms-chip">{statusLabel(selected.status)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">Category</th>
                    <th className="px-3 py-2.5 font-semibold">Label</th>
                    <th className="px-3 py-2.5 font-semibold">Consumption</th>
                    <th className="px-3 py-2.5 font-semibold">Unit</th>
                    <th className="px-3 py-2.5 font-semibold">Unit cost</th>
                    <th className="px-3 py-2.5 font-semibold">Amount</th>
                    <th className="px-3 py-2.5 font-semibold">Included</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {selected.lines.map((line) => (
                    <tr key={line.id} className={line.isIncluded ? '' : 'text-faint'}>
                      <td className="px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted">{line.category}</td>
                      <td className="px-3 py-2.5 text-ink2">
                        {line.label}
                        {line.notes ? <p className="mt-0.5 text-xs text-faint">{line.notes}</p> : null}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-ink2">{formatAmount(line.consumption)}</td>
                      <td className="px-3 py-2.5 text-ink2">{line.unit ?? '—'}</td>
                      <td className="px-3 py-2.5 tabular-nums text-ink2">{formatAmount(line.unitCost)}</td>
                      <td className="px-3 py-2.5 tabular-nums font-medium text-ink">{formatAmount(line.amount)}</td>
                      <td className="px-3 py-2.5 text-xs">{line.isIncluded ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="grid gap-4 border-t border-line px-5 py-5 sm:grid-cols-3 sm:px-6">
              <Fact label="Currency" value={selected.currency} />
              <Fact label="Quantity" value={selected.quantity?.toString() ?? '—'} />
              <Fact label="Buyer target price" value={formatAmount(selected.buyerTargetPrice)} />
              <Fact label="Factory target price" value={formatAmount(selected.factoryTargetPrice)} />
              <Fact label="Subtotal" value={formatAmount(selected.subtotal)} />
              <Fact label="Service charge" value={formatAmount(selected.serviceCharge)} />
              <Fact label="Profit margin %" value={formatAmount(selected.profitMarginPercent)} />
              <Fact label="Commission %" value={formatAmount(selected.commissionPercent)} />
              <Fact label="Final FOB" value={formatAmount(selected.finalFob) + ' ' + selected.currency} />
              {selected.decisionNote ? <Fact label="Decision note" value={selected.decisionNote} /> : null}
              {selected.approvedAt ? <Fact label="Approved" value={formatDateTime(selected.approvedAt, timezone)} /> : null}
            </dl>

            <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4 sm:px-6">
              {selected.status === 'DRAFT' && canSubmit ? (
                <InlineActionForm action={submitCostingVersionAction.bind(null, workspaceId, selected.id)} label="Submit for review" pendingText="Submitting…" />
              ) : null}
              {selected.status === 'INTERNAL_REVIEW' && canApprove ? (
                <InlineActionForm action={approveCostingVersionAction.bind(null, workspaceId, selected.id)} label="Approve version" pendingText="Approving…" className="gmms-button" confirmMessage={'Approve costing v' + selected.versionNo + '?'} />
              ) : null}
            </div>
            {selected.status === 'INTERNAL_REVIEW' && canReject ? (
              <div className="border-t border-line px-5 py-4 sm:px-6">
                <ActionForm action={rejectCostingVersionAction.bind(null, workspaceId, selected.id)} className="space-y-3">
                  <TextAreaField name="reason" label="Rejection reason" rows={2} placeholder="Explain what must change before approval" />
                  <SubmitButton className="gmms-button-secondary gmms-button-small">Reject version</SubmitButton>
                </ActionForm>
              </div>
            ) : null}

            {editable ? (
              <details className="border-t border-line px-5 py-4 sm:px-6" open>
                <summary className="cursor-pointer text-sm font-semibold text-ink">Edit draft cost lines and pricing</summary>
                <ActionForm action={updateCostingDraftAction.bind(null, workspaceId, sheet.id, selected.id)} className="mt-4 space-y-5">
                  <input type="hidden" name="lineCount" value={editRows.length} />
                  <div className="grid gap-4 sm:grid-cols-4">
                    <TextField name="currency" label="Currency" required defaultValue={selected.currency} maxLength={3} />
                    <TextField name="quantity" label="Quantity" type="number" step="1" min="1" defaultValue={selected.quantity?.toString() ?? ''} />
                    <TextField name="buyerTargetPrice" label="Buyer target price" type="number" step="0.0001" min="0" defaultValue={selected.buyerTargetPrice?.toString() ?? ''} />
                    <TextField name="factoryTargetPrice" label="Factory target price" type="number" step="0.0001" min="0" defaultValue={selected.factoryTargetPrice?.toString() ?? ''} />
                    <TextField name="profitMarginPercent" label="Profit margin %" type="number" step="0.001" min="0" max="1000" defaultValue={selected.profitMarginPercent?.toString() ?? '0'} />
                    <TextField name="commissionPercent" label="Commission %" type="number" step="0.001" min="0" max="100" defaultValue={selected.commissionPercent?.toString() ?? '0'} />
                    <TextField name="serviceCharge" label="Service charge (per unit)" type="number" step="0.0001" min="0" defaultValue={selected.serviceCharge?.toString() ?? '0'} />
                  </div>
                  <TextAreaField name="remarks" label="Remarks" rows={2} defaultValue={selected.remarks ?? ''} />

                  <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">Cost lines</p>
                    {editRows.map((row, index) => (
                      <div key={index} className="rounded-md border border-line bg-surface2/40 p-3">
                        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                          <TextField name={'lineCategory_' + index} label="Category" defaultValue={row.category} placeholder="MATERIAL" />
                          <TextField name={'lineLabel_' + index} label="Label" defaultValue={row.label} placeholder="Fabric" />
                          <TextField name={'lineConsumption_' + index} label="Consumption" type="number" step="0.0001" min="0" defaultValue={row.consumption} />
                          <TextField name={'lineUnit_' + index} label="Unit" defaultValue={row.unit} placeholder="kg" />
                          <TextField name={'lineUnitCost_' + index} label="Unit cost" type="number" step="0.0001" min="0" defaultValue={row.unitCost} />
                          <div className="flex items-end pb-1">
                            <CheckboxField name={'lineIncluded_' + index} label="Included" defaultChecked={row.isIncluded} />
                          </div>
                        </div>
                        <div className="mt-3">
                          <TextField name={'lineNotes_' + index} label="Line notes" defaultValue={row.notes} />
                        </div>
                      </div>
                    ))}
                    <p className="text-xs text-faint">Blank rows are ignored. Included lines require both consumption and unit cost.</p>
                  </div>
                  <SubmitButton>Save draft</SubmitButton>
                </ActionForm>
              </details>
            ) : null}
          </section>

          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="COSTING_VERSION"
            targetId={selected.id}
            canRead={canReadDocs}
            canUpload={canUploadDocs}
            canUploadVersion={canUploadDocs}
            timezone={timezone}
            heading={'Supporting documents · v' + selected.versionNo}
          />
        </div>

        <aside className="space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Inquiry</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Reference</dt>
                <dd className="text-right font-medium text-ink">
                  <Link href={base + '/inquiries/' + sheet.inquiry.id} className="underline-offset-4 hover:underline">{sheet.inquiry.reference}</Link>
                </dd>
              </div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Buyer</dt><dd className="text-right font-medium text-ink">{sheet.inquiry.buyer.name}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Style</dt><dd className="text-right font-medium text-ink">{sheet.inquiry.styleNo}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Category</dt><dd className="text-right font-medium text-ink">{sheet.inquiry.category?.name ?? 'General'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Inquiry quantity</dt><dd className="text-right font-medium text-ink">{sheet.inquiry.quantity.toString()} pcs</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Buyer target FOB</dt><dd className="text-right font-medium text-ink">{formatAmount(sheet.inquiry.targetFob)} {sheet.inquiry.currency}</dd></div>
            </dl>
            <Link href={base + '/inquiries/' + sheet.inquiry.id} className="mt-4 inline-flex text-xs font-semibold text-ink underline-offset-4 hover:underline">Open inquiry →</Link>
          </section>

          <section className="gmms-card p-5 text-xs leading-5 text-muted sm:p-6">
            <h2 className="font-display text-lg tracking-tight text-ink">Workflow rules</h2>
            <ul className="mt-3 list-disc space-y-2 pl-4">
              <li>Only DRAFT versions can be edited; drafts can be submitted for INTERNAL_REVIEW.</li>
              <li>Submitting requires at least one included line; totals are recalculated on the server.</li>
              <li>Approving a version supersedes the previously approved version on this sheet.</li>
              <li>A rejected or approved version is locked; create a revision draft to change it.</li>
              <li>Quotations can only be created from APPROVED costing versions.</li>
            </ul>
            {selected.status === 'APPROVED' ? (
              <p className="mt-3 rounded-md border border-green/30 bg-greenSoft px-3 py-2 text-green">Approved {formatDate(selected.approvedAt, timezone)} — available for quotation.</p>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}

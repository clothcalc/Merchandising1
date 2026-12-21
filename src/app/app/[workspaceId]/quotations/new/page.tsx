import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage } from '@/lib/workflow/page-access';
import { listCostingSheets } from '@/lib/workflow/costing';
import { listQuotations } from '@/lib/workflow/quotations';
import { formatAmount } from '@/lib/workflow/shared';
import { formatDate } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createQuotationAction } from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'New quotation' };

export default async function NewQuotationPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'quotation.create', 'module.quotation', 'write')) {
    return (
      <AccessDenied
        workspaceId={workspaceId}
        title="You cannot create quotations"
        description="Your role or the workspace subscription does not allow creating quotations."
      />
    );
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canReadCosting = canWorkflowPage(access, 'costing.read', 'module.costing');
  if (!canReadCosting) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHeader overline="Merchandising" title="New quotation" />
        <div className="gmms-card p-6 text-sm leading-6 text-muted">
          You need permission to view costing sheets before you can create a quotation from an approved costing version.
        </div>
      </div>
    );
  }
  const [sheets, quotations] = await Promise.all([
    listCostingSheets(session.userId, workspaceId),
    listQuotations(session.userId, workspaceId, { pageSize: 100 })
  ]);
  const quotedInquiryIds = new Set(quotations.items.map((quotation) => quotation.inquiry.id));
  const candidates = sheets.flatMap((sheet) =>
    sheet.versions
      .filter((version) => version.status === 'APPROVED')
      .map((version) => ({
        sheet,
        version,
        alreadyQuoted: quotedInquiryIds.has(sheet.inquiry.id)
      }))
  );

  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={base + '/quotations'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to quotations</Link>
        <div className="mt-5">
          <PageHeader
            overline="Merchandising"
            title="New quotation"
            description="Create a quotation from an approved costing version. Each inquiry has one quotation; later changes are added as versions."
          />
        </div>
      </div>

      {candidates.length === 0 ? (
        <EmptyState
          title="No approved costing versions yet"
          description="Submit and approve a costing version on an inquiry before creating its buyer quotation."
          action={<Link href={base + '/costing'} className="gmms-button">Open costing</Link>}
        />
      ) : (
        <div className="space-y-4">
          {candidates.map(({ sheet, version, alreadyQuoted }) => (
            <section key={version.id} className="gmms-card p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg tracking-tight text-ink">
                    {sheet.inquiry.reference} · {sheet.inquiry.buyer.name}
                  </h2>
                  <p className="mt-1 text-xs text-faint">
                    {sheet.inquiry.styleNo} · {sheet.title} · costing v{version.versionNo} · approved {formatDate(version.approvedAt, timezone)}
                  </p>
                </div>
                <span className="gmms-chip">Final FOB {formatAmount(version.finalFob)} {version.currency}</span>
              </div>
              {alreadyQuoted ? (
                <p className="mt-4 rounded-md border border-line bg-surface2/50 px-4 py-3 text-sm text-muted">
                  This inquiry already has a quotation. Open it from the <Link href={base + '/quotations'} className="font-semibold text-ink underline-offset-4 hover:underline">quotation list</Link> and add a new version instead.
                </p>
              ) : (
                <ActionForm action={createQuotationAction.bind(null, workspaceId)} className="mt-4 space-y-4">
                  <input type="hidden" name="inquiryId" value={sheet.inquiry.id} />
                  <input type="hidden" name="costingVersionId" value={version.id} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField name="validityDate" label="Validity date" type="date" required />
                    <TextField name="incoterms" label="Incoterms" placeholder="FOB" defaultValue="FOB" />
                  </div>
                  <TextAreaField name="notes" label="Quotation notes" rows={2} />
                  <SubmitButton>Create quotation</SubmitButton>
                </ActionForm>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

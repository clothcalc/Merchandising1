import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listCostingSheets } from '@/lib/workflow/costing';
import { formatAmount } from '@/lib/workflow/shared';
import { formatDate } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Costing' };

export default async function CostingPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'costing.read', 'module.costing')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const sheets = await listCostingSheets(session.userId, workspaceId);
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canExport = canWorkflowPage(access, 'costing.export', 'module.costing', 'read');
  const canTemplates = canWorkflowPage(access, 'costing.read', 'module.costing') && canWorkflowPage(access, 'costing.manage_template', 'module.costing', 'write');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Merchandising"
        title="Costing"
        description="Costing sheets and immutable versions built from templates, submitted for internal review and approval before quotation."
        actions={
          <>
            {canExport ? (
              <>
                <a href={'/api/workspaces/' + workspaceId + '/exports/costings?format=csv'} className="gmms-button-secondary">Export CSV</a>
                <a href={'/api/workspaces/' + workspaceId + '/exports/costings?format=xlsx'} className="gmms-button-secondary">Export Excel</a>
              </>
            ) : null}
            {canTemplates ? <Link href={base + '/costing/templates'} className="gmms-button-secondary">Costing templates</Link> : null}
            <Link href={base + '/inquiries'} className="gmms-button">Open inquiries</Link>
          </>
        }
      />

      {sheets.length === 0 ? (
        <EmptyState
          title="No costing sheets yet"
          description="Open an inquiry and create a costing sheet from a template to begin."
          action={<Link href={base + '/inquiries'} className="gmms-button">Open inquiries</Link>}
        />
      ) : (
        <section className="gmms-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-5 py-3 font-semibold">Sheet</th>
                  <th className="px-4 py-3 font-semibold">Inquiry</th>
                  <th className="px-4 py-3 font-semibold">Buyer</th>
                  <th className="px-4 py-3 font-semibold">Template</th>
                  <th className="px-4 py-3 font-semibold">Current version</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Final FOB</th>
                  <th className="px-4 py-3 font-semibold">Target delivery</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {sheets.map((sheet) => {
                  const current = sheet.versions.find((version) => version.versionNo === sheet.currentVersionNo) ?? sheet.versions[0];
                  return (
                    <tr key={sheet.id} className="transition hover:bg-surface2/40">
                      <td className="px-5 py-3 font-semibold text-ink">
                        <Link href={base + '/costing/' + sheet.id} className="underline-offset-4 hover:underline">{sheet.title ?? 'Untitled costing'}</Link>
                        <p className="mt-1 text-xs font-normal text-faint">{sheet.versions.length} version{sheet.versions.length === 1 ? '' : 's'}</p>
                      </td>
                      <td className="px-4 py-3 text-ink2">
                        <Link href={base + '/inquiries/' + sheet.inquiry.id} className="underline-offset-4 hover:underline">{sheet.inquiry.reference}</Link>
                        <p className="text-xs text-faint">{sheet.inquiry.styleNo}</p>
                      </td>
                      <td className="px-4 py-3 text-ink2">{sheet.inquiry.buyer.name}</td>
                      <td className="px-4 py-3 text-ink2">{sheet.template?.name ?? '—'}</td>
                      <td className="px-4 py-3 text-ink2">{current ? 'v' + current.versionNo : '—'}</td>
                      <td className="px-4 py-3">
                        {current ? <span className="gmms-chip">{statusLabel(current.status)}</span> : <span className="gmms-chip">No version</span>}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-ink2">
                        {current ? formatAmount(current.finalFob) + ' ' + current.currency : '—'}
                      </td>
                      <td className="px-4 py-3 text-ink2">{formatDate(sheet.inquiry.targetDeliveryDate, timezone)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

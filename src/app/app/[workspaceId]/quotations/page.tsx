import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listQuotations } from '@/lib/workflow/quotations';
import { formatAmount } from '@/lib/workflow/shared';
import { formatDate } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Quotations' };

export default async function QuotationsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ search?: string; page?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'quotation.read', 'module.quotation')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = (query.search ?? '').trim();
  const page = Math.max(1, Number(query.page ?? 1) || 1);
  const result = await listQuotations(session.userId, workspaceId, { search, page, pageSize: 25 });
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canCreate = canWorkflowPage(access, 'quotation.create', 'module.quotation', 'write');
  const canExport = canWorkflowPage(access, 'quotation.export', 'module.quotation', 'read');
  const exportQuery = '?search=' + encodeURIComponent(search);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Merchandising"
        title="Quotations"
        description="Buyer quotations with version history, negotiation entries, internal approval and acceptance."
        actions={
          <>
            {canExport ? (
              <>
                <a href={'/api/workspaces/' + workspaceId + '/exports/quotations' + exportQuery} className="gmms-button-secondary">Export CSV</a>
                <a href={'/api/workspaces/' + workspaceId + '/exports/quotations' + exportQuery + '&format=xlsx'} className="gmms-button-secondary">Export Excel</a>
              </>
            ) : null}
            {canCreate ? <Link href={base + '/quotations/new'} className="gmms-button">New quotation</Link> : null}
          </>
        }
      />

      <form method="get" className="gmms-card grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:p-6">
        <div>
          <label htmlFor="quotation-search" className="gmms-label">Search</label>
          <input id="quotation-search" name="search" defaultValue={search} placeholder="Quotation, inquiry, style or buyer" className="gmms-input" />
        </div>
        <button type="submit" className="gmms-button">Filter</button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          title={search ? 'No quotations match this search' : 'No quotations yet'}
          description={search ? 'Try another reference, style or buyer name.' : 'Create a quotation from an inquiry with an approved costing version.'}
          action={canCreate ? <Link href={base + '/quotations/new'} className="gmms-button">New quotation</Link> : undefined}
        />
      ) : (
        <section className="gmms-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-5 py-3 font-semibold">Quotation</th>
                  <th className="px-4 py-3 font-semibold">Inquiry</th>
                  <th className="px-4 py-3 font-semibold">Buyer</th>
                  <th className="px-4 py-3 font-semibold">Version</th>
                  <th className="px-4 py-3 font-semibold">Unit price</th>
                  <th className="px-4 py-3 font-semibold">Quantity</th>
                  <th className="px-4 py-3 font-semibold">Valid until</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Inquiry status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {result.items.map((item) => {
                  const version = item.versions[0];
                  return (
                    <tr key={item.id} className="transition hover:bg-surface2/40">
                      <td className="px-5 py-3 font-semibold text-ink">
                        <Link href={base + '/quotations/' + item.id} className="underline-offset-4 hover:underline">{item.reference}</Link>
                      </td>
                      <td className="px-4 py-3 text-ink2">
                        <Link href={base + '/inquiries/' + item.inquiry.id} className="underline-offset-4 hover:underline">{item.inquiry.reference}</Link>
                        <p className="text-xs text-faint">{item.inquiry.styleNo}</p>
                      </td>
                      <td className="px-4 py-3 text-ink2">{item.buyer.name}</td>
                      <td className="px-4 py-3 text-ink2">{version ? 'v' + version.versionNo : '—'}</td>
                      <td className="px-4 py-3 tabular-nums text-ink2">{version ? formatAmount(version.unitPrice) + ' ' + (version.currency ?? '') : '—'}</td>
                      <td className="px-4 py-3 tabular-nums text-ink2">{version?.quantity?.toString() ?? '—'}</td>
                      <td className="px-4 py-3 text-ink2">{formatDate(version?.validityDate, timezone)}</td>
                      <td className="px-4 py-3">{version ? <span className="gmms-chip">{statusLabel(version.status)}</span> : '—'}</td>
                      <td className="px-4 py-3"><span className="gmms-chip">{statusLabel(item.inquiry.status)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-xs text-faint">
            <span>{result.total} quotation{result.total === 1 ? '' : 's'}</span>
            <div className="flex gap-2">
              {result.page > 1 ? (
                <Link href={base + '/quotations?search=' + encodeURIComponent(search) + '&page=' + (result.page - 1)} className="gmms-button-secondary gmms-button-small">Previous</Link>
              ) : null}
              {result.page * result.pageSize < result.total ? (
                <Link href={base + '/quotations?search=' + encodeURIComponent(search) + '&page=' + (result.page + 1)} className="gmms-button-secondary gmms-button-small">Next</Link>
              ) : null}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

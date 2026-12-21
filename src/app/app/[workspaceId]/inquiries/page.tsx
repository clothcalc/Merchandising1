import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listInquiries } from '@/lib/workflow/inquiries';
import { formatAmount } from '@/lib/workflow/shared';
import { formatDate } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Inquiries' };

const STATUSES = ['ALL', 'NEW', 'UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'QUOTATION_SUBMITTED', 'NEGOTIATION', 'ON_HOLD', 'CONFIRMED', 'REJECTED'];

export default async function InquiriesPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ search?: string; status?: string; page?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'inquiry.read', 'module.inquiry')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const search = (query.search ?? '').trim();
  const status = (query.status ?? 'ALL').toUpperCase();
  const page = Math.max(1, Number(query.page ?? 1) || 1);
  const result = await listInquiries(session.userId, workspaceId, { search, status, page, pageSize: 25 });
  const base = '/app/' + workspaceId;
  const canCreate = canWorkflowPage(access, 'inquiry.create', 'module.inquiry', 'write');
  const canExport = canWorkflowPage(access, 'inquiry.export', 'module.inquiry', 'read');
  const exportQuery = '?search=' + encodeURIComponent(search) + '&status=' + encodeURIComponent(status);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Merchandising"
        title="Inquiries"
        description="Buyer inquiries from intake through costing, quotation and confirmation."
        actions={
          <>
            {canExport ? (
              <>
                <a href={'/api/workspaces/' + workspaceId + '/exports/inquiries' + exportQuery} className="gmms-button-secondary">Export CSV</a>
                <a href={'/api/workspaces/' + workspaceId + '/exports/inquiries' + exportQuery + '&format=xlsx'} className="gmms-button-secondary">Export Excel</a>
              </>
            ) : null}
            {canCreate ? <Link href={base + '/inquiries/new'} className="gmms-button">New inquiry</Link> : null}
          </>
        }
      />

      <form method="get" className="gmms-card grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end sm:p-6">
        <div>
          <label htmlFor="inquiry-search" className="gmms-label">Search</label>
          <input id="inquiry-search" name="search" defaultValue={search} placeholder="Reference, style, buyer or description" className="gmms-input" />
        </div>
        <div>
          <label htmlFor="inquiry-status" className="gmms-label">Status</label>
          <select id="inquiry-status" name="status" defaultValue={status} className="gmms-input">
            {STATUSES.map((item) => (
              <option key={item} value={item}>{item === 'ALL' ? 'All statuses' : statusLabel(item)}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="gmms-button">Filter</button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          title={search || status !== 'ALL' ? 'No inquiries match these filters' : 'No inquiries yet'}
          description={search || status !== 'ALL' ? 'Clear or adjust the filters to see other inquiries.' : 'Create the first inquiry to start costing and quotation.'}
          action={canCreate ? <Link href={base + '/inquiries/new'} className="gmms-button">New inquiry</Link> : undefined}
        />
      ) : (
        <section className="gmms-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-5 py-3 font-semibold">Reference</th>
                  <th className="px-4 py-3 font-semibold">Buyer</th>
                  <th className="px-4 py-3 font-semibold">Style</th>
                  <th className="px-4 py-3 font-semibold">Quantity</th>
                  <th className="px-4 py-3 font-semibold">Target FOB</th>
                  <th className="px-4 py-3 font-semibold">Target delivery</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Priority</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {result.items.map((item) => (
                  <tr key={item.id} className="transition hover:bg-surface2/40">
                    <td className="px-5 py-3 font-semibold text-ink">
                      <Link href={base + '/inquiries/' + item.id} className="underline-offset-4 hover:underline">{item.reference}</Link>
                    </td>
                    <td className="px-4 py-3 text-ink2">{item.buyer.name}</td>
                    <td className="px-4 py-3 text-ink2">{item.styleNo}</td>
                    <td className="px-4 py-3 tabular-nums text-ink2">{item.quantity.toString()}</td>
                    <td className="px-4 py-3 tabular-nums text-ink2">{formatAmount(item.targetFob)} {item.currency}</td>
                    <td className="px-4 py-3 text-ink2">{formatDate(item.targetDeliveryDate, access.workspace.timezone)}</td>
                    <td className="px-4 py-3"><span className="gmms-chip">{statusLabel(item.status)}</span></td>
                    <td className="px-4 py-3 text-ink2">{statusLabel(item.priority)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-xs text-faint">
            <span>{result.total} inquir{result.total === 1 ? 'y' : 'ies'}</span>
            <div className="flex gap-2">
              {result.page > 1 ? (
                <Link href={base + '/inquiries?search=' + encodeURIComponent(search) + '&status=' + encodeURIComponent(status) + '&page=' + (result.page - 1)} className="gmms-button-secondary gmms-button-small">Previous</Link>
              ) : null}
              {result.page * result.pageSize < result.total ? (
                <Link href={base + '/inquiries?search=' + encodeURIComponent(search) + '&status=' + encodeURIComponent(status) + '&page=' + (result.page + 1)} className="gmms-button-secondary gmms-button-small">Next</Link>
              ) : null}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

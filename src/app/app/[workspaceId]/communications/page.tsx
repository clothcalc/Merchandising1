import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { listCommunications } from '@/lib/crm/communications';
import { isUuid } from '@/lib/validation';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';
import type { CrmTargetType } from '@/lib/crm/shared';

export const metadata: Metadata = { title: 'Communications' };

const typeLabel: Record<string, string> = { EMAIL: 'Email', CALL: 'Call', MEETING: 'Meeting', WHATSAPP: 'WhatsApp', OTHER: 'Other' };
const directionLabel: Record<string, string> = { INBOUND: 'Inbound', OUTBOUND: 'Outbound' };
const targetLabel: Record<string, string> = { BUYER: 'Buyer', FACTORY: 'Factory', SUPPLIER: 'Supplier' };

export default async function CommunicationsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ search?: string; status?: string; page?: string; targetType?: string; targetId?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'communication.read', feature: 'module.crm', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const rawTargetType = typeof query.targetType === 'string' ? query.targetType : '';
  const rawTargetId = typeof query.targetId === 'string' ? query.targetId : '';
  const targetType: CrmTargetType | null =
    rawTargetType === 'BUYER' || rawTargetType === 'FACTORY' || rawTargetType === 'SUPPLIER' ? rawTargetType : null;
  const targetId = targetType && isUuid(rawTargetId) ? rawTargetId : null;
  const input = {
    search: typeof query.search === 'string' ? query.search : '',
    status: typeof query.status === 'string' ? query.status : 'ACTIVE',
    page: typeof query.page === 'string' ? query.page : '1',
    pageSize: 25,
    targetType: targetId ? targetType : null,
    targetId
  };
  const result = await listCommunications(session.userId, workspaceId, input);
  const basePath = '/app/' + workspaceId + '/communications';
  const canCreate = canAccess(access, { permission: 'communication.create', feature: 'module.crm', mode: 'write' });
  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (result.search) params.set('search', result.search);
    if (result.status !== 'ACTIVE') params.set('status', result.status);
    if (targetId && targetType) {
      params.set('targetType', targetType);
      params.set('targetId', targetId);
    }
    if (page > 1) params.set('page', String(page));
    const suffix = params.toString();
    return suffix ? basePath + '?' + suffix : basePath;
  };
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.total, result.page * result.pageSize);
  const newHref = basePath + '/new' + (targetId && targetType ? '?targetType=' + targetType + '&targetId=' + targetId : '');
  const clearFiltersHref = basePath + (targetId && targetType ? '?targetType=' + targetType + '&targetId=' + targetId : '');
  const searchStatusParams = new URLSearchParams();
  if (result.search) searchStatusParams.set('search', result.search);
  if (result.status !== 'ACTIVE') searchStatusParams.set('status', result.status);
  const removeTargetHref = basePath + (searchStatusParams.toString() ? '?' + searchStatusParams.toString() : '');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Relationships"
        title="Communications"
        description="Calls, emails, meetings and messages, with the decision, pending action and next follow-up attached to the right buyers, factories and suppliers."
        actions={canCreate ? <Link href={newHref} className="gmms-button">Log communication</Link> : undefined}
      />

      <section className="gmms-card overflow-hidden">
        <form method="get" action={basePath} className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-4 sm:px-5">
          {targetId && targetType ? (
            <>
              <input type="hidden" name="targetType" value={targetType} />
              <input type="hidden" name="targetId" value={targetId} />
            </>
          ) : null}
          <div className="min-w-[220px] flex-1">
            <label htmlFor="comm-search" className="gmms-label">Search</label>
            <input id="comm-search" name="search" defaultValue={result.search} placeholder="Search subject, summary, decision or pending action" className="gmms-input" />
          </div>
          <div className="w-full sm:w-40">
            <label htmlFor="comm-status" className="gmms-label">Status</label>
            <select id="comm-status" name="status" defaultValue={result.status} className="gmms-input">
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
              <option value="ALL">All</option>
            </select>
          </div>
          <button type="submit" className="gmms-button">Apply</button>
          {result.search || result.status !== 'ACTIVE' ? <Link href={clearFiltersHref} className="gmms-button-secondary">Clear</Link> : null}
        </form>
        {targetId && targetType ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface2 px-4 py-2.5 text-xs text-muted sm:px-5">
            <span>Showing communications linked to one {targetLabel[targetType]?.toLowerCase() ?? 'record'}.</span>
            <Link href={removeTargetHref} className="font-semibold text-ink underline-offset-4 hover:underline">Remove record filter</Link>
          </div>
        ) : null}

        {result.items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={result.search ? 'No matching communications' : result.status === 'ARCHIVED' ? 'Nothing archived' : 'No communications yet'}
              description={result.search ? 'Try a broader search or clear the filters.' : 'Log a call, email or meeting to keep the decision and next step in the shared record.'}
              action={canCreate && !result.search && result.status === 'ACTIVE' ? <Link href={newHref} className="gmms-button">Log communication</Link> : undefined}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gmms-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Channel</th>
                    <th>Occurred</th>
                    <th>Next follow-up</th>
                    <th>Linked records</th>
                    <th>Status</th>
                    <th><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((item) => (
                    <tr key={item.id}>
                      <td className="min-w-[200px]">
                        <Link href={basePath + '/' + item.id} className="font-semibold text-ink underline-offset-4 hover:text-accent hover:underline">{item.subject || 'Untitled communication'}</Link>
                        <p className="mt-1 line-clamp-1 text-xs text-faint">{item.summary || 'No summary recorded'}</p>
                      </td>
                      <td className="whitespace-nowrap text-muted">{typeLabel[item.type] ?? item.type}{item.direction ? ' · ' + (directionLabel[item.direction] ?? item.direction) : ''}</td>
                      <td className="whitespace-nowrap text-muted">{formatDateTime(item.occurredAt, access.workspace.timezone)}</td>
                      <td className="whitespace-nowrap text-muted">
                        {item.nextFollowUpAt ? <span className={item.nextFollowUpAt.getTime() < Date.now() ? 'font-semibold text-red' : ''}>{formatDateTime(item.nextFollowUpAt, access.workspace.timezone)}</span> : '—'}
                      </td>
                      <td className="max-w-[260px] text-xs text-muted">
                        {item.links.length > 0 ? item.links.map((link) => link.label).join(', ') : 'Not visible'}
                      </td>
                      <td>
                        <span className={'rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ' + (!item.archivedAt ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>
                          {!item.archivedAt ? 'Active' : 'Archived'}
                        </span>
                      </td>
                      <td className="text-right"><Link href={basePath + '/' + item.id} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-muted sm:px-5">
              <span>Showing {from}–{to} of {result.total} {result.total === 1 ? 'communication' : 'communications'}</span>
              <div className="flex gap-2">
                {result.page > 1 ? <Link href={pageHref(result.page - 1)} className="gmms-button-secondary gmms-button-small">Previous</Link> : <span className="gmms-button-secondary gmms-button-small pointer-events-none opacity-40">Previous</span>}
                <span className="px-2 py-1.5">Page {result.page} of {totalPages}</span>
                {result.page < totalPages ? <Link href={pageHref(result.page + 1)} className="gmms-button-secondary gmms-button-small">Next</Link> : <span className="gmms-button-secondary gmms-button-small pointer-events-none opacity-40">Next</span>}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
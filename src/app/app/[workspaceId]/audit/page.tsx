import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { listAuditLogs } from '@/lib/audit-log';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Audit log' };

function preview(value: unknown): string {
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default async function AuditPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ search?: string; entityType?: string; page?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'audit.read', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const input = {
    search: typeof query.search === 'string' ? query.search : '',
    entityType: typeof query.entityType === 'string' ? query.entityType : '',
    page: typeof query.page === 'string' ? query.page : '1',
    pageSize: 50
  };
  const result = await listAuditLogs(session.userId, workspaceId, input);
  const basePath = '/app/' + workspaceId + '/audit';
  const canExport = canAccess(access, { permission: 'audit.export', mode: 'read' });
  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (result.search) params.set('search', result.search);
    if (result.entityType) params.set('entityType', result.entityType);
    if (page > 1) params.set('page', String(page));
    const suffix = params.toString();
    return suffix ? basePath + '?' + suffix : basePath;
  };
  const exportParams = new URLSearchParams();
  if (result.search) exportParams.set('search', result.search);
  if (result.entityType) exportParams.set('entityType', result.entityType);
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.total, result.page * result.pageSize);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Administration"
        title="Audit log"
        description="A workspace-scoped record of security-relevant and business changes. Platform-only entries and other workspaces are never included."
        actions={canExport ? <a href={'/api/workspaces/' + workspaceId + '/exports/audit' + (exportParams.toString() ? '?' + exportParams.toString() : '')} className="gmms-button-secondary">Export CSV</a> : undefined}
      />
      <section className="gmms-card overflow-hidden">
        <form method="get" action={basePath} className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-4 sm:px-5">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="audit-search" className="gmms-label">Search</label>
            <input id="audit-search" name="search" defaultValue={result.search} placeholder="Action, entity type, actor name or email" className="gmms-input" />
          </div>
          <div className="w-full sm:w-44">
            <label htmlFor="audit-entity" className="gmms-label">Entity type</label>
            <input id="audit-entity" name="entityType" defaultValue={result.entityType} placeholder="e.g. BUYER" className="gmms-input" />
          </div>
          <button type="submit" className="gmms-button">Apply</button>
          {result.search || result.entityType ? <Link href={basePath} className="gmms-button-secondary">Clear</Link> : null}
        </form>
        {result.items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={result.search || result.entityType ? 'No matching audit entries' : 'No audit entries yet'}
              description={result.search || result.entityType ? 'Try a broader search or clear the filters.' : 'Workspace changes will be recorded here as they happen.'}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gmms-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((log) => {
                    const before = preview(log.beforeData);
                    const after = preview(log.afterData);
                    return (
                      <tr key={log.id} className="align-top">
                        <td className="whitespace-nowrap text-xs text-muted">{formatDateTime(log.createdAt, access.workspace.timezone)}</td>
                        <td className="text-xs text-ink">
                          <p className="font-semibold">{log.actorName}</p>
                          <p className="mt-0.5 font-mono text-[10px] text-faint">{log.actorType}{log.ipAddress ? ' · ' + log.ipAddress : ''}</p>
                        </td>
                        <td className="font-mono text-[11px] text-ink2">{log.action}</td>
                        <td className="text-xs text-muted">
                          <p className="font-mono text-[11px] text-ink2">{log.entityType}</p>
                          {log.entityId ? <p className="mt-0.5 truncate font-mono text-[10px] text-faint" title={log.entityId}>{log.entityId}</p> : null}
                        </td>
                        <td className="min-w-[220px] text-xs text-muted">
                          {before || after ? (
                            <details>
                              <summary className="cursor-pointer font-semibold text-ink">View changes</summary>
                              <div className="mt-2 space-y-2">
                                {before ? <div><p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">Before</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-surface2 p-2 font-mono text-[10px] text-ink2">{before}</pre></div> : null}
                                {after ? <div><p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">After</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-surface2 p-2 font-mono text-[10px] text-ink2">{after}</pre></div> : null}
                              </div>
                            </details>
                          ) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-muted sm:px-5">
              <span>Showing {from}–{to} of {result.total} {result.total === 1 ? 'entry' : 'entries'}</span>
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

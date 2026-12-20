import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getCrmEntityConfig } from '@/lib/crm/entities';
import { listBuyers } from '@/lib/crm/buyers';
import { listFactories } from '@/lib/crm/factories';
import { listSuppliers } from '@/lib/crm/suppliers';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'CRM records' };

const supplierTypeLabel: Record<string, string> = {
  FABRIC: 'Fabric',
  TRIMS: 'Trims',
  ACCESSORIES: 'Accessories',
  PACKAGING: 'Packaging',
  SERVICE: 'Service',
  OTHER: 'Other'
};

export default async function CrmListPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string; entityType: string }>;
  searchParams: Promise<{ search?: string; status?: string; page?: string }>;
}) {
  const { workspaceId, entityType } = await params;
  const query = await searchParams;
  const config = getCrmEntityConfig(entityType);
  if (!config) notFound();
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const permission = config.resource + '.read';
  if (!canAccess(access, { permission, feature: 'module.crm', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const input = {
    search: typeof query.search === 'string' ? query.search : '',
    status: typeof query.status === 'string' ? query.status : 'ACTIVE',
    page: typeof query.page === 'string' ? query.page : '1',
    pageSize: 25
  };
  const result =
    config.key === 'buyers'
      ? await listBuyers(session.userId, workspaceId, input)
      : config.key === 'factories'
        ? await listFactories(session.userId, workspaceId, input)
        : await listSuppliers(session.userId, workspaceId, input);
  const canCreate = canAccess(access, { permission: config.resource + '.create', feature: 'module.crm', mode: 'write' });
  const canExport = canAccess(access, { permission: config.resource + '.export', feature: 'module.crm', mode: 'read' });
  const exportParams = new URLSearchParams();
  if (result.search) exportParams.set('search', result.search);
  if (result.status !== 'ACTIVE') exportParams.set('status', result.status);
  const exportHref = '/api/workspaces/' + workspaceId + '/exports/crm/' + config.key + (exportParams.toString() ? '?' + exportParams.toString() : '');
  const canReadContacts = canAccess(access, { permission: 'contact.read', feature: 'module.crm', mode: 'read' });
  const basePath = '/app/' + workspaceId + config.basePath;
  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (result.search) params.set('search', result.search);
    if (result.status !== 'ACTIVE') params.set('status', result.status);
    if (page > 1) params.set('page', String(page));
    const suffix = params.toString();
    return suffix ? basePath + '?' + suffix : basePath;
  };
  const detailLabel = config.key === 'factories' ? 'Ownership' : config.key === 'suppliers' ? 'Type' : canReadContacts ? 'Contacts' : '';
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.total, result.page * result.pageSize);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Relationships"
        title={config.plural}
        description={
          config.key === 'buyers'
            ? 'Buyers, their commercial terms and the people and conversations connected to them.'
            : config.key === 'factories'
              ? 'Manufacturing partners, their capability notes and compliance context.'
              : 'Fabric, trim, accessory, packaging and service suppliers used by the merchandising team.'
        }
        actions={
          canCreate || canExport ? (
            <>
              {canExport ? <a href={exportHref} className="gmms-button-secondary">Export CSV</a> : null}
              {canCreate ? <Link href={basePath + '/new'} className="gmms-button">New {config.singular.toLowerCase()}</Link> : null}
            </>
          ) : undefined
        }
      />

      <section className="gmms-card overflow-hidden">
        <form method="get" action={basePath} className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-4 sm:px-5">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="crm-search" className="gmms-label">Search</label>
            <input id="crm-search" name="search" defaultValue={result.search} placeholder={'Search ' + config.plural.toLowerCase() + ' by code or name'} className="gmms-input" />
          </div>
          <div className="w-full sm:w-40">
            <label htmlFor="crm-status" className="gmms-label">Status</label>
            <select id="crm-status" name="status" defaultValue={result.status} className="gmms-input">
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
              <option value="ALL">All</option>
            </select>
          </div>
          <button type="submit" className="gmms-button">Apply</button>
          {result.search || result.status !== 'ACTIVE' ? (
            <Link href={basePath} className="gmms-button-secondary">Clear</Link>
          ) : null}
        </form>

        {result.items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={result.search ? 'No matching records' : result.status === 'ARCHIVED' ? 'Nothing archived' : 'No ' + config.plural.toLowerCase() + ' yet'}
              description={
                result.search
                  ? 'Try a broader search or clear the filters.'
                  : result.status === 'ARCHIVED'
                    ? 'Archived records will appear here and can be restored.'
                    : 'Add the first record so the team has a shared reference.'
              }
              action={canCreate && !result.search && result.status === 'ACTIVE' ? <Link href={basePath + '/new'} className="gmms-button">New {config.singular.toLowerCase()}</Link> : undefined}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gmms-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Name</th>
                    {detailLabel ? <th>{detailLabel}</th> : null}
                    <th>Country</th>
                    <th>Status</th>
                    <th><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((item) => {
                    const isFactory = 'isOwnFactory' in item;
                    const isSupplier = 'type' in item;
                    return (
                      <tr key={item.id}>
                        <td className="whitespace-nowrap font-mono text-xs text-muted">{item.code}</td>
                        <td>
                          <Link href={basePath + '/' + item.id} className="font-semibold text-ink underline-offset-4 hover:text-accent hover:underline">{item.name}</Link>
                        </td>
                        {detailLabel ? (
                          <td className="text-muted">
                            {config.key === 'buyers'
                              ? (item.contactCount !== undefined ? item.contactCount + ' ' + (item.contactCount === 1 ? 'contact' : 'contacts') : '—')
                              : isFactory
                                ? (item.isOwnFactory ? 'Own factory' : 'External partner')
                                : isSupplier
                                  ? supplierTypeLabel[item.type] ?? item.type
                                  : '—'}
                          </td>
                        ) : null}
                        <td className="text-muted">{item.countryCode ?? '—'}</td>
                        <td>
                          <span className={'rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ' + (item.status === 'ACTIVE' ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>
                            {item.status === 'ACTIVE' ? 'Active' : 'Archived'}
                          </span>
                        </td>
                        <td className="text-right">
                          <Link href={basePath + '/' + item.id} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-muted sm:px-5">
              <span>Showing {from}–{to} of {result.total} {result.total === 1 ? 'record' : 'records'}</span>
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
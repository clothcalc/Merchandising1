import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { getCrmEntityConfig } from '@/lib/crm/entities';
import { listBuyers, type BuyerView } from '@/lib/crm/buyers';
import { listFactories, type FactoryView } from '@/lib/crm/factories';
import { listSuppliers, type SupplierView } from '@/lib/crm/suppliers';
import { csvResponse, type CsvValue } from '@/lib/csv';

export const dynamic = 'force-dynamic';

async function collect<T>(load: (page: number) => Promise<{ items: T[]; total: number }>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= 1000; page += 1) {
    const result = await load(page);
    items.push(...result.items);
    if (items.length >= result.total || result.items.length === 0) break;
  }
  return items;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string; entityType: string }> }
) {
  try {
    const { workspaceId, entityType } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    const config = getCrmEntityConfig(entityType);
    if (!config) return new Response('Not found', { status: 404 });
    await requireWorkspaceAccess(session.userId, workspaceId, {
      permission: config.resource + '.export',
      feature: 'module.crm',
      mode: 'read'
    });
    const url = new URL(request.url);
    const search = url.searchParams.get('search') ?? '';
    const status = url.searchParams.get('status') ?? 'ACTIVE';
    const rows: CsvValue[][] = [];
    if (config.key === 'buyers') {
      const items = await collect<BuyerView>((page) => listBuyers(session.userId, workspaceId, { search, status, page, pageSize: 100 }));
      rows.push(['Code', 'Name', 'Status', 'Country', 'Website', 'Payment terms', 'Incoterms', 'Address', 'Standing instructions', 'Created at', 'Updated at']);
      for (const item of items) {
        rows.push([item.code, item.name, item.status, item.countryCode, item.website, item.paymentTerms, item.incoterms, item.address, item.instructions, item.createdAt, item.updatedAt]);
      }
    } else if (config.key === 'factories') {
      const items = await collect<FactoryView>((page) => listFactories(session.userId, workspaceId, { search, status, page, pageSize: 100 }));
      rows.push(['Code', 'Name', 'Status', 'Country', 'Ownership', 'Monthly capacity', 'Specialization', 'Audit status', 'Compliance status', 'Payment terms', 'Capacity notes', 'Address', 'Notes', 'Created at', 'Updated at']);
      for (const item of items) {
        rows.push([item.code, item.name, item.status, item.countryCode, item.isOwnFactory ? 'Own factory' : 'External partner', item.monthlyCapacity, item.specialization, item.auditStatus, item.complianceStatus, item.paymentTerms, item.capacityNotes, item.address, item.notes, item.createdAt, item.updatedAt]);
      }
    } else {
      const items = await collect<SupplierView>((page) => listSuppliers(session.userId, workspaceId, { search, status, page, pageSize: 100 }));
      rows.push(['Code', 'Name', 'Status', 'Type', 'Country', 'Payment terms', 'Address', 'Notes', 'Created at', 'Updated at']);
      for (const item of items) {
        rows.push([item.code, item.name, item.status, item.type, item.countryCode, item.paymentTerms, item.address, item.notes, item.createdAt, item.updatedAt]);
      }
    }
    return csvResponse('gmms-' + config.key + '-' + new Date().toISOString().slice(0, 10) + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('CRM export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

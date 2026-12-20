import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { listAuditLogs, type AuditLogView } from '@/lib/audit-log';
import { csvResponse, type CsvValue } from '@/lib/csv';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const { workspaceId } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    await requireWorkspaceAccess(session.userId, workspaceId, {
      permission: 'audit.export',
      mode: 'read'
    });
    const url = new URL(request.url);
    const search = url.searchParams.get('search') ?? '';
    const entityType = url.searchParams.get('entityType') ?? '';
    const items: AuditLogView[] = [];
    for (let page = 1; page <= 200; page += 1) {
      const result = await listAuditLogs(session.userId, workspaceId, { search, entityType, page, pageSize: 200 });
      items.push(...result.items);
      if (items.length >= result.total || result.items.length === 0) break;
    }
    const rows: CsvValue[][] = [['When', 'Actor', 'Actor type', 'Action', 'Entity type', 'Entity id', 'IP address', 'Before', 'After']];
    for (const item of items) {
      rows.push([
        item.createdAt,
        item.actorName,
        item.actorType,
        item.action,
        item.entityType,
        item.entityId,
        item.ipAddress,
        item.beforeData === null || item.beforeData === undefined ? '' : JSON.stringify(item.beforeData),
        item.afterData === null || item.afterData === undefined ? '' : JSON.stringify(item.afterData)
      ]);
    }
    return csvResponse('gmms-audit-' + new Date().toISOString().slice(0, 10) + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Audit export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

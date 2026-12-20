import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import { listContacts } from '@/lib/crm/contacts';
import { csvResponse, type CsvValue } from '@/lib/csv';
import type { CrmTargetType } from '@/lib/crm/shared';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string; targetType: string; parentId: string }> }
) {
  try {
    const { workspaceId, targetType, parentId } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    const type: CrmTargetType | null = targetType === 'BUYER' || targetType === 'FACTORY' || targetType === 'SUPPLIER' ? targetType : null;
    if (!type) return new Response('Not found', { status: 404 });
    await requireWorkspaceAccess(session.userId, workspaceId, {
      permission: 'contact.export',
      feature: 'module.crm',
      mode: 'read'
    });
    const contacts = await listContacts(session.userId, workspaceId, type, parentId);
    const rows: CsvValue[][] = [['Name', 'Title', 'Role type', 'Email', 'Phone', 'Primary', 'Active', 'Notes', 'Created at', 'Updated at']];
    for (const contact of contacts) {
      rows.push([contact.name, contact.title, contact.roleType, contact.email, contact.phone, contact.isPrimary ? 'Yes' : 'No', contact.isActive ? 'Yes' : 'No', contact.notes, contact.createdAt, contact.updatedAt]);
    }
    return csvResponse('gmms-contacts-' + type.toLowerCase() + '-' + new Date().toISOString().slice(0, 10) + '.csv', rows);
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Contact export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}

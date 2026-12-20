import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getPermissionCatalog } from '@/lib/team/roles';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { RoleForm } from '@/components/team/forms';
import { createRoleAction } from '@/app/actions/team';

export const metadata: Metadata = { title: 'New role' };

export default async function NewRolePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'role.manage', feature: 'module.team', mode: 'write' }) || !canAccess(access, { permission: 'role.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot create roles" description="Creating roles needs role management and permission-catalog access." />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Roles are for company workspaces" description="Personal workspaces use a single fixed owner role." />;
  }
  const groups = await getPermissionCatalog(session.userId, workspaceId);
  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <div>
        <Link href={'/app/' + workspaceId + '/roles'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to roles</Link>
        <div className="mt-6">
          <PageHeader overline="Team" title="New custom role" description="Choose only permissions you already hold. You can grant this role to members and invitations afterward." />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <RoleForm action={createRoleAction.bind(null, workspaceId)} groups={groups} submitLabel="Create role" />
      </div>
    </div>
  );
}

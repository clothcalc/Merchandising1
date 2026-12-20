import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getPermissionCatalog, listRoles } from '@/lib/team/roles';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { RoleForm } from '@/components/team/forms';
import { updateRoleAction } from '@/app/actions/team';

export const metadata: Metadata = { title: 'Edit role' };

export default async function EditRolePage({
  params
}: {
  params: Promise<{ workspaceId: string; roleId: string }>;
}) {
  const { workspaceId, roleId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'role.manage', feature: 'module.team', mode: 'write' }) || !canAccess(access, { permission: 'role.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot edit roles" description="Editing roles needs role management and permission-catalog access." />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Roles are for company workspaces" description="Personal workspaces use a single fixed owner role." />;
  }
  const basePath = '/app/' + workspaceId + '/roles';
  const role = (await listRoles(session.userId, workspaceId)).find((candidate) => candidate.id === roleId);
  if (!role) {
    return (
      <div className="gmms-card mx-auto max-w-xl p-8">
        <h1 className="font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Role not found</h1>
        <p className="mt-3 text-sm leading-6 text-muted">This role does not exist in the workspace or has been archived.</p>
        <Link href={basePath} className="gmms-button mt-6">Back to roles</Link>
      </div>
    );
  }
  if (role.isSystem || !role.isEditable) {
    return (
      <div className="gmms-card mx-auto max-w-xl p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">System role</p>
        <h1 className="mt-3 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">{role.name} is locked</h1>
        <p className="mt-3 text-sm leading-6 text-muted">System roles are provided by the platform and cannot be edited or archived. Create a custom role if the team needs a different permission set.</p>
        <Link href={basePath} className="gmms-button mt-6">Back to roles</Link>
      </div>
    );
  }
  const groups = await getPermissionCatalog(session.userId, workspaceId);
  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <div>
        <Link href={basePath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to roles</Link>
        <div className="mt-6">
          <PageHeader overline="Team" title={'Edit ' + role.name} description="Changes take effect for every member and pending invitation that holds this role." />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <RoleForm
          action={updateRoleAction.bind(null, workspaceId, role.id)}
          groups={groups}
          initial={{ name: role.name, description: role.description, permissions: role.permissions }}
          submitLabel="Save role"
        />
      </div>
    </div>
  );
}

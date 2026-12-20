import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getPermissionCatalog, listRoles } from '@/lib/team/roles';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { archiveRoleAction } from '@/app/actions/team';

export const metadata: Metadata = { title: 'Roles & permissions' };

export default async function RolesPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'role.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Roles are for company workspaces" description="Personal workspaces use a single fixed owner role." />;
  }
  const canManage = canAccess(access, { permission: 'role.manage', feature: 'module.team', mode: 'write' });
  const roles = await listRoles(session.userId, workspaceId);
  const catalog = await getPermissionCatalog(session.userId, workspaceId);
  const permissionNames = new Map(catalog.flatMap((group) => group.permissions).map((permission) => [permission.key, permission.name]));
  const basePath = '/app/' + workspaceId + '/roles';
  const notice = query.created ? 'Role created.' : query.updated ? 'Role updated.' : null;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Team"
        title="Roles & permissions"
        description="Roles combine granular permissions. A person can only grant permissions and roles they already hold. System roles are fixed; custom roles can be edited and archived."
        actions={
          canManage ? <Link href={basePath + '/new'} className="gmms-button">New role</Link> : <Link href={'/app/' + workspaceId + '/members'} className="gmms-button-secondary">Members</Link>
        }
      />
      {notice ? <div className="rounded-md border border-green/30 bg-greenSoft px-4 py-3 text-sm text-green">{notice}</div> : null}
      <section className="gmms-card overflow-hidden">
        <div className="border-b border-line px-5 py-4 sm:px-6">
          <h2 className="font-display text-xl tracking-tight text-ink">{roles.length} active roles</h2>
          <p className="mt-1 text-xs text-faint">Archived roles are hidden here and no longer assignable.</p>
        </div>
        <ul className="divide-y divide-line/70">
          {roles.map((role) => {
            const used = role.activeMemberCount > 0 || role.pendingInviteCount > 0;
            return (
              <li key={role.id} className="px-5 py-5 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg tracking-tight text-ink">{role.name}</h3>
                      {role.isSystem ? <span className="rounded-full border border-blue/20 bg-blueSoft px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-blue">System</span> : <span className="rounded-full border border-line bg-surface2 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">Custom</span>}
                      {!role.isEditable ? <span className="rounded-full border border-line bg-white/60 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">Locked</span> : null}
                    </div>
                    <p className="mt-1 text-xs text-faint"><span className="font-mono">{role.key}</span>{role.description ? ' · ' + role.description : ''}</p>
                    <p className="mt-2 text-xs text-muted">{role.activeMemberCount} active {role.activeMemberCount === 1 ? 'member' : 'members'} · {role.pendingInviteCount} pending {role.pendingInviteCount === 1 ? 'invitation' : 'invitations'} · {role.permissions.length} {role.permissions.length === 1 ? 'permission' : 'permissions'}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && role.isEditable && !role.isSystem ? <Link href={basePath + '/' + role.id} className="gmms-button-secondary gmms-button-small">Edit role</Link> : null}
                    {canManage && role.isEditable && !role.isSystem && !used ? (
                      <InlineActionForm
                        action={archiveRoleAction.bind(null, workspaceId, role.id)}
                        label="Archive"
                        pendingText="Archiving…"
                        confirmMessage={'Archive the role ' + role.name + '? It will no longer be assignable.'}
                      />
                    ) : null}
                  </div>
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">View permissions</summary>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {role.permissions.length === 0 ? <span className="text-xs text-faint">No permissions</span> : role.permissions.map((permission) => (
                      <span key={permission} className="rounded border border-line bg-white/60 px-2 py-0.5 text-[11px] text-ink2">{permissionNames.get(permission) ?? permission}</span>
                    ))}
                  </div>
                </details>
                {canManage && role.isEditable && !role.isSystem && used ? <p className="mt-2 text-xs text-faint">This role is in use by members or pending invitations and cannot be archived. Reassign them first.</p> : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

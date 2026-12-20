import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { listMembers } from '@/lib/team/members';
import { listRoles } from '@/lib/team/roles';
import { listDepartmentOptions } from '@/lib/team/departments';
import { formatDate } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { MemberDepartmentForm, MemberRolesForm, TransferSeatForm } from '@/components/team/forms';
import {
  changeMemberDepartmentAction,
  changeMemberRolesAction,
  reactivateMemberAction,
  removeMemberAction,
  suspendMemberAction,
  transferSeatAction
} from '@/app/actions/team';

export const metadata: Metadata = { title: 'Team members' };

const statusLabel: Record<string, string> = { ACTIVE: 'Active', INVITED: 'Invited', SUSPENDED: 'Suspended', REMOVED: 'Removed' };
const statusClass: Record<string, string> = {
  ACTIVE: 'border-green/20 bg-greenSoft text-green',
  SUSPENDED: 'border-amber/25 bg-amberSoft text-[#6E4E14]',
  INVITED: 'border-blue/20 bg-blueSoft text-blue',
  REMOVED: 'border-line bg-surface2 text-muted'
};

export default async function MembersPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'team.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Team members are for company workspaces" description="Personal workspaces do not have team roles, invitations or licence seats." />;
  }
  const canManageWrite = canAccess(access, { permission: 'team.manage', feature: 'module.team', mode: 'write' });
  const canReactivate = canAccess(access, { permission: 'team.manage', feature: 'module.team', mode: 'invite' });
  const canReadRoles = canAccess(access, { permission: 'role.read', feature: 'module.team', mode: 'read' });
  const members = await listMembers(session.userId, workspaceId);
  const departments = await listDepartmentOptions(session.userId, workspaceId);
  const roles = canReadRoles ? await listRoles(session.userId, workspaceId) : [];
  const rolesById = new Map(roles.map((role) => [role.id, role]));
  const assignableRoles = roles
    .filter((role) => role.permissions.length > 0 && role.permissions.every((permission) => access.permissions.has(permission)))
    .map((role) => ({ id: role.id, name: role.name, description: role.description, permissionCount: role.permissions.length }));
  const activeOwners = members.filter((member) => member.status === 'ACTIVE' && member.roles.some((role) => role.key === 'owner'));
  const suspendedMembers = members.filter((member) => member.status === 'SUSPENDED');
  const transferTargets = suspendedMembers.map((member) => ({ value: member.id, label: member.user.name + ' · ' + member.user.email }));
  const membershipCount = members.filter((member) => member.status !== 'REMOVED').length;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Team"
        title="Members"
        description="See who can enter the workspace, what they can do, and how licence seats are held. Suspending a member releases their seat; removing them revokes access."
        actions={<Link href={'/app/' + workspaceId + '/invitations'} className="gmms-button">Invitations</Link>}
      />

      <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-md border border-line bg-white/50 px-4 py-3 text-xs text-muted">
        <span><strong className="text-ink">{membershipCount}</strong> workspace memberships</span>
        <span><strong className="text-ink">{activeOwners.length}</strong> active owners</span>
        <span><strong className="text-ink">{members.filter((member) => member.seatId).length}</strong> assigned seats</span>
      </div>

      <section className="gmms-card overflow-hidden">
        <div className="border-b border-line px-5 py-4 sm:px-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Workspace team</h2>
          <p className="mt-1 text-xs text-faint">Roles combine permissions. Company workspaces always keep at least one active owner.</p>
        </div>
        <ul className="divide-y divide-line/70">
          {members.map((member) => {
            const isOwner = member.roles.some((role) => role.key === 'owner');
            const isLastActiveOwner = member.status === 'ACTIVE' && isOwner && activeOwners.length === 1;
            const canRoleEdit = canManageWrite && canReadRoles && (member.status === 'ACTIVE' || member.status === 'SUSPENDED') && member.roles.every((role) => {
              const full = rolesById.get(role.id);
              return full ? full.permissions.every((permission) => access.permissions.has(permission)) : false;
            });
            const departmentOptions = departments
              .filter((department) => department.id !== member.department?.id || department.isActive)
              .map((department) => ({ value: department.id, label: department.name + (department.isActive ? '' : ' (inactive)') }));
            if (member.department && !departments.some((department) => department.id === member.department?.id && department.isActive)) {
              departmentOptions.push({ value: member.department.id, label: member.department.name + ' (inactive)' });
            }
            const canDepartmentEdit = canManageWrite && (member.status === 'ACTIVE' || member.status === 'SUSPENDED');
            const canSuspend = canManageWrite && member.status === 'ACTIVE';
            const canRemove = canManageWrite && (member.status === 'ACTIVE' || member.status === 'SUSPENDED');
            const canTransfer = canManageWrite && member.status === 'ACTIVE' && Boolean(member.seatId) && transferTargets.length > 0;
            const canReactivateMember = canReactivate && member.status === 'SUSPENDED';
            const hasManagePanel = canRoleEdit || canDepartmentEdit || canTransfer;
            return (
              <li key={member.id} className="px-5 py-5 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg tracking-tight text-ink">{member.user.name}</h3>
                      <span className={'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ' + (statusClass[member.status] ?? statusClass.REMOVED)}>{statusLabel[member.status] ?? member.status}</span>
                      {isLastActiveOwner ? <span className="rounded-full border border-accent/25 bg-[#FBEAE4] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-accentDark">Last owner</span> : null}
                      {member.seatId ? <span className="rounded-full border border-line bg-white/60 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">Seat assigned</span> : null}
                    </div>
                    <p className="mt-1 text-sm text-muted"><a href={'mailto:' + member.user.email} className="underline-offset-4 hover:text-ink hover:underline">{member.user.email}</a></p>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {member.roles.length === 0 ? <span className="text-xs text-faint">No roles assigned</span> : member.roles.map((role) => (
                        <span key={role.id} className="rounded-full border border-line bg-surface2 px-2.5 py-1 text-xs text-ink2">{role.name}</span>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-faint">
                      {member.department ? member.department.name : 'No department'}
                      {member.employeeCode ? ' · Employee ' + member.employeeCode : ''}
                      {member.joinedAt ? ' · Joined ' + formatDate(member.joinedAt, access.workspace.timezone) : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canReactivateMember ? (
                      <InlineActionForm
                        action={reactivateMemberAction.bind(null, workspaceId, member.id)}
                        label="Reactivate"
                        pendingText="Reactivating…"
                        confirmMessage={'Reactivate ' + member.user.name + '? A licence seat must be available.'}
                      />
                    ) : null}
                    {canSuspend ? (
                      <InlineActionForm
                        action={suspendMemberAction.bind(null, workspaceId, member.id)}
                        label="Suspend"
                        pendingText="Suspending…"
                        confirmMessage={'Suspend ' + member.user.name + '? Their seat is released and their sessions end.'}
                      />
                    ) : null}
                    {canRemove ? (
                      <InlineActionForm
                        action={removeMemberAction.bind(null, workspaceId, member.id)}
                        label="Remove"
                        pendingText="Removing…"
                        confirmMessage={'Remove ' + member.user.name + ' from this workspace? Their seat and roles are released.'}
                      />
                    ) : null}
                  </div>
                </div>

                {member.status === 'REMOVED' ? (
                  <p className="mt-3 text-xs text-muted">Removed members keep a membership record for history. Invite them again from the Invitations page to restore access.</p>
                ) : null}
                {isLastActiveOwner && canRoleEdit ? <p className="mt-3 rounded-md border border-amber/25 bg-amberSoft px-3 py-2 text-xs leading-5 text-[#6E4E14]">This is the last active owner. Keep the owner role on this member or assign another active owner before removing it.</p> : null}

                {hasManagePanel ? (
                  <details className="mt-4 rounded-md border border-line bg-white/40 px-4 py-3">
                    <summary className="cursor-pointer text-sm font-semibold text-ink">Manage roles, department and seat</summary>
                    <div className="mt-4 space-y-6">
                      {canRoleEdit ? (
                        <div>
                          <h4 className="gmms-label">Roles</h4>
                          <MemberRolesForm
                            action={changeMemberRolesAction.bind(null, workspaceId, member.id)}
                            roles={assignableRoles}
                            selectedRoleIds={member.roles.map((role) => role.id)}
                            hint={isLastActiveOwner ? 'Keep the owner role selected for the last active owner.' : undefined}
                          />
                        </div>
                      ) : canManageWrite && canReadRoles && (member.status === 'ACTIVE' || member.status === 'SUSPENDED') ? (
                        <p className="text-xs leading-5 text-muted">This member holds a role with permissions you cannot grant, so their roles cannot be changed by you.</p>
                      ) : null}
                      {canDepartmentEdit ? (
                        <div>
                          <h4 className="gmms-label">Department</h4>
                          <MemberDepartmentForm
                            action={changeMemberDepartmentAction.bind(null, workspaceId, member.id)}
                            departments={departmentOptions}
                            selectedDepartmentId={member.department?.id ?? null}
                          />
                        </div>
                      ) : null}
                      {canTransfer ? (
                        <div>
                          <h4 className="gmms-label">Transfer seat</h4>
                          <TransferSeatForm
                            action={transferSeatAction.bind(null, workspaceId, member.id)}
                            targets={transferTargets}
                          />
                        </div>
                      ) : null}
                    </div>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

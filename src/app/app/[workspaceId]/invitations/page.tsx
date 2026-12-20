import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { listInvitations } from '@/lib/team/invitations';
import { listRoles } from '@/lib/team/roles';
import { listDepartmentOptions } from '@/lib/team/departments';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { InviteMemberForm } from '@/components/team/forms';
import { inviteMemberAction, resendInvitationAction, revokeInvitationAction } from '@/app/actions/team';

export const metadata: Metadata = { title: 'Invitations' };

const statusLabel: Record<string, string> = { PENDING: 'Pending', ACCEPTED: 'Accepted', REVOKED: 'Revoked', EXPIRED: 'Expired' };
const statusClass: Record<string, string> = {
  PENDING: 'border-blue/20 bg-blueSoft text-blue',
  ACCEPTED: 'border-green/20 bg-greenSoft text-green',
  REVOKED: 'border-line bg-surface2 text-muted',
  EXPIRED: 'border-amber/25 bg-amberSoft text-[#6E4E14]'
};

export default async function InvitationsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'team.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Invitations are for company workspaces" description="Personal workspaces do not have team invitations or licence seats." />;
  }
  const canInvite = canAccess(access, { permission: 'team.manage', feature: 'module.team', mode: 'invite' });
  const canRevoke = canAccess(access, { permission: 'team.manage', feature: 'module.team', mode: 'write' });
  const canResend = canInvite;
  const canReadRoles = canAccess(access, { permission: 'role.read', feature: 'module.team', mode: 'read' });
  const invitations = await listInvitations(session.userId, workspaceId);
  const departments = (await listDepartmentOptions(session.userId, workspaceId)).map((department) => ({ value: department.id, label: department.name + ' (' + department.code + ')' }));
  const roles = canReadRoles ? await listRoles(session.userId, workspaceId) : [];
  const assignableRoles = roles
    .filter((role) => role.permissions.length > 0 && role.permissions.every((permission) => access.permissions.has(permission)))
    .map((role) => ({ id: role.id, name: role.name, description: role.description, permissionCount: role.permissions.length }));
  const formAllowed = canInvite && canReadRoles && assignableRoles.length > 0;
  const blockedMessage = !canInvite
    ? 'You do not have permission to invite team members, or the workspace subscription is not accepting invitations.'
    : !canReadRoles
      ? 'Inviting needs the ability to view roles so you can choose assignable ones.'
      : 'No active role can be assigned with your current permissions. Ask an owner to grant a suitable role.';
  const pendingCount = invitations.filter((invitation) => invitation.effectiveStatus === 'PENDING').length;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Team"
        title="Invitations"
        description="Invite people into the company workspace. A pending invitation reserves a licence seat until it is accepted, revoked or expires."
        actions={<Link href={'/app/' + workspaceId + '/members'} className="gmms-button-secondary">Members</Link>}
      />

      <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-md border border-line bg-white/50 px-4 py-3 text-xs text-muted">
        <span><strong className="text-ink">{pendingCount}</strong> pending invitations</span>
        <span><strong className="text-ink">{invitations.length}</strong> invitations on record</span>
      </div>

      <section className="gmms-card p-5 sm:p-6">
        <InviteMemberForm
          action={inviteMemberAction.bind(null, workspaceId)}
          roles={assignableRoles}
          departments={departments}
          allowed={formAllowed}
          blockedMessage={blockedMessage}
        />
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="border-b border-line px-5 py-4 sm:px-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Invitation history</h2>
          <p className="mt-1 text-xs text-faint">Pending invitations expire automatically; expired or revoked invitations release their reserved seat.</p>
        </div>
        {invitations.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted sm:px-6">No invitations have been sent yet.</p>
        ) : (
          <ul className="divide-y divide-line/70">
            {invitations.map((invitation) => {
              const pending = invitation.effectiveStatus === 'PENDING';
              return (
                <li key={invitation.id} className="px-5 py-4 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-ink">{invitation.email}</h3>
                        <span className={'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ' + (statusClass[invitation.effectiveStatus] ?? statusClass.REVOKED)}>{statusLabel[invitation.effectiveStatus] ?? invitation.effectiveStatus}</span>
                        {invitation.seatStatus ? <span className="rounded-full border border-line bg-white/60 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">Seat {invitation.seatStatus.toLowerCase()}</span> : null}
                      </div>
                      <p className="mt-2 text-sm text-muted">
                        {invitation.roleNames.length > 0 ? invitation.roleNames.join(', ') : 'No roles'}
                        {invitation.departmentName ? ' · ' + invitation.departmentName : ''}
                      </p>
                      <p className="mt-1 text-xs text-faint">Invited by {invitation.invitedByName} · Expires {formatDateTime(invitation.expiresAt, access.workspace.timezone)}</p>
                      {invitation.note ? <p className="mt-2 whitespace-pre-line text-xs leading-5 text-muted">{invitation.note}</p> : null}
                    </div>
                    {pending ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {canResend ? (
                          <InlineActionForm
                            action={resendInvitationAction.bind(null, workspaceId, invitation.id)}
                            label="Resend"
                            pendingText="Sending…"
                            confirmMessage={'Resend the invitation to ' + invitation.email + '? The expiry is extended and a new link is sent.'}
                          />
                        ) : null}
                        {canRevoke ? (
                          <InlineActionForm
                            action={revokeInvitationAction.bind(null, workspaceId, invitation.id)}
                            label="Revoke"
                            pendingText="Revoking…"
                            confirmMessage={'Revoke the invitation to ' + invitation.email + '? Its reserved seat is released.'}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

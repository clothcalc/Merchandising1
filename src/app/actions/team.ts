'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import {
  assignMemberDepartment,
  changeMemberRoles,
  reactivateMember,
  removeMember,
  suspendMember,
  transferSeat
} from '@/lib/team/members';
import { inviteMember, resendInvitation, revokeInvitation } from '@/lib/team/invitations';
import { archiveRole, createRole, updateRole } from '@/lib/team/roles';
import { createDepartment, updateDepartment } from '@/lib/team/departments';
import { adjustSeatQuantity } from '@/lib/subscriptions/service';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function checked(formData: FormData, key: string): boolean {
  return formData.get(key) === 'true';
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

function revalidateWorkspace(workspaceId: string): void {
  revalidatePath('/app/' + workspaceId, 'layout');
}

function selectedIds(formData: FormData, key: string): string[] {
  return formData.getAll(key).filter((value): value is string => typeof value === 'string' && value.length > 0);
}

export async function inviteMemberAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await inviteMember(session.userId, workspaceId, {
      email: text(formData, 'email'),
      roleIds: selectedIds(formData, 'roleId'),
      departmentId: text(formData, 'departmentId') || null,
      note: text(formData, 'note') || null
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Invitation created and queued for delivery.' };
}

export async function resendInvitationAction(workspaceId: string, invitationId: string, _previous: ActionState, _formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await resendInvitation(session.userId, workspaceId, invitationId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Invitation re-sent and its expiry extended.' };
}

export async function revokeInvitationAction(workspaceId: string, invitationId: string, _previous: ActionState, _formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let releasedSeat = false;
  try {
    const result = await revokeInvitation(session.userId, workspaceId, invitationId);
    releasedSeat = result.releasedSeat;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: releasedSeat ? 'Invitation revoked and the reserved seat was released.' : 'Invitation revoked.' };
}

export async function changeMemberRolesAction(workspaceId: string, membershipId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await changeMemberRoles(session.userId, workspaceId, membershipId, selectedIds(formData, 'roleId'));
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Roles updated.' };
}

export async function changeMemberDepartmentAction(workspaceId: string, membershipId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await assignMemberDepartment(session.userId, workspaceId, membershipId, text(formData, 'departmentId') || null);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Department updated.' };
}

export async function suspendMemberAction(workspaceId: string, membershipId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const outcome = await suspendMember(session.userId, workspaceId, membershipId, text(formData, 'reason') || null);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: outcome.seatReleased ? 'Team member suspended and their seat released.' : 'Team member suspended.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function reactivateMemberAction(workspaceId: string, membershipId: string, _previous: ActionState, _formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await reactivateMember(session.userId, workspaceId, membershipId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Team member reactivated and their seat assigned.' };
}

export async function removeMemberAction(workspaceId: string, membershipId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const outcome = await removeMember(session.userId, workspaceId, membershipId, text(formData, 'reason') || null);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: outcome.seatReleased ? 'Team member removed and their seat released.' : 'Team member removed.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function transferSeatAction(workspaceId: string, sourceMembershipId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await transferSeat(session.userId, workspaceId, {
      sourceMembershipId,
      targetMembershipId: text(formData, 'targetMembershipId')
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Seat transferred. Both team members must sign in again.' };
}

export async function createRoleAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await createRole(session.userId, workspaceId, {
      name: text(formData, 'name'),
      description: text(formData, 'description'),
      permissionKeys: selectedIds(formData, 'permissionKey')
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/roles?created=1');
}

export async function updateRoleAction(workspaceId: string, roleId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateRole(session.userId, workspaceId, roleId, {
      name: text(formData, 'name'),
      description: text(formData, 'description'),
      permissionKeys: selectedIds(formData, 'permissionKey')
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/roles?updated=1');
}

export async function archiveRoleAction(workspaceId: string, roleId: string, _previous: ActionState, _formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await archiveRole(session.userId, workspaceId, roleId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Role archived.' };
}

export async function createDepartmentAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await createDepartment(session.userId, workspaceId, {
      name: text(formData, 'name'),
      code: text(formData, 'code'),
      parentId: text(formData, 'parentId') || null,
      isActive: checked(formData, 'isActive')
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/departments?created=1');
}

export async function updateDepartmentAction(workspaceId: string, departmentId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateDepartment(session.userId, workspaceId, departmentId, {
      name: text(formData, 'name'),
      code: text(formData, 'code'),
      parentId: text(formData, 'parentId') || null,
      isActive: checked(formData, 'isActive')
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/departments?updated=1');
}

export async function adjustSeatQuantityAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const quantity = Number(text(formData, 'quantity'));
  try {
    const result = await adjustSeatQuantity(session.userId, workspaceId, quantity, text(formData, 'reason') || null);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: result.changed ? 'Seat quantity updated to ' + result.seatQuantity + '.' : 'Seat quantity was already ' + result.seatQuantity + '.' };
  } catch (error) {
    return toActionState(error);
  }
}

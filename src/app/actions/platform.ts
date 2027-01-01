'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import { formatDate } from '@/lib/dates';
import {
  extendWorkspaceTrial,
  grantPlatformStaffRole,
  grantWorkspaceFreeAccess,
  revokePlatformStaffRole,
  setPlatformUserActive,
  setPlatformWorkspaceStatus,
  setWorkspaceTrialEnd,
  type PlatformStaffChange
} from '@/lib/platform/workspaces';
import {
  deleteUserPermanently,
  deleteWorkspacePermanently
} from '@/lib/platform/workspaces';
import type { PlatformRole } from 'gmms-prisma-sqlite';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

function revalidatePlatformViews(workspaceId: string): void {
  revalidatePath('/platform/workspaces');
  revalidatePath('/platform/analytics');
  revalidatePath('/platform/staff');
  revalidatePath('/app/' + workspaceId, 'layout');
}

export async function extendWorkspaceTrialAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const rawDays = text(formData, 'days').trim();
    const days = rawDays.length > 0 ? Number(rawDays) : 0;
    const result = await extendWorkspaceTrial(session.userId, text(formData, 'workspaceId').trim(), { days });
    revalidatePlatformViews(result.workspaceId);
    return {
      status: 'success',
      message:
        'Trial extended by ' +
        days +
        ' days — ' +
        result.workspaceName +
        ' is now on trial until ' +
        formatDate(result.trialEnd, 'UTC') +
        ' UTC.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function setWorkspaceTrialEndAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await setWorkspaceTrialEnd(session.userId, text(formData, 'workspaceId').trim(), {
      trialEndDate: text(formData, 'trialEndDate')
    });
    revalidatePlatformViews(result.workspaceId);
    return {
      status: 'success',
      message:
        'Trial end date set — ' +
        result.workspaceName +
        ' is now on trial until ' +
        formatDate(result.trialEnd, 'UTC') +
        ' UTC.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function grantWorkspaceFreeAccessAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await grantWorkspaceFreeAccess(session.userId, text(formData, 'workspaceId').trim());
    revalidatePlatformViews(result.workspaceId);
    return {
      status: 'success',
      message: result.changed
        ? 'Free access granted — ' + result.workspaceName + ' is active with no end date.'
        : result.workspaceName + ' already has free access.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function setPlatformWorkspaceStatusAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const raw = text(formData, 'status').trim().toUpperCase();
    if (raw !== 'ACTIVE' && raw !== 'SUSPENDED' && raw !== 'CLOSED') {
      return {
        status: 'error',
        message: 'Workspace status: Choose active, suspended or closed.',
        code: 'VALIDATION_ERROR',
        fieldErrors: { status: 'Choose active, suspended or closed.' }
      };
    }
    const result = await setPlatformWorkspaceStatus(session.userId, text(formData, 'workspaceId').trim(), {
      status: raw,
      reason: text(formData, 'reason') || null
    });
    revalidatePlatformViews(result.workspaceId);
    const label = result.status === 'ACTIVE' ? 'reactivated' : result.status === 'SUSPENDED' ? 'suspended' : 'closed';
    return {
      status: 'success',
      message: result.changed
        ? result.status === 'CLOSED'
          ? 'Workspace ' +
            result.workspaceName +
            ' closed. All of its members are blocked from access and its sessions were signed out.'
          : 'Workspace ' +
            result.workspaceName +
            ' ' +
            label +
            '. All of its members are blocked from access until it is reactivated.'
        : result.workspaceName + ' is already ' + result.status.toLowerCase() + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function setPlatformUserActiveAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const active = text(formData, 'active').trim().toLowerCase() === 'true';
    const result = await setPlatformUserActive(session.userId, text(formData, 'userId').trim(), { active });
    revalidatePath('/platform/workspaces');
    revalidatePath('/platform/analytics');
    revalidatePath('/platform/staff');
    return {
      status: 'success',
      message: result.changed
        ? result.isActive
          ? 'User reactivated — ' + result.name + ' (' + result.email + ') can sign in again.'
          : 'User deactivated — ' +
            result.name +
            ' (' +
            result.email +
            ') can no longer sign in; ' +
            result.revokedSessions +
            ' session' +
            (result.revokedSessions === 1 ? '' : 's') +
            ' revoked.'
        : result.name + ' is already ' + (result.isActive ? 'active' : 'deactivated') + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

function staffRoleFromForm(formData: FormData): PlatformRole {
  const raw = text(formData, 'role').trim().toUpperCase();
  if (raw === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (raw === 'MODERATOR') return 'MODERATOR';
  return 'SUPPORT_ADMIN';
}

function staffMessage(result: PlatformStaffChange, granted: boolean): string {
  const roleLabel =
    result.role === 'SUPER_ADMIN' ? 'Super Admin' : result.role === 'MODERATOR' ? 'Moderator' : 'Support Admin';
  return granted
    ? result.changed
      ? 'Granted ' + roleLabel + ' to ' + result.name + ' (' + result.email + ').'
      : result.name + ' already has ' + roleLabel + '.'
    : result.changed
      ? 'Revoked ' + roleLabel + ' from ' + result.name + ' (' + result.email + ').'
      : result.name + ' does not have ' + roleLabel + '.';
}

export async function grantPlatformStaffRoleAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await grantPlatformStaffRole(session.userId, {
      email: text(formData, 'email'),
      role: staffRoleFromForm(formData)
    });
    revalidatePath('/platform/staff');
    revalidatePath('/platform/workspaces');
    revalidatePath('/platform/analytics');
    return { status: 'success', message: staffMessage(result, true) };
  } catch (error) {
    return toActionState(error);
  }
}

export async function revokePlatformStaffRoleAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await revokePlatformStaffRole(session.userId, {
      userId: text(formData, 'userId').trim(),
      role: staffRoleFromForm(formData)
    });
    revalidatePath('/platform/staff');
    revalidatePath('/platform/workspaces');
    revalidatePath('/platform/analytics');
    return { status: 'success', message: staffMessage(result, false) };
  } catch (error) {
    return toActionState(error);
  }
}

export async function deletePlatformWorkspaceAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await deleteWorkspacePermanently(session.userId, text(formData, 'workspaceId').trim());
    revalidatePath('/platform/workspaces');
    revalidatePath('/platform/analytics');
    revalidatePath('/platform/staff');
    revalidatePath('/platform/activity');
    return {
      status: 'success',
      message:
        'Workspace ' +
        result.workspaceName +
        ' permanently deleted (' +
        result.deletedRows +
        ' rows across ' +
        result.deletedTables +
        ' tables).'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function deletePlatformUserAction(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await deleteUserPermanently(session.userId, text(formData, 'userId').trim());
    revalidatePath('/platform/workspaces');
    revalidatePath('/platform/analytics');
    revalidatePath('/platform/staff');
    revalidatePath('/platform/activity');
    return {
      status: 'success',
      message:
        'Account ' +
        result.name +
        ' (' +
        result.email +
        ') permanently deleted' +
        (result.workspaceDeleted ? ' together with its empty personal workspace.' : '.')
    };
  } catch (error) {
    return toActionState(error);
  }
}

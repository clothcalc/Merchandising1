'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState, ValidationError } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import {
  createTnaTemplate,
  updateTnaTemplate,
  setTnaTemplateActive,
  regenerateTnaPlan,
  updateTnaActivity,
  type TnaTemplateLineInput
} from '@/lib/workflow/tna';
import {
  createFollowUpEntry,
  correctFollowUpEntry
} from '@/lib/workflow/followups';
import {
  createReminderRule,
  updateReminderRule,
  setReminderRuleActive,
  updateNotificationPreferences,
  markNotificationRead,
  markAllNotificationsRead,
  runWorkspaceNotificationScheduler
} from '@/lib/workflow/notifications';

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

function parseTemplateLines(formData: FormData): TnaTemplateLineInput[] {
  const raw = text(formData, 'lines').trim();
  if (!raw) {
    throw new ValidationError('Please check the highlighted fields.', {
      lines: 'Add at least one T&A activity.'
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError('Please check the highlighted fields.', {
      lines: 'Lines must be a valid JSON array of activity objects.'
    });
  }
  if (!Array.isArray(parsed)) {
    throw new ValidationError('Please check the highlighted fields.', {
      lines: 'Lines must be a valid JSON array of activity objects.'
    });
  }
  return parsed as TnaTemplateLineInput[];
}

// ---------------------------------------------------------------------------
// T&A templates
// ---------------------------------------------------------------------------

export async function createTnaTemplateAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const template = await createTnaTemplate(session.userId, workspaceId, {
      name: text(formData, 'name'),
      categoryId: text(formData, 'categoryId') || null,
      description: text(formData, 'description') || null,
      lines: parseTemplateLines(formData)
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'T&A template "' + template.name + '" created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateTnaTemplateAction(
  workspaceId: string,
  templateId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const template = await updateTnaTemplate(session.userId, workspaceId, templateId, {
      name: text(formData, 'name'),
      categoryId: text(formData, 'categoryId') || null,
      description: text(formData, 'description') || null,
      lines: parseTemplateLines(formData)
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'T&A template "' + template.name + '" updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function setTnaTemplateActiveAction(
  workspaceId: string,
  templateId: string,
  active: boolean,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await setTnaTemplateActive(session.userId, workspaceId, templateId, active);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: active ? 'T&A template activated.' : 'T&A template deactivated.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// T&A plans and activities
// ---------------------------------------------------------------------------

export async function regenerateTnaPlanAction(
  workspaceId: string,
  productionOrderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await regenerateTnaPlan(session.userId, workspaceId, productionOrderId, {
      templateId: text(formData, 'templateId') || null
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'T&A plan regenerated (' + result.activityCount + ' activities).'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateTnaActivityAction(
  workspaceId: string,
  activityId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateTnaActivity(session.userId, workspaceId, activityId, {
      plannedDate: text(formData, 'plannedDate'),
      revisedDate: text(formData, 'revisedDate'),
      actualDate: text(formData, 'actualDate'),
      status: (text(formData, 'status') || undefined) as 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED' | undefined,
      priority: (text(formData, 'priority') || undefined) as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | undefined,
      delayReason: text(formData, 'delayReason'),
      remarks: text(formData, 'remarks'),
      responsibleUserId: text(formData, 'responsibleUserId') || null,
      department: text(formData, 'department'),
      buyerApprovalState: (text(formData, 'buyerApprovalState') || undefined) as
        | 'NOT_REQUIRED'
        | 'PENDING'
        | 'SUBMITTED'
        | 'APPROVED'
        | 'REJECTED'
        | undefined,
      attachmentDocumentId: text(formData, 'attachmentDocumentId') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'T&A activity updated and history recorded.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Daily follow-ups
// ---------------------------------------------------------------------------

export async function createFollowUpEntryAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const entry = await createFollowUpEntry(session.userId, workspaceId, {
      orderId: text(formData, 'orderId'),
      productionOrderId: text(formData, 'productionOrderId') || null,
      category: text(formData, 'category'),
      subject: text(formData, 'subject'),
      discussion: text(formData, 'discussion'),
      personContacted: text(formData, 'personContacted') || null,
      nextAction: text(formData, 'nextAction') || null,
      nextFollowUpDate: text(formData, 'nextFollowUpDate') || null,
      responsibleUserId: text(formData, 'responsibleUserId') || null,
      attachmentDocumentId: text(formData, 'attachmentDocumentId') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Follow-up logged on the order timeline.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function correctFollowUpEntryAction(
  workspaceId: string,
  entryId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await correctFollowUpEntry(session.userId, workspaceId, entryId, {
      productionOrderId: text(formData, 'productionOrderId') || null,
      category: text(formData, 'category') || undefined,
      subject: text(formData, 'subject') || undefined,
      discussion: text(formData, 'discussion') || undefined,
      personContacted: text(formData, 'personContacted'),
      nextAction: text(formData, 'nextAction'),
      nextFollowUpDate: text(formData, 'nextFollowUpDate'),
      responsibleUserId: text(formData, 'responsibleUserId') || null,
      attachmentDocumentId: text(formData, 'attachmentDocumentId') || null,
      correctionReason: text(formData, 'correctionReason') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Correction saved as a new entry. The original follow-up is preserved.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Notifications, preferences and reminder rules
// ---------------------------------------------------------------------------

export async function markNotificationReadAction(
  workspaceId: string,
  notificationId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await markNotificationRead(session.userId, workspaceId, notificationId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Marked as read.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function markAllNotificationsReadAction(
  workspaceId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await markAllNotificationsRead(session.userId, workspaceId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: result.count + ' notification(s) marked as read.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateNotificationPreferencesAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateNotificationPreferences(session.userId, workspaceId, {
      inAppEnabled: checked(formData, 'inAppEnabled'),
      emailEnabled: checked(formData, 'emailEnabled'),
      whatsappEnabled: checked(formData, 'whatsappEnabled'),
      remindersEnabled: checked(formData, 'remindersEnabled'),
      escalationsEnabled: checked(formData, 'escalationsEnabled'),
      dailyDigestEnabled: checked(formData, 'dailyDigestEnabled'),
      digestHour: text(formData, 'digestHour')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Notification preferences saved.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createReminderRuleAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const rule = await createReminderRule(session.userId, workspaceId, {
      name: text(formData, 'name'),
      ruleType: text(formData, 'ruleType') as 'TNA_DUE',
      offsetDays: text(formData, 'offsetDays'),
      inAppEnabled: checked(formData, 'inAppEnabled'),
      emailEnabled: checked(formData, 'emailEnabled'),
      whatsappEnabled: checked(formData, 'whatsappEnabled'),
      escalateToManagers: checked(formData, 'escalateToManagers')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Reminder rule "' + rule.name + '" created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateReminderRuleAction(
  workspaceId: string,
  ruleId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const rule = await updateReminderRule(session.userId, workspaceId, ruleId, {
      name: text(formData, 'name'),
      ruleType: text(formData, 'ruleType') as 'TNA_DUE',
      offsetDays: text(formData, 'offsetDays'),
      inAppEnabled: checked(formData, 'inAppEnabled'),
      emailEnabled: checked(formData, 'emailEnabled'),
      whatsappEnabled: checked(formData, 'whatsappEnabled'),
      escalateToManagers: checked(formData, 'escalateToManagers')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Reminder rule "' + rule.name + '" updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function setReminderRuleActiveAction(
  workspaceId: string,
  ruleId: string,
  active: boolean,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await setReminderRuleActive(session.userId, workspaceId, ruleId, active);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: active ? 'Reminder rule activated.' : 'Reminder rule deactivated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function runNotificationSchedulerAction(
  workspaceId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await runWorkspaceNotificationScheduler(workspaceId, {
      actorUserId: session.userId
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message:
        'Scheduler run complete: ' + result.notificationsCreated + ' notification(s), ' +
        result.digestsCreated + ' digest(s), ' + result.duplicatesSkipped + ' duplicate(s) skipped' +
        (result.errors.length > 0 ? ' - ' + result.errors[0] : '.')
    };
  } catch (error) {
    return toActionState(error);
  }
}

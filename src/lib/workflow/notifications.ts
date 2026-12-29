import { Prisma } from 'gmms-prisma-sqlite';
import type { NotificationChannel, NotificationSeverity, ReminderRuleType } from 'gmms-prisma-sqlite';
import { z } from 'zod';
import { getSystemPrisma, withTenant } from '../prisma';
import { NotFoundError, SubscriptionAccessError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { isUniqueViolation, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import { getEntitlementSnapshot, type EntitlementFeature, type EntitlementSnapshot } from '../subscriptions/entitlements';
import type { WorkspaceAccess } from '../auth/access';
import { enqueueMail } from '../mail/outbox';
import { sendWhatsAppMessage } from '../mail/whatsapp';
import { logWorkflowEvent, requireWorkflowAccess } from './shared';
import { seedNotificationDefaults } from './defaults';
import { getTnaNotificationCandidates } from './tna';
import { getFollowUpNotificationCandidates } from './followups';
import {
  addDaysToDateString,
  daysBetweenDateStrings,
  parseDateOnly,
  todayInTimeZone
} from './tna-calc';

export const REMINDER_RULE_TYPES = [
  'TNA_DUE',
  'TNA_OVERDUE',
  'FOLLOWUP_DUE',
  'APPROVAL_DUE',
  'ESCALATION',
  'DAILY_DIGEST'
] as const;
export const NOTIFICATION_CHANNELS = ['IN_APP', 'EMAIL', 'WHATSAPP'] as const;

export type NotificationQuotaView = {
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
  periodStart: Date;
  periodEnd: Date;
  exhausted: boolean;
  message: string;
};

export function notificationMonthlyWindow(now: Date = new Date()): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return { start, end };
}

export function computeNotificationQuota(
  limit: number | null,
  used: number,
  now: Date = new Date()
): NotificationQuotaView {
  const { start, end } = notificationMonthlyWindow(now);
  if (limit === null) {
    return {
      limit: null,
      used,
      remaining: null,
      unlimited: true,
      periodStart: start,
      periodEnd: end,
      exhausted: false,
      message: 'Monthly notification volume is not capped on this plan (' + used + ' used this month).'
    };
  }
  const remaining = Math.max(limit - used, 0);
  const exhausted = remaining <= 0;
  return {
    limit,
    used,
    remaining,
    unlimited: false,
    periodStart: start,
    periodEnd: end,
    exhausted,
    message: exhausted
      ? 'Monthly notification limit reached (' + used + ' of ' + limit + ' used). Upgrade your plan or wait until next month.'
      : remaining + ' of ' + limit + ' notifications remaining this month.'
  };
}

export function assertNotificationQuota(
  limit: number | null,
  used: number,
  now: Date = new Date(),
  pending = 1
): NotificationQuotaView {
  const quota = computeNotificationQuota(limit, used, now);
  if (limit !== null && used + pending > limit) {
    const remaining = Math.max(limit - used, 0);
    throw new SubscriptionAccessError(
      'Monthly notification limit reached (' + used + ' of ' + limit + ' used, ' + remaining +
        ' remaining). Upgrade your plan or wait until next month.',
      'NOTIFICATION_QUOTA_EXCEEDED'
    );
  }
  return quota;
}

export function notificationLimitFromFeatures(
  features: Record<string, EntitlementFeature>
): number | null {
  const feature = features['notifications.monthly.max'];
  if (!feature || !feature.enabled || feature.limitValue === null) return null;
  return feature.limitValue;
}

export async function getNotificationQuota(
  access: WorkspaceAccess,
  now: Date = new Date()
): Promise<NotificationQuotaView> {
  const { start, end } = notificationMonthlyWindow(now);
  const used = await getSystemPrisma().notification.count({
    where: { workspaceId: access.workspace.id, createdAt: { gte: start, lt: end } }
  });
  return computeNotificationQuota(notificationLimitFromFeatures(access.entitlement.features), used, now);
}

// ---------------------------------------------------------------------------
// Notification inbox and preferences
// ---------------------------------------------------------------------------

export async function listNotifications(
  userId: string,
  workspaceId: string,
  options: { unreadOnly?: boolean; limit?: number } = {}
) {
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.read',
    feature: 'module.notifications'
  });
  const now = new Date();
  return withTenant(workspaceId, userId, async (tx) => {
    const where = {
      workspaceId,
      userId,
      ...(options.unreadOnly ? { readAt: null } : {})
    };
    const [items, unreadCount] = await Promise.all([
      tx.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: Math.min(Math.max(options.limit ?? 100, 1), 300)
      }),
      tx.notification.count({ where: { workspaceId, userId, readAt: null } })
    ]);
    const { start, end } = notificationMonthlyWindow(now);
    const used = await tx.notification.count({
      where: { workspaceId, createdAt: { gte: start, lt: end } }
    });
    return {
      items,
      unreadCount,
      quota: computeNotificationQuota(notificationLimitFromFeatures(access.entitlement.features), used, now)
    };
  });
}

export async function markNotificationRead(userId: string, workspaceId: string, notificationId: string) {
  requireUuid(notificationId, 'The notification could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.read',
    feature: 'module.notifications',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const notification = await tx.notification.findFirst({
      where: { id: notificationId, workspaceId, userId }
    });
    if (!notification) throw new NotFoundError('The notification could not be found.');
    if (notification.readAt) return notification;
    return tx.notification.update({ where: { id: notification.id }, data: { readAt: new Date() } });
  });
}

export async function markAllNotificationsRead(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.read',
    feature: 'module.notifications',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const result = await tx.notification.updateMany({
      where: { workspaceId, userId, readAt: null },
      data: { readAt: new Date() }
    });
    return { count: result.count };
  });
}

const preferenceSchema = z.object({
  inAppEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  whatsappEnabled: z.boolean().optional(),
  remindersEnabled: z.boolean().optional(),
  escalationsEnabled: z.boolean().optional(),
  dailyDigestEnabled: z.boolean().optional(),
  digestHour: z.preprocess(
    (value) =>
      value === '' || value === null || value === undefined
        ? undefined
        : typeof value === 'string'
          ? Number(value)
          : value,
    z
      .number({ invalid_type_error: 'Digest hour must be a whole number.' })
      .int('Digest hour must be a whole number.')
      .min(0, 'Digest hour must be between 0 and 23.')
      .max(23, 'Digest hour must be between 0 and 23.')
      .optional()
  )
});

export type NotificationPreferenceInput = z.input<typeof preferenceSchema>;

export async function getNotificationPreference(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.read',
    feature: 'module.notifications'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const existing = await tx.notificationPreference.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } }
    });
    if (existing) return existing;
    return tx.notificationPreference.create({
      data: { workspaceId, userId }
    });
  });
}

export async function updateNotificationPreferences(
  userId: string,
  workspaceId: string,
  input: NotificationPreferenceInput
) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.read',
    feature: 'module.notifications',
    mode: 'write'
  });
  const parsed = preferenceSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const update: Prisma.NotificationPreferenceUpdateInput = {};
    if (data.inAppEnabled !== undefined) update.inAppEnabled = data.inAppEnabled;
    if (data.emailEnabled !== undefined) update.emailEnabled = data.emailEnabled;
    if (data.whatsappEnabled !== undefined) update.whatsappEnabled = data.whatsappEnabled;
    if (data.remindersEnabled !== undefined) update.remindersEnabled = data.remindersEnabled;
    if (data.escalationsEnabled !== undefined) update.escalationsEnabled = data.escalationsEnabled;
    if (data.dailyDigestEnabled !== undefined) update.dailyDigestEnabled = data.dailyDigestEnabled;
    if (data.digestHour !== undefined) update.digestHour = data.digestHour;
    return tx.notificationPreference.upsert({
      where: { workspaceId_userId: { workspaceId, userId } },
      create: {
        workspaceId,
        userId,
        inAppEnabled: data.inAppEnabled ?? true,
        emailEnabled: data.emailEnabled ?? false,
        whatsappEnabled: data.whatsappEnabled ?? false,
        remindersEnabled: data.remindersEnabled ?? true,
        escalationsEnabled: data.escalationsEnabled ?? true,
        dailyDigestEnabled: data.dailyDigestEnabled ?? false,
        digestHour: data.digestHour ?? 8
      },
      update
    });
  });
}

// ---------------------------------------------------------------------------
// Reminder rules
// ---------------------------------------------------------------------------

export async function listReminderRules(userId: string, workspaceId: string) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.read',
    feature: 'module.notifications'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const count = await tx.reminderRule.count({ where: { workspaceId } });
    if (count === 0) await seedNotificationDefaults(tx, workspaceId, userId);
    return tx.reminderRule.findMany({
      where: { workspaceId },
      orderBy: [{ isSystem: 'desc' }, { ruleType: 'asc' }, { offsetDays: 'desc' }, { name: 'asc' }]
    });
  });
}

const ruleSchema = z.object({
  name: requiredText(160, 'Rule name'),
  ruleType: z.enum(REMINDER_RULE_TYPES),
  offsetDays: z.preprocess(
    (value) =>
      value === '' || value === null || value === undefined
        ? 0
        : typeof value === 'string'
          ? Number(value)
          : value,
    z
      .number({ invalid_type_error: 'Offset days must be a whole number.' })
      .int('Offset days must be a whole number.')
      .min(-30, 'Offset cannot be less than -30 days.')
      .max(365, 'Offset cannot exceed 365 days.')
  ),
  inAppEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  whatsappEnabled: z.boolean().optional(),
  escalateToManagers: z.boolean().optional()
});

export type ReminderRuleInput = z.input<typeof ruleSchema>;

export async function createReminderRule(userId: string, workspaceId: string, input: ReminderRuleInput) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.manage',
    feature: 'module.notifications',
    mode: 'write'
  });
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const rule = await tx.reminderRule.create({
        data: {
          workspaceId,
          name: data.name,
          ruleType: data.ruleType as ReminderRuleType,
          offsetDays: data.offsetDays,
          inAppEnabled: data.inAppEnabled ?? true,
          emailEnabled: data.emailEnabled ?? false,
          whatsappEnabled: data.whatsappEnabled ?? false,
          escalateToManagers: data.escalateToManagers ?? data.ruleType === 'ESCALATION',
          isActive: true,
          isSystem: false,
          createdBy: userId
        }
      });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.reminder_rule_created',
        eventType: 'REMINDER_RULE_CREATED',
        title: 'Reminder rule created',
        summary: rule.name + ' (' + rule.ruleType + ', offset ' + rule.offsetDays + 'd)',
        entityType: 'REMINDER_RULE',
        entityId: rule.id,
        afterData: {
          name: rule.name,
          ruleType: rule.ruleType,
          offsetDays: rule.offsetDays,
          isActive: rule.isActive
        }
      });
      return rule;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError('A reminder rule with this name and timing already exists.', {
        name: 'Choose a different rule name or timing.'
      });
    }
    throw error;
  }
}

const ruleUpdateSchema = ruleSchema.partial();

export async function updateReminderRule(
  userId: string,
  workspaceId: string,
  ruleId: string,
  input: Partial<ReminderRuleInput>
) {
  requireUuid(ruleId, 'The reminder rule could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.manage',
    feature: 'module.notifications',
    mode: 'write'
  });
  const parsed = ruleUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  try {
    return await withTenant(workspaceId, userId, async (tx) => {
      const existing = await tx.reminderRule.findFirst({ where: { id: ruleId, workspaceId } });
      if (!existing) throw new NotFoundError('The reminder rule could not be found in this workspace.');
      const update: Prisma.ReminderRuleUpdateInput = {};
      if (data.name !== undefined) update.name = data.name;
      if (data.ruleType !== undefined) update.ruleType = data.ruleType as ReminderRuleType;
      if (data.offsetDays !== undefined) update.offsetDays = data.offsetDays;
      if (data.inAppEnabled !== undefined) update.inAppEnabled = data.inAppEnabled;
      if (data.emailEnabled !== undefined) update.emailEnabled = data.emailEnabled;
      if (data.whatsappEnabled !== undefined) update.whatsappEnabled = data.whatsappEnabled;
      if (data.escalateToManagers !== undefined) update.escalateToManagers = data.escalateToManagers;
      const updated = await tx.reminderRule.update({ where: { id: existing.id }, data: update });
      await logWorkflowEvent(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workflow.reminder_rule_updated',
        eventType: 'REMINDER_RULE_UPDATED',
        title: 'Reminder rule updated',
        summary: updated.name + ' (' + updated.ruleType + ', offset ' + updated.offsetDays + 'd)',
        entityType: 'REMINDER_RULE',
        entityId: updated.id,
        beforeData: {
          name: existing.name,
          ruleType: existing.ruleType,
          offsetDays: existing.offsetDays,
          isActive: existing.isActive
        },
        afterData: {
          name: updated.name,
          ruleType: updated.ruleType,
          offsetDays: updated.offsetDays,
          isActive: updated.isActive
        }
      });
      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError('A reminder rule with this name and timing already exists.', {
        name: 'Choose a different rule name or timing.'
      });
    }
    throw error;
  }
}

export async function setReminderRuleActive(
  userId: string,
  workspaceId: string,
  ruleId: string,
  active: boolean
) {
  requireUuid(ruleId, 'The reminder rule could not be found.');
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.manage',
    feature: 'module.notifications',
    mode: 'write'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const existing = await tx.reminderRule.findFirst({ where: { id: ruleId, workspaceId } });
    if (!existing) throw new NotFoundError('The reminder rule could not be found in this workspace.');
    const updated = await tx.reminderRule.update({ where: { id: existing.id }, data: { isActive: active } });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.reminder_rule_status_changed',
      eventType: 'REMINDER_RULE_STATUS_CHANGED',
      title: active ? 'Reminder rule activated' : 'Reminder rule deactivated',
      summary: existing.name,
      entityType: 'REMINDER_RULE',
      entityId: existing.id,
      beforeData: { isActive: existing.isActive },
      afterData: { isActive: active }
    });
    return updated;
  });
}

// ---------------------------------------------------------------------------
// Scheduler, delivery, quota enforcement and digest jobs
// ---------------------------------------------------------------------------

export type SchedulerNotificationTrigger = {
  ruleId: string;
  ruleType: ReminderRuleType;
  entityType: 'TNA_ACTIVITY' | 'FOLLOW_UP_ENTRY';
  entityId: string;
  orderId: string | null;
  productionOrderId: string | null;
  bucketKey: string;
  notificationType: string;
  severity: NotificationSeverity;
  title: string;
  body: string;
  actionUrl: string;
  recipients: string[];
  escalate: boolean;
};

export type SchedulerRunResult = {
  workspaceId: string;
  today: string;
  timeZone: string;
  skippedReason: string | null;
  rulesEvaluated: number;
  candidatesEvaluated: number;
  notificationsCreated: number;
  deliveriesCreated: number;
  skipped: number;
  failed: number;
  duplicatesSkipped: number;
  emailsQueued: number;
  digestsCreated: number;
  quota: {
    limit: number | null;
    used: number;
    remaining: number | null;
    exhausted: boolean;
    message: string;
  };
  errors: string[];
};

type QueuedMail = {
  to: string;
  subject: string;
  text: string;
  category: string;
  workspaceId?: string;
};

type QueuedWhatsApp = {
  deliveryId: string;
  to: string;
  text: string;
};

type ActiveMember = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  roleKeys: string[];
};

type RuleRow = Prisma.ReminderRuleGetPayload<Record<string, never>>;
type PreferenceRow = Prisma.NotificationPreferenceGetPayload<Record<string, never>>;

const DEFAULT_PREFERENCE = {
  inAppEnabled: true,
  emailEnabled: false,
  whatsappEnabled: false,
  remindersEnabled: true,
  escalationsEnabled: true,
  dailyDigestEnabled: false,
  digestHour: 8
};

function activeMemberMaps(
  memberships: Array<{
    user: { id: string; email: string; name: string; phone: string | null; isActive: boolean };
    membershipRoles: Array<{ role: { key: string } }>;
  }>
): { byId: Map<string, ActiveMember>; managers: string[] } {
  const byId = new Map<string, ActiveMember>();
  const managers: string[] = [];
  for (const membership of memberships) {
    if (!membership.user.isActive) continue;
    const roleKeys = membership.membershipRoles.map((item) => item.role.key);
    byId.set(membership.user.id, {
      id: membership.user.id,
      email: membership.user.email,
      name: membership.user.name,
      phone: membership.user.phone ?? null,
      roleKeys
    });
    if (roleKeys.some((key) => key === 'owner' || key === 'individual_owner' || key === 'manager')) {
      managers.push(membership.user.id);
    }
  }
  return { byId, managers };
}

function isReminderRuleType(value: string): value is ReminderRuleType {
  return (REMINDER_RULE_TYPES as readonly string[]).includes(value);
}

function buildTriggers(params: {
  workspaceId: string;
  rules: RuleRow[];
  today: string;
  tnaCandidates: Awaited<ReturnType<typeof getTnaNotificationCandidates>>;
  followUpCandidates: Awaited<ReturnType<typeof getFollowUpNotificationCandidates>>;
  members: Map<string, ActiveMember>;
  managers: string[];
}): { triggers: SchedulerNotificationTrigger[]; candidatesEvaluated: number } {
  const { workspaceId, rules, today, tnaCandidates, followUpCandidates, members, managers } = params;
  const triggers: SchedulerNotificationTrigger[] = [];
  let candidatesEvaluated = 0;

  const activeManagers = managers.filter((id) => members.has(id));
  const addRecipients = (primary: string | null, escalate: boolean): string[] => {
    const set = new Set<string>();
    if (primary && members.has(primary)) set.add(primary);
    if (escalate) {
      for (const managerId of activeManagers) set.add(managerId);
    }
    return Array.from(set);
  };

  for (const rule of rules) {
    if (!rule.isActive || !isReminderRuleType(rule.ruleType)) continue;
    if (rule.ruleType === 'DAILY_DIGEST') continue;
    if (rule.inAppEnabled === false && rule.emailEnabled === false) continue;

    if (rule.ruleType === 'TNA_DUE') {
      const targetDate = addDaysToDateString(today, rule.offsetDays);
      for (const candidate of tnaCandidates) {
        candidatesEvaluated += 1;
        const { activity, view } = candidate;
        if (view.status === 'COMPLETED' || view.status === 'SKIPPED' || view.status === 'NOT_SCHEDULED') {
          continue;
        }
        if (view.effectiveDate !== targetDate) continue;
        const recipients = addRecipients(candidate.responsibleUserId, rule.escalateToManagers);
        if (recipients.length === 0) continue;
        const dueLabel =
          rule.offsetDays === 0
            ? 'today'
            : rule.offsetDays > 0
              ? 'in ' + rule.offsetDays + ' day' + (rule.offsetDays === 1 ? '' : 's')
              : rule.offsetDays + ' days';
        triggers.push({
          ruleId: rule.id,
          ruleType: rule.ruleType,
          entityType: 'TNA_ACTIVITY',
          entityId: activity.id,
          orderId: candidate.orderId,
          productionOrderId: candidate.productionOrderId,
          bucketKey: 'TNA_DUE:' + rule.offsetDays + ':' + view.effectiveDate,
          notificationType: 'TNA_DUE',
          severity: rule.offsetDays <= 0 ? 'WARNING' : 'INFO',
          title: 'T&A due ' + dueLabel + ': ' + activity.name,
          body:
            activity.name + ' (' + activity.code + ') for order ' + candidate.orderNo +
            ' / production ' + candidate.productionOrderNo + ' is due ' + dueLabel + ' on ' +
            view.effectiveDate + '.',
          actionUrl: '/app/' + workspaceId + '/tna/' + activity.id,
          recipients,
          escalate: rule.escalateToManagers
        });
      }
      continue;
    }

    if (rule.ruleType === 'TNA_OVERDUE') {
      const threshold = Math.max(rule.offsetDays, 0);
      for (const candidate of tnaCandidates) {
        candidatesEvaluated += 1;
        const { activity, view } = candidate;
        if (view.derivedStatus !== 'OVERDUE' || view.overdueDays < threshold) continue;
        const recipients = addRecipients(candidate.responsibleUserId, rule.escalateToManagers);
        if (recipients.length === 0) continue;
        triggers.push({
          ruleId: rule.id,
          ruleType: rule.ruleType,
          entityType: 'TNA_ACTIVITY',
          entityId: activity.id,
          orderId: candidate.orderId,
          productionOrderId: candidate.productionOrderId,
          bucketKey: 'TNA_OVERDUE:' + view.effectiveDate + ':' + today,
          notificationType: 'TNA_OVERDUE',
          severity: activity.isCritical ? 'CRITICAL' : 'WARNING',
          title: 'T&A overdue: ' + activity.name,
          body:
            activity.name + ' for order ' + candidate.orderNo + ' / production ' +
            candidate.productionOrderNo + ' is overdue by ' + view.overdueDays + ' day' +
            (view.overdueDays === 1 ? '' : 's') + ' (due ' + view.effectiveDate + ').' +
            (activity.delayReason ? ' Delay reason: ' + activity.delayReason : ''),
          actionUrl: '/app/' + workspaceId + '/tna/' + activity.id,
          recipients,
          escalate: rule.escalateToManagers
        });
      }
      continue;
    }

    if (rule.ruleType === 'ESCALATION') {
      const threshold = Math.max(rule.offsetDays, 1);
      for (const candidate of tnaCandidates) {
        candidatesEvaluated += 1;
        const { activity, view, riskEntry } = candidate;
        if (view.derivedStatus !== 'OVERDUE' || view.overdueDays < threshold) continue;
        if (view.status === 'COMPLETED' || view.status === 'SKIPPED') continue;
        const recipients = addRecipients(candidate.responsibleUserId, true);
        if (recipients.length === 0) continue;
        triggers.push({
          ruleId: rule.id,
          ruleType: rule.ruleType,
          entityType: 'TNA_ACTIVITY',
          entityId: activity.id,
          orderId: candidate.orderId,
          productionOrderId: candidate.productionOrderId,
          bucketKey: 'ESCALATION:' + view.effectiveDate + ':' + today,
          notificationType: 'TNA_ESCALATION',
          severity: 'CRITICAL',
          title: 'Escalation: ' + activity.name + ' overdue ' + view.overdueDays + 'd',
          body:
            'Critical-path follow-up needed. ' + activity.name + ' for order ' + candidate.orderNo +
            ' / production ' + candidate.productionOrderNo + ' is overdue by ' + view.overdueDays +
            ' day' + (view.overdueDays === 1 ? '' : 's') +
            (riskEntry?.criticalAtRisk ? ' and is flagged as blocking the shipment.' : '.'),
          actionUrl: '/app/' + workspaceId + '/tna/' + activity.id,
          recipients,
          escalate: true
        });
      }
      continue;
    }

    if (rule.ruleType === 'APPROVAL_DUE') {
      for (const candidate of tnaCandidates) {
        candidatesEvaluated += 1;
        const { activity, view } = candidate;
        if (activity.buyerApprovalState !== 'PENDING' && activity.buyerApprovalState !== 'SUBMITTED') {
          continue;
        }
        if (!view.effectiveDate) continue;
        if (view.status === 'COMPLETED' || view.status === 'SKIPPED') continue;
        const daysUntil = daysBetweenDateStrings(today, view.effectiveDate);
        if (daysUntil > rule.offsetDays) continue;
        const recipients = addRecipients(candidate.responsibleUserId, rule.escalateToManagers);
        if (recipients.length === 0) continue;
        triggers.push({
          ruleId: rule.id,
          ruleType: rule.ruleType,
          entityType: 'TNA_ACTIVITY',
          entityId: activity.id,
          orderId: candidate.orderId,
          productionOrderId: candidate.productionOrderId,
          bucketKey: 'APPROVAL_DUE:' + view.effectiveDate + ':' + today,
          notificationType: 'APPROVAL_DUE',
          severity: 'WARNING',
          title: 'Buyer approval pending: ' + activity.name,
          body:
            'Approval for ' + activity.name + ' on order ' + candidate.orderNo + ' / production ' +
            candidate.productionOrderNo + ' is ' +
            (daysUntil < 0
              ? 'overdue by ' + Math.abs(daysUntil) + ' day(s)'
              : 'due on ' + view.effectiveDate) +
            '. State: ' + activity.buyerApprovalState + '.',
          actionUrl: '/app/' + workspaceId + '/tna/' + activity.id,
          recipients,
          escalate: rule.escalateToManagers
        });
      }
      continue;
    }

    if (rule.ruleType === 'FOLLOWUP_DUE') {
      for (const candidate of followUpCandidates) {
        candidatesEvaluated += 1;
        if (!candidate.dueDate || candidate.daysUntil === null) continue;
        if (candidate.daysUntil > rule.offsetDays) continue;
        const recipients = addRecipients(candidate.responsibleUserId, rule.escalateToManagers);
        if (recipients.length === 0) continue;
        const overdue = candidate.daysUntil < 0;
        triggers.push({
          ruleId: rule.id,
          ruleType: rule.ruleType,
          entityType: 'FOLLOW_UP_ENTRY',
          entityId: candidate.entry.id,
          orderId: candidate.orderId,
          productionOrderId: candidate.productionOrderId,
          bucketKey: 'FOLLOWUP_DUE:' + candidate.dueDate + ':' + today,
          notificationType: 'FOLLOWUP_DUE',
          severity: overdue ? 'WARNING' : 'INFO',
          title: (overdue ? 'Follow-up overdue: ' : 'Follow-up due: ') + candidate.entry.subject,
          body:
            'Follow-up "' + candidate.entry.subject + '" for order ' + candidate.orderNo +
            (candidate.productionOrderNo ? ' / production ' + candidate.productionOrderNo : '') +
            (overdue
              ? ' is overdue by ' + Math.abs(candidate.daysUntil) + ' day(s)'
              : ' is due on ' + candidate.dueDate) +
            '.' + (candidate.entry.nextAction ? ' Next action: ' + candidate.entry.nextAction : ''),
          actionUrl: '/app/' + workspaceId + '/orders/' + candidate.orderId,
          recipients,
          escalate: rule.escalateToManagers
        });
      }
    }
  }

  return { triggers, candidatesEvaluated };
}

async function processWorkspaceNotifications(
  tx: Prisma.TransactionClient,
  params: {
    workspaceId: string;
    actorUserId: string;
    timeZone: string;
    now: Date;
    snapshot: EntitlementSnapshot;
    forceDigest: boolean;
  }
): Promise<{ result: Omit<SchedulerRunResult, 'emailsQueued'>; mails: QueuedMail[]; whatsapps: QueuedWhatsApp[] }> {
  const { workspaceId, actorUserId, timeZone, now, snapshot, forceDigest } = params;
  const today = todayInTimeZone(timeZone, now);
  const errors: string[] = [];
  const mails: QueuedMail[] = [];
  const whatsapps: QueuedWhatsApp[] = [];

  let ruleCount = await tx.reminderRule.count({ where: { workspaceId } });
  if (ruleCount === 0) {
    await seedNotificationDefaults(tx, workspaceId, actorUserId);
    ruleCount = await tx.reminderRule.count({ where: { workspaceId } });
  }
  const rules = await tx.reminderRule.findMany({
    where: { workspaceId, isActive: true },
    orderBy: [{ ruleType: 'asc' }, { offsetDays: 'asc' }, { id: 'asc' }]
  });

  const memberships = await tx.workspaceMembership.findMany({
    where: { workspaceId, status: 'ACTIVE' },
    include: {
      user: { select: { id: true, email: true, name: true, phone: true, isActive: true } },
      membershipRoles: { include: { role: { select: { key: true } } } }
    }
  });
  const { byId: members, managers } = activeMemberMaps(memberships);

  const preferences = await tx.notificationPreference.findMany({ where: { workspaceId } });
  const prefMap = new Map<string, PreferenceRow>(preferences.map((pref) => [pref.userId, pref]));

  const tnaEnabled = snapshot.features['module.tna']?.enabled === true;
  const tnaCandidates = tnaEnabled ? await getTnaNotificationCandidates(tx, workspaceId, today) : [];
  const followUpCandidates = tnaEnabled
    ? await getFollowUpNotificationCandidates(tx, workspaceId, today)
    : [];

  const { triggers, candidatesEvaluated } = buildTriggers({
    workspaceId,
    rules,
    today,
    tnaCandidates,
    followUpCandidates,
    members,
    managers
  });

  const quotaLimit = notificationLimitFromFeatures(snapshot.features);
  const window = notificationMonthlyWindow(now);
  let usedCount = await tx.notification.count({
    where: { workspaceId, createdAt: { gte: window.start, lt: window.end } }
  });

  let notificationsCreated = 0;
  let deliveriesCreated = 0;
  let skipped = 0;
  let failed = 0;
  let duplicatesSkipped = 0;
  const quotaError = (): string => {
    const remaining = quotaLimit === null ? 0 : Math.max(quotaLimit - usedCount, 0);
    return (
      'Monthly notification limit reached (' + usedCount + ' of ' + quotaLimit + ' used, ' +
      remaining + ' remaining). Upgrade your plan or wait until next month.'
    );
  };

  for (const trigger of triggers) {
    const rule = rules.find((item) => item.id === trigger.ruleId);
    const channels: NotificationChannel[] = [];
    if (rule?.inAppEnabled) channels.push('IN_APP');
    if (rule?.emailEnabled) channels.push('EMAIL');
    if (rule?.whatsappEnabled) channels.push('WHATSAPP');
    for (const recipientId of trigger.recipients) {
      const member = members.get(recipientId);
      if (!member) continue;
      const pref = prefMap.get(recipientId) ?? DEFAULT_PREFERENCE;

      for (const channel of channels) {
        const deliveryDedupeKey =
          workspaceId + '/' + trigger.ruleId + '/' + trigger.entityType + '/' + trigger.entityId + '/' +
          recipientId + '/' + channel + '/' + trigger.bucketKey;
        const notificationDedupeKey =
          trigger.ruleId + '/' + trigger.entityType + '/' + trigger.entityId + '/' + channel + '/' +
          trigger.bucketKey;
        try {
          const existingDelivery = await tx.notificationDelivery.findUnique({
            where: { dedupeKey: deliveryDedupeKey },
            select: { id: true }
          });
          if (existingDelivery) {
            duplicatesSkipped += 1;
            continue;
          }

          let skipReason: string | null = null;
          if (trigger.escalate) {
            if (!pref.escalationsEnabled) skipReason = 'Skipped by recipient escalation preference.';
          } else if (!pref.remindersEnabled) {
            skipReason = 'Skipped by recipient reminder preference.';
          }
          if (!skipReason) {
            if (channel === 'IN_APP' && !pref.inAppEnabled) {
              skipReason = 'Skipped by recipient in-app preference.';
            }
            if (channel === 'EMAIL' && !pref.emailEnabled) {
              skipReason = 'Skipped by recipient email preference.';
            }
            if (channel === 'WHATSAPP' && !pref.whatsappEnabled) {
              skipReason = 'Skipped by recipient WhatsApp preference.';
            }
          }
          if (!skipReason && channel === 'EMAIL' && !member.email) {
            skipReason = 'Recipient has no email address.';
          }
          if (!skipReason && channel === 'WHATSAPP' && !member.phone) {
            skipReason = 'Recipient has no phone number.';
          }

          if (skipReason) {
            await tx.notificationDelivery.create({
              data: {
                workspaceId,
                ruleId: trigger.ruleId,
                channel,
                status: 'SKIPPED',
                entityType: trigger.entityType,
                entityId: trigger.entityId,
                recipientUserId: recipientId,
                bucketKey: trigger.bucketKey,
                dedupeKey: deliveryDedupeKey,
                attempts: 1,
                error: skipReason,
                processedAt: new Date(now)
              }
            });
            deliveriesCreated += 1;
            skipped += 1;
            continue;
          }

          if (channel === 'IN_APP') {
            if (quotaLimit !== null && usedCount >= quotaLimit) {
              const message = quotaError();
              await tx.notificationDelivery.create({
                data: {
                  workspaceId,
                  ruleId: trigger.ruleId,
                  channel: 'IN_APP',
                  status: 'SKIPPED',
                  entityType: trigger.entityType,
                  entityId: trigger.entityId,
                  recipientUserId: recipientId,
                  bucketKey: trigger.bucketKey,
                  dedupeKey: deliveryDedupeKey,
                  attempts: 1,
                  error: message,
                  processedAt: new Date(now)
                }
              });
              deliveriesCreated += 1;
              skipped += 1;
              if (!errors.includes(message)) errors.push(message);
              continue;
            }
            let notificationId: string | null = null;
            const existingNotification = await tx.notification.findUnique({
              where: {
                workspaceId_userId_dedupeKey: {
                  workspaceId,
                  userId: recipientId,
                  dedupeKey: notificationDedupeKey
                }
              },
              select: { id: true }
            });
            if (existingNotification) {
              notificationId = existingNotification.id;
            } else {
              const notification = await tx.notification.create({
                data: {
                  workspaceId,
                  userId: recipientId,
                  type: trigger.notificationType,
                  severity: trigger.severity,
                  title: trigger.title,
                  body: trigger.body,
                  entityType: trigger.entityType,
                  entityId: trigger.entityId,
                  orderId: trigger.orderId,
                  productionOrderId: trigger.productionOrderId,
                  actionUrl: trigger.actionUrl,
                  dedupeKey: notificationDedupeKey
                }
              });
              notificationId = notification.id;
              notificationsCreated += 1;
              usedCount += 1;
            }
            await tx.notificationDelivery.create({
              data: {
                workspaceId,
                ruleId: trigger.ruleId,
                channel: 'IN_APP',
                status: 'SENT',
                entityType: trigger.entityType,
                entityId: trigger.entityId,
                recipientUserId: recipientId,
                bucketKey: trigger.bucketKey,
                dedupeKey: deliveryDedupeKey,
                notificationId,
                attempts: 1,
                processedAt: new Date(now)
              }
            });
            deliveriesCreated += 1;
          } else if (channel === 'EMAIL') {
            const mailText =
              'Hello ' + member.name + ',\n\n' + trigger.body + '\n\nOpen in GMMS: ' +
              (process.env.APP_URL ?? '') + trigger.actionUrl + '\n';
            await tx.notificationDelivery.create({
              data: {
                workspaceId,
                ruleId: trigger.ruleId,
                channel: 'EMAIL',
                status: 'SENT',
                entityType: trigger.entityType,
                entityId: trigger.entityId,
                recipientUserId: recipientId,
                bucketKey: trigger.bucketKey,
                dedupeKey: deliveryDedupeKey,
                attempts: 1,
                processedAt: new Date(now),
                payload: {
                  to: member.email,
                  subject: '[GMMS] ' + trigger.title,
                  text: mailText,
                  category: 'NOTIFICATION_REMINDER'
                } as Prisma.InputJsonValue
              }
            });
            deliveriesCreated += 1;
            mails.push({
              to: member.email,
              subject: '[GMMS] ' + trigger.title,
              text: mailText,
              category: 'NOTIFICATION_REMINDER',
              workspaceId
            });
          } else {
            // WHATSAPP: delivery is attempted after the tenant transaction commits.
            const whatsappText =
              trigger.title + '\n' + trigger.body +
              (trigger.actionUrl ? '\n' + (process.env.APP_URL ?? '') + trigger.actionUrl : '');
            const whatsappPhone = member.phone ?? '';
            const delivery = await tx.notificationDelivery.create({
              data: {
                workspaceId,
                ruleId: trigger.ruleId,
                channel: 'WHATSAPP',
                status: 'PENDING',
                entityType: trigger.entityType,
                entityId: trigger.entityId,
                recipientUserId: recipientId,
                bucketKey: trigger.bucketKey,
                dedupeKey: deliveryDedupeKey,
                attempts: 0,
                nextAttemptAt: new Date(now),
                payload: { to: whatsappPhone, text: whatsappText } as Prisma.InputJsonValue
              }
            });
            deliveriesCreated += 1;
            whatsapps.push({ deliveryId: delivery.id, to: whatsappPhone, text: whatsappText });
          }
        } catch (error) {
          if (isUniqueViolation(error)) {
            duplicatesSkipped += 1;
            continue;
          }
          failed += 1;
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }
    }
  }

  // Daily digest jobs: unique per workspace/user/date so repeated runs are idempotent.
  let digestsCreated = 0;
  if (snapshot.features['module.notifications']?.enabled) {
    const digestUsers = memberships.filter((membership) => {
      if (!membership.user.isActive) return false;
      const pref = prefMap.get(membership.user.id);
      return pref?.dailyDigestEnabled === true;
    });
    let localHour: number;
    try {
      localHour = Number(
        new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now)
      );
    } catch {
      localHour = now.getUTCHours();
    }
    for (const membership of digestUsers) {
      const pref = prefMap.get(membership.user.id);
      if (!pref) continue;
      if (!forceDigest && localHour < pref.digestHour) continue;
      const digestDate = parseDateOnly(today);
      if (!digestDate) continue;
      try {
        const existing = await tx.notificationDigest.findUnique({
          where: {
            workspaceId_userId_digestDate: {
              workspaceId,
              userId: membership.user.id,
              digestDate
            }
          },
          select: { id: true }
        });
        if (existing) {
          duplicatesSkipped += 1;
          continue;
        }
        const unread = await tx.notification.count({
          where: { workspaceId, userId: membership.user.id, readAt: null }
        });
        await tx.notificationDigest.create({
          data: {
            workspaceId,
            userId: membership.user.id,
            digestDate,
            notificationCount: unread,
            status: 'SENT',
            sentAt: new Date(now)
          }
        });
        digestsCreated += 1;
        if (pref.emailEnabled && membership.user.email) {
          mails.push({
            to: membership.user.email,
            subject: '[GMMS] Daily notification digest - ' + today,
            text:
              'Hello ' + membership.user.name + ',\n\nYou have ' + unread +
              ' unread notification' + (unread === 1 ? '' : 's') + ' in GMMS.\n\nOpen GMMS: ' +
              (process.env.APP_URL ?? '') + '/app/' + workspaceId + '/notifications\n',
            category: 'NOTIFICATION_DIGEST',
            workspaceId
          });
        }
      } catch (error) {
        if (isUniqueViolation(error)) {
          duplicatesSkipped += 1;
          continue;
        }
        failed += 1;
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
  }

  const quota = computeNotificationQuota(quotaLimit, usedCount, now);
  return {
    result: {
      workspaceId,
      today,
      timeZone,
      skippedReason: null,
      rulesEvaluated: rules.length,
      candidatesEvaluated,
      notificationsCreated,
      deliveriesCreated,
      skipped,
      failed,
      duplicatesSkipped,
      digestsCreated,
      quota: {
        limit: quota.limit,
        used: quota.used,
        remaining: quota.remaining,
        exhausted: quota.exhausted,
        message: quota.message
      },
      errors
    },
    mails,
    whatsapps
  };
}

function emptyRun(
  workspaceId: string,
  today: string,
  timeZone: string,
  reason: string | null,
  quotaMessage = 'Scheduler skipped.'
): SchedulerRunResult {
  return {
    workspaceId,
    today,
    timeZone,
    skippedReason: reason,
    rulesEvaluated: 0,
    candidatesEvaluated: 0,
    notificationsCreated: 0,
    deliveriesCreated: 0,
    skipped: 0,
    failed: 0,
    duplicatesSkipped: 0,
    emailsQueued: 0,
    digestsCreated: 0,
    quota: { limit: null, used: 0, remaining: null, exhausted: false, message: quotaMessage },
    errors: []
  };
}

export async function runWorkspaceNotificationScheduler(
  workspaceId: string,
  options: { now?: Date; actorUserId?: string; forceDigest?: boolean } = {}
): Promise<SchedulerRunResult> {
  requireUuid(workspaceId, 'The workspace could not be found.');
  const now = options.now ?? new Date();
  const system = getSystemPrisma();
  const workspace = await system.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, status: true, timezone: true }
  });
  if (!workspace) throw new NotFoundError('The workspace could not be found.');
  const snapshot = await getEntitlementSnapshot(system, workspaceId, now);
  const timeZone = workspace.timezone || 'UTC';
  const today = todayInTimeZone(timeZone, now);

  if (workspace.status !== 'ACTIVE') {
    return emptyRun(workspaceId, today, timeZone, 'Workspace is not active.');
  }
  if (!snapshot.access.automation) {
    if (options.actorUserId) {
      throw new SubscriptionAccessError(
        'This workspace is not currently allowed to run automation. Subscription: ' +
          snapshot.access.subscriptionStatus + '.',
        'SUBSCRIPTION_ACCESS'
      );
    }
    return emptyRun(workspaceId, today, timeZone, 'Subscription policy does not allow automation.');
  }
  if (!snapshot.features['module.notifications']?.enabled) {
    if (options.actorUserId) {
      throw new SubscriptionAccessError(
        'The module.notifications feature is not enabled on this workspace plan.',
        'FEATURE_NOT_ENABLED'
      );
    }
    return emptyRun(workspaceId, today, timeZone, 'Notification module is not enabled on the workspace plan.');
  }

  let tenantActorId: string | null = options.actorUserId ?? null;
  if (options.actorUserId) {
    const access = await requireWorkflowAccess(options.actorUserId, workspaceId, {
      permission: 'notification.manage',
      feature: 'module.notifications',
      mode: 'write'
    });
    tenantActorId = access.userId;
  } else {
    const membership = await system.workspaceMembership.findFirst({
      where: { workspaceId, status: 'ACTIVE', user: { isActive: true } },
      orderBy: { createdAt: 'asc' },
      select: { userId: true }
    });
    if (!membership) {
      return emptyRun(workspaceId, today, timeZone, 'No active workspace member is available for the tenant context.');
    }
    tenantActorId = membership.userId;
  }
  if (!tenantActorId) {
    return emptyRun(workspaceId, today, timeZone, 'No active workspace member is available for the tenant context.');
  }
  const actorUserId = tenantActorId;

  let mails: QueuedMail[] = [];
  let whatsapps: QueuedWhatsApp[] = [];
  let resultWithoutMails: Omit<SchedulerRunResult, 'emailsQueued'>;
  try {
    const processed = await withTenant(workspaceId, actorUserId, (tx) =>
      processWorkspaceNotifications(tx, {
        workspaceId,
        actorUserId,
        timeZone,
        now,
        snapshot,
        forceDigest: options.forceDigest ?? false
      })
    );
    resultWithoutMails = processed.result;
    mails = processed.mails;
    whatsapps = processed.whatsapps;
  } catch (error) {
    if (options.actorUserId) throw error;
    return {
      ...emptyRun(workspaceId, today, timeZone, null),
      failed: 1,
      errors: [error instanceof Error ? error.message : String(error)]
    };
  }

  let emailsQueued = 0;
  for (const mail of mails) {
    try {
      await enqueueMail(mail, system);
      emailsQueued += 1;
    } catch (error) {
      resultWithoutMails.errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  // WhatsApp deliveries are attempted after the tenant transaction commits so a
  // slow or failing relay never holds a database transaction open.
  for (const message of whatsapps) {
    try {
      const sent = await sendWhatsAppMessage({ to: message.to, text: message.text });
      await system.notificationDelivery.updateMany({
        where: { id: message.deliveryId, workspaceId },
        data: {
          status: 'SENT',
          attempts: 1,
          error: null,
          processedAt: new Date(now),
          nextAttemptAt: null
        }
      });
      void sent;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await system.notificationDelivery.updateMany({
        where: { id: message.deliveryId, workspaceId },
        data: {
          status: 'FAILED',
          attempts: 1,
          error: detail.slice(0, 1000),
          processedAt: new Date(now),
          nextAttemptAt: new Date(now.getTime() + NOTIFICATION_RETRY_BASE_MINUTES * 60_000)
        }
      });
      resultWithoutMails.failed += 1;
      if (!resultWithoutMails.errors.includes(detail)) resultWithoutMails.errors.push(detail);
    }
  }
  return { ...resultWithoutMails, emailsQueued };
}

export const MAX_NOTIFICATION_ATTEMPTS = 5;
export const NOTIFICATION_RETRY_BASE_MINUTES = 5;

export type NotificationRetryResult = {
  picked: number;
  sent: number;
  failed: number;
  exhausted: number;
};

/**
 * Retries FAILED external notification deliveries (EMAIL and WHATSAPP) that
 * carry a stored payload. Attempts are bounded and spaced with a linear
 * backoff; once MAX_NOTIFICATION_ATTEMPTS is reached the delivery stays FAILED
 * with no further automatic retry.
 */
export async function retryFailedNotificationDeliveries(
  options: { now?: Date; limit?: number; workspaceId?: string } = {}
): Promise<NotificationRetryResult> {
  const system = getSystemPrisma();
  const now = options.now ?? new Date();
  const maxAttempts = MAX_NOTIFICATION_ATTEMPTS;
  const due = await system.notificationDelivery.findMany({
    where: {
      ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
      status: 'FAILED',
      channel: { in: ['EMAIL', 'WHATSAPP'] },
      attempts: { lt: maxAttempts },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }]
    },
    orderBy: [{ createdAt: 'asc' }],
    take: options.limit ?? 50
  });
  let sent = 0;
  let failed = 0;
  let exhausted = 0;
  for (const delivery of due) {
    const attempts = delivery.attempts + 1;
    const payload = (delivery.payload ?? {}) as { to?: string; text?: string; subject?: string; category?: string };
    try {
      if (!payload.to || !payload.text) throw new Error('Delivery payload is missing recipient details.');
      if (delivery.channel === 'WHATSAPP') {
        await sendWhatsAppMessage({ to: payload.to, text: payload.text });
      } else {
        await enqueueMail(
          {
            to: payload.to,
            subject: payload.subject ?? '[GMMS] Notification',
            text: payload.text,
            category: payload.category ?? 'NOTIFICATION_RETRY',
            workspaceId: delivery.workspaceId
          },
          system
        );
      }
      await system.notificationDelivery.update({
        where: { id: delivery.id },
        data: { status: 'SENT', attempts, error: null, processedAt: now, nextAttemptAt: null }
      });
      sent += 1;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const terminal = attempts >= maxAttempts;
      await system.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: 'FAILED',
          attempts,
          error: detail.slice(0, 1000),
          processedAt: now,
          nextAttemptAt: terminal ? null : new Date(now.getTime() + NOTIFICATION_RETRY_BASE_MINUTES * attempts * 60_000)
        }
      });
      if (terminal) exhausted += 1;
      failed += 1;
    }
  }
  return { picked: due.length, sent, failed, exhausted };
}

export async function runNotificationScheduler(
  options: { workspaceId?: string; now?: Date; actorUserId?: string; forceDigest?: boolean } = {}
): Promise<{
  runs: SchedulerRunResult[];
  totals: {
    workspaces: number;
    notificationsCreated: number;
    digestsCreated: number;
    emailsQueued: number;
    duplicatesSkipped: number;
  };
}> {
  const workspaceIds: string[] = [];
  if (options.workspaceId) {
    workspaceIds.push(options.workspaceId);
  } else {
    const workspaces = await getSystemPrisma().workspace.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true },
      orderBy: { createdAt: 'asc' }
    });
    for (const workspace of workspaces) workspaceIds.push(workspace.id);
  }
  const runs: SchedulerRunResult[] = [];
  for (const workspaceId of workspaceIds) {
    try {
      runs.push(
        await runWorkspaceNotificationScheduler(workspaceId, {
          now: options.now,
          actorUserId: options.workspaceId ? options.actorUserId : undefined,
          forceDigest: options.forceDigest
        })
      );
    } catch (error) {
      if (options.workspaceId) throw error;
      const timeZone = 'UTC';
      const now = options.now ?? new Date();
      runs.push({
        ...emptyRun(workspaceId, todayInTimeZone(timeZone, now), timeZone, null),
        failed: 1,
        errors: [error instanceof Error ? error.message : String(error)]
      });
    }
  }
  return {
    runs,
    totals: {
      workspaces: runs.length,
      notificationsCreated: runs.reduce((sum, run) => sum + run.notificationsCreated, 0),
      digestsCreated: runs.reduce((sum, run) => sum + run.digestsCreated, 0),
      emailsQueued: runs.reduce((sum, run) => sum + run.emailsQueued, 0),
      duplicatesSkipped: runs.reduce((sum, run) => sum + run.duplicatesSkipped, 0)
    }
  };
}

export async function listNotificationDeliveries(
  userId: string,
  workspaceId: string,
  limit = 100
) {
  await requireWorkflowAccess(userId, workspaceId, {
    permission: 'notification.read',
    feature: 'module.notifications'
  });
  return withTenant(workspaceId, userId, async (tx) =>
    tx.notificationDelivery.findMany({
      where: { workspaceId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 300)
    })
  );
}

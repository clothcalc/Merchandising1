import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  REMINDER_RULE_TYPES,
  getNotificationPreference,
  listNotificationDeliveries,
  listNotifications,
  listReminderRules
} from '@/lib/workflow/notifications';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { CheckboxField, SelectField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import {
  createReminderRuleAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
  runNotificationSchedulerAction,
  setReminderRuleActiveAction as setRuleActiveAction,
  updateNotificationPreferencesAction
} from '@/app/actions/phase3';

export const metadata: Metadata = { title: 'Notifications' };

function severityTone(severity: string): string {
  if (severity === 'CRITICAL') return 'border-red/20 bg-redSoft text-red';
  if (severity === 'WARNING') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  return 'border-line bg-surface2 text-muted';
}

export default async function NotificationsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'notification.read', 'module.notifications')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const canManage = canWorkflowPage(access, 'notification.manage', 'module.notifications', 'write');
  const canSelfManage = canWorkflowPage(access, 'notification.read', 'module.notifications', 'write');
  const [inbox, preference, rules, deliveries] = await Promise.all([
    listNotifications(session.userId, workspaceId, { limit: 150 }),
    getNotificationPreference(session.userId, workspaceId),
    listReminderRules(session.userId, workspaceId),
    canManage ? listNotificationDeliveries(session.userId, workspaceId, 25) : Promise.resolve([])
  ]);
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const unreadItems = inbox.items.filter((item) => item.readAt === null);
  const quota = inbox.quota;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Alerts and reminders"
        title="Notifications"
        description="In-app reminders for T&A due dates, overdue activities, buyer approvals, escalations and daily follow-ups. Email delivery is queued through the outbox adapter."
        actions={
          <>
            {canSelfManage && inbox.unreadCount > 0 ? (
              <InlineActionForm action={markAllNotificationsReadAction.bind(null, workspaceId)} label="Mark all read" pendingText="Saving." />
            ) : null}
            {canManage ? (
              <InlineActionForm
                action={runNotificationSchedulerAction.bind(null, workspaceId)}
                label="Run reminder job now"
                pendingText="Running."
                confirmMessage="Run the reminder scheduler for this workspace now? Repeated runs are idempotent."
              />
            ) : null}
          </>
        }
      />

      <section className="grid gap-4 md:grid-cols-3">
        <div className="gmms-card p-5">
          <p className="gmms-label">Unread</p>
          <p className="mt-1 font-display text-3xl font-semibold text-ink">{inbox.unreadCount}</p>
          <p className="mt-2 text-xs text-faint">Only you can see your notifications in this workspace.</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Monthly notification quota</p>
          <p className="mt-1 font-display text-3xl font-semibold text-ink">
            {quota.limit === null ? quota.used + ' used' : quota.used + ' / ' + quota.limit}
          </p>
          <p className="mt-2 text-xs text-faint">{quota.message}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Reminder rules</p>
          <p className="mt-1 font-display text-3xl font-semibold text-ink">{rules.filter((rule) => rule.isActive).length}</p>
          <p className="mt-2 text-xs text-faint">{rules.length} configured, {rules.filter((rule) => rule.isActive).length} active.</p>
        </div>
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Inbox</h2>
            <p className="mt-1 text-xs text-faint">Newest first - unread notifications are listed first in the count above</p>
          </div>
          <span className="gmms-chip">{inbox.items.length} loaded</span>
        </div>
        {inbox.items.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted sm:px-6">
            No notifications yet. Reminders appear here when the scheduler runs and finds due or overdue work.
          </p>
        ) : (
          <ul className="divide-y divide-line/70">
            {inbox.items.map((item) => (
              <li key={item.id} className={item.readAt ? 'px-5 py-4 sm:px-6' : 'bg-accentSoft/30 px-5 py-4 sm:px-6'}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + severityTone(item.severity)}>
                        {statusLabel(item.severity)}
                      </span>
                      <span className="text-xs text-faint">{statusLabel(item.type)}</span>
                      {item.readAt === null ? <span className="text-[11px] font-semibold text-accent">Unread</span> : null}
                    </div>
                    <p className="mt-2 text-sm font-semibold text-ink">{item.title}</p>
                    <p className="mt-1 whitespace-pre-line text-xs leading-5 text-muted">{item.body}</p>
                    <p className="mt-1 text-[11px] text-faint">{formatDateTime(item.createdAt, timezone)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {item.actionUrl ? (
                      <Link href={item.actionUrl} className="gmms-button-secondary gmms-button-small">Open</Link>
                    ) : null}
                    {canSelfManage && item.readAt === null ? (
                      <InlineActionForm
                        action={markNotificationReadAction.bind(null, workspaceId, item.id)}
                        label="Mark read"
                        pendingText="Saving."
                      />
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="gmms-card p-5 sm:p-6">
          <h2 className="font-display text-xl tracking-tight text-ink">My notification preferences</h2>
          <p className="mt-1 text-xs text-faint">These preferences apply to your membership in this workspace.</p>
          <ActionForm action={updateNotificationPreferencesAction.bind(null, workspaceId)} className="mt-5 space-y-4">
            <CheckboxField name="inAppEnabled" label="In-app notifications" description="Show reminders in your GMMS inbox." defaultChecked={preference.inAppEnabled} />
            <CheckboxField name="emailEnabled" label="Email notifications" description="Queue reminder emails through the mail outbox." defaultChecked={preference.emailEnabled} />
            <CheckboxField name="whatsappEnabled" label="WhatsApp notifications" description="Queue WhatsApp messages through the configured relay when your profile has a phone number." defaultChecked={preference.whatsappEnabled} />
            <CheckboxField name="remindersEnabled" label="Reminder rules" description="Receive due and overdue reminders." defaultChecked={preference.remindersEnabled} />
            <CheckboxField name="escalationsEnabled" label="Escalations" description="Receive escalation alerts when work is overdue." defaultChecked={preference.escalationsEnabled} />
            <CheckboxField name="dailyDigestEnabled" label="Daily digest" description="Create one digest per day with the unread count." defaultChecked={preference.dailyDigestEnabled} />
            <TextField name="digestHour" label="Digest hour (0-23, workspace time)" type="number" min={0} max={23} defaultValue={preference.digestHour} />
            <SubmitButton>Save preferences</SubmitButton>
          </ActionForm>
        </section>

        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4 sm:px-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Reminder rules</h2>
            <p className="mt-1 text-xs text-faint">Rules are evaluated by the scheduler; delivery rows are deduplicated per recipient and period.</p>
          </div>
          <ul className="divide-y divide-line/70">
            {rules.map((rule) => (
              <li key={rule.id} className="px-5 py-3.5 text-sm sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink">
                      {rule.name}
                      {rule.isSystem ? <span className="ml-2 text-[10px] uppercase tracking-wide text-faint">standard</span> : null}
                    </p>
                    <p className="mt-1 text-xs text-faint">
                      {statusLabel(rule.ruleType)} - offset {rule.offsetDays >= 0 ? '+' : ''}{rule.offsetDays}d
                      {' - '}{rule.inAppEnabled ? 'in-app' : 'no in-app'}
                      {rule.emailEnabled ? ' + email' : ''}
                      {rule.whatsappEnabled ? ' + WhatsApp' : ''}
                      {rule.escalateToManagers ? ' - escalates to managers' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={rule.isActive ? 'gmms-chip bg-greenSoft text-green' : 'gmms-chip'}>
                      {rule.isActive ? 'Active' : 'Inactive'}
                    </span>
                    {canManage ? (
                      <InlineActionForm
                        action={setRuleActiveAction.bind(null, workspaceId, rule.id, !rule.isActive)}
                        label={rule.isActive ? 'Disable' : 'Enable'}
                        pendingText="Saving."
                      />
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {canManage ? (
            <details className="border-t border-line px-5 py-4 sm:px-6">
              <summary className="cursor-pointer text-sm font-semibold text-ink">Add a reminder rule</summary>
              <ActionForm action={createReminderRuleAction.bind(null, workspaceId)} className="mt-4 space-y-4">
                <TextField name="name" label="Rule name" required maxLength={160} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <SelectField
                    name="ruleType"
                    label="Rule type"
                    defaultValue="TNA_DUE"
                    options={REMINDER_RULE_TYPES.map((type) => ({ value: type, label: statusLabel(type) }))}
                  />
                  <TextField name="offsetDays" label="Offset days" type="number" min={-30} max={365} defaultValue={0} hint="TNA due: days before the planned date; overdue/escalation/follow-up: days past due." />
                </div>
                <CheckboxField name="inAppEnabled" label="Create in-app notifications" defaultChecked />
                <CheckboxField name="emailEnabled" label="Queue email notifications" description="Requires the recipient to enable email notifications." />
                <CheckboxField name="whatsappEnabled" label="Queue WhatsApp notifications" description="Requires the recipient to enable WhatsApp and have a phone number on their profile." />
                <CheckboxField name="escalateToManagers" label="Escalate to owner and manager roles" />
                <SubmitButton>Create reminder rule</SubmitButton>
              </ActionForm>
            </details>
          ) : null}
        </section>
      </div>

      {canManage ? (
        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4 sm:px-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Recent delivery log</h2>
            <p className="mt-1 text-xs text-faint">Scheduler output per channel, recipient and reminder bucket</p>
          </div>
          {deliveries.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted sm:px-6">No reminder deliveries have been processed yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-line uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-4 py-2.5">When</th>
                    <th className="px-4 py-2.5">Channel</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Entity</th>
                    <th className="px-4 py-2.5">Bucket</th>
                    <th className="px-4 py-2.5">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {deliveries.map((delivery) => (
                    <tr key={delivery.id}>
                      <td className="px-4 py-2.5 text-faint">{formatDateTime(delivery.createdAt, timezone)}</td>
                      <td className="px-4 py-2.5">{statusLabel(delivery.channel)}</td>
                      <td className="px-4 py-2.5 font-semibold">{statusLabel(delivery.status)}</td>
                      <td className="px-4 py-2.5">{statusLabel(delivery.entityType)}</td>
                      <td className="px-4 py-2.5">{delivery.bucketKey}</td>
                      <td className="px-4 py-2.5 text-muted">{delivery.error ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

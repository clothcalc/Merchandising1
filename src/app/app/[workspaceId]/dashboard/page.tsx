import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getDashboardSummary } from '@/lib/dashboard/service';
import { formatDate, formatDateTime } from '@/lib/dates';

export const metadata: Metadata = { title: 'Dashboard' };

const communicationTypeLabel: Record<string, string> = {
  EMAIL: 'Email',
  CALL: 'Call',
  MEETING: 'Meeting',
  WHATSAPP: 'WhatsApp',
  OTHER: 'Other'
};
const directionLabel: Record<string, string> = { INBOUND: 'Inbound', OUTBOUND: 'Outbound' };
const statusLabel: Record<string, string> = {
  ACTIVE: 'Active',
  TRIALING: 'Trialing',
  GRACE: 'Grace period',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
  PAUSED: 'Paused',
  NONE: 'No subscription'
};

export default async function DashboardPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const summary = await getDashboardSummary(access);
  const base = '/app/' + workspaceId;
  const workspace = access.workspace;
  const features = access.entitlement.features;
  const can = (permission: string, feature?: string, mode: 'read' | 'write' = 'read') =>
    canAccess(access, { permission, feature, mode });
  const crm = features['module.crm']?.enabled;
  const team = features['module.team']?.enabled && workspace.type === 'COMPANY';
  const inquiries = features['module.inquiry']?.enabled;
  const costing = features['module.costing']?.enabled;
  const quotations = features['module.quotation']?.enabled;
  const orders = features['module.orders']?.enabled;
  const subscription = access.entitlement.subscription;
  const plan = access.entitlement.plan;
  const seats = access.entitlement.seats;

  const countCards = [
    summary.counts.buyers !== null
      ? { label: 'Active buyers', value: summary.counts.buyers, href: base + '/crm/buyers', hint: 'Buyer records in this workspace' }
      : null,
    summary.counts.factories !== null
      ? { label: 'Active factories', value: summary.counts.factories, href: base + '/crm/factories', hint: 'Factory records in this workspace' }
      : null,
    summary.counts.suppliers !== null
      ? { label: 'Active suppliers', value: summary.counts.suppliers, href: base + '/crm/suppliers', hint: 'Supplier records in this workspace' }
      : null,
    summary.counts.communications !== null
      ? { label: 'Open communications', value: summary.counts.communications, href: base + '/communications', hint: 'Notes, meetings and follow-ups' }
      : null
  ].filter((card): card is { label: string; value: number; href: string; hint: string } => card !== null);

  const quickActions = [
    inquiries && can('inquiry.create', 'module.inquiry', 'write') ? { label: 'New inquiry', href: base + '/inquiries/new' } : null,
    quotations && can('quotation.create', 'module.quotation', 'write') ? { label: 'New quotation', href: base + '/quotations/new' } : null,
    orders && can('order.read', 'module.orders') ? { label: 'Open orders', href: base + '/orders' } : null,
    crm && can('buyer.create', 'module.crm', 'write') ? { label: 'Add a buyer', href: base + '/crm/buyers/new' } : null,
    crm && can('factory.create', 'module.crm', 'write') ? { label: 'Add a factory', href: base + '/crm/factories/new' } : null,
    crm && can('supplier.create', 'module.crm', 'write') ? { label: 'Add a supplier', href: base + '/crm/suppliers/new' } : null,
    crm && can('communication.create', 'module.crm', 'write') ? { label: 'Log a communication', href: base + '/communications/new' } : null,
    team && can('team.manage', 'module.team', 'write') ? { label: 'Invite a team member', href: base + '/invitations' } : null
  ].filter((action): action is { label: string; href: string } => action !== null);

  const periodText = subscription
    ? subscription.effectiveStatus === 'TRIALING' && subscription.trialEnd
      ? 'Trial ends ' + formatDate(subscription.trialEnd, workspace.timezone)
      : subscription.effectiveStatus === 'GRACE' && subscription.graceEndsAt
        ? 'Grace ends ' + formatDate(subscription.graceEndsAt, workspace.timezone)
        : subscription.currentPeriodEnd
          ? (subscription.cancelAtPeriodEnd ? 'Cancels on ' : 'Period ends ') + formatDate(subscription.currentPeriodEnd, workspace.timezone)
          : null
    : null;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Workspace overview</p>
          <h1 className="mt-2 font-display text-[2.35rem] font-semibold leading-tight tracking-[-0.025em] text-ink">Welcome back, {session.user.name.split(' ')[0]}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">Keep inquiries, costing, quotations, orders and the customer record current. Phase 2 merchandising workflow is enabled on top of this workspace.</p>
        </div>
        {quickActions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {quickActions.map((action, index) => (
              <Link key={action.href} href={action.href} className={index === 0 ? 'gmms-button' : 'gmms-button-secondary'}>{action.label}</Link>
            ))}
          </div>
        ) : null}
      </header>

      {countCards.length > 0 ? (
        <section aria-label="Workspace counts" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {countCards.map((card) => (
            <Link key={card.href} href={card.href} className="gmms-card group p-5 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
              <p className="gmms-label">{card.label}</p>
              <p className="mt-2 font-display text-[2.4rem] font-semibold leading-none tracking-[-0.03em] text-ink">{card.value}</p>
              <p className="mt-3 text-xs text-faint">{card.hint}</p>
              <span className="mt-4 inline-flex text-xs font-semibold text-ink transition group-hover:text-accent">Open records <span aria-hidden="true" className="ml-1">→</span></span>
            </Link>
          ))}
        </section>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          {summary.followUps ? (
            <section className="gmms-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Follow-ups</h2>
                  <p className="mt-1 text-xs text-faint">Pending actions recorded on communications</p>
                </div>
                <div className="flex gap-2">
                  <span className="rounded-full border border-red/20 bg-redSoft px-2.5 py-1 text-[11px] font-semibold text-red">{summary.followUps.overdue} overdue</span>
                  <span className="rounded-full border border-amber/25 bg-amberSoft px-2.5 py-1 text-[11px] font-semibold text-[#6E4E14]">{summary.followUps.upcoming} in the next 7 days</span>
                </div>
              </div>
              {summary.pendingFollowUpItems.length === 0 ? (
                <p className="px-5 py-6 text-sm text-muted sm:px-6">No pending follow-ups. Add a next step when you log a conversation.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {summary.pendingFollowUpItems.map((item) => {
                    const overdue = item.nextFollowUpAt.getTime() < Date.now();
                    return (
                      <li key={item.id}>
                        <Link href={base + '/communications/' + item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-surface2/70 sm:px-6">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">{item.subject || 'Untitled communication'}</p>
                            <p className="mt-1 text-xs text-faint">{communicationTypeLabel[item.type] ?? item.type}{item.direction ? ' · ' + (directionLabel[item.direction] ?? item.direction) : ''}</p>
                          </div>
                          <span className={'shrink-0 text-xs font-semibold ' + (overdue ? 'text-red' : 'text-muted')}>
                            {overdue ? 'Overdue · ' : ''}{formatDateTime(item.nextFollowUpAt, workspace.timezone)}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          <section className="gmms-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Recent communications</h2>
                <p className="mt-1 text-xs text-faint">The last conversations recorded across the workspace</p>
              </div>
              {crm && can('communication.read', 'module.crm') ? (
                <Link href={base + '/communications'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">All communications</Link>
              ) : null}
            </div>
            {summary.recentCommunications.length === 0 ? (
              <div className="px-5 py-6 text-sm text-muted sm:px-6">
                No communications have been recorded yet.
                {crm && can('communication.create', 'module.crm', 'write') ? (
                  <> <Link href={base + '/communications/new'} className="font-semibold text-ink underline-offset-4 hover:underline">Log the first one</Link>.</>
                ) : null}
              </div>
            ) : (
              <ul className="divide-y divide-line/70">
                {summary.recentCommunications.map((item) => (
                  <li key={item.id}>
                    <Link href={base + '/communications/' + item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-surface2/70 sm:px-6">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{item.subject || 'Untitled communication'}</p>
                        <p className="mt-1 text-xs text-faint">{communicationTypeLabel[item.type] ?? item.type}{item.direction ? ' · ' + (directionLabel[item.direction] ?? item.direction) : ''}</p>
                      </div>
                      <span className="shrink-0 text-xs text-faint">{formatDateTime(item.occurredAt, workspace.timezone)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="gmms-card border-dashed p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">What comes next</h2>
                <p className="mt-1 text-sm text-muted">Phase 2 buyer inquiry, costing, quotation and order workflow is implemented. Later phases remain on the roadmap.</p>
              </div>
              <span className="gmms-chip">Roadmap</span>
            </div>
            {inquiries || costing || quotations || orders ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {inquiries && can('inquiry.read', 'module.inquiry') ? <Link href={base + '/inquiries'} className="gmms-button-secondary gmms-button-small">Inquiries</Link> : null}
                {costing && can('costing.read', 'module.costing') ? <Link href={base + '/costing'} className="gmms-button-secondary gmms-button-small">Costing</Link> : null}
                {quotations && can('quotation.read', 'module.quotation') ? <Link href={base + '/quotations'} className="gmms-button-secondary gmms-button-small">Quotations</Link> : null}
                {orders && can('order.read', 'module.orders') ? <Link href={base + '/orders'} className="gmms-button-secondary gmms-button-small">Orders</Link> : null}
              </div>
            ) : null}
            <ol className="mt-5 space-y-3 text-sm">
              {[
                ['Phase 2', 'Buyer inquiry, costing, quotation and order confirmation', false],
                ['Phase 3', 'T&A calendars, daily follow-up and notifications', true],
                ['Phase 4', 'Sampling and material sourcing', true],
                ['Phase 5', 'Production and quality control', true],
                ['Phase 6', 'Shipment, documents and payment follow-up', true],
                ['Phase 7', 'Reports and command dashboards', true],
                ['Phase 8', 'Email delivery, advanced notifications and optimization', true]
              ].map(([phase, label, later]) => (
                <li key={phase as string} className="flex gap-3">
                  <span className="w-16 shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">{phase}</span>
                  <span className="text-ink2">{label} <span className="text-faint">{later ? '· later phase' : '· implemented'}</span></span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Plan & access</h2>
                <p className="mt-1 text-xs text-faint">Read from the workspace subscription</p>
              </div>
              {can('subscription.read') ? <Link href={base + '/billing'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Billing</Link> : null}
            </div>
            <div className="mt-5">
              <p className="font-display text-[1.6rem] font-semibold leading-tight tracking-[-0.01em] text-ink">{plan?.name ?? 'No plan'}</p>
              <p className="mt-1 text-xs text-faint">{plan ? plan.audience === 'COMPANY' ? 'Corporate plan' : 'Individual plan' : 'No subscription is attached to this workspace.'}</p>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4 text-sm">
              <div>
                <dt className="gmms-label">Status</dt>
                <dd className="mt-1 font-semibold text-ink">{subscription ? statusLabel[subscription.effectiveStatus] ?? subscription.effectiveStatus : 'No subscription'}</dd>
              </div>
              <div>
                <dt className="gmms-label">Seats</dt>
                <dd className="mt-1 font-semibold text-ink">{seats.assigned} assigned · {seats.available} available</dd>
              </div>
              <div>
                <dt className="gmms-label">Billing interval</dt>
                <dd className="mt-1 text-ink">{subscription ? subscription.billingInterval === 'YEARLY' ? 'Yearly' : 'Monthly' : '—'}</dd>
              </div>
              <div>
                <dt className="gmms-label">Base currency</dt>
                <dd className="mt-1 text-ink">{workspace.baseCurrency}</dd>
              </div>
            </dl>
            {periodText ? <p className="mt-4 text-xs text-muted">{periodText}</p> : null}
            {!access.entitlement.access.writes ? <p className="mt-3 text-xs leading-5 text-amber">Changes are restricted by the current subscription policy.</p> : null}
          </section>

          {team && (summary.counts.activeMembers !== null || summary.counts.pendingInvitations !== null) ? (
            <section className="gmms-card p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Your team</h2>
                  <p className="mt-1 text-xs text-faint">People and seats in this workspace</p>
                </div>
                {can('team.read', 'module.team') ? <Link href={base + '/members'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Members</Link> : null}
              </div>
              <dl className="mt-5 grid grid-cols-2 gap-4">
                <div>
                  <dt className="gmms-label">Active members</dt>
                  <dd className="mt-1 font-display text-2xl font-semibold text-ink">{summary.counts.activeMembers ?? 0}</dd>
                </div>
                <div>
                  <dt className="gmms-label">Pending invitations</dt>
                  <dd className="mt-1 font-display text-2xl font-semibold text-ink">{summary.counts.pendingInvitations ?? 0}</dd>
                </div>
              </dl>
              <p className="mt-4 text-xs leading-5 text-faint">Seats: {seats.assigned} assigned, {seats.reserved} reserved, {seats.available} available.</p>
            </section>
          ) : null}

          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Workspace details</h2>
            <dl className="mt-5 space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted">Type</dt><dd className="text-right font-medium text-ink">{workspace.type === 'COMPANY' ? 'Company' : 'Personal'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Operating mode</dt><dd className="text-right font-medium text-ink">{workspace.mode === 'FACTORY' ? 'Factory merchandising' : 'Buying house merchandising'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Time zone</dt><dd className="text-right font-medium text-ink">{workspace.timezone}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Your roles</dt><dd className="text-right font-medium text-ink">{access.roles.map((role) => role.name).join(', ') || '—'}</dd></div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
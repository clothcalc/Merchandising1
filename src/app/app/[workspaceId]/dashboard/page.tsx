import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getDashboardSummary } from '@/lib/dashboard/service';
import { getDeliverySignalsIfAllowed } from '@/lib/dashboard/delivery-signals';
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
  // Delivery signals are independent of the summary, and each statement costs a
  // full round trip on the live database, so both read paths start together.
  const [summary, deliverySignals] = await Promise.all([
    getDashboardSummary(access),
    getDeliverySignalsIfAllowed(access)
  ]);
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
    team && can('team.manage', 'module.team', 'write') ? { label: 'Invite a team member', href: base + '/invitations' } : null,
    ...(summary.tna?.quickActions ?? []),
    summary.followUpWorklist ? { label: 'Follow-up worklist', href: base + '/follow-ups' } : null,
    summary.samples ? { label: 'Samples', href: base + '/samples' } : null,
    summary.materials ? { label: 'Materials', href: base + '/materials' } : null,
    summary.approvals ? { label: 'Buyer approvals', href: base + '/approvals' } : null,
    summary.production ? { label: 'Production', href: base + '/production' } : null,
    summary.quality ? { label: 'Quality', href: base + '/quality' } : null,
    summary.shipments ? { label: 'Shipments', href: base + '/shipments' } : null,
    summary.shipments && can('shipment.create', 'module.shipment', 'write') ? { label: 'New shipment', href: base + '/shipments/new' } : null,
    features['module.shipment']?.enabled && can('commercial_invoice.read', 'module.shipment')
      ? { label: 'Commercial invoices', href: base + '/invoices' }
      : null,
    summary.payments ? { label: 'Payments', href: base + '/payments' } : null,
    summary.operationsRisk ? { label: 'Order risk', href: base + '/risk' } : null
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
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">Keep inquiries, costing, quotations, orders, T&amp;A, daily follow-ups, samples, materials, buyer approvals, production and quality current. Phase 5 adds production plans and daily reports, quality inspections, corrective actions and combined order risk.</p>
        </div>
        {quickActions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {quickActions.map((action, index) => (
              <Link key={action.href} href={action.href} className={index === 0 ? 'gmms-button' : 'gmms-button-secondary'}>{action.label}</Link>
            ))}
          </div>
        ) : null}
      </header>

      {deliverySignals ? (
        <section aria-label="Delivery and risk signals" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl tracking-tight text-ink">Delivery and risk signals</h2>
              <p className="mt-1 text-xs text-faint">
                As of {deliverySignals.today} · on-time compares the contractual delivery date with the first confirmed shipment
              </p>
            </div>
            {features['module.reports']?.enabled && can('report.read') ? (
              <Link href={base + '/reports?report=delivery-performance'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">
                Open delivery performance
              </Link>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Link
              href={
                features['module.reports']?.enabled && can('report.read')
                  ? base + '/reports?report=delivery-performance'
                  : base + '/orders'
              }
              className="gmms-card group p-5 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift"
            >
              <p className="gmms-label">On-time shipment</p>
              <p
                className={
                  'mt-2 font-display text-[2.1rem] font-semibold leading-none tracking-[-0.03em] ' +
                  (deliverySignals.onTimePercent >= 90
                    ? 'text-green'
                    : deliverySignals.onTimePercent >= 70
                      ? 'text-[#6E4E14]'
                      : 'text-red')
                }
              >
                {deliverySignals.onTimePercent}%
              </p>
              <p className="mt-3 text-xs text-faint">
                {deliverySignals.onTimeMeasured} shipped order{deliverySignals.onTimeMeasured === 1 ? '' : 's'} measured ·{' '}
                {deliverySignals.onTimeLate} late
              </p>
            </Link>
            <Link
              href={
                features['module.reports']?.enabled && can('report.read')
                  ? base + '/reports?report=distressed-orders'
                  : base + '/risk'
              }
              className="gmms-card group p-5 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift"
            >
              <p className="gmms-label">Delayed orders</p>
              <p
                className={
                  'mt-2 font-display text-[2.1rem] font-semibold leading-none tracking-[-0.03em] ' +
                  (deliverySignals.delayedOrderCount > 0 ? 'text-red' : 'text-ink')
                }
              >
                {deliverySignals.delayedOrderCount}
              </p>
              <p className="mt-3 text-xs text-faint">Past contract date with an unshipped balance</p>
            </Link>
            <Link
              href={
                features['module.reports']?.enabled && can('report.read')
                  ? base + '/reports?report=pending-tna'
                  : base + '/tna'
              }
              className="gmms-card group p-5 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift"
            >
              <p className="gmms-label">Overdue T&amp;A</p>
              <p
                className={
                  'mt-2 font-display text-[2.1rem] font-semibold leading-none tracking-[-0.03em] ' +
                  (deliverySignals.overdueActivityCount > 0 ? 'text-red' : 'text-green')
                }
              >
                {deliverySignals.overdueActivityCount}
              </p>
              <p className="mt-3 text-xs text-faint">Open activities past their effective planned date</p>
            </Link>
            <Link
              href={
                features['module.reports']?.enabled && can('report.read')
                  ? base + '/reports?report=pending-approvals'
                  : base + '/approvals'
              }
              className="gmms-card group p-5 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift"
            >
              <p className="gmms-label">Pending approvals</p>
              <p className="mt-2 font-display text-[2.1rem] font-semibold leading-none tracking-[-0.03em] text-ink">
                {deliverySignals.pendingApprovalCount}
              </p>
              <p className="mt-3 text-xs text-faint">
                {deliverySignals.pendingApprovalOverdueCount} past the buyer deadline
              </p>
            </Link>
          </div>

          {deliverySignals.delayedOrders.length > 0 || deliverySignals.overdueActivities.length > 0 ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {deliverySignals.delayedOrders.length > 0 ? (
                <div className="gmms-card overflow-hidden">
                  <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                    <div>
                      <h3 className="font-display text-lg tracking-tight text-ink">Most overdue orders</h3>
                      <p className="mt-0.5 text-xs text-faint">Opens the order in a new tab</p>
                    </div>
                    <Link
                      href={
                        features['module.reports']?.enabled && can('report.read')
                          ? base + '/reports?report=distressed-orders'
                          : base + '/orders'
                      }
                      className="text-xs font-semibold text-ink underline-offset-4 hover:underline"
                    >
                      Full report
                    </Link>
                  </div>
                  <ul className="divide-y divide-line/70">
                    {deliverySignals.delayedOrders.map((order) => (
                      <li key={order.orderId}>
                        <a
                          href={base + '/orders/' + order.orderId}
                          target="_blank"
                          rel="noreferrer"
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition hover:bg-surface2/70"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">{order.orderNo}</p>
                            <p className="mt-0.5 text-xs text-faint">
                              {order.buyerName} · due {order.dueDate ?? '-'} · shipped{' '}
                              {order.shippedQuantity.toLocaleString('en-US')} of {order.orderedQuantity.toLocaleString('en-US')}
                            </p>
                          </div>
                          <span className="inline-flex shrink-0 rounded-full border border-red/20 bg-redSoft px-2.5 py-1 text-[11px] font-semibold text-red">
                            {order.overdueDays}d overdue
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {deliverySignals.overdueActivities.length > 0 ? (
                <div className="gmms-card overflow-hidden">
                  <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                    <div>
                      <h3 className="font-display text-lg tracking-tight text-ink">Most overdue T&amp;A</h3>
                      <p className="mt-0.5 text-xs text-faint">Opens the activity in a new tab</p>
                    </div>
                    <Link
                      href={
                        features['module.reports']?.enabled && can('report.read')
                          ? base + '/reports?report=pending-tna'
                          : base + '/tna'
                      }
                      className="text-xs font-semibold text-ink underline-offset-4 hover:underline"
                    >
                      Full report
                    </Link>
                  </div>
                  <ul className="divide-y divide-line/70">
                    {deliverySignals.overdueActivities.map((activity) => (
                      <li key={activity.activityId}>
                        <a
                          href={base + '/tna/' + activity.activityId}
                          target="_blank"
                          rel="noreferrer"
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition hover:bg-surface2/70"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">{activity.name}</p>
                            <p className="mt-0.5 text-xs text-faint">
                              {activity.orderNo} · {activity.department} · planned {activity.effectiveDate ?? '-'}
                            </p>
                          </div>
                          <span className="inline-flex shrink-0 rounded-full border border-red/20 bg-redSoft px-2.5 py-1 text-[11px] font-semibold text-red">
                            {activity.overdueDays}d overdue
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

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

      {summary.tna || summary.followUpWorklist || summary.notifications ? (
        <div className="grid gap-6 xl:grid-cols-3">
          {summary.tna ? (
            <section className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Today&apos;s T&amp;A worklist</h2>
                  <p className="mt-1 text-xs text-faint">{summary.tna.today} - assigned to you and exceptions</p>
                </div>
                <Link href={base + '/tna?mine=1'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open board</Link>
              </div>
              <div className="grid grid-cols-3 gap-2 border-b border-line px-5 py-3 text-center">
                <div><p className="gmms-label">Overdue</p><p className="font-display text-2xl font-semibold text-red">{summary.tna.worklist.overdue}</p></div>
                <div><p className="gmms-label">Due today</p><p className="font-display text-2xl font-semibold text-[#6E4E14]">{summary.tna.worklist.dueToday}</p></div>
                <div><p className="gmms-label">Upcoming 7d</p><p className="font-display text-2xl font-semibold text-accent">{summary.tna.worklist.upcoming}</p></div>
              </div>
              {summary.tna.worklist.items.length === 0 ? (
                <p className="px-5 py-5 text-sm text-muted">Nothing due or overdue in your name this week.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {summary.tna.worklist.items.map((item) => (
                    <li key={item.id}>
                      <Link href={base + '/tna/' + item.id} className="block px-5 py-2.5 hover:bg-surface2/70">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-ink">{item.name}</p>
                          <span className="shrink-0 text-xs font-semibold text-muted">{item.effectiveDate ?? '-'}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-faint">
                          {item.orderNo} / {item.productionOrderNo}
                          {item.derivedStatus === 'OVERDUE' ? ' - ' + item.overdueDays + 'd overdue' : item.derivedStatus === 'DUE_TODAY' ? ' - due today' : ''}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {summary.followUpWorklist ? (
            <section className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Follow-up worklist</h2>
                  <p className="mt-1 text-xs text-faint">{summary.followUpWorklist.today} - next actions due across orders</p>
                </div>
                <Link href={base + '/follow-ups'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open worklist</Link>
              </div>
              <div className="grid grid-cols-3 gap-2 border-b border-line px-5 py-3 text-center">
                <div><p className="gmms-label">Overdue</p><p className="font-display text-2xl font-semibold text-red">{summary.followUpWorklist.overdue}</p></div>
                <div><p className="gmms-label">Due today</p><p className="font-display text-2xl font-semibold text-[#6E4E14]">{summary.followUpWorklist.dueToday}</p></div>
                <div><p className="gmms-label">Upcoming 7d</p><p className="font-display text-2xl font-semibold text-accent">{summary.followUpWorklist.upcoming}</p></div>
              </div>
              {summary.followUpWorklist.items.length === 0 ? (
                <p className="px-5 py-5 text-sm text-muted">No follow-ups due in the next seven days.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {summary.followUpWorklist.items.map((item) => (
                    <li key={item.id}>
                      <Link href={base + '/follow-ups/' + item.id} className="block px-5 py-2.5 hover:bg-surface2/70">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-ink">{item.subject}</p>
                          <span className="shrink-0 text-xs font-semibold text-muted">{item.nextFollowUpDate}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-faint">
                          {item.orderNo}{item.productionOrderNo ? ' / ' + item.productionOrderNo : ''}{item.responsibleName ? ' - ' + item.responsibleName : ''}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {summary.notifications ? (
            <section className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Notifications</h2>
                  <p className="mt-1 text-xs text-faint">{summary.notifications.unreadCount} unread - {summary.notifications.quota.remaining === null ? summary.notifications.quota.used + ' used' : summary.notifications.quota.remaining + ' of ' + summary.notifications.quota.limit + ' remaining'}</p>
                </div>
                <Link href={base + '/notifications'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open inbox</Link>
              </div>
              {summary.notifications.items.length === 0 ? (
                <p className="px-5 py-5 text-sm text-muted">No unread notifications.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {summary.notifications.items.map((item) => (
                    <li key={item.id} className="px-5 py-2.5">
                      <Link href={item.actionUrl ?? base + '/notifications'} className="block hover:opacity-80">
                        <p className="truncate text-sm font-semibold text-ink">{item.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted">{item.body}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <p className="border-t border-line px-5 py-2.5 text-[11px] text-faint">{summary.notifications.quota.message}</p>
            </section>
          ) : null}
        </div>
      ) : null}

      {summary.samples || summary.materials || summary.approvals ? (
        <section aria-label="Samples, materials and buyer approvals" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            {summary.samples ? (
              <>
                <Link href={base + '/samples?dueState=OVERDUE'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Samples overdue</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-red">{summary.samples.overdue}</p>
                  <p className="mt-2 text-xs text-faint">Due today {summary.samples.dueToday} - upcoming {summary.samples.upcoming}</p>
                </Link>
                <Link href={base + '/samples'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Sample approvals</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.samples.approvalsWaiting}</p>
                  <p className="mt-2 text-xs text-faint">Approved {summary.samples.approved} - rejected/revision {summary.samples.rejected}</p>
                </Link>
              </>
            ) : null}
            {summary.materials ? (
              <>
                <Link href={base + '/materials'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Material shortages</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-red">{summary.materials.fabric.shortage + summary.materials.trims.shortage}</p>
                  <p className="mt-2 text-xs text-faint">Fabric {summary.materials.fabric.shortage} - trims {summary.materials.trims.shortage}</p>
                </Link>
                <Link href={base + '/materials'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Lab dips pending</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.materials.labDips.pending}</p>
                  <p className="mt-2 text-xs text-faint">Overdue {summary.materials.labDips.overdue} - rejected/revision {summary.materials.labDips.rejected}</p>
                </Link>
              </>
            ) : null}
            {summary.approvals ? (
              <>
                <Link href={base + '/approvals'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Approvals pending</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.approvals.pending}</p>
                  <p className="mt-2 text-xs text-faint">Overdue {summary.approvals.overdue} - due in 7d {summary.approvals.dueSoon}</p>
                </Link>
                <Link href={base + '/approvals?overdue=1'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Approvals overdue</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-red">{summary.approvals.overdue}</p>
                  <p className="mt-2 text-xs text-faint">Buyer decisions past deadline</p>
                </Link>
              </>
            ) : null}
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            {summary.samples ? (
              <article className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
                  <div>
                    <h2 className="font-display text-xl tracking-tight text-ink">Sample worklist</h2>
                    <p className="mt-1 text-xs text-faint">Due, overdue and awaiting approval</p>
                  </div>
                  <Link href={base + '/samples'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open samples</Link>
                </div>
                {summary.samples.items.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">No sample deadlines or pending sample approvals.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {summary.samples.items.map((item) => (
                      <li key={item.id}>
                        <Link href={base + '/samples/' + item.id} className="block px-5 py-2.5 hover:bg-surface2/70">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-ink">{item.sampleNo} - {item.title}</p>
                            <span className="shrink-0 text-xs font-semibold text-muted">{item.dueDate ?? '-'}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-faint">
                            {item.orderNo} / {item.buyerName}
                            {item.derivedStatus === 'OVERDUE' ? ' - ' + item.overdueDays + 'd overdue' : ''}
                            {' - '}{item.status.replace(/_/g, ' ').toLowerCase()}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ) : null}
            {summary.approvals ? (
              <article className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
                  <div>
                    <h2 className="font-display text-xl tracking-tight text-ink">Pending buyer approvals</h2>
                    <p className="mt-1 text-xs text-faint">Sorted by buyer deadline</p>
                  </div>
                  <Link href={base + '/approvals'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open approvals</Link>
                </div>
                {summary.approvals.items.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">No buyer approvals are pending.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {summary.approvals.items.map((item) => (
                      <li key={item.id}>
                        <Link href={base + '/approvals/' + item.id} className="block px-5 py-2.5 hover:bg-surface2/70">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-ink">{item.approvalNo} - {item.title}</p>
                            <span className={item.isOverdue ? 'shrink-0 text-xs font-semibold text-red' : 'shrink-0 text-xs font-semibold text-muted'}>
                              {item.deadline ?? '-'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-faint">
                            {item.orderNo} / {item.buyerName}{item.productionOrderNo ? ' / ' + item.productionOrderNo : ''}
                            {item.isOverdue ? ' - ' + item.overdueDays + 'd overdue' : ''}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ) : null}
            {summary.materials ? (
              <article className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
                  <div>
                    <h2 className="font-display text-xl tracking-tight text-ink">Material exceptions</h2>
                    <p className="mt-1 text-xs text-faint">Shortages and overdue lab dips</p>
                  </div>
                  <Link href={base + '/materials'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open materials</Link>
                </div>
                {summary.materials.items.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">No shortages or overdue lab dips.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {summary.materials.items.map((item) => (
                      <li key={item.type + '-' + item.id}>
                        <Link href={item.href} className="block px-5 py-2.5 hover:bg-surface2/70">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-ink">{item.label} - {item.title}</p>
                            <span className={item.overdue ? 'shrink-0 text-xs font-semibold text-red' : 'shrink-0 text-xs font-semibold text-muted'}>
                              {item.dueDate ?? '-'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-faint">
                            {item.orderNo}{item.productionOrderNo ? ' / ' + item.productionOrderNo : ''}
                            {item.shortageQuantity !== null ? ' - short ' + item.shortageQuantity + (item.unit ? ' ' + item.unit : '') : ' - overdue lab dip'}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ) : null}
          </div>
        </section>
      ) : null}

      {summary.production || summary.quality || summary.operationsRisk ? (
        <section aria-label="Production, quality and order risk" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            {summary.production ? (
              <>
                <Link href={base + '/production'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Production plans</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.production.activePlans}</p>
                  <p className="mt-2 text-xs text-faint">Active - {summary.production.withPlan} planned, {summary.production.noPlan} without plan</p>
                </Link>
                <Link href={base + '/production?delayed=1'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Production at risk</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-red">{summary.production.delayedPlans}</p>
                  <p className="mt-2 text-xs text-faint">Critical {summary.production.criticalPlans} - low efficiency {summary.production.lowEfficiencyPlans}</p>
                </Link>
                <Link href={base + '/production'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Today&apos;s output</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.production.todayEfficiencyPercent}%</p>
                  <p className="mt-2 text-xs text-faint">Actual {summary.production.todayActualQuantity} / plan {summary.production.todayPlanQuantity}</p>
                </Link>
              </>
            ) : null}
            {summary.quality ? (
              <>
                <Link href={base + '/quality'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Quality inspections</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.quality.totalInspections}</p>
                  <p className="mt-2 text-xs text-faint">Pass rate {summary.quality.passRatePercent}% - scheduled {summary.quality.scheduled}, overdue {summary.quality.overdueScheduled}</p>
                </Link>
                <Link href={base + '/quality'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Failed inspections</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-red">{summary.quality.failed}</p>
                  <p className="mt-2 text-xs text-faint">Failed final {summary.quality.failedFinal} - pending re-inspection {summary.quality.pendingReinspection}</p>
                </Link>
                <Link href={base + '/quality/defects'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Open corrective actions</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-red">{summary.quality.openDefects}</p>
                  <p className="mt-2 text-xs text-faint">Overdue {summary.quality.overdueDefects} - critical {summary.quality.criticalOpenDefects}</p>
                </Link>
              </>
            ) : null}
            {summary.operationsRisk ? (
              <>
                <Link href={base + '/risk?severity=CRITICAL'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Critical risks</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-red">{summary.operationsRisk.criticalCount}</p>
                  <p className="mt-2 text-xs text-faint">Combined across {summary.operationsRisk.count} risk group(s)</p>
                </Link>
                <Link href={base + '/risk?severity=WARNING'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Warnings</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-[#6E4E14]">{summary.operationsRisk.warningCount}</p>
                  <p className="mt-2 text-xs text-faint">T&amp;A, approvals, materials, production, quality</p>
                </Link>
              </>
            ) : null}
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            {summary.production ? (
              <article className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
                  <div>
                    <h2 className="font-display text-xl tracking-tight text-ink">Production watchlist</h2>
                    <p className="mt-1 text-xs text-faint">Plans at risk or awaiting a plan</p>
                  </div>
                  <Link href={base + '/production'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open production</Link>
                </div>
                {summary.production.items.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">No production orders yet.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {summary.production.items.slice(0, 6).map((item) => (
                      <li key={item.productionOrderId}>
                        <Link href={base + '/production/' + item.productionOrderId} className="block px-5 py-2.5 hover:bg-surface2/70">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-ink">{item.productionOrderNo} - {item.factoryName}</p>
                            <span className={item.riskSeverity === 'CRITICAL' ? 'shrink-0 text-xs font-semibold text-red' : item.riskSeverity === 'WARNING' ? 'shrink-0 text-xs font-semibold text-[#6E4E14]' : 'shrink-0 text-xs font-semibold text-muted'}>
                              {item.riskSeverity === 'NONE' ? 'On track' : item.riskSeverity === 'CRITICAL' ? 'Critical' : 'Warning'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-faint">
                            {item.orderNo} / {item.buyerName}
                            {item.planNo ? ' - ' + item.planNo + ', eff. ' + item.efficiencyPercent + '%, WIP ' + item.wipQuantity : ' - no plan yet'}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ) : null}
            {summary.quality ? (
              <article className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
                  <div>
                    <h2 className="font-display text-xl tracking-tight text-ink">Quality exceptions</h2>
                    <p className="mt-1 text-xs text-faint">Failed inspections and overdue corrective actions</p>
                  </div>
                  <Link href={base + '/quality'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open quality</Link>
                </div>
                {summary.quality.defects.length === 0 && summary.quality.inspections.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">No open quality exceptions.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {summary.quality.defects.slice(0, 4).map((defect) => (
                      <li key={'defect-' + defect.id}>
                        <Link href={base + '/quality/defects/' + defect.id} className="block px-5 py-2.5 hover:bg-surface2/70">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-ink">{defect.code} - {defect.description}</p>
                            <span className={defect.overdue ? 'shrink-0 text-xs font-semibold text-red' : 'shrink-0 text-xs font-semibold text-muted'}>
                              {defect.overdue ? defect.overdueDays + 'd overdue' : defect.dueDate ?? '-'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-faint">
                            {defect.orderNo} / {defect.productionOrderNo} - {defect.inspectionNo} - {defect.severity.toLowerCase()}
                          </p>
                        </Link>
                      </li>
                    ))}
                    {summary.quality.inspections.slice(0, 3).map((inspection) => (
                      <li key={'inspection-' + inspection.id}>
                        <Link href={base + '/quality/' + inspection.id} className="block px-5 py-2.5 hover:bg-surface2/70">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-ink">{inspection.inspectionNo} - {inspection.type}</p>
                            <span className={inspection.status === 'FAIL' || inspection.status === 'PENDING_REINSPECTION' ? 'shrink-0 text-xs font-semibold text-red' : 'shrink-0 text-xs font-semibold text-muted'}>
                              {inspection.isScheduledOverdue ? 'Overdue' : inspection.status.replace(/_/g, ' ').toLowerCase()}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-faint">
                            {inspection.orderNo} / {inspection.productionOrderNo} - {inspection.defectCount} defect(s)
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ) : null}
            {summary.operationsRisk ? (
              <article className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
                  <div>
                    <h2 className="font-display text-xl tracking-tight text-ink">Combined order risk</h2>
                    <p className="mt-1 text-xs text-faint">T&amp;A, approvals, materials, production and quality</p>
                  </div>
                  <Link href={base + '/risk'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open risk view</Link>
                </div>
                {summary.operationsRisk.items.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">No orders currently flagged at risk.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {summary.operationsRisk.items.slice(0, 5).map((item) => (
                      <li key={item.orderId + ':' + (item.productionOrderId ?? 'order')}>
                        <Link href={base + '/risk'} className="block px-5 py-2.5 hover:bg-surface2/70">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-ink">
                              {item.orderNo}{item.productionOrderNo ? ' / ' + item.productionOrderNo : ''}
                            </p>
                            <span className={item.severity === 'CRITICAL' ? 'shrink-0 text-xs font-semibold text-red' : 'shrink-0 text-xs font-semibold text-[#6E4E14]'}>
                              {item.severity === 'CRITICAL' ? 'Critical' : 'Warning'}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs text-faint">
                            {item.factors[0]?.message ?? 'Risk factors detected'}
                            {item.factors.length > 1 ? ' +' + (item.factors.length - 1) + ' more' : ''}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ) : null}
          </div>
        </section>
      ) : null}

      {summary.tna ? (
        <section aria-label="T&amp;A exceptions" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: 'Approvals waiting',
                value: summary.approvals ? summary.approvals.pending : summary.tna.approvalsWaiting.count,
                href: summary.approvals ? base + '/approvals' : base + '/tna',
                hint: summary.approvals ? 'Pending buyer approval requests' : 'Buyer approvals pending or submitted on T&A'
              },
              {
                label: 'Sample deadlines',
                value: summary.samples ? summary.samples.overdue + summary.samples.dueToday + summary.samples.upcoming : summary.tna.sampleDeadlines.count,
                href: summary.samples ? base + '/samples' : base + '/tna?section=SAMPLING',
                hint: summary.samples ? 'Open sample requests by due state' : 'Sampling activities due in 14 days'
              },
              {
                label: 'Material delays',
                value: summary.materials
                  ? summary.materials.fabric.delayed + summary.materials.trims.delayed + summary.materials.labDips.overdue
                  : summary.tna.materialDelays.count,
                href: summary.materials ? base + '/materials' : base + '/tna?section=MATERIALS&status=OVERDUE',
                hint: summary.materials ? 'Delayed fabric/trim shortages and overdue lab dips' : 'Overdue material activities'
              },
              { label: 'Production delays', value: summary.tna.productionDelays.count, href: base + '/tna?section=PRODUCTION&status=OVERDUE', hint: 'Overdue production and quality activities' },
              { label: 'Upcoming inspections', value: summary.tna.upcomingInspections.count, href: base + '/tna', hint: 'Inspection activities due in 14 days' },
              { label: 'Upcoming shipments', value: summary.tna.upcomingShipments.count, href: base + '/orders', hint: 'Orders shipping in 14 days' },
              { label: 'Orders at risk', value: summary.tna.riskOrders.count, href: base + '/tna', hint: 'Critical-path or shipment risk' },
              {
                label: 'Payments due',
                value: summary.payments ? summary.payments.overdueInvoiceCount : '-',
                href: summary.payments ? base + '/payments' : base + '/billing',
                hint: summary.payments ? 'Overdue commercial invoices' : 'Commercial invoices and receipts arrive with shipments'
              }
            ].map((card) => (
              <Link key={card.label} href={card.href} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                <p className="gmms-label">{card.label}</p>
                <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none tracking-[-0.02em] text-ink">{card.value}</p>
                <p className="mt-2 text-xs text-faint">{card.hint}</p>
              </Link>
            ))}
          </div>
          {summary.tna.riskOrders.items.length > 0 ? (
            <div className="gmms-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
                <div>
                  <h2 className="font-display text-lg tracking-tight text-ink">Orders and production at risk</h2>
                  <p className="mt-0.5 text-xs text-faint">Critical-path activities overdue or projected to finish after shipment</p>
                </div>
                <Link href={base + '/tna'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">T&amp;A board</Link>
              </div>
              <ul className="divide-y divide-line/70">
                {summary.tna.riskOrders.items.map((risk) => (
                  <li key={risk.planId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div>
                      <p className="font-semibold text-ink">{risk.orderNo} / {risk.productionOrderNo}</p>
                      <p className="mt-0.5 text-xs text-faint">
                        Shipment {risk.shipmentDate ?? '-'} - {risk.blockingCount} blocking activit{risk.blockingCount === 1 ? 'y' : 'ies'}
                        {risk.blockingActivities[0] ? ': ' + risk.blockingActivities[0].name : ''}
                      </p>
                    </div>
                    <span className={risk.severity === 'CRITICAL' ? 'inline-flex rounded-full border border-red/20 bg-redSoft px-2.5 py-1 text-[11px] font-semibold text-red' : 'inline-flex rounded-full border border-amber/30 bg-amberSoft px-2.5 py-1 text-[11px] font-semibold text-[#6E4E14]'}>
                      {risk.severity === 'CRITICAL' ? 'Critical' : 'Warning'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {summary.shipments || summary.payments ? (
        <section aria-label="Shipments and payments" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            {summary.shipments ? (
              <>
                <Link href={base + '/shipments'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Active shipments</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.shipments.active}</p>
                  <p className="mt-2 text-xs text-faint">
                    {summary.shipments.booked} booked / {summary.shipments.inTransit} in transit / {summary.shipments.draft} draft
                  </p>
                </Link>
                <Link href={base + '/shipments'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Shipments overdue</p>
                  <p className={'mt-2 font-display text-[1.9rem] font-semibold leading-none ' + (summary.shipments.overdueEtd + summary.shipments.overdueEta > 0 ? 'text-red' : 'text-ink')}>
                    {summary.shipments.overdueEtd + summary.shipments.overdueEta}
                  </p>
                  <p className="mt-2 text-xs text-faint">
                    {summary.shipments.overdueEtd} past ETD / {summary.shipments.overdueEta} past ETA
                  </p>
                </Link>
                <Link href={base + '/shipments'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Buyer confirmations pending</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.shipments.pendingConfirmation}</p>
                  <p className="mt-2 text-xs text-faint">
                    {summary.shipments.pendingExceptions} exception(s) pending / {summary.shipments.delivered} delivered
                  </p>
                </Link>
              </>
            ) : null}
            {summary.payments ? (
              <>
                <Link href={base + '/payments'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Outstanding invoices</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.payments.outstandingTotal.toLocaleString('en-US', { maximumFractionDigits: 2 })}</p>
                  <p className="mt-2 text-xs text-faint">All currencies / issued and partially paid</p>
                </Link>
                <Link href={base + '/payments'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Overdue invoices</p>
                  <p className={'mt-2 font-display text-[1.9rem] font-semibold leading-none ' + (summary.payments.overdueInvoiceCount > 0 ? 'text-red' : 'text-ink')}>{summary.payments.overdueInvoiceCount}</p>
                  <p className="mt-2 text-xs text-faint">{summary.payments.overdueAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} overdue</p>
                </Link>
                <Link href={base + '/payments'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Receipts</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.payments.confirmedReceiptAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}</p>
                  <p className="mt-2 text-xs text-faint">{summary.payments.draftReceiptAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} draft awaiting confirmation</p>
                </Link>
                <Link href={base + '/invoices'} className="gmms-card group p-4 transition hover:-translate-y-0.5 hover:border-lineStrong hover:shadow-lift">
                  <p className="gmms-label">Invoiced total</p>
                  <p className="mt-2 font-display text-[1.9rem] font-semibold leading-none text-ink">{summary.payments.invoicedTotal.toLocaleString('en-US', { maximumFractionDigits: 2 })}</p>
                  <p className="mt-2 text-xs text-faint">Issued, partially paid and paid invoices</p>
                </Link>
              </>
            ) : null}
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {summary.shipments && summary.shipments.items.length > 0 ? (
              <div className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                  <div>
                    <h2 className="font-display text-lg tracking-tight text-ink">Shipments in focus</h2>
                    <p className="mt-0.5 text-xs text-faint">Overdue ETD/ETA first, then earliest ETD</p>
                  </div>
                  <Link href={base + '/shipments'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">All shipments</Link>
                </div>
                <ul className="divide-y divide-line/70">
                  {summary.shipments.items.slice(0, 5).map((item) => (
                    <li key={item.id}>
                      <Link href={base + '/shipments/' + item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition hover:bg-surface2/70">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{item.shipmentNo} / {item.orderNo}</p>
                          <p className="mt-0.5 text-xs text-faint">
                            {item.buyerName} / ETD {item.etd ?? '-'} / ETA {item.eta ?? '-'} / {item.totalShippedQuantity.toLocaleString('en-US')} units / {item.totalCartons} cartons
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {item.overdueEtd || item.overdueEta ? (
                            <span className="inline-flex rounded-full border border-red/20 bg-redSoft px-2.5 py-1 text-[11px] font-semibold text-red">Overdue</span>
                          ) : null}
                          {item.pendingExceptionCount > 0 ? (
                            <span className="inline-flex rounded-full border border-amber/30 bg-amberSoft px-2.5 py-1 text-[11px] font-semibold text-[#6E4E14]">{item.pendingExceptionCount} exception</span>
                          ) : null}
                          <span className={item.status === 'DELIVERED' ? 'inline-flex rounded-full border border-green/20 bg-greenSoft px-2.5 py-1 text-[11px] font-semibold text-green' : 'inline-flex rounded-full border border-line bg-surface2 px-2.5 py-1 text-[11px] font-semibold text-muted'}>
                            {item.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {summary.payments && summary.payments.invoices.length > 0 ? (
              <div className="gmms-card overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                  <div>
                    <h2 className="font-display text-lg tracking-tight text-ink">Receivables in focus</h2>
                    <p className="mt-0.5 text-xs text-faint">Overdue first, then earliest due date</p>
                  </div>
                  <Link href={base + '/payments'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open payments</Link>
                </div>
                <ul className="divide-y divide-line/70">
                  {summary.payments.invoices.slice(0, 5).map((invoice) => (
                    <li key={invoice.id}>
                      <Link href={base + '/invoices/' + invoice.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition hover:bg-surface2/70">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{invoice.invoiceNo} / {invoice.orderNo}</p>
                          <p className="mt-0.5 text-xs text-faint">
                            {invoice.buyerName} / due {invoice.dueDate ?? '-'} / {invoice.currency} {invoice.totalAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} / outstanding {invoice.outstandingAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                          </p>
                        </div>
                        <span className={invoice.isOverdue ? 'inline-flex rounded-full border border-red/20 bg-redSoft px-2.5 py-1 text-[11px] font-semibold text-red' : 'inline-flex rounded-full border border-line bg-surface2 px-2.5 py-1 text-[11px] font-semibold text-muted'}>
                          {invoice.isOverdue ? invoice.overdueDays + ' days overdue' : invoice.agingLabel}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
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
                <p className="mt-1 text-sm text-muted">Phases 2 to 6 - commercial workflow, T&amp;A, sampling and materials, production and quality, shipments, commercial invoices and payment follow-up - are implemented. Later phases remain on the roadmap.</p>
              </div>
              <span className="gmms-chip">Roadmap</span>
            </div>
            {inquiries || costing || quotations || orders ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {inquiries && can('inquiry.read', 'module.inquiry') ? <Link href={base + '/inquiries'} className="gmms-button-secondary gmms-button-small">Inquiries</Link> : null}
                {costing && can('costing.read', 'module.costing') ? <Link href={base + '/costing'} className="gmms-button-secondary gmms-button-small">Costing</Link> : null}
                {quotations && can('quotation.read', 'module.quotation') ? <Link href={base + '/quotations'} className="gmms-button-secondary gmms-button-small">Quotations</Link> : null}
                {orders && can('order.read', 'module.orders') ? <Link href={base + '/orders'} className="gmms-button-secondary gmms-button-small">Orders</Link> : null}
                {summary.shipments ? <Link href={base + '/shipments'} className="gmms-button-secondary gmms-button-small">Shipments</Link> : null}
                {features['module.shipment']?.enabled && can('commercial_invoice.read', 'module.shipment') ? <Link href={base + '/invoices'} className="gmms-button-secondary gmms-button-small">Commercial invoices</Link> : null}
                {summary.payments ? <Link href={base + '/payments'} className="gmms-button-secondary gmms-button-small">Payments</Link> : null}
              </div>
            ) : null}
            <ol className="mt-5 space-y-3 text-sm">
              {[
                ['Phase 2', 'Buyer inquiry, costing, quotation and order confirmation', false],
                ['Phase 3', 'T&A calendars, daily follow-up and notifications', false],
                ['Phase 4', 'Sampling and material sourcing', false],
                ['Phase 5', 'Production and quality control', false],
                ['Phase 6', 'Shipment, commercial invoices, packing documents and payment follow-up', false],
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
import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getBillingOverview } from '@/lib/subscriptions/service';
import { formatDate, formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { SeatQuantityForm } from '@/components/billing/seat-quantity-form';
import { adjustSeatQuantityAction } from '@/app/actions/team';

export const metadata: Metadata = { title: 'Subscription & billing' };

const subscriptionStatusLabel: Record<string, string> = {
  NONE: 'No subscription',
  TRIALING: 'Trial',
  ACTIVE: 'Active',
  PAST_DUE: 'Past due',
  GRACE: 'Grace period',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  SUSPENDED: 'Suspended'
};
const invoiceStatusLabel: Record<string, string> = {
  DRAFT: 'Draft',
  ISSUED: 'Issued',
  PARTIALLY_PAID: 'Partially paid',
  PAID: 'Paid',
  VOID: 'Void',
  OVERDUE: 'Overdue'
};

function money(amount: string, currency: string): string {
  const value = Number(amount);
  if (!Number.isFinite(value)) return currency + ' ' + amount;
  return currency + ' ' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default async function BillingPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'subscription.read', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const overview = await getBillingOverview(session.userId, workspaceId);
  const entitlement = access.entitlement;
  const subscription = entitlement.subscription;
  const plan = entitlement.plan;
  const seats = entitlement.seats;
  const company = access.workspace.type === 'COMPANY';
  const canManageSeats = company && subscription !== null && canAccess(access, { permission: 'license.manage', feature: 'module.team', mode: 'write' });
  const features = Object.values(entitlement.features).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const status = entitlement.access.subscriptionStatus;
  const statusTone = status === 'ACTIVE' || status === 'TRIALING' ? 'border-green/20 bg-greenSoft text-green' : status === 'GRACE' || status === 'PAST_DUE' ? 'border-amber/25 bg-amberSoft text-[#6E4E14]' : 'border-red/20 bg-redSoft text-red';

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Administration"
        title="Subscription & billing"
        description="Plan, seat and entitlement foundations for the workspace. Checkout and payment gateway confirmation arrive in a later phase; Phase 1 stores plans, invoices and events without charging a card."
        actions={<Link href={'/app/' + workspaceId + '/settings'} className="gmms-button-secondary">Workspace settings</Link>}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <section className="gmms-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="gmms-label">Current plan</p>
              <h2 className="mt-1 font-display text-2xl tracking-tight text-ink">{plan ? plan.name : 'No plan assigned'}</h2>
              {plan ? <p className="mt-1 text-xs text-faint">Version {plan.versionNo} · {plan.audience === 'COMPANY' ? 'Company audience' : 'Individual audience'}</p> : null}
            </div>
            <span className={'rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ' + statusTone}>{subscriptionStatusLabel[status] ?? status}</span>
          </div>
          {subscription ? (
            <>
              <dl className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                <div><dt className="gmms-label">Billing interval</dt><dd className="mt-1 text-sm text-ink">{subscription.billingInterval === 'YEARLY' ? 'Yearly' : 'Monthly'}</dd></div>
                <div><dt className="gmms-label">Current price</dt><dd className="mt-1 text-sm text-ink">{subscription.currentPrice ? money(subscription.currentPrice.amount, subscription.currentPrice.currency) + ' / ' + (subscription.billingInterval === 'YEARLY' ? 'year' : 'month') : 'Not priced'}</dd></div>
                <div><dt className="gmms-label">Seat quantity</dt><dd className="mt-1 text-sm text-ink">{seats.quantity}{plan ? ' · plan range ' + plan.minSeats + '–' + (plan.maxSeats === null ? 'unlimited' : plan.maxSeats) : ''}</dd></div>
                <div><dt className="gmms-label">Trial / period</dt><dd className="mt-1 text-sm text-ink">{subscription.trialEnd ? 'Trial ends ' + formatDate(subscription.trialEnd, access.workspace.timezone) : subscription.currentPeriodEnd ? 'Period ends ' + formatDate(subscription.currentPeriodEnd, access.workspace.timezone) : '—'}</dd></div>
                <div><dt className="gmms-label">Grace period ends</dt><dd className="mt-1 text-sm text-ink">{subscription.graceEndsAt ? formatDate(subscription.graceEndsAt, access.workspace.timezone) : '—'}</dd></div>
                <div><dt className="gmms-label">Auto renew / cancel at period end</dt><dd className="mt-1 text-sm text-ink">{subscription.autoRenew ? 'Auto renew' : 'No auto renew'}{subscription.cancelAtPeriodEnd ? ' · cancels at period end' : ''}</dd></div>
              </dl>
              <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-4 text-[11px] font-medium text-muted">
                <span className={'rounded-full border px-2.5 py-1 ' + (entitlement.access.read ? 'border-green/20 bg-greenSoft text-green' : 'border-red/20 bg-redSoft text-red')}>Read {entitlement.access.read ? 'allowed' : 'blocked'}</span>
                <span className={'rounded-full border px-2.5 py-1 ' + (entitlement.access.writes ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>Writes {entitlement.access.writes ? 'allowed' : 'blocked'}</span>
                <span className={'rounded-full border px-2.5 py-1 ' + (entitlement.access.invites ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>Invites {entitlement.access.invites ? 'allowed' : 'blocked'}</span>
                <span className={'rounded-full border px-2.5 py-1 ' + (entitlement.access.newOrders ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>New orders {entitlement.access.newOrders ? 'allowed' : 'blocked'}</span>
                <span className={'rounded-full border px-2.5 py-1 ' + (entitlement.access.automation ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>Automation {entitlement.access.automation ? 'allowed' : 'blocked'}</span>
              </div>
            </>
          ) : (
            <p className="mt-4 text-sm leading-6 text-muted">This workspace has no subscription record. The platform access policy still applies, but plan-specific features and seats are unavailable.</p>
          )}
        </section>

        <aside className="space-y-6">
          <section className="gmms-card p-5">
            <h2 className="font-display text-xl tracking-tight text-ink">Recurring revenue</h2>
            {(() => {
              // Monthly recurring revenue uses the same rule as platform
              // analytics: current plan price normalised to a month, multiplied
              // by the subscription seat quantity. Figures stay per currency.
              if (!subscription || !subscription.currentPrice) {
                return (
                  <p className="mt-3 text-sm leading-6 text-muted">
                    No priced subscription is recorded. MRR appears once the plan carries an active price.
                  </p>
                );
              }
              const unit = Number(subscription.currentPrice.amount);
              const interval = subscription.currentPrice.billingInterval;
              const monthly = interval === 'YEARLY' ? unit / 12 : unit;
              const seats = subscription.seatQuantity;
              const mrr = Math.round(monthly * seats * 100) / 100;
              const arr = Math.round(mrr * 12 * 100) / 100;
              const currency = subscription.currentPrice.currency;
              const isPaying =
                subscription.status === 'ACTIVE' ||
                subscription.status === 'PAST_DUE' ||
                subscription.status === 'GRACE';
              return (
                <>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-md border border-line bg-white/50 px-3 py-3">
                      <dt className="text-xs text-muted">MRR</dt>
                      <dd className="mt-0.5 text-2xl font-semibold text-ink">
                        {currency} {mrr.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </dd>
                    </div>
                    <div className="rounded-md border border-line bg-white/50 px-3 py-3">
                      <dt className="text-xs text-muted">ARR</dt>
                      <dd className="mt-0.5 text-2xl font-semibold text-ink">
                        {currency} {arr.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </dd>
                    </div>
                    <div className="rounded-md border border-line bg-white/50 px-3 py-3">
                      <dt className="text-xs text-muted">Paid seats</dt>
                      <dd className="mt-0.5 text-2xl font-semibold text-ink">{isPaying ? seats : 0}</dd>
                    </div>
                    <div className="rounded-md border border-line bg-white/50 px-3 py-3">
                      <dt className="text-xs text-muted">Billing interval</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-ink">
                        {interval === 'YEARLY' ? 'Yearly' : 'Monthly'}
                      </dd>
                    </div>
                  </dl>
                  {!isPaying ? (
                    <p className="mt-3 text-xs leading-5 text-faint">
                      This subscription is not currently paying, so it contributes nothing to recurring revenue until it
                      becomes active.
                    </p>
                  ) : null}
                  <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-faint">
                    MRR is the run rate for the current period (plan price normalised to a month, times paid seats).
                    Collected revenue is reported from paid invoices and will differ from MRR because it reflects billing
                    history rather than the forward run rate.
                  </p>
                </>
              );
            })()}
          </section>

          <section className="gmms-card p-5">
            <h2 className="font-display text-xl tracking-tight text-ink">Licence seats</h2>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-md border border-line bg-white/50 px-3 py-3"><dt className="text-xs text-muted">Assigned</dt><dd className="mt-0.5 text-2xl font-semibold text-ink">{seats.assigned}</dd></div>
              <div className="rounded-md border border-line bg-white/50 px-3 py-3"><dt className="text-xs text-muted">Reserved</dt><dd className="mt-0.5 text-2xl font-semibold text-ink">{seats.reserved}</dd></div>
              <div className="rounded-md border border-line bg-white/50 px-3 py-3"><dt className="text-xs text-muted">Available</dt><dd className="mt-0.5 text-2xl font-semibold text-green">{seats.available}</dd></div>
              <div className="rounded-md border border-line bg-white/50 px-3 py-3"><dt className="text-xs text-muted">Quantity</dt><dd className="mt-0.5 text-2xl font-semibold text-ink">{seats.quantity}</dd></div>
            </dl>
            {company && subscription ? (
              canManageSeats ? (
                <div className="mt-5 border-t border-line pt-4">
                  <SeatQuantityForm action={adjustSeatQuantityAction.bind(null, workspaceId)} currentQuantity={seats.quantity} minSeats={plan?.minSeats ?? 1} maxSeats={plan?.maxSeats ?? null} />
                </div>
              ) : (
                <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">You can view seat counts but do not have permission to change them in this subscription state.</p>
              )
            ) : !company ? (
              <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">Personal workspaces include access for their owner without a managed seat pool.</p>
            ) : null}
          </section>

          <section className="gmms-card p-5">
            <h2 className="font-display text-xl tracking-tight text-ink">Billing account</h2>
            {overview.billingAccount ? (
              <dl className="mt-4 space-y-2 text-sm">
                <div><dt className="gmms-label">Legal name</dt><dd className="mt-0.5 text-ink">{overview.billingAccount.legalName}</dd></div>
                <div><dt className="gmms-label">Billing email</dt><dd className="mt-0.5 break-words text-ink">{overview.billingAccount.billingEmail}</dd></div>
                <div><dt className="gmms-label">Country / currency</dt><dd className="mt-0.5 text-ink">{overview.billingAccount.countryCode ?? '—'} · {overview.billingAccount.currency}</dd></div>
                <div><dt className="gmms-label">Address</dt><dd className="mt-0.5 text-ink">{[overview.billingAccount.addressLine1, overview.billingAccount.city, overview.billingAccount.stateRegion, overview.billingAccount.postalCode].filter(Boolean).join(', ') || 'Not recorded'}</dd></div>
                {overview.billingAccount.taxId ? <div><dt className="gmms-label">Tax ID</dt><dd className="mt-0.5 text-ink">{overview.billingAccount.taxId}</dd></div> : null}
              </dl>
            ) : (
              <p className="mt-3 text-sm leading-6 text-muted">No billing account is recorded for this workspace yet. It will be used for invoices and payment follow-up in a later phase.</p>
            )}
          </section>
        </aside>
      </div>

      <section className="gmms-card p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Plan features</h2>
            <p className="mt-1 text-sm text-muted">Entitlement values come from the plan version stored in the database.</p>
          </div>
          {plan ? <p className="text-xs text-faint">{plan.name} · version {plan.versionNo} · trial {plan.trialDays} days</p> : null}
        </div>
        {features.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No plan features are configured for this subscription.</p>
        ) : (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {features.map((feature) => (
              <div key={feature.key} className="rounded-md border border-line bg-white/50 px-3.5 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">{feature.name}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-faint">{feature.key}</p>
                  </div>
                  <span className={'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ' + (feature.enabled ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>{feature.enabled ? 'Included' : 'Off'}</span>
                </div>
                <p className="mt-2 text-xs text-muted">
                  {feature.valueType === 'QUOTA'
                    ? feature.limitValue === null ? 'No quota value set' : feature.limitValue + (feature.unit ? ' ' + feature.unit : '') + (feature.quotaPeriod ? ' / ' + feature.quotaPeriod.toLowerCase() : '')
                    : feature.valueType === 'LEVEL'
                      ? feature.limitValue !== null ? 'Level ' + feature.limitValue : feature.enabled ? 'Enabled' : 'Not included'
                      : feature.enabled ? 'Included in plan' : 'Not included in plan'}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-display text-xl tracking-tight text-ink">Invoices</h2>
            <p className="mt-1 text-xs text-faint">Invoice records are stored for future payment follow-up.</p>
          </div>
          {overview.invoices.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted">No invoices have been generated.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="gmms-table">
                <thead><tr><th>Invoice</th><th>Status</th><th>Total</th><th>Due</th></tr></thead>
                <tbody>
                  {overview.invoices.map((invoice) => (
                    <tr key={invoice.id}>
                      <td><span className="font-mono text-xs text-ink">{invoice.invoiceNumber}</span><p className="mt-0.5 text-[11px] text-faint">{formatDate(invoice.issuedAt ?? invoice.createdAt, access.workspace.timezone)}</p></td>
                      <td className="text-muted">{invoiceStatusLabel[invoice.status] ?? invoice.status}</td>
                      <td className="text-muted">{money(invoice.total, invoice.currency)}</td>
                      <td className="text-muted">{invoice.dueAt ? formatDate(invoice.dueAt, access.workspace.timezone) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-display text-xl tracking-tight text-ink">Subscription history</h2>
            <p className="mt-1 text-xs text-faint">Seat changes and status events written by subscription services.</p>
          </div>
          {overview.subscriptionEvents.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted">No subscription events have been recorded.</p>
          ) : (
            <ul className="divide-y divide-line/70">
              {overview.subscriptionEvents.map((event) => (
                <li key={event.id} className="px-5 py-3">
                  <p className="text-sm font-semibold text-ink">{event.eventType.replaceAll('_', ' ').toLowerCase()}</p>
                  <p className="mt-1 text-xs text-faint">
                    {event.fromStatus || event.toStatus ? (event.fromStatus ?? '—') + ' → ' + (event.toStatus ?? '—') + ' · ' : ''}
                    {event.effectiveAt ? formatDateTime(event.effectiveAt, access.workspace.timezone) : formatDateTime(event.createdAt, access.workspace.timezone)}
                  </p>
                  {event.reason ? <p className="mt-1 text-xs leading-5 text-muted">{event.reason}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

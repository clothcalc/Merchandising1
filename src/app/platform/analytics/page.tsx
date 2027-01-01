import Link from 'next/link';
import type { Metadata } from 'next';
import { requireCurrentSession } from '@/lib/auth/next';
import { getPlatformActor, getPlatformAnalytics, platformRoleLabel } from '@/lib/platform/analytics';
import { PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Platform analytics' };
export const dynamic = 'force-dynamic';

function money(currency: string, value: number): string {
  return (
    currency +
    ' ' +
    value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

export default async function PlatformAnalyticsPage() {
  await requireCurrentSession('/platform/analytics');
  // getPlatformActor throws PermissionError for anyone without an active
  // platform staff assignment, so no platform data leaks to other signed-in users.
  let actor;
  try {
    actor = await getPlatformActor(['SUPER_ADMIN', 'MODERATOR', 'SUPPORT_ADMIN']);
  } catch {
    return (
      <div className="mx-auto max-w-xl p-8">
        <div className="gmms-card p-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Platform</p>
          <h1 className="mt-3 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
            Platform access required
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted">
            Platform analytics shows subscription revenue across every workspace, so it is limited to users holding an
            active Super Admin, Moderator or Support Admin assignment.
          </p>
          <div className="mt-6">
            <Link href="/workspaces" className="gmms-button">Back to workspaces</Link>
          </div>
        </div>
      </div>
    );
  }

  const analytics = await getPlatformAnalytics();
  const primaryMrr = analytics.mrrByCurrency[0] ?? null;
  const roleLabel = platformRoleLabel(actor.role);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <PageHeader
        overline={'Platform · ' + roleLabel}
        title="Subscription analytics"
        description="Recurring revenue, plan mix, collections and churn across every workspace. Figures are grouped by currency and never converted."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/platform/activity" className="gmms-button-secondary">
              Activity log
            </Link>
            <Link href="/platform/workspaces" className="gmms-button-secondary">
              Workspaces &amp; access
            </Link>
          </div>
        }
      />

      <section aria-label="Platform totals" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Workspaces', value: analytics.totals.workspaceCount },
          { label: 'Company workspaces', value: analytics.totals.companyWorkspaces },
          { label: 'Personal workspaces', value: analytics.totals.personalWorkspaces },
          { label: 'Paid seats', value: analytics.totals.paidSeats },
          { label: 'Active subscriptions', value: analytics.totals.activeSubscriptions },
          { label: 'Trialing', value: analytics.totals.trialingSubscriptions },
          { label: 'Past due', value: analytics.totals.pastDueSubscriptions },
          { label: 'Expired / suspended', value: analytics.totals.expiredSubscriptions }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-5">
            <p className="gmms-label">{card.label}</p>
            <p className="mt-2 font-display text-[2rem] font-semibold leading-none tracking-[-0.03em] text-ink">
              {card.value}
            </p>
          </div>
        ))}
      </section>

      <section aria-label="Recurring revenue" className="grid gap-4 lg:grid-cols-3">
        {analytics.mrrByCurrency.length === 0 ? (
          <div className="gmms-card p-5 lg:col-span-3">
            <p className="text-sm text-muted">No paying subscriptions yet, so MRR is zero.</p>
          </div>
        ) : (
          analytics.mrrByCurrency.map((line) => (
            <div key={line.currency} className="gmms-card p-5">
              <p className="gmms-label">MRR · {line.currency}</p>
              <p className="mt-2 font-display text-[2rem] font-semibold leading-none tracking-[-0.03em] text-ink">
                {money(line.currency, line.mrr)}
              </p>
              <p className="mt-2 text-xs text-faint">
                ARR {money(line.currency, line.arr)} · {line.subscriptionCount} subscription
                {line.subscriptionCount === 1 ? '' : 's'}
              </p>
            </div>
          ))
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-display text-xl tracking-tight text-ink">Revenue by plan</h2>
            <p className="mt-1 text-xs text-faint">Monthly recurring revenue per plan and currency</p>
          </div>
          {analytics.revenueByPlan.length === 0 ? (
            <p className="px-5 py-5 text-sm text-muted">No paying plan revenue yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-surface2/60">
                  {['Plan', 'Audience', 'Subs', 'Seats', 'MRR', 'ARR'].map((header) => (
                    <th
                      key={header}
                      className={
                        'px-4 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-faint ' +
                        (['Subs', 'Seats', 'MRR', 'ARR'].includes(header) ? 'text-right' : 'text-left')
                      }
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {analytics.revenueByPlan.map((line) => (
                  <tr key={line.planCode + line.currency + line.interval} className="border-b border-line/60 last:border-0">
                    <td className="px-4 py-2 text-ink2">{line.planName}</td>
                    <td className="px-4 py-2 text-muted">{line.audience === 'COMPANY' ? 'Company' : 'Individual'}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{line.subscriptionCount}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{line.seats}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{money(line.currency, line.mrr)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{money(line.currency, line.arr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-display text-xl tracking-tight text-ink">Revenue by country</h2>
            <p className="mt-1 text-xs text-faint">MRR alongside invoiced and collected value</p>
          </div>
          {analytics.revenueByCountry.length === 0 ? (
            <p className="px-5 py-5 text-sm text-muted">No country revenue yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-surface2/60">
                  {['Country', 'Subs', 'MRR', 'Invoiced', 'Collected'].map((header) => (
                    <th
                      key={header}
                      className={
                        'px-4 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-faint ' +
                        (header === 'Country' ? 'text-left' : 'text-right')
                      }
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {analytics.revenueByCountry.map((line) => (
                  <tr key={line.countryCode + line.currency} className="border-b border-line/60 last:border-0">
                    <td className="px-4 py-2 text-ink2">{line.countryCode}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{line.subscriptionCount}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{money(line.currency, line.mrr)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{money(line.currency, line.invoicedTotal)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink2">{money(line.currency, line.collectedTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="gmms-card p-5">
          <h2 className="font-display text-xl tracking-tight text-ink">Churn and trial conversion</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md border border-line bg-white/50 px-3 py-3">
              <dt className="text-xs text-muted">Churned ({analytics.churn.windowDays}d)</dt>
              <dd className="mt-0.5 text-2xl font-semibold text-ink">{analytics.churn.churnedSubscriptions}</dd>
            </div>
            <div className="rounded-md border border-line bg-white/50 px-3 py-3">
              <dt className="text-xs text-muted">Churn rate</dt>
              <dd className="mt-0.5 text-2xl font-semibold text-ink">{analytics.churn.churnRatePercent}%</dd>
            </div>
            <div className="rounded-md border border-line bg-white/50 px-3 py-3">
              <dt className="text-xs text-muted">Trials started</dt>
              <dd className="mt-0.5 text-2xl font-semibold text-ink">{analytics.churn.trialStarts}</dd>
            </div>
            <div className="rounded-md border border-line bg-white/50 px-3 py-3">
              <dt className="text-xs text-muted">Trial conversion</dt>
              <dd className="mt-0.5 text-2xl font-semibold text-green">{analytics.churn.trialConversionPercent}%</dd>
            </div>
          </dl>
        </section>

        <section className="gmms-card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-display text-xl tracking-tight text-ink">Invoices and collections</h2>
            <p className="mt-1 text-xs text-faint">
              {analytics.invoices.issuedCount} issued · {analytics.invoices.paidCount} paid
            </p>
          </div>
          <div className="grid gap-px bg-line/60 sm:grid-cols-2">
            <div className="bg-paper px-5 py-4">
              <p className="gmms-label">Outstanding</p>
              {analytics.invoices.outstandingByCurrency.length === 0 ? (
                <p className="mt-2 text-sm text-muted">Nothing outstanding.</p>
              ) : (
                analytics.invoices.outstandingByCurrency.map((line) => (
                  <p key={line.currency} className="mt-1 text-sm text-ink2">
                    {money(line.currency, line.outstanding)}{' '}
                    <span className="text-xs text-faint">({line.invoiceCount} invoice{line.invoiceCount === 1 ? '' : 's'})</span>
                  </p>
                ))
              )}
            </div>
            <div className="bg-paper px-5 py-4">
              <p className="gmms-label">Collected</p>
              {analytics.invoices.collectedByCurrency.length === 0 ? (
                <p className="mt-2 text-sm text-muted">Nothing collected yet.</p>
              ) : (
                analytics.invoices.collectedByCurrency.map((line) => (
                  <p key={line.currency} className="mt-1 text-sm text-ink2">
                    {money(line.currency, line.collected)}{' '}
                    <span className="text-xs text-faint">({line.invoiceCount} invoice{line.invoiceCount === 1 ? '' : 's'})</span>
                  </p>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      <section className="gmms-card overflow-hidden">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-xl tracking-tight text-ink">Newest workspaces</h2>
          <p className="mt-1 text-xs text-faint">Latest signups with their plan and current MRR</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-line bg-surface2/60">
                {['Workspace', 'Type', 'Country', 'Plan', 'Status', 'Seats', 'MRR', 'Created'].map((header) => (
                  <th
                    key={header}
                    className={
                      'px-4 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-faint ' +
                      (['Seats', 'MRR'].includes(header) ? 'text-right' : 'text-left')
                    }
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {analytics.recentWorkspaces.map((workspace) => (
                <tr key={workspace.workspaceId} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-2 font-semibold text-ink">{workspace.name}</td>
                  <td className="px-4 py-2 text-muted">{workspace.type === 'COMPANY' ? 'Company' : 'Personal'}</td>
                  <td className="px-4 py-2 text-muted">{workspace.countryCode ?? '—'}</td>
                  <td className="px-4 py-2 text-muted">{workspace.planName ?? '—'}</td>
                  <td className="px-4 py-2 text-muted">{workspace.status.replace(/_/g, ' ').toLowerCase()}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-ink2">{workspace.seatQuantity}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-ink2">
                    {workspace.currency ? money(workspace.currency, workspace.mrr) : '—'}
                  </td>
                  <td className="px-4 py-2 text-muted">{workspace.createdAt.toISOString().slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="gmms-card p-5">
        <h2 className="font-display text-lg tracking-tight text-ink">How these figures are defined</h2>
        <ul className="mt-3 space-y-1.5 text-xs leading-5 text-muted">
          {analytics.notes.map((note) => (
            <li key={note} className="flex gap-2">
              <span aria-hidden="true" className="text-faint">—</span>
              <span>{note}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-faint">
          Signed in as {actor.email} ({roleLabel}) · generated{' '}
          {analytics.generatedAt.toISOString().replace('T', ' ').slice(0, 19)} UTC
          {primaryMrr ? ' · primary currency ' + primaryMrr.currency : ''}
        </p>
      </section>
    </div>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getOperationsRisk, riskFactorTypes, type RiskFactorType } from '@/lib/workflow/operations-risk';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Order risk' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

const factorLabel: Record<RiskFactorType, string> = {
  TNA: 'T&A',
  APPROVAL: 'Approval',
  MATERIAL: 'Material',
  PRODUCTION: 'Production',
  QUALITY: 'Quality',
  SHIPMENT: 'Shipment',
  PAYMENT: 'Payment'
};

function severityTone(severity: string): string {
  return severity === 'CRITICAL'
    ? 'border-red/20 bg-redSoft text-red'
    : 'border-amber/30 bg-amberSoft text-[#6E4E14]';
}

function factorTone(type: string): string {
  if (type === 'QUALITY') return 'border-red/20 bg-redSoft text-red';
  if (type === 'PRODUCTION') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (type === 'MATERIAL') return 'border-accent/30 bg-accentSoft text-accent';
  return 'border-line bg-surface2 text-muted';
}

export default async function RiskPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const features = access.entitlement.features;
  const allowed =
    canAccess(access, { permission: 'order.read', mode: 'read' }) &&
    (features['module.orders']?.enabled === true ||
      features['module.tna']?.enabled === true ||
      features['module.production']?.enabled === true ||
      features['module.quality']?.enabled === true ||
      features['module.shipment']?.enabled === true ||
      features['module.payments']?.enabled === true);
  if (!allowed) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const severityFilter = first(query.severity).toUpperCase();
  const typeFilter = first(query.type).toUpperCase() as RiskFactorType | '';
  const all = await getOperationsRisk(session.userId, workspaceId);
  const items = all.filter((item) => {
    if (severityFilter && item.severity !== severityFilter) return false;
    if (typeFilter && !item.factors.some((factor) => factor.type === typeFilter)) return false;
    return true;
  });
  const base = '/app/' + workspaceId;
  const criticalCount = all.filter((item) => item.severity === 'CRITICAL').length;
  const warningCount = all.filter((item) => item.severity === 'WARNING').length;
  const byType = (type: RiskFactorType) => all.filter((item) => item.factors.some((factor) => factor.type === type)).length;
  const featureLinks = [
    features['module.tna']?.enabled && access.permissions.has('tna.read')
      ? { label: 'T&A board', href: base + '/tna' }
      : null,
    features['module.samples']?.enabled && access.permissions.has('sample.read')
      ? { label: 'Samples', href: base + '/samples' }
      : null,
    features['module.materials']?.enabled &&
    (access.permissions.has('fabric_booking.read') ||
      access.permissions.has('trim_booking.read') ||
      access.permissions.has('lab_dip.read'))
      ? { label: 'Materials', href: base + '/materials' }
      : null,
    features['module.production']?.enabled && access.permissions.has('production_report.read')
      ? { label: 'Production', href: base + '/production' }
      : null,
    features['module.quality']?.enabled &&
    (access.permissions.has('quality_inspection.read') || access.permissions.has('defect.read'))
      ? { label: 'Quality', href: base + '/quality' }
      : null,
    features['module.shipment']?.enabled && access.permissions.has('shipment.read')
      ? { label: 'Shipments', href: base + '/shipments' }
      : null,
    features['module.payments']?.enabled && access.permissions.has('payment_receipt.read')
      ? { label: 'Payments', href: base + '/payments' }
      : null
  ].filter((link): link is { label: string; href: string } => link !== null);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Combined order risk"
        title="Orders and production at risk"
        description="Risk rules combine T&A critical-path and overdue activities, buyer approval and material alerts, production shortfall/overdue plans, failed inspections and open corrective actions, overdue shipments and overdue invoices or unconfirmed payment receipts."
        actions={
          <>
            <Link href={base + '/dashboard'} className="gmms-button-secondary">Dashboard</Link>
            {featureLinks.map((link) => (
              <Link key={link.href} href={link.href} className="gmms-button-secondary">{link.label}</Link>
            ))}
          </>
        }
      />

      <section aria-label="Risk summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 xl:grid-cols-9">
        {[
          { label: 'Open risk groups', value: all.length, cls: 'text-ink' },
          { label: 'Critical', value: criticalCount, cls: 'text-red' },
          { label: 'Warning', value: warningCount, cls: 'text-[#6E4E14]' },
          { label: 'T&A risk', value: byType('TNA'), cls: 'text-ink' },
          { label: 'Approval / material', value: byType('APPROVAL') + byType('MATERIAL'), cls: 'text-ink' },
          { label: 'Production risk', value: byType('PRODUCTION'), cls: 'text-ink' },
          { label: 'Quality risk', value: byType('QUALITY'), cls: 'text-ink' },
          { label: 'Shipment risk', value: byType('SHIPMENT'), cls: 'text-ink' },
          { label: 'Payment risk', value: byType('PAYMENT'), cls: 'text-ink' }
        ].map((card) => (
          <div key={card.label} className="gmms-card p-4">
            <p className="gmms-label">{card.label}</p>
            <p className={'mt-1 font-display text-2xl font-semibold ' + card.cls}>{card.value}</p>
          </div>
        ))}
      </section>

      <section className="gmms-card flex flex-wrap items-center gap-2 p-4 sm:px-5">
        <span className="text-xs font-semibold text-muted">Filter:</span>
        <Link href={base + '/risk'} className={!severityFilter && !typeFilter ? 'gmms-button gmms-button-small' : 'gmms-button-secondary gmms-button-small'}>All</Link>
        <Link href={base + '/risk?severity=CRITICAL'} className={severityFilter === 'CRITICAL' ? 'gmms-button gmms-button-small' : 'gmms-button-secondary gmms-button-small'}>Critical only</Link>
        <Link href={base + '/risk?severity=WARNING'} className={severityFilter === 'WARNING' ? 'gmms-button gmms-button-small' : 'gmms-button-secondary gmms-button-small'}>Warning only</Link>
        {(['TNA', 'APPROVAL', 'MATERIAL', 'PRODUCTION', 'QUALITY', 'SHIPMENT', 'PAYMENT'] as RiskFactorType[]).map((type) => (
          <Link
            key={type}
            href={base + '/risk?type=' + type}
            className={typeFilter === type ? 'gmms-button gmms-button-small' : 'gmms-button-secondary gmms-button-small'}
          >
            {factorLabel[type]}
          </Link>
        ))}
        {severityFilter ? <span className="text-xs text-faint">Showing severity {severityFilter.toLowerCase()}.</span> : null}
      </section>

      {items.length === 0 ? (
        <EmptyState
          title={all.length === 0 ? 'No orders currently at risk' : 'No risk groups match this filter'}
          description={
            all.length === 0
              ? 'T&A activities are on track, approvals and materials are clear, production plans are meeting plan, and no failed inspections or corrective actions are open.'
              : 'Clear the filter to see all at-risk orders and production orders.'
          }
          action={all.length > 0 ? <Link href={base + '/risk'} className="gmms-button">Clear filter</Link> : undefined}
        />
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <section key={item.orderId + ':' + (item.productionOrderId ?? 'order')} className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-display text-lg tracking-tight text-ink">
                    <Link href={base + '/orders/' + item.orderId} className="underline-offset-4 hover:underline">
                      {item.orderNo}
                    </Link>
                    {item.productionOrderNo ? (
                      <>
                        {' / '}
                        {features['module.production']?.enabled && access.permissions.has('production_report.read') ? (
                          <Link href={base + '/production/' + item.productionOrderId} className="underline-offset-4 hover:underline">
                            {item.productionOrderNo}
                          </Link>
                        ) : (
                          item.productionOrderNo
                        )}
                      </>
                    ) : null}
                  </h2>
                  <p className="mt-1 text-xs text-faint">
                    Buyer {item.buyerName}
                    {item.factoryName ? ' - factory ' + item.factoryName : ''}
                    {' - '}{riskFactorTypes(item).map((type) => factorLabel[type]).join(', ')}
                  </p>
                </div>
                <span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + severityTone(item.severity)}>
                  {item.severity === 'CRITICAL' ? 'Critical' : 'Warning'}
                </span>
              </div>
              <ul className="divide-y divide-line/70">
                {item.factors.map((factor) => (
                  <li key={factor.sourceType + '-' + factor.sourceId + '-' + factor.message} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 sm:px-6">
                    <div className="min-w-0">
                      <p className="text-sm text-ink2">{factor.message}</p>
                      <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
                        {factor.sourceType} - {factor.sourceId.slice(0, 8)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + factorTone(factor.type)}>
                        {factorLabel[factor.type]}
                      </span>
                      <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + severityTone(factor.severity)}>
                        {factor.severity === 'CRITICAL' ? 'Critical' : 'Warning'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

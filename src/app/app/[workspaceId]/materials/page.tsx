import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listFabricBookings, listLabDips, listTrimBookings } from '@/lib/workflow/materials';
import { getStorageUsage } from '@/lib/workflow/storage';
import { formatBytes } from '@/lib/workflow/materials-calc';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Materials' };

function tone(status: string): string {
  if (status === 'SHORT' || status === 'REJECTED' || status === 'OVERDUE') return 'border-red/20 bg-redSoft text-red';
  if (status === 'PARTIAL_DELIVERED' || status === 'SUBMITTED' || status === 'PENDING') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (status === 'DELIVERED' || status === 'APPROVED') return 'border-green/20 bg-greenSoft text-green';
  return 'border-line bg-surface2 text-muted';
}

export default async function MaterialsPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const canFabric = canWorkflowPage(access, 'fabric_booking.read', 'module.materials');
  const canTrim = canWorkflowPage(access, 'trim_booking.read', 'module.materials');
  const canLabDip = canWorkflowPage(access, 'lab_dip.read', 'module.materials');
  if (!canFabric && !canTrim && !canLabDip) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const canCreateFabric = canWorkflowPage(access, 'fabric_booking.create', 'module.materials', 'write');
  const canCreateTrim = canWorkflowPage(access, 'trim_booking.create', 'module.materials', 'write');
  const canCreateLabDip = canWorkflowPage(access, 'lab_dip.create', 'module.materials', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.materials');
  const [fabric, trims, labDips, storage] = await Promise.all([
    canFabric ? listFabricBookings(session.userId, workspaceId, { limit: 50 }) : Promise.resolve(null),
    canTrim ? listTrimBookings(session.userId, workspaceId, { limit: 50 }) : Promise.resolve(null),
    canLabDip ? listLabDips(session.userId, workspaceId, { limit: 50 }) : Promise.resolve(null),
    canReadDocs ? getStorageUsage(session.userId, workspaceId).catch(() => null) : Promise.resolve(null)
  ]);
  const base = '/app/' + workspaceId;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Materials control"
        title="Fabric, trims & lab dips"
        description="Book materials, follow up supplier deliveries, reconcile partial receipts and shortages, and track lab dip rounds and approvals."
        actions={
          <>
            {canCreateLabDip ? <Link href={base + '/materials/lab-dips/new'} className="gmms-button">New lab dip</Link> : null}
            {canCreateFabric ? <Link href={base + '/materials/fabric/new'} className="gmms-button-secondary">New fabric booking</Link> : null}
            {canCreateTrim ? <Link href={base + '/materials/trims/new'} className="gmms-button-secondary">New trim booking</Link> : null}
            <Link href={base + '/approvals'} className="gmms-button-secondary">Approvals</Link>
          </>
        }
      />

      {storage ? (
        <section className="gmms-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-xl tracking-tight text-ink">Document storage usage</h2>
              <p className="mt-1 text-xs text-faint">Sample photos and documents count against the plan storage quota.</p>
            </div>
            <span className="rounded-full border border-line bg-surface2 px-2.5 py-1 text-[11px] font-semibold text-muted">
              {storage.reconciled ? 'Counters reconciled' : 'Counters pending reconciliation'}
            </span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-4">
            <div><p className="gmms-label">Storage used</p><p className="mt-1 font-display text-2xl font-semibold text-ink">{formatBytes(storage.storageBytes)}</p></div>
            <div><p className="gmms-label">Documents</p><p className="mt-1 font-display text-2xl font-semibold text-ink">{storage.documentCount}</p></div>
            <div><p className="gmms-label">Versions</p><p className="mt-1 font-display text-2xl font-semibold text-ink">{storage.documentVersionCount}</p></div>
            <div><p className="gmms-label">Plan quota</p><p className="mt-1 font-display text-2xl font-semibold text-ink">{storage.quota.percentUsed}%</p></div>
          </div>
          <p className="mt-3 text-xs text-muted">{storage.quota.message}</p>
        </section>
      ) : null}

      {fabric ? (
        <section className="gmms-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-display text-xl tracking-tight text-ink">Fabric bookings &amp; mills</h2>
              <p className="mt-1 text-xs text-faint">
                {fabric.summary.total} booking(s) - {fabric.summary.shortage} with shortage - {fabric.summary.delayed} delayed
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={'/api/workspaces/' + workspaceId + '/exports/materials?type=fabric'} className="gmms-button-secondary gmms-button-small">Export fabric CSV</Link>
              {canCreateFabric ? <Link href={base + '/materials/fabric/new'} className="gmms-button gmms-button-small">New fabric booking</Link> : null}
            </div>
          </div>
          {fabric.items.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted sm:px-6">No fabric bookings yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-4 py-3">Booking</th>
                    <th className="px-4 py-3">Order / production</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Required</th>
                    <th className="px-4 py-3">Accepted / received</th>
                    <th className="px-4 py-3">Shortage</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">In-house due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {fabric.items.slice(0, 12).map((item) => (
                    <tr key={item.id} className="hover:bg-surface2/60">
                      <td className="px-4 py-3">
                        <Link href={base + '/materials/fabric/' + item.id} className="font-semibold text-ink underline-offset-4 hover:underline">{item.fabricBookingNo}</Link>
                        <p className="mt-0.5 text-xs text-faint">{item.fabricName}{item.color ? ' - ' + item.color : ''}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{item.order.orderNo}<span className="block text-faint">{item.productionOrder.productionOrderNo}</span></td>
                      <td className="px-4 py-3 text-xs text-muted">{item.supplier?.name ?? '-'}</td>
                      <td className="px-4 py-3 text-xs text-muted">{item.reconciliation.requiredQuantity} {item.unit}</td>
                      <td className="px-4 py-3 text-xs text-muted">{item.reconciliation.totalAccepted} / {item.reconciliation.totalReceived}</td>
                      <td className={'px-4 py-3 text-xs font-semibold ' + (item.reconciliation.hasShortage ? 'text-red' : 'text-green')}>{item.reconciliation.shortageQuantity}</td>
                      <td className="px-4 py-3">
                        <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + tone(item.isOverdue ? 'OVERDUE' : item.derivedStatus)}>{statusLabel(item.derivedStatus)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{item.requiredInHouseDate ? item.requiredInHouseDate.toISOString().slice(0, 10) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {trims ? (
        <section className="gmms-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-display text-xl tracking-tight text-ink">Trims bookings</h2>
              <p className="mt-1 text-xs text-faint">
                {trims.summary.total} booking(s) - {trims.summary.shortage} with shortage - {trims.summary.delayed} delayed
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={'/api/workspaces/' + workspaceId + '/exports/materials?type=trims'} className="gmms-button-secondary gmms-button-small">Export trims CSV</Link>
              {canCreateTrim ? <Link href={base + '/materials/trims/new'} className="gmms-button gmms-button-small">New trim booking</Link> : null}
            </div>
          </div>
          {trims.items.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted sm:px-6">No trim bookings yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-4 py-3">Booking</th>
                    <th className="px-4 py-3">Order / production</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Required</th>
                    <th className="px-4 py-3">Accepted / received</th>
                    <th className="px-4 py-3">Shortage</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">In-house due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {trims.items.slice(0, 12).map((item) => (
                    <tr key={item.id} className="hover:bg-surface2/60">
                      <td className="px-4 py-3">
                        <Link href={base + '/materials/trims/' + item.id} className="font-semibold text-ink underline-offset-4 hover:underline">{item.trimBookingNo}</Link>
                        <p className="mt-0.5 text-xs text-faint">{item.itemName}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{item.order.orderNo}<span className="block text-faint">{item.productionOrder.productionOrderNo}</span></td>
                      <td className="px-4 py-3 text-xs text-muted">{statusLabel(item.trimCategory)}</td>
                      <td className="px-4 py-3 text-xs text-muted">{item.reconciliation.requiredQuantity} {item.unit}</td>
                      <td className="px-4 py-3 text-xs text-muted">{item.reconciliation.totalAccepted} / {item.reconciliation.totalReceived}</td>
                      <td className={'px-4 py-3 text-xs font-semibold ' + (item.reconciliation.hasShortage ? 'text-red' : 'text-green')}>{item.reconciliation.shortageQuantity}</td>
                      <td className="px-4 py-3">
                        <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + tone(item.isOverdue ? 'OVERDUE' : item.derivedStatus)}>{statusLabel(item.derivedStatus)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{item.requiredInHouseDate ? item.requiredInHouseDate.toISOString().slice(0, 10) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {labDips ? (
        <section className="gmms-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-display text-xl tracking-tight text-ink">Lab dips</h2>
              <p className="mt-1 text-xs text-faint">
                {labDips.summary.total} lab dip(s) - {labDips.summary.pending} awaiting decision - {labDips.summary.overdue} overdue
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={'/api/workspaces/' + workspaceId + '/exports/materials?type=lab_dips'} className="gmms-button-secondary gmms-button-small">Export lab dips CSV</Link>
              {canCreateLabDip ? <Link href={base + '/materials/lab-dips/new'} className="gmms-button gmms-button-small">New lab dip</Link> : null}
            </div>
          </div>
          {labDips.items.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted sm:px-6">No lab dips yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-4 py-3">Lab dip</th>
                    <th className="px-4 py-3">Order / production</th>
                    <th className="px-4 py-3">Fabric / supplier</th>
                    <th className="px-4 py-3">Rounds</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Deadline</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {labDips.items.slice(0, 12).map((item) => (
                    <tr key={item.id} className="hover:bg-surface2/60">
                      <td className="px-4 py-3">
                        <Link href={base + '/materials/lab-dips/' + item.id} className="font-semibold text-ink underline-offset-4 hover:underline">{item.labDipNo}</Link>
                        <p className="mt-0.5 text-xs text-faint">{item.colorName}{item.colorCode ? ' (' + item.colorCode + ')' : ''}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{item.order.orderNo}<span className="block text-faint">{item.productionOrder?.productionOrderNo ?? '-'}</span></td>
                      <td className="px-4 py-3 text-xs text-muted">{item.fabricBooking?.fabricName ?? '-'}<span className="block text-faint">{item.supplier?.name ?? ''}</span></td>
                      <td className="px-4 py-3 text-xs text-muted">{item.currentRoundNo}</td>
                      <td className="px-4 py-3">
                        <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + tone(item.isOverdue ? 'OVERDUE' : item.status)}>{statusLabel(item.status)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{item.deadlineString ?? '-'}</td>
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

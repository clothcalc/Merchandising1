import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, isoDateInput, statusLabel } from '@/lib/workflow/page-access';
import {
  getFabricBooking,
  listMaterialFormOptions,
  MATERIAL_BOOKING_STATUSES,
  MATERIAL_PROCESS_STATUSES
} from '@/lib/workflow/materials';
import { listDocumentsForTarget } from '@/lib/workflow/documents';
import { getOrder } from '@/lib/workflow/orders';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DocumentsPanel } from '@/components/workflow/documents-panel';
import { TimelineList } from '@/components/workflow/timeline-list';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import {
  recordFabricDeliveryAction,
  updateFabricBookingAction
} from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'Fabric booking' };

function tone(status: string): string {
  if (status === 'SHORT' || status === 'CANCELLED') return 'border-red/20 bg-redSoft text-red';
  if (status === 'PARTIAL_DELIVERED') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (status === 'DELIVERED') return 'border-green/20 bg-greenSoft text-green';
  return 'border-line bg-surface2 text-muted';
}

export default async function FabricBookingDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; bookingId: string }>;
}) {
  const { workspaceId, bookingId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'fabric_booking.read', 'module.materials')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let booking: Awaited<ReturnType<typeof getFabricBooking>>;
  try {
    booking = await getFabricBooking(session.userId, workspaceId, bookingId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const timezone = access.workspace.timezone;
  const canUpdate = canWorkflowPage(access, 'fabric_booking.update', 'module.materials', 'write');
  const canUpload = canWorkflowPage(access, 'document.upload', 'module.materials', 'write');
  const canReadDocs = canWorkflowPage(access, 'document.read', 'module.materials');
  let options: Awaited<ReturnType<typeof listMaterialFormOptions>> | null = null;
  if (canUpdate) {
    try {
      options = await listMaterialFormOptions(session.userId, workspaceId, 'fabric_booking.read');
    } catch {
      options = null;
    }
  }
  let orderTimeline: Awaited<ReturnType<typeof getOrder>> | null = null;
  try {
    orderTimeline = await getOrder(session.userId, workspaceId, booking.orderId);
  } catch {
    orderTimeline = null;
  }
  let documentCount = 0;
  if (canReadDocs) {
    try {
      documentCount = (await listDocumentsForTarget(session.userId, workspaceId, 'FABRIC_BOOKING', bookingId)).length;
    } catch {
      documentCount = 0;
    }
  }
  const rec = booking.reconciliation;

  return (
    <div className="space-y-7">
      <PageHeader
        overline={'Fabric booking ' + booking.fabricBookingNo}
        title={booking.fabricName}
        description={
          'Order ' + booking.order.orderNo + ' / production ' + booking.productionOrder.productionOrderNo +
          ' / factory ' + booking.productionOrder.factory.name +
          (booking.supplier ? ' / supplier ' + booking.supplier.name : '') + '.'
        }
        actions={
          <>
            <Link href={base + '/materials'} className="gmms-button-secondary">Materials dashboard</Link>
            <Link href={base + '/orders/' + booking.orderId} className="gmms-button-secondary">Open order</Link>
            {booking.approvalRequest ? (
              <Link href={base + '/approvals/' + booking.approvalRequest.id} className="gmms-button">Approval {booking.approvalRequest.approvalNo}</Link>
            ) : null}
          </>
        }
      />

      <section className="grid gap-4 lg:grid-cols-5">
        <div className="gmms-card p-5">
          <p className="gmms-label">Delivery status</p>
          <p className="mt-2"><span className={'inline-flex rounded-full border px-3 py-1 text-xs font-semibold ' + tone(booking.derivedStatus)}>{statusLabel(booking.derivedStatus)}</span></p>
          <p className="mt-3 text-xs text-faint">{rec.deliveryCount} delivery record(s)</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Required</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{rec.requiredQuantity} {booking.unit}</p>
          <p className="mt-3 text-xs text-faint">Consumption {booking.consumptionPerPiece ? Number(booking.consumptionPerPiece) : '-'} / piece</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Received</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">{rec.totalReceived}</p>
          <p className="mt-3 text-xs text-faint">Accepted {rec.totalAccepted} / rejected {rec.totalRejected}</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">Shortage</p>
          <p className={'mt-2 font-display text-2xl font-semibold ' + (rec.hasShortage ? 'text-red' : 'text-green')}>{rec.shortageQuantity}</p>
          <p className="mt-3 text-xs text-faint">{rec.progressPercent}% accepted</p>
        </div>
        <div className="gmms-card p-5">
          <p className="gmms-label">In-house tracking</p>
          <p className="mt-2 text-sm font-semibold text-ink">Due {booking.requiredInHouseDate ? isoDateInput(booking.requiredInHouseDate) : '-'}</p>
          <p className="mt-1 text-xs text-faint">In-house {booking.inHouseDate ? isoDateInput(booking.inHouseDate) : '-'}</p>
          <p className="mt-1 text-xs text-faint">{booking.latestLabDipStatus ? 'Lab dip: ' + statusLabel(booking.latestLabDipStatus) : booking.labDipRequired ? 'Lab dip required' : 'No lab dip'}</p>
        </div>
      </section>

      <section className="gmms-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Deliveries &amp; reconciliation</h2>
            <p className="mt-1 text-xs text-faint">Partial deliveries are separate records; accepted and rejected must add up to received. Totals and shortage are calculated.</p>
          </div>
          <span className="text-xs text-faint">{documentCount} document(s)</span>
        </div>
        {booking.deliveries.length === 0 ? (
          <p className="px-5 py-5 text-sm text-muted sm:px-6">No deliveries recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-3">Delivery date</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Received</th>
                  <th className="px-4 py-3">Accepted</th>
                  <th className="px-4 py-3">Rejected</th>
                  <th className="px-4 py-3">Rejected reason / remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {booking.deliveries.map((delivery) => (
                  <tr key={delivery.id}>
                    <td className="px-4 py-3 text-xs text-muted">{delivery.deliveryDate.toISOString().slice(0, 10)}</td>
                    <td className="px-4 py-3 text-xs text-muted">{delivery.referenceNo ?? '-'}</td>
                    <td className="px-4 py-3 font-medium text-ink">{Number(delivery.receivedQuantity)}</td>
                    <td className="px-4 py-3 text-green">{Number(delivery.acceptedQuantity)}</td>
                    <td className="px-4 py-3 text-red">{Number(delivery.rejectedQuantity)}</td>
                    <td className="px-4 py-3 text-xs text-muted">{delivery.rejectedReason ?? delivery.remarks ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canUpdate ? (
          <div className="border-t border-line bg-surface2/40 p-5 sm:p-6">
            <h3 className="font-display text-lg tracking-tight text-ink">Record a delivery</h3>
            <ActionForm action={recordFabricDeliveryAction.bind(null, workspaceId, bookingId)} className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <TextField name="deliveryDate" label="Delivery date" type="date" hint="Defaults to today" />
                <TextField name="receivedQuantity" label="Received quantity" required type="number" min="0.0001" step="0.0001" />
                <TextField name="acceptedQuantity" label="Accepted quantity" required type="number" min="0" step="0.0001" defaultValue={rec.shortageQuantity > 0 ? Math.min(rec.shortageQuantity, rec.requiredQuantity) : 0} />
                <TextField name="rejectedQuantity" label="Rejected quantity" required type="number" min="0" step="0.0001" defaultValue={0} />
                <TextField name="referenceNo" label="Challan / reference" maxLength={120} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField name="rejectedReason" label="Rejected reason" maxLength={1000} />
                <TextField name="remarks" label="Remarks" maxLength={1000} />
              </div>
              <SubmitButton>Record delivery</SubmitButton>
            </ActionForm>
          </div>
        ) : null}
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)]">
        <div className="space-y-6">
          {canUpdate ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Update booking</h2>
              <ActionForm action={updateFabricBookingAction.bind(null, workspaceId, bookingId)} className="mt-5 space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <SelectField
                    name="supplierId"
                    label="Supplier / mill"
                    defaultValue={booking.supplierId ?? ''}
                    placeholder="Not assigned"
                    options={(options?.suppliers ?? []).map((supplier) => ({ value: supplier.id, label: supplier.code + ' - ' + supplier.name }))}
                  />
                  <TextField name="fabricName" label="Fabric name" required defaultValue={booking.fabricName} maxLength={200} />
                  <TextField name="composition" label="Composition" defaultValue={booking.composition ?? ''} maxLength={200} />
                  <TextField name="construction" label="Construction" defaultValue={booking.construction ?? ''} maxLength={200} />
                  <TextField name="gsm" label="GSM" type="number" min="0" step="0.01" defaultValue={booking.gsm ? Number(booking.gsm) : ''} />
                  <TextField name="color" label="Color" defaultValue={booking.color ?? ''} maxLength={160} />
                  <TextField name="consumptionPerPiece" label="Consumption per piece" type="number" min="0" step="0.0001" defaultValue={booking.consumptionPerPiece ? Number(booking.consumptionPerPiece) : ''} />
                  <TextField name="requiredQuantity" label="Required quantity" required type="number" min="0.0001" step="0.0001" defaultValue={Number(booking.requiredQuantity)} />
                  <TextField name="unit" label="Unit" required defaultValue={booking.unit} maxLength={30} />
                  <TextField name="bookingDate" label="Booking date" type="date" defaultValue={isoDateInput(booking.bookingDate)} />
                  <TextField name="requiredInHouseDate" label="Required in-house date" type="date" defaultValue={isoDateInput(booking.requiredInHouseDate)} />
                  <TextField name="inHouseDate" label="In-house date" type="date" defaultValue={isoDateInput(booking.inHouseDate)} />
                  <SelectField
                    name="status"
                    label="Booking status"
                    defaultValue={['PLANNED', 'BOOKED', 'IN_PRODUCTION', 'IN_TRANSIT', 'CANCELLED'].includes(booking.derivedStatus) ? booking.derivedStatus : 'BOOKED'}
                    options={MATERIAL_BOOKING_STATUSES.filter((status) => ['PLANNED', 'BOOKED', 'IN_PRODUCTION', 'IN_TRANSIT', 'CANCELLED'].includes(status)).map((status) => ({ value: status, label: statusLabel(status) }))}
                    hint="Delivery status is recalculated from delivery records."
                  />
                  <SelectField
                    name="bulkDyeingStatus"
                    label="Bulk dyeing status"
                    defaultValue={booking.bulkDyeingStatus}
                    options={MATERIAL_PROCESS_STATUSES.map((status) => ({ value: status, label: statusLabel(status) }))}
                  />
                  <SelectField
                    name="testingStatus"
                    label="Testing status"
                    defaultValue={booking.testingStatus}
                    options={MATERIAL_PROCESS_STATUSES.map((status) => ({ value: status, label: statusLabel(status) }))}
                  />
                  <TextField name="testingDate" label="Testing date" type="date" defaultValue={isoDateInput(booking.testingDate)} />
                  <SelectField
                    name="inspectionStatus"
                    label="Inspection status"
                    defaultValue={booking.inspectionStatus}
                    options={MATERIAL_PROCESS_STATUSES.map((status) => ({ value: status, label: statusLabel(status) }))}
                  />
                  <TextField name="inspectionDate" label="Inspection date" type="date" defaultValue={isoDateInput(booking.inspectionDate)} />
                  <SelectField
                    name="responsibleUserId"
                    label="Responsible person"
                    defaultValue={booking.responsibleUserId ?? ''}
                    placeholder="Assigned merchandiser"
                    options={(options?.members ?? []).map((member) => ({ value: member.id, label: member.name }))}
                  />
                </div>
                <TextAreaField name="remarks" label="Remarks" defaultValue={booking.remarks ?? ''} rows={2} />
                <SubmitButton>Save booking</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {booking.labDips.length > 0 ? (
            <section className="gmms-card overflow-hidden">
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <h2 className="font-display text-xl tracking-tight text-ink">Linked lab dips</h2>
                <p className="mt-1 text-xs text-faint">Colour rounds linked to this fabric booking</p>
              </div>
              <ul className="divide-y divide-line/70">
                {booking.labDips.map((labDip) => (
                  <li key={labDip.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm sm:px-6">
                    <div>
                      <Link href={base + '/materials/lab-dips/' + labDip.id} className="font-semibold text-ink underline-offset-4 hover:underline">
                        {labDip.labDipNo} - {labDip.colorName}
                      </Link>
                      <p className="mt-0.5 text-xs text-faint">{labDip.currentRoundNo} round(s)</p>
                    </div>
                    <span className="text-xs font-semibold text-muted">{statusLabel(labDip.status)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="gmms-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl tracking-tight text-ink">Order timeline</h2>
                <p className="mt-1 text-xs text-faint">Fabric booking, updates and deliveries appear on the order timeline</p>
              </div>
              {orderTimeline ? <Link href={base + '/orders/' + booking.orderId} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Order</Link> : null}
            </div>
            {orderTimeline ? <TimelineList events={orderTimeline.timeline.slice(0, 15)} timezone={timezone} /> : <p className="px-5 py-5 text-sm text-muted sm:px-6">Order timeline is not available for this role.</p>}
          </section>
        </div>

        <div className="space-y-6">
          <section className="gmms-card p-5 text-sm sm:p-6">
            <h2 className="font-display text-lg tracking-tight text-ink">Material details</h2>
            <dl className="mt-3 space-y-1.5">
              <div className="flex justify-between gap-2"><dt className="text-muted">Composition</dt><dd className="text-right font-medium text-ink">{booking.composition ?? '-'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Construction</dt><dd className="text-right font-medium text-ink">{booking.construction ?? '-'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">GSM</dt><dd className="font-medium text-ink">{booking.gsm ? Number(booking.gsm) : '-'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Color</dt><dd className="font-medium text-ink">{booking.color ?? '-'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Booking date</dt><dd className="font-medium text-ink">{booking.bookingDate ? isoDateInput(booking.bookingDate) : '-'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Responsible</dt><dd className="text-right font-medium text-ink">{booking.responsibleName ?? '-'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Last updated</dt><dd className="text-right font-medium text-ink">{formatDateTime(booking.updatedAt, timezone)}</dd></div>
            </dl>
            {booking.remarks ? <p className="mt-3 text-xs text-muted">{booking.remarks}</p> : null}
          </section>
          <DocumentsPanel
            workspaceId={workspaceId}
            userId={session.userId}
            targetType="FABRIC_BOOKING"
            targetId={bookingId}
            canRead={canReadDocs}
            canUpload={canUpload}
            canUploadVersion={canUpload}
            timezone={timezone}
            heading="Fabric documents & test reports"
          />
        </div>
      </div>
    </div>
  );
}

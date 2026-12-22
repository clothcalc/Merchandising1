import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listQualityFormOptions, QUALITY_INSPECTION_TYPES } from '@/lib/workflow/quality';
import { todayInTimeZone } from '@/lib/workflow/tna-calc';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createInspectionAction } from '@/app/actions/phase5';

export const metadata: Metadata = { title: 'New quality inspection' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function NewInspectionPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'quality_inspection.create', 'module.quality', 'write')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const options = await listQualityFormOptions(session.userId, workspaceId);
  const base = '/app/' + workspaceId;
  const today = todayInTimeZone(access.workspace.timezone);
  const preselect = first(query.productionOrderId);

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Quality control"
        title="Schedule a quality inspection"
        description="Plan fabric, trims, inline, midline or final inspections against a production order. Record the result and any corrective actions from the inspection record."
        actions={
          <>
            <Link href={base + '/quality'} className="gmms-button-secondary">All inspections</Link>
            <Link href={base + '/quality/defects'} className="gmms-button-secondary">Corrective actions</Link>
          </>
        }
      />
      {options.productionOrders.length === 0 ? (
        <section className="gmms-card p-8 text-center sm:p-10">
          <h2 className="font-display text-xl font-semibold text-ink">No production orders available</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Confirm a buyer order or allocate a production order before scheduling quality inspections.
          </p>
          <div className="mt-5 flex justify-center">
            <Link href={base + '/production-orders'} className="gmms-button">Production orders</Link>
          </div>
        </section>
      ) : (
        <section className="gmms-card p-5 sm:p-6">
          <ActionForm action={createInspectionAction.bind(null, workspaceId)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <SelectField
                name="productionOrderId"
                label="Production order"
                required
                placeholder="Select a production order"
                defaultValue={preselect || undefined}
                options={options.productionOrders.map((production) => ({
                  value: production.id,
                  label:
                    production.productionOrderNo + ' - ' + production.order.orderNo + ' / ' +
                    production.order.buyer.name + ' / ' + production.factory.name
                }))}
              />
              <SelectField
                name="type"
                label="Inspection type"
                required
                defaultValue="FINAL"
                options={QUALITY_INSPECTION_TYPES.map((type) => ({ value: type, label: statusLabel(type) }))}
              />
              <TextField name="scheduledDate" label="Scheduled date" type="date" defaultValue={today} />
              <SelectField
                name="fabricBookingId"
                label="Linked fabric booking"
                placeholder="Not linked"
                options={options.productionOrders.flatMap((production) =>
                  production.fabricBookings.map((booking) => ({
                    value: booking.id,
                    label: booking.fabricBookingNo + ' - ' + booking.fabricName + ' (' + production.productionOrderNo + ')'
                  }))
                )}
              />
              <SelectField
                name="trimBookingId"
                label="Linked trim booking"
                placeholder="Not linked"
                options={options.productionOrders.flatMap((production) =>
                  production.trimBookings.map((booking) => ({
                    value: booking.id,
                    label: booking.trimBookingNo + ' - ' + booking.itemName + ' (' + production.productionOrderNo + ')'
                  }))
                )}
              />
              <TextField name="aqlStandard" label="AQL standard" placeholder="ISO 2859-1 AQL 2.5" maxLength={80} />
              <TextField name="lotQuantity" label="Lot quantity" type="number" min="0" step="0.0001" />
              <TextField name="inspectionQuantity" label="Inspection quantity" type="number" min="0" step="0.0001" />
              <TextField name="sampleSize" label="Sample size" type="number" min="1" step="1" />
              <TextField name="inspectorName" label="Inspector name" defaultValue={session.user.name} maxLength={160} />
              <TextField name="inspectionCompany" label="Inspection company / team" maxLength={200} />
            </div>
            <TextAreaField name="remarks" label="Remarks / checklist notes" rows={3} />
            <SubmitButton>Schedule inspection</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}

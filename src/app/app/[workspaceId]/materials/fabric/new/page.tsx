import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listMaterialFormOptions, MATERIAL_PROCESS_STATUSES } from '@/lib/workflow/materials';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { CheckboxField, SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createFabricBookingAction } from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'New fabric booking' };

export default async function NewFabricBookingPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'fabric_booking.create', 'module.materials', 'write')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const options = await listMaterialFormOptions(session.userId, workspaceId, 'fabric_booking.read');
  const base = '/app/' + workspaceId;
  return (
    <div className="space-y-7">
      <PageHeader
        overline="Materials"
        title="New fabric booking"
        description="Book fabric for a production order with supplier, composition, required quantity and in-house date."
        actions={<Link href={base + '/materials'} className="gmms-button-secondary">Materials dashboard</Link>}
      />
      {options.productionOrders.length === 0 ? (
        <p className="gmms-card p-6 text-sm text-muted">No production orders exist yet. Confirm an order or allocate a production order first.</p>
      ) : (
        <section className="gmms-card p-5 sm:p-6">
          <ActionForm action={createFabricBookingAction.bind(null, workspaceId)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <SelectField
                name="productionOrderId"
                label="Production order"
                required
                placeholder="Select production order"
                options={options.productionOrders.map((production) => ({
                  value: production.id,
                  label: production.productionOrderNo + ' - ' + production.order.orderNo + ' / ' + production.factory.name + ' / ' + production.order.buyer.name
                }))}
              />
              <SelectField
                name="supplierId"
                label="Supplier / mill"
                placeholder="Not assigned"
                options={options.suppliers.map((supplier) => ({ value: supplier.id, label: supplier.code + ' - ' + supplier.name }))}
              />
              <TextField name="fabricName" label="Fabric name" required placeholder="Cotton single jersey" maxLength={200} />
              <TextField name="composition" label="Composition" placeholder="100% cotton" maxLength={200} />
              <TextField name="construction" label="Construction" placeholder="Single jersey 160 gsm" maxLength={200} />
              <TextField name="gsm" label="GSM" type="number" min="0" step="0.01" />
              <TextField name="color" label="Color" maxLength={160} />
              <TextField name="consumptionPerPiece" label="Consumption per piece" type="number" min="0" step="0.0001" />
              <TextField name="requiredQuantity" label="Required quantity" required type="number" min="0.0001" step="0.0001" />
              <TextField name="unit" label="Unit" required defaultValue="kg" maxLength={30} />
              <TextField name="bookingDate" label="Booking date" type="date" />
              <TextField name="requiredInHouseDate" label="Required in-house date" type="date" />
              <SelectField
                name="responsibleUserId"
                label="Responsible person"
                placeholder="Assigned merchandiser"
                options={options.members.map((member) => ({ value: member.id, label: member.name }))}
              />
              <SelectField
                name="bulkDyeingStatus"
                label="Bulk dyeing status"
                defaultValue="NOT_STARTED"
                options={MATERIAL_PROCESS_STATUSES.map((status) => ({ value: status, label: statusLabel(status) }))}
              />
              <SelectField
                name="testingStatus"
                label="Testing status"
                defaultValue="NOT_STARTED"
                options={MATERIAL_PROCESS_STATUSES.map((status) => ({ value: status, label: statusLabel(status) }))}
              />
              <SelectField
                name="inspectionStatus"
                label="Inspection status"
                defaultValue="NOT_STARTED"
                options={MATERIAL_PROCESS_STATUSES.map((status) => ({ value: status, label: statusLabel(status) }))}
              />
            </div>
            <CheckboxField name="labDipRequired" label="Lab dip required" description="Track colour lab dip rounds for this fabric booking." />
            <TextAreaField name="remarks" label="Remarks" rows={2} />
            <SubmitButton>Create fabric booking</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}

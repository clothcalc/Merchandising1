import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  listMaterialFormOptions,
  MATERIAL_PROCESS_STATUSES,
  TRIM_CATEGORIES
} from '@/lib/workflow/materials';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createTrimBookingAction } from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'New trim booking' };

export default async function NewTrimBookingPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'trim_booking.create', 'module.materials', 'write')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const options = await listMaterialFormOptions(session.userId, workspaceId, 'trim_booking.read');
  const base = '/app/' + workspaceId;
  return (
    <div className="space-y-7">
      <PageHeader
        overline="Materials"
        title="New trim booking"
        description="Book trims and accessories for a production order with quantity, unit, supplier and in-house date."
        actions={<Link href={base + '/materials'} className="gmms-button-secondary">Materials dashboard</Link>}
      />
      {options.productionOrders.length === 0 ? (
        <p className="gmms-card p-6 text-sm text-muted">No production orders exist yet. Confirm an order or allocate a production order first.</p>
      ) : (
        <section className="gmms-card p-5 sm:p-6">
          <ActionForm action={createTrimBookingAction.bind(null, workspaceId)} className="space-y-5">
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
                label="Supplier"
                placeholder="Not assigned"
                options={options.suppliers.map((supplier) => ({ value: supplier.id, label: supplier.code + ' - ' + supplier.name }))}
              />
              <SelectField
                name="trimCategory"
                label="Trim category"
                required
                defaultValue="LABEL"
                options={TRIM_CATEGORIES.map((category) => ({ value: category, label: statusLabel(category) }))}
              />
              <TextField name="itemName" label="Trim item name" required placeholder="Woven main label" maxLength={200} />
              <TextField name="requiredQuantity" label="Required quantity" required type="number" min="0.0001" step="0.0001" />
              <TextField name="unit" label="Unit" required defaultValue="pcs" maxLength={30} />
              <TextField name="bookingDate" label="Booking date" type="date" />
              <TextField name="requiredInHouseDate" label="Required in-house date" type="date" />
              <SelectField
                name="responsibleUserId"
                label="Responsible person"
                placeholder="Assigned merchandiser"
                options={options.members.map((member) => ({ value: member.id, label: member.name }))}
              />
              <SelectField
                name="productionStatus"
                label="Production status"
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
            <TextAreaField name="description" label="Description" rows={2} />
            <TextAreaField name="remarks" label="Remarks" rows={2} />
            <SubmitButton>Create trim booking</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}

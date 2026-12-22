import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage } from '@/lib/workflow/page-access';
import { listMaterialFormOptions } from '@/lib/workflow/materials';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createLabDipAction } from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'New lab dip' };

export default async function NewLabDipPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'lab_dip.create', 'module.materials', 'write')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const options = await listMaterialFormOptions(session.userId, workspaceId, 'lab_dip.read');
  const base = '/app/' + workspaceId;
  return (
    <div className="space-y-7">
      <PageHeader
        overline="Materials"
        title="New lab dip"
        description="Create a colour lab dip record, then submit round 1 for buyer approval from the lab dip page."
        actions={<Link href={base + '/materials'} className="gmms-button-secondary">Materials dashboard</Link>}
      />
      {options.productionOrders.length === 0 ? (
        <p className="gmms-card p-6 text-sm text-muted">No production orders exist yet. Confirm an order or allocate a production order first.</p>
      ) : (
        <section className="gmms-card p-5 sm:p-6">
          <ActionForm action={createLabDipAction.bind(null, workspaceId)} className="space-y-5">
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
                name="fabricBookingId"
                label="Fabric booking"
                placeholder="Not linked"
                options={options.fabricBookings.map((booking) => ({
                  value: booking.id,
                  label: booking.fabricBookingNo + ' - ' + booking.fabricName
                }))}
              />
              <SelectField
                name="supplierId"
                label="Supplier / mill"
                placeholder="Not assigned"
                options={options.suppliers.map((supplier) => ({ value: supplier.id, label: supplier.code + ' - ' + supplier.name }))}
              />
              <TextField name="colorName" label="Color name" required placeholder="Navy blue" maxLength={160} />
              <TextField name="colorCode" label="Color code / Pantone" placeholder="19-4052 TCX" maxLength={80} />
              <TextField name="targetDate" label="Target approval date" type="date" />
              <SelectField
                name="responsibleUserId"
                label="Responsible person"
                placeholder="Assigned merchandiser"
                options={options.members.map((member) => ({ value: member.id, label: member.name }))}
              />
            </div>
            <TextAreaField name="remarks" label="Remarks" rows={2} />
            <SubmitButton>Create lab dip</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}

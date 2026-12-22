import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  APPROVAL_TYPES,
  listApprovalTargetOptions
} from '@/lib/workflow/approvals';
import { approvalFeatureForType } from '@/lib/workflow/materials-calc';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { CheckboxField, SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createApprovalRequestAction } from '@/app/actions/phase4';

export const metadata: Metadata = { title: 'New approval request' };

export default async function NewApprovalRequestPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const features = access.entitlement.features;
  const allowedTypes = APPROVAL_TYPES.filter((type) => features[approvalFeatureForType(type)]?.enabled === true);
  const canCreate =
    access.permissions.has('approval.create') &&
    allowedTypes.length > 0 &&
    (features['module.samples']?.enabled === true ||
      features['module.materials']?.enabled === true ||
      features['module.orders']?.enabled === true);
  if (!canCreate) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const options = await listApprovalTargetOptions(session.userId, workspaceId);
  const base = '/app/' + workspaceId;
  const samples = options.orders.flatMap((order) =>
    order.samples.map((sample) => ({
      value: sample.id,
      label: sample.sampleNo + ' - ' + sample.title + ' (' + order.orderNo + ')'
    }))
  );
  const labDips = options.orders.flatMap((order) =>
    order.labDips.map((labDip) => ({
      value: labDip.id,
      label: labDip.labDipNo + ' - ' + labDip.colorName + ' (' + order.orderNo + ')'
    }))
  );
  const fabricBookings = options.orders.flatMap((order) =>
    order.fabricBookings.map((booking) => ({
      value: booking.id,
      label: booking.fabricBookingNo + ' - ' + booking.fabricName + ' (' + order.orderNo + ')'
    }))
  );
  const trimBookings = options.orders.flatMap((order) =>
    order.trimBookings.map((booking) => ({
      value: booking.id,
      label: booking.trimBookingNo + ' - ' + booking.itemName + ' (' + order.orderNo + ')'
    }))
  );

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Buyer approvals"
        title="New approval request"
        description="Create an order-level or production-order-level buyer decision request. Submit now or keep it as a draft."
        actions={<Link href={base + '/approvals'} className="gmms-button-secondary">All approvals</Link>}
      />
      <section className="gmms-card p-5 sm:p-6">
        <ActionForm action={createApprovalRequestAction.bind(null, workspaceId)} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SelectField
              name="orderId"
              label="Order"
              required
              placeholder="Select an order"
              options={options.orders.map((order) => ({
                value: order.id,
                label: order.orderNo + ' - ' + order.buyer.name + (order.styleNo ? ' (' + order.styleNo + ')' : '')
              }))}
            />
            <SelectField
              name="productionOrderId"
              label="Production order"
              placeholder="Order-level approval"
              options={options.orders.flatMap((order) =>
                order.productionOrders.map((production) => ({
                  value: production.id,
                  label: production.productionOrderNo + ' - ' + order.orderNo + ' / ' + production.factory.name
                }))
              )}
            />
            <SelectField
              name="type"
              label="Approval type"
              required
              defaultValue="PP_SAMPLE"
              options={allowedTypes.map((type) => ({ value: type, label: statusLabel(type) }))}
            />
            <TextField name="title" label="Title" required placeholder="PP sample approval - style 123" maxLength={200} />
            <TextField name="deadline" label="Buyer approval deadline" type="date" />
            <SelectField
              name="responsibleUserId"
              label="Responsible person"
              placeholder="Assigned merchandiser"
              options={options.members.map((member) => ({ value: member.id, label: member.name }))}
            />
            <SelectField name="sampleId" label="Linked sample" placeholder="Not linked" options={samples} />
            <SelectField name="labDipId" label="Linked lab dip" placeholder="Not linked" options={labDips} />
            <SelectField name="fabricBookingId" label="Linked fabric booking" placeholder="Not linked" options={fabricBookings} />
            <SelectField name="trimBookingId" label="Linked trim booking" placeholder="Not linked" options={trimBookings} />
          </div>
          <TextAreaField name="description" label="Description / evidence notes" rows={3} />
          <CheckboxField name="submitNow" label="Submit to buyer immediately" description="Moves the request from draft to pending and records the first submission." value="true" />
          <SubmitButton>Create approval request</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

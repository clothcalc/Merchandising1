import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  FOLLOW_UP_CATEGORIES,
  listFollowUpTargetOptions
} from '@/lib/workflow/followups';
import { listWorkspaceMemberOptions } from '@/lib/workflow/shared';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createFollowUpEntryAction } from '@/app/actions/phase3';

export const metadata: Metadata = { title: 'Log a follow-up' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function NewFollowUpPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'followup.create', 'module.tna', 'write')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const [orders, members] = await Promise.all([
    listFollowUpTargetOptions(session.userId, workspaceId),
    listWorkspaceMemberOptions(workspaceId)
  ]);
  const base = '/app/' + workspaceId;
  const presetOrderId = first(query.orderId);
  const presetProductionOrderId = first(query.productionOrderId);
  const productionOptions = orders.flatMap((order) =>
    order.productionOrders.map((production) => ({
      value: production.id,
      label: order.orderNo + ' / ' + production.productionOrderNo + (production.assignedMerchandiserName ? ' - ' + production.assignedMerchandiserName : '')
    }))
  );

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Daily follow-up"
        title="Log a follow-up"
        description="Record the conversation, person contacted and next action. The entry is append-only and automatically appears on the order timeline."
        actions={<Link href={base + '/follow-ups'} className="gmms-button-secondary">Back to worklist</Link>}
      />

      {orders.length === 0 ? (
        <EmptyState
          title="No orders available"
          description="A follow-up is linked to a confirmed or draft order. Create an order first, then log follow-ups against it."
          action={<Link href={base + '/orders'} className="gmms-button">Open orders</Link>}
        />
      ) : (
        <section className="gmms-card p-5 sm:p-6">
          <ActionForm action={createFollowUpEntryAction.bind(null, workspaceId)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                name="orderId"
                label="Order"
                required
                defaultValue={presetOrderId}
                placeholder="Select an order"
                options={orders.map((order) => ({
                  value: order.id,
                  label: order.orderNo + ' - ' + order.buyerName + ' (' + statusLabel(order.status) + ')'
                }))}
              />
              <SelectField
                name="productionOrderId"
                label="Production order (optional)"
                defaultValue={presetProductionOrderId}
                placeholder="Order-level follow-up"
                options={productionOptions}
                hint="When selected, the production order must belong to the chosen order."
              />
              <SelectField
                name="category"
                label="Follow-up category"
                required
                defaultValue="GENERAL"
                options={FOLLOW_UP_CATEGORIES.map((category) => ({ value: category, label: statusLabel(category) }))}
              />
              <TextField name="subject" label="Subject" required maxLength={200} placeholder="e.g. PP sample comments received" />
              <TextField name="personContacted" label="Person contacted" maxLength={200} placeholder="Buyer, factory or supplier contact" />
              <SelectField
                name="responsibleUserId"
                label="Responsible person"
                placeholder="Assigned merchandiser"
                options={members.map((member) => ({ value: member.id, label: member.name }))}
              />
              <TextField name="nextFollowUpDate" label="Next follow-up date" type="date" />
            </div>
            <TextAreaField name="discussion" label="Discussion" rows={4} placeholder="What was discussed and agreed?" />
            <TextAreaField name="nextAction" label="Next action" rows={2} placeholder="The concrete next step and owner" />
            <SubmitButton>Log follow-up</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage } from '@/lib/workflow/page-access';
import { listBuyerOptions } from '@/lib/workflow/catalog';
import { listProductCategories } from '@/lib/workflow/catalog';
import { listWorkspaceMemberOptions } from '@/lib/workflow/shared';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createInquiryAction } from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'New inquiry' };

export default async function NewInquiryPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'inquiry.create', 'module.inquiry', 'write')) {
    return (
      <AccessDenied
        workspaceId={workspaceId}
        title="You cannot create inquiries"
        description="Your role or the workspace subscription does not allow creating inquiries."
      />
    );
  }
  const [buyers, categories, members] = await Promise.all([
    listBuyerOptions(session.userId, workspaceId),
    listProductCategories(session.userId, workspaceId),
    listWorkspaceMemberOptions(workspaceId)
  ]);
  if (buyers.length === 0 || categories.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHeader overline="Merchandising" title="New inquiry" />
        <div className="gmms-card p-6 text-sm leading-6 text-muted">
          Add an active buyer and at least one product category before creating an inquiry.
          <div className="mt-4 flex gap-2">
            <Link href={'/app/' + workspaceId + '/crm/buyers/new'} className="gmms-button">Add buyer</Link>
            <Link href={'/app/' + workspaceId + '/catalog'} className="gmms-button-secondary">Manage categories</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={'/app/' + workspaceId + '/inquiries'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to inquiries</Link>
        <div className="mt-6">
          <PageHeader
            overline="Merchandising"
            title="New inquiry"
            description="Record the buyer's requirement, quantity, target FOB and delivery date. A style is matched or created from the style number."
          />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <ActionForm action={createInquiryAction.bind(null, workspaceId)} className="space-y-6">
          <div className="grid gap-5 sm:grid-cols-2">
            <SelectField name="buyerId" label="Buyer" required placeholder="Select buyer" options={buyers.map((buyer) => ({ value: buyer.id, label: buyer.name + ' (' + buyer.code + ')' }))} />
            <TextField name="reference" label="Inquiry reference" hint="Leave blank to generate the next workspace reference." placeholder="Buyer's inquiry reference" />
            <TextField name="styleNo" label="Style number" required placeholder="ST-1001" />
            <SelectField name="categoryId" label="Product category" required placeholder="Select category" options={categories.map((category) => ({ value: category.id, label: category.name }))} />
            <TextField name="quantity" label="Quantity (pcs)" type="number" step="1" min="1" required />
            <TextField name="targetFob" label="Target FOB (unit price)" type="number" step="0.0001" min="0" required />
            <TextField name="currency" label="Currency" required defaultValue={access.workspace.baseCurrency} maxLength={3} />
            <TextField name="targetDeliveryDate" label="Target delivery date" type="date" required />
            <SelectField name="assignedMerchandiserId" label="Assigned merchandiser" required defaultValue={members.some((member) => member.id === session.userId) ? session.userId : members[0]?.id} options={members.map((member) => ({ value: member.id, label: member.name + ' (' + member.email + ')' }))} />
            <SelectField name="priority" label="Priority" defaultValue="MEDIUM" options={['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((item) => ({ value: item, label: item }))} />
            <TextField name="quotationDeadline" label="Quotation deadline" type="date" />
            <TextField name="receivedAt" label="Inquiry received date" type="date" />
            <TextField name="sizeRange" label="Size range" placeholder="S–XL" />
            <TextField name="colors" label="Colors / colorways" placeholder="Black, Navy, White" hint="Separate with commas." />
            <TextField name="fabricComposition" label="Fabric composition" placeholder="100% cotton" />
            <TextField name="fabricConstruction" label="Fabric construction" placeholder="Single jersey" />
            <TextField name="gsm" label="GSM" type="number" step="0.01" min="0" />
          </div>
          <TextAreaField name="description" label="Product description" rows={3} />
          <TextAreaField name="sampleRequirements" label="Sample requirements" rows={2} />
          <TextAreaField name="buyerInstructions" label="Buyer instructions" rows={2} />
          <div className="flex flex-wrap gap-2">
            <SubmitButton>Create inquiry</SubmitButton>
            <Link href={'/app/' + workspaceId + '/inquiries'} className="gmms-button-secondary">Cancel</Link>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}

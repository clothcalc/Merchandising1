import Link from 'next/link';
import { ActionForm, type FormAction } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { isoDateInput } from '@/lib/workflow/page-access';

export type InquiryFormBuyer = { id: string; name: string; code: string };
export type InquiryFormCategory = { id: string; name: string };
export type InquiryFormMember = { id: string; name: string; email: string };

export type InquiryFormInitial = {
  buyerId?: string | null;
  reference?: string | null;
  styleNo?: string | null;
  categoryId?: string | null;
  quantity?: string | number | null;
  targetFob?: string | number | null;
  currency?: string | null;
  targetDeliveryDate?: Date | string | null;
  assignedMerchandiserId?: string | null;
  priority?: string | null;
  quotationDeadline?: Date | string | null;
  receivedAt?: Date | string | null;
  sizeRange?: string | null;
  colors?: string | null;
  fabricComposition?: string | null;
  fabricConstruction?: string | null;
  gsm?: string | number | null;
  description?: string | null;
  sampleRequirements?: string | null;
  buyerInstructions?: string | null;
};

function textValue(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

export function InquiryForm({
  action,
  formName,
  workspaceId,
  inquiryId,
  buyers,
  categories,
  members,
  initial = {},
  submitLabel,
  cancelHref,
  referenceHint = 'Leave blank to generate the next workspace reference.'
}: {
  action: FormAction;
  formName: string;
  workspaceId: string;
  inquiryId?: string;
  buyers: InquiryFormBuyer[];
  categories: InquiryFormCategory[];
  members: InquiryFormMember[];
  initial?: InquiryFormInitial;
  submitLabel: string;
  cancelHref: string;
  referenceHint?: string;
}) {
  return (
    <ActionForm action={action} name={formName} className="space-y-6">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      {inquiryId ? <input type="hidden" name="inquiryId" value={inquiryId} /> : null}
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField name="buyerId" label="Buyer" required placeholder="Select buyer" defaultValue={initial.buyerId ?? ''} options={buyers.map((buyer) => ({ value: buyer.id, label: buyer.name + ' (' + buyer.code + ')' }))} />
        <TextField name="reference" label="Inquiry reference" hint={referenceHint} placeholder="Buyer's inquiry reference" defaultValue={initial.reference ?? ''} />
        <TextField name="styleNo" label="Style number" required placeholder="ST-1001" defaultValue={initial.styleNo ?? ''} />
        <SelectField name="categoryId" label="Product category" required placeholder="Select category" defaultValue={initial.categoryId ?? ''} options={categories.map((category) => ({ value: category.id, label: category.name }))} />
        <TextField name="quantity" label="Quantity (pcs)" type="number" step="1" min="1" required defaultValue={textValue(initial.quantity)} />
        <TextField name="targetFob" label="Target FOB (unit price)" type="number" step="0.0001" min="0" required defaultValue={textValue(initial.targetFob)} />
        <TextField name="currency" label="Currency" required defaultValue={initial.currency ?? ''} maxLength={3} />
        <TextField name="targetDeliveryDate" label="Target delivery date" type="date" required defaultValue={isoDateInput(initial.targetDeliveryDate)} />
        <SelectField name="assignedMerchandiserId" label="Assigned merchandiser" required defaultValue={initial.assignedMerchandiserId ?? ''} options={members.map((member) => ({ value: member.id, label: member.name + ' (' + member.email + ')' }))} />
        <SelectField name="priority" label="Priority" defaultValue={initial.priority ?? 'MEDIUM'} options={['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((item) => ({ value: item, label: item }))} />
        <TextField name="quotationDeadline" label="Quotation deadline" type="date" defaultValue={isoDateInput(initial.quotationDeadline)} />
        <TextField name="receivedAt" label="Inquiry received date" type="date" defaultValue={isoDateInput(initial.receivedAt)} />
        <TextField name="sizeRange" label="Size range" placeholder="S–XL" defaultValue={initial.sizeRange ?? ''} />
        <TextField name="colors" label="Colors / colorways" placeholder="Black, Navy, White" hint="Separate with commas." defaultValue={initial.colors ?? ''} />
        <TextField name="fabricComposition" label="Fabric composition" placeholder="100% cotton" defaultValue={initial.fabricComposition ?? ''} />
        <TextField name="fabricConstruction" label="Fabric construction" placeholder="Single jersey" defaultValue={initial.fabricConstruction ?? ''} />
        <TextField name="gsm" label="GSM" type="number" step="0.01" min="0" defaultValue={textValue(initial.gsm)} />
      </div>
      <TextAreaField name="description" label="Product description" rows={3} defaultValue={initial.description ?? ''} />
      <TextAreaField name="sampleRequirements" label="Sample requirements" rows={2} defaultValue={initial.sampleRequirements ?? ''} />
      <TextAreaField name="buyerInstructions" label="Buyer instructions" rows={2} defaultValue={initial.buyerInstructions ?? ''} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="gmms-button-secondary">Cancel</Link>
      </div>
    </ActionForm>
  );
}

'use client';

import { ActionForm, type FormAction } from '@/components/forms/action-form';
import { CheckboxField, SelectField, TextAreaField, TextField, FormSection } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';

type BuyerInitial = {
  code: string;
  name: string;
  countryCode: string | null;
  address: string | null;
  website: string | null;
  paymentTerms: string | null;
  incoterms: string | null;
  instructions: string | null;
};

export function BuyerForm({ action, initial, submitLabel = 'Save buyer' }: { action: FormAction; initial?: BuyerInitial; submitLabel?: string }) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="Identity" description="Codes and names are unique within this workspace. Archived names can be restored later.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="code" label="Buyer code" required defaultValue={initial?.code} placeholder="e.g. BY-001" hint="Unique in this workspace, including archived buyers." />
          <TextField name="name" label="Buyer name" required defaultValue={initial?.name} placeholder="e.g. Northline Apparel" />
          <TextField name="countryCode" label="Country code" defaultValue={initial?.countryCode} placeholder="e.g. US" hint="Optional two-letter code." />
          <TextField name="website" label="Website" defaultValue={initial?.website} placeholder="northline.example" hint="http or https is added when omitted." />
        </div>
      </FormSection>
      <FormSection title="Commercial context" description="Terms and guidance your team should see when working with this buyer.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="paymentTerms" label="Payment terms" defaultValue={initial?.paymentTerms} placeholder="e.g. LC at sight" />
          <TextField name="incoterms" label="Incoterms" defaultValue={initial?.incoterms} placeholder="e.g. FOB Chattogram" />
        </div>
        <TextAreaField name="address" label="Address" defaultValue={initial?.address} rows={3} />
        <TextAreaField name="instructions" label="Standing instructions" defaultValue={initial?.instructions} rows={5} />
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}

type FactoryInitial = {
  code: string;
  name: string;
  countryCode: string | null;
  address: string | null;
  capacityNotes: string | null;
  monthlyCapacity: number | null;
  specialization: string | null;
  auditStatus: string | null;
  complianceStatus: string | null;
  paymentTerms: string | null;
  notes: string | null;
  isOwnFactory: boolean;
};

export function FactoryForm({ action, initial, submitLabel = 'Save factory' }: { action: FormAction; initial?: FactoryInitial; submitLabel?: string }) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="Identity" description="A factory can be your own unit or an external manufacturing partner.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="code" label="Factory code" required defaultValue={initial?.code} placeholder="e.g. F-001" />
          <TextField name="name" label="Factory name" required defaultValue={initial?.name} placeholder="e.g. Apex Knitwear Ltd." />
          <TextField name="countryCode" label="Country code" defaultValue={initial?.countryCode} placeholder="e.g. BD" hint="Optional two-letter code." />
          <CheckboxField name="isOwnFactory" label="This is our own factory" description="Use this for vertically integrated or group-owned units." defaultChecked={initial?.isOwnFactory ?? false} />
        </div>
        <TextAreaField name="address" label="Address" defaultValue={initial?.address} rows={3} />
      </FormSection>
      <FormSection title="Capability and compliance" description="High-level capability notes used when shortlisting production partners.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="monthlyCapacity" label="Monthly capacity" type="number" min={0} step="1" defaultValue={initial?.monthlyCapacity} hint="Optional whole number; the unit is recorded in capacity notes." />
          <TextField name="specialization" label="Specialization" defaultValue={initial?.specialization} placeholder="e.g. Knit tops and activewear" />
          <TextField name="auditStatus" label="Audit status" defaultValue={initial?.auditStatus} placeholder="e.g. Audited Mar 2026" />
          <TextField name="complianceStatus" label="Compliance status" defaultValue={initial?.complianceStatus} placeholder="e.g. Approved" />
        </div>
        <TextAreaField name="capacityNotes" label="Capacity notes" defaultValue={initial?.capacityNotes} rows={4} />
      </FormSection>
      <FormSection title="Commercial context">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="paymentTerms" label="Payment terms" defaultValue={initial?.paymentTerms} />
          <div className="sm:col-span-2">
            <TextAreaField name="notes" label="Notes" defaultValue={initial?.notes} rows={4} />
          </div>
        </div>
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}

type SupplierInitial = {
  code: string;
  name: string;
  type: 'FABRIC' | 'TRIMS' | 'ACCESSORIES' | 'PACKAGING' | 'SERVICE' | 'OTHER';
  countryCode: string | null;
  address: string | null;
  paymentTerms: string | null;
  notes: string | null;
};

export const supplierTypeOptions = [
  { value: 'FABRIC', label: 'Fabric' },
  { value: 'TRIMS', label: 'Trims' },
  { value: 'ACCESSORIES', label: 'Accessories' },
  { value: 'PACKAGING', label: 'Packaging' },
  { value: 'SERVICE', label: 'Service' },
  { value: 'OTHER', label: 'Other' }
];

export function SupplierForm({ action, initial, submitLabel = 'Save supplier' }: { action: FormAction; initial?: SupplierInitial; submitLabel?: string }) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="Identity" description="Suppliers cover fabric, trims, accessories, packaging and services.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="code" label="Supplier code" required defaultValue={initial?.code} placeholder="e.g. SUP-001" />
          <TextField name="name" label="Supplier name" required defaultValue={initial?.name} placeholder="e.g. Delta Fabrics" />
          <SelectField name="type" label="Supplier type" required defaultValue={initial?.type ?? 'FABRIC'} options={supplierTypeOptions} />
          <TextField name="countryCode" label="Country code" defaultValue={initial?.countryCode} placeholder="e.g. CN" hint="Optional two-letter code." />
        </div>
        <TextAreaField name="address" label="Address" defaultValue={initial?.address} rows={3} />
      </FormSection>
      <FormSection title="Commercial context">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="paymentTerms" label="Payment terms" defaultValue={initial?.paymentTerms} />
          <div className="sm:col-span-2">
            <TextAreaField name="notes" label="Notes" defaultValue={initial?.notes} rows={4} />
          </div>
        </div>
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}

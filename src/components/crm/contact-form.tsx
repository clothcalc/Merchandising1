'use client';

import { ActionForm, type FormAction } from '@/components/forms/action-form';
import { CheckboxField, TextAreaField, TextField, FormSection } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';

type ContactInitial = {
  name: string;
  title: string | null;
  roleType: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  isPrimary: boolean;
  isActive: boolean;
};

export function ContactForm({
  action,
  initial,
  targetLabel,
  submitLabel = 'Save contact'
}: {
  action: FormAction;
  initial?: ContactInitial;
  targetLabel: string;
  submitLabel?: string;
}) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title={'Contact at this ' + targetLabel.toLowerCase()} description="At most one active primary contact is allowed for each record.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="name" label="Contact name" required defaultValue={initial?.name} autoComplete="off" />
          <TextField name="title" label="Job title" defaultValue={initial?.title} placeholder="e.g. Sourcing manager" />
          <TextField name="email" label="Email" type="email" defaultValue={initial?.email} placeholder="name@example.com" />
          <TextField name="phone" label="Phone" defaultValue={initial?.phone} placeholder="Include country code" />
          {targetLabel === 'Factory' ? (
            <TextField name="roleType" label="Role type" defaultValue={initial?.roleType} placeholder="e.g. Merchandising, QA, Commercial" hint="Optional role label shown for factory contacts." />
          ) : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <CheckboxField name="isPrimary" label="Primary contact" description="Use this person as the main contact for the record." defaultChecked={initial?.isPrimary ?? false} />
          <CheckboxField name="isActive" label="Active contact" description="Inactive contacts stay in the history but cannot be primary." defaultChecked={initial?.isActive ?? true} />
        </div>
        <TextAreaField name="notes" label="Notes" defaultValue={initial?.notes} rows={4} />
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}

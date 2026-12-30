'use client';

import { ActionForm, type FormAction } from '@/components/forms/action-form';
import { FormSection, SelectField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { CURRENCY_OPTIONS } from '@/lib/merchandising/currencies';

export type WorkspaceSettingsInitial = {
  name: string;
  legalName: string | null;
  countryCode: string | null;
  baseCurrency: string;
  timezone: string;
  billingEmail: string | null;
};

export function WorkspaceSettingsForm({ action, initial }: { action: FormAction; initial: WorkspaceSettingsInitial }) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="Workspace identity" description="The workspace type and operating mode are fixed after creation. Name, country, currency and time zone can be updated here.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="name" label="Workspace name" required defaultValue={initial.name} />
          <TextField name="legalName" label="Legal name" defaultValue={initial.legalName} placeholder="Registered company name, if different" />
          <TextField name="countryCode" label="Country code" defaultValue={initial.countryCode} placeholder="e.g. BD" hint="Optional two-letter ISO country code." />
          <SelectField
            name="baseCurrency"
            label="Base currency"
            required
            defaultValue={initial.baseCurrency}
            options={CURRENCY_OPTIONS}
            hint="Labels the money figures in calculators and reports. Amounts are never converted between currencies."
          />
          <TextField name="timezone" label="Time zone" required defaultValue={initial.timezone} placeholder="Asia/Dhaka" hint="IANA time zone, for example Asia/Dhaka. Follow-up dates and times use this zone." />
          <TextField name="billingEmail" label="Billing email" type="email" defaultValue={initial.billingEmail} placeholder="accounts@company.com" hint="Used for billing correspondence. Billing account details are managed separately." />
        </div>
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">Save workspace settings</SubmitButton>
      </div>
    </ActionForm>
  );
}

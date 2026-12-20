'use client';

import Link from 'next/link';
import { createCompanyWorkspaceAction } from '@/app/actions/workspaces';
import { ActionForm } from '@/components/forms/action-form';
import { SubmitButton } from '@/components/forms/submit-button';
import { SelectField, TextField } from '@/components/forms/fields';

export function CreateCompanyWorkspaceForm({ defaultTimezone }: { defaultTimezone: string }) {
  return (
    <ActionForm action={createCompanyWorkspaceAction} className="space-y-5">
      <TextField name="name" label="Company or workspace name" required autoComplete="organization" placeholder="e.g. Apex Knitwear Ltd." />
      <TextField name="legalName" label="Legal entity name" placeholder="Optional" autoComplete="organization" />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          name="mode"
          label="Operating mode"
          defaultValue="FACTORY"
          options={[
            { value: 'FACTORY', label: 'Factory merchandising' },
            { value: 'BUYING_HOUSE', label: 'Buying house merchandising' }
          ]}
          required
        />
        <TextField name="baseCurrency" label="Base currency" required defaultValue="USD" />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="countryCode" label="Country code" placeholder="e.g. BD" />
        <TextField name="timezone" label="Time zone" required defaultValue={defaultTimezone} />
      </div>
      <div className="rounded-md border border-line bg-surface2 px-4 py-3 text-xs leading-5 text-muted">
        You will be the workspace owner. The company gets its own subscription from the default company plan, with seats from that plan. Workspace type and operating mode are fixed once the workspace is created.
      </div>
      <SubmitButton className="gmms-button w-full" pendingText="Creating workspace…">Create company workspace</SubmitButton>
      <p className="text-center text-sm text-muted">
        <Link href="/workspaces" className="font-semibold text-ink underline-offset-4 hover:underline">Cancel</Link>
      </p>
    </ActionForm>
  );
}

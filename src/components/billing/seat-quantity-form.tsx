'use client';

import { ActionForm, type FormAction } from '@/components/forms/action-form';
import { FormSection, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';

export function SeatQuantityForm({
  action,
  currentQuantity,
  minSeats,
  maxSeats
}: {
  action: FormAction;
  currentQuantity: number;
  minSeats: number;
  maxSeats: number | null;
}) {
  return (
    <ActionForm action={action} className="space-y-5">
      <FormSection title="Licence seat quantity" description="Seats cannot be reduced below the number currently assigned or reserved. The plan range is read from the subscription plan version.">
        <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
          <TextField
            name="quantity"
            label="Total seats"
            type="number"
            required
            defaultValue={currentQuantity}
            min={minSeats}
            max={maxSeats ?? undefined}
            step={1}
            hint={'Allowed: ' + minSeats + ' to ' + (maxSeats === null ? 'unlimited' : maxSeats)}
          />
          <TextAreaField name="reason" label="Reason for the change" rows={2} placeholder="Optional note stored on the subscription event and audit log." />
        </div>
      </FormSection>
      <div>
        <SubmitButton pendingText="Updating seats…" className="gmms-button gmms-button-small">Update seat quantity</SubmitButton>
      </div>
    </ActionForm>
  );
}

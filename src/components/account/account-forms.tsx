'use client';

import { ActionForm, type FormAction } from '@/components/forms/action-form';
import { FormSection, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';

export function AccountProfileForm({
  action,
  initial
}: {
  action: FormAction;
  initial: { name: string; phone: string | null; timezone: string };
}) {
  return (
    <ActionForm action={action} className="space-y-6">
      <FormSection title="Personal details" description="These details identify you across every workspace you belong to.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="name" label="Full name" required defaultValue={initial.name} autoComplete="name" />
          <TextField name="phone" label="Phone" defaultValue={initial.phone} autoComplete="tel" placeholder="Include country code" />
          <TextField name="timezone" label="Personal time zone" required defaultValue={initial.timezone} placeholder="Asia/Dhaka" hint="IANA time zone used for your account and email wording." />
        </div>
      </FormSection>
      <div className="border-t border-line pt-5">
        <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function ChangePasswordForm({ action }: { action: FormAction }) {
  return (
    <ActionForm action={action} className="space-y-6">
      <FormSection title="Change password" description="Changing your password signs out every other active session. This session stays signed in.">
        <div className="grid gap-5">
          <TextField name="currentPassword" label="Current password" type="password" required autoComplete="current-password" />
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField name="newPassword" label="New password" type="password" required autoComplete="new-password" hint="At least the minimum length required at sign-up." />
            <TextField name="confirmPassword" label="Confirm new password" type="password" required autoComplete="new-password" />
          </div>
        </div>
      </FormSection>
      <div className="border-t border-line pt-5">
        <SubmitButton pendingText="Changing…">Change password</SubmitButton>
      </div>
    </ActionForm>
  );
}

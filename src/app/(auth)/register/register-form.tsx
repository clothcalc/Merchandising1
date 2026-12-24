'use client';

import { useEffect, useState } from 'react';
import { registerAction } from '@/app/actions/auth';
import { ActionForm } from '@/components/forms/action-form';
import { SubmitButton } from '@/components/forms/submit-button';
import { FieldError, SelectField, TextField } from '@/components/forms/fields';

export function RegisterForm() {
  const [accountType, setAccountType] = useState<'INDIVIDUAL' | 'COMPANY'>('INDIVIDUAL');
  const [timezone, setTimezone] = useState('');

  useEffect(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) setTimezone(detected);
    } catch {
      setTimezone('UTC');
    }
  }, []);

  return (
    <ActionForm action={registerAction} name="register" className="space-y-6">
      <div>
        <p className="gmms-label">Account type</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={'cursor-pointer rounded-lg border p-3.5 transition ' + (accountType === 'INDIVIDUAL' ? 'border-accent bg-surface shadow-[0_0_0_1px_rgba(220,75,43,0.12)]' : 'border-line bg-white/40 hover:border-lineStrong')}>
            <input
              type="radio"
              name="accountType"
              value="INDIVIDUAL"
              checked={accountType === 'INDIVIDUAL'}
              onChange={() => setAccountType('INDIVIDUAL')}
              className="sr-only"
            />
            <span className="block text-sm font-semibold text-ink">Individual</span>
            <span className="mt-1 block text-xs leading-5 text-muted">A private workspace for your own merchandising work.</span>
          </label>
          <label className={'cursor-pointer rounded-lg border p-3.5 transition ' + (accountType === 'COMPANY' ? 'border-accent bg-surface shadow-[0_0_0_1px_rgba(220,75,43,0.12)]' : 'border-line bg-white/40 hover:border-lineStrong')}>
            <input
              type="radio"
              name="accountType"
              value="COMPANY"
              checked={accountType === 'COMPANY'}
              onChange={() => setAccountType('COMPANY')}
              className="sr-only"
            />
            <span className="block text-sm font-semibold text-ink">Company</span>
            <span className="mt-1 block text-xs leading-5 text-muted">A shared, licensed workspace with roles and seats.</span>
          </label>
        </div>
      </div>

      {accountType === 'COMPANY' ? (
        <TextField name="companyName" label="Company name" required placeholder="e.g. Apex Knitwear Ltd." autoComplete="organization" />
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="name" label="Your full name" required autoComplete="name" placeholder="e.g. Nusrat Jahan" />
        <TextField name="email" label="Work email" type="email" required autoComplete="email" placeholder="you@company.com" />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="password" label="Password" type="password" required autoComplete="new-password" hint="At least 10 characters." />
        <TextField name="confirmPassword" label="Confirm password" type="password" required autoComplete="new-password" />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          name="mode"
          label={accountType === 'COMPANY' ? 'Company operating mode' : 'Workspace operating mode'}
          defaultValue="FACTORY"
          options={[
            { value: 'FACTORY', label: 'Factory merchandising' },
            { value: 'BUYING_HOUSE', label: 'Buying house merchandising' }
          ]}
          hint="This controls the workspace workflow and roles used from Phase 2 onward."
          required
        />
        <TextField name="baseCurrency" label="Base currency" required defaultValue="USD" hint="Three-letter code, e.g. USD, EUR or BDT." />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="countryCode" label="Country code" placeholder="e.g. BD" hint="Optional two-letter code." />
        <div>
          <label htmlFor="field-timezone" className="gmms-label">Time zone</label>
          <input
            id="field-timezone"
            name="timezone"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
            placeholder="Asia/Dhaka"
            required
            className="gmms-input"
          />
          <p className="mt-1.5 text-xs text-faint">IANA time zone, e.g. Asia/Dhaka or Europe/Berlin.</p>
          <FieldError name="timezone" />
        </div>
      </div>

      <div className="rounded-md border border-line bg-surface2 px-4 py-3 text-xs leading-5 text-muted">
        Every account starts with a private workspace. Company accounts also receive a shared company workspace. You will verify your email before signing in.
      </div>

      <SubmitButton className="gmms-button w-full" pendingText="Creating your account…">Create account</SubmitButton>
    </ActionForm>
  );
}

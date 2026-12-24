import Link from 'next/link';
import type { Metadata } from 'next';
import { env } from '@/lib/env';
import { requestPasswordResetAction } from '@/app/actions/auth';
import { ActionForm } from '@/components/forms/action-form';
import { SubmitButton } from '@/components/forms/submit-button';
import { TextField } from '@/components/forms/fields';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  return (
    <div className="w-full max-w-[460px]">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Account recovery</p>
      <h1 className="mt-3 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Forgot your password?</h1>
      <p className="mt-3 text-sm leading-6 text-muted">Enter your account email address. If it matches an active account, we will send a reset link.</p>
      <ActionForm action={requestPasswordResetAction} name="requestPasswordReset" className="mt-7 space-y-4">
        <TextField name="email" label="Email address" type="email" autoComplete="email" required placeholder="you@company.com" />
        <SubmitButton className="gmms-button w-full" pendingText="Sending…">Send reset link</SubmitButton>
      </ActionForm>
      {env.ENABLE_DEV_MAILBOX ? (
        <p className="mt-5 text-xs leading-5 text-muted">
          Local development mode: reset links are delivered to the{' '}
          <Link href="/dev/mailbox" className="font-semibold text-ink underline underline-offset-2">local development mailbox</Link>.
        </p>
      ) : null}
      <p className="mt-7 border-t border-line pt-6 text-sm text-muted">
        <Link href="/login" className="font-semibold text-ink underline-offset-4 hover:underline">Back to sign in</Link>
      </p>
    </div>
  );
}

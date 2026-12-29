import Link from 'next/link';
import type { Metadata } from 'next';
import { env } from '@/lib/env';
import { verifyEmailAction, resendVerificationAction } from '@/app/actions/auth';
import { ActionForm } from '@/components/forms/action-form';
import { SubmitButton } from '@/components/forms/submit-button';
import { TextField } from '@/components/forms/fields';

export const metadata: Metadata = { title: 'Verify email' };

export default async function VerifyEmailPage({
  searchParams
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === 'string' ? params.token : '';
  const resendForm = (
    <ActionForm action={resendVerificationAction} name="resendVerification" className="space-y-4">
      <TextField name="email" label="Email address" type="email" autoComplete="email" required placeholder="you@company.com" />
      <SubmitButton className="gmms-button w-full" pendingText="Sending…">Send a new verification link</SubmitButton>
    </ActionForm>
  );
  return (
    <div className="w-full max-w-[480px] py-4">
      <div className="gmms-card rounded-2xl p-7 sm:p-9">
        <span className="block h-1 w-8 rounded-full bg-accent" aria-hidden="true" />
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Email verification</p>
        <h1 className="mt-2.5 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
          {token ? 'Verify your email address' : 'Resend your verification email'}
        </h1>
        {token ? (
          <>
            <p className="mt-3 text-sm leading-6 text-muted">Confirm this email address to activate your account and open your workspace.</p>
            <ActionForm action={verifyEmailAction} name="verifyEmail" className="mt-7 space-y-4 rounded-lg border border-line bg-surface2 p-5">
              <input type="hidden" name="token" value={token} />
              <SubmitButton className="gmms-button w-full py-2.5" pendingText="Verifying…">Verify email and continue</SubmitButton>
            </ActionForm>
            <details className="mt-7 rounded-lg border border-line bg-surface2 px-4 py-3 text-sm">
              <summary className="cursor-pointer font-semibold text-ink">Link expired or already used? Send a new one</summary>
              <div className="mt-4">{resendForm}</div>
            </details>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm leading-6 text-muted">Enter the address you registered with and we will queue a fresh verification link.</p>
            <div className="mt-7">{resendForm}</div>
          </>
        )}
        {env.ENABLE_DEV_MAILBOX ? (
          <p className="mt-5 text-xs leading-5 text-muted">
            Local development mode: verification links are delivered to the{' '}
            <Link href="/dev/mailbox" className="font-semibold text-ink underline underline-offset-2">local development mailbox</Link>.
          </p>
        ) : null}
        <p className="mt-7 border-t border-line pt-6 text-sm text-muted">
          <Link href="/login" className="font-semibold text-ink underline-offset-4 hover:underline">Back to sign in</Link>
        </p>
      </div>
    </div>
  );
}

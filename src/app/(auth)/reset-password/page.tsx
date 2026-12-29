import Link from 'next/link';
import type { Metadata } from 'next';
import { resetPasswordAction } from '@/app/actions/auth';
import { ActionForm } from '@/components/forms/action-form';
import { SubmitButton } from '@/components/forms/submit-button';
import { TextField } from '@/components/forms/fields';

export const metadata: Metadata = { title: 'Reset password' };

export default async function ResetPasswordPage({
  searchParams
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === 'string' ? params.token : '';
  if (!token) {
    return (
      <div className="w-full max-w-[480px] py-4">
        <div className="gmms-card rounded-2xl p-7 sm:p-9">
          <span className="block h-1 w-8 rounded-full bg-accent" aria-hidden="true" />
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Account recovery</p>
          <h1 className="mt-2.5 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">This reset link is incomplete</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Request a new password reset link and open it from your email.</p>
          <p className="mt-7 border-t border-line pt-6 text-sm">
            <Link href="/forgot-password" className="font-semibold text-ink underline-offset-4 hover:underline">Request a new link</Link>
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="w-full max-w-[480px] py-4">
      <div className="gmms-card rounded-2xl p-7 sm:p-9">
        <span className="block h-1 w-8 rounded-full bg-accent" aria-hidden="true" />
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Account recovery</p>
        <h1 className="mt-2.5 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Choose a new password</h1>
        <p className="mt-3 text-sm leading-6 text-muted">Resetting your password signs out every active session on this account.</p>
        <ActionForm action={resetPasswordAction} name="resetPassword" className="mt-7 space-y-5">
          <input type="hidden" name="token" value={token} />
          <TextField name="newPassword" label="New password" type="password" autoComplete="new-password" required hint="At least 10 characters." />
          <TextField name="confirmPassword" label="Confirm new password" type="password" autoComplete="new-password" required />
          <SubmitButton className="gmms-button w-full py-2.5" pendingText="Resetting…">Reset password</SubmitButton>
        </ActionForm>
        <p className="mt-7 border-t border-line pt-6 text-sm text-muted">
          <Link href="/login" className="font-semibold text-ink underline-offset-4 hover:underline">Back to sign in</Link>
        </p>
      </div>
    </div>
  );
}

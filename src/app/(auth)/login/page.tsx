import Link from 'next/link';
import type { Metadata } from 'next';
import { getCurrentSession } from '@/lib/auth/next';
import { loginAction } from '@/app/actions/auth';
import { ActionForm } from '@/components/forms/action-form';
import { SubmitButton } from '@/components/forms/submit-button';
import { TextField } from '@/components/forms/fields';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams
}: {
  searchParams: Promise<{ reset?: string; next?: string }>;
}) {
  const params = await searchParams;
  const reset = params.reset === '1';
  const next = typeof params.next === 'string' ? params.next : '';
  const session = await getCurrentSession();

  return (
    <div className="w-full max-w-[460px] py-4">
      <div className="gmms-card rounded-2xl p-7 sm:p-9">
        <span className="block h-1 w-8 rounded-full bg-accent" aria-hidden="true" />
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Welcome back</p>
        <h1 className="mt-2.5 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Sign in to your workspace</h1>
        <p className="mt-3 text-sm leading-6 text-muted">Use the email address and password you registered with.</p>

        {reset ? (
          <div className="mt-6 rounded-lg border border-green/25 bg-greenSoft px-4 py-3 text-sm text-green">
            Your password has been reset. Sign in with the new password.
          </div>
        ) : null}

        {session ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface2 px-4 py-3 text-sm">
            <span className="text-muted">You are signed in as <span className="font-semibold text-ink">{session.user.name}</span>.</span>
            <Link href="/workspaces" className="font-semibold text-accent underline-offset-4 hover:underline">Continue</Link>
          </div>
        ) : null}

        <ActionForm action={loginAction} name="login" className="mt-7 space-y-5">
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <TextField name="email" label="Email address" type="email" autoComplete="email" required placeholder="you@company.com" />
          <div>
            <TextField name="password" label="Password" type="password" autoComplete="current-password" required />
            <div className="mt-2 text-right">
              <Link href="/forgot-password" className="text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">Forgot your password?</Link>
            </div>
          </div>
          <SubmitButton className="gmms-button w-full py-2.5" pendingText="Signing in…">Sign in</SubmitButton>
        </ActionForm>

        <div className="mt-7 space-y-2.5 border-t border-line pt-6 text-sm text-muted">
          <p>
            New to GMMS?{' '}
            <Link href="/register" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent">Create an account</Link>
          </p>
          <p className="text-xs">
            Need a new verification email?{' '}
            <Link href="/verify-email" className="font-semibold text-ink underline-offset-4 hover:underline">Resend verification</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

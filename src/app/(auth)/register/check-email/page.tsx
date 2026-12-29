import Link from 'next/link';
import type { Metadata } from 'next';
import { MailCheck } from 'lucide-react';
import { env } from '@/lib/env';

export const metadata: Metadata = { title: 'Check your email' };

export default async function CheckEmailPage({
  searchParams
}: {
  searchParams: Promise<{ email?: string; company?: string }>;
}) {
  const params = await searchParams;
  const email = typeof params.email === 'string' ? params.email : '';
  const company = params.company === '1';
  return (
    <div className="w-full max-w-[500px] py-4">
      <div className="gmms-card rounded-2xl p-7 sm:p-9">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/10 text-accent">
          <MailCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
        </span>
        <p className="mt-6 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">One more step</p>
        <h1 className="mt-2.5 font-display text-[2.1rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Check your inbox</h1>
        <p className="mt-4 text-sm leading-6 text-muted">
          We queued a verification email{email ? <> for <span className="font-semibold text-ink">{email}</span></> : null}. Open the link in that email to verify your address and enter your workspace.
        </p>
        <div className="mt-6 rounded-lg border border-line bg-surface2 px-4 py-3 text-xs leading-5 text-muted">
          {company
            ? 'Your personal workspace and company workspace are ready. Both will be available as soon as your email is verified.'
            : 'Your personal workspace is ready. It will be available as soon as your email is verified.'}
        </div>
        {env.ENABLE_DEV_MAILBOX ? (
          <div className="mt-6 rounded-lg border border-amber/30 bg-amberSoft px-4 py-4 text-sm leading-6 text-[#6E4E14]">
            <p className="font-semibold">Local development mode</p>
            <p className="mt-1">No external email provider is connected. The message is waiting in the local development mailbox.</p>
            <Link href="/dev/mailbox" className="mt-3 inline-flex font-semibold underline underline-offset-4">Open the local mailbox</Link>
          </div>
        ) : null}
        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-6 text-sm">
          <Link href="/verify-email" className="font-semibold text-ink underline-offset-4 hover:underline">Resend verification email</Link>
          <Link href="/login" className="text-muted underline-offset-4 hover:text-ink hover:underline">Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}

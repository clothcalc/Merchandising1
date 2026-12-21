import Link from 'next/link';
import { notFound } from 'next/navigation';
import { env } from '@/lib/env';
import { getSystemPrisma } from '@/lib/prisma';
import { formatDateTime } from '@/lib/dates';

export const metadata = { title: 'Local development mailbox' };
export const dynamic = 'force-dynamic';

function extractLinks(body: string): string[] {
  const matches = body.match(/https?:\/\/[^\s<>"')]+/g) ?? [];
  return Array.from(new Set(matches.map((url) => url.replace(/[.,;]+$/, ''))));
}

export default async function DevMailboxPage() {
  if (!env.ENABLE_DEV_MAILBOX) notFound();
  const emails = await getSystemPrisma().mailOutbox.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  return (
    <div className="min-h-screen px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Local development only</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-0.02em] text-ink">Mail outbox</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
              Emails are written to the database outbox instead of being delivered by the Phase 1 application. Never enable ENABLE_DEV_MAILBOX on a shared or deployed environment.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/dev/mailbox" className="gmms-button-secondary">Refresh</Link>
            <Link href="/login" className="gmms-button">Sign in</Link>
          </div>
        </div>
        {emails.length === 0 ? (
          <div className="gmms-card mt-8 p-8 text-center text-sm text-muted">
            No emails have been queued yet. Register an account, request a password reset, or send an invitation to see messages here.
          </div>
        ) : (
          <div className="mt-8 space-y-5">
            {emails.map((email) => {
              const links = extractLinks(email.textBody);
              return (
                <article key={email.id} className="gmms-card overflow-hidden">
                  <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-surface2 px-5 py-4">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint">{email.category}</p>
                      <h2 className="mt-1 font-semibold text-ink">{email.subject}</h2>
                      <p className="mt-1 text-xs text-muted">To: {email.toEmail}</p>
                    </div>
                    <time className="text-xs text-faint">{formatDateTime(email.createdAt)}</time>
                  </header>
                  <div className="space-y-4 px-5 py-5">
                    <pre className="whitespace-pre-wrap break-words font-ui text-sm leading-6 text-ink2">{email.textBody}</pre>
                    {links.length > 0 ? (
                      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                        {links.map((url, index) => (
                          <a key={url} href={url} className="gmms-button-secondary gmms-button-small">
                            Open link {links.length > 1 ? index + 1 : ''}
                          </a>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

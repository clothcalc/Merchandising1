import { getSystemPrisma } from '../prisma';
import { resolveMailProvider, type MailProvider } from './provider';

export const MAX_MAIL_ATTEMPTS = 5;
export const MAIL_RETRY_BASE_MINUTES = 5;

export type MailDispatchResult = {
  provider: string;
  picked: number;
  sent: number;
  failed: number;
  remaining: number;
};

/**
 * Sends queued outbox messages through the configured provider.
 *
 * Delivery state lives on `mail_outbox`: QUEUED rows are retried with a
 * linear backoff (attempts × 5 minutes) until MAX_MAIL_ATTEMPTS, after which a
 * row becomes FAILED and is no longer picked up automatically. The last error
 * is always recorded, so a provider outage is visible without stopping other
 * queued mail.
 */
export async function dispatchMailOutbox(
  options: {
    limit?: number;
    now?: Date;
    provider?: MailProvider;
    maxAttempts?: number;
    /** Restrict the run to one outbox category (for targeted operations and tests). */
    category?: string;
  } = {}
): Promise<MailDispatchResult> {
  const db = getSystemPrisma();
  const now = options.now ?? new Date();
  const provider = options.provider ?? resolveMailProvider();
  const maxAttempts = options.maxAttempts ?? MAX_MAIL_ATTEMPTS;
  const due = await db.mailOutbox.findMany({
    where: {
      status: 'QUEUED',
      ...(options.category ? { category: options.category } : {}),
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }]
    },
    orderBy: [{ createdAt: 'asc' }],
    take: options.limit ?? 50
  });

  let sent = 0;
  let failed = 0;
  for (const mail of due) {
    const attempts = mail.attempts + 1;
    try {
      const result = await provider.send({
        to: mail.toEmail,
        subject: mail.subject,
        text: mail.textBody,
        html: mail.htmlBody,
        replyTo: mail.replyTo,
        category: mail.category
      });
      await db.mailOutbox.update({
        where: { id: mail.id },
        data: {
          status: 'SENT',
          attempts,
          sentAt: now,
          provider: provider.name,
          providerMessageId: result.providerMessageId,
          lastError: null,
          nextAttemptAt: null
        }
      });
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const terminal = attempts >= maxAttempts;
      const backoffMinutes = MAIL_RETRY_BASE_MINUTES * Math.min(attempts, 12);
      await db.mailOutbox.update({
        where: { id: mail.id },
        data: {
          status: terminal ? 'FAILED' : 'QUEUED',
          attempts,
          provider: provider.name,
          lastError: message.slice(0, 2000),
          nextAttemptAt: terminal ? null : new Date(now.getTime() + backoffMinutes * 60_000)
        }
      });
      failed += 1;
    }
  }

  const remaining = await db.mailOutbox.count({ where: { status: 'QUEUED' } });
  return { provider: provider.name, picked: due.length, sent, failed, remaining };
}

/** Requeues terminal FAILED messages for a manual retry (resets the attempt counter). */
export async function requeueFailedMail(now: Date = new Date()): Promise<{ requeued: number }> {
  const result = await getSystemPrisma().mailOutbox.updateMany({
    where: { status: 'FAILED' },
    data: { status: 'QUEUED', attempts: 0, nextAttemptAt: now, lastError: null }
  });
  return { requeued: result.count };
}

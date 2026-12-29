import { dispatchMailOutbox, requeueFailedMail, type MailDispatchResult } from './dispatcher';
import { resolveMailProvider } from './provider';

export type MailJobResult = MailDispatchResult & { requeued: number };

/**
 * One full pass of the outbox job, shared by the admin/cron HTTP route and the
 * Worker `scheduled()` handler so both behave identically.
 *
 * Throws `MailProviderNotConfiguredError` when no provider is configured so the
 * caller can answer with a clear message instead of a generic 500.
 */
export class MailProviderNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailProviderNotConfiguredError';
  }
}

export async function runMailJob(
  options: { now?: Date; limit?: number; requeueFailed?: boolean } = {}
): Promise<MailJobResult> {
  const now = options.now ?? new Date();
  const limit =
    typeof options.limit === 'number' && Number.isFinite(options.limit)
      ? Math.min(Math.max(Math.floor(options.limit), 1), 200)
      : 50;

  const requeued = options.requeueFailed === true ? await requeueFailedMail(now) : { requeued: 0 };

  let provider;
  try {
    provider = resolveMailProvider();
  } catch (error) {
    throw new MailProviderNotConfiguredError(
      error instanceof Error ? error.message : 'Mail provider is not configured.'
    );
  }

  const result = await dispatchMailOutbox({ now, limit, provider });
  return { ...result, requeued: requeued.requeued };
}

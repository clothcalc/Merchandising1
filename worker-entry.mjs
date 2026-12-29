// Custom Worker entry: wraps the OpenNext-generated worker and adds a Cron
// Trigger handler.
//
// OpenNext only exports the HTTP `fetch` handler, so queued mail (verification
// links, password resets, invitations) would sit in `mail_outbox` forever. The
// `scheduled` handler below drains that queue every five minutes by calling the
// existing, already-authorized `/api/jobs/mail` route through the Worker's own
// service binding. Doing it that way keeps a single implementation of the
// dispatch logic and gives each run its own request and CPU budget.
//
// Nothing here runs at request time for normal traffic: `fetch` is passed
// through untouched.

import worker from './.open-next/worker.js';

export * from './.open-next/worker.js';

const MAIL_JOB_PATH = '/api/jobs/mail';

async function runScheduledMailJob(env) {
  const secret = typeof env.CRON_SECRET === 'string' ? env.CRON_SECRET.trim() : '';
  if (secret.length < 16) {
    console.warn('[cron] Skipping mail job: CRON_SECRET is missing or shorter than 16 characters.');
    return { skipped: true, reason: 'CRON_SECRET not configured' };
  }

  const target = new URL(MAIL_JOB_PATH, 'https://gmms.internal/');
  const request = new Request(target.toString(), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'x-cron-secret': secret
    },
    body: JSON.stringify({ limit: 50 })
  });

  // Prefer the self service binding; fall back to a plain fetch if the binding
  // is absent (for example a preview without service bindings).
  const response =
    env.WORKER_SELF_REFERENCE && typeof env.WORKER_SELF_REFERENCE.fetch === 'function'
      ? await env.WORKER_SELF_REFERENCE.fetch(request)
      : await fetch(request);

  const text = await response.text();
  if (!response.ok) {
    console.error('[cron] Mail job failed', response.status, text.slice(0, 500));
    return { ok: false, status: response.status, body: text.slice(0, 500) };
  }

  console.log('[cron] Mail job', text.slice(0, 500));
  return { ok: true, status: response.status, body: text.slice(0, 500) };
}

export default {
  ...worker,
  async fetch(request, env, ctx) {
    return worker.fetch(request, env, ctx);
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduledMailJob(env));
  }
};

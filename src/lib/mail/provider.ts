/**
 * Provider-agnostic outgoing mail adapters.
 *
 * The rest of the application only knows about `mail_outbox`. The dispatcher
 * resolves a provider from configuration and hands it the queued message:
 *   - `outbox`  local/UAT default: records the send without an external call.
 *   - `resend`  HTTPS API (no SDK dependency, pure fetch for Workers runtime).
 *   - `webhook` generic HTTPS endpoint for an internal mail relay.
 */

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string | null;
  replyTo?: string | null;
  category: string;
};

export type MailSendResult = {
  providerMessageId: string | null;
};

export type MailProvider = {
  name: string;
  send(message: MailMessage): Promise<MailSendResult>;
};

function messageId(prefix: string): string {
  return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

const outboxProvider: MailProvider = {
  name: 'outbox',
  async send() {
    return { providerMessageId: messageId('outbox') };
  }
};

function resendProvider(apiKey: string, from: string): MailProvider {
  return {
    name: 'resend',
    async send(message) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
          ...(message.replyTo ? { reply_to: message.replyTo } : {})
        })
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 500);
        throw new Error('Resend rejected the message (' + response.status + ')' + (detail ? ': ' + detail : ''));
      }
      const payload = (await response.json().catch(() => ({}))) as { id?: string };
      return { providerMessageId: payload.id ?? null };
    }
  };
}

function webhookProvider(url: string, token: string | null): MailProvider {
  return {
    name: 'webhook',
    async send(message) {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify(message)
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 500);
        throw new Error('Mail relay rejected the message (' + response.status + ')' + (detail ? ': ' + detail : ''));
      }
      const payload = (await response.json().catch(() => ({}))) as { id?: string };
      return { providerMessageId: payload.id ?? null };
    }
  };
}

export function resolveMailProvider(env: Record<string, string | undefined> = process.env): MailProvider {
  const configured = (env.MAIL_PROVIDER ?? 'outbox').trim().toLowerCase();
  if (configured === 'resend') {
    const apiKey = (env.RESEND_API_KEY ?? '').trim();
    const from = (env.MAIL_FROM ?? '').trim();
    if (!apiKey || !from) {
      throw new Error('MAIL_PROVIDER=resend requires RESEND_API_KEY and MAIL_FROM.');
    }
    return resendProvider(apiKey, from);
  }
  if (configured === 'webhook') {
    const url = (env.MAIL_WEBHOOK_URL ?? '').trim();
    if (!url) throw new Error('MAIL_PROVIDER=webhook requires MAIL_WEBHOOK_URL.');
    return webhookProvider(url, (env.MAIL_WEBHOOK_TOKEN ?? '').trim() || null);
  }
  return outboxProvider;
}

/**
 * Optional WhatsApp adapter. Delivery is only attempted when a relay endpoint is
 * configured (`WHATSAPP_WEBHOOK_URL`, optional bearer token in
 * `WHATSAPP_WEBHOOK_TOKEN`). The relay abstracts the contracted provider; GMMS
 * stores no WhatsApp credentials in the database.
 */

export type WhatsAppMessage = {
  to: string;
  text: string;
};

export type WhatsAppSendResult = {
  messageId: string | null;
};

export function isWhatsAppConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return (env.WHATSAPP_WEBHOOK_URL ?? '').trim().length > 0;
}

export async function sendWhatsAppMessage(
  message: WhatsAppMessage,
  env: Record<string, string | undefined> = process.env
): Promise<WhatsAppSendResult> {
  const url = (env.WHATSAPP_WEBHOOK_URL ?? '').trim();
  if (!url) throw new Error('WhatsApp provider is not configured.');
  const token = (env.WHATSAPP_WEBHOOK_TOKEN ?? '').trim();
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: JSON.stringify({ to: message.to, text: message.text })
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new Error('WhatsApp relay rejected the message (' + response.status + ')' + (detail ? ': ' + detail : ''));
  }
  const payload = (await response.json().catch(() => ({}))) as { id?: string };
  return { messageId: payload.id ?? null };
}

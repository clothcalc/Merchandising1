import { handlePaymentWebhook } from '@/lib/billing/service';

export const dynamic = 'force-dynamic';

/**
 * Payment gateway webhook endpoint: /api/webhooks/payments/<provider>.
 * Signatures are verified in the billing service before any state changes;
 * duplicate provider event ids are acknowledged without reprocessing.
 */
export async function POST(request: Request, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  const rawBody = await request.text();
  if (rawBody.length > 500_000) {
    return Response.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Webhook payload is too large.' } }, { status: 413 });
  }
  const result = await handlePaymentWebhook(provider, rawBody, request.headers);
  return Response.json(result.body, { status: result.httpStatus });
}

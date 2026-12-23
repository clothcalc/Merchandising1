import { processInboundEmail } from '@/lib/mail/inbound';

export const dynamic = 'force-dynamic';

/**
 * Inbound email webhook. The provider (or a relay) posts a JSON email payload
 * signed with the shared secret (`x-inbound-secret`) or an HMAC-SHA256
 * signature of the raw body (`x-inbound-signature: sha256=<hex>`).
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > 500_000) {
    return Response.json(
      { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Inbound email payload is too large.' } },
      { status: 413 }
    );
  }
  const result = await processInboundEmail(rawBody, request.headers);
  return Response.json(result.body, { status: result.httpStatus });
}

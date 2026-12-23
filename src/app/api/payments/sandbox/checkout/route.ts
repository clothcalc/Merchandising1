import { NextResponse } from 'next/server';
import { simulateSandboxCheckout } from '@/lib/billing/service';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

/**
 * Local sandbox gateway simulator. Only available while the provider is in
 * SANDBOX mode: it signs a provider event and posts it through the same
 * webhook pipeline a live gateway would call. Live configurations are refused.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const reference = url.searchParams.get('reference') ?? '';
  const outcome = url.searchParams.get('outcome') === 'failure' ? 'failure' : 'success';
  if (!reference) {
    return Response.json({ error: { code: 'VALIDATION_ERROR', message: 'reference is required.' } }, { status: 422 });
  }
  const result = await simulateSandboxCheckout(reference, outcome);
  const wantsJson = url.searchParams.get('format') === 'json' || (request.headers.get('accept') ?? '').includes('application/json');
  if (wantsJson || !result.workspaceId) {
    return Response.json(result.body, { status: result.httpStatus });
  }
  const target =
    env.APP_URL + '/app/' + result.workspaceId + '/billing?payment=' + (outcome === 'success' && result.httpStatus === 200 ? 'success' : 'failed');
  return NextResponse.redirect(target, 303);
}

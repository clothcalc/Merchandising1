import { getCurrentSession } from '@/lib/auth/next';
import { isPlatformAdmin } from '@/lib/platform/analytics';
import { isAppError } from '@/lib/errors';
import { dispatchMailOutbox, requeueFailedMail } from '@/lib/mail/dispatcher';
import { resolveMailProvider } from '@/lib/mail/provider';
import { safeEqual } from '@/lib/mail/signature';

export const dynamic = 'force-dynamic';

function errorResponse(error: unknown): Response {
  if (isAppError(error)) {
    return Response.json(
      { error: { code: error.code, message: error.message, fieldErrors: error.fieldErrors } },
      { status: error.httpStatus }
    );
  }
  console.error('Mail dispatcher request failed', error);
  return Response.json(
    { error: { code: 'INTERNAL_ERROR', message: 'The mail job could not be completed.' } },
    { status: 500 }
  );
}

function hasCronSecret(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || cronSecret.length < 16) return false;
  const provided =
    request.headers.get('x-cron-secret') ??
    (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  return Boolean(provided) && safeEqual(cronSecret, provided);
}

export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    const body = (await request.json().catch(() => ({}))) as {
      limit?: number;
      now?: string;
      requeueFailed?: boolean;
    };
    const now = body.now ? new Date(body.now) : new Date();
    if (Number.isNaN(now.getTime())) {
      return Response.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Provide a valid ISO timestamp for now.' } },
        { status: 422 }
      );
    }

    let authorized = hasCronSecret(request);
    if (!authorized) {
      const session = await getCurrentSession();
      if (session) authorized = await isPlatformAdmin(session.userId);
      if (!session) {
        return Response.json(
          { error: { code: 'AUTH_REQUIRED', message: 'Provide a cron secret or sign in as a platform admin to run the mail job.' } },
          { status: 401 }
        );
      }
      if (!authorized) {
        return Response.json(
          { error: { code: 'FORBIDDEN', message: 'Platform admin access is required to run the mail job.' } },
          { status: 403 }
        );
      }
    }

    const requeued = body.requeueFailed === true || url.searchParams.get('requeueFailed') === 'true'
      ? await requeueFailedMail(now)
      : { requeued: 0 };
    const limit = typeof body.limit === 'number' && Number.isFinite(body.limit) ? Math.min(Math.max(Math.floor(body.limit), 1), 200) : 50;
    let provider;
    try {
      provider = resolveMailProvider();
    } catch (error) {
      return Response.json(
        { error: { code: 'MAIL_PROVIDER_NOT_CONFIGURED', message: error instanceof Error ? error.message : 'Mail provider is not configured.' } },
        { status: 503 }
      );
    }
    const result = await dispatchMailOutbox({ now, limit, provider });
    return Response.json({
      data: { provider: result.provider, picked: result.picked, sent: result.sent, failed: result.failed, remaining: result.remaining, requeued: requeued.requeued }
    });
  } catch (error) {
    return errorResponse(error);
  }
}

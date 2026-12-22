import { getCurrentSession } from '@/lib/auth/next';
import { isAppError } from '@/lib/errors';
import { runNotificationScheduler, runWorkspaceNotificationScheduler } from '@/lib/workflow/notifications';

export const dynamic = 'force-dynamic';

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

function errorResponse(error: unknown): Response {
  if (isAppError(error)) {
    return Response.json(
      { error: { code: error.code, message: error.message, fieldErrors: error.fieldErrors } },
      { status: error.httpStatus }
    );
  }
  console.error('Notification scheduler request failed', error);
  return Response.json(
    { error: { code: 'INTERNAL_ERROR', message: 'The notification job could not be completed.' } },
    { status: 500 }
  );
}

export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    const body = (await request.json().catch(() => ({}))) as {
      workspaceId?: string;
      forceDigest?: boolean;
      now?: string;
    };
    const now = body.now ? new Date(body.now) : new Date();
    if (Number.isNaN(now.getTime())) {
      return Response.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Provide a valid ISO timestamp for now.' } },
        { status: 422 }
      );
    }
    const forceDigest = body.forceDigest === true;

    const cronSecret = process.env.CRON_SECRET;
    const providedSecret =
      request.headers.get('x-cron-secret') ??
      (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (cronSecret && cronSecret.length >= 16 && providedSecret && safeEqual(cronSecret, providedSecret)) {
      const workspaceId = body.workspaceId ?? url.searchParams.get('workspaceId') ?? undefined;
      if (workspaceId) {
        const result = await runWorkspaceNotificationScheduler(workspaceId, { now, forceDigest });
        return Response.json({ data: { runs: [result], totals: null } });
      }
      const result = await runNotificationScheduler({ now, forceDigest });
      return Response.json({ data: result });
    }

    const session = await getCurrentSession();
    if (!session) {
      return Response.json(
        { error: { code: 'AUTH_REQUIRED', message: 'Provide a cron secret or sign in to run notifications.' } },
        { status: 401 }
      );
    }
    const workspaceId = body.workspaceId ?? url.searchParams.get('workspaceId');
    if (!workspaceId) {
      return Response.json(
        { error: { code: 'VALIDATION_ERROR', message: 'workspaceId is required for signed-in runs.' } },
        { status: 422 }
      );
    }
    const result = await runWorkspaceNotificationScheduler(workspaceId, {
      now,
      forceDigest,
      actorUserId: session.userId
    });
    return Response.json({ data: { runs: [result], totals: null } });
  } catch (error) {
    return errorResponse(error);
  }
}

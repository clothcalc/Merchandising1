import { getCurrentSession } from '@/lib/auth/next';
import { getPlatformActor } from '@/lib/platform/analytics';
import { exportPlatformActivity } from '@/lib/platform/workspaces';
import { buildPlatformActivityCsv } from '@/lib/platform/activity-csv';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const session = await getCurrentSession();
  if (!session) {
    return new Response('Sign in to export platform activity.', { status: 401 });
  }
  try {
    await getPlatformActor(['SUPER_ADMIN', 'MODERATOR', 'SUPPORT_ADMIN']);
  } catch {
    return new Response('Platform access required.', { status: 403 });
  }
  const url = new URL(request.url);
  const entries = await exportPlatformActivity({
    search: url.searchParams.get('search'),
    action: url.searchParams.get('action'),
    workspaceId: url.searchParams.get('workspaceId'),
    actorUserId: url.searchParams.get('actorUserId'),
    from: url.searchParams.get('from'),
    to: url.searchParams.get('to')
  });
  const csv = buildPlatformActivityCsv(entries);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="gmms-platform-activity.csv"',
      'Cache-Control': 'no-store'
    }
  });
}

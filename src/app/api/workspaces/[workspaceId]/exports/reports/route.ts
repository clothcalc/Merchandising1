import { getCurrentSession } from '@/lib/auth/next';
import { exportReportResponse } from '@/lib/reports/export';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  const { workspaceId } = await context.params;
  const session = await getCurrentSession();
  const url = new URL(request.url);
  return exportReportResponse({
    workspaceId,
    userId: session?.userId ?? null,
    params: Object.fromEntries(url.searchParams.entries())
  });
}

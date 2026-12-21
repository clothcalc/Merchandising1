import { getCurrentSession } from '@/lib/auth/next';
import { isAppError } from '@/lib/errors';
import { getDocumentContent } from '@/lib/workflow/documents';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string; documentId: string }> }
) {
  try {
    const { workspaceId, documentId } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    const url = new URL(request.url);
    const versionRaw = url.searchParams.get('version');
    const versionNo = versionRaw && /^\d+$/.test(versionRaw) ? Number(versionRaw) : undefined;
    const file = await getDocumentContent(session.userId, workspaceId, documentId, versionNo);
    const body = new Uint8Array(file.content);
    const safeName = file.fileName.replace(/["\r\n]/g, '_');
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': file.mimeType || 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="' + safeName + '"',
        'Content-Length': String(body.byteLength),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Document download failed', error);
    return new Response('Download failed.', { status: 500 });
  }
}

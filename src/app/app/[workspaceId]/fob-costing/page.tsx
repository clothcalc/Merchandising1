import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { FobCostingSheet } from '@/components/tools/fob-costing-sheet';

export const metadata: Metadata = { title: 'FOB costing sheet' };

export default async function FobCostingSheetPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  await requireWorkspacePageAccess(workspaceId);
  return <FobCostingSheet workspaceId={workspaceId} />;
}

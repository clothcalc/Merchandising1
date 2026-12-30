import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { MerchandisingToolkit } from '@/components/tools/merchandising-toolkit';

export const metadata: Metadata = { title: 'Merchandising calculators' };

export default async function CalculatorsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { access } = await requireWorkspacePageAccess(workspaceId);
  return <MerchandisingToolkit workspaceId={workspaceId} currency={access.workspace.baseCurrency} />;
}

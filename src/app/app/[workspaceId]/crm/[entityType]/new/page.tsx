import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getCrmEntityConfig } from '@/lib/crm/entities';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { BuyerForm, FactoryForm, SupplierForm } from '@/components/crm/entity-forms';
import { createBuyerAction, createFactoryAction, createSupplierAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'New CRM record' };

export default async function CrmNewPage({
  params
}: {
  params: Promise<{ workspaceId: string; entityType: string }>;
}) {
  const { workspaceId, entityType } = await params;
  const config = getCrmEntityConfig(entityType);
  if (!config) notFound();
  const { access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: config.resource + '.create', feature: 'module.crm', mode: 'write' })) {
    return (
      <AccessDenied
        workspaceId={workspaceId}
        title="You cannot create this record"
        description="Your role or the workspace subscription does not allow creating records of this type."
      />
    );
  }
  const basePath = '/app/' + workspaceId + config.basePath;
  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={basePath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {config.plural.toLowerCase()}</Link>
        <div className="mt-6">
          <PageHeader
            overline="Relationships"
            title={'New ' + config.singular.toLowerCase()}
            description={'Add a ' + config.singular.toLowerCase() + ' record for this workspace. Codes and active names must be unique.'}
          />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        {config.key === 'buyers' ? <BuyerForm action={createBuyerAction.bind(null, workspaceId)} submitLabel="Create buyer" /> : null}
        {config.key === 'factories' ? <FactoryForm action={createFactoryAction.bind(null, workspaceId)} submitLabel="Create factory" /> : null}
        {config.key === 'suppliers' ? <SupplierForm action={createSupplierAction.bind(null, workspaceId)} submitLabel="Create supplier" /> : null}
      </div>
    </div>
  );
}

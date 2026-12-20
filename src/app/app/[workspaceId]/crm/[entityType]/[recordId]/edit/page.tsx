import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getCrmEntityConfig } from '@/lib/crm/entities';
import { getBuyer } from '@/lib/crm/buyers';
import { getFactory } from '@/lib/crm/factories';
import { getSupplier } from '@/lib/crm/suppliers';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { BuyerForm, FactoryForm, SupplierForm } from '@/components/crm/entity-forms';
import { updateBuyerAction, updateFactoryAction, updateSupplierAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'Edit CRM record' };

export default async function CrmEditPage({
  params
}: {
  params: Promise<{ workspaceId: string; entityType: string; recordId: string }>;
}) {
  const { workspaceId, entityType, recordId } = await params;
  const config = getCrmEntityConfig(entityType);
  if (!config) notFound();
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: config.resource + '.update', feature: 'module.crm', mode: 'write' })) {
    return (
      <AccessDenied
        workspaceId={workspaceId}
        title="You cannot edit this record"
        description="Your role or the workspace subscription does not allow updating records of this type."
      />
    );
  }
  const detailPath = '/app/' + workspaceId + config.basePath + '/' + recordId;
  if (config.key === 'buyers') {
    const buyer = await getBuyer(session.userId, workspaceId, recordId);
    if (buyer.status === 'ARCHIVED') return <ArchivedNotice workspaceId={workspaceId} detailPath={detailPath} label="buyer" />;
    return (
      <div className="mx-auto max-w-4xl space-y-7">
        <div>
          <Link href={detailPath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {buyer.name}</Link>
          <div className="mt-6"><PageHeader overline="Buyer record" title={'Edit ' + buyer.name} description={'Code ' + buyer.code + ' · changes are written to the workspace audit log.'} /></div>
        </div>
        <div className="gmms-card p-6 sm:p-8">
          <BuyerForm
            action={updateBuyerAction.bind(null, workspaceId, recordId)}
            submitLabel="Save changes"
            initial={{
              code: buyer.code,
              name: buyer.name,
              countryCode: buyer.countryCode,
              address: buyer.address,
              website: buyer.website,
              paymentTerms: buyer.paymentTerms,
              incoterms: buyer.incoterms,
              instructions: buyer.instructions
            }}
          />
        </div>
      </div>
    );
  }
  if (config.key === 'factories') {
    const factory = await getFactory(session.userId, workspaceId, recordId);
    if (factory.status === 'ARCHIVED') return <ArchivedNotice workspaceId={workspaceId} detailPath={detailPath} label="factory" />;
    return (
      <div className="mx-auto max-w-4xl space-y-7">
        <div>
          <Link href={detailPath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {factory.name}</Link>
          <div className="mt-6"><PageHeader overline="Factory record" title={'Edit ' + factory.name} description={'Code ' + factory.code + ' · changes are written to the workspace audit log.'} /></div>
        </div>
        <div className="gmms-card p-6 sm:p-8">
          <FactoryForm
            action={updateFactoryAction.bind(null, workspaceId, recordId)}
            submitLabel="Save changes"
            initial={{
              code: factory.code,
              name: factory.name,
              countryCode: factory.countryCode,
              address: factory.address,
              capacityNotes: factory.capacityNotes,
              monthlyCapacity: factory.monthlyCapacity,
              specialization: factory.specialization,
              auditStatus: factory.auditStatus,
              complianceStatus: factory.complianceStatus,
              paymentTerms: factory.paymentTerms,
              notes: factory.notes,
              isOwnFactory: factory.isOwnFactory
            }}
          />
        </div>
      </div>
    );
  }
  const supplier = await getSupplier(session.userId, workspaceId, recordId);
  if (supplier.status === 'ARCHIVED') return <ArchivedNotice workspaceId={workspaceId} detailPath={detailPath} label="supplier" />;
  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={detailPath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {supplier.name}</Link>
        <div className="mt-6"><PageHeader overline="Supplier record" title={'Edit ' + supplier.name} description={'Code ' + supplier.code + ' · changes are written to the workspace audit log.'} /></div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <SupplierForm
          action={updateSupplierAction.bind(null, workspaceId, recordId)}
          submitLabel="Save changes"
          initial={{
            code: supplier.code,
            name: supplier.name,
            type: supplier.type,
            countryCode: supplier.countryCode,
            address: supplier.address,
            paymentTerms: supplier.paymentTerms,
            notes: supplier.notes
          }}
        />
      </div>
    </div>
  );
}

function ArchivedNotice({ workspaceId, detailPath, label }: { workspaceId: string; detailPath: string; label: string }) {
  return (
    <div className="gmms-card mx-auto max-w-xl p-8">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Archived {label}</p>
      <h1 className="mt-3 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Restore this {label} before editing</h1>
      <p className="mt-3 text-sm leading-6 text-muted">Archived records stay readable, but their details, contacts and new links cannot be changed until they are restored from the record page.</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Link href={detailPath} className="gmms-button">Open record</Link>
        <Link href={'/app/' + workspaceId + '/dashboard'} className="gmms-button-secondary">Dashboard</Link>
      </div>
    </div>
  );
}

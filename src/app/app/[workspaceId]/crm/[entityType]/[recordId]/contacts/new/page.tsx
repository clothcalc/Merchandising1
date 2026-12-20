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
import { ContactForm } from '@/components/crm/contact-form';
import { createContactAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'New contact' };

export default async function ContactNewPage({
  params
}: {
  params: Promise<{ workspaceId: string; entityType: string; recordId: string }>;
}) {
  const { workspaceId, entityType, recordId } = await params;
  const config = getCrmEntityConfig(entityType);
  if (!config) notFound();
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'contact.create', feature: 'module.crm', mode: 'write' })) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot add contacts" description="Your role or the workspace subscription does not allow creating contacts." />;
  }
  let parentName = '';
  let parentStatus = 'ACTIVE';
  if (config.key === 'buyers') {
    const buyer = await getBuyer(session.userId, workspaceId, recordId);
    parentName = buyer.name;
    parentStatus = buyer.status;
  } else if (config.key === 'factories') {
    const factory = await getFactory(session.userId, workspaceId, recordId);
    parentName = factory.name;
    parentStatus = factory.status;
  } else {
    const supplier = await getSupplier(session.userId, workspaceId, recordId);
    parentName = supplier.name;
    parentStatus = supplier.status;
  }
  const detailPath = '/app/' + workspaceId + config.basePath + '/' + recordId;
  if (parentStatus === 'ARCHIVED') {
    return (
      <div className="gmms-card mx-auto max-w-xl p-8">
        <h1 className="font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Restore this {config.singular.toLowerCase()} first</h1>
        <p className="mt-3 text-sm leading-6 text-muted">Contacts can only be added to active records. Restore the {config.singular.toLowerCase()} from its record page, then add the contact.</p>
        <Link href={detailPath} className="gmms-button mt-6">Open record</Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div>
        <Link href={detailPath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {parentName}</Link>
        <div className="mt-6">
          <PageHeader overline={config.singular + ' contact'} title={'Add a contact to ' + parentName} description={'Contacts are visible only to roles that can read ' + config.plural.toLowerCase() + ' and contacts.'} />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <ContactForm action={createContactAction.bind(null, workspaceId, config.key, recordId)} targetLabel={config.singular} submitLabel="Add contact" />
      </div>
    </div>
  );
}

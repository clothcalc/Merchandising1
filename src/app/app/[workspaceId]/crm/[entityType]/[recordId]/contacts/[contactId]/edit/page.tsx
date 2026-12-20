import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getCrmEntityConfig } from '@/lib/crm/entities';
import { getBuyer } from '@/lib/crm/buyers';
import { getFactory } from '@/lib/crm/factories';
import { getSupplier } from '@/lib/crm/suppliers';
import { getContact } from '@/lib/crm/contacts';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ContactForm } from '@/components/crm/contact-form';
import { updateContactAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'Edit contact' };

export default async function ContactEditPage({
  params
}: {
  params: Promise<{ workspaceId: string; entityType: string; recordId: string; contactId: string }>;
}) {
  const { workspaceId, entityType, recordId, contactId } = await params;
  const config = getCrmEntityConfig(entityType);
  if (!config) notFound();
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'contact.update', feature: 'module.crm', mode: 'write' }) || !canAccess(access, { permission: 'contact.read', feature: 'module.crm', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot edit contacts" description="Your role or the workspace subscription does not allow updating contacts." />;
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
  const contact = await getContact(session.userId, workspaceId, config.targetType, contactId);
  if (contact.targetId !== recordId) notFound();
  const detailPath = '/app/' + workspaceId + config.basePath + '/' + recordId;
  if (parentStatus === 'ARCHIVED' || !contact.isActive) {
    return (
      <div className="gmms-card mx-auto max-w-xl p-8">
        <h1 className="font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
          {parentStatus === 'ARCHIVED' ? 'Restore the ' + config.singular.toLowerCase() + ' first' : 'Restore this contact first'}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          {parentStatus === 'ARCHIVED'
            ? 'Contacts can only be edited while their record is active.'
            : 'Inactive contacts can be restored from the record page, then edited.'}
        </p>
        <Link href={detailPath} className="gmms-button mt-6">Open record</Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div>
        <Link href={detailPath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {parentName}</Link>
        <div className="mt-6">
          <PageHeader overline={config.singular + ' contact'} title={'Edit ' + contact.name} description={'Contact details for ' + parentName + '.'} />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <ContactForm
          action={updateContactAction.bind(null, workspaceId, config.key, recordId, contactId)}
          targetLabel={config.singular}
          submitLabel="Save changes"
          initial={{
            name: contact.name,
            title: contact.title,
            roleType: contact.roleType,
            email: contact.email,
            phone: contact.phone,
            notes: contact.notes,
            isPrimary: contact.isPrimary,
            isActive: contact.isActive
          }}
        />
      </div>
    </div>
  );
}

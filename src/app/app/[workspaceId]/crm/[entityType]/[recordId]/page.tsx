import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getCrmEntityConfig } from '@/lib/crm/entities';
import { getBuyer, type BuyerView } from '@/lib/crm/buyers';
import { getFactory, type FactoryView } from '@/lib/crm/factories';
import { getSupplier, type SupplierView } from '@/lib/crm/suppliers';
import { listContacts } from '@/lib/crm/contacts';
import { listCommunications } from '@/lib/crm/communications';
import { formatDate, formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { archiveCrmEntityAction, restoreCrmEntityAction, archiveContactAction, restoreContactAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'CRM record' };

const supplierTypeLabel: Record<string, string> = {
  FABRIC: 'Fabric',
  TRIMS: 'Trims',
  ACCESSORIES: 'Accessories',
  PACKAGING: 'Packaging',
  SERVICE: 'Service',
  OTHER: 'Other'
};
const communicationTypeLabel: Record<string, string> = { EMAIL: 'Email', CALL: 'Call', MEETING: 'Meeting', WHATSAPP: 'WhatsApp', OTHER: 'Other' };
const directionLabel: Record<string, string> = { INBOUND: 'Inbound', OUTBOUND: 'Outbound' };

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="gmms-label">{label}</dt>
      <dd className="mt-1 break-words text-sm text-ink">{children}</dd>
    </div>
  );
}

function Narrative({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div>
      <h3 className="gmms-label">{label}</h3>
      <p className="whitespace-pre-line text-sm leading-6 text-ink2">{value}</p>
    </div>
  );
}

export default async function CrmDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; entityType: string; recordId: string }>;
}) {
  const { workspaceId, entityType, recordId } = await params;
  const config = getCrmEntityConfig(entityType);
  if (!config) notFound();
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: config.resource + '.read', feature: 'module.crm', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }

  let record: BuyerView | FactoryView | SupplierView;
  if (config.key === 'buyers') record = await getBuyer(session.userId, workspaceId, recordId);
  else if (config.key === 'factories') record = await getFactory(session.userId, workspaceId, recordId);
  else record = await getSupplier(session.userId, workspaceId, recordId);

  const entityActive = record.status === 'ACTIVE';
  const basePath = '/app/' + workspaceId + config.basePath;
  const detailPath = basePath + '/' + recordId;
  const company = access.workspace.type === 'COMPANY';
  const timezone = access.workspace.timezone;
  const canUpdate = canAccess(access, { permission: config.resource + '.update', feature: 'module.crm', mode: 'write' });
  const canArchive = canAccess(access, { permission: config.resource + '.archive', feature: 'module.crm', mode: 'write' });
  const canReadContacts = canAccess(access, { permission: 'contact.read', feature: 'module.crm', mode: 'read' });
  const canCreateContact = canAccess(access, { permission: 'contact.create', feature: 'module.crm', mode: 'write' }) && entityActive;
  const canUpdateContact = canAccess(access, { permission: 'contact.update', feature: 'module.crm', mode: 'write' }) && entityActive;
  const canArchiveContact = canAccess(access, { permission: 'contact.archive', feature: 'module.crm', mode: 'write' }) && entityActive;
  const canExportContacts = canAccess(access, { permission: 'contact.export', feature: 'module.crm', mode: 'read' });
  const canReadCommunications = canAccess(access, { permission: 'communication.read', feature: 'module.crm', mode: 'read' });
  const canCreateCommunication = canAccess(access, { permission: 'communication.create', feature: 'module.crm', mode: 'write' }) && entityActive;

  const contacts = canReadContacts ? await listContacts(session.userId, workspaceId, config.targetType, recordId) : [];
  const communications = canReadCommunications
    ? await listCommunications(session.userId, workspaceId, {
        targetType: config.targetType,
        targetId: recordId,
        status: 'ACTIVE',
        page: 1,
        pageSize: 5
      })
    : { items: [], total: 0, page: 1, pageSize: 5, search: '', status: 'ACTIVE' as const };

  let facts: Array<{ label: string; value: ReactNode }> = [];
  let narratives: Array<{ label: string; value: string | null }> = [];
  if (config.key === 'buyers') {
    const buyer = record as BuyerView;
    facts = [
      { label: 'Code', value: buyer.code },
      { label: 'Country', value: buyer.countryCode ?? '—' },
      { label: 'Website', value: buyer.website ? <a href={buyer.website} target="_blank" rel="noreferrer" className="font-semibold text-accent underline-offset-4 hover:underline">{buyer.website}</a> : '—' },
      { label: 'Payment terms', value: buyer.paymentTerms ?? '—' },
      { label: 'Incoterms', value: buyer.incoterms ?? '—' },
      { label: 'Created', value: formatDate(buyer.createdAt, timezone) },
      { label: 'Updated', value: formatDate(buyer.updatedAt, timezone) }
    ];
    narratives = [
      { label: 'Address', value: buyer.address },
      { label: 'Standing instructions', value: buyer.instructions }
    ];
  } else if (config.key === 'factories') {
    const factory = record as FactoryView;
    facts = [
      { label: 'Code', value: factory.code },
      { label: 'Country', value: factory.countryCode ?? '—' },
      { label: 'Ownership', value: factory.isOwnFactory ? 'Own factory' : 'External partner' },
      { label: 'Monthly capacity', value: factory.monthlyCapacity !== null ? factory.monthlyCapacity.toLocaleString('en-US') : '—' },
      { label: 'Specialization', value: factory.specialization ?? '—' },
      { label: 'Audit status', value: factory.auditStatus ?? '—' },
      { label: 'Compliance status', value: factory.complianceStatus ?? '—' },
      { label: 'Payment terms', value: factory.paymentTerms ?? '—' },
      { label: 'Created', value: formatDate(factory.createdAt, timezone) },
      { label: 'Updated', value: formatDate(factory.updatedAt, timezone) }
    ];
    narratives = [
      { label: 'Capacity notes', value: factory.capacityNotes },
      { label: 'Address', value: factory.address },
      { label: 'Notes', value: factory.notes }
    ];
  } else {
    const supplier = record as SupplierView;
    facts = [
      { label: 'Code', value: supplier.code },
      { label: 'Country', value: supplier.countryCode ?? '—' },
      { label: 'Type', value: supplierTypeLabel[supplier.type] ?? supplier.type },
      { label: 'Payment terms', value: supplier.paymentTerms ?? '—' },
      { label: 'Created', value: formatDate(supplier.createdAt, timezone) },
      { label: 'Updated', value: formatDate(supplier.updatedAt, timezone) }
    ];
    narratives = [
      { label: 'Address', value: supplier.address },
      { label: 'Notes', value: supplier.notes }
    ];
  }

  const communicationTargetQuery = '?targetType=' + config.targetType + '&targetId=' + recordId;

  return (
    <div className="space-y-7">
      <div>
        <Link href={basePath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {config.plural.toLowerCase()}</Link>
      </div>

      <PageHeader
        overline={config.singular + ' record · ' + (entityActive ? 'Active' : 'Archived')}
        title={record.name}
        description={'Code ' + record.code + (record.countryCode ? ' · ' + record.countryCode : '') + (config.key === 'factories' ? (record as FactoryView).isOwnFactory ? ' · Own factory' : ' · External partner' : '')}
        actions={
          <>
            {canUpdate && entityActive ? <Link href={detailPath + '/edit'} className="gmms-button-secondary">Edit {config.singular.toLowerCase()}</Link> : null}
            {canArchive && entityActive ? (
              <InlineActionForm
                action={archiveCrmEntityAction.bind(null, workspaceId, config.key, recordId)}
                label={'Archive ' + config.singular.toLowerCase()}
                confirmMessage={'Archive ' + record.name + '? It stays in history and can be restored later.'}
              />
            ) : null}
            {canArchive && !entityActive ? (
              <InlineActionForm
                action={restoreCrmEntityAction.bind(null, workspaceId, config.key, recordId)}
                label={'Restore ' + config.singular.toLowerCase()}
                pendingText="Restoring…"
              />
            ) : null}
          </>
        }
      />

      {!entityActive ? (
        <div className="rounded-md border border-amber/25 bg-amberSoft px-4 py-3 text-sm leading-6 text-[#6E4E14]">
          This {config.singular.toLowerCase()} is archived. Restore it to edit details, add contacts or link new communications. Archived records stay readable and searchable.
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,0.9fr)]">
        <div className="space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Record details</h2>
            <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
              {facts.map((fact) => <Fact key={fact.label} label={fact.label}>{fact.value}</Fact>)}
            </dl>
            {narratives.some((item) => item.value) ? (
              <div className="mt-6 space-y-5 border-t border-line pt-6">
                {narratives.map((item) => <Narrative key={item.label} label={item.label} value={item.value} />)}
              </div>
            ) : null}
          </section>

          {canReadContacts ? (
            <section className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-display text-xl tracking-tight text-ink">Contacts</h2>
                  <p className="mt-1 text-xs text-faint">At most one active primary contact per {config.singular.toLowerCase()}</p>
                </div>
                {canCreateContact || canExportContacts ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {canExportContacts ? <a href={'/api/workspaces/' + workspaceId + '/exports/contacts/' + config.targetType + '/' + recordId} className="gmms-button-secondary gmms-button-small">Export contacts</a> : null}
                    {canCreateContact ? <Link href={detailPath + '/contacts/new'} className="gmms-button-secondary gmms-button-small">Add contact</Link> : null}
                  </div>
                ) : null}
              </div>
              {contacts.length === 0 ? (
                <p className="px-5 py-6 text-sm text-muted sm:px-6">No contacts have been added for this {config.singular.toLowerCase()} yet.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {contacts.map((contact) => (
                    <li key={contact.id} className="px-5 py-4 sm:px-6">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-ink">{contact.name}</p>
                            {contact.isPrimary ? <span className="rounded-full border border-accent/25 bg-[#FBEAE4] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-accentDark">Primary</span> : null}
                            {!contact.isActive ? <span className="rounded-full border border-line bg-surface2 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">Inactive</span> : null}
                          </div>
                          <p className="mt-1 text-sm text-muted">
                            {[contact.title, config.targetType === 'FACTORY' ? contact.roleType : null].filter(Boolean).join(' · ') || 'No title recorded'}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                            {contact.email ? <a href={'mailto:' + contact.email} className="underline-offset-4 hover:text-ink hover:underline">{contact.email}</a> : null}
                            {contact.phone ? <span>{contact.phone}</span> : null}
                          </div>
                          {contact.notes ? <p className="mt-2 whitespace-pre-line text-xs leading-5 text-faint">{contact.notes}</p> : null}
                        </div>
                        {entityActive ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {contact.isActive && canUpdateContact ? <Link href={detailPath + '/contacts/' + contact.id + '/edit'} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Edit</Link> : null}
                            {contact.isActive && canArchiveContact ? (
                              <InlineActionForm action={archiveContactAction.bind(null, workspaceId, config.key, contact.id)} label="Archive" confirmMessage={'Archive ' + contact.name + '?'} />
                            ) : null}
                            {!contact.isActive && canArchiveContact ? (
                              <InlineActionForm action={restoreContactAction.bind(null, workspaceId, config.key, contact.id)} label="Restore" pendingText="Restoring…" />
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>

        <aside className="space-y-6">
          <section className="gmms-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="font-display text-lg tracking-tight text-ink">Communications</h2>
                <p className="mt-0.5 text-xs text-faint">Latest linked conversations</p>
              </div>
              {canReadCommunications ? (
                <Link href={'/app/' + workspaceId + '/communications' + communicationTargetQuery} className="text-xs font-semibold text-ink underline-offset-4 hover:underline">View all</Link>
              ) : null}
            </div>
            {canReadCommunications ? (
              <>
                {communications.items.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">No communications are linked to this {config.singular.toLowerCase()} yet.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {communications.items.map((item) => (
                      <li key={item.id}>
                        <Link href={'/app/' + workspaceId + '/communications/' + item.id} className="block px-5 py-3.5 transition hover:bg-surface2/70">
                          <p className="text-sm font-semibold text-ink">{item.subject || 'Untitled communication'}</p>
                          <p className="mt-1 text-xs text-faint">{communicationTypeLabel[item.type] ?? item.type}{item.direction ? ' · ' + (directionLabel[item.direction] ?? item.direction) : ''}</p>
                          <p className="mt-1 text-xs text-faint">{formatDateTime(item.occurredAt, timezone)}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {canCreateCommunication ? (
                  <div className="border-t border-line px-5 py-3">
                    <Link href={'/app/' + workspaceId + '/communications/new?targetType=' + config.targetType + '&targetId=' + recordId} className="text-xs font-semibold text-accent underline-offset-4 hover:underline">Log a communication</Link>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="px-5 py-5 text-sm text-muted">Your role does not include permission to view linked communications.</p>
            )}
          </section>

          <section className="gmms-card p-5">
            <h2 className="font-display text-lg tracking-tight text-ink">Record handling</h2>
            <div className="mt-4 space-y-3 text-xs leading-5 text-muted">
              <p>Codes stay reserved even after archiving. Active names must be unique, so a duplicate name can be archived or renamed before restoring.</p>
              <p>{company ? 'Contacts and communications are visible only to roles with the matching permissions.' : 'This is a personal workspace; team roles and seats are available only in company workspaces.'}</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
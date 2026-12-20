import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getCommunication } from '@/lib/crm/communications';
import { getCrmEntityConfigByTargetType } from '@/lib/crm/entities';
import { formatDateTime } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { archiveCommunicationAction, restoreCommunicationAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'Communication' };

const typeLabel: Record<string, string> = { EMAIL: 'Email', CALL: 'Call', MEETING: 'Meeting', WHATSAPP: 'WhatsApp', OTHER: 'Other' };
const directionLabel: Record<string, string> = { INBOUND: 'Inbound', OUTBOUND: 'Outbound' };
const targetLabel: Record<string, string> = { BUYER: 'Buyer', FACTORY: 'Factory', SUPPLIER: 'Supplier' };

export default async function CommunicationDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; communicationId: string }>;
}) {
  const { workspaceId, communicationId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'communication.read', feature: 'module.crm', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const communication = await getCommunication(session.userId, workspaceId, communicationId);
  const timezone = access.workspace.timezone;
  const archived = Boolean(communication.archivedAt);
  const canUpdate = canAccess(access, { permission: 'communication.update', feature: 'module.crm', mode: 'write' });
  const canArchive = canAccess(access, { permission: 'communication.archive', feature: 'module.crm', mode: 'write' });
  const basePath = '/app/' + workspaceId + '/communications';
  const overdue = communication.nextFollowUpAt ? communication.nextFollowUpAt.getTime() < Date.now() : false;
  const narratives = [
    { label: 'Summary', value: communication.summary },
    { label: 'Decision', value: communication.decision },
    { label: 'Pending action', value: communication.pendingAction }
  ];

  return (
    <div className="space-y-7">
      <div>
        <Link href={basePath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to communications</Link>
      </div>
      <PageHeader
        overline={'Communication · ' + (archived ? 'Archived' : 'Active')}
        title={communication.subject || 'Untitled communication'}
        description={typeLabel[communication.type] ?? communication.type + ' · ' + formatDateTime(communication.occurredAt, timezone)}
        actions={
          <>
            {canUpdate && !archived ? <Link href={basePath + '/' + communicationId + '/edit'} className="gmms-button-secondary">Edit communication</Link> : null}
            {canArchive && !archived ? (
              <InlineActionForm
                action={archiveCommunicationAction.bind(null, workspaceId, communicationId)}
                label="Archive communication"
                confirmMessage="Archive this communication? It stays in the record and can be restored later."
              />
            ) : null}
            {canArchive && archived ? (
              <InlineActionForm
                action={restoreCommunicationAction.bind(null, workspaceId, communicationId)}
                label="Restore communication"
                pendingText="Restoring…"
              />
            ) : null}
          </>
        }
      />

      {archived ? (
        <div className="rounded-md border border-amber/25 bg-amberSoft px-4 py-3 text-sm leading-6 text-[#6E4E14]">
          This communication is archived. Restore it before editing.
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.85fr)]">
        <div className="space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <h2 className="font-display text-xl tracking-tight text-ink">Conversation notes</h2>
            {narratives.some((item) => item.value) ? (
              <div className="mt-5 space-y-5">
                {narratives.map((item) => item.value ? (
                  <div key={item.label}>
                    <h3 className="gmms-label">{item.label}</h3>
                    <p className="whitespace-pre-line text-sm leading-6 text-ink2">{item.value}</p>
                  </div>
                ) : null)}
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">No summary, decision or pending action was recorded.</p>
            )}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Linked records</h2>
              <p className="mt-1 text-xs text-faint">Only records your role can view are listed here</p>
            </div>
            {communication.links.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted sm:px-6">No linked buyer, factory or supplier is visible to your role.</p>
            ) : (
              <ul className="divide-y divide-line/70">
                {communication.links.map((link) => {
                  const config = getCrmEntityConfigByTargetType(link.targetType);
                  return (
                    <li key={link.targetType + ':' + link.targetId}>
                      <Link href={'/app/' + workspaceId + config.basePath + '/' + link.targetId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-surface2/70 sm:px-6">
                        <div>
                          <p className="text-sm font-semibold text-ink">{link.label}</p>
                          <p className="mt-1 text-xs text-faint">{targetLabel[link.targetType]} {link.code ? '· ' + link.code : ''}</p>
                        </div>
                        <span className="text-xs font-semibold text-ink underline-offset-4 hover:underline">Open record</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="gmms-card p-5">
            <h2 className="font-display text-lg tracking-tight text-ink">Conversation details</h2>
            <dl className="mt-5 space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted">Channel</dt><dd className="font-medium text-ink">{typeLabel[communication.type] ?? communication.type}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Direction</dt><dd className="font-medium text-ink">{communication.direction ? directionLabel[communication.direction] ?? communication.direction : '—'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Occurred</dt><dd className="text-right font-medium text-ink">{formatDateTime(communication.occurredAt, timezone)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Next follow-up</dt><dd className={'text-right font-medium ' + (overdue ? 'text-red' : 'text-ink')}>{communication.nextFollowUpAt ? formatDateTime(communication.nextFollowUpAt, timezone) : '—'}{overdue ? ' · overdue' : ''}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Created</dt><dd className="text-right font-medium text-ink">{formatDateTime(communication.createdAt, timezone)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Updated</dt><dd className="text-right font-medium text-ink">{formatDateTime(communication.updatedAt, timezone)}</dd></div>
              {communication.archivedAt ? <div className="flex justify-between gap-3"><dt className="text-muted">Archived</dt><dd className="text-right font-medium text-ink">{formatDateTime(communication.archivedAt, timezone)}</dd></div> : null}
            </dl>
          </section>
          <section className="gmms-card p-5">
            <h2 className="font-display text-lg tracking-tight text-ink">Follow-up context</h2>
            <p className="mt-3 text-xs leading-5 text-muted">Next follow-ups on active communications appear on the dashboard. Overdue items are highlighted first.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

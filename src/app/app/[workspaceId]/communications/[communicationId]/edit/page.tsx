import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getCommunication } from '@/lib/crm/communications';
import { loadCommunicationTargetGroups } from '@/lib/crm/target-options';
import { toDateTimeLocalValue } from '@/lib/dates';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { CommunicationForm } from '@/components/crm/communication-form';
import { updateCommunicationAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'Edit communication' };

const groupLabelByType: Record<string, string> = { BUYER: 'Buyers', FACTORY: 'Factories', SUPPLIER: 'Suppliers' };

export default async function CommunicationEditPage({
  params
}: {
  params: Promise<{ workspaceId: string; communicationId: string }>;
}) {
  const { workspaceId, communicationId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (
    !canAccess(access, { permission: 'communication.update', feature: 'module.crm', mode: 'write' }) ||
    !canAccess(access, { permission: 'communication.read', feature: 'module.crm', mode: 'read' })
  ) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot edit communications" description="Your role or the workspace subscription does not allow updating communications." />;
  }
  const communication = await getCommunication(session.userId, workspaceId, communicationId);
  const basePath = '/app/' + workspaceId + '/communications';
  if (communication.archivedAt) {
    return (
      <div className="gmms-card mx-auto max-w-xl p-8">
        <h1 className="font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Restore this communication before editing</h1>
        <p className="mt-3 text-sm leading-6 text-muted">Archived communications stay readable but cannot be changed until they are restored.</p>
        <Link href={basePath + '/' + communicationId} className="gmms-button mt-6">Open communication</Link>
      </div>
    );
  }
  const baseGroups = await loadCommunicationTargetGroups(access);
  const groups = baseGroups.map((group) => ({ label: group.label, options: [...group.options] }));
  for (const link of communication.links) {
    const name = groupLabelByType[link.targetType];
    let group = groups.find((candidate) => candidate.label === name);
    if (!group) {
      group = { label: name, options: [] };
      groups.push(group);
    }
    const value = link.targetType + ':' + link.targetId;
    if (!group.options.some((option) => option.value === value)) {
      group.options.push({ value, label: link.label, description: link.code ?? undefined });
    }
  }
  const targets = communication.links.map((link) => link.targetType + ':' + link.targetId);
  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={basePath + '/' + communicationId} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to communication</Link>
        <div className="mt-6">
          <PageHeader overline="Relationships" title="Edit communication" description={communication.subject || 'Untitled communication'} />
        </div>
      </div>
      {groups.length === 0 ? (
        <div className="gmms-card p-8">
          <h2 className="font-display text-xl text-ink">No linked records are visible</h2>
          <p className="mt-2 text-sm leading-6 text-muted">You cannot edit this communication because no linked buyer, factory or supplier is visible to your role.</p>
          <Link href={basePath + '/' + communicationId} className="gmms-button mt-5">Back to communication</Link>
        </div>
      ) : (
        <div className="gmms-card p-6 sm:p-8">
          <CommunicationForm
            action={updateCommunicationAction.bind(null, workspaceId, communicationId)}
            targetGroups={groups}
            submitLabel="Save changes"
            initial={{
              type: communication.type,
              direction: communication.direction,
              occurredAt: toDateTimeLocalValue(communication.occurredAt, access.workspace.timezone),
              subject: communication.subject,
              summary: communication.summary,
              decision: communication.decision,
              pendingAction: communication.pendingAction,
              nextFollowUpAt: toDateTimeLocalValue(communication.nextFollowUpAt, access.workspace.timezone),
              targets
            }}
          />
        </div>
      )}
    </div>
  );
}

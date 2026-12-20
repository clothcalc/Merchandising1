import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { loadCommunicationTargetGroups } from '@/lib/crm/target-options';
import { toDateTimeLocalValue } from '@/lib/dates';
import { isUuid } from '@/lib/validation';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { CommunicationForm } from '@/components/crm/communication-form';
import { createCommunicationAction } from '@/app/actions/crm';

export const metadata: Metadata = { title: 'Log communication' };

export default async function CommunicationNewPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ targetType?: string; targetId?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'communication.create', feature: 'module.crm', mode: 'write' })) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot log communications" description="Your role or the workspace subscription does not allow creating communications." />;
  }
  const targetGroups = await loadCommunicationTargetGroups(access);
  const allValues = new Set(targetGroups.flatMap((group) => group.options.map((option) => option.value)));
  const requestedType = query.targetType === 'BUYER' || query.targetType === 'FACTORY' || query.targetType === 'SUPPLIER' ? query.targetType : null;
  const requestedId = typeof query.targetId === 'string' && isUuid(query.targetId) ? query.targetId : null;
  const requestedValue = requestedType && requestedId ? requestedType + ':' + requestedId : null;
  const defaultTargets = requestedValue && allValues.has(requestedValue) ? [requestedValue] : [];
  const backHref = targetGroups.length > 0 ? null : '/app/' + workspaceId + '/dashboard';
  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={'/app/' + workspaceId + '/communications'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to communications</Link>
        <div className="mt-6">
          <PageHeader overline="Relationships" title="Log a communication" description="Keep the summary, decision and next follow-up attached to the records involved." />
        </div>
      </div>
      {targetGroups.length === 0 ? (
        <div className="gmms-card p-8">
          <h2 className="font-display text-xl text-ink">No active records to link</h2>
          <p className="mt-2 text-sm leading-6 text-muted">A communication must be linked to at least one active buyer, factory or supplier you can view. Add an active record first, or ask for access to existing records.</p>
          <Link href={backHref ?? '/app/' + workspaceId + '/dashboard'} className="gmms-button mt-5">Back to dashboard</Link>
        </div>
      ) : (
        <div className="gmms-card p-6 sm:p-8">
          <CommunicationForm
            action={createCommunicationAction.bind(null, workspaceId)}
            targetGroups={targetGroups}
            submitLabel="Log communication"
            initial={{
              type: 'EMAIL',
              direction: null,
              occurredAt: toDateTimeLocalValue(new Date(), access.workspace.timezone),
              subject: null,
              summary: null,
              decision: null,
              pendingAction: null,
              nextFollowUpAt: '',
              targets: defaultTargets
            }}
          />
        </div>
      )}
    </div>
  );
}

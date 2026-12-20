import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { getWorkspaceSettings } from '@/lib/workspaces/settings';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { WorkspaceSettingsForm } from '@/components/settings/workspace-settings-form';
import { updateWorkspaceSettingsAction } from '@/app/actions/settings';

export const metadata: Metadata = { title: 'Workspace settings' };

const typeLabel: Record<string, string> = { PERSONAL: 'Personal workspace', COMPANY: 'Company workspace' };
const modeLabel: Record<string, string> = { FACTORY: 'Factory merchandising', BUYING_HOUSE: 'Buying house merchandising' };

export default async function SettingsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'settings.read', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const settings = await getWorkspaceSettings(session.userId, workspaceId);
  const canManage = canAccess(access, { permission: 'settings.manage', mode: 'write' });
  return (
    <div className="space-y-7">
      <PageHeader
        overline="Administration"
        title="Workspace settings"
        description="Identity and operating defaults for this workspace. Type and operating mode cannot be changed after creation."
        actions={canManage ? <Link href={'/app/' + workspaceId + '/members'} className="gmms-button-secondary">Team members</Link> : undefined}
      />
      <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-md border border-line bg-white/50 px-4 py-3 text-xs text-muted">
        <span><strong className="text-ink">{typeLabel[settings.type] ?? settings.type}</strong></span>
        <span><strong className="text-ink">{modeLabel[settings.mode] ?? settings.mode}</strong></span>
        <span>Status <strong className="text-ink">{settings.status}</strong></span>
        <span>Workspace slug <span className="font-mono text-ink">{settings.slug}</span></span>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        {canManage ? (
          <WorkspaceSettingsForm
            action={updateWorkspaceSettingsAction.bind(null, workspaceId)}
            initial={{
              name: settings.name,
              legalName: settings.legalName,
              countryCode: settings.countryCode,
              baseCurrency: settings.baseCurrency,
              timezone: settings.timezone,
              billingEmail: settings.billingEmail
            }}
          />
        ) : (
          <div className="space-y-5">
            <p className="rounded-md border border-line bg-surface2 px-4 py-3 text-sm leading-6 text-muted">Your role can view workspace settings but not change them.</p>
            <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
              <div><dt className="gmms-label">Workspace name</dt><dd className="mt-1 text-sm text-ink">{settings.name}</dd></div>
              <div><dt className="gmms-label">Legal name</dt><dd className="mt-1 text-sm text-ink">{settings.legalName ?? '—'}</dd></div>
              <div><dt className="gmms-label">Country code</dt><dd className="mt-1 text-sm text-ink">{settings.countryCode ?? '—'}</dd></div>
              <div><dt className="gmms-label">Base currency</dt><dd className="mt-1 text-sm text-ink">{settings.baseCurrency}</dd></div>
              <div><dt className="gmms-label">Time zone</dt><dd className="mt-1 text-sm text-ink">{settings.timezone}</dd></div>
              <div><dt className="gmms-label">Billing email</dt><dd className="mt-1 break-words text-sm text-ink">{settings.billingEmail ?? '—'}</dd></div>
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}

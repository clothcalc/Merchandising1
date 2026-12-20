import Link from 'next/link';
import type { Metadata } from 'next';
import { requireCurrentSession } from '@/lib/auth/next';
import { WorkspaceHeader } from '@/components/app/workspace-header';
import { CreateCompanyWorkspaceForm } from './create-form';

export const metadata: Metadata = { title: 'Create company workspace' };

export default async function NewWorkspacePage() {
  const session = await requireCurrentSession('/workspaces/new');
  return (
    <div className="min-h-screen">
      <WorkspaceHeader user={session.user} />
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-10 sm:px-8">
        <Link href="/workspaces" className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to workspaces</Link>
        <p className="mt-8 font-mono text-[11px] uppercase tracking-[0.16em] text-faint">New workspace</p>
        <h1 className="mt-2 font-display text-[2.4rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Create a company workspace</h1>
        <p className="mt-3 text-sm leading-6 text-muted">Set up a shared space for your merchandising team. Roles, departments, invitations and licence seats become available inside it.</p>
        <div className="gmms-card mt-8 p-6 sm:p-8">
          <CreateCompanyWorkspaceForm defaultTimezone={session.user.timezone} />
        </div>
      </main>
    </div>
  );
}

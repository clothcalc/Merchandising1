import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { listDepartments } from '@/lib/team/departments';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Departments' };

export default async function DepartmentsPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'department.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Departments are for company workspaces" description="Personal workspaces do not have departments or teams." />;
  }
  const canManage = canAccess(access, { permission: 'department.manage', feature: 'module.team', mode: 'write' });
  const departments = await listDepartments(session.userId, workspaceId);
  const basePath = '/app/' + workspaceId + '/departments';
  const notice = query.created ? 'Department created.' : query.updated ? 'Department updated.' : null;
  return (
    <div className="space-y-7">
      <PageHeader
        overline="Team"
        title="Departments"
        description="Group team members by function. Inactive departments stay in history but are not available for new assignments."
        actions={canManage ? <Link href={basePath + '/new'} className="gmms-button">New department</Link> : undefined}
      />
      {notice ? <div className="rounded-md border border-green/30 bg-greenSoft px-4 py-3 text-sm text-green">{notice}</div> : null}
      <section className="gmms-card overflow-hidden">
        {departments.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted sm:px-6">No departments have been created yet.</p>
        ) : (
          <ul className="divide-y divide-line/70">
            {departments.map((department) => (
              <li key={department.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg tracking-tight text-ink">{department.name}</h3>
                    <span className="font-mono text-xs text-muted">{department.code}</span>
                    <span className={'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ' + (department.isActive ? 'border-green/20 bg-greenSoft text-green' : 'border-line bg-surface2 text-muted')}>{department.isActive ? 'Active' : 'Inactive'}</span>
                  </div>
                  <p className="mt-1 text-xs text-faint">
                    {department.parentName ? 'Parent: ' + department.parentName : 'Top-level department'}
                    {' · '}{department.memberCount} {department.memberCount === 1 ? 'member' : 'members'}
                  </p>
                </div>
                {canManage ? <Link href={basePath + '/' + department.id} className="gmms-button-secondary gmms-button-small">Edit department</Link> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { listDepartments } from '@/lib/team/departments';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DepartmentForm } from '@/components/team/forms';
import { createDepartmentAction } from '@/app/actions/team';

export const metadata: Metadata = { title: 'New department' };

export default async function NewDepartmentPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'department.manage', feature: 'module.team', mode: 'write' }) || !canAccess(access, { permission: 'department.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot create departments" description="Creating departments needs department management permission." />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Departments are for company workspaces" description="Personal workspaces do not have departments or teams." />;
  }
  const departments = await listDepartments(session.userId, workspaceId);
  const parentOptions = departments.map((department) => ({ value: department.id, label: department.name + (department.isActive ? '' : ' (inactive)') }));
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div>
        <Link href={'/app/' + workspaceId + '/departments'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to departments</Link>
        <div className="mt-6"><PageHeader overline="Team" title="New department" description="Define a department name, code and optional parent." /></div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <DepartmentForm action={createDepartmentAction.bind(null, workspaceId)} parentOptions={parentOptions} submitLabel="Create department" />
      </div>
    </div>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canAccess } from '@/lib/auth/access';
import { listDepartments } from '@/lib/team/departments';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { DepartmentForm } from '@/components/team/forms';
import { updateDepartmentAction } from '@/app/actions/team';

export const metadata: Metadata = { title: 'Edit department' };

export default async function EditDepartmentPage({ params }: { params: Promise<{ workspaceId: string; departmentId: string }> }) {
  const { workspaceId, departmentId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canAccess(access, { permission: 'department.manage', feature: 'module.team', mode: 'write' }) || !canAccess(access, { permission: 'department.read', feature: 'module.team', mode: 'read' })) {
    return <AccessDenied workspaceId={workspaceId} title="You cannot edit departments" description="Editing departments needs department management permission." />;
  }
  if (access.workspace.type !== 'COMPANY') {
    return <AccessDenied workspaceId={workspaceId} title="Departments are for company workspaces" description="Personal workspaces do not have departments or teams." />;
  }
  const basePath = '/app/' + workspaceId + '/departments';
  const departments = await listDepartments(session.userId, workspaceId);
  const department = departments.find((candidate) => candidate.id === departmentId);
  if (!department) {
    return (
      <div className="gmms-card mx-auto max-w-xl p-8">
        <h1 className="font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">Department not found</h1>
        <p className="mt-3 text-sm leading-6 text-muted">This department does not exist in the workspace.</p>
        <Link href={basePath} className="gmms-button mt-6">Back to departments</Link>
      </div>
    );
  }
  const parentOptions = departments.filter((candidate) => candidate.id !== department.id).map((candidate) => ({ value: candidate.id, label: candidate.name + (candidate.isActive ? '' : ' (inactive)') }));
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div>
        <Link href={basePath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to departments</Link>
        <div className="mt-6"><PageHeader overline="Team" title={'Edit ' + department.name} description={'Code ' + department.code + ' · parent changes cannot create a cycle.'} /></div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <DepartmentForm
          action={updateDepartmentAction.bind(null, workspaceId, department.id)}
          parentOptions={parentOptions}
          initial={{ name: department.name, code: department.code, parentId: department.parentId, isActive: department.isActive }}
          submitLabel="Save department"
        />
      </div>
    </div>
  );
}

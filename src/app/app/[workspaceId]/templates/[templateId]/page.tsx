import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { parseStringList } from '@/lib/db/json-fields';
import { getTnaTemplate, listTnaCategories } from '@/lib/workflow/tna';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { InlineActionForm } from '@/components/forms/inline-action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { setTnaTemplateActiveAction, updateTnaTemplateAction } from '@/app/actions/phase3';

export const metadata: Metadata = { title: 'T&A template' };

export default async function TnaTemplatePage({
  params
}: {
  params: Promise<{ workspaceId: string; templateId: string }>;
}) {
  const { workspaceId, templateId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'tna.read', 'module.tna')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  let template: Awaited<ReturnType<typeof getTnaTemplate>>;
  try {
    template = await getTnaTemplate(session.userId, workspaceId, templateId);
  } catch {
    notFound();
  }
  const categories = await listTnaCategories(session.userId, workspaceId);
  const base = '/app/' + workspaceId;
  const canManage = canWorkflowPage(access, 'tna.manage_template', 'module.tna', 'write');
  const linesJson = JSON.stringify(
    template.lines.map((line) => ({
      code: line.code,
      name: line.name,
      section: line.section,
      department: line.department,
      offsetDays: line.offsetDays,
      offsetBasis: line.offsetBasis,
      durationDays: line.durationDays,
      isCritical: line.isCritical,
      requiresBuyerApproval: line.requiresBuyerApproval,
      defaultPriority: line.defaultPriority,
      dependsOnCodes: parseStringList(line.dependsOnCodes)
    })),
    null,
    2
  );

  return (
    <div className="space-y-7">
      <PageHeader
        overline="T&A template"
        title={template.name}
        description={
          (template.description ?? 'No description.') +
          ' ' +
          (template.category ? 'Applies to category ' + template.category.name + '.' : 'Global template for categories without their own template.') +
          ' Offset basis is configured per activity line.'
        }
        actions={
          <>
            <Link href={base + '/templates'} className="gmms-button-secondary">All templates</Link>
            {canManage ? (
              <InlineActionForm
                action={setTnaTemplateActiveAction.bind(null, workspaceId, template.id, !template.isActive)}
                label={template.isActive ? 'Deactivate template' : 'Activate template'}
                pendingText="Saving."
              />
            ) : null}
          </>
        }
      />

      <section className="gmms-card overflow-x-auto">
        <div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-xl tracking-tight text-ink">Activities</h2>
            <p className="mt-1 text-xs text-faint">
              {template.lines.length} line(s) - {template.isActive ? 'Active' : 'Inactive'} - {template.isSystem ? 'Seeded standard' : 'Custom'}
            </p>
          </div>
        </div>
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-faint">
            <tr>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Activity</th>
              <th className="px-4 py-3">Section</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Offset</th>
              <th className="px-4 py-3">Basis</th>
              <th className="px-4 py-3">Duration</th>
              <th className="px-4 py-3">Flags</th>
              <th className="px-4 py-3">Depends on</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {template.lines.map((line) => (
              <tr key={line.id}>
                <td className="px-4 py-3 text-xs text-faint">{line.sortOrder}</td>
                <td className="px-4 py-3 font-mono text-xs text-ink">{line.code}</td>
                <td className="px-4 py-3 font-medium text-ink">{line.name}</td>
                <td className="px-4 py-3 text-xs">{statusLabel(line.section)}</td>
                <td className="px-4 py-3 text-xs">{line.department}</td>
                <td className="px-4 py-3 text-xs tabular-nums">{line.offsetDays >= 0 ? '+' : ''}{line.offsetDays}d</td>
                <td className="px-4 py-3 text-xs">{statusLabel(line.offsetBasis)}</td>
                <td className="px-4 py-3 text-xs tabular-nums">{line.durationDays}d</td>
                <td className="px-4 py-3 text-xs">
                  {[line.isCritical ? 'Critical' : null, line.requiresBuyerApproval ? 'Buyer approval' : null, statusLabel(line.defaultPriority)].filter(Boolean).join(' - ')}
                </td>
                <td className="px-4 py-3 text-xs">{parseStringList(line.dependsOnCodes).length > 0 ? parseStringList(line.dependsOnCodes).join(', ') : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {canManage ? (
        <section className="gmms-card p-5 sm:p-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Edit template</h2>
          <p className="mt-1 text-xs text-faint">Saving replaces the template definition. Existing generated plans keep their activity history and are only recalculated when regenerated.</p>
          <ActionForm action={updateTnaTemplateAction.bind(null, workspaceId, template.id)} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="name" label="Template name" required maxLength={160} defaultValue={template.name} />
              <SelectField
                name="categoryId"
                label="Product category"
                placeholder="Global (all categories)"
                defaultValue={template.categoryId ?? ''}
                options={categories.map((category) => ({ value: category.id, label: category.name }))}
              />
            </div>
            <TextAreaField name="description" label="Description" rows={2} defaultValue={template.description ?? ''} />
            <TextAreaField name="lines" label="Activity lines (JSON)" rows={18} defaultValue={linesJson} />
            <SubmitButton>Save template</SubmitButton>
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}

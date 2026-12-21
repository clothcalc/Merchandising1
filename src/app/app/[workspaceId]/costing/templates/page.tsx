import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listCostingTemplates, listProductCategories } from '@/lib/workflow/catalog';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { cloneCostingTemplateAction, createCostingTemplateAction } from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Costing templates' };

export default async function CostingTemplatesPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'costing.read', 'module.costing')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const canManage = canWorkflowPage(access, 'costing.manage_template', 'module.costing', 'write');
  const [templates, categories] = await Promise.all([
    listCostingTemplates(session.userId, workspaceId),
    listProductCategories(session.userId, workspaceId).catch(() => [])
  ]);
  const base = '/app/' + workspaceId;
  const categoryOptions = categories.map((category) => ({ value: category.id, label: category.name }));

  return (
    <div className="space-y-7">
      <div>
        <Link href={base + '/costing'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to costing</Link>
        <div className="mt-5">
          <PageHeader
            overline="Merchandising"
            title="Costing templates"
            description="Reusable cost structures per product category. Cloned templates become workspace-owned and never overwrite existing rows."
          />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.85fr)]">
        <div className="space-y-4">
          {templates.length === 0 ? (
            <p className="gmms-card p-6 text-sm text-muted">No active costing templates are configured.</p>
          ) : (
            templates.map((template) => (
              <section key={template.id} className="gmms-card overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                  <div>
                    <h2 className="font-display text-lg tracking-tight text-ink">{template.name}</h2>
                    <p className="mt-1 text-xs text-faint">
                      {template.category ? template.category.name : 'General template'} · version {template.version}
                      {template.isSystem ? ' · system default' : ''}
                      {template.description ? ' · ' + template.description : ''}
                    </p>
                  </div>
                  <span className="gmms-chip">{template.lines.length} line{template.lines.length === 1 ? '' : 's'}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead className="border-b border-line bg-surface2/50 uppercase tracking-wide text-faint">
                      <tr>
                        <th className="px-5 py-2 font-semibold">Category</th>
                        <th className="px-3 py-2 font-semibold">Label</th>
                        <th className="px-3 py-2 font-semibold">Default unit</th>
                        <th className="px-3 py-2 font-semibold">Required</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/70">
                      {template.lines.map((line) => (
                        <tr key={line.id}>
                          <td className="px-5 py-2 font-medium text-ink2">{line.category}</td>
                          <td className="px-3 py-2 text-ink2">{line.label}</td>
                          <td className="px-3 py-2 text-ink2">{line.defaultUnit ?? '—'}</td>
                          <td className="px-3 py-2 text-ink2">{line.isRequired ? 'Yes' : 'No'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {canManage ? (
                  <details className="border-t border-line px-5 py-3 sm:px-6">
                    <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Clone this template</summary>
                    <ActionForm action={cloneCostingTemplateAction.bind(null, workspaceId, template.id)} className="mt-3 space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <TextField name="name" label="New template name" required />
                        <SelectField name="categoryId" label="Category override" placeholder="Keep source category" options={categoryOptions} />
                      </div>
                      <TextAreaField name="description" label="Description override" rows={2} />
                      <SubmitButton className="gmms-button-secondary gmms-button-small">Clone template</SubmitButton>
                    </ActionForm>
                  </details>
                ) : null}
              </section>
            ))
          )}
        </div>

        <aside className="space-y-6">
          {canManage ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">New template</h2>
              <p className="mt-1 text-xs leading-5 text-faint">
                One cost line per row as <span className="font-mono">CATEGORY | Label | Unit | required</span>. Default categories: MATERIAL, TRIMS, LABOR, OVERHEAD, PACKING, OTHER.
              </p>
              <ActionForm action={createCostingTemplateAction.bind(null, workspaceId)} className="mt-4 space-y-4">
                <TextField name="name" label="Template name" required placeholder="Knit T-shirt costing" />
                <SelectField name="categoryId" label="Product category" placeholder="General (all categories)" options={categoryOptions} />
                <TextAreaField name="description" label="Description" rows={2} />
                <TextAreaField
                  name="lines"
                  label="Template lines"
                  rows={7}
                  defaultValue={'MATERIAL | Fabric | kg | required\nTRIMS | Trims & accessories | pcs | required\nLABOR | Cutting & sewing | pcs | required\nOVERHEAD | Factory overhead | pcs | \nPACKING | Packing & carton | pcs |'}
                />
                <SubmitButton>Create template</SubmitButton>
              </ActionForm>
            </section>
          ) : (
            <p className="gmms-card p-5 text-sm text-muted sm:p-6">Your role can view templates but cannot create or clone them.</p>
          )}

          <section className="gmms-card p-5 text-xs leading-5 text-muted sm:p-6">
            <h2 className="font-display text-lg tracking-tight text-ink">Template rules</h2>
            <ul className="mt-3 list-disc space-y-2 pl-4">
              <li>Every costing sheet copies its template lines at creation; later template edits never change existing sheets.</li>
              <li>Submitted, approved and rejected costing versions are locked. Use a new revision to change cost data.</li>
              <li>Status: {statusLabel('INTERNAL_REVIEW')} versions can be approved or rejected with a reason.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

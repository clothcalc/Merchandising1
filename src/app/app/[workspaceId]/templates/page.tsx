import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import { listTnaCategories, listTnaTemplates } from '@/lib/workflow/tna';
import { AccessDenied } from '@/components/app/access-denied';
import { EmptyState, PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createTnaTemplateAction } from '@/app/actions/phase3';

export const metadata: Metadata = { title: 'T&A templates' };

const EXAMPLE_LINES = JSON.stringify(
  [
    {
      code: 'PP_SAMPLE',
      name: 'PP sample submission',
      section: 'SAMPLING',
      department: 'MERCHANDISING',
      offsetDays: -21,
      offsetBasis: 'SHIPMENT_DATE',
      durationDays: 1,
      isCritical: true,
      requiresBuyerApproval: true,
      defaultPriority: 'HIGH',
      dependsOnCodes: []
    },
    {
      code: 'SHIPMENT',
      name: 'Shipment date',
      section: 'SHIPMENT',
      department: 'SHIPPING',
      offsetDays: 0,
      offsetBasis: 'SHIPMENT_DATE',
      durationDays: 1,
      isCritical: true,
      requiresBuyerApproval: false,
      defaultPriority: 'CRITICAL',
      dependsOnCodes: ['PP_SAMPLE']
    }
  ],
  null,
  2
);

export default async function TnaTemplatesPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'tna.read', 'module.tna')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const [templates, categories] = await Promise.all([
    listTnaTemplates(session.userId, workspaceId),
    listTnaCategories(session.userId, workspaceId)
  ]);
  const base = '/app/' + workspaceId;
  const canManage = canWorkflowPage(access, 'tna.manage_template', 'module.tna', 'write');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="T&A setup"
        title="T&A templates"
        description="Templates per product category (or global when no category is selected). Standard activities offset from shipment, delivery or order confirmation drive every generated plan."
        actions={<Link href={base + '/tna'} className="gmms-button-secondary">Back to T&A board</Link>}
      />

      {templates.length === 0 ? (
        <EmptyState
          title="No T&A templates"
          description="Default standard templates are seeded automatically when you open the board or create a template."
        />
      ) : (
        <section className="grid gap-4 lg:grid-cols-2">
          {templates.map((template) => (
            <article key={template.id} className="gmms-card overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div className="min-w-0">
                  <Link href={base + '/templates/' + template.id} className="font-display text-lg font-semibold tracking-tight text-ink underline-offset-4 hover:underline">
                    {template.name}
                  </Link>
                  <p className="mt-1 text-xs text-faint">
                    {template.category ? 'Category: ' + template.category.name : 'Global template'}
                    {' - '}{template._count.lines} activities
                    {template.isSystem ? ' - seeded standard' : ' - custom'}
                  </p>
                </div>
                <span className={template.isActive ? 'gmms-chip bg-greenSoft text-green' : 'gmms-chip'}>
                  {template.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="px-5 py-4 sm:px-6">
                {template.description ? <p className="text-sm text-muted">{template.description}</p> : null}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {template.lines.slice(0, 8).map((line) => (
                    <span key={line.id} className="rounded-full border border-line bg-surface2 px-2 py-0.5 text-[11px] text-ink2" title={line.name}>
                      {line.code} {line.offsetDays >= 0 ? '+' : ''}{line.offsetDays}d
                    </span>
                  ))}
                  {template.lines.length > 8 ? <span className="text-[11px] text-faint">+{template.lines.length - 8} more</span> : null}
                </div>
                <p className="mt-3 text-xs text-faint">
                  Basis: {Array.from(new Set(template.lines.map((line) => statusLabel(line.offsetBasis)))).join(', ')}
                </p>
              </div>
            </article>
          ))}
        </section>
      )}

      {canManage ? (
        <section className="gmms-card p-5 sm:p-6">
          <h2 className="font-display text-xl tracking-tight text-ink">Create a template</h2>
          <p className="mt-1 text-xs text-faint">
            Define activity lines as JSON. Codes must be unique, dependencies must reference codes in the same template, and cycles are rejected.
          </p>
          <ActionForm action={createTnaTemplateAction.bind(null, workspaceId)} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="name" label="Template name" required maxLength={160} />
              <SelectField
                name="categoryId"
                label="Product category"
                placeholder="Global (all categories)"
                options={categories.map((category) => ({ value: category.id, label: category.name }))}
                hint="Category templates take precedence over the global template."
              />
            </div>
            <TextAreaField name="description" label="Description" rows={2} />
            <TextAreaField
              name="lines"
              label="Activity lines (JSON)"
              rows={14}
              defaultValue={EXAMPLE_LINES}
              hint="Each line accepts code, name, section, department, offsetDays, offsetBasis, durationDays, isCritical, requiresBuyerApproval, defaultPriority and dependsOnCodes."
            />
            <SubmitButton>Create T&A template</SubmitButton>
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}

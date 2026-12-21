import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage } from '@/lib/workflow/page-access';
import { listProductCategories, listStyles } from '@/lib/workflow/catalog';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { createProductCategoryAction } from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Catalog & templates' };

export default async function CatalogPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  const base = '/app/' + workspaceId;
  const canInquiryRead = canWorkflowPage(access, 'inquiry.read', 'module.inquiry');
  const canCostingRead = canWorkflowPage(access, 'costing.read', 'module.costing');
  if (!canInquiryRead && !canCostingRead) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  if (!canInquiryRead) redirect(base + '/costing/templates');

  const [categories, styles] = await Promise.all([
    listProductCategories(session.userId, workspaceId),
    listStyles(session.userId, workspaceId)
  ]);
  const canManage = canWorkflowPage(access, 'costing.manage_template', 'module.costing', 'write');

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Merchandising"
        title="Catalog & templates"
        description="Workspace product categories and buyer styles used by inquiries, costing and orders. Default categories are seeded per workspace."
        actions={
          canCostingRead ? <Link href={base + '/costing/templates'} className="gmms-button-secondary">Costing templates</Link> : undefined
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,0.85fr)]">
        <div className="space-y-6">
          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Product categories</h2>
              <p className="mt-1 text-xs text-faint">Used to match costing templates and classify inquiries, styles and orders.</p>
            </div>
            {categories.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">No active product categories.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                    <tr>
                      <th className="px-5 py-2.5 font-semibold">Code</th>
                      <th className="px-4 py-2.5 font-semibold">Name</th>
                      <th className="px-4 py-2.5 font-semibold">Description</th>
                      <th className="px-4 py-2.5 font-semibold">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {categories.map((category) => (
                      <tr key={category.id}>
                        <td className="px-5 py-2.5 font-mono text-xs font-semibold text-ink">{category.code}</td>
                        <td className="px-4 py-2.5 text-ink2">{category.name}</td>
                        <td className="px-4 py-2.5 text-xs text-muted">{category.description ?? '—'}</td>
                        <td className="px-4 py-2.5 text-xs text-faint">{category.isSystem ? 'Default' : 'Workspace'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="gmms-card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Buyer styles</h2>
              <p className="mt-1 text-xs text-faint">Styles are matched or created automatically from the style number when an inquiry is recorded.</p>
            </div>
            {styles.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted sm:px-6">No styles recorded yet. Create an inquiry to add the first style.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead className="border-b border-line bg-surface2/60 text-xs uppercase tracking-wide text-faint">
                    <tr>
                      <th className="px-5 py-2.5 font-semibold">Style number</th>
                      <th className="px-4 py-2.5 font-semibold">Buyer</th>
                      <th className="px-4 py-2.5 font-semibold">Category</th>
                      <th className="px-4 py-2.5 font-semibold">Name</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {styles.map((style) => (
                      <tr key={style.id}>
                        <td className="px-5 py-2.5 font-semibold text-ink">{style.styleNo}</td>
                        <td className="px-4 py-2.5 text-ink2">{style.buyer.name} ({style.buyer.code})</td>
                        <td className="px-4 py-2.5 text-ink2">{style.category?.name ?? '—'}</td>
                        <td className="px-4 py-2.5 text-xs text-muted">{style.name ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          {canManage ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">New product category</h2>
              <p className="mt-1 text-xs text-faint">Category codes are unique per workspace.</p>
              <ActionForm action={createProductCategoryAction.bind(null, workspaceId)} className="mt-4 space-y-4">
                <TextField name="code" label="Category code" required placeholder="KNIT" maxLength={40} />
                <TextField name="name" label="Category name" required placeholder="Knitwear" />
                <TextAreaField name="description" label="Description" rows={2} />
                <SubmitButton>Create category</SubmitButton>
              </ActionForm>
            </section>
          ) : null}

          {canCostingRead ? (
            <section className="gmms-card p-5 sm:p-6">
              <h2 className="font-display text-xl tracking-tight text-ink">Costing templates</h2>
              <p className="mt-2 text-sm leading-6 text-muted">Manage reusable cost line templates by category.</p>
              <Link href={base + '/costing/templates'} className="mt-4 inline-flex text-xs font-semibold text-ink underline-offset-4 hover:underline">Open costing templates →</Link>
            </section>
          ) : null}

          <section className="gmms-card p-5 text-xs leading-5 text-muted sm:p-6">
            <h2 className="font-display text-lg tracking-tight text-ink">Workspace defaults</h2>
            <p className="mt-2">Default categories and costing templates are seeded separately for every workspace. Existing records are never overwritten by later seed updates.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

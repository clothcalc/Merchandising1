import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage } from '@/lib/workflow/page-access';
import { listBuyerOptions } from '@/lib/workflow/catalog';
import { listProductCategories } from '@/lib/workflow/catalog';
import { listWorkspaceMemberOptions } from '@/lib/workflow/shared';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { InquiryForm } from '@/components/workflow/inquiry-form';
import { createInquiryAction } from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'New inquiry' };

export default async function NewInquiryPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'inquiry.create', 'module.inquiry', 'write')) {
    return (
      <AccessDenied
        workspaceId={workspaceId}
        title="You cannot create inquiries"
        description="Your role or the workspace subscription does not allow creating inquiries."
      />
    );
  }
  const [buyers, categories, members] = await Promise.all([
    listBuyerOptions(session.userId, workspaceId),
    listProductCategories(session.userId, workspaceId),
    listWorkspaceMemberOptions(workspaceId)
  ]);
  if (buyers.length === 0 || categories.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHeader overline="Merchandising" title="New inquiry" />
        <div className="gmms-card p-6 text-sm leading-6 text-muted">
          Add an active buyer and at least one product category before creating an inquiry.
          <div className="mt-4 flex gap-2">
            <Link href={'/app/' + workspaceId + '/crm/buyers/new'} className="gmms-button">Add buyer</Link>
            <Link href={'/app/' + workspaceId + '/catalog'} className="gmms-button-secondary">Manage categories</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={'/app/' + workspaceId + '/inquiries'} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to inquiries</Link>
        <div className="mt-6">
          <PageHeader
            overline="Merchandising"
            title="New inquiry"
            description="Record the buyer's requirement, quantity, target FOB and delivery date. A style is matched or created from the style number."
          />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <InquiryForm
          action={createInquiryAction.bind(null, workspaceId)}
          formName="inquiryCreate"
          workspaceId={workspaceId}
          buyers={buyers}
          categories={categories}
          members={members}
          initial={{
            currency: access.workspace.baseCurrency,
            assignedMerchandiserId: members.some((member) => member.id === session.userId) ? session.userId : members[0]?.id,
            priority: 'MEDIUM'
          }}
          submitLabel="Create inquiry"
          cancelHref={'/app/' + workspaceId + '/inquiries'}
        />
      </div>
    </div>
  );
}

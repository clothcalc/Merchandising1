import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage } from '@/lib/workflow/page-access';
import { getInquiry } from '@/lib/workflow/inquiries';
import { listBuyerOptions, listProductCategories } from '@/lib/workflow/catalog';
import { listWorkspaceMemberOptions } from '@/lib/workflow/shared';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { InquiryForm } from '@/components/workflow/inquiry-form';
import { updateInquiryAction } from '@/app/actions/workflow';

export const metadata: Metadata = { title: 'Edit inquiry' };

const EDITABLE_STATUSES = ['NEW', 'UNDER_REVIEW', 'COSTING_IN_PROGRESS', 'ON_HOLD'];

export default async function EditInquiryPage({
  params
}: {
  params: Promise<{ workspaceId: string; inquiryId: string }>;
}) {
  const { workspaceId, inquiryId } = await params;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'inquiry.update', 'module.inquiry', 'write')) {
    return (
      <AccessDenied
        workspaceId={workspaceId}
        title="You cannot edit inquiries"
        description="Your role or the workspace subscription does not allow updating inquiries."
      />
    );
  }
  let inquiry: Awaited<ReturnType<typeof getInquiry>>;
  try {
    inquiry = await getInquiry(session.userId, workspaceId, inquiryId);
  } catch {
    notFound();
  }
  const base = '/app/' + workspaceId;
  const detailPath = base + '/inquiries/' + inquiry.id;

  if (!EDITABLE_STATUSES.includes(inquiry.status)) {
    return (
      <div className="gmms-card mx-auto max-w-xl p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Inquiry locked</p>
        <h1 className="mt-3 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">This inquiry can no longer be edited</h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Inquiries under quotation or negotiation, and confirmed or rejected inquiries, keep their commercial record fixed. Continue from the inquiry page to manage quotations and orders.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href={detailPath} className="gmms-button">Open inquiry</Link>
          <Link href={base + '/inquiries'} className="gmms-button-secondary">Back to inquiries</Link>
        </div>
      </div>
    );
  }

  const [buyers, categories, members] = await Promise.all([
    listBuyerOptions(session.userId, workspaceId),
    listProductCategories(session.userId, workspaceId),
    listWorkspaceMemberOptions(workspaceId)
  ]);
  const colors = Array.isArray(inquiry.colorsJson) ? inquiry.colorsJson.join(', ') : '';

  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div>
        <Link href={detailPath} className="text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">← Back to {inquiry.reference}</Link>
        <div className="mt-6">
          <PageHeader
            overline={'Inquiry · ' + inquiry.buyer.name}
            title={'Edit ' + inquiry.reference}
            description={inquiry.styleNo + ' · changes are recorded on the inquiry timeline.'}
          />
        </div>
      </div>
      <div className="gmms-card p-6 sm:p-8">
        <InquiryForm
          action={updateInquiryAction.bind(null, workspaceId, inquiry.id)}
          formName="inquiryUpdate"
          workspaceId={workspaceId}
          inquiryId={inquiry.id}
          buyers={buyers}
          categories={categories}
          members={members}
          initial={{
            buyerId: inquiry.buyerId,
            reference: inquiry.reference,
            styleNo: inquiry.styleNo,
            categoryId: inquiry.categoryId,
            quantity: inquiry.quantity.toString(),
            targetFob: inquiry.targetFob?.toString() ?? '',
            currency: inquiry.currency,
            targetDeliveryDate: inquiry.targetDeliveryDate,
            assignedMerchandiserId: inquiry.assignedMerchandiserId,
            priority: inquiry.priority,
            quotationDeadline: inquiry.quotationDeadline,
            receivedAt: inquiry.receivedAt,
            sizeRange: inquiry.sizeRange,
            colors,
            fabricComposition: inquiry.fabricComposition,
            fabricConstruction: inquiry.fabricConstruction,
            gsm: inquiry.gsm ? inquiry.gsm.toString() : '',
            description: inquiry.description,
            sampleRequirements: inquiry.sampleRequirements,
            buyerInstructions: inquiry.buyerInstructions
          }}
          submitLabel="Save changes"
          cancelHref={detailPath}
          referenceHint="Keep the existing reference unless the buyer supplied a corrected one."
        />
      </div>
    </div>
  );
}

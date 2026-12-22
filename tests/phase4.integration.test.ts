import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { registerAccount, verifyEmail } from '../src/lib/auth/auth-service';
import { getWorkspaceAccess, requireWorkspaceAccess } from '../src/lib/auth/access';
import { disconnectPrisma, getAppPrisma, getSystemPrisma, withTenant } from '../src/lib/prisma';
import { seedAll } from '../prisma/seed-runtime';
import { getEntitlementSnapshot } from '../src/lib/subscriptions/entitlements';
import { inviteMember, acceptInvitation } from '../src/lib/team/invitations';
import { createBuyer } from '../src/lib/crm/buyers';
import { createFactory } from '../src/lib/crm/factories';
import { listProductCategories, listCostingTemplates } from '../src/lib/workflow/catalog';
import { createInquiry } from '../src/lib/workflow/inquiries';
import {
  createCostingSheet,
  updateCostingVersion,
  submitCostingVersion,
  approveCostingVersion
} from '../src/lib/workflow/costing';
import {
  createQuotation,
  submitQuotation,
  approveQuotation,
  reviseQuotation,
  acceptQuotation,
  convertQuotationToOrder
} from '../src/lib/workflow/quotations';
import {
  getOrder,
  updateOrder,
  confirmOrder,
  allocateProductionOrder
} from '../src/lib/workflow/orders';
import { uploadDocument, addDocumentVersion, listDocumentsForTarget } from '../src/lib/workflow/documents';
import { getTnaBoard, getTnaPlanForProductionOrder } from '../src/lib/workflow/tna';
import { getDashboardSummary } from '../src/lib/dashboard/service';
import {
  computeApprovalTimelineState,
  computeDeliveryReconciliation,
  computeMaterialBookingStatus,
  computeSampleTimelineState,
  computeStorageQuota,
  formatBytes,
  sampleCategoryToApprovalType,
  sampleCategoryToTnaCode,
  approvalTypeToTnaCode,
  approvalFeatureForType
} from '../src/lib/workflow/materials-calc';
import {
  createSample,
  updateSample,
  reviseSample,
  submitSample,
  cancelSample,
  getSample,
  listSamples
} from '../src/lib/workflow/samples';
import {
  createApprovalRequest,
  submitApprovalRequest,
  decideApprovalRequest,
  getApprovalRequest,
  listApprovalRequests,
  requestApprovalChanges
} from '../src/lib/workflow/approvals';
import {
  createFabricBooking,
  updateFabricBooking,
  recordFabricDelivery,
  getFabricBooking,
  listFabricBookings,
  createTrimBooking,
  recordTrimDelivery,
  getTrimBooking,
  listTrimBookings,
  createLabDip,
  updateLabDip,
  createLabDipRound,
  getLabDip,
  listLabDips,
  cancelLabDip
} from '../src/lib/workflow/materials';
import {
  getStorageUsage,
  reconcileStorageUsage
} from '../src/lib/workflow/storage';

const PASSWORD = 'CorrectHorse!1';
const MEMBER_PASSWORD = 'MemberPass!2026';
const TIME_ZONE = 'Asia/Dhaka';

const PHASE4_TABLES = [
  'approval_requests',
  'approval_submissions',
  'samples',
  'sample_revisions',
  'lab_dips',
  'lab_dip_rounds',
  'fabric_bookings',
  'fabric_deliveries',
  'trim_bookings',
  'trim_deliveries',
  'workspace_storage_usage'
];

function todayString(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date());
}

function addDays(date: string, days: number): string {
  const value = new Date(date + 'T00:00:00.000Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function futureDate(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function resetDatabase(): Promise<void> {
  await getSystemPrisma().$executeRawUnsafe(
    "DO $$ DECLARE r record; BEGIN FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE '\\_prisma%') LOOP EXECUTE 'TRUNCATE TABLE public.' || quote_ident(r.tablename) || ' RESTART IDENTITY CASCADE'; END LOOP; END $$;"
  );
  await seedAll(getSystemPrisma());
}

async function rejectsWithCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

async function registerVerified(input: {
  email: string;
  name?: string;
  accountType?: 'INDIVIDUAL' | 'COMPANY';
  mode?: 'FACTORY' | 'BUYING_HOUSE';
  companyName?: string;
}) {
  const reg = await registerAccount({
    name: input.name ?? 'Workflow Owner',
    email: input.email,
    password: PASSWORD,
    accountType: input.accountType ?? 'COMPANY',
    mode: input.mode ?? 'FACTORY',
    companyName: input.companyName,
    countryCode: 'BD',
    baseCurrency: 'USD',
    timezone: TIME_ZONE
  });
  await verifyEmail(reg.verificationToken);
  const ws = reg.companyWorkspaceId ?? reg.personalWorkspaceId;
  assert.ok(ws, 'Expected a workspace');
  return { userId: reg.userId, workspaceId: ws };
}

async function roleMap(workspaceId: string) {
  const roles = await getSystemPrisma().role.findMany({
    where: { workspaceId },
    select: { id: true, key: true, name: true }
  });
  return new Map(roles.map((role) => [role.key, role]));
}

async function acceptNewMember(invitationId: string, name: string) {
  const invitation = await getSystemPrisma().workspaceInvitation.findUnique({
    where: { id: invitationId },
    select: { email: true }
  });
  assert.ok(invitation);
  const mail = await getSystemPrisma().mailOutbox.findFirst({
    where: { toEmail: invitation.email, category: 'TEAM_INVITATION' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(mail);
  const match = mail.textBody.match(/\/invite\/([^\s]+)/);
  assert.ok(match);
  return acceptInvitation({ token: decodeURIComponent(match[1]), newAccount: { name, password: MEMBER_PASSWORD } });
}

async function inviteWithRole(ownerId: string, workspaceId: string, roleKey: string, email: string, name: string) {
  const roles = await roleMap(workspaceId);
  const role = roles.get(roleKey);
  assert.ok(role, 'Expected role ' + roleKey);
  const invite = await inviteMember(ownerId, workspaceId, { email, roleIds: [role.id] });
  const accepted = await acceptNewMember(invite.invitationId, name);
  return { userId: accepted.userId, email };
}

type Ctx = {
  userId: string;
  workspaceId: string;
  buyerId: string;
  factoryA: string;
  factoryB: string;
  categoryId: string;
  templateId: string;
};

async function setupWorkspace(mode: 'FACTORY' | 'BUYING_HOUSE', suffix: string): Promise<Ctx> {
  const owner = await registerVerified({
    email: 'owner-' + suffix + '@phase4.test',
    accountType: 'COMPANY',
    mode,
    companyName: 'Workflow ' + suffix + ' Apparel'
  });
  const { userId, workspaceId } = owner;
  const buyer = await createBuyer(userId, workspaceId, { code: 'BUY-001', name: 'Buyer ' + suffix, paymentTerms: 'LC 60 days' });
  const factoryA = await createFactory(userId, workspaceId, {
    code: 'FAC-001',
    name: 'Factory One ' + suffix,
    isOwnFactory: mode === 'FACTORY'
  });
  const factoryB = await createFactory(userId, workspaceId, { code: 'FAC-002', name: 'Factory Two ' + suffix });
  const categories = await listProductCategories(userId, workspaceId);
  assert.ok(categories.length > 0, 'Expected seeded product categories');
  const templates = await listCostingTemplates(userId, workspaceId);
  assert.ok(templates.length > 0, 'Expected seeded costing templates');
  const template =
    templates.find((item) => item.categoryId === categories[0].id) ??
    templates.find((item) => item.categoryId === null) ??
    templates[0];
  return {
    userId,
    workspaceId,
    buyerId: buyer.id,
    factoryA: factoryA.id,
    factoryB: factoryB.id,
    categoryId: template.categoryId ?? categories[0].id,
    templateId: template.id
  };
}

async function createTestInquiry(ctx: Ctx, styleNo: string) {
  return createInquiry(ctx.userId, ctx.workspaceId, {
    buyerId: ctx.buyerId,
    styleNo,
    description: 'Cotton knit T-shirt ' + styleNo,
    categoryId: ctx.categoryId,
    quantity: 1000,
    targetFob: 8.5,
    currency: 'USD',
    targetDeliveryDate: futureDate(60),
    assignedMerchandiserId: ctx.userId
  });
}

const COST_LINES = [
  { category: 'MATERIAL', label: 'Fabric', consumption: 1.2, unit: 'kg', unitCost: 3.5, isIncluded: true },
  { category: 'TRIMS', label: 'Labels', consumption: 2, unit: 'pcs', unitCost: 0.25, isIncluded: true },
  { category: 'PACKING', label: 'Polybag', consumption: 1, unit: 'pcs', unitCost: 0.1, isIncluded: false }
];

async function approvedCosting(ctx: Ctx, inquiryId: string) {
  const sheet = await createCostingSheet(ctx.userId, ctx.workspaceId, {
    inquiryId,
    templateId: ctx.templateId,
    title: 'Style costing'
  });
  await updateCostingVersion(ctx.userId, ctx.workspaceId, sheet.versionId, {
    profitMarginPercent: 10,
    serviceCharge: 0.3,
    factoryTargetPrice: 4.5,
    lines: COST_LINES
  });
  await submitCostingVersion(ctx.userId, ctx.workspaceId, sheet.versionId);
  await approveCostingVersion(ctx.userId, ctx.workspaceId, sheet.versionId);
  return { sheetId: sheet.id, versionId: sheet.versionId };
}

async function acceptedQuotation(ctx: Ctx, inquiryId: string, costingVersionId: string, unitPrice: number) {
  const created = await createQuotation(ctx.userId, ctx.workspaceId, {
    inquiryId,
    costingVersionId,
    validityDate: futureDate(20),
    incoterms: 'FOB'
  });
  await submitQuotation(ctx.userId, ctx.workspaceId, created.id);
  await approveQuotation(ctx.userId, ctx.workspaceId, created.id);
  const revised = await reviseQuotation(ctx.userId, ctx.workspaceId, created.id, {
    unitPrice,
    quantity: 1000,
    validityDate: futureDate(25),
    outcome: 'REVISED',
    negotiationNote: 'Buyer counter accepted internally'
  });
  await submitQuotation(ctx.userId, ctx.workspaceId, created.id);
  await approveQuotation(ctx.userId, ctx.workspaceId, created.id, revised.versionId);
  await acceptQuotation(ctx.userId, ctx.workspaceId, created.id, { buyerResponse: 'PO issued' });
  return { quotationId: created.id, versionId: revised.versionId };
}

async function confirmedOrder(
  ctx: Ctx,
  styleNo: string,
  options: { confirmationDate?: string; shipmentDate?: string; deliveryDate?: string } = {}
) {
  const inquiry = await createTestInquiry(ctx, styleNo);
  const costing = await approvedCosting(ctx, inquiry.id);
  const quotation = await acceptedQuotation(ctx, inquiry.id, costing.versionId, 5.5);
  const converted = await convertQuotationToOrder(ctx.userId, ctx.workspaceId, quotation.quotationId);
  if (options.shipmentDate || options.deliveryDate) {
    await updateOrder(ctx.userId, ctx.workspaceId, converted.id, {
      ...(options.shipmentDate ? { shipmentDate: options.shipmentDate } : {}),
      ...(options.deliveryDate ? { deliveryDate: options.deliveryDate } : {}),
      reason: 'Set order schedule'
    });
  }
  const confirmed = await confirmOrder(ctx.userId, ctx.workspaceId, converted.id, {
    orderConfirmationDate: options.confirmationDate ?? todayString()
  });
  const order = await getOrder(ctx.userId, ctx.workspaceId, converted.id);
  const production = order.productionOrders[0];
  return {
    inquiryId: inquiry.id,
    orderId: converted.id,
    order,
    productionOrderId: production?.id ?? null,
    confirmed
  };
}

async function setPlanFeature(
  workspaceId: string,
  featureKey: string,
  data: { enabled?: boolean; limitValue?: number | null }
) {
  const subscription = await getSystemPrisma().subscription.findFirst({ where: { workspaceId } });
  assert.ok(subscription, 'Expected a subscription');
  const feature = await getSystemPrisma().planFeature.findUnique({
    where: { planVersionId_featureKey: { planVersionId: subscription.planVersionId, featureKey } }
  });
  assert.ok(feature, 'Expected plan feature ' + featureKey);
  await getSystemPrisma().planFeature.update({
    where: { id: feature.id },
    data: {
      ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
      ...(data.limitValue !== undefined
        ? { limitValue: data.limitValue === null ? null : new Prisma.Decimal(data.limitValue) }
        : {})
    }
  });
  return feature.id;
}

beforeEach(resetDatabase);

after(async () => {
  await disconnectPrisma();
});

test('Phase 4 calculations: delivery reconciliation, sample/approval due states, mappings and storage quota', () => {
  const reconciliation = computeDeliveryReconciliation(100, [
    { receivedQuantity: 50, acceptedQuantity: 45, rejectedQuantity: 5, deliveryDate: '2026-12-20' },
    { receivedQuantity: 30, acceptedQuantity: 30, rejectedQuantity: 0, deliveryDate: '2026-12-22' }
  ]);
  assert.equal(reconciliation.requiredQuantity, 100);
  assert.equal(reconciliation.totalReceived, 80);
  assert.equal(reconciliation.totalAccepted, 75);
  assert.equal(reconciliation.totalRejected, 5);
  assert.equal(reconciliation.shortageQuantity, 25);
  assert.equal(reconciliation.deliveryCount, 2);
  assert.equal(reconciliation.progressPercent, 75);
  assert.equal(reconciliation.isFullyDelivered, false);
  assert.equal(reconciliation.hasShortage, true);
  assert.equal(reconciliation.latestDeliveryDate, '2026-12-22');

  assert.equal(computeMaterialBookingStatus('BOOKED', 100, [], { today: '2026-12-22' }), 'BOOKED');
  assert.equal(
    computeMaterialBookingStatus(
      'BOOKED',
      100,
      [{ receivedQuantity: 100, acceptedQuantity: 100, rejectedQuantity: 0 }],
      { today: '2026-12-22' }
    ),
    'DELIVERED'
  );
  assert.equal(
    computeMaterialBookingStatus(
      'BOOKED',
      100,
      [{ receivedQuantity: 40, acceptedQuantity: 40, rejectedQuantity: 0 }],
      { today: '2026-12-22', requiredInHouseDate: '2026-12-30' }
    ),
    'PARTIAL_DELIVERED'
  );
  assert.equal(
    computeMaterialBookingStatus(
      'BOOKED',
      100,
      [{ receivedQuantity: 40, acceptedQuantity: 40, rejectedQuantity: 0 }],
      { today: '2026-12-22', requiredInHouseDate: '2026-12-20' }
    ),
    'SHORT'
  );

  assert.deepEqual(computeSampleTimelineState('REQUESTED', '2026-12-20', '2026-12-22'), {
    derivedStatus: 'OVERDUE',
    overdueDays: 2,
    daysUntilDue: -2
  });
  assert.equal(computeSampleTimelineState('REQUESTED', '2026-12-22', '2026-12-22').derivedStatus, 'DUE_TODAY');
  assert.equal(computeSampleTimelineState('APPROVAL_PENDING', '2026-12-30', '2026-12-22').derivedStatus, 'UPCOMING');
  assert.equal(computeSampleTimelineState('APPROVED', '2026-12-20', '2026-12-22').derivedStatus, 'CLOSED');

  const approvalState = computeApprovalTimelineState('PENDING', '2026-12-20', '2026-12-22');
  assert.equal(approvalState.isOverdue, true);
  assert.equal(approvalState.overdueDays, 2);
  assert.equal(computeApprovalTimelineState('APPROVED', '2026-12-20', '2026-12-22').isOverdue, false);

  assert.equal(sampleCategoryToApprovalType('FIT'), 'FIT_SAMPLE');
  assert.equal(sampleCategoryToApprovalType('SIZE_SET'), 'SIZE_SET');
  assert.equal(sampleCategoryToApprovalType('PP'), 'PP_SAMPLE');
  assert.equal(sampleCategoryToApprovalType('SHIPMENT'), 'SHIPMENT_SAMPLE');
  assert.equal(sampleCategoryToTnaCode('FIT'), 'FIT_SAMPLE_APPROVAL');
  assert.equal(sampleCategoryToTnaCode('SHIPMENT'), null);
  assert.equal(approvalTypeToTnaCode('LAB_DIP'), 'LAB_DIP_APPROVAL');
  assert.equal(approvalTypeToTnaCode('FABRIC'), 'BULK_FABRIC_IN_HOUSE');
  assert.equal(approvalTypeToTnaCode('PRICE'), null);
  assert.equal(approvalFeatureForType('LAB_DIP'), 'module.materials');
  assert.equal(approvalFeatureForType('PRICE'), 'module.orders');

  const quota = computeStorageQuota(1024 * 1024, 512 * 1024, 256 * 1024);
  assert.equal(quota.unlimited, false);
  assert.equal(quota.exhausted, false);
  assert.equal(quota.remainingBytes, 512 * 1024);
  assert.equal(quota.percentUsed, 50);
  assert.match(quota.message, /remaining/);
  const exceeded = computeStorageQuota(1000, 900, 200);
  assert.equal(exceeded.exhausted, true);
  assert.match(exceeded.message, /Storage limit reached/);
  assert.match(exceeded.message, /Upgrade/);
  assert.equal(computeStorageQuota(null, 1234).unlimited, true);
  assert.match(formatBytes(1024 * 1024), /1\.00 MB/);
});

test('Samples and buyer approvals: revisions, immutable history, decisions, TNA sync and permissions', async () => {
  const ctx = await setupWorkspace('FACTORY', 'samples');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P4-SMP-100', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  // Create sample + first revision.
  const sample = await createSample(ctx.userId, ws, {
    orderId,
    productionOrderId,
    category: 'FIT',
    title: 'Fit sample - style P4',
    dueDate: addDays(today, 3),
    size: 'M',
    quantity: 2,
    sampleRoom: 'Room A',
    courier: 'DHL',
    trackingNo: 'TRK-001'
  });
  assert.match(sample.sampleNo, /^SMP-/);
  assert.equal(sample.status, 'REQUESTED');

  let detail = await getSample(ctx.userId, ws, sample.id);
  assert.equal(detail.currentRevisionNo, 1);
  assert.equal(detail.revisions.length, 1);
  assert.equal(detail.latestRevision?.status, 'REQUESTED');
  assert.equal(detail.latestRevision?.revisionNo, 1);
  assert.equal(detail.latestRevision?.dueDate?.toISOString().slice(0, 10), addDays(today, 3));
  assert.equal(detail.latestRevision?.approvalRequest, null);
  assert.equal(detail.derivedStatus, 'UPCOMING');

  const list = await listSamples(ctx.userId, ws, {});
  assert.equal(list.summary.total, 1);
  assert.equal(list.summary.upcoming, 1);
  assert.equal(list.items[0].latestRevision?.sampleId, sample.id);

  const updated = await updateSample(ctx.userId, ws, sample.id, {
    status: 'IN_DEVELOPMENT',
    completionDate: today,
    courier: 'FedEx',
    trackingNo: 'TRK-002',
    notes: 'Sample made'
  });
  const updatedChanged = updated.changedFields as string[];
  assert.ok(updatedChanged.includes('status'));
  assert.ok(updatedChanged.includes('trackingNo'));

  // Submit for buyer approval; approval request is created and T&A approval activity is synced.
  const submitted = await submitSample(ctx.userId, ws, sample.id, { deadline: addDays(today, 5) });
  assert.match(submitted.approvalRequestId ?? '', /^[0-9a-f-]{36}$/i);
  detail = await getSample(ctx.userId, ws, sample.id);
  assert.equal(detail.status, 'APPROVAL_PENDING');
  assert.equal(detail.latestRevision?.status, 'APPROVAL_PENDING');
  assert.equal(detail.latestRevision?.submissionDate?.toISOString().slice(0, 10), today);
  const firstApprovalId = detail.latestRevision?.approvalRequest?.id;
  assert.ok(firstApprovalId);
  assert.equal(detail.latestRevision?.approvalRequest?.status, 'PENDING');
  assert.equal(detail.latestRevision?.approvalRequest?.deadline?.toISOString().slice(0, 10), addDays(today, 5));
  assert.deepEqual(
    detail.latestRevision?.approvalRequest?.submissions.map((entry) => entry.action),
    ['CREATED', 'SUBMITTED']
  );

  let plan = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(plan);
  let fitActivity = plan.plan.activities.find((activity) => activity.code === 'FIT_SAMPLE_APPROVAL');
  assert.ok(fitActivity);
  assert.equal(fitActivity.buyerApprovalState, 'SUBMITTED');
  assert.match(fitActivity.delayReason ?? '', /Awaiting buyer approval/);
  const boardPending = await getTnaBoard(ctx.userId, ws, { orderId });
  const fitBoardItem = boardPending.items.find((item) => item.code === 'FIT_SAMPLE_APPROVAL');
  assert.ok(fitBoardItem);
  assert.ok(fitBoardItem.phase4Alerts.some((alert) => alert.type === 'APPROVAL' && alert.severity === 'WARNING'));
  assert.ok(boardPending.summary.phase4Alerts >= 1);
  assert.ok(boardPending.summary.approvalBlocked >= 1);

  // Approval register detail and state.
  const approvalList = await listApprovalRequests(ctx.userId, ws, {});
  assert.equal(approvalList.summary.pending, 1);
  assert.equal(approvalList.items.length, 1);
  assert.equal(approvalList.items[0].type, 'FIT_SAMPLE');
  assert.equal(approvalList.items[0].sample?.id, sample.id);
  assert.equal(approvalList.items[0].timeline.isOverdue, false);
  const approval = await getApprovalRequest(ctx.userId, ws, firstApprovalId);
  assert.equal(approval.sample?.id, sample.id);
  assert.equal(approval.sampleRevision?.revisionNo, 1);
  assert.equal(approval.submissions.length, 2);

  // Merchandiser can create/submit but cannot decide or waive.
  const merch = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch-sample@phase4.test', 'Merch User');
  await rejectsWithCode(
    decideApprovalRequest(merch.userId, ws, firstApprovalId, { status: 'APPROVED', comments: 'Not allowed' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    decideApprovalRequest(merch.userId, ws, firstApprovalId, { status: 'WAIVED' }),
    'FORBIDDEN'
  );
  assert.equal((await listApprovalRequests(merch.userId, ws, {})).summary.pending, 1);

  // Rejection requires a reason.
  await rejectsWithCode(
    decideApprovalRequest(ctx.userId, ws, firstApprovalId, { status: 'REJECTED' }),
    'VALIDATION_ERROR'
  );
  const approved = await decideApprovalRequest(ctx.userId, ws, firstApprovalId, {
    status: 'APPROVED',
    comments: 'Fit approved'
  });
  assert.equal(approved.status, 'APPROVED');

  detail = await getSample(ctx.userId, ws, sample.id);
  assert.equal(detail.status, 'APPROVED');
  assert.equal(detail.latestRevision?.status, 'APPROVED');
  assert.equal(detail.latestRevision?.buyerComments, 'Fit approved');
  const approvalDetail = await getApprovalRequest(ctx.userId, ws, firstApprovalId);
  assert.equal(approvalDetail.status, 'APPROVED');
  assert.deepEqual(
    approvalDetail.submissions.map((entry) => entry.action),
    ['CREATED', 'SUBMITTED', 'APPROVED']
  );
  assert.equal(approvalDetail.submissions[2].comments, 'Fit approved');
  await rejectsWithCode(
    decideApprovalRequest(ctx.userId, ws, firstApprovalId, { status: 'REJECTED', rejectionReason: 'Again' }),
    'APPROVAL_REQUEST_NOT_PENDING'
  );
  await rejectsWithCode(
    updateSample(ctx.userId, ws, sample.id, { title: 'Locked edit' }),
    'SAMPLE_LOCKED'
  );
  plan = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(plan);
  fitActivity = plan.plan.activities.find((activity) => activity.code === 'FIT_SAMPLE_APPROVAL');
  assert.ok(fitActivity);
  assert.equal(fitActivity.buyerApprovalState, 'APPROVED');
  assert.equal(fitActivity.status, 'COMPLETED');
  assert.equal(fitActivity.actualDateString, today);
  const boardApproved = await getTnaBoard(ctx.userId, ws, { orderId });
  assert.equal(
    boardApproved.items.find((item) => item.code === 'FIT_SAMPLE_APPROVAL')?.phase4Alerts.some((alert) => alert.type === 'APPROVAL'),
    false
  );

  // Rejected sample flow: preserve old revision, create a new revision and resubmit.
  const ppSample = await createSample(ctx.userId, ws, {
    orderId,
    productionOrderId,
    category: 'PP',
    title: 'PP sample - style P4',
    dueDate: addDays(today, 4),
    size: 'L',
    quantity: 1
  });
  const ppSubmit = await submitSample(ctx.userId, ws, ppSample.id, { deadline: addDays(today, 3) });
  const ppApprovalId = ppSubmit.approvalRequestId;
  assert.ok(ppApprovalId);
  await decideApprovalRequest(ctx.userId, ws, ppApprovalId, {
    status: 'REJECTED',
    rejectionReason: 'Neckline too low',
    comments: 'Please correct neckline'
  });
  let ppDetail = await getSample(ctx.userId, ws, ppSample.id);
  assert.equal(ppDetail.status, 'REJECTED');
  assert.equal(ppDetail.latestRevision?.status, 'REJECTED');
  assert.equal(ppDetail.latestRevision?.rejectionReason, 'Neckline too low');
  plan = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(plan);
  const ppActivity = plan.plan.activities.find((activity) => activity.code === 'PP_SAMPLE_APPROVAL');
  assert.ok(ppActivity);
  assert.equal(ppActivity.buyerApprovalState, 'REJECTED');
  assert.match(ppActivity.delayReason ?? '', /Neckline too low/);
  const boardRejected = await getTnaBoard(ctx.userId, ws, { orderId });
  const ppBoardItem = boardRejected.items.find((item) => item.code === 'PP_SAMPLE_APPROVAL');
  assert.ok(ppBoardItem);
  assert.ok(ppBoardItem.phase4Alerts.some((alert) => alert.type === 'APPROVAL' && alert.severity === 'CRITICAL'));

  await rejectsWithCode(
    reviseSample(ctx.userId, ws, ppSample.id, { revisionReason: '' }),
    'VALIDATION_ERROR'
  );
  const revision2 = await reviseSample(ctx.userId, ws, ppSample.id, {
    revisionReason: 'Neckline raised by 1cm',
    dueDate: addDays(today, 2),
    size: 'L',
    quantity: 1
  });
  assert.equal(revision2.currentRevisionNo, 2);
  assert.equal(revision2.revision.revisionNo, 2);
  assert.equal(revision2.revision.status, 'REVISION_REQUESTED');
  ppDetail = await getSample(ctx.userId, ws, ppSample.id);
  assert.equal(ppDetail.revisions.length, 2);
  assert.equal(ppDetail.revisions[0].status, 'REJECTED');
  assert.equal(ppDetail.revisions[0].rejectionReason, 'Neckline too low');
  assert.equal(ppDetail.revisions[1].status, 'REVISION_REQUESTED');
  assert.equal(ppDetail.revisions[1].revisionReason, 'Neckline raised by 1cm');
  assert.equal(ppDetail.status, 'REVISION_REQUESTED');

  await updateSample(ctx.userId, ws, ppSample.id, { status: 'RESUBMITTED', trackingNo: 'TRK-010' });
  const ppResubmitted = await submitSample(ctx.userId, ws, ppSample.id, { deadline: addDays(today, 2) });
  assert.notEqual(ppResubmitted.approvalRequestId, ppApprovalId);
  ppDetail = await getSample(ctx.userId, ws, ppSample.id);
  assert.equal(ppDetail.status, 'APPROVAL_PENDING');
  assert.equal(ppDetail.revisions[0].status, 'REJECTED');
  assert.equal(ppDetail.revisions[1].status, 'APPROVAL_PENDING');
  assert.equal(ppDetail.revisions[1].submissionDate?.toISOString().slice(0, 10), today);
  assert.equal(ppDetail.revisions[1].resubmissionDate?.toISOString().slice(0, 10), today);
  assert.ok(ppDetail.revisions[1].approvalRequest);
  assert.equal(ppDetail.revisions[1].approvalRequest?.status, 'PENDING');
  await decideApprovalRequest(ctx.userId, ws, ppResubmitted.approvalRequestId!, { status: 'APPROVED' });
  ppDetail = await getSample(ctx.userId, ws, ppSample.id);
  assert.equal(ppDetail.status, 'APPROVED');
  assert.equal(ppDetail.revisions[0].status, 'REJECTED');

  // Cancel a pending sample expires its open approval.
  const cancelTarget = await createSample(ctx.userId, ws, {
    orderId,
    productionOrderId,
    category: 'SIZE_SET',
    title: 'Size set - cancel me',
    dueDate: addDays(today, 5),
    quantity: 1
  });
  const cancelSubmit = await submitSample(ctx.userId, ws, cancelTarget.id, {});
  await cancelSample(ctx.userId, ws, cancelTarget.id, 'Style cancelled');
  const cancelled = await getSample(ctx.userId, ws, cancelTarget.id);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(cancelled.latestRevision?.status, 'CANCELLED');
  const cancelledApproval = await getApprovalRequest(ctx.userId, ws, cancelSubmit.approvalRequestId!);
  assert.equal(cancelledApproval.status, 'EXPIRED');
  assert.equal(cancelledApproval.submissions.at(-1)?.action, 'CANCELLED');
  await rejectsWithCode(
    cancelSample(ctx.userId, ws, sample.id, 'Already approved'),
    'SAMPLE_LOCKED'
  );

  // Order timeline and audit trail include sample, approval and TNA sync events.
  const order = await getOrder(ctx.userId, ws, orderId);
  const eventTypes = new Set(order.timeline.map((event) => event.eventType));
  for (const expected of [
    'SAMPLE_REQUESTED',
    'SAMPLE_UPDATED',
    'SAMPLE_SUBMITTED',
    'APPROVAL_REQUEST_CREATED',
    'APPROVAL_SUBMITTED',
    'APPROVAL_APPROVED',
    'SAMPLE_APPROVED',
    'SAMPLE_REVISED',
    'APPROVAL_REJECTED',
    'SAMPLE_REJECTED',
    'TNA_ACTIVITY_APPROVAL_SYNCED',
    'SAMPLE_CANCELLED'
  ]) {
    assert.ok(eventTypes.has(expected), 'Expected timeline event ' + expected);
  }
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.sample_created',
    'workflow.sample_updated',
    'workflow.sample_submitted',
    'workflow.approval_request_created',
    'workflow.approval_submitted',
    'workflow.approval_decided',
    'workflow.sample_status_updated',
    'workflow.sample_revised',
    'workflow.sample_cancelled',
    'workflow.tna_activity_approval_synced'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }
});

test('Materials and lab dips: rounds, partial deliveries, shortages, dashboard and TNA alerts', async () => {
  const ctx = await setupWorkspace('FACTORY', 'materials');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P4-MAT-200', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  // Fabric booking (in-house due in the future) + trim booking (already overdue).
  const fabric = await createFabricBooking(ctx.userId, ws, {
    productionOrderId,
    fabricName: 'Cotton single jersey',
    composition: '100% cotton',
    construction: 'Single jersey',
    gsm: 160,
    color: 'Navy',
    consumptionPerPiece: 0.4,
    requiredQuantity: 100,
    unit: 'm',
    bookingDate: today,
    requiredInHouseDate: addDays(today, 5),
    labDipRequired: true,
    responsibleUserId: ctx.userId
  });
  assert.match(fabric.fabricBookingNo, /^FAB-/);
  const trim = await createTrimBooking(ctx.userId, ws, {
    productionOrderId,
    trimCategory: 'LABEL',
    itemName: 'Woven main label',
    description: 'Care + brand label',
    requiredQuantity: 1000,
    unit: 'pcs',
    bookingDate: today,
    requiredInHouseDate: addDays(today, -1),
    responsibleUserId: ctx.userId
  });
  assert.match(trim.trimBookingNo, /^TRM-/);

  let fabricDetail = await getFabricBooking(ctx.userId, ws, fabric.id);
  assert.equal(fabricDetail.derivedStatus, 'PLANNED');
  assert.equal(fabricDetail.reconciliation.requiredQuantity, 100);
  assert.equal(fabricDetail.reconciliation.shortageQuantity, 100);
  const trimInitialDetail = await getTrimBooking(ctx.userId, ws, trim.id);
  assert.equal(trimInitialDetail.reconciliation.shortageQuantity, 1000);

  // Lab dip with round 1 linked to the fabric booking.
  const labDip = await createLabDip(ctx.userId, ws, {
    productionOrderId,
    fabricBookingId: fabric.id,
    colorName: 'Navy blue',
    colorCode: '19-4052 TCX',
    targetDate: addDays(today, -1),
    responsibleUserId: ctx.userId
  });
  assert.match(labDip.labDipNo, /^LDP-/);
  let labDetail = await getLabDip(ctx.userId, ws, labDip.id);
  assert.equal(labDetail.status, 'PENDING');
  assert.equal(labDetail.currentRoundNo, 0);
  assert.equal(labDetail.rounds.length, 0);

  const updatedDip = await updateLabDip(ctx.userId, ws, labDip.id, { colorCode: '19-4052 TCX (alt)' });
  assert.equal(updatedDip.colorCode, '19-4052 TCX (alt)');

  const round1 = await createLabDipRound(ctx.userId, ws, labDip.id, {
    submittedDate: addDays(today, -2),
    deadline: addDays(today, -1),
    notes: 'First strike off'
  });
  assert.equal(round1.roundNo, 1);
  assert.ok(round1.approvalRequestId);
  labDetail = await getLabDip(ctx.userId, ws, labDip.id);
  assert.equal(labDetail.status, 'SUBMITTED');
  assert.equal(labDetail.currentRoundNo, 1);
  assert.equal(labDetail.rounds.length, 1);
  assert.equal(labDetail.rounds[0].status, 'SUBMITTED');
  assert.equal(labDetail.rounds[0].approvalRequest?.status, 'PENDING');
  assert.equal(labDetail.isOverdue, true);
  assert.ok(labDetail.overdueDays >= 1);
  await rejectsWithCode(
    createLabDipRound(ctx.userId, ws, labDip.id, {}),
    'LAB_DIP_ROUND_PENDING'
  );
  const plan = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(plan);
  let labActivity = plan.plan.activities.find((activity) => activity.code === 'LAB_DIP_APPROVAL');
  assert.ok(labActivity);
  assert.equal(labActivity.buyerApprovalState, 'SUBMITTED');

  const labApproval1 = await getApprovalRequest(ctx.userId, ws, round1.approvalRequestId);
  assert.equal(labApproval1.type, 'LAB_DIP');
  assert.equal(labApproval1.labDip?.id, labDip.id);
  assert.equal(labApproval1.labDipRound?.roundNo, 1);
  const overdueApprovals = await listApprovalRequests(ctx.userId, ws, { overdueOnly: true });
  assert.ok(overdueApprovals.items.some((item) => item.id === round1.approvalRequestId));

  // Reject round 1; T&A lab dip activity is flagged and a second round can be submitted.
  await decideApprovalRequest(ctx.userId, ws, round1.approvalRequestId, {
    status: 'REJECTED',
    rejectionReason: 'Too dark',
    comments: 'Submit a lighter shade'
  });
  labDetail = await getLabDip(ctx.userId, ws, labDip.id);
  assert.equal(labDetail.status, 'REJECTED');
  assert.equal(labDetail.rounds[0].status, 'REJECTED');
  assert.equal(labDetail.rounds[0].rejectionReason, 'Too dark');
  plan.plan.activities.find((activity) => activity.code === 'LAB_DIP_APPROVAL');
  const planAfterReject = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  labActivity = planAfterReject?.plan.activities.find((activity) => activity.code === 'LAB_DIP_APPROVAL');
  assert.equal(labActivity?.buyerApprovalState, 'REJECTED');
  assert.match(labActivity?.delayReason ?? '', /Too dark/);

  const round2 = await createLabDipRound(ctx.userId, ws, labDip.id, {
    submittedDate: today,
    deadline: addDays(today, -1),
    notes: 'Lighter shade'
  });
  assert.equal(round2.roundNo, 2);
  labDetail = await getLabDip(ctx.userId, ws, labDip.id);
  assert.equal(labDetail.status, 'SUBMITTED');
  assert.equal(labDetail.currentRoundNo, 2);
  assert.equal(labDetail.rounds.length, 2);
  assert.equal(labDetail.rounds[0].status, 'REJECTED');
  assert.equal(labDetail.rounds[1].status, 'SUBMITTED');
  assert.equal(labDetail.isOverdue, true);
  const overdueLabDips = await listLabDips(ctx.userId, ws, { overdueOnly: true });
  assert.ok(overdueLabDips.items.some((item) => item.id === labDip.id && item.isOverdue));

  // Dashboard exposes lab dip overdue and material exceptions before approval.
  const access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  let dashboard = await getDashboardSummary(access!);
  assert.ok(dashboard.materials);
  assert.ok(dashboard.approvals);
  assert.ok(dashboard.materials!.labDips.pending >= 1);
  assert.ok(dashboard.materials!.labDips.overdue >= 1);
  assert.ok(dashboard.materials!.fabric.shortage >= 1);
  assert.ok(dashboard.materials!.trims.shortage >= 1);
  assert.ok(dashboard.approvals!.pending >= 1);
  assert.ok(dashboard.approvals!.overdue >= 1);
  assert.ok(dashboard.materials!.items.some((item) => item.type === 'LAB_DIP' && item.id === labDip.id));
  assert.ok(dashboard.materials!.items.some((item) => item.type === 'FABRIC' && item.id === fabric.id));
  assert.ok(dashboard.materials!.items.some((item) => item.type === 'TRIM' && item.id === trim.id));

  await decideApprovalRequest(ctx.userId, ws, round2.approvalRequestId, { status: 'APPROVED', comments: 'Shade approved' });
  labDetail = await getLabDip(ctx.userId, ws, labDip.id);
  assert.equal(labDetail.status, 'APPROVED');
  assert.equal(labDetail.rounds[1].status, 'APPROVED');
  const planApproved = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  labActivity = planApproved?.plan.activities.find((activity) => activity.code === 'LAB_DIP_APPROVAL');
  assert.equal(labActivity?.buyerApprovalState, 'APPROVED');
  assert.equal(labActivity?.status, 'COMPLETED');
  await rejectsWithCode(createLabDipRound(ctx.userId, ws, labDip.id, {}), 'LAB_DIP_APPROVED');

  // Fabric partial delivery reconciles and clears shortage only after full accepted quantity.
  await rejectsWithCode(
    recordFabricDelivery(ctx.userId, ws, fabric.id, {
      deliveryDate: today,
      receivedQuantity: 50,
      acceptedQuantity: 40,
      rejectedQuantity: 5,
      rejectedReason: 'Shade variation'
    }),
    'VALIDATION_ERROR'
  );
  await rejectsWithCode(
    recordFabricDelivery(ctx.userId, ws, fabric.id, {
      deliveryDate: today,
      receivedQuantity: 50,
      acceptedQuantity: 40,
      rejectedQuantity: 10
    }),
    'VALIDATION_ERROR'
  );
  const delivery1 = await recordFabricDelivery(ctx.userId, ws, fabric.id, {
    deliveryDate: addDays(today, -1),
    receivedQuantity: 50,
    acceptedQuantity: 40,
    rejectedQuantity: 10,
    rejectedReason: 'Shade variation',
    referenceNo: 'CH-01'
  });
  assert.equal(delivery1.status, 'PARTIAL_DELIVERED');
  assert.equal(delivery1.reconciliation.totalReceived, 50);
  assert.equal(delivery1.reconciliation.totalAccepted, 40);
  assert.equal(delivery1.reconciliation.totalRejected, 10);
  assert.equal(delivery1.reconciliation.shortageQuantity, 60);
  fabricDetail = await getFabricBooking(ctx.userId, ws, fabric.id);
  assert.equal(fabricDetail.derivedStatus, 'PARTIAL_DELIVERED');
  assert.equal(fabricDetail.inHouseDate?.toISOString().slice(0, 10), addDays(today, -1));
  assert.equal(fabricDetail.deliveries.length, 1);
  assert.equal(fabricDetail.reconciliation.shortageQuantity, 60);
  const boardFabric = await getTnaBoard(ctx.userId, ws, { orderId });
  const fabricBoardItem = boardFabric.items.find((item) => item.code === 'BULK_FABRIC_IN_HOUSE');
  assert.ok(fabricBoardItem);
  assert.ok(fabricBoardItem.phase4Alerts.some((alert) => alert.type === 'MATERIAL' && alert.sourceId === fabric.id));

  const delivery2 = await recordFabricDelivery(ctx.userId, ws, fabric.id, {
    deliveryDate: today,
    receivedQuantity: 60,
    acceptedQuantity: 60,
    rejectedQuantity: 0,
    referenceNo: 'CH-02'
  });
  assert.equal(delivery2.status, 'DELIVERED');
  assert.equal(delivery2.reconciliation.shortageQuantity, 0);
  assert.equal(delivery2.reconciliation.totalAccepted, 100);
  fabricDetail = await getFabricBooking(ctx.userId, ws, fabric.id);
  assert.equal(fabricDetail.derivedStatus, 'DELIVERED');
  assert.equal(fabricDetail.deliveries.length, 2);
  assert.equal(fabricDetail.reconciliation.totalReceived, 110);
  assert.equal(fabricDetail.reconciliation.totalAccepted, 100);
  assert.equal(fabricDetail.reconciliation.totalRejected, 10);
  const boardFabricDone = await getTnaBoard(ctx.userId, ws, { orderId });
  assert.equal(
    boardFabricDone.items
      .find((item) => item.code === 'BULK_FABRIC_IN_HOUSE')
      ?.phase4Alerts.some((alert) => alert.type === 'MATERIAL' && alert.sourceId === fabric.id),
    false
  );
  const fabricList = await listFabricBookings(ctx.userId, ws, {});
  assert.equal(fabricList.summary.delivered, 1);
  assert.equal(fabricList.summary.shortage, 0);
  const fabricShortages = await listFabricBookings(ctx.userId, ws, { shortageOnly: true });
  assert.equal(fabricShortages.items.length, 0);

  // Trim partial delivery on an overdue booking is flagged SHORT and appears on the dashboard.
  const trimDelivery1 = await recordTrimDelivery(ctx.userId, ws, trim.id, {
    deliveryDate: today,
    receivedQuantity: 500,
    acceptedQuantity: 500,
    rejectedQuantity: 0,
    referenceNo: 'TRM-01'
  });
  assert.equal(trimDelivery1.status, 'SHORT');
  assert.equal(trimDelivery1.reconciliation.shortageQuantity, 500);
  const trimPartialDetail = await getTrimBooking(ctx.userId, ws, trim.id);
  assert.equal(trimPartialDetail.derivedStatus, 'SHORT');
  assert.equal(trimPartialDetail.isOverdue, true);
  const boardTrim = await getTnaBoard(ctx.userId, ws, { orderId });
  const trimBoardItem = boardTrim.items.find((item) => item.code === 'BULK_TRIMS_IN_HOUSE');
  assert.ok(trimBoardItem);
  assert.ok(trimBoardItem.phase4Alerts.some((alert) => alert.type === 'MATERIAL' && alert.severity === 'CRITICAL'));
  const trimList = await listTrimBookings(ctx.userId, ws, {});
  assert.equal(trimList.summary.shortage, 1);
  assert.equal(trimList.summary.delayed, 1);
  assert.equal(trimList.summary.overdue, 1);

  const trimDelivery2 = await recordTrimDelivery(ctx.userId, ws, trim.id, {
    deliveryDate: today,
    receivedQuantity: 500,
    acceptedQuantity: 490,
    rejectedQuantity: 10,
    rejectedReason: 'Print misaligned',
    referenceNo: 'TRM-02'
  });
  assert.equal(trimDelivery2.reconciliation.totalAccepted, 990);
  assert.equal(trimDelivery2.reconciliation.shortageQuantity, 10);
  const trimDelivery3 = await recordTrimDelivery(ctx.userId, ws, trim.id, {
    deliveryDate: today,
    receivedQuantity: 10,
    acceptedQuantity: 10,
    rejectedQuantity: 0,
    referenceNo: 'TRM-03'
  });
  assert.equal(trimDelivery3.status, 'DELIVERED');
  assert.equal(trimDelivery3.reconciliation.shortageQuantity, 0);
  const trimDone = await getTrimBooking(ctx.userId, ws, trim.id);
  assert.equal(trimDone.derivedStatus, 'DELIVERED');
  assert.equal(trimDone.deliveries.length, 3);
  assert.equal(trimDone.reconciliation.totalReceived, 1010);
  assert.equal(trimDone.reconciliation.totalAccepted, 1000);
  assert.equal(trimDone.reconciliation.totalRejected, 10);
  const trimListDone = await listTrimBookings(ctx.userId, ws, { shortageOnly: true });
  assert.equal(trimListDone.items.length, 0);

  // A standalone order-level approval request (PRICE) with submitNow.
  const priceApproval = await createApprovalRequest(ctx.userId, ws, {
    orderId,
    productionOrderId,
    type: 'PRICE',
    title: 'Price approval - style P4',
    deadline: addDays(today, 2),
    submitNow: true
  });
  assert.equal(priceApproval.status, 'PENDING');
  const priceDetail = await getApprovalRequest(ctx.userId, ws, priceApproval.id);
  assert.equal(priceDetail.order.id, orderId);
  assert.equal(priceDetail.productionOrder?.id, productionOrderId);
  assert.equal(priceDetail.submissions.at(-1)?.action, 'SUBMITTED');
  const priceList = await listApprovalRequests(ctx.userId, ws, { type: 'PRICE' });
  assert.equal(priceList.total, 1);
  await rejectsWithCode(
    submitApprovalRequest(ctx.userId, ws, priceApproval.id, {}),
    'APPROVAL_REQUEST_NOT_SUBMITTABLE'
  );

  // Audit and timeline.
  const order = await getOrder(ctx.userId, ws, orderId);
  const timelineTypes = new Set(order.timeline.map((event) => event.eventType));
  for (const expected of [
    'FABRIC_BOOKING_CREATED',
    'TRIM_BOOKING_CREATED',
    'LAB_DIP_CREATED',
    'LAB_DIP_UPDATED',
    'LAB_DIP_ROUND_SUBMITTED',
    'LAB_DIP_REJECTED',
    'LAB_DIP_APPROVED',
    'FABRIC_DELIVERY_RECORDED',
    'TRIM_DELIVERY_RECORDED',
    'APPROVAL_REQUEST_CREATED',
    'APPROVAL_APPROVED'
  ]) {
    assert.ok(timelineTypes.has(expected), 'Expected timeline event ' + expected);
  }
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.fabric_booking_created',
    'workflow.fabric_delivery_recorded',
    'workflow.trim_booking_created',
    'workflow.trim_delivery_recorded',
    'workflow.lab_dip_created',
    'workflow.lab_dip_round_submitted',
    'workflow.lab_dip_status_updated',
    'workflow.approval_request_created',
    'workflow.approval_decided'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }
});

test('Storage, feature gates and sample coordinator seat/permission behavior', async () => {
  const ctx = await setupWorkspace('FACTORY', 'storage');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P4-STR-300', {
    confirmationDate: today,
    shipmentDate: addDays(today, 45)
  });
  assert.ok(productionOrderId);
  const sample = await createSample(ctx.userId, ws, {
    orderId,
    productionOrderId,
    category: 'PROTO',
    title: 'Proto sample for storage',
    dueDate: addDays(today, 5),
    quantity: 1
  });

  const initialUsage = await getStorageUsage(ctx.userId, ws);
  assert.equal(initialUsage.storageBytes, 0);
  assert.equal(initialUsage.documentCount, 0);
  assert.equal(initialUsage.documentVersionCount, 0);
  assert.equal(initialUsage.reconciled, true);
  assert.equal(initialUsage.quota.unlimited, true);

  // Sample photo upload and a second version update the counters and usage table.
  const photo = await uploadDocument(ctx.userId, ws, {
    targetType: 'SAMPLE',
    targetId: sample.id,
    title: 'Fit photo front',
    category: 'SAMPLE_PHOTO',
    fileName: 'fit-front.png',
    mimeType: 'image/png',
    content: Buffer.alloc(600, 1)
  });
  let usage = await getStorageUsage(ctx.userId, ws);
  assert.equal(usage.storageBytes, 600);
  assert.equal(usage.documentCount, 1);
  assert.equal(usage.documentVersionCount, 1);
  assert.equal(usage.counter.storageBytes, 600);
  assert.equal(usage.counter.documentCount, 1);
  assert.equal(usage.counter.documentVersionCount, 1);
  assert.equal(usage.reconciled, true);

  await addDocumentVersion(ctx.userId, ws, photo.id, {
    fileName: 'fit-front-v2.png',
    mimeType: 'image/png',
    content: Buffer.alloc(700, 2),
    changeNote: 'Corrected lighting'
  });
  const spec = await uploadDocument(ctx.userId, ws, {
    targetType: 'SAMPLE',
    targetId: sample.id,
    title: 'Measurement spec',
    category: 'TECH_PACK',
    fileName: 'spec.pdf',
    mimeType: 'application/pdf',
    content: Buffer.alloc(300, 3)
  });
  usage = await getStorageUsage(ctx.userId, ws);
  assert.equal(usage.storageBytes, 1600);
  assert.equal(usage.documentCount, 2);
  assert.equal(usage.documentVersionCount, 3);
  assert.equal(usage.counter.storageBytes, 1600);
  assert.equal(usage.counter.documentCount, 2);
  assert.equal(usage.counter.documentVersionCount, 3);
  assert.equal(usage.reconciled, true);
  const storedCounter = await getSystemPrisma().workspaceStorageUsage.findUniqueOrThrow({ where: { workspaceId: ws } });
  assert.equal(Number(storedCounter.storageBytes), 1600);
  assert.equal(storedCounter.documentCount, 2);
  assert.equal(storedCounter.documentVersionCount, 3);
  const reconciled = await reconcileStorageUsage(ctx.userId, ws);
  assert.equal(reconciled.storageBytes, 1600);
  assert.equal(reconciled.documentVersionCount, 3);
  assert.equal((await listDocumentsForTarget(ctx.userId, ws, 'SAMPLE', sample.id)).length, 2);

  // Storage quota is read from the plan feature (GB with 4-decimal precision) and blocks new uploads/versions without deleting existing data.
  const storageFeatureId = await setPlanFeature(ws, 'storage.gb.max', { limitValue: 0.0001 });
  await rejectsWithCode(
    uploadDocument(ctx.userId, ws, {
      targetType: 'SAMPLE',
      targetId: sample.id,
      title: 'Blocked photo',
      category: 'SAMPLE_PHOTO',
      fileName: 'blocked.png',
      mimeType: 'image/png',
      content: Buffer.alloc(106000, 4)
    }),
    'STORAGE_LIMIT_REACHED'
  );
  await assert.rejects(
    addDocumentVersion(ctx.userId, ws, spec.id, {
      fileName: 'spec-v2.pdf',
      mimeType: 'application/pdf',
      content: Buffer.alloc(106000, 5)
    }),
    (error: unknown) => {
      const appError = error as { code?: string; message?: string };
      assert.equal(appError.code, 'STORAGE_LIMIT_REACHED');
      assert.match(appError.message ?? '', /Storage limit reached/);
      assert.match(appError.message ?? '', /Upgrade/);
      assert.match(appError.message ?? '', /remaining/);
      return true;
    }
  );
  usage = await getStorageUsage(ctx.userId, ws);
  assert.equal(usage.storageBytes, 1600);
  assert.equal(usage.documentCount, 2);
  assert.equal(usage.quota.limitBytes, Math.round(0.0001 * 1024 * 1024 * 1024));
  assert.equal(usage.quota.exhausted, false);
  assert.equal(await getSystemPrisma().document.count({ where: { workspaceId: ws } }), 2);

  await setPlanFeature(ws, 'storage.gb.max', { enabled: false });
  await rejectsWithCode(
    uploadDocument(ctx.userId, ws, {
      targetType: 'SAMPLE',
      targetId: sample.id,
      title: 'Disabled storage',
      category: 'SAMPLE_PHOTO',
      fileName: 'disabled.png',
      mimeType: 'image/png',
      content: Buffer.alloc(10, 6)
    }),
    'FEATURE_NOT_ENABLED'
  );
  await setPlanFeature(ws, 'storage.gb.max', { enabled: true, limitValue: null });
  assert.ok(storageFeatureId);

  // Module gates.
  await setPlanFeature(ws, 'module.samples', { enabled: false });
  await rejectsWithCode(listSamples(ctx.userId, ws, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    createSample(ctx.userId, ws, {
      orderId,
      productionOrderId,
      category: 'FIT',
      title: 'Blocked sample'
    }),
    'FEATURE_NOT_ENABLED'
  );
  await setPlanFeature(ws, 'module.samples', { enabled: true });
  await setPlanFeature(ws, 'module.materials', { enabled: false });
  await rejectsWithCode(listLabDips(ctx.userId, ws, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    createFabricBooking(ctx.userId, ws, {
      productionOrderId,
      fabricName: 'Blocked fabric',
      requiredQuantity: 10,
      unit: 'm'
    }),
    'FEATURE_NOT_ENABLED'
  );
  await setPlanFeature(ws, 'module.materials', { enabled: true });

  // Sample coordinator consumes a seat and can manage samples/lab dips but cannot decide approvals or book fabric.
  const seatsBefore = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(seatsBefore.seats.assigned, 1);
  const coordinator = await inviteWithRole(
    ctx.userId,
    ws,
    'sample_coordinator',
    'sample-coord@phase4.test',
    'Sample Coordinator'
  );
  const seatsAfter = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(seatsAfter.seats.assigned, 2);
  const coordinatorSample = await createSample(coordinator.userId, ws, {
    orderId,
    productionOrderId,
    category: 'FIT',
    title: 'Coordinator fit sample',
    dueDate: addDays(today, 3),
    quantity: 1
  });
  const coordSubmit = await submitSample(coordinator.userId, ws, coordinatorSample.id, {
    deadline: addDays(today, 4)
  });
  assert.ok(coordSubmit.approvalRequestId);
  await rejectsWithCode(
    decideApprovalRequest(coordinator.userId, ws, coordSubmit.approvalRequestId!, { status: 'APPROVED' }),
    'FORBIDDEN'
  );
  const coordLabDip = await createLabDip(coordinator.userId, ws, {
    productionOrderId,
    colorName: 'Olive',
    targetDate: addDays(today, 4)
  });
  const coordRound = await createLabDipRound(coordinator.userId, ws, coordLabDip.id, {});
  assert.equal(coordRound.roundNo, 1);
  await rejectsWithCode(
    createFabricBooking(coordinator.userId, ws, {
      productionOrderId,
      fabricName: 'Coordinator fabric attempt',
      requiredQuantity: 10,
      unit: 'm'
    }),
    'FORBIDDEN'
  );
  assert.ok((await listFabricBookings(coordinator.userId, ws, {})).items.length >= 0);
  // Owner can still decide the coordinator's submitted sample.
  await decideApprovalRequest(ctx.userId, ws, coordSubmit.approvalRequestId!, { status: 'APPROVED' });
  assert.equal((await getSample(coordinator.userId, ws, coordinatorSample.id)).status, 'APPROVED');
});

test('Phase 4 isolation: cross-tenant denials, RLS on all tables, append-only protections and buying-house compatibility', async () => {
  const ctx = await setupWorkspace('FACTORY', 'guards4');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P4-GRD-400', {
    confirmationDate: today,
    shipmentDate: addDays(today, 50)
  });
  assert.ok(productionOrderId);
  const sample = await createSample(ctx.userId, ws, {
    orderId,
    productionOrderId,
    category: 'FIT',
    title: 'Guard sample',
    dueDate: addDays(today, 2),
    quantity: 1
  });
  const submitted = await submitSample(ctx.userId, ws, sample.id, { deadline: addDays(today, 3) });
  const approvalId = submitted.approvalRequestId!;
  await decideApprovalRequest(ctx.userId, ws, approvalId, { status: 'REJECTED', rejectionReason: 'Not right' });

  const fabric = await createFabricBooking(ctx.userId, ws, {
    productionOrderId,
    fabricName: 'Guard fabric',
    requiredQuantity: 50,
    unit: 'm',
    requiredInHouseDate: addDays(today, 5)
  });
  const fabricDelivery = await recordFabricDelivery(ctx.userId, ws, fabric.id, {
    deliveryDate: today,
    receivedQuantity: 20,
    acceptedQuantity: 20,
    rejectedQuantity: 0,
    referenceNo: 'GD-1'
  });
  const trim = await createTrimBooking(ctx.userId, ws, {
    productionOrderId,
    trimCategory: 'BUTTON',
    itemName: 'Guard button',
    requiredQuantity: 100,
    unit: 'pcs'
  });
  const trimDelivery = await recordTrimDelivery(ctx.userId, ws, trim.id, {
    deliveryDate: today,
    receivedQuantity: 40,
    acceptedQuantity: 40,
    rejectedQuantity: 0
  });
  const labDip = await createLabDip(ctx.userId, ws, {
    productionOrderId,
    fabricBookingId: fabric.id,
    colorName: 'Guard color',
    targetDate: addDays(today, 2)
  });
  const labRound = await createLabDipRound(ctx.userId, ws, labDip.id, { deadline: addDays(today, 2) });
  await uploadDocument(ctx.userId, ws, {
    targetType: 'SAMPLE',
    targetId: sample.id,
    title: 'Guard photo',
    category: 'SAMPLE_PHOTO',
    fileName: 'guard.png',
    mimeType: 'image/png',
    content: Buffer.alloc(120, 9)
  });

  // Every Phase 4 table has rows for this workspace.
  const tenantCounts = await withTenant(ws, ctx.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE4_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of PHASE4_TABLES) {
    assert.ok((tenantCounts[table] ?? 0) > 0, 'Expected at least one row in ' + table);
  }

  // Without tenant context the application role sees zero rows in every Phase 4 table.
  const app = getAppPrisma();
  for (const table of PHASE4_TABLES) {
    const rows = (await app.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
      count: number;
    }>;
    assert.equal(rows[0]?.count, 0, 'Expected RLS to hide rows from ' + table + ' without context');
  }

  // Second tenant sees none of the first tenant's Phase 4 rows and cannot address them by ID.
  const other = await registerVerified({
    email: 'other-guard@phase4.test',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Other Guard Apparel'
  });
  const otherWs = other.workspaceId;
  const otherCounts = await withTenant(otherWs, other.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE4_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of PHASE4_TABLES) {
    assert.equal(otherCounts[table], 0, 'Expected other tenant to see zero rows in ' + table);
  }
  await rejectsWithCode(getSample(other.userId, otherWs, sample.id), 'NOT_FOUND');
  await rejectsWithCode(updateSample(other.userId, otherWs, sample.id, { title: 'Cross tenant' }), 'NOT_FOUND');
  await rejectsWithCode(getApprovalRequest(other.userId, otherWs, approvalId), 'NOT_FOUND');
  await rejectsWithCode(decideApprovalRequest(other.userId, otherWs, approvalId, { status: 'APPROVED' }), 'NOT_FOUND');
  await rejectsWithCode(getFabricBooking(other.userId, otherWs, fabric.id), 'NOT_FOUND');
  await rejectsWithCode(recordFabricDelivery(other.userId, otherWs, fabric.id, { receivedQuantity: 1, acceptedQuantity: 1, rejectedQuantity: 0 }), 'NOT_FOUND');
  await rejectsWithCode(getTrimBooking(other.userId, otherWs, trim.id), 'NOT_FOUND');
  await rejectsWithCode(recordTrimDelivery(other.userId, otherWs, trim.id, { receivedQuantity: 1, acceptedQuantity: 1, rejectedQuantity: 0 }), 'NOT_FOUND');
  await rejectsWithCode(getLabDip(other.userId, otherWs, labDip.id), 'NOT_FOUND');
  await rejectsWithCode(createLabDipRound(other.userId, otherWs, labDip.id, {}), 'NOT_FOUND');
  await rejectsWithCode(
    createSample(other.userId, otherWs, { orderId, category: 'FIT', title: 'Cross tenant order' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    createFabricBooking(other.userId, otherWs, { productionOrderId, fabricName: 'Cross tenant', requiredQuantity: 1, unit: 'm' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    createApprovalRequest(other.userId, otherWs, { orderId, type: 'FIT_SAMPLE', title: 'Cross tenant approval' }),
    'NOT_FOUND'
  );
  assert.equal((await listSamples(other.userId, otherWs, {})).total, 0);
  assert.equal((await listFabricBookings(other.userId, otherWs, {})).total, 0);
  assert.equal((await listTrimBookings(other.userId, otherWs, {})).total, 0);
  assert.equal((await listLabDips(other.userId, otherWs, {})).total, 0);
  assert.equal((await listApprovalRequests(other.userId, otherWs, {})).total, 0);
  assert.equal((await getTnaBoard(other.userId, otherWs, { orderId })).items.length, 0);
  assert.equal(
    await withTenant(otherWs, other.userId, (tx) => tx.sample.findUnique({ where: { id: sample.id } })),
    null
  );

  // Append-only history/delivery protections and grants.
  const triggers = (await getSystemPrisma().$queryRawUnsafe(
    "SELECT tgname::text AS name FROM pg_trigger WHERE tgname IN ('approval_submissions_append_only', 'fabric_deliveries_append_only', 'trim_deliveries_append_only') ORDER BY tgname"
  )) as Array<{ name: string }>;
  assert.deepEqual(
    triggers.map((row) => row.name),
    ['approval_submissions_append_only', 'fabric_deliveries_append_only', 'trim_deliveries_append_only']
  );
  const privileges = (await getSystemPrisma().$queryRawUnsafe(
    "SELECT has_table_privilege('gmms_app', 'approval_submissions', 'UPDATE') AS sub_upd, has_table_privilege('gmms_app', 'approval_submissions', 'DELETE') AS sub_del, has_table_privilege('gmms_app', 'approval_submissions', 'INSERT') AS sub_ins, has_table_privilege('gmms_app', 'fabric_deliveries', 'UPDATE') AS fab_upd, has_table_privilege('gmms_app', 'fabric_deliveries', 'DELETE') AS fab_del, has_table_privilege('gmms_app', 'fabric_deliveries', 'INSERT') AS fab_ins, has_table_privilege('gmms_app', 'trim_deliveries', 'UPDATE') AS trim_upd, has_table_privilege('gmms_app', 'trim_deliveries', 'DELETE') AS trim_del, has_table_privilege('gmms_app', 'trim_deliveries', 'INSERT') AS trim_ins"
  )) as Array<Record<string, boolean>>;
  assert.deepEqual(privileges[0], {
    sub_upd: false,
    sub_del: false,
    sub_ins: true,
    fab_upd: false,
    fab_del: false,
    fab_ins: true,
    trim_upd: false,
    trim_del: false,
    trim_ins: true
  });

  const submission = await getSystemPrisma().approvalSubmission.findFirstOrThrow({
    where: { workspaceId: ws, approvalRequestId: approvalId }
  });
  const attempts: Array<{ label: string; sql: string }> = [
    {
      label: 'approval_submissions UPDATE',
      sql: "UPDATE \"approval_submissions\" SET action = 'Tampered' WHERE id = '" + submission.id + "'::uuid"
    },
    {
      label: 'approval_submissions DELETE',
      sql: "DELETE FROM \"approval_submissions\" WHERE id = '" + submission.id + "'::uuid"
    },
    {
      label: 'fabric_deliveries UPDATE',
      sql: "UPDATE \"fabric_deliveries\" SET received_quantity = 999 WHERE id = '" + fabricDelivery.id + "'::uuid"
    },
    {
      label: 'fabric_deliveries DELETE',
      sql: "DELETE FROM \"fabric_deliveries\" WHERE id = '" + fabricDelivery.id + "'::uuid"
    },
    {
      label: 'trim_deliveries UPDATE',
      sql: "UPDATE \"trim_deliveries\" SET received_quantity = 999 WHERE id = '" + trimDelivery.id + "'::uuid"
    },
    {
      label: 'trim_deliveries DELETE',
      sql: "DELETE FROM \"trim_deliveries\" WHERE id = '" + trimDelivery.id + "'::uuid"
    }
  ];
  for (const attempt of attempts) {
    await assert.rejects(
      withTenant(ws, ctx.userId, (tx) => tx.$executeRawUnsafe(attempt.sql)),
      (error: unknown) => {
        assert.match(String((error as Error).message), /permission denied|append-only|42501/i, attempt.label);
        return true;
      },
      attempt.label + ' should be denied'
    );
  }
  const originalSubmission = await getSystemPrisma().approvalSubmission.findUniqueOrThrow({ where: { id: submission.id } });
  assert.equal(originalSubmission.action, submission.action);
  const originalFabricDelivery = await getSystemPrisma().fabricDelivery.findUniqueOrThrow({ where: { id: fabricDelivery.id } });
  assert.equal(Number(originalFabricDelivery.receivedQuantity), 20);
  const originalTrimDelivery = await getSystemPrisma().trimDelivery.findUniqueOrThrow({ where: { id: trimDelivery.id } });
  assert.equal(Number(originalTrimDelivery.receivedQuantity), 40);

  // Module feature gating for a linked material approval request.
  await setPlanFeature(ws, 'module.materials', { enabled: false });
  await rejectsWithCode(getApprovalRequest(ctx.userId, ws, labRound.approvalRequestId), 'FEATURE_NOT_ENABLED');
  await setPlanFeature(ws, 'module.materials', { enabled: true });
  assert.equal((await getApprovalRequest(ctx.userId, ws, labRound.approvalRequestId)).type, 'LAB_DIP');

  // Buying-house: T&A/material/sample records attach to allocated production orders.
  const bh = await setupWorkspace('BUYING_HOUSE', 'bh-p4');
  const bhOrder = await confirmedOrder(bh, 'P4-BH-500', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.equal(bhOrder.productionOrderId, null);
  const allocation = await allocateProductionOrder(bh.userId, bh.workspaceId, bhOrder.orderId, {
    factoryId: bh.factoryA,
    quantity: 600,
    factoryPoNo: 'FPO-P4-1',
    shipmentDate: addDays(today, 45)
  });
  const bhSample = await createSample(bh.userId, bh.workspaceId, {
    orderId: bhOrder.orderId,
    productionOrderId: allocation.id,
    category: 'FIT',
    title: 'Buying-house fit sample',
    dueDate: addDays(today, 4),
    quantity: 1
  });
  const bhFabric = await createFabricBooking(bh.userId, bh.workspaceId, {
    productionOrderId: allocation.id,
    fabricName: 'BH fabric',
    requiredQuantity: 100,
    unit: 'm',
    requiredInHouseDate: addDays(today, 10)
  });
  assert.ok(bhSample.id);
  assert.ok(bhFabric.id);
  const bhSampleDetail = await getSample(bh.userId, bh.workspaceId, bhSample.id);
  assert.equal(bhSampleDetail.productionOrder?.id, allocation.id);
  const bhBooking = await getFabricBooking(bh.userId, bh.workspaceId, bhFabric.id);
  assert.equal(bhBooking.productionOrder.id, allocation.id);
  assert.equal(bhBooking.order.id, bhOrder.orderId);
  // No cross-tenant write from the buying-house workspace to the factory workspace.
  await rejectsWithCode(getSample(bh.userId, bh.workspaceId, sample.id), 'NOT_FOUND');
});

test('Approval decision permissions: waive permission, request changes and revision history', async () => {
  const ctx = await setupWorkspace('FACTORY', 'approval-perms');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P4-APR-600', {
    confirmationDate: today,
    shipmentDate: addDays(today, 45)
  });
  assert.ok(productionOrderId);
  const merchandiser = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch-approval@phase4.test', 'Merch Approval');
  const request = await createApprovalRequest(merchandiser.userId, ws, {
    orderId,
    productionOrderId,
    type: 'ARTWORK',
    title: 'Artwork approval - chest print',
    deadline: addDays(today, 2)
  });
  assert.equal(request.status, 'DRAFT_REQUEST');
  // Merchandiser can create a draft but cannot submit, decide or waive buyer approvals.
  await rejectsWithCode(
    submitApprovalRequest(merchandiser.userId, ws, request.id, { comments: 'Artwork v1 sent' }),
    'FORBIDDEN'
  );
  await submitApprovalRequest(ctx.userId, ws, request.id, { comments: 'Artwork v1 sent' });
  let detail = await getApprovalRequest(ctx.userId, ws, request.id);
  assert.equal(detail.status, 'PENDING');
  assert.deepEqual(
    detail.submissions.map((entry) => entry.action),
    ['CREATED', 'SUBMITTED']
  );
  assert.equal(detail.submissions[1].actorName, 'Workflow Owner');

  // Merchandiser lacks decide/waive; owner can return for changes.
  await rejectsWithCode(
    decideApprovalRequest(merchandiser.userId, ws, request.id, { status: 'APPROVED' }),
    'FORBIDDEN'
  );
  const returned = await requestApprovalChanges(ctx.userId, ws, request.id, { reason: 'Move logo up 2cm' });
  assert.equal(returned.status, 'REJECTED');
  detail = await getApprovalRequest(ctx.userId, ws, request.id);
  assert.equal(detail.rejectionReason, 'Move logo up 2cm');
  assert.deepEqual(
    detail.submissions.map((entry) => entry.action),
    ['CREATED', 'SUBMITTED', 'REVISION_REQUESTED']
  );

  // Resubmitting the rejected request appends history and returns to pending.
  await submitApprovalRequest(ctx.userId, ws, request.id, { deadline: addDays(today, 4), comments: 'Artwork v2' });
  detail = await getApprovalRequest(ctx.userId, ws, request.id);
  assert.equal(detail.status, 'PENDING');
  assert.deepEqual(
    detail.submissions.map((entry) => entry.action),
    ['CREATED', 'SUBMITTED', 'REVISION_REQUESTED', 'RESUBMITTED']
  );
  const waived = await decideApprovalRequest(ctx.userId, ws, request.id, { status: 'WAIVED', comments: 'Buyer waived artwork' });
  assert.equal(waived.status, 'WAIVED');
  detail = await getApprovalRequest(ctx.userId, ws, request.id);
  assert.equal(detail.status, 'WAIVED');
  assert.equal(detail.submissions.at(-1)?.action, 'WAIVED');
  const list = await listApprovalRequests(ctx.userId, ws, { status: 'WAIVED' });
  assert.equal(list.total, 1);
  assert.equal(list.summary.approved, 1);

  // Sample request changes moves the sample into revision requested.
  const sample = await createSample(ctx.userId, ws, {
    orderId,
    productionOrderId,
    category: 'FIT',
    title: 'Approval changes sample',
    dueDate: addDays(today, 2),
    quantity: 1
  });
  const sampleSubmit = await submitSample(ctx.userId, ws, sample.id, { deadline: addDays(today, 3) });
  const changesResult = await requestApprovalChanges(ctx.userId, ws, sampleSubmit.approvalRequestId!, {
    reason: 'Shorten sleeve'
  });
  assert.equal(changesResult.status, 'REJECTED');
  const sampleDetail = await getSample(ctx.userId, ws, sample.id);
  assert.equal(sampleDetail.status, 'REVISION_REQUESTED');
  assert.equal(sampleDetail.latestRevision?.status, 'REVISION_REQUESTED');
  assert.equal(sampleDetail.latestRevision?.rejectionReason, 'Shorten sleeve');

  // Lab dip cancel guard while pending and after approval.
  const labDip = await createLabDip(ctx.userId, ws, {
    productionOrderId,
    colorName: 'Sand',
    targetDate: addDays(today, 2)
  });
  const round = await createLabDipRound(ctx.userId, ws, labDip.id, {});
  await rejectsWithCode(cancelLabDip(ctx.userId, ws, labDip.id, 'No longer needed'), 'LAB_DIP_ROUND_PENDING');
  await decideApprovalRequest(ctx.userId, ws, round.approvalRequestId, { status: 'APPROVED' });
  await rejectsWithCode(cancelLabDip(ctx.userId, ws, labDip.id, 'Already approved'), 'LAB_DIP_LOCKED');
});

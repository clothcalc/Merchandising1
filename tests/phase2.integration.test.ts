import { assertMissingTenantScope, countTableRows, resetSqliteDatabase } from './helpers/test-db';
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerAccount, verifyEmail } from '../src/lib/auth/auth-service';
import { disconnectPrisma, getAppPrisma, getSystemPrisma, withTenant } from '../src/lib/prisma';
import { seedAll } from '../prisma/seed-runtime';
import { inviteMember, acceptInvitation } from '../src/lib/team/invitations';
import { createBuyer } from '../src/lib/crm/buyers';
import { createFactory } from '../src/lib/crm/factories';
import {
  listProductCategories,
  listCostingTemplates
} from '../src/lib/workflow/catalog';
import {
  createInquiry,
  getInquiry,
  transitionInquiry,
  updateInquiry,
  createRfq,
  cancelRfq
} from '../src/lib/workflow/inquiries';
import {
  createCostingSheet,
  getCostingSheet,
  updateCostingVersion,
  createCostingRevision,
  submitCostingVersion,
  approveCostingVersion,
  rejectCostingVersion,
  calculateCostingTotals
} from '../src/lib/workflow/costing';
import {
  createFactoryQuotation,
  reviseFactoryQuotation,
  compareFactoryQuotations
} from '../src/lib/workflow/factory-quotations';
import {
  createQuotation,
  getQuotation,
  submitQuotation,
  reviseQuotation,
  recordQuotationNegotiation,
  approveQuotation,
  acceptQuotation,
  rejectQuotation,
  withdrawQuotation,
  convertQuotationToOrder
} from '../src/lib/workflow/quotations';
import {
  getOrder,
  listOrders,
  updateOrder,
  setOrderBreakdowns,
  confirmOrder,
  changeOrderStatus,
  cancelOrder,
  allocateProductionOrder,
  updateProductionOrder,
  listProductionOrders,
  getOrderActiveUsage
} from '../src/lib/workflow/orders';
import {
  uploadDocument,
  addDocumentVersion,
  listDocumentsForTarget,
  getDocumentContent
} from '../src/lib/workflow/documents';
import { buildPdf, buildXlsx, pdfResponse, xlsxResponse } from '../src/lib/workflow/office';
import { requireWorkspaceAccess } from '../src/lib/auth/access';
import { Prisma } from 'gmms-prisma-sqlite';

const PASSWORD = 'CorrectHorse!1';
const MEMBER_PASSWORD = 'MemberPass!2026';

const PHASE2_TABLES = [
  'product_categories',
  'buyer_categories',
  'styles',
  'inquiries',
  'inquiry_rfqs',
  'costing_templates',
  'costing_template_lines',
  'costing_sheets',
  'costing_versions',
  'costing_lines',
  'quotations',
  'quotation_versions',
  'quotation_negotiations',
  'factory_quotations',
  'factory_quotation_versions',
  'orders',
  'order_revisions',
  'order_breakdowns',
  'production_orders',
  'documents',
  'document_versions',
  'document_links',
  'timeline_events'
];

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function futureDate(days: number): string {
  return daysFromNow(days).toISOString().slice(0, 10);
}

async function resetDatabase(): Promise<void> {
  await resetSqliteDatabase();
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
  const accountType = input.accountType ?? 'COMPANY';
  const reg = await registerAccount({
    name: input.name ?? 'Workflow Owner',
    email: input.email,
    password: PASSWORD,
    accountType,
    mode: input.mode ?? 'FACTORY',
    companyName: input.companyName,
    countryCode: 'BD',
    baseCurrency: 'USD',
    timezone: 'Asia/Dhaka'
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
    email: 'owner-' + suffix + '@phase2.test',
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

async function approvedCosting(ctx: Ctx, inquiryId: string, unitCosts?: { fabric?: number }) {
  const sheet = await createCostingSheet(ctx.userId, ctx.workspaceId, {
    inquiryId,
    templateId: ctx.templateId,
    title: 'Style costing'
  });
  const lines = COST_LINES.map((line) =>
    line.label === 'Fabric' && unitCosts?.fabric !== undefined ? { ...line, unitCost: unitCosts.fabric } : line
  );
  const updated = await updateCostingVersion(ctx.userId, ctx.workspaceId, sheet.versionId, {
    profitMarginPercent: 10,
    serviceCharge: 0.3,
    factoryTargetPrice: 4.5,
    lines
  });
  assert.equal(updated.finalFob.toString(), '5.5');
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

beforeEach(resetDatabase);

after(async () => {
  await disconnectPrisma();
});

test('factory workflow: inquiry → costing revisions → quotation → order → automatic production order', async () => {
  const ctx = await setupWorkspace('FACTORY', 'factory');
  const ws = ctx.workspaceId;

  const inquiry = await createTestInquiry(ctx, 'TS-100');
  const inquiryDetail = await getInquiry(ctx.userId, ws, inquiry.id);
  assert.equal(inquiryDetail.status, 'NEW');
  assert.equal(inquiryDetail.timeline.length, 1);

  // Selecting a template copies its lines into a draft costing version.
  const sheet = await createCostingSheet(ctx.userId, ws, { inquiryId: inquiry.id, templateId: ctx.templateId, title: null });
  const sheetDetail = await getCostingSheet(ctx.userId, ws, sheet.id);
  assert.equal(sheetDetail.versions.length, 1);
  assert.equal(sheetDetail.versions[0].status, 'DRAFT');
  assert.ok(sheetDetail.versions[0].lines.length > 0);
  await rejectsWithCode(
    updateCostingVersion(ctx.userId, ws, sheet.versionId, { profitMarginPercent: 5 }),
    'VALIDATION_ERROR'
  );

  const updated = await updateCostingVersion(ctx.userId, ws, sheet.versionId, {
    profitMarginPercent: 10,
    serviceCharge: 0.3,
    factoryTargetPrice: 4.5,
    lines: COST_LINES
  });
  // subtotal 4.2 + 0.5 = 4.7, service charge 0.3, margin 10% => 5.5
  assert.equal(updated.subtotal.toString(), '4.7');
  assert.equal(updated.finalFob.toString(), '5.5');

  const totals = calculateCostingTotals(
    [
      { amount: new Prisma.Decimal('4.2'), isIncluded: true },
      { amount: new Prisma.Decimal('0.5'), isIncluded: true },
      { amount: new Prisma.Decimal('9.9'), isIncluded: false }
    ],
    new Prisma.Decimal('10'),
    new Prisma.Decimal('0.3')
  );
  assert.equal(totals.subtotal.toString(), '4.7');
  assert.equal(totals.finalFob.toString(), '5.5');

  await submitCostingVersion(ctx.userId, ws, sheet.versionId);
  await rejectsWithCode(
    updateCostingVersion(ctx.userId, ws, sheet.versionId, { profitMarginPercent: 20 }),
    'COSTING_VERSION_LOCKED'
  );
  await approveCostingVersion(ctx.userId, ws, sheet.versionId);
  await rejectsWithCode(
    updateCostingVersion(ctx.userId, ws, sheet.versionId, { profitMarginPercent: 20 }),
    'COSTING_VERSION_LOCKED'
  );

  // Revision: v2 rejected, v3 approved and supersedes v1.
  const rev2 = await createCostingRevision(ctx.userId, ws, sheet.id);
  await updateCostingVersion(ctx.userId, ws, rev2.versionId, { profitMarginPercent: 12, lines: COST_LINES });
  await submitCostingVersion(ctx.userId, ws, rev2.versionId);
  await rejectCostingVersion(ctx.userId, ws, rev2.versionId, 'Confirm fabric rate with supplier');
  const rev3 = await createCostingRevision(ctx.userId, ws, sheet.id);
  await updateCostingVersion(ctx.userId, ws, rev3.versionId, { profitMarginPercent: 10, lines: COST_LINES });
  await submitCostingVersion(ctx.userId, ws, rev3.versionId);
  await approveCostingVersion(ctx.userId, ws, rev3.versionId);
  const finalSheet = await getCostingSheet(ctx.userId, ws, sheet.id);
  assert.equal(finalSheet.currentVersionNo, 3);
  assert.equal(finalSheet.versions.find((v) => v.versionNo === 1)?.status, 'SUPERSEDED');
  assert.equal(finalSheet.versions.find((v) => v.versionNo === 2)?.status, 'REJECTED');
  assert.equal(finalSheet.versions.find((v) => v.versionNo === 3)?.status, 'APPROVED');

  // Documents: upload, list, download, version.
  const doc = await uploadDocument(ctx.userId, ws, {
    targetType: 'INQUIRY',
    targetId: inquiry.id,
    title: 'Tech pack',
    category: 'TECH_PACK',
    fileName: 'tech-pack.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4 tech pack')
  });
  const docs = await listDocumentsForTarget(ctx.userId, ws, 'INQUIRY', inquiry.id);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].versionCount, 1);
  const downloaded = await getDocumentContent(ctx.userId, ws, doc.id);
  assert.equal(Buffer.from(downloaded.content).toString(), '%PDF-1.4 tech pack');
  const docV2 = await addDocumentVersion(ctx.userId, ws, doc.id, {
    fileName: 'tech-pack-v2.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4 tech pack v2'),
    changeNote: 'Updated measurement chart'
  });
  assert.equal(docV2.versionNo, 2);
  const docsAfter = await listDocumentsForTarget(ctx.userId, ws, 'INQUIRY', inquiry.id);
  assert.equal(docsAfter[0].versionCount, 2);
  assert.equal(docsAfter[0].latestVersion?.fileName, 'tech-pack-v2.pdf');
  assert.equal(Buffer.from((await getDocumentContent(ctx.userId, ws, doc.id)).content).toString(), '%PDF-1.4 tech pack v2');
  assert.equal(
    Buffer.from((await getDocumentContent(ctx.userId, ws, doc.id, 1)).content).toString(),
    '%PDF-1.4 tech pack'
  );

  // Quotations: one per inquiry, versioned changes.
  const q = await createQuotation(ctx.userId, ws, {
    inquiryId: inquiry.id,
    costingVersionId: rev3.versionId,
    validityDate: futureDate(20),
    incoterms: 'FOB'
  });
  await rejectsWithCode(
    createQuotation(ctx.userId, ws, {
      inquiryId: inquiry.id,
      costingVersionId: rev3.versionId,
      validityDate: futureDate(20)
    }),
    'QUOTATION_EXISTS_FOR_INQUIRY'
  );
  await rejectsWithCode(acceptQuotation(ctx.userId, ws, q.id), 'INVALID_STATUS_TRANSITION');
  await submitQuotation(ctx.userId, ws, q.id);
  await recordQuotationNegotiation(ctx.userId, ws, q.id, {
    buyerTargetPrice: 5.1,
    quotedPrice: 5.5,
    proposedPrice: 5.25,
    stage: 'COUNTER_OFFER',
    outcome: 'OPEN',
    notes: 'Buyer asked for a lower FOB'
  });
  const revised = await reviseQuotation(ctx.userId, ws, q.id, {
    unitPrice: 5.25,
    quantity: 1000,
    validityDate: futureDate(25),
    outcome: 'REVISED',
    negotiationNote: 'Revised to 5.25'
  });
  await submitQuotation(ctx.userId, ws, q.id);
  await approveQuotation(ctx.userId, ws, q.id, revised.versionId);
  await acceptQuotation(ctx.userId, ws, q.id, { buyerResponse: 'PO 555' });
  const qDetail = await getQuotation(ctx.userId, ws, q.id);
  assert.equal(qDetail.currentVersionNo, 2);
  assert.equal(qDetail.versions.find((v) => v.versionNo === 1)?.status, 'SUPERSEDED');
  assert.equal(qDetail.versions.find((v) => v.versionNo === 2)?.status, 'ACCEPTED');
  assert.equal(qDetail.negotiations.length, 2);
  assert.ok(qDetail.negotiations.some((entry) => entry.stage === 'COUNTER_OFFER'));
  assert.equal((await getInquiry(ctx.userId, ws, inquiry.id)).status, 'CONFIRMED');

  // Conversion is idempotent and creates a draft order.
  const converted = await convertQuotationToOrder(ctx.userId, ws, q.id);
  assert.equal(converted.created, true);
  const convertedAgain = await convertQuotationToOrder(ctx.userId, ws, q.id);
  assert.equal(convertedAgain.created, false);
  assert.equal(convertedAgain.id, converted.id);
  const orderId = converted.id;
  let order = await getOrder(ctx.userId, ws, orderId);
  assert.equal(order.status, 'DRAFT');
  assert.equal(order.quantity.toString(), '1000');
  assert.equal(order.unitPrice?.toString(), '5.25');
  assert.equal(order.orderValue?.toString(), '5250');

  // Confirmation creates the production order automatically in factory mode.
  const confirmed = await confirmOrder(ctx.userId, ws, orderId, { orderConfirmationDate: futureDate(0) });
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.ok(confirmed.productionOrderId);
  assert.ok(confirmed.productionOrderNo);
  order = await getOrder(ctx.userId, ws, orderId);
  assert.equal(order.productionOrders.length, 1);
  assert.equal(order.productionOrders[0].factoryId, ctx.factoryA);

  // Order revisions and breakdowns are recorded with revisions and timeline.
  const revisedOrder = await updateOrder(ctx.userId, ws, orderId, {
    buyerPoNo: 'PO-555',
    reason: 'Record buyer PO'
  });
  assert.deepEqual(revisedOrder.changedFields, ['buyerPoNo']);
  const afterOrderRevision = await getOrder(ctx.userId, ws, orderId);
  assert.equal(afterOrderRevision.buyerPoNo, 'PO-555');
  assert.equal(afterOrderRevision.styleNo, 'TS-100');
  assert.equal(afterOrderRevision.description, 'Cotton knit T-shirt TS-100');
  assert.equal(afterOrderRevision.revisions.length, 1);
  await rejectsWithCode(
    setOrderBreakdowns(ctx.userId, ws, orderId, {
      rows: [
        { color: 'Red', size: 'M', quantity: 400 },
        { color: 'Blue', size: 'L', quantity: 400 }
      ]
    }),
    'BREAKDOWN_QUANTITY_MISMATCH'
  );
  const breakdown = await setOrderBreakdowns(ctx.userId, ws, orderId, {
    rows: [
      { color: 'Red', size: 'M', quantity: 400 },
      { color: 'Blue', size: 'L', quantity: 600 }
    ]
  });
  assert.equal(breakdown.totalQuantity, '1000');

  await changeOrderStatus(ctx.userId, ws, orderId, { status: 'IN_PRODUCTION', note: 'Cutting started' });
  await rejectsWithCode(
    changeOrderStatus(ctx.userId, ws, orderId, { status: 'SHIPPED' }),
    'INVALID_STATUS_TRANSITION'
  );

  const usage = await getOrderActiveUsage(ctx.userId, ws);
  assert.equal(usage.active, 1);
  assert.equal(usage.limit, null);

  const orderList = await listOrders(ctx.userId, ws, { search: converted.orderNo });
  assert.equal(orderList.total, 1);
  const productionOrders = await listProductionOrders(ctx.userId, ws, orderId);
  assert.equal(productionOrders.length, 1);
  assert.equal(productionOrders[0].orderId, orderId);

  // Timeline and audit history exist for each stage.
  const orderDetail = await getOrder(ctx.userId, ws, orderId);
  const events = new Set(orderDetail.timeline.map((event) => event.eventType));
  for (const expected of ['ORDER_CREATED', 'ORDER_CONFIRMED', 'PRODUCTION_ORDER_CREATED', 'ORDER_REVISED']) {
    assert.ok(events.has(expected), 'Expected timeline event ' + expected);
  }
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map((row) => row.action)
  );
  for (const action of [
    'workflow.inquiry_created',
    'workflow.costing_sheet_created',
    'workflow.quotation_accepted',
    'workflow.order_confirmed',
    'workflow.production_order_created'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }
});

test('buying-house workflow: RFQ, factory quotation comparison, allocation and lifecycle guards', async () => {
  const ctx = await setupWorkspace('BUYING_HOUSE', 'buying');
  const ws = ctx.workspaceId;
  const inquiry = await createTestInquiry(ctx, 'BH-200');

  // RFQs to two factories; duplicate open RFQ denied; RFQ cannot be cancelled after a quote.
  const rfqA = await createRfq(ctx.userId, ws, inquiry.id, { factoryId: ctx.factoryA, dueAt: futureDate(10) });
  const rfqB = await createRfq(ctx.userId, ws, inquiry.id, { factoryId: ctx.factoryB, dueAt: futureDate(10) });
  await rejectsWithCode(createRfq(ctx.userId, ws, inquiry.id, { factoryId: ctx.factoryA }), 'RFQ_ALREADY_OPEN');

  const fqA = await createFactoryQuotation(ctx.userId, ws, {
    inquiryId: inquiry.id,
    rfqId: rfqA.id,
    factoryId: ctx.factoryA,
    fobPrice: 4.8,
    leadTimeDays: 35,
    moq: 500
  });
  const fqB = await createFactoryQuotation(ctx.userId, ws, {
    inquiryId: inquiry.id,
    rfqId: rfqB.id,
    factoryId: ctx.factoryB,
    fobPrice: 4.4,
    leadTimeDays: 45,
    moq: 500
  });
  const fqARev = await reviseFactoryQuotation(ctx.userId, ws, fqA.id, {
    fobPrice: 4.6,
    leadTimeDays: 30,
    moq: 500
  });
  await rejectsWithCode(cancelRfq(ctx.userId, ws, rfqA.id), 'RFQ_ALREADY_QUOTED');
  // RFQ with no quote can be cancelled; closed RFQ cannot receive a quote.
  const unavailable = await createFactory(userIdOf(ctx), ws, { code: 'FAC-009', name: 'Factory Nine' });
  const rfqC = await createRfq(ctx.userId, ws, inquiry.id, { factoryId: unavailable.id });
  await cancelRfq(ctx.userId, ws, rfqC.id);
  await rejectsWithCode(
    createFactoryQuotation(ctx.userId, ws, { inquiryId: inquiry.id, rfqId: rfqC.id, factoryId: unavailable.id, fobPrice: 4.9 }),
    'RFQ_CANCELLED'
  );

  const comparison = await compareFactoryQuotations(ctx.userId, ws, inquiry.id);
  assert.equal(comparison.entries.length, 2);
  const entryA = comparison.entries.find((entry) => entry.factory.id === ctx.factoryA);
  const entryB = comparison.entries.find((entry) => entry.factory.id === ctx.factoryB);
  assert.ok(entryA && entryB);
  assert.equal(entryA.versionId, fqARev.versionId);
  assert.equal(entryB.versionId, fqB.versionId);
  assert.equal(entryB.isLowestPrice, true);
  assert.equal(entryA.isFastest, true);
  assert.equal(entryA.fobPrice.toString(), '4.6');
  assert.equal(comparison.lowestFob?.toString(), '4.4');
  assert.equal(comparison.shortestLeadTimeDays, 30);

  const costing = await approvedCosting(ctx, inquiry.id);
  const accepted = await acceptedQuotation(ctx, inquiry.id, costing.versionId, 5.1);
  const converted = await convertQuotationToOrder(ctx.userId, ws, accepted.quotationId);
  const orderId = converted.id;

  // Allocation before confirmation is rejected.
  await rejectsWithCode(
    allocateProductionOrder(ctx.userId, ws, orderId, { factoryId: ctx.factoryA, quantity: 600 }),
    'ORDER_NOT_CONFIRMED'
  );
  const confirmed = await confirmOrder(ctx.userId, ws, orderId);
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.equal(confirmed.productionOrderId, null);
  assert.ok(!confirmed.productionOrderNo);

  // Allocation: full quantity across two factories, then over-allocation guard.
  const allocA = await allocateProductionOrder(ctx.userId, ws, orderId, {
    factoryId: ctx.factoryA,
    quantity: 600,
    sourceFactoryQuotationVersionId: fqARev.versionId,
    deliveryDate: futureDate(40)
  });
  assert.ok(allocA.productionOrderNo.startsWith('PRD-'));
  assert.ok(allocA.factoryPoNo && allocA.factoryPoNo.startsWith('FPO-'));
  await rejectsWithCode(
    allocateProductionOrder(ctx.userId, ws, orderId, { factoryId: ctx.factoryA, quantity: 500 }),
    'ALLOCATION_EXCEEDS_ORDER'
  );
  await rejectsWithCode(
    allocateProductionOrder(ctx.userId, ws, orderId, {
      factoryId: ctx.factoryB,
      quantity: 400,
      sourceFactoryQuotationVersionId: fqARev.versionId
    }),
    'VALIDATION_ERROR'
  );
  const allocB = await allocateProductionOrder(ctx.userId, ws, orderId, {
    factoryId: ctx.factoryB,
    quantity: 400,
    factoryPoNo: 'FP-200-B',
    sourceFactoryQuotationVersionId: entryB.versionId
  });
  assert.equal(allocB.factoryPoNo, 'FP-200-B');
  await rejectsWithCode(
    allocateProductionOrder(ctx.userId, ws, orderId, { factoryId: ctx.factoryA, quantity: 1 }),
    'ALLOCATION_EXCEEDS_ORDER'
  );

  const updatedProd = await updateProductionOrder(ctx.userId, ws, allocA.id, {
    factoryPoNo: 'FP-200-A',
    factoryStyleNo: 'TS-200-F',
    deliveryDate: futureDate(42)
  });
  assert.equal(updatedProd.factoryPoNo, 'FP-200-A');
  assert.equal(updatedProd.factoryStyleNo, 'TS-200-F');
  assert.equal(updatedProd.deliveryDate?.toISOString().slice(0, 10), futureDate(42));
  // A later status-only update must not wipe the factory PO, style or delivery date.
  const progressedProd = await updateProductionOrder(ctx.userId, ws, allocA.id, { status: 'IN_PROGRESS' });
  assert.equal(progressedProd.status, 'IN_PROGRESS');
  assert.equal(progressedProd.factoryPoNo, 'FP-200-A');
  assert.equal(progressedProd.factoryStyleNo, 'TS-200-F');
  assert.equal(progressedProd.deliveryDate?.toISOString().slice(0, 10), futureDate(42));
  await rejectsWithCode(
    updateProductionOrder(ctx.userId, ws, allocA.id, { status: 'PLANNED' }),
    'INVALID_STATUS_TRANSITION'
  );
  const orderAfter = await getOrder(ctx.userId, ws, orderId);
  assert.equal(orderAfter.productionOrders.length, 2);
  assert.equal(orderAfter.productionOrders.reduce((sum, row) => sum + Number(row.quantity.toString()), 0), 1000);

  // Cancel a confirmed order; closed orders reject further changes.
  const cancelled = await cancelOrder(ctx.userId, ws, orderId, { reason: 'Buyer cancelled programme' });
  assert.equal(cancelled.status, 'CANCELLED');
  await rejectsWithCode(
    updateOrder(ctx.userId, ws, orderId, { buyerPoNo: 'NOPE' }),
    'ORDER_CLOSED'
  );
  await rejectsWithCode(
    allocateProductionOrder(ctx.userId, ws, orderId, { factoryId: ctx.factoryA, quantity: 1 }),
    'ORDER_CLOSED'
  );
});

function userIdOf(ctx: Ctx): string {
  return ctx.userId;
}

test('quotation lifecycle guards: rejected, withdrawn, expired and unapproved transitions', async () => {
  const ctx = await setupWorkspace('FACTORY', 'guards');
  const ws = ctx.workspaceId;
  const inquiry = await createTestInquiry(ctx, 'GD-300');
  const costing = await approvedCosting(ctx, inquiry.id);

  const q = await createQuotation(ctx.userId, ws, {
    inquiryId: inquiry.id,
    costingVersionId: costing.versionId,
    validityDate: futureDate(10)
  });
  // Withdraw a draft, then revise it back into a fresh draft version.
  await withdrawQuotation(ctx.userId, ws, q.id);
  const afterWithdraw = await getQuotation(ctx.userId, ws, q.id);
  assert.equal(afterWithdraw.versions[0].status, 'WITHDRAWN');
  assert.equal(afterWithdraw.inquiry.status, 'ON_HOLD');
  await rejectsWithCode(submitQuotation(ctx.userId, ws, q.id), 'INVALID_STATUS_TRANSITION');
  await transitionInquiry(ctx.userId, ws, inquiry.id, { status: 'COSTING_IN_PROGRESS', note: 'Resume costing' });

  const v2 = await reviseQuotation(ctx.userId, ws, q.id, { unitPrice: 5.4, validityDate: futureDate(10) });
  await submitQuotation(ctx.userId, ws, q.id);
  // Acceptance requires internal approval.
  await rejectsWithCode(acceptQuotation(ctx.userId, ws, q.id), 'QUOTATION_NOT_APPROVED');
  // Expired validity blocks acceptance.
  await getSystemPrisma().quotationVersion.update({
    where: { id: v2.versionId },
    data: { validityDate: daysFromNow(-2) }
  });
  await approveQuotation(ctx.userId, ws, q.id);
  await rejectsWithCode(acceptQuotation(ctx.userId, ws, q.id), 'QUOTATION_EXPIRED');
  // Revision back to a valid date and reject from the buyer.
  const v3 = await reviseQuotation(ctx.userId, ws, q.id, { unitPrice: 5.3, validityDate: futureDate(10) });
  await submitQuotation(ctx.userId, ws, q.id);
  await rejectQuotation(ctx.userId, ws, q.id, { reason: 'Buyer chose another supplier' });
  const final = await getQuotation(ctx.userId, ws, q.id);
  assert.equal(final.currentVersionNo, 3);
  assert.equal(final.versions.find((v) => v.id === v3.versionId)?.status, 'REJECTED');
  await rejectsWithCode(convertQuotationToOrder(ctx.userId, ws, q.id), 'QUOTATION_NOT_ACCEPTED');
});

test('Phase 2 guards: permissions, feature flags, active-order quota, mode restriction and RLS isolation', async () => {
  const ctx = await setupWorkspace('FACTORY', 'guards2');
  const ws = ctx.workspaceId;
  const inquiry = await createTestInquiry(ctx, 'GR-400');

  // Viewer role cannot create workflow records.
  const roles = await roleMap(ws);
  const viewerRole = roles.get('viewer');
  assert.ok(viewerRole);
  const invite = await inviteMember(ctx.userId, ws, { email: 'viewer@phase2.test', roleIds: [viewerRole.id] });
  const viewer = await acceptNewMember(invite.invitationId, 'Viewer User');
  assert.ok(viewer.userId);
  await rejectsWithCode(
    createInquiry(viewer.userId, ws, {
      buyerId: ctx.buyerId,
      styleNo: 'NO-PERM',
      description: 'Should fail',
      categoryId: ctx.categoryId,
      quantity: 10,
      targetFob: 5,
      currency: 'USD',
      targetDeliveryDate: futureDate(30),
      assignedMerchandiserId: viewer.userId
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    createCostingSheet(viewer.userId, ws, { inquiryId: inquiry.id, templateId: ctx.templateId, title: null }),
    'FORBIDDEN'
  );
  // Viewer can read the inquiry list through the read permission.
  const viewerInquiry = await getInquiry(viewer.userId, ws, inquiry.id);
  assert.equal(viewerInquiry.id, inquiry.id);
  // Viewer cannot export or upload documents; the owner can.
  await rejectsWithCode(
    requireWorkspaceAccess(viewer.userId, ws, { permission: 'inquiry.export', feature: 'module.inquiry', mode: 'read' }),
    'FORBIDDEN'
  );
  await requireWorkspaceAccess(ctx.userId, ws, { permission: 'inquiry.export', feature: 'module.inquiry', mode: 'read' });
  const guardDoc = await uploadDocument(ctx.userId, ws, {
    targetType: 'INQUIRY',
    targetId: inquiry.id,
    title: 'Guard tech pack',
    category: 'TECH_PACK',
    fileName: 'guard.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4 guard')
  });
  await rejectsWithCode(
    addDocumentVersion(viewer.userId, ws, guardDoc.id, {
      fileName: 'guard-v2.pdf',
      mimeType: 'application/pdf',
      content: Buffer.from('%PDF-1.4 guard v2')
    }),
    'FORBIDDEN'
  );

  // Buying-house-only actions are denied in a factory workspace.
  await rejectsWithCode(createRfq(ctx.userId, ws, inquiry.id, { factoryId: ctx.factoryA }), 'MODE_NOT_ALLOWED');
  await rejectsWithCode(
    createFactoryQuotation(ctx.userId, ws, {
      inquiryId: inquiry.id,
      factoryId: ctx.factoryA,
      fobPrice: 4.5
    }),
    'MODE_NOT_ALLOWED'
  );

  // Subscription feature enforcement: disable costing module, then re-enable.
  const subscription = await getSystemPrisma().subscription.findFirst({ where: { workspaceId: ws } });
  assert.ok(subscription);
  const costingFeature = await getSystemPrisma().planFeature.findUnique({
    where: { planVersionId_featureKey: { planVersionId: subscription.planVersionId, featureKey: 'module.costing' } }
  });
  assert.ok(costingFeature);
  await getSystemPrisma().planFeature.update({ where: { id: costingFeature.id }, data: { enabled: false } });
  await rejectsWithCode(
    createCostingSheet(ctx.userId, ws, { inquiryId: inquiry.id, templateId: ctx.templateId, title: null }),
    'FEATURE_NOT_ENABLED'
  );
  await getSystemPrisma().planFeature.update({ where: { id: costingFeature.id }, data: { enabled: true } });

  // Active-order quota from DB plan feature: allow 1 active order.
  const quota = await getSystemPrisma().planFeature.findUnique({
    where: { planVersionId_featureKey: { planVersionId: subscription.planVersionId, featureKey: 'orders.active.max' } }
  });
  assert.ok(quota);
  await getSystemPrisma().planFeature.update({ where: { id: quota.id }, data: { limitValue: new Prisma.Decimal(1) } });

  const firstCosting = await approvedCosting(ctx, inquiry.id);
  const firstQuotation = await acceptedQuotation(ctx, inquiry.id, firstCosting.versionId, 5.5);
  const firstOrder = await convertQuotationToOrder(ctx.userId, ws, firstQuotation.quotationId);
  const firstConfirmed = await confirmOrder(ctx.userId, ws, firstOrder.id);
  assert.equal(firstConfirmed.status, 'CONFIRMED');
  assert.equal((await getOrderActiveUsage(ctx.userId, ws)).limit, 1);

  const inquiry2 = await createTestInquiry(ctx, 'GR-401');
  const secondCosting = await approvedCosting(ctx, inquiry2.id);
  const secondQuotation = await acceptedQuotation(ctx, inquiry2.id, secondCosting.versionId, 5.6);
  const secondOrder = await convertQuotationToOrder(ctx.userId, ws, secondQuotation.quotationId);
  // Draft order conversion is allowed; confirmation is blocked by the active-order limit.
  await rejectsWithCode(confirmOrder(ctx.userId, ws, secondOrder.id), 'ACTIVE_ORDER_LIMIT_REACHED');
  await cancelOrder(ctx.userId, ws, firstOrder.id, { reason: 'Release capacity' });
  const secondConfirmed = await confirmOrder(ctx.userId, ws, secondOrder.id);
  assert.equal(secondConfirmed.status, 'CONFIRMED');
  await getSystemPrisma().planFeature.update({ where: { id: quota.id }, data: { limitValue: null } });

  // Tenant isolation: a second workspace cannot read or mutate records by ID.
  const other = await registerVerified({
    email: 'owner-other@phase2.test',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Other Apparel'
  });
  const otherWs = other.workspaceId;
  await rejectsWithCode(getInquiry(other.userId, otherWs, inquiry.id), 'NOT_FOUND');
  await rejectsWithCode(getInquiry(other.userId, ws, inquiry.id), 'NOT_FOUND');
  await rejectsWithCode(getCostingSheet(other.userId, otherWs, firstCosting.sheetId), 'NOT_FOUND');
  await rejectsWithCode(getQuotation(other.userId, otherWs, firstQuotation.quotationId), 'NOT_FOUND');
  await rejectsWithCode(getOrder(other.userId, otherWs, firstOrder.id), 'NOT_FOUND');
  await rejectsWithCode(
    updateCostingVersion(other.userId, otherWs, firstCosting.versionId, { profitMarginPercent: 5 }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    confirmOrder(other.userId, otherWs, secondOrder.id),
    'NOT_FOUND'
  );
  assert.equal((await listOrders(other.userId, otherWs)).total, 0);
  const viaWrongTenant = await withTenant(otherWs, other.userId, (tx) => tx.inquiry.findUnique({ where: { id: inquiry.id } }));
  assert.equal(viaWrongTenant, null);

  // Tenant isolation: without a tenant scope the app client refuses every Phase 2 tenant model.
  const app = getAppPrisma();
  for (const table of PHASE2_TABLES) {
    await assertMissingTenantScope(app, table);
  }
  // With a tenant context, the owning workspace can count its rows and the other workspace sees zero.
  const ownerCounts = await withTenant(ws, ctx.userId, (tx) => countTableRows(tx, 'inquiries'));
  assert.equal(ownerCounts, 2);
  const otherCounts = await withTenant(otherWs, other.userId, (tx) => countTableRows(tx, 'inquiries'));
  assert.equal(otherCounts, 0);
});

test('inquiry edit updates details with an audit event and respects lock rules', async () => {
  const ctx = await setupWorkspace('FACTORY', 'inquiry-edit');
  const ws = ctx.workspaceId;
  const inquiry = await createTestInquiry(ctx, 'ED-100');
  const before = await getInquiry(ctx.userId, ws, inquiry.id);
  assert.equal(before.status, 'NEW');
  assert.equal(before.quantity.toString(), '1000');

  const newDelivery = futureDate(75);
  await updateInquiry(ctx.userId, ws, inquiry.id, {
    reference: null,
    buyerId: ctx.buyerId,
    styleNo: 'ED-100',
    description: 'Edited cotton knit T-shirt',
    categoryId: ctx.categoryId,
    quantity: 2500,
    targetFob: 9.75,
    currency: 'EUR',
    targetDeliveryDate: newDelivery,
    assignedMerchandiserId: ctx.userId,
    priority: 'HIGH',
    colors: 'Black, White',
    sizeRange: 'S–XXL'
  });
  const after = await getInquiry(ctx.userId, ws, inquiry.id);
  assert.equal(after.quantity.toString(), '2500');
  assert.equal(after.targetFob?.toString(), '9.75');
  assert.equal(after.currency, 'EUR');
  assert.equal(after.priority, 'HIGH');
  assert.equal(after.styleNo, 'ED-100');
  assert.equal(after.reference, before.reference);
  assert.equal(after.description, 'Edited cotton knit T-shirt');
  assert.deepEqual(after.colorsJson, ['Black', 'White']);
  assert.equal(after.targetDeliveryDate?.toISOString().slice(0, 10), newDelivery);
  assert.ok(after.timeline.some((event) => event.eventType === 'INQUIRY_UPDATED'));

  // Closed inquiries keep their commercial record fixed.
  await getSystemPrisma().inquiry.update({ where: { id: inquiry.id }, data: { status: 'CONFIRMED' } });
  await rejectsWithCode(
    updateInquiry(ctx.userId, ws, inquiry.id, {
      reference: null,
      buyerId: ctx.buyerId,
      styleNo: 'ED-100',
      description: 'Should fail once confirmed',
      categoryId: ctx.categoryId,
      quantity: 2600,
      targetFob: 9.75,
      currency: 'EUR',
      targetDeliveryDate: newDelivery,
      assignedMerchandiserId: ctx.userId,
      priority: 'HIGH'
    }),
    'INQUIRY_LOCKED'
  );
});

test('exports: XLSX and PDF builders produce valid downloadable files', async () => {
  const rows = [
    ['Reference', 'Buyer', 'Quantity', 'Target FOB'],
    ['INQ-2026-0001', 'Acme & Sons <EU>', 1000, 8.5]
  ];
  const xlsx = buildXlsx(rows, 'Inquiries');
  assert.equal(xlsx[0], 0x50);
  assert.equal(xlsx[1], 0x4b);
  const xlsxRaw = Buffer.from(xlsx).toString('latin1');
  assert.ok(xlsxRaw.includes('xl/worksheets/sheet1.xml'));
  assert.ok(xlsxRaw.includes('INQ-2026-0001'));
  assert.ok(xlsxRaw.includes('Acme &amp; Sons &lt;EU&gt;'));
  const xlsxRes = xlsxResponse('gmms-inquiries.xlsx', rows, 'Inquiries');
  assert.equal(xlsxRes.status, 200);
  assert.equal(
    xlsxRes.headers.get('content-type'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.match(xlsxRes.headers.get('content-disposition') ?? '', /gmms-inquiries\.xlsx/);
  assert.ok((await xlsxRes.arrayBuffer()).byteLength > 100);

  const pdf = buildPdf('Quotation QTN-2026-0001', ['Reference: QTN-2026-0001', 'Unit price: 5.25 USD']);
  const pdfRaw = Buffer.from(pdf).toString('latin1');
  assert.ok(pdfRaw.startsWith('%PDF-1.4'));
  assert.ok(pdfRaw.includes('QTN-2026-0001'));
  assert.ok(pdfRaw.includes('Unit price: 5.25 USD'));
  assert.ok(pdfRaw.trimEnd().endsWith('%%EOF'));
  const pdfRes = pdfResponse('gmms-quotation.pdf', 'Quotation QTN-2026-0001', ['Unit price: 5.25 USD']);
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  assert.match(pdfRes.headers.get('content-disposition') ?? '', /gmms-quotation\.pdf/);
  assert.ok((await pdfRes.arrayBuffer()).byteLength > 100);
});

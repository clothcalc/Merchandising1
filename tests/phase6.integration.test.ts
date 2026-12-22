import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma, type ShipmentStatus } from '@prisma/client';
import { registerAccount, verifyEmail } from '../src/lib/auth/auth-service';
import { getWorkspaceAccess } from '../src/lib/auth/access';
import { disconnectPrisma, getAppPrisma, getSystemPrisma, withTenant } from '../src/lib/prisma';
import { seedAll } from '../prisma/seed-runtime';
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
import { getOrder, updateOrder, confirmOrder, allocateProductionOrder } from '../src/lib/workflow/orders';
import { getDashboardSummary } from '../src/lib/dashboard/service';
import { uploadDocument, addDocumentVersion, listDocumentsForTarget } from '../src/lib/workflow/documents';
import {
  summarizeShipmentAllocations,
  computeProductionOrderShipmentState,
  computeOrderShipmentState,
  computeShipmentOverages,
  computeInvoicePaymentSummary,
  computeInvoiceAging,
  invoiceAgingBucketLabel,
  summarizeInvoiceAging,
  INVOICE_AGING_BUCKETS
} from '../src/lib/workflow/shipment-calc';
import {
  createShipment,
  updateShipment,
  updateShipmentAllocations,
  changeShipmentStatus,
  requestShipmentException,
  decideShipmentException,
  recordShipmentBuyerConfirmation,
  getShipment,
  getOrderShipmentSummary,
  listShipments,
  listShipmentOrderOptions,
  shipmentStatusLabel
} from '../src/lib/workflow/shipments';
import {
  createCommercialInvoice,
  updateCommercialInvoice,
  issueCommercialInvoice,
  cancelCommercialInvoice,
  reviseCommercialInvoice,
  getCommercialInvoice,
  listCommercialInvoices,
  listInvoiceOrderOptions,
  getShipmentPrintData,
  shipmentModeLabel,
  agingBucketLabel
} from '../src/lib/workflow/commercial-documents';
import {
  createPaymentReceipt,
  updatePaymentReceipt,
  confirmPaymentReceipt,
  cancelPaymentReceipt,
  listPaymentReceipts,
  getPaymentsOverview,
  paymentMethodLabel
} from '../src/lib/workflow/payments';
import { listShipmentTimeline, listCommercialInvoiceTimeline } from '../src/lib/workflow/timeline';
import { getOperationsRisk, getOrderRisk, riskFactorTypes } from '../src/lib/workflow/operations-risk';

const PASSWORD = 'CorrectHorse!1';
const MEMBER_PASSWORD = 'MemberPass!2026';
const TIME_ZONE = 'Asia/Dhaka';

const PHASE6_TABLES = [
  'shipments',
  'shipment_allocations',
  'shipment_exceptions',
  'commercial_invoices',
  'commercial_invoice_lines',
  'payment_receipts'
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

async function rejectsWithField(promise: Promise<unknown>, field: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    const appError = error as { code?: string; fieldErrors?: Record<string, string> };
    assert.equal(appError.code, 'VALIDATION_ERROR');
    assert.ok(appError.fieldErrors, 'Expected field errors');
    assert.ok(field in appError.fieldErrors, 'Expected field error for ' + field);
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
    email: 'owner-' + suffix + '@phase6.test',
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
  // Woven category/template: zero shipment-offset shift, so a fresh order with a
  // future ship date has no pre-existing T&A risk factor.
  const category = categories.find((item) => item.code === 'WOVEN') ?? categories[0];
  const template =
    templates.find((item) => item.categoryId === category.id) ??
    templates.find((item) => item.categoryId === null) ??
    templates[0];
  return {
    userId,
    workspaceId,
    buyerId: buyer.id,
    factoryA: factoryA.id,
    factoryB: factoryB.id,
    categoryId: category.id,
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

test('Phase 6 calculations: shipment balances, overages, invoice payments and aging buckets', () => {
  const allocationSummary = summarizeShipmentAllocations([
    { productionOrderId: 'po1', shippedQuantity: 400, cartons: 4 },
    { productionOrderId: 'po2', shippedQuantity: '600.5', cartons: 6 },
    { productionOrderId: 'po1', shippedQuantity: 10, cartons: null }
  ]);
  assert.equal(allocationSummary.totalShippedQuantity, 1010.5);
  assert.equal(allocationSummary.totalCartons, 10);
  assert.equal(allocationSummary.allocationCount, 3);
  assert.equal(allocationSummary.productionOrderCount, 2);
  assert.deepEqual(allocationSummary.byProductionOrder.get('po1'), { shippedQuantity: 410, cartons: 4 });
  assert.deepEqual(allocationSummary.byProductionOrder.get('po2'), { shippedQuantity: 600.5, cartons: 6 });

  assert.deepEqual(computeProductionOrderShipmentState('po1', 1000, 0), {
    productionOrderId: 'po1',
    orderedQuantity: 1000,
    shippedQuantity: 0,
    balanceQuantity: 1000,
    shortQuantity: 1000,
    excessQuantity: 0,
    progressPercent: 0,
    status: 'NOT_SHIPPED'
  });
  const partial = computeProductionOrderShipmentState('po1', 1000, 400);
  assert.equal(partial.status, 'PARTIAL');
  assert.equal(partial.balanceQuantity, 600);
  assert.equal(partial.progressPercent, 40);
  const shipped = computeProductionOrderShipmentState('po1', 1000, 1000);
  assert.equal(shipped.status, 'SHIPPED');
  assert.equal(shipped.balanceQuantity, 0);
  assert.equal(shipped.progressPercent, 100);
  const over = computeProductionOrderShipmentState('po1', 1000, 1050);
  assert.equal(over.status, 'OVER_SHIPPED');
  assert.equal(over.balanceQuantity, 0);
  assert.equal(over.excessQuantity, 50);
  assert.equal(over.shortQuantity, 0);
  assert.equal(over.progressPercent, 105);

  const orderState = computeOrderShipmentState(1000, [
    { id: 'po1', quantity: 400, shippedQuantity: 400 },
    { id: 'po2', quantity: 600, shippedQuantity: 300 }
  ]);
  assert.equal(orderState.shippedQuantity, 700);
  assert.equal(orderState.balanceQuantity, 300);
  assert.equal(orderState.shortQuantity, 300);
  assert.equal(orderState.excessQuantity, 0);
  assert.equal(orderState.status, 'PARTIAL');
  assert.equal(orderState.progressPercent, 70);
  assert.equal(orderState.productionOrders[0].status, 'SHIPPED');
  assert.equal(orderState.productionOrders[1].status, 'PARTIAL');

  // Uneven allocation across production orders surfaces over-shipment explicitly.
  const uneven = computeOrderShipmentState(1000, [
    { id: 'po1', quantity: 400, shippedQuantity: 450 },
    { id: 'po2', quantity: 600, shippedQuantity: 500 }
  ]);
  assert.equal(uneven.excessQuantity, 0);
  assert.equal(uneven.balanceQuantity, 50);
  assert.equal(uneven.status, 'OVER_SHIPPED');

  const withinLimit = computeShipmentOverages({
    orderQuantity: 1000,
    productionOrders: [{ id: 'po1', quantity: 1000, existingShippedQuantity: 400 }],
    requestedAllocations: [{ productionOrderId: 'po1', shippedQuantity: 600 }],
    approvedExceptions: []
  });
  assert.equal(withinLimit.withinLimit, true);
  assert.equal(withinLimit.cumulativeShippedQuantity, 1000);
  assert.equal(withinLimit.uncoveredTotalQuantity, 0);

  const blocked = computeShipmentOverages({
    orderQuantity: 1000,
    productionOrders: [{ id: 'po1', quantity: 1000, existingShippedQuantity: 400 }],
    requestedAllocations: [{ productionOrderId: 'po1', shippedQuantity: 650 }],
    approvedExceptions: [{ productionOrderId: 'po1', excessQuantity: 50, status: 'PENDING' }]
  });
  assert.equal(blocked.withinLimit, false);
  assert.equal(blocked.productionOrderOverages[0].excessQuantity, 50);
  assert.equal(blocked.productionOrderOverages[0].coveredQuantity, 0);
  assert.equal(blocked.uncoveredTotalQuantity, 50);

  const covered = computeShipmentOverages({
    orderQuantity: 1000,
    productionOrders: [{ id: 'po1', quantity: 1000, existingShippedQuantity: 400 }],
    requestedAllocations: [{ productionOrderId: 'po1', shippedQuantity: 650 }],
    approvedExceptions: [{ productionOrderId: 'po1', excessQuantity: 50, status: 'APPROVED' }]
  });
  assert.equal(covered.withinLimit, true);
  assert.equal(covered.productionOrderOverages[0].coveredQuantity, 50);
  assert.equal(covered.uncoveredTotalQuantity, 0);

  const orderLevelException = computeShipmentOverages({
    orderQuantity: 1000,
    productionOrders: [
      { id: 'po1', quantity: 400, existingShippedQuantity: 400 },
      { id: 'po2', quantity: 600, existingShippedQuantity: 600 }
    ],
    requestedAllocations: [{ productionOrderId: 'po1', shippedQuantity: 50 }],
    approvedExceptions: [{ productionOrderId: null, excessQuantity: 50, status: 'APPROVED' }]
  });
  assert.equal(orderLevelException.orderExcessQuantity, 50);
  // Production-order overage remains uncovered; order-level approval does not mask it.
  assert.equal(orderLevelException.withinLimit, false);

  const payments = computeInvoicePaymentSummary(5000, [
    { amount: 2000, status: 'CONFIRMED' },
    { amount: 1500, status: 'DRAFT' },
    { amount: 500, status: 'CANCELLED' }
  ]);
  assert.deepEqual(payments, {
    totalAmount: 5000,
    confirmedPaidAmount: 2000,
    draftReceiptAmount: 1500,
    cancelledReceiptAmount: 500,
    outstandingAmount: 3000,
    overpaidAmount: 0,
    isFullyPaid: false,
    hasConfirmedReceipts: true,
    receiptCount: 3,
    confirmedReceiptCount: 1
  });
  const paid = computeInvoicePaymentSummary(5000, [{ amount: 5000, status: 'CONFIRMED' }]);
  assert.equal(paid.isFullyPaid, true);
  assert.equal(paid.outstandingAmount, 0);
  assert.equal(paid.overpaidAmount, 0);

  assert.deepEqual(computeInvoiceAging(addDays('2026-12-22', 5), 1000, '2026-12-22'), {
    dueDate: '2026-12-27',
    overdueDays: 0,
    isOverdue: false,
    bucket: 'CURRENT'
  });
  assert.equal(computeInvoiceAging(addDays('2026-12-22', -1), 0, '2026-12-22').bucket, 'CURRENT');
  assert.deepEqual(computeInvoiceAging(addDays('2026-12-22', -10), 1000, '2026-12-22'), {
    dueDate: '2026-12-12',
    overdueDays: 10,
    isOverdue: true,
    bucket: '1_30'
  });
  assert.equal(computeInvoiceAging(addDays('2026-12-22', -31), 1000, '2026-12-22').bucket, '31_60');
  assert.equal(computeInvoiceAging(addDays('2026-12-22', -61), 1000, '2026-12-22').bucket, '61_90');
  assert.equal(computeInvoiceAging(addDays('2026-12-22', -91), 1000, '2026-12-22').bucket, 'OVER_90');
  assert.deepEqual([...INVOICE_AGING_BUCKETS], ['CURRENT', '1_30', '31_60', '61_90', 'OVER_90']);
  assert.equal(invoiceAgingBucketLabel('CURRENT'), 'Current');
  assert.equal(invoiceAgingBucketLabel('1_30'), '1-30 days');
  assert.equal(invoiceAgingBucketLabel('31_60'), '31-60 days');
  assert.equal(invoiceAgingBucketLabel('61_90'), '61-90 days');
  assert.equal(invoiceAgingBucketLabel('OVER_90'), 'Over 90 days');

  const agingSummary = summarizeInvoiceAging(
    [
      { totalAmount: 5000, receipts: [], dueDate: '2026-12-12', status: 'ISSUED' },
      { totalAmount: 1000, receipts: [{ amount: 1000, status: 'CONFIRMED' }], dueDate: '2026-11-01', status: 'PAID' },
      { totalAmount: 2000, receipts: [], dueDate: '2026-11-01', status: 'DRAFT' },
      { totalAmount: 3000, receipts: [], dueDate: '2026-09-01', status: 'SUPERSEDED' }
    ],
    '2026-12-22'
  );
  assert.equal(agingSummary.outstandingTotal, 5000);
  assert.equal(agingSummary.overdueInvoiceCount, 1);
  assert.equal(agingSummary.overdueAmount, 5000);
  assert.equal(agingSummary.buckets.find((bucket) => bucket.bucket === '1_30')?.invoiceCount, 1);
  assert.equal(agingSummary.buckets.find((bucket) => bucket.bucket === '1_30')?.outstandingAmount, 5000);
});

test('Shipments: multi-allocation lifecycle, over-shipment exception, status flow, confirmation, documents and audit', async () => {
  const ctx = await setupWorkspace('FACTORY', 'shipment');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P6-SHP-100', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60),
    deliveryDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  await rejectsWithField(
    createShipment(ctx.userId, ws, {
      orderId,
      etd: addDays(today, 10),
      eta: addDays(today, 5)
    }),
    'eta'
  );
  await rejectsWithField(
    createShipment(ctx.userId, ws, {
      orderId,
      allocations: [
        { productionOrderId, shippedQuantity: 100 },
        { productionOrderId, shippedQuantity: 100 }
      ]
    }),
    'allocations'
  );
  await rejectsWithField(
    createShipment(ctx.userId, ws, {
      orderId,
      allocations: [{ productionOrderId, shippedQuantity: 0 }]
    }),
    'allocations.0.shippedQuantity'
  );

  const created = await createShipment(ctx.userId, ws, {
    orderId,
    mode: 'SEA',
    shipmentType: 'PARTIAL',
    forwarderName: 'Ocean Link',
    carrierName: 'Maersk',
    vesselName: 'MV Horizon',
    voyageNo: 'V-101',
    containerNo: 'CONT-1001',
    sealNo: 'SEAL-1',
    blNo: 'BL-1001',
    blDate: today,
    portOfLoading: 'Chattogram',
    portOfDischarge: 'Rotterdam',
    destinationCountry: 'Netherlands',
    incoterms: 'FOB',
    etd: addDays(today, 10),
    eta: addDays(today, 25),
    exFactoryDate: addDays(today, 5),
    cargoHandoverDate: addDays(today, 7),
    actualShipmentDate: addDays(today, 11),
    cartons: 10,
    grossWeightKg: 250.5,
    netWeightKg: 230,
    cbm: 2.5,
    notes: 'First partial shipment',
    allocations: [{ productionOrderId, shippedQuantity: 400, cartons: 4, remarks: 'Lot A' }]
  });
  const shipmentId = created.id;
  assert.match(created.shipmentNo, /^SHP-/);
  assert.equal(created.status, 'DRAFT');
  assert.equal(created.allocationCount, 1);
  assert.equal(created.totalShippedQuantity, 400);

  let detail = await getShipment(ctx.userId, ws, shipmentId);
  assert.equal(detail.shipment.totalShippedQuantity, 400);
  assert.equal(detail.shipment.totalAllocationCartons, 4);
  assert.equal(detail.shipment.allocationCount, 1);
  assert.equal(detail.shipment.productionOrderCount, 1);
  assert.equal(detail.shipment.approvedOrderExceptionQuantity, 0);
  assert.equal(detail.shipment.grossWeightKg ? Number(detail.shipment.grossWeightKg) : null, 250.5);
  assert.equal(detail.shipment.blNo, 'BL-1001');
  assert.equal(detail.orderState.shippedQuantity, 400);
  assert.equal(detail.orderState.balanceQuantity, 600);
  assert.equal(detail.orderState.shortQuantity, 600);
  assert.equal(detail.orderState.excessQuantity, 0);
  assert.equal(detail.orderState.progressPercent, 40);
  assert.equal(detail.orderState.status, 'PARTIAL');
  assert.equal(detail.allocationOptions.length, 1);
  assert.equal(detail.allocationOptions[0].orderedQuantity, 1000);
  assert.equal(detail.allocationOptions[0].otherShippedQuantity, 0);
  assert.equal(detail.allocationOptions[0].currentShipmentQuantity, 400);
  assert.equal(detail.allocationOptions[0].remainingQuantity, 1000);
  assert.equal(detail.allocationOptions[0].projectedQuantity, 400);
  assert.equal(detail.allocationOptions[0].projectedBalanceQuantity, 600);
  assert.equal(detail.allocationOptions[0].projectedExcessQuantity, 0);
  assert.deepEqual(detail.availableStatuses, ['BOOKED', 'CANCELLED']);
  assert.equal(detail.exceptions.length, 0);

  let summary = await getOrderShipmentSummary(ctx.userId, ws, orderId);
  assert.equal(summary.orderId, orderId);
  assert.equal(summary.quantity, 1000);
  assert.equal(summary.shippedQuantity, 400);
  assert.equal(summary.balanceQuantity, 600);
  assert.equal(summary.excessQuantity, 0);
  assert.equal(summary.progressPercent, 40);
  assert.equal(summary.status, 'PARTIAL');
  assert.equal(summary.productionOrders.length, 1);
  assert.equal(summary.productionOrders[0].productionOrderId, productionOrderId);
  assert.equal(summary.productionOrders[0].productionOrderNo?.startsWith('PRD-'), true);
  assert.equal(summary.shipmentCount, 1);
  assert.deepEqual(summary.shipmentIds, [shipmentId]);
  assert.equal(summary.pendingExceptionCount, 0);

  let shipments = await listShipments(ctx.userId, ws, {});
  assert.equal(shipments.total, 1);
  assert.equal(shipments.items[0].id, shipmentId);
  assert.equal(shipments.items[0].totalShippedQuantity, 400);
  assert.equal(shipments.items[0].totalCartons, 4);
  assert.equal(shipments.items[0].productionOrderCount, 1);
  assert.deepEqual(shipments.summary, {
    draft: 1,
    booked: 0,
    inTransit: 0,
    delivered: 0,
    cancelled: 0,
    pendingConfirmation: 1,
    totalAllocatedQuantity: 400
  });
  assert.equal((await listShipments(ctx.userId, ws, { search: created.shipmentNo })).total, 1);
  assert.equal((await listShipments(ctx.userId, ws, { status: 'DELIVERED' })).total, 0);
  const orderOptions = await listShipmentOrderOptions(ctx.userId, ws);
  assert.equal(orderOptions.length, 1);
  assert.equal(orderOptions[0].id, orderId);
  assert.equal(orderOptions[0].shippedQuantity, 400);
  assert.equal(orderOptions[0].balanceQuantity, 600);
  assert.equal(orderOptions[0].shipmentState, 'PARTIAL');
  assert.equal(orderOptions[0].productionOrders[0].remainingQuantity, 600);

  // Metadata update, no-op update and date validation.
  const updated = await updateShipment(ctx.userId, ws, shipmentId, {
    forwarderName: 'Ocean Link Logistics',
    vesselName: 'MV Horizon II',
    etd: addDays(today, 12),
    eta: addDays(today, 27)
  });
  assert.deepEqual(updated, { id: shipmentId, shipmentNo: created.shipmentNo, changed: true });
  assert.equal((await updateShipment(ctx.userId, ws, shipmentId, {})).changed, false);
  await rejectsWithField(
    updateShipment(ctx.userId, ws, shipmentId, { eta: addDays(today, 1) }),
    'eta'
  );
  detail = await getShipment(ctx.userId, ws, shipmentId);
  assert.equal(detail.shipment.forwarderName, 'Ocean Link Logistics');
  assert.equal(detail.shipment.vesselName, 'MV Horizon II');

  // Allocation replacement while draft.
  let allocationResult = await updateShipmentAllocations(ctx.userId, ws, shipmentId, {
    allocations: [{ productionOrderId, shippedQuantity: 600, cartons: 6, remarks: 'Updated lot' }]
  });
  assert.equal(allocationResult.allocationCount, 1);
  assert.equal(allocationResult.totalShippedQuantity, 600);
  assert.equal(allocationResult.totalCartons, 6);

  // Over-shipment requires an approved exception.
  await rejectsWithCode(
    createShipment(ctx.userId, ws, {
      orderId,
      allocations: [{ productionOrderId, shippedQuantity: 500 }]
    }),
    'OVER_SHIPMENT_EXCEPTION_REQUIRED'
  );
  await rejectsWithCode(
    updateShipmentAllocations(ctx.userId, ws, shipmentId, {
      allocations: [{ productionOrderId, shippedQuantity: 1050 }]
    }),
    'OVER_SHIPMENT_EXCEPTION_REQUIRED'
  );
  const rejectedException = await requestShipmentException(ctx.userId, ws, shipmentId, {
    productionOrderId,
    excessQuantity: 100,
    reason: 'Buyer accepted over-shipment option'
  });
  assert.equal(rejectedException.shipmentId, shipmentId);
  assert.equal(rejectedException.status, 'PENDING');
  assert.equal((await getOrderShipmentSummary(ctx.userId, ws, orderId)).pendingExceptionCount, 1);
  const rejectedDecision = await decideShipmentException(ctx.userId, ws, rejectedException.id, {
    decision: 'REJECTED',
    decisionNote: 'Not approved this time'
  });
  assert.equal(rejectedDecision.status, 'REJECTED');
  await rejectsWithCode(
    decideShipmentException(ctx.userId, ws, rejectedException.id, { decision: 'APPROVED' }),
    'EXCEPTION_ALREADY_DECIDED'
  );
  await rejectsWithCode(
    updateShipmentAllocations(ctx.userId, ws, shipmentId, {
      allocations: [{ productionOrderId, shippedQuantity: 1050 }]
    }),
    'OVER_SHIPMENT_EXCEPTION_REQUIRED'
  );

  const exception = await requestShipmentException(ctx.userId, ws, shipmentId, {
    productionOrderId,
    excessQuantity: 100,
    reason: 'Buyer approved extra 100 pcs'
  });
  const approvedDecision = await decideShipmentException(ctx.userId, ws, exception.id, {
    decision: 'APPROVED',
    decisionNote: 'Approved by commercial manager'
  });
  assert.equal(approvedDecision.status, 'APPROVED');
  allocationResult = await updateShipmentAllocations(ctx.userId, ws, shipmentId, {
    allocations: [{ productionOrderId, shippedQuantity: 1050, cartons: 10 }]
  });
  assert.equal(allocationResult.totalShippedQuantity, 1050);
  assert.equal(allocationResult.totalCartons, 10);
  detail = await getShipment(ctx.userId, ws, shipmentId);
  assert.equal(detail.shipment.totalShippedQuantity, 1050);
  assert.equal(detail.shipment.approvedOrderExceptionQuantity, 100);
  assert.equal(detail.exceptions.length, 2);
  assert.equal(detail.orderState.shippedQuantity, 1050);
  assert.equal(detail.orderState.excessQuantity, 50);
  assert.equal(detail.orderState.balanceQuantity, 0);
  assert.equal(detail.orderState.status, 'OVER_SHIPPED');
  summary = await getOrderShipmentSummary(ctx.userId, ws, orderId);
  assert.equal(summary.shippedQuantity, 1050);
  assert.equal(summary.excessQuantity, 50);
  assert.equal(summary.status, 'OVER_SHIPPED');
  assert.equal(summary.pendingExceptionCount, 0);

  // A shipment without allocations cannot be booked.
  const empty = await createShipment(ctx.userId, ws, {
    orderId,
    shipmentType: 'FULL',
    etd: addDays(today, 20),
    eta: addDays(today, 30)
  });
  assert.equal(empty.allocationCount, 0);
  assert.equal(empty.totalShippedQuantity, 0);
  await rejectsWithCode(
    changeShipmentStatus(ctx.userId, ws, empty.id, { status: 'BOOKED' }),
    'SHIPMENT_HAS_NO_ALLOCATIONS'
  );
  await rejectsWithField(
    changeShipmentStatus(ctx.userId, ws, empty.id, { status: 'CANCELLED' }),
    'cancelReason'
  );
  const cancelled = await changeShipmentStatus(ctx.userId, ws, empty.id, {
    status: 'CANCELLED',
    cancelReason: 'Duplicate booking'
  });
  assert.equal(cancelled.status, 'CANCELLED');
  await rejectsWithCode(
    updateShipment(ctx.userId, ws, empty.id, { notes: 'Blocked after cancel' }),
    'SHIPMENT_CANCELLED'
  );
  await rejectsWithCode(
    updateShipmentAllocations(ctx.userId, ws, empty.id, { allocations: [] }),
    'SHIPMENT_NOT_EDITABLE'
  );
  await rejectsWithCode(
    requestShipmentException(ctx.userId, ws, empty.id, {
      productionOrderId,
      excessQuantity: 10,
      reason: 'Should fail'
    }),
    'SHIPMENT_NOT_EDITABLE'
  );
  await rejectsWithCode(
    recordShipmentBuyerConfirmation(ctx.userId, ws, empty.id, { status: 'CONFIRMED' }),
    'SHIPMENT_CANCELLED'
  );

  // Status flow on the first shipment.
  assert.equal((await changeShipmentStatus(ctx.userId, ws, shipmentId, { status: 'BOOKED' })).status, 'BOOKED');
  assert.equal((await getShipment(ctx.userId, ws, shipmentId)).shipment.status, 'BOOKED');
  await rejectsWithCode(
    updateShipmentAllocations(ctx.userId, ws, shipmentId, {
      allocations: [{ productionOrderId, shippedQuantity: 1000 }]
    }),
    'SHIPMENT_NOT_EDITABLE'
  );
  await rejectsWithCode(
    requestShipmentException(ctx.userId, ws, shipmentId, {
      productionOrderId,
      excessQuantity: 10,
      reason: 'Locked after booking'
    }),
    'SHIPMENT_NOT_EDITABLE'
  );
  await rejectsWithCode(
    changeShipmentStatus(ctx.userId, ws, shipmentId, { status: 'DELIVERED' }),
    'INVALID_STATUS_TRANSITION'
  );
  assert.equal((await changeShipmentStatus(ctx.userId, ws, shipmentId, { status: 'IN_TRANSIT' })).status, 'IN_TRANSIT');
  const confirmation = await recordShipmentBuyerConfirmation(ctx.userId, ws, shipmentId, {
    status: 'CONFIRMED',
    note: 'Buyer confirmed shipment details'
  });
  assert.equal(confirmation.buyerConfirmationStatus, 'CONFIRMED');
  assert.equal(confirmation.buyerConfirmedBy, 'Workflow Owner');
  assert.equal(confirmation.buyerConfirmationNote, 'Buyer confirmed shipment details');
  assert.ok(confirmation.buyerConfirmedAt);
  const disputed = await recordShipmentBuyerConfirmation(ctx.userId, ws, shipmentId, {
    status: 'DISPUTED',
    confirmedBy: 'Buyer QA Desk',
    confirmedAt: today,
    note: 'Carton count query'
  });
  assert.equal(disputed.buyerConfirmationStatus, 'DISPUTED');
  assert.equal(disputed.buyerConfirmedBy, 'Buyer QA Desk');
  assert.equal(disputed.buyerConfirmedAt?.toISOString().slice(0, 10), today);
  assert.equal((await changeShipmentStatus(ctx.userId, ws, shipmentId, { status: 'DELIVERED' })).status, 'DELIVERED');
  await rejectsWithCode(
    updateShipment(ctx.userId, ws, shipmentId, { notes: 'Locked after delivery' }),
    'SHIPMENT_LOCKED'
  );
  await rejectsWithCode(
    changeShipmentStatus(ctx.userId, ws, shipmentId, { status: 'CANCELLED', cancelReason: 'Too late' }),
    'INVALID_STATUS_TRANSITION'
  );
  detail = await getShipment(ctx.userId, ws, shipmentId);
  assert.deepEqual(detail.availableStatuses, []);
  const shipmentsAfter = await listShipments(ctx.userId, ws, {});
  assert.equal(shipmentsAfter.summary.delivered, 1);
  assert.equal(shipmentsAfter.summary.cancelled, 1);
  assert.equal(shipmentsAfter.summary.totalAllocatedQuantity, 1050);

  // Shipment print/advice data resolves carton source and approved exceptions.
  let printData = await getShipmentPrintData(ctx.userId, ws, shipmentId);
  assert.equal(printData.shipment.id, shipmentId);
  assert.equal(printData.shipment.allocations.length, 1);
  assert.equal(printData.shipment.allocations[0].productionOrder.id, productionOrderId);
  assert.equal(printData.shipment.exceptions.length, 1);
  assert.equal(printData.totals.allocatedQuantity, 1050);
  assert.equal(printData.totals.allocationCartons, 10);
  assert.equal(printData.totals.allocationCount, 1);
  assert.equal(printData.totals.productionOrderCount, 1);
  assert.equal(printData.totals.shipmentCartons, 10);
  assert.equal(printData.totals.cartonSource, 'SHIPMENT');
  assert.equal(printData.totals.approvedExceptionQuantity, 100);
  assert.equal(printData.workspace.name.length > 0, true);

  // Allocation-source cartons for a shipment without its own carton figure.
  const cartonOrder = await confirmedOrder(ctx, 'P6-SHP-200', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(cartonOrder.productionOrderId);
  const cartonShipment = await createShipment(ctx.userId, ws, {
    orderId: cartonOrder.orderId,
    allocations: [{ productionOrderId: cartonOrder.productionOrderId, shippedQuantity: 1, cartons: 3 }]
  });
  printData = await getShipmentPrintData(ctx.userId, ws, cartonShipment.id);
  assert.equal(printData.totals.shipmentCartons, 3);
  assert.equal(printData.totals.cartonSource, 'ALLOCATIONS');
  assert.equal(shipmentModeLabel('SEA'), 'Sea');
  assert.equal(shipmentStatusLabel('IN_TRANSIT'), 'In Transit');
  assert.equal(paymentMethodLabel('LC'), 'Letter of credit');
  assert.equal(agingBucketLabel('OVER_90'), 'Over 90 days');

  // Document upload and versioning on a shipment.
  const shipmentDoc = await uploadDocument(ctx.userId, ws, {
    targetType: 'SHIPMENT',
    targetId: shipmentId,
    title: 'Bill of lading',
    category: 'SHIPPING_DOCUMENT',
    fileName: 'bl-1001.pdf',
    mimeType: 'application/pdf',
    content: Buffer.alloc(180, 3)
  });
  await addDocumentVersion(ctx.userId, ws, shipmentDoc.id, {
    fileName: 'bl-1001-v2.pdf',
    mimeType: 'application/pdf',
    content: Buffer.alloc(220, 4),
    changeNote: 'Corrected vessel name'
  });
  const shipmentDocs = await listDocumentsForTarget(ctx.userId, ws, 'SHIPMENT', shipmentId);
  assert.equal(shipmentDocs.length, 1);
  assert.equal(shipmentDocs[0].versionCount, 2);
  assert.equal(shipmentDocs[0].latestVersion?.fileName, 'bl-1001-v2.pdf');

  // Dashboard shipment section.
  const access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  const dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.shipments);
  assert.equal(dashboard.shipments.total, 3);
  assert.equal(dashboard.shipments.delivered, 1);
  assert.equal(dashboard.shipments.pendingConfirmation, 1);
  assert.equal(dashboard.shipments.allocatedQuantity, 1);
  assert.ok(dashboard.payments);
  assert.ok(dashboard.operationsRisk);

  // Timeline and audit coverage.
  const timeline = await listShipmentTimeline(ctx.userId, ws, shipmentId);
  const timelineTypes = new Set(timeline.map((event) => event.eventType));
  for (const expected of [
    'SHIPMENT_CREATED',
    'SHIPMENT_UPDATED',
    'SHIPMENT_ALLOCATIONS_UPDATED',
    'SHIPMENT_EXCEPTION_REQUESTED',
    'SHIPMENT_EXCEPTION_APPROVED',
    'SHIPMENT_EXCEPTION_REJECTED',
    'SHIPMENT_STATUS_CHANGED',
    'SHIPMENT_BUYER_CONFIRMATION_RECORDED'
  ]) {
    assert.ok(timelineTypes.has(expected), 'Expected shipment timeline event ' + expected);
  }
  const order = await getOrder(ctx.userId, ws, orderId);
  const orderTimelineTypes = new Set(order.timeline.map((event) => event.eventType));
  assert.ok(orderTimelineTypes.has('SHIPMENT_CREATED'));
  assert.ok(orderTimelineTypes.has('SHIPMENT_EXCEPTION_REQUESTED'));
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.shipment_created',
    'workflow.shipment_updated',
    'workflow.shipment_allocations_updated',
    'workflow.shipment_status_changed',
    'workflow.shipment_exception_requested',
    'workflow.shipment_exception_decided',
    'workflow.shipment_buyer_confirmation_recorded'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }
});

test('Commercial invoices and payment receipts: active invoice, revision versioning, receipts, aging and audit', async () => {
  const ctx = await setupWorkspace('FACTORY', 'invoice');
  const ws = ctx.workspaceId;
  const today = todayString();
  const order1 = await confirmedOrder(ctx, 'P6-INV-100', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  const order2 = await confirmedOrder(ctx, 'P6-INV-200', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  const order3 = await confirmedOrder(ctx, 'P6-INV-300', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });

  await rejectsWithField(
    createCommercialInvoice(ctx.userId, ws, {
      orderId: order1.orderId,
      currency: 'EUR',
      lines: [{ description: 'T-shirt', quantity: 1000, unitPrice: 5.5 }]
    }),
    'currency'
  );
  await rejectsWithField(
    createCommercialInvoice(ctx.userId, ws, {
      orderId: order1.orderId,
      lines: []
    }),
    'lines'
  );

  const invoice = await createCommercialInvoice(ctx.userId, ws, {
    orderId: order1.orderId,
    dueDate: addDays(today, 30),
    buyerReference: 'PO-100',
    notes: 'Initial commercial invoice',
    lines: [
      { description: 'Cotton T-shirt', styleNo: 'P6-INV-100', quantity: 1000, unit: 'PCS', unitPrice: 5.5 }
    ]
  });
  assert.match(invoice.invoiceNo, /^CINV-/);
  assert.equal(invoice.revisionNo, 1);
  assert.equal(invoice.status, 'DRAFT');
  assert.equal(invoice.totalAmount, '5500');
  await rejectsWithCode(
    createCommercialInvoice(ctx.userId, ws, {
      orderId: order1.orderId,
      lines: [{ description: 'Duplicate', quantity: 10, unitPrice: 1 }]
    }),
    'ACTIVE_INVOICE_EXISTS'
  );

  let detail = await getCommercialInvoice(ctx.userId, ws, invoice.id);
  assert.equal(detail.today, today);
  assert.equal(detail.invoice.status, 'DRAFT');
  assert.equal(detail.invoice.totalAmount.toString(), '5500');
  assert.equal(detail.lines.length, 1);
  assert.equal(Number(detail.lines[0].quantity), 1000);
  assert.equal(detail.invoice.payments.totalAmount, 5500);
  assert.equal(detail.invoice.payments.outstandingAmount, 5500);
  assert.equal(detail.invoice.aging.bucket, 'CURRENT');
  assert.equal(detail.invoice.agingLabel, 'Current');
  assert.deepEqual(
    {
      canEdit: detail.capabilities.canEdit,
      canIssue: detail.capabilities.canIssue,
      canCancel: detail.capabilities.canCancel,
      canRevise: detail.capabilities.canRevise,
      canReceivePayments: detail.capabilities.canReceivePayments,
      paymentsEnabled: detail.capabilities.paymentsEnabled,
      hasConfirmedReceipts: detail.capabilities.hasConfirmedReceipts
    },
    {
      canEdit: true,
      canIssue: true,
      canCancel: true,
      canRevise: true,
      canReceivePayments: false,
      paymentsEnabled: true,
      hasConfirmedReceipts: false
    }
  );
  assert.equal(detail.workspace.name.length > 0, true);

  await rejectsWithField(
    updateCommercialInvoice(ctx.userId, ws, invoice.id, {
      issueDate: today,
      dueDate: addDays(today, -1)
    }),
    'dueDate'
  );
  const draftUpdate = await updateCommercialInvoice(ctx.userId, ws, invoice.id, {
    buyerReference: 'PO-100-REV',
    issueDate: today,
    lines: [{ description: 'Cotton T-shirt', styleNo: 'P6-INV-100', quantity: 1000, unitPrice: 5 }]
  });
  assert.deepEqual(draftUpdate, { id: invoice.id, invoiceNo: invoice.invoiceNo, changed: true });
  assert.equal((await updateCommercialInvoice(ctx.userId, ws, invoice.id, {})).changed, false);
  detail = await getCommercialInvoice(ctx.userId, ws, invoice.id);
  assert.equal(detail.invoice.totalAmount.toString(), '5000');
  assert.equal(detail.lines.length, 1);
  assert.equal(Number(detail.lines[0].unitPrice), 5);
  assert.equal(detail.lines[0].unit, 'PCS');

  const issued = await issueCommercialInvoice(ctx.userId, ws, invoice.id, {});
  assert.equal(issued.status, 'ISSUED');
  assert.equal(issued.issueDate, today);
  assert.equal(issued.dueDate, addDays(today, 30));
  await rejectsWithCode(issueCommercialInvoice(ctx.userId, ws, invoice.id, {}), 'INVOICE_NOT_DRAFT');
  await rejectsWithCode(
    updateCommercialInvoice(ctx.userId, ws, invoice.id, { notes: 'Locked' }),
    'INVOICE_NOT_EDITABLE'
  );
  detail = await getCommercialInvoice(ctx.userId, ws, invoice.id);
  assert.equal(detail.capabilities.canEdit, false);
  assert.equal(detail.capabilities.canIssue, false);
  assert.equal(detail.capabilities.canReceivePayments, true);

  // Payment receipt workflow.
  await rejectsWithField(
    createPaymentReceipt(ctx.userId, ws, {
      invoiceId: invoice.id,
      amount: 100,
      receivedDate: 'not-a-date'
    }),
    'receivedDate'
  );
  const receipt1 = await createPaymentReceipt(ctx.userId, ws, {
    invoiceId: invoice.id,
    amount: 2000,
    receivedDate: today,
    method: 'BANK_TRANSFER',
    reference: 'TT-001',
    bankName: 'City Bank'
  });
  assert.match(receipt1.receiptNo, /^RCPT-/);
  assert.equal(receipt1.status, 'DRAFT');
  assert.equal(receipt1.amount, '2000');
  assert.equal(receipt1.invoiceStatus, 'ISSUED');
  await rejectsWithField(
    createPaymentReceipt(ctx.userId, ws, {
      invoiceId: invoice.id,
      amount: 100,
      currency: 'EUR',
      receivedDate: today
    }),
    'currency'
  );
  await rejectsWithCode(
    cancelCommercialInvoice(ctx.userId, ws, invoice.id, { cancelReason: 'Draft receipt present' }),
    'INVOICE_HAS_DRAFT_RECEIPTS'
  );

  const receipt2 = await createPaymentReceipt(ctx.userId, ws, {
    invoiceId: invoice.id,
    receiptNo: 'RCPT-P6-002',
    amount: 1000,
    receivedDate: today,
    method: 'LC'
  });
  assert.equal(receipt2.receiptNo, 'RCPT-P6-002');
  await rejectsWithCode(
    createPaymentReceipt(ctx.userId, ws, {
      invoiceId: invoice.id,
      receiptNo: 'RCPT-P6-002',
      amount: 100,
      receivedDate: today
    }),
    'RECEIPT_NUMBER_TAKEN'
  );
  await rejectsWithCode(
    createPaymentReceipt(ctx.userId, ws, {
      invoiceId: invoice.id,
      amount: 2500,
      receivedDate: today
    }),
    'RECEIPT_EXCEEDS_OUTSTANDING'
  );
  await rejectsWithCode(
    updatePaymentReceipt(ctx.userId, ws, receipt2.id, { amount: 4000 }),
    'RECEIPT_EXCEEDS_OUTSTANDING'
  );
  const updatedReceipt = await updatePaymentReceipt(ctx.userId, ws, receipt2.id, {
    amount: 1500,
    reference: 'LC-002',
    receivedDate: today
  });
  assert.deepEqual(updatedReceipt, { id: receipt2.id, receiptNo: 'RCPT-P6-002', changed: true });
  assert.equal((await updatePaymentReceipt(ctx.userId, ws, receipt2.id, {})).changed, false);

  const confirmed1 = await confirmPaymentReceipt(ctx.userId, ws, receipt1.id);
  assert.equal(confirmed1.status, 'CONFIRMED');
  assert.equal(confirmed1.invoiceId, invoice.id);
  assert.equal(confirmed1.invoiceStatus, 'PARTIALLY_PAID');
  assert.equal(confirmed1.confirmedPaidAmount, '2000');
  assert.equal(confirmed1.outstandingAmount, '3000');
  await rejectsWithCode(confirmPaymentReceipt(ctx.userId, ws, receipt1.id), 'RECEIPT_NOT_DRAFT');
  await rejectsWithCode(
    updatePaymentReceipt(ctx.userId, ws, receipt1.id, { notes: 'Locked' }),
    'RECEIPT_NOT_EDITABLE'
  );
  await rejectsWithCode(
    cancelCommercialInvoice(ctx.userId, ws, invoice.id, { cancelReason: 'Confirmed receipt present' }),
    'INVOICE_HAS_CONFIRMED_RECEIPTS'
  );
  await rejectsWithCode(
    reviseCommercialInvoice(ctx.userId, ws, invoice.id, { reason: 'Blocked revision' }),
    'INVOICE_HAS_CONFIRMED_RECEIPTS'
  );
  detail = await getCommercialInvoice(ctx.userId, ws, invoice.id);
  assert.equal(detail.invoice.status, 'PARTIALLY_PAID');
  assert.equal(detail.invoice.payments.confirmedPaidAmount, 2000);
  assert.equal(detail.invoice.payments.draftReceiptAmount, 1500);
  assert.equal(detail.invoice.payments.outstandingAmount, 3000);
  assert.equal(detail.capabilities.canCancel, false);
  assert.equal(detail.capabilities.canRevise, false);
  assert.equal(detail.capabilities.hasConfirmedReceipts, true);

  const overviewMid = await getPaymentsOverview(ctx.userId, ws);
  assert.equal(overviewMid.summary.invoicedTotal, 5000);
  assert.equal(overviewMid.summary.outstandingTotal, 3000);
  assert.equal(overviewMid.summary.confirmedReceiptAmount, 2000);
  assert.equal(overviewMid.summary.draftReceiptAmount, 1500);
  assert.deepEqual(overviewMid.summary.receiptCounts, { draft: 1, confirmed: 1, cancelled: 0 });
  assert.equal(overviewMid.invoices.length, 1);
  assert.equal(overviewMid.invoices[0].agingLabel, 'Current');
  assert.equal(overviewMid.recentReceipts.length, 2);

  // Document uploads for invoice and receipt.
  await uploadDocument(ctx.userId, ws, {
    targetType: 'COMMERCIAL_INVOICE',
    targetId: invoice.id,
    title: 'Signed commercial invoice',
    category: 'COMMERCIAL_INVOICE',
    fileName: 'invoice.pdf',
    mimeType: 'application/pdf',
    content: Buffer.alloc(200, 5)
  });
  assert.equal((await listDocumentsForTarget(ctx.userId, ws, 'COMMERCIAL_INVOICE', invoice.id)).length, 1);
  await uploadDocument(ctx.userId, ws, {
    targetType: 'PAYMENT_RECEIPT',
    targetId: receipt1.id,
    title: 'Bank transfer advice',
    category: 'PAYMENT_PROOF',
    fileName: 'tt-advice.pdf',
    mimeType: 'application/pdf',
    content: Buffer.alloc(160, 6)
  });
  assert.equal((await listDocumentsForTarget(ctx.userId, ws, 'PAYMENT_RECEIPT', receipt1.id)).length, 1);

  const cancelledDraft = await cancelPaymentReceipt(ctx.userId, ws, receipt2.id, {
    cancelReason: 'Duplicate entry'
  });
  assert.equal(cancelledDraft.status, 'CANCELLED');
  assert.equal(cancelledDraft.invoiceStatus, 'PARTIALLY_PAID');
  await rejectsWithCode(
    cancelPaymentReceipt(ctx.userId, ws, receipt2.id, { cancelReason: 'Again' }),
    'RECEIPT_ALREADY_CANCELLED'
  );
  await rejectsWithCode(
    updatePaymentReceipt(ctx.userId, ws, receipt2.id, { notes: 'Locked' }),
    'RECEIPT_NOT_EDITABLE'
  );
  const receipt3 = await createPaymentReceipt(ctx.userId, ws, {
    invoiceId: invoice.id,
    amount: 3000,
    receivedDate: today,
    method: 'TT'
  });
  const confirmed3 = await confirmPaymentReceipt(ctx.userId, ws, receipt3.id);
  assert.equal(confirmed3.invoiceStatus, 'PAID');
  assert.equal(confirmed3.confirmedPaidAmount, '5000');
  assert.equal(confirmed3.outstandingAmount, '0');
  await rejectsWithCode(
    createPaymentReceipt(ctx.userId, ws, { invoiceId: invoice.id, amount: 1, receivedDate: today }),
    'INVOICE_ALREADY_PAID'
  );
  detail = await getCommercialInvoice(ctx.userId, ws, invoice.id);
  assert.equal(detail.invoice.status, 'PAID');
  assert.equal(detail.capabilities.canReceivePayments, false);
  const cancelledConfirmed = await cancelPaymentReceipt(ctx.userId, ws, receipt3.id, {
    cancelReason: 'Chargeback reversal'
  });
  assert.equal(cancelledConfirmed.invoiceStatus, 'PARTIALLY_PAID');
  const revertedToIssued = await cancelPaymentReceipt(ctx.userId, ws, receipt1.id, {
    cancelReason: 'Advance returned'
  });
  assert.equal(revertedToIssued.invoiceStatus, 'ISSUED');
  detail = await getCommercialInvoice(ctx.userId, ws, invoice.id);
  assert.equal(detail.invoice.status, 'ISSUED');
  assert.equal(detail.invoice.payments.outstandingAmount, 5000);
  assert.equal(detail.invoice.payments.confirmedPaidAmount, 0);
  assert.equal(detail.capabilities.canCancel, true);
  assert.equal(detail.capabilities.canRevise, true);

  // Second order: manual invoice number, unique number check, revisions and supersession.
  const order2Invoice = await createCommercialInvoice(ctx.userId, ws, {
    orderId: order2.orderId,
    invoiceNo: 'INV-P6-001',
    issueDate: today,
    dueDate: addDays(today, 30),
    lines: [{ description: 'Order 2 garment', quantity: 1000, unitPrice: 5 }]
  });
  assert.equal(order2Invoice.invoiceNo, 'INV-P6-001');
  const order2Issued = await issueCommercialInvoice(ctx.userId, ws, order2Invoice.id, {});
  assert.equal(order2Issued.status, 'ISSUED');
  await rejectsWithCode(
    createCommercialInvoice(ctx.userId, ws, {
      orderId: order3.orderId,
      invoiceNo: 'INV-P6-001',
      lines: [{ description: 'Duplicate number', quantity: 10, unitPrice: 1 }]
    }),
    'INVOICE_NUMBER_TAKEN'
  );

  const revision = await reviseCommercialInvoice(ctx.userId, ws, order2Invoice.id, {
    invoiceNo: 'INV-P6-002',
    reason: 'Buyer requested price correction',
    lines: [{ description: 'Order 2 garment', quantity: 1000, unitPrice: 6 }]
  });
  assert.equal(revision.invoiceNo, 'INV-P6-002');
  assert.equal(revision.revisionNo, 2);
  assert.equal(revision.supersedesId, order2Invoice.id);
  assert.equal(revision.status, 'DRAFT');
  assert.equal(revision.totalAmount, '6000');
  await rejectsWithCode(
    reviseCommercialInvoice(ctx.userId, ws, order2Invoice.id, { reason: 'Superseded' }),
    'INVOICE_SUPERSEDED'
  );
  await rejectsWithCode(
    cancelCommercialInvoice(ctx.userId, ws, order2Invoice.id, { cancelReason: 'Superseded invoice' }),
    'INVOICE_NOT_CANCELLABLE'
  );
  const oldDetail = await getCommercialInvoice(ctx.userId, ws, order2Invoice.id);
  assert.equal(oldDetail.invoice.status, 'SUPERSEDED');
  assert.equal(oldDetail.revisions.length, 1);
  assert.equal(oldDetail.revisions[0].id, revision.id);
  let newDetail = await getCommercialInvoice(ctx.userId, ws, revision.id);
  assert.equal(newDetail.supersedes?.id, order2Invoice.id);
  assert.equal(newDetail.invoice.revisionNo, 2);
  assert.equal(newDetail.invoice.issueDate, null);
  assert.equal(newDetail.invoice.currency, 'USD');
  assert.equal(newDetail.capabilities.canEdit, true);
  const issuedRevision = await issueCommercialInvoice(ctx.userId, ws, revision.id, {});
  assert.equal(issuedRevision.status, 'ISSUED');
  assert.equal(issuedRevision.issueDate, today);
  assert.equal(issuedRevision.dueDate, addDays(today, 30));
  const cancelledRevision = await cancelCommercialInvoice(ctx.userId, ws, revision.id, {
    cancelReason: 'Replaced by new booking'
  });
  assert.equal(cancelledRevision.status, 'CANCELLED');
  await rejectsWithCode(
    cancelCommercialInvoice(ctx.userId, ws, revision.id, { cancelReason: 'Again' }),
    'INVOICE_NOT_CANCELLABLE'
  );

  // A fresh invoice after cancellation continues revision numbering and default numbering.
  const freshInvoice = await createCommercialInvoice(ctx.userId, ws, {
    orderId: order2.orderId,
    issueDate: today,
    dueDate: addDays(today, 20),
    lines: [{ description: 'Reissued order 2 invoice', quantity: 1000, unitPrice: 5.5 }]
  });
  assert.match(freshInvoice.invoiceNo, /^CINV-/);
  assert.equal(freshInvoice.revisionNo, 3);
  assert.equal(freshInvoice.status, 'DRAFT');
  assert.equal(freshInvoice.totalAmount, '5500');

  // Zero-total draft cannot be issued.
  const zeroInvoice = await createCommercialInvoice(ctx.userId, ws, {
    orderId: order3.orderId,
    lines: [{ description: 'Free sample support', quantity: 100, unitPrice: 0 }]
  });
  assert.equal(zeroInvoice.totalAmount, '0');
  await rejectsWithCode(issueCommercialInvoice(ctx.userId, ws, zeroInvoice.id, {}), 'INVOICE_ZERO_TOTAL');

  // Lists, filters, summaries and order options.
  const list = await listCommercialInvoices(ctx.userId, ws, {});
  assert.equal(list.today, today);
  assert.equal(list.total, 5);
  assert.equal(list.summary.draft, 2);
  assert.equal(list.summary.issued, 1);
  assert.equal(list.summary.partiallyPaid, 0);
  assert.equal(list.summary.paid, 0);
  assert.equal(list.summary.superseded, 1);
  assert.equal(list.summary.cancelled, 1);
  assert.equal(list.summary.outstandingTotal, 5000);
  assert.equal(list.summary.overdueInvoiceCount, 0);
  assert.equal(list.summary.aging.find((bucket) => bucket.bucket === 'CURRENT')?.invoiceCount, 1);
  assert.equal((await listCommercialInvoices(ctx.userId, ws, { status: 'DRAFT' })).total, 2);
  assert.equal((await listCommercialInvoices(ctx.userId, ws, { orderId: order1.orderId })).total, 1);
  assert.equal((await listCommercialInvoices(ctx.userId, ws, { search: 'INV-P6' })).total, 2);
  const invoiceOptions = await listInvoiceOrderOptions(ctx.userId, ws);
  assert.equal(invoiceOptions.length, 3);
  assert.equal(invoiceOptions.find((item) => item.id === order1.orderId)?.hasActiveInvoice, true);
  assert.equal(invoiceOptions.find((item) => item.id === order2.orderId)?.activeInvoice?.invoiceNo, freshInvoice.invoiceNo);

  const receipts = await listPaymentReceipts(ctx.userId, ws, {});
  assert.equal(receipts.total, 3);
  assert.deepEqual(receipts.summary, {
    total: 3,
    draft: 0,
    confirmed: 0,
    cancelled: 3,
    confirmedAmount: 0,
    draftAmount: 0
  });
  assert.equal((await listPaymentReceipts(ctx.userId, ws, { invoiceId: invoice.id })).total, 3);
  assert.equal((await listPaymentReceipts(ctx.userId, ws, { search: 'RCPT-P6-002' })).total, 1);

  const overview = await getPaymentsOverview(ctx.userId, ws);
  assert.equal(overview.today, today);
  assert.equal(overview.summary.invoicedTotal, 5000);
  assert.equal(overview.summary.outstandingTotal, 5000);
  assert.equal(overview.summary.overdueInvoiceCount, 0);
  assert.equal(overview.summary.confirmedReceiptAmount, 0);
  assert.equal(overview.summary.draftReceiptAmount, 0);
  assert.deepEqual(overview.summary.receiptCounts, { draft: 0, confirmed: 0, cancelled: 3 });
  assert.equal(overview.recentReceipts.length, 3);
  assert.equal(overview.aging.buckets.length, 5);
  assert.equal(overview.aging.buckets[0].label, 'Current');

  // Dashboard payments section reflects live invoice balances.
  const access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  const dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.payments);
  assert.equal(dashboard.payments.invoicedTotal, 5000);
  assert.equal(dashboard.payments.outstandingTotal, 5000);
  assert.equal(dashboard.payments.overdueInvoiceCount, 0);
  assert.equal(dashboard.payments.confirmedReceiptAmount, 0);
  assert.equal(dashboard.payments.draftReceiptAmount, 0);

  // Timeline and audit coverage.
  const invoiceTimeline = await listCommercialInvoiceTimeline(ctx.userId, ws, invoice.id);
  const invoiceEventTypes = new Set(invoiceTimeline.map((event) => event.eventType));
  for (const expected of [
    'COMMERCIAL_INVOICE_CREATED',
    'COMMERCIAL_INVOICE_UPDATED',
    'COMMERCIAL_INVOICE_ISSUED',
    'PAYMENT_RECEIPT_CREATED',
    'PAYMENT_RECEIPT_UPDATED',
    'PAYMENT_RECEIPT_CONFIRMED',
    'PAYMENT_RECEIPT_CANCELLED'
  ]) {
    assert.ok(invoiceEventTypes.has(expected), 'Expected invoice timeline event ' + expected);
  }
  const oldTimeline = await listCommercialInvoiceTimeline(ctx.userId, ws, order2Invoice.id);
  assert.ok(oldTimeline.some((event) => event.eventType === 'COMMERCIAL_INVOICE_SUPERSEDED'));
  const revisionTimeline = await listCommercialInvoiceTimeline(ctx.userId, ws, revision.id);
  assert.ok(revisionTimeline.some((event) => event.eventType === 'COMMERCIAL_INVOICE_REVISED'));
  assert.ok(revisionTimeline.some((event) => event.eventType === 'COMMERCIAL_INVOICE_CANCELLED'));
  const order = await getOrder(ctx.userId, ws, order1.orderId);
  const orderTimelineTypes = new Set(order.timeline.map((event) => event.eventType));
  assert.ok(orderTimelineTypes.has('COMMERCIAL_INVOICE_CREATED'));
  assert.ok(orderTimelineTypes.has('PAYMENT_RECEIPT_CONFIRMED'));
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.commercial_invoice_created',
    'workflow.commercial_invoice_updated',
    'workflow.commercial_invoice_issued',
    'workflow.commercial_invoice_cancelled',
    'workflow.commercial_invoice_superseded',
    'workflow.commercial_invoice_revised',
    'workflow.payment_receipt_created',
    'workflow.payment_receipt_updated',
    'workflow.payment_receipt_confirmed',
    'workflow.payment_receipt_cancelled'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }
});

test('Phase 6 permissions, role scope and subscription feature gates', async () => {
  const ctx = await setupWorkspace('FACTORY', 'permissions');
  const ws = ctx.workspaceId;
  const today = todayString();
  const order1 = await confirmedOrder(ctx, 'P6-PRM-100', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  const order2 = await confirmedOrder(ctx, 'P6-PRM-200', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(order1.productionOrderId);
  assert.ok(order2.productionOrderId);

  const shipment1 = await createShipment(ctx.userId, ws, {
    orderId: order1.orderId,
    allocations: [{ productionOrderId: order1.productionOrderId, shippedQuantity: 100, cartons: 1 }]
  });
  const invoice1 = await createCommercialInvoice(ctx.userId, ws, {
    orderId: order1.orderId,
    issueDate: today,
    dueDate: addDays(today, 30),
    lines: [{ description: 'Permission fixture garment', quantity: 1000, unitPrice: 5 }]
  });
  await issueCommercialInvoice(ctx.userId, ws, invoice1.id, {});
  const receipt1 = await createPaymentReceipt(ctx.userId, ws, {
    invoiceId: invoice1.id,
    amount: 1000,
    receivedDate: today
  });

  const commercial = await inviteWithRole(ctx.userId, ws, 'commercial', 'commercial@phase6.test', 'Commercial User');
  const merchandiser = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch@phase6.test', 'Merch User');
  const production = await inviteWithRole(ctx.userId, ws, 'production', 'production@phase6.test', 'Production User');
  const viewer = await inviteWithRole(ctx.userId, ws, 'viewer', 'viewer@phase6.test', 'Viewer User');

  // Commercial role owns the whole commercial workflow.
  const commercialShipment = await createShipment(commercial.userId, ws, {
    orderId: order1.orderId,
    allocations: [{ productionOrderId: order1.productionOrderId, shippedQuantity: 100 }]
  });
  assert.equal((await updateShipment(commercial.userId, ws, commercialShipment.id, { notes: 'Commercial note' })).changed, true);
  assert.equal(
    (await updateShipmentAllocations(commercial.userId, ws, commercialShipment.id, {
      allocations: [{ productionOrderId: order1.productionOrderId, shippedQuantity: 150 }]
    })).totalShippedQuantity,
    150
  );
  const commercialException = await requestShipmentException(commercial.userId, ws, commercialShipment.id, {
    productionOrderId: order1.productionOrderId,
    excessQuantity: 10,
    reason: 'Commercial exception'
  });
  assert.equal(
    (await decideShipmentException(commercial.userId, ws, commercialException.id, { decision: 'APPROVED' })).status,
    'APPROVED'
  );
  assert.equal((await changeShipmentStatus(commercial.userId, ws, commercialShipment.id, { status: 'BOOKED' })).status, 'BOOKED');
  assert.equal(
    (await recordShipmentBuyerConfirmation(commercial.userId, ws, commercialShipment.id, { status: 'CONFIRMED' }))
      .buyerConfirmationStatus,
    'CONFIRMED'
  );
  assert.equal(
    (await changeShipmentStatus(commercial.userId, ws, commercialShipment.id, {
      status: 'CANCELLED',
      cancelReason: 'Commercial cancelled'
    })).status,
    'CANCELLED'
  );

  const commercialInvoice = await createCommercialInvoice(commercial.userId, ws, {
    orderId: order2.orderId,
    issueDate: today,
    dueDate: addDays(today, 30),
    lines: [{ description: 'Commercial invoice garment', quantity: 1000, unitPrice: 5 }]
  });
  assert.equal((await updateCommercialInvoice(commercial.userId, ws, commercialInvoice.id, { notes: 'Edited' })).changed, true);
  assert.equal((await issueCommercialInvoice(commercial.userId, ws, commercialInvoice.id, {})).status, 'ISSUED');
  const commercialReceipt = await createPaymentReceipt(commercial.userId, ws, {
    invoiceId: commercialInvoice.id,
    amount: 1000,
    receivedDate: today
  });
  assert.equal((await confirmPaymentReceipt(commercial.userId, ws, commercialReceipt.id)).invoiceStatus, 'PARTIALLY_PAID');
  assert.equal(
    (await cancelPaymentReceipt(commercial.userId, ws, commercialReceipt.id, { cancelReason: 'Reversed' })).status,
    'CANCELLED'
  );
  const commercialRevision = await reviseCommercialInvoice(commercial.userId, ws, commercialInvoice.id, {
    reason: 'Commercial revised'
  });
  assert.equal(commercialRevision.revisionNo, 2);

  // Merchandiser: shipment read/update/export and commercial read only.
  assert.ok((await listShipments(merchandiser.userId, ws, {})).total >= 2);
  assert.equal((await getShipment(merchandiser.userId, ws, shipment1.id)).shipment.id, shipment1.id);
  assert.equal((await updateShipment(merchandiser.userId, ws, shipment1.id, { forwarderName: 'Merch Forwarder' })).changed, true);
  assert.equal(
    (await updateShipmentAllocations(merchandiser.userId, ws, shipment1.id, {
      allocations: [{ productionOrderId: order1.productionOrderId, shippedQuantity: 120 }]
    })).totalShippedQuantity,
    120
  );
  const merchException = await requestShipmentException(merchandiser.userId, ws, shipment1.id, {
    productionOrderId: order1.productionOrderId,
    excessQuantity: 20,
    reason: 'Merch exception request'
  });
  assert.equal((await changeShipmentStatus(merchandiser.userId, ws, shipment1.id, { status: 'BOOKED' })).status, 'BOOKED');
  await rejectsWithCode(
    changeShipmentStatus(merchandiser.userId, ws, shipment1.id, { status: 'CANCELLED', cancelReason: 'No permission' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    decideShipmentException(merchandiser.userId, ws, merchException.id, { decision: 'APPROVED' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    recordShipmentBuyerConfirmation(merchandiser.userId, ws, shipment1.id, { status: 'CONFIRMED' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    createShipment(merchandiser.userId, ws, {
      orderId: order1.orderId,
      allocations: [{ productionOrderId: order1.productionOrderId, shippedQuantity: 10 }]
    }),
    'FORBIDDEN'
  );
  assert.ok((await listCommercialInvoices(merchandiser.userId, ws, {})).total >= 2);
  assert.ok((await getCommercialInvoice(merchandiser.userId, ws, invoice1.id)).invoice.invoiceNo);
  assert.ok((await listPaymentReceipts(merchandiser.userId, ws, {})).total >= 2);
  assert.ok((await getPaymentsOverview(merchandiser.userId, ws)).summary.invoicedTotal >= 5000);
  assert.ok((await listShipmentTimeline(merchandiser.userId, ws, shipment1.id)).length > 0);
  assert.ok((await listCommercialInvoiceTimeline(merchandiser.userId, ws, invoice1.id)).length > 0);
  await rejectsWithCode(
    updateCommercialInvoice(merchandiser.userId, ws, commercialInvoice.id, { notes: 'Blocked' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    createCommercialInvoice(merchandiser.userId, ws, {
      orderId: order1.orderId,
      lines: [{ description: 'Blocked', quantity: 10, unitPrice: 1 }]
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    issueCommercialInvoice(merchandiser.userId, ws, invoice1.id, {}),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    cancelCommercialInvoice(merchandiser.userId, ws, invoice1.id, { cancelReason: 'Blocked' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    reviseCommercialInvoice(merchandiser.userId, ws, invoice1.id, { reason: 'Blocked' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    createPaymentReceipt(merchandiser.userId, ws, { invoiceId: invoice1.id, amount: 10, receivedDate: today }),
    'FORBIDDEN'
  );
  await rejectsWithCode(confirmPaymentReceipt(merchandiser.userId, ws, receipt1.id), 'FORBIDDEN');
  await rejectsWithCode(
    cancelPaymentReceipt(merchandiser.userId, ws, receipt1.id, { cancelReason: 'Blocked' }),
    'FORBIDDEN'
  );

  // Production role: shipment read only; no invoice or payment access.
  assert.ok((await getShipment(production.userId, ws, shipment1.id)).shipment.shipmentNo);
  assert.ok((await getOrderShipmentSummary(production.userId, ws, order1.orderId)).orderId);
  assert.ok((await getShipmentPrintData(production.userId, ws, shipment1.id)).shipment.id);
  await rejectsWithCode(
    createShipment(production.userId, ws, { orderId: order1.orderId }),
    'FORBIDDEN'
  );
  await rejectsWithCode(updateShipment(production.userId, ws, shipment1.id, { notes: 'Blocked' }), 'FORBIDDEN');
  await rejectsWithCode(
    updateShipmentAllocations(production.userId, ws, shipment1.id, {
      allocations: [{ productionOrderId: order1.productionOrderId, shippedQuantity: 10 }]
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    changeShipmentStatus(production.userId, ws, shipment1.id, { status: 'IN_TRANSIT' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    requestShipmentException(production.userId, ws, shipment1.id, {
      productionOrderId: order1.productionOrderId,
      excessQuantity: 10,
      reason: 'Blocked'
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    decideShipmentException(production.userId, ws, merchException.id, { decision: 'APPROVED' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    recordShipmentBuyerConfirmation(production.userId, ws, shipment1.id, { status: 'CONFIRMED' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(listCommercialInvoices(production.userId, ws, {}), 'FORBIDDEN');
  await rejectsWithCode(getCommercialInvoice(production.userId, ws, invoice1.id), 'FORBIDDEN');
  await rejectsWithCode(listPaymentReceipts(production.userId, ws, {}), 'FORBIDDEN');
  await rejectsWithCode(getPaymentsOverview(production.userId, ws), 'FORBIDDEN');

  // Viewer: read-only across all Phase 6 records.
  assert.ok((await listShipments(viewer.userId, ws, {})).total >= 2);
  assert.ok((await getShipment(viewer.userId, ws, shipment1.id)).shipment.id);
  assert.ok((await getOrderShipmentSummary(viewer.userId, ws, order1.orderId)).orderId);
  assert.ok((await getShipmentPrintData(viewer.userId, ws, shipment1.id)).shipment.id);
  assert.ok((await listCommercialInvoices(viewer.userId, ws, {})).total >= 2);
  assert.ok((await getCommercialInvoice(viewer.userId, ws, invoice1.id)).invoice.invoiceNo);
  assert.ok((await listInvoiceOrderOptions(viewer.userId, ws)).length >= 2);
  assert.ok((await listPaymentReceipts(viewer.userId, ws, {})).total >= 2);
  assert.ok((await getPaymentsOverview(viewer.userId, ws)).summary.invoicedTotal >= 5000);
  await rejectsWithCode(createShipment(viewer.userId, ws, { orderId: order1.orderId }), 'FORBIDDEN');
  await rejectsWithCode(updateShipment(viewer.userId, ws, shipment1.id, { notes: 'Viewer' }), 'FORBIDDEN');
  await rejectsWithCode(
    updateShipmentAllocations(viewer.userId, ws, shipment1.id, { allocations: [] }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    changeShipmentStatus(viewer.userId, ws, shipment1.id, { status: 'IN_TRANSIT' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    requestShipmentException(viewer.userId, ws, shipment1.id, {
      productionOrderId: order1.productionOrderId,
      excessQuantity: 1,
      reason: 'Viewer'
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    decideShipmentException(viewer.userId, ws, merchException.id, { decision: 'APPROVED' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    recordShipmentBuyerConfirmation(viewer.userId, ws, shipment1.id, { status: 'CONFIRMED' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    createCommercialInvoice(viewer.userId, ws, {
      orderId: order1.orderId,
      lines: [{ description: 'Viewer', quantity: 1, unitPrice: 1 }]
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(updateCommercialInvoice(viewer.userId, ws, invoice1.id, { notes: 'Viewer' }), 'FORBIDDEN');
  await rejectsWithCode(issueCommercialInvoice(viewer.userId, ws, invoice1.id, {}), 'FORBIDDEN');
  await rejectsWithCode(
    cancelCommercialInvoice(viewer.userId, ws, invoice1.id, { cancelReason: 'Viewer' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(reviseCommercialInvoice(viewer.userId, ws, invoice1.id, { reason: 'Viewer' }), 'FORBIDDEN');
  await rejectsWithCode(
    createPaymentReceipt(viewer.userId, ws, { invoiceId: invoice1.id, amount: 1, receivedDate: today }),
    'FORBIDDEN'
  );
  await rejectsWithCode(confirmPaymentReceipt(viewer.userId, ws, receipt1.id), 'FORBIDDEN');
  await rejectsWithCode(
    cancelPaymentReceipt(viewer.userId, ws, receipt1.id, { cancelReason: 'Viewer' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    uploadDocument(viewer.userId, ws, {
      targetType: 'SHIPMENT',
      targetId: shipment1.id,
      title: 'Blocked upload',
      category: 'SHIPPING_DOCUMENT',
      fileName: 'blocked.pdf',
      mimeType: 'application/pdf',
      content: Buffer.alloc(20, 1)
    }),
    'FORBIDDEN'
  );

  // Subscription feature gates: role allows but plan denies.
  await setPlanFeature(ws, 'module.shipment', { enabled: false });
  await rejectsWithCode(listShipments(commercial.userId, ws, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(getShipment(ctx.userId, ws, shipment1.id), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(getOrderShipmentSummary(ctx.userId, ws, order1.orderId), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(createShipment(ctx.userId, ws, { orderId: order1.orderId }), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listShipmentOrderOptions(ctx.userId, ws), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(getShipmentPrintData(ctx.userId, ws, shipment1.id), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listShipmentTimeline(ctx.userId, ws, shipment1.id), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listCommercialInvoices(ctx.userId, ws, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(getCommercialInvoice(ctx.userId, ws, invoice1.id), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listInvoiceOrderOptions(ctx.userId, ws), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    createCommercialInvoice(ctx.userId, ws, {
      orderId: order1.orderId,
      lines: [{ description: 'Gated', quantity: 1, unitPrice: 1 }]
    }),
    'FEATURE_NOT_ENABLED'
  );
  await rejectsWithCode(issueCommercialInvoice(ctx.userId, ws, commercialInvoice.id, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listCommercialInvoiceTimeline(ctx.userId, ws, invoice1.id), 'FEATURE_NOT_ENABLED');
  let access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  let dashboard = await getDashboardSummary(access);
  assert.equal(dashboard.shipments, null);
  assert.ok(dashboard.payments);
  assert.ok(dashboard.operationsRisk);
  assert.ok((await listPaymentReceipts(ctx.userId, ws, {})).total >= 1);
  await setPlanFeature(ws, 'module.shipment', { enabled: true });
  access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.shipments);

  await setPlanFeature(ws, 'module.payments', { enabled: false });
  await rejectsWithCode(listPaymentReceipts(commercial.userId, ws, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(getPaymentsOverview(commercial.userId, ws), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    createPaymentReceipt(ctx.userId, ws, { invoiceId: invoice1.id, amount: 10, receivedDate: today }),
    'FEATURE_NOT_ENABLED'
  );
  await rejectsWithCode(confirmPaymentReceipt(ctx.userId, ws, receipt1.id), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    cancelPaymentReceipt(ctx.userId, ws, receipt1.id, { cancelReason: 'Gated' }),
    'FEATURE_NOT_ENABLED'
  );
  await rejectsWithCode(
    uploadDocument(ctx.userId, ws, {
      targetType: 'PAYMENT_RECEIPT',
      targetId: receipt1.id,
      title: 'Gated receipt upload',
      category: 'PAYMENT_PROOF',
      fileName: 'proof.pdf',
      mimeType: 'application/pdf',
      content: Buffer.alloc(20, 2)
    }),
    'FEATURE_NOT_ENABLED'
  );
  const invoiceWithoutPayments = await getCommercialInvoice(ctx.userId, ws, invoice1.id);
  assert.equal(invoiceWithoutPayments.capabilities.paymentsEnabled, false);
  access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  dashboard = await getDashboardSummary(access);
  assert.equal(dashboard.payments, null);
  assert.ok(dashboard.shipments);
  assert.ok(dashboard.operationsRisk);
  await setPlanFeature(ws, 'module.payments', { enabled: true });
  access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.payments);
  assert.ok((await listPaymentReceipts(ctx.userId, ws, {})).total >= 1);
});

test('Phase 6 risk, dashboard, aging and print data', async () => {
  const ctx = await setupWorkspace('FACTORY', 'risk');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P6-RSK-100', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60),
    deliveryDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  // Draft shipment with ETD overdue by 8 days (critical) and a pending + approved exception.
  const overdueShipment = await createShipment(ctx.userId, ws, {
    orderId,
    mode: 'AIR',
    etd: addDays(today, -8),
    eta: addDays(today, -2)
  });
  const approvedException = await requestShipmentException(ctx.userId, ws, overdueShipment.id, {
    productionOrderId,
    excessQuantity: 50,
    reason: 'Approved over-shipment'
  });
  await decideShipmentException(ctx.userId, ws, approvedException.id, { decision: 'APPROVED' });
  await requestShipmentException(ctx.userId, ws, overdueShipment.id, {
    productionOrderId,
    excessQuantity: 20,
    reason: 'Pending over-shipment'
  });

  // In-transit shipment with ETA overdue by 2 days (warning).
  const transitShipment = await createShipment(ctx.userId, ws, {
    orderId,
    mode: 'SEA',
    shipmentType: 'PARTIAL',
    etd: addDays(today, -10),
    eta: addDays(today, -2),
    cartons: 5,
    allocations: [{ productionOrderId, shippedQuantity: 100, cartons: 2 }]
  });
  await changeShipmentStatus(ctx.userId, ws, transitShipment.id, { status: 'BOOKED' });
  await changeShipmentStatus(ctx.userId, ws, transitShipment.id, { status: 'IN_TRANSIT' });

  // Overdue invoice (31 days past due -> critical) plus a stale draft receipt (warning).
  const invoice = await createCommercialInvoice(ctx.userId, ws, {
    orderId,
    issueDate: addDays(today, -45),
    dueDate: addDays(today, -31),
    lines: [{ description: 'Order garment for risk fixture', quantity: 1000, unitPrice: 5 }]
  });
  await issueCommercialInvoice(ctx.userId, ws, invoice.id, {});
  const draftReceipt = await createPaymentReceipt(ctx.userId, ws, {
    invoiceId: invoice.id,
    amount: 1000,
    receivedDate: addDays(today, -4),
    method: 'BANK_TRANSFER'
  });

  assert.ok(draftReceipt.id);

  const riskItems = await getOperationsRisk(ctx.userId, ws);
  assert.equal(riskItems.length, 1);
  const risk = riskItems[0];
  assert.equal(risk.orderId, orderId);
  assert.equal(risk.severity, 'CRITICAL');
  assert.equal(risk.factors.length, 4);
  assert.deepEqual(riskFactorTypes(risk).slice().sort(), ['PAYMENT', 'SHIPMENT']);
  const etdFactor = risk.factors.find(
    (factor) => factor.type === 'SHIPMENT' && factor.sourceId === overdueShipment.id
  );
  assert.ok(etdFactor);
  assert.equal(etdFactor.severity, 'CRITICAL');
  assert.match(etdFactor.message, /ETD/);
  assert.match(etdFactor.message, /overdue by 8 day/);
  const etaFactor = risk.factors.find(
    (factor) => factor.type === 'SHIPMENT' && factor.sourceId === transitShipment.id
  );
  assert.ok(etaFactor);
  assert.equal(etaFactor.severity, 'WARNING');
  assert.match(etaFactor.message, /ETA/);
  assert.match(etaFactor.message, /passed 2 day/);
  const invoiceFactor = risk.factors.find(
    (factor) => factor.type === 'PAYMENT' && factor.sourceType === 'COMMERCIAL_INVOICE'
  );
  assert.ok(invoiceFactor);
  assert.equal(invoiceFactor.severity, 'CRITICAL');
  assert.equal(invoiceFactor.sourceId, invoice.id);
  assert.match(invoiceFactor.message, /overdue by 31 day/);
  const receiptFactor = risk.factors.find(
    (factor) => factor.type === 'PAYMENT' && factor.sourceType === 'PAYMENT_RECEIPT'
  );
  assert.ok(receiptFactor);
  assert.equal(receiptFactor.severity, 'WARNING');
  assert.equal(receiptFactor.sourceId, draftReceipt.id);
  assert.match(receiptFactor.message, /awaiting confirmation after 4 day/);
  const orderRisk = await getOrderRisk(ctx.userId, ws, orderId);
  assert.equal(orderRisk.length, 1);
  assert.equal(orderRisk[0].severity, 'CRITICAL');

  const access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  const dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.operationsRisk);
  assert.equal(dashboard.operationsRisk.count, 1);
  assert.equal(dashboard.operationsRisk.criticalCount, 1);
  assert.ok(dashboard.shipments);
  assert.equal(dashboard.shipments.today, today);
  assert.equal(dashboard.shipments.total, 2);
  assert.equal(dashboard.shipments.active, 2);
  assert.equal(dashboard.shipments.draft, 1);
  assert.equal(dashboard.shipments.booked, 0);
  assert.equal(dashboard.shipments.inTransit, 1);
  assert.equal(dashboard.shipments.delivered, 0);
  assert.equal(dashboard.shipments.pendingConfirmation, 2);
  assert.equal(dashboard.shipments.overdueEtd, 1);
  assert.equal(dashboard.shipments.overdueEta, 1);
  assert.equal(dashboard.shipments.pendingExceptions, 1);
  assert.equal(dashboard.shipments.allocatedQuantity, 100);
  assert.equal(dashboard.shipments.items.length, 2);
  const dashboardTransit = dashboard.shipments.items.find((item) => item.id === transitShipment.id);
  assert.ok(dashboardTransit);
  assert.equal(dashboardTransit.overdueEta, true);
  assert.equal(dashboardTransit.totalShippedQuantity, 100);
  assert.equal(dashboardTransit.totalCartons, 5);
  const dashboardDraft = dashboard.shipments.items.find((item) => item.id === overdueShipment.id);
  assert.ok(dashboardDraft);
  assert.equal(dashboardDraft.overdueEtd, true);
  assert.equal(dashboardDraft.pendingExceptionCount, 1);
  assert.ok(dashboard.payments);
  assert.equal(dashboard.payments.today, today);
  assert.equal(dashboard.payments.invoicedTotal, 5000);
  assert.equal(dashboard.payments.outstandingTotal, 5000);
  assert.equal(dashboard.payments.overdueInvoiceCount, 1);
  assert.equal(dashboard.payments.overdueAmount, 5000);
  assert.equal(dashboard.payments.confirmedReceiptAmount, 0);
  assert.equal(dashboard.payments.draftReceiptAmount, 1000);
  assert.equal(dashboard.payments.aging.length, 5);
  assert.equal(dashboard.payments.aging.find((bucket) => bucket.bucket === '31_60')?.invoiceCount, 1);
  assert.equal(dashboard.payments.aging.find((bucket) => bucket.bucket === '31_60')?.label, '31-60 days');
  assert.equal(dashboard.payments.invoices.length, 1);
  assert.equal(dashboard.payments.invoices[0].isOverdue, true);
  assert.equal(dashboard.payments.invoices[0].overdueDays, 31);
  assert.equal(dashboard.payments.invoices[0].outstandingAmount, 5000);

  const overview = await getPaymentsOverview(ctx.userId, ws);
  assert.equal(overview.summary.outstandingTotal, 5000);
  assert.equal(overview.summary.overdueInvoiceCount, 1);
  assert.equal(overview.summary.overdueAmount, 5000);
  assert.equal(overview.summary.draftReceiptAmount, 1000);
  assert.equal(overview.invoices[0].aging.bucket, '31_60');
  assert.equal(overview.invoices[0].agingLabel, '31-60 days');
  assert.equal(overview.aging.buckets.find((bucket) => bucket.bucket === '31_60')?.overdueAmount, 5000);
  assert.equal(overview.recentReceipts.length, 1);

  const invoiceDetail = await getCommercialInvoice(ctx.userId, ws, invoice.id);
  assert.equal(invoiceDetail.invoice.payments.outstandingAmount, 5000);
  assert.equal(invoiceDetail.invoice.aging.bucket, '31_60');
  assert.equal(invoiceDetail.invoice.aging.overdueDays, 31);
  assert.equal(invoiceDetail.invoice.aging.isOverdue, true);
  assert.equal(invoiceDetail.invoice.agingLabel, '31-60 days');
  assert.equal(invoiceDetail.shipments.length, 2);
  const linkedTransit = invoiceDetail.shipments.find((item) => item.id === transitShipment.id);
  assert.ok(linkedTransit);
  assert.equal(linkedTransit.shippedQuantity, 100);

  // Print data for both shipments.
  const overduePrint = await getShipmentPrintData(ctx.userId, ws, overdueShipment.id);
  assert.equal(overduePrint.shipment.shipmentNo, overdueShipment.shipmentNo);
  assert.equal(overduePrint.shipment.exceptions.length, 1);
  assert.equal(overduePrint.totals.approvedExceptionQuantity, 50);
  assert.equal(overduePrint.totals.allocationCount, 0);
  assert.equal(overduePrint.totals.shipmentCartons, 0);
  assert.equal(overduePrint.totals.cartonSource, 'NONE');
  const transitPrint = await getShipmentPrintData(ctx.userId, ws, transitShipment.id);
  assert.equal(transitPrint.totals.allocatedQuantity, 100);
  assert.equal(transitPrint.totals.allocationCartons, 2);
  assert.equal(transitPrint.totals.allocationCount, 1);
  assert.equal(transitPrint.totals.productionOrderCount, 1);
  assert.equal(transitPrint.totals.shipmentCartons, 5);
  assert.equal(transitPrint.totals.cartonSource, 'SHIPMENT');
  assert.equal(transitPrint.totals.approvedExceptionQuantity, 0);
  assert.equal(
    overduePrint.shipment.allocations.length,
    0
  );
  assert.equal(
    transitPrint.shipment.allocations.some((item) => item.productionOrder.id === productionOrderId),
    true
  );
});

test('Phase 6 isolation: cross-tenant denials, RLS on all tables, least-privilege grants and buying-house coordination', async () => {
  const ctx = await setupWorkspace('FACTORY', 'isolation');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P6-ISO-400', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  const shipment = await createShipment(ctx.userId, ws, {
    orderId,
    mode: 'SEA',
    etd: addDays(today, 10),
    eta: addDays(today, 25),
    allocations: [{ productionOrderId, shippedQuantity: 200, cartons: 2 }]
  });
  const exception = await requestShipmentException(ctx.userId, ws, shipment.id, {
    productionOrderId,
    excessQuantity: 10,
    reason: 'Isolation fixture exception'
  });
  const invoice = await createCommercialInvoice(ctx.userId, ws, {
    orderId,
    issueDate: today,
    dueDate: addDays(today, 30),
    lines: [{ description: 'Isolation fixture garment', quantity: 1000, unitPrice: 5 }]
  });
  await issueCommercialInvoice(ctx.userId, ws, invoice.id, {});
  const receipt = await createPaymentReceipt(ctx.userId, ws, {
    invoiceId: invoice.id,
    amount: 500,
    receivedDate: today
  });

  // Every Phase 6 table has rows for this workspace.
  const tenantCounts = await withTenant(ws, ctx.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE6_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of PHASE6_TABLES) {
    assert.ok((tenantCounts[table] ?? 0) > 0, 'Expected at least one row in ' + table);
  }

  // Without tenant context the application role sees zero rows in every Phase 6 table.
  const app = getAppPrisma();
  for (const table of PHASE6_TABLES) {
    const rows = (await app.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
      count: number;
    }>;
    assert.equal(rows[0]?.count, 0, 'Expected RLS to hide rows from ' + table + ' without context');
  }

  // Second tenant sees none of the first tenant's rows and cannot address them by ID.
  const other = await registerVerified({
    email: 'other-isolation@phase6.test',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Other Isolation Apparel'
  });
  const otherWs = other.workspaceId;
  const otherCounts = await withTenant(otherWs, other.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE6_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of PHASE6_TABLES) {
    assert.equal(otherCounts[table], 0, 'Expected other tenant to see zero rows in ' + table);
  }

  await rejectsWithCode(getShipment(other.userId, otherWs, shipment.id), 'NOT_FOUND');
  await rejectsWithCode(updateShipment(other.userId, otherWs, shipment.id, { notes: 'Cross tenant' }), 'NOT_FOUND');
  await rejectsWithCode(
    updateShipmentAllocations(other.userId, otherWs, shipment.id, {
      allocations: [{ productionOrderId, shippedQuantity: 10 }]
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    changeShipmentStatus(other.userId, otherWs, shipment.id, { status: 'BOOKED' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    requestShipmentException(other.userId, otherWs, shipment.id, {
      productionOrderId,
      excessQuantity: 10,
      reason: 'Cross tenant'
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    decideShipmentException(other.userId, otherWs, exception.id, { decision: 'APPROVED' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    recordShipmentBuyerConfirmation(other.userId, otherWs, shipment.id, { status: 'CONFIRMED' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(getOrderShipmentSummary(other.userId, otherWs, orderId), 'NOT_FOUND');
  await rejectsWithCode(getShipmentPrintData(other.userId, otherWs, shipment.id), 'NOT_FOUND');
  await rejectsWithCode(
    createShipment(other.userId, otherWs, { orderId }),
    'NOT_FOUND'
  );
  await rejectsWithCode(listShipmentTimeline(other.userId, otherWs, shipment.id), 'NOT_FOUND');
  assert.equal((await listShipments(other.userId, otherWs, {})).total, 0);
  assert.equal((await listShipmentOrderOptions(other.userId, otherWs)).length, 0);

  await rejectsWithCode(getCommercialInvoice(other.userId, otherWs, invoice.id), 'NOT_FOUND');
  await rejectsWithCode(
    updateCommercialInvoice(other.userId, otherWs, invoice.id, { notes: 'Cross tenant' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(issueCommercialInvoice(other.userId, otherWs, invoice.id, {}), 'NOT_FOUND');
  await rejectsWithCode(
    cancelCommercialInvoice(other.userId, otherWs, invoice.id, { cancelReason: 'Cross tenant' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    reviseCommercialInvoice(other.userId, otherWs, invoice.id, { reason: 'Cross tenant' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    createCommercialInvoice(other.userId, otherWs, {
      orderId,
      lines: [{ description: 'Cross tenant', quantity: 10, unitPrice: 1 }]
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(listCommercialInvoiceTimeline(other.userId, otherWs, invoice.id), 'NOT_FOUND');
  assert.equal((await listCommercialInvoices(other.userId, otherWs, {})).total, 0);
  assert.equal((await listInvoiceOrderOptions(other.userId, otherWs)).length, 0);

  await rejectsWithCode(
    createPaymentReceipt(other.userId, otherWs, { invoiceId: invoice.id, amount: 10, receivedDate: today }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    updatePaymentReceipt(other.userId, otherWs, receipt.id, { notes: 'Cross tenant' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(confirmPaymentReceipt(other.userId, otherWs, receipt.id), 'NOT_FOUND');
  await rejectsWithCode(
    cancelPaymentReceipt(other.userId, otherWs, receipt.id, { cancelReason: 'Cross tenant' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    uploadDocument(other.userId, otherWs, {
      targetType: 'SHIPMENT',
      targetId: shipment.id,
      title: 'Cross tenant shipment doc',
      category: 'SHIPPING_DOCUMENT',
      fileName: 'cross.pdf',
      mimeType: 'application/pdf',
      content: Buffer.alloc(20, 3)
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    uploadDocument(other.userId, otherWs, {
      targetType: 'COMMERCIAL_INVOICE',
      targetId: invoice.id,
      title: 'Cross tenant invoice doc',
      category: 'COMMERCIAL_INVOICE',
      fileName: 'cross.pdf',
      mimeType: 'application/pdf',
      content: Buffer.alloc(20, 4)
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    uploadDocument(other.userId, otherWs, {
      targetType: 'PAYMENT_RECEIPT',
      targetId: receipt.id,
      title: 'Cross tenant receipt doc',
      category: 'PAYMENT_PROOF',
      fileName: 'cross.pdf',
      mimeType: 'application/pdf',
      content: Buffer.alloc(20, 5)
    }),
    'NOT_FOUND'
  );
  assert.equal((await listPaymentReceipts(other.userId, otherWs, {})).total, 0);
  const otherOverview = await getPaymentsOverview(other.userId, otherWs);
  assert.equal(otherOverview.summary.invoicedTotal, 0);
  assert.equal(otherOverview.summary.outstandingTotal, 0);
  assert.equal(otherOverview.summary.overdueInvoiceCount, 0);
  assert.equal(otherOverview.invoices.length, 0);
  assert.equal(otherOverview.recentReceipts.length, 0);
  assert.deepEqual(await getOperationsRisk(other.userId, otherWs), []);

  assert.equal(await withTenant(otherWs, other.userId, (tx) => tx.shipment.findUnique({ where: { id: shipment.id } })), null);
  assert.equal(
    await withTenant(otherWs, other.userId, (tx) => tx.shipmentAllocation.findFirst({ where: { shipmentId: shipment.id } })),
    null
  );
  assert.equal(
    await withTenant(otherWs, other.userId, (tx) => tx.shipmentException.findUnique({ where: { id: exception.id } })),
    null
  );
  assert.equal(
    await withTenant(otherWs, other.userId, (tx) => tx.commercialInvoice.findUnique({ where: { id: invoice.id } })),
    null
  );
  assert.equal(
    await withTenant(otherWs, other.userId, (tx) => tx.commercialInvoiceLine.findFirst({ where: { invoiceId: invoice.id } })),
    null
  );
  assert.equal(
    await withTenant(otherWs, other.userId, (tx) => tx.paymentReceipt.findUnique({ where: { id: receipt.id } })),
    null
  );

  // Least-privilege grants: parents are never deleted by the application role.
  const privileges = (await getSystemPrisma().$queryRawUnsafe(
    "SELECT has_table_privilege('gmms_app', 'shipments', 'SELECT') AS ship_sel, has_table_privilege('gmms_app', 'shipments', 'INSERT') AS ship_ins, has_table_privilege('gmms_app', 'shipments', 'UPDATE') AS ship_upd, has_table_privilege('gmms_app', 'shipments', 'DELETE') AS ship_del, " +
      "has_table_privilege('gmms_app', 'shipment_allocations', 'SELECT') AS alloc_sel, has_table_privilege('gmms_app', 'shipment_allocations', 'INSERT') AS alloc_ins, has_table_privilege('gmms_app', 'shipment_allocations', 'UPDATE') AS alloc_upd, has_table_privilege('gmms_app', 'shipment_allocations', 'DELETE') AS alloc_del, " +
      "has_table_privilege('gmms_app', 'shipment_exceptions', 'SELECT') AS exc_sel, has_table_privilege('gmms_app', 'shipment_exceptions', 'INSERT') AS exc_ins, has_table_privilege('gmms_app', 'shipment_exceptions', 'UPDATE') AS exc_upd, has_table_privilege('gmms_app', 'shipment_exceptions', 'DELETE') AS exc_del, " +
      "has_table_privilege('gmms_app', 'commercial_invoices', 'SELECT') AS inv_sel, has_table_privilege('gmms_app', 'commercial_invoices', 'INSERT') AS inv_ins, has_table_privilege('gmms_app', 'commercial_invoices', 'UPDATE') AS inv_upd, has_table_privilege('gmms_app', 'commercial_invoices', 'DELETE') AS inv_del, " +
      "has_table_privilege('gmms_app', 'commercial_invoice_lines', 'SELECT') AS line_sel, has_table_privilege('gmms_app', 'commercial_invoice_lines', 'INSERT') AS line_ins, has_table_privilege('gmms_app', 'commercial_invoice_lines', 'UPDATE') AS line_upd, has_table_privilege('gmms_app', 'commercial_invoice_lines', 'DELETE') AS line_del, " +
      "has_table_privilege('gmms_app', 'payment_receipts', 'SELECT') AS rcpt_sel, has_table_privilege('gmms_app', 'payment_receipts', 'INSERT') AS rcpt_ins, has_table_privilege('gmms_app', 'payment_receipts', 'UPDATE') AS rcpt_upd, has_table_privilege('gmms_app', 'payment_receipts', 'DELETE') AS rcpt_del"
  )) as Array<Record<string, boolean>>;
  assert.deepEqual(privileges[0], {
    ship_sel: true,
    ship_ins: true,
    ship_upd: true,
    ship_del: false,
    alloc_sel: true,
    alloc_ins: true,
    alloc_upd: true,
    alloc_del: true,
    exc_sel: true,
    exc_ins: true,
    exc_upd: true,
    exc_del: false,
    inv_sel: true,
    inv_ins: true,
    inv_upd: true,
    inv_del: false,
    line_sel: true,
    line_ins: true,
    line_upd: true,
    line_del: true,
    rcpt_sel: true,
    rcpt_ins: true,
    rcpt_upd: true,
    rcpt_del: false
  });

  const attempts: Array<{ label: string; sql: string }> = [
    { label: 'shipments DELETE', sql: "DELETE FROM \"shipments\" WHERE id = '" + shipment.id + "'::uuid" },
    {
      label: 'shipment_exceptions DELETE',
      sql: "DELETE FROM \"shipment_exceptions\" WHERE id = '" + exception.id + "'::uuid"
    },
    {
      label: 'commercial_invoices DELETE',
      sql: "DELETE FROM \"commercial_invoices\" WHERE id = '" + invoice.id + "'::uuid"
    },
    {
      label: 'payment_receipts DELETE',
      sql: "DELETE FROM \"payment_receipts\" WHERE id = '" + receipt.id + "'::uuid"
    }
  ];
  for (const attempt of attempts) {
    await assert.rejects(
      withTenant(ws, ctx.userId, (tx) => tx.$executeRawUnsafe(attempt.sql)),
      (error: unknown) => {
        assert.match(String((error as Error).message), /permission denied|42501/i, attempt.label);
        return true;
      },
      attempt.label + ' should be denied'
    );
  }
  assert.equal(await getSystemPrisma().shipment.count({ where: { workspaceId: ws } }), 1);
  assert.equal(await getSystemPrisma().shipmentException.count({ where: { workspaceId: ws } }), 1);
  assert.equal(await getSystemPrisma().commercialInvoice.count({ where: { workspaceId: ws } }), 1);
  assert.equal(await getSystemPrisma().paymentReceipt.count({ where: { workspaceId: ws } }), 1);

  // Allocation rows and invoice lines are editable child rows and may be deleted.
  const tempChildRows = await withTenant(ws, ctx.userId, async (tx) => {
    const tempShipment = await tx.shipment.create({
      data: {
        workspaceId: ws,
        orderId,
        shipmentNo: 'SHP-TMP-CHILD',
        status: 'DRAFT'
      }
    });
    const tempAllocation = await tx.shipmentAllocation.create({
      data: {
        workspaceId: ws,
        shipmentId: tempShipment.id,
        orderId,
        productionOrderId,
        shippedQuantity: new Prisma.Decimal(5)
      }
    });
    await tx.shipmentAllocation.delete({ where: { id: tempAllocation.id } });
    const deletedAllocation = await tx.shipmentAllocation.findUnique({ where: { id: tempAllocation.id } });
    const tempLine = await tx.commercialInvoiceLine.create({
      data: {
        workspaceId: ws,
        invoiceId: invoice.id,
        sortOrder: 99,
        description: 'Temporary line',
        quantity: new Prisma.Decimal(1),
        unitPrice: new Prisma.Decimal(0),
        amount: new Prisma.Decimal(0)
      }
    });
    await tx.commercialInvoiceLine.delete({ where: { id: tempLine.id } });
    const deletedLine = await tx.commercialInvoiceLine.findUnique({ where: { id: tempLine.id } });
    return { tempShipmentId: tempShipment.id, deletedAllocation, deletedLine };
  });
  assert.equal(tempChildRows.deletedAllocation, null);
  assert.equal(tempChildRows.deletedLine, null);
  await getSystemPrisma().shipment.delete({ where: { id: tempChildRows.tempShipmentId } });

  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.shipment_created',
    'workflow.shipment_exception_requested',
    'workflow.commercial_invoice_created',
    'workflow.commercial_invoice_issued',
    'workflow.payment_receipt_created'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }

  // Buying-house coordination: allocate two production orders and ship partially/consolidated.
  const bh = await setupWorkspace('BUYING_HOUSE', 'bh-p6');
  const bhOrder = await confirmedOrder(bh, 'P6-BH-500', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.equal(bhOrder.productionOrderId, null);
  await rejectsWithField(
    createShipment(bh.userId, bh.workspaceId, {
      orderId: bhOrder.orderId,
      allocations: [{ productionOrderId: order1ProductionIdDummy(), shippedQuantity: 100 }]
    }),
    'allocations'
  );
  const emptyBhShipment = await createShipment(bh.userId, bh.workspaceId, {
    orderId: bhOrder.orderId,
    etd: addDays(today, 15),
    eta: addDays(today, 30)
  });
  assert.equal(emptyBhShipment.allocationCount, 0);
  await rejectsWithCode(
    changeShipmentStatus(bh.userId, bh.workspaceId, emptyBhShipment.id, { status: 'BOOKED' }),
    'SHIPMENT_HAS_NO_ALLOCATIONS'
  );

  const po1 = await allocateProductionOrder(bh.userId, bh.workspaceId, bhOrder.orderId, {
    factoryId: bh.factoryA,
    quantity: 400,
    factoryPoNo: 'FPO-P6-1',
    shipmentDate: addDays(today, 20)
  });
  const po2 = await allocateProductionOrder(bh.userId, bh.workspaceId, bhOrder.orderId, {
    factoryId: bh.factoryB,
    quantity: 600,
    factoryPoNo: 'FPO-P6-2',
    shipmentDate: addDays(today, 25)
  });
  const bhAllocation = await updateShipmentAllocations(bh.userId, bh.workspaceId, emptyBhShipment.id, {
    allocations: [
      { productionOrderId: po1.id, shippedQuantity: 400, cartons: 4 },
      { productionOrderId: po2.id, shippedQuantity: 300, cartons: 3 }
    ]
  });
  assert.equal(bhAllocation.allocationCount, 2);
  assert.equal(bhAllocation.totalShippedQuantity, 700);
  assert.equal(bhAllocation.totalCartons, 7);
  assert.equal(
    (await updateShipment(bh.userId, bh.workspaceId, emptyBhShipment.id, {
      shipmentType: 'CONSOLIDATED',
      mode: 'SEA',
      blNo: 'BL-BH-1'
    })).changed,
    true
  );
  assert.equal(
    (await changeShipmentStatus(bh.userId, bh.workspaceId, emptyBhShipment.id, { status: 'BOOKED' })).status,
    'BOOKED'
  );
  let bhSummary = await getOrderShipmentSummary(bh.userId, bh.workspaceId, bhOrder.orderId);
  assert.equal(bhSummary.quantity, 1000);
  assert.equal(bhSummary.shippedQuantity, 700);
  assert.equal(bhSummary.balanceQuantity, 300);
  assert.equal(bhSummary.excessQuantity, 0);
  assert.equal(bhSummary.progressPercent, 70);
  assert.equal(bhSummary.status, 'PARTIAL');
  assert.equal(bhSummary.shipmentCount, 1);
  assert.deepEqual(bhSummary.shipmentIds, [emptyBhShipment.id]);
  const bhPo1State = bhSummary.productionOrders.find((item) => item.productionOrderId === po1.id);
  const bhPo2State = bhSummary.productionOrders.find((item) => item.productionOrderId === po2.id);
  assert.ok(bhPo1State);
  assert.ok(bhPo2State);
  assert.equal(bhPo1State.orderedQuantity, 400);
  assert.equal(bhPo1State.shippedQuantity, 400);
  assert.equal(bhPo1State.status, 'SHIPPED');
  assert.equal(bhPo2State.orderedQuantity, 600);
  assert.equal(bhPo2State.shippedQuantity, 300);
  assert.equal(bhPo2State.balanceQuantity, 300);
  assert.equal(bhPo2State.status, 'PARTIAL');

  let bhShipment = await getShipment(bh.userId, bh.workspaceId, emptyBhShipment.id);
  assert.equal(bhShipment.shipment.productionOrderCount, 2);
  assert.equal(bhShipment.shipment.totalShippedQuantity, 700);
  assert.equal(bhShipment.shipment.totalAllocationCartons, 7);
  assert.equal(bhShipment.orderState.shippedQuantity, 700);
  assert.equal(bhShipment.orderState.balanceQuantity, 300);
  assert.equal(bhShipment.orderState.status, 'PARTIAL');
  assert.equal(bhShipment.allocationOptions.length, 2);
  const bhPo2Option = bhShipment.allocationOptions.find((item) => item.productionOrderId === po2.id);
  assert.ok(bhPo2Option);
  assert.equal(bhPo2Option.currentShipmentQuantity, 300);
  assert.equal(bhPo2Option.otherShippedQuantity, 0);
  assert.equal(bhPo2Option.projectedQuantity, 300);
  assert.equal(bhPo2Option.projectedBalanceQuantity, 300);

  const bhSecond = await createShipment(bh.userId, bh.workspaceId, {
    orderId: bhOrder.orderId,
    shipmentType: 'BALANCE',
    etd: addDays(today, 30),
    eta: addDays(today, 45),
    allocations: [{ productionOrderId: po2.id, shippedQuantity: 300, cartons: 3 }]
  });
  assert.equal(bhSecond.totalShippedQuantity, 300);
  await changeShipmentStatus(bh.userId, bh.workspaceId, bhSecond.id, { status: 'BOOKED' });
  bhSummary = await getOrderShipmentSummary(bh.userId, bh.workspaceId, bhOrder.orderId);
  assert.equal(bhSummary.shippedQuantity, 1000);
  assert.equal(bhSummary.balanceQuantity, 0);
  assert.equal(bhSummary.excessQuantity, 0);
  assert.equal(bhSummary.progressPercent, 100);
  assert.equal(bhSummary.status, 'SHIPPED');
  assert.equal(bhSummary.shipmentCount, 2);
  assert.equal(bhSummary.productionOrders.find((item) => item.productionOrderId === po2.id)?.status, 'SHIPPED');
  bhShipment = await getShipment(bh.userId, bh.workspaceId, emptyBhShipment.id);
  assert.equal(bhShipment.orderState.shippedQuantity, 1000);
  assert.equal(bhShipment.orderState.balanceQuantity, 0);
  assert.equal(bhShipment.orderState.status, 'SHIPPED');
  assert.equal(bhShipment.shipment.totalShippedQuantity, 700);
  const bhPo2After = bhShipment.allocationOptions.find((item) => item.productionOrderId === po2.id);
  assert.ok(bhPo2After);
  assert.equal(bhPo2After.otherShippedQuantity, 300);
  assert.equal(bhPo2After.currentShipmentQuantity, 300);
  assert.equal(bhPo2After.projectedQuantity, 600);
  assert.equal(bhPo2After.projectedBalanceQuantity, 0);
  await rejectsWithCode(
    createShipment(bh.userId, bh.workspaceId, {
      orderId: bhOrder.orderId,
      allocations: [{ productionOrderId: po1.id, shippedQuantity: 100 }]
    }),
    'OVER_SHIPMENT_EXCEPTION_REQUIRED'
  );
  const bhPrint = await getShipmentPrintData(bh.userId, bh.workspaceId, emptyBhShipment.id);
  assert.equal(bhPrint.totals.allocatedQuantity, 700);
  assert.equal(bhPrint.totals.allocationCartons, 7);
  assert.equal(bhPrint.totals.productionOrderCount, 2);
  assert.equal(bhPrint.totals.cartonSource, 'ALLOCATIONS');
  assert.equal(
    (await recordShipmentBuyerConfirmation(bh.userId, bh.workspaceId, emptyBhShipment.id, {
      status: 'CONFIRMED'
    })).buyerConfirmationStatus,
    'CONFIRMED'
  );

  const bhInvoice = await createCommercialInvoice(bh.userId, bh.workspaceId, {
    orderId: bhOrder.orderId,
    issueDate: today,
    dueDate: addDays(today, 30),
    lines: [{ description: 'Buying-house order garment', quantity: 1000, unitPrice: 5.5 }]
  });
  assert.equal(bhInvoice.totalAmount, '5500');
  await issueCommercialInvoice(bh.userId, bh.workspaceId, bhInvoice.id, {});
  const bhInvoiceDetail = await getCommercialInvoice(bh.userId, bh.workspaceId, bhInvoice.id);
  assert.equal(bhInvoiceDetail.invoice.status, 'ISSUED');
  assert.equal(bhInvoiceDetail.shipments.length, 2);
  assert.equal(
    bhInvoiceDetail.shipments.find((item) => item.id === emptyBhShipment.id)?.shippedQuantity,
    700
  );

  // Cross-workspace denial between buying-house and factory workspaces.
  await rejectsWithCode(getShipment(bh.userId, bh.workspaceId, shipment.id), 'NOT_FOUND');
  await rejectsWithCode(getCommercialInvoice(bh.userId, bh.workspaceId, invoice.id), 'NOT_FOUND');
  await rejectsWithCode(getShipment(ctx.userId, ws, emptyBhShipment.id), 'NOT_FOUND');
});

function order1ProductionIdDummy(): string {
  return '00000000-0000-4000-8000-000000000001';
}

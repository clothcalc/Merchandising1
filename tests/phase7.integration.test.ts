import { resetSqliteDatabase } from './helpers/test-db';
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma, type TnaActivityStatus } from 'gmms-prisma-sqlite';
import { login, registerAccount, verifyEmail } from '../src/lib/auth/auth-service';
import { getWorkspaceAccess, getUserWorkspaces } from '../src/lib/auth/access';
import { disconnectPrisma, getSystemPrisma } from '../src/lib/prisma';
import { parseStringList } from '../src/lib/db/json-fields';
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
import { getOrder, updateOrder, confirmOrder } from '../src/lib/workflow/orders';
import {
  createShipment,
  changeShipmentStatus,
  recordShipmentBuyerConfirmation
} from '../src/lib/workflow/shipments';
import { createCommercialInvoice, issueCommercialInvoice } from '../src/lib/workflow/commercial-documents';
import { createPaymentReceipt, confirmPaymentReceipt } from '../src/lib/workflow/payments';
import { createProductionPlan, createProductionDailyReport } from '../src/lib/workflow/production';
import { createApprovalRequest } from '../src/lib/workflow/approvals';
import { createSample } from '../src/lib/workflow/samples';
import { createFabricBooking, recordFabricDelivery, createTrimBooking } from '../src/lib/workflow/materials';
import { computeActivityView } from '../src/lib/workflow/tna-calc';
import { getDeliverySignals, getDeliverySignalsIfAllowed } from '../src/lib/dashboard/delivery-signals';
import {
  getPlatformAnalytics,
  getPlatformRole,
  isPlatformAdmin,
  isPlatformStaff
} from '../src/lib/platform/analytics';
import { capabilitiesForRole, roleHasCapability } from '../src/lib/platform/roles';
import {
  deleteUserPermanently,
  deleteWorkspacePermanently,
  exportPlatformActivity,
  extendWorkspaceTrial,
  getPlatformActivityFilterOptions,
  getPlatformWorkspaceOverview,
  getUserDeleteCheck,
  getWorkspaceDeleteCheck,
  grantPlatformStaffRole,
  grantWorkspaceFreeAccess,
  listPlatformActivity,
  listPlatformAudit,
  listPlatformStaff,
  revokePlatformStaffRole,
  setPlatformUserActive,
  setPlatformWorkspaceStatus,
  setWorkspaceTrialEnd
} from '../src/lib/platform/workspaces';
import { buildPlatformActivityCsv } from '../src/lib/platform/activity-csv';
import { writeAudit } from '../src/lib/audit';
import { runBillingJob } from '../src/lib/billing/service';
import { REPORT_CATALOG, isReportKey, getReportDefinition } from '../src/lib/reports/catalog';
import {
  parseReportFilters,
  reportFilterQuery,
  describeFilters,
  presetRange,
  type ReportFilters
} from '../src/lib/reports/filters';
import {
  buildReport,
  buildReportExport,
  loadReportFilterOptions,
  reportExportRows,
  reportTable,
  requireReportAccess
} from '../src/lib/reports/service';
import { exportReportResponse } from '../src/lib/reports/export';
import {
  CurrencyAccumulator,
  buildBucketSeries,
  computeDeliveryPerformance,
  percent,
  weekStart
} from '../src/lib/reports/calc';
import type { ReportBundle } from '../src/lib/reports/types';
import type { ReportTable, ReportRow } from '../src/lib/reports/types';

const PASSWORD = 'CorrectHorse!1';
const MEMBER_PASSWORD = 'MemberPass!2026';
const TIME_ZONE = 'Asia/Dhaka';
const CLOSED_ACTIVITY_STATUSES: TnaActivityStatus[] = ['COMPLETED', 'SKIPPED'];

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
    email: 'owner-' + suffix + '@phase7.test',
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

async function createTestInquiry(
  ctx: Ctx,
  styleNo: string,
  options: { buyerId?: string; currency?: string; merchandiserId?: string } = {}
) {
  return createInquiry(ctx.userId, ctx.workspaceId, {
    buyerId: options.buyerId ?? ctx.buyerId,
    styleNo,
    description: 'Cotton knit T-shirt ' + styleNo,
    categoryId: ctx.categoryId,
    quantity: 1000,
    targetFob: 8.5,
    currency: options.currency ?? 'USD',
    targetDeliveryDate: futureDate(60),
    assignedMerchandiserId: options.merchandiserId ?? ctx.userId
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
  options: {
    buyerId?: string;
    currency?: string;
    merchandiserId?: string;
    confirmationDate?: string;
    shipmentDate?: string;
    deliveryDate?: string;
  } = {}
) {
  const inquiry = await createTestInquiry(ctx, styleNo, options);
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
    orderNo: converted.orderNo,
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

// ---------------------------------------------------------------------------
// Report helpers
// ---------------------------------------------------------------------------

function emptyFilters(): ReportFilters {
  return parseReportFilters({});
}

function tableFor(bundle: ReportBundle, key: string): ReportTable {
  const table = reportTable(bundle, key);
  assert.ok(table, 'Expected report table ' + key);
  return table;
}

function summaryValue(table: ReportTable, label: string): string {
  const item = table.summary.find((entry) => entry.label === label);
  assert.ok(item, 'Expected summary tile "' + label + '" on ' + table.key);
  return item.value;
}

function rowWhere(table: ReportTable, key: string, value: string | number): ReportRow {
  const row = table.rows.find((candidate) => candidate[key] === value);
  assert.ok(row, 'Expected row where ' + key + '=' + String(value) + ' in ' + table.key);
  return row;
}

function currencyTotal(table: ReportTable, currency: string) {
  const totals = table.currencyTotals.find((line) => line.currency === currency);
  assert.ok(totals, 'Expected currency totals for ' + currency + ' on ' + table.key);
  return totals;
}

async function overdueActivitiesByOrder(workspaceId: string, today: string): Promise<Map<string, number>> {
  const rows = await getSystemPrisma().tnaActivity.findMany({ where: { workspaceId } });
  const counts = new Map<string, number>();
  for (const row of rows) {
    const view = computeActivityView({ ...row, dependsOnCodes: parseStringList(row.dependsOnCodes) }, today);
    if (view.derivedStatus === 'OVERDUE') {
      counts.set(row.orderId, (counts.get(row.orderId) ?? 0) + 1);
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Option A fixture: multiple orders, USD + EUR, two merchandisers
// ---------------------------------------------------------------------------

async function seedReportsFixture() {
  const ctx = await setupWorkspace('FACTORY', 'reports');
  const ws = ctx.workspaceId;
  const today = todayString();
  const merch = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch-reports@phase7.test', 'Report Merchandiser');
  const buyer2 = await createBuyer(ctx.userId, ws, {
    code: 'BUY-002',
    name: 'Buyer Two reports',
    paymentTerms: 'TT 30 days'
  });

  // Order A — USD, shipped in full and on time, invoice issued and partly paid.
  const orderA = await confirmedOrder(ctx, 'P7-A', {
    currency: 'USD',
    confirmationDate: today,
    deliveryDate: addDays(today, 60),
    shipmentDate: addDays(today, 60)
  });
  assert.ok(orderA.productionOrderId, 'Order A should have an automatic production order');
  const shipmentA = await createShipment(ctx.userId, ws, {
    orderId: orderA.orderId,
    mode: 'SEA',
    shipmentType: 'FULL',
    etd: addDays(today, 54),
    eta: addDays(today, 70),
    actualShipmentDate: addDays(today, 55),
    allocations: [{ productionOrderId: orderA.productionOrderId, shippedQuantity: 1000, cartons: 10 }]
  });
  await changeShipmentStatus(ctx.userId, ws, shipmentA.id, { status: 'BOOKED' });
  await changeShipmentStatus(ctx.userId, ws, shipmentA.id, { status: 'IN_TRANSIT' });
  await changeShipmentStatus(ctx.userId, ws, shipmentA.id, { status: 'DELIVERED' });
  await recordShipmentBuyerConfirmation(ctx.userId, ws, shipmentA.id, {
    status: 'CONFIRMED',
    confirmedBy: 'Buyer A'
  });
  const invoiceA = await createCommercialInvoice(ctx.userId, ws, {
    orderId: orderA.orderId,
    dueDate: addDays(today, 30),
    lines: [{ description: 'Order A garment', quantity: 1000, unitPrice: 5.5 }]
  });
  await issueCommercialInvoice(ctx.userId, ws, invoiceA.id);
  const receiptA = await createPaymentReceipt(ctx.userId, ws, {
    invoiceId: invoiceA.id,
    amount: 2000,
    receivedDate: today,
    method: 'BANK_TRANSFER',
    reference: 'P7-TT-A'
  });
  await confirmPaymentReceipt(ctx.userId, ws, receiptA.id);

  // Order B — EUR, past the contractual date, unshipped, open invoice.
  const orderB = await confirmedOrder(ctx, 'P7-B', {
    buyerId: buyer2.id,
    currency: 'EUR',
    merchandiserId: merch.userId,
    confirmationDate: today,
    deliveryDate: addDays(today, -10),
    shipmentDate: addDays(today, 40)
  });
  const invoiceB = await createCommercialInvoice(ctx.userId, ws, {
    orderId: orderB.orderId,
    dueDate: addDays(today, 20),
    lines: [{ description: 'Order B garment', quantity: 1000, unitPrice: 5.5 }]
  });
  await issueCommercialInvoice(ctx.userId, ws, invoiceB.id);

  // Order C — USD, in production, partial shipment booked, samples/materials/approvals open.
  const orderC = await confirmedOrder(ctx, 'P7-C', {
    currency: 'USD',
    confirmationDate: today,
    deliveryDate: addDays(today, 30),
    shipmentDate: addDays(today, 30)
  });
  assert.ok(orderC.productionOrderId, 'Order C should have an automatic production order');
  await createProductionPlan(ctx.userId, ws, {
    productionOrderId: orderC.productionOrderId,
    lines: [{ section: 'CUTTING', lineName: 'Cutting Line 1', plannedQuantity: 1000 }]
  });
  await createProductionDailyReport(ctx.userId, ws, {
    productionOrderId: orderC.productionOrderId,
    reportDate: today,
    section: 'CUTTING',
    lineName: 'Cutting Line 1',
    planQuantity: 1000,
    actualQuantity: 400,
    delayReason: 'Line ramp-up'
  });
  await createSample(ctx.userId, ws, {
    orderId: orderC.orderId,
    productionOrderId: orderC.productionOrderId,
    category: 'FIT',
    title: 'Order C fit sample',
    requestDate: today,
    dueDate: addDays(today, 10),
    quantity: 2
  });
  const fabricC = await createFabricBooking(ctx.userId, ws, {
    productionOrderId: orderC.productionOrderId,
    fabricName: 'Cotton jersey',
    requiredQuantity: 100,
    unit: 'kg',
    requiredInHouseDate: addDays(today, 15)
  });
  await recordFabricDelivery(ctx.userId, ws, fabricC.id, {
    deliveryDate: today,
    receivedQuantity: 100,
    acceptedQuantity: 100,
    rejectedQuantity: 0
  });
  const trimC = await createTrimBooking(ctx.userId, ws, {
    productionOrderId: orderC.productionOrderId,
    trimCategory: 'LABEL',
    itemName: 'Care label',
    requiredQuantity: 500,
    unit: 'pcs',
    requiredInHouseDate: addDays(today, 15)
  });
  await createApprovalRequest(ctx.userId, ws, {
    orderId: orderC.orderId,
    type: 'PRICE',
    title: 'Confirm price list',
    deadline: addDays(today, 5),
    submitNow: true
  });
  await createApprovalRequest(ctx.userId, ws, {
    orderId: orderC.orderId,
    type: 'ARTWORK',
    title: 'Approve artwork',
    deadline: addDays(today, -3),
    submitNow: true
  });
  const shipmentC = await createShipment(ctx.userId, ws, {
    orderId: orderC.orderId,
    mode: 'SEA',
    shipmentType: 'PARTIAL',
    etd: addDays(today, 25),
    actualShipmentDate: addDays(today, 25),
    allocations: [{ productionOrderId: orderC.productionOrderId, shippedQuantity: 400, cartons: 4 }]
  });
  await changeShipmentStatus(ctx.userId, ws, shipmentC.id, { status: 'BOOKED' });

  return {
    ctx,
    ws,
    today,
    merch,
    buyer2,
    orderA,
    orderB,
    orderC,
    shipmentA,
    shipmentC,
    invoiceA,
    invoiceB,
    fabricC,
    trimC
  };
}

beforeEach(resetDatabase);

after(async () => {
  await disconnectPrisma();
});

// ---------------------------------------------------------------------------
// Unit-level checks
// ---------------------------------------------------------------------------

test('Phase 7 report building blocks: catalog, filter parsing, currency grouping and delivery math', () => {
  assert.equal(REPORT_CATALOG.length, 17);
  assert.equal(new Set(REPORT_CATALOG.map((report) => report.key)).size, 17);
  const familyCounts: Record<string, number> = { MANAGEMENT: 0, MERCHANDISING: 0, COMMERCIAL: 0 };
  for (const definition of REPORT_CATALOG) {
    familyCounts[definition.family] += 1;
    assert.ok(definition.label.length > 0);
    assert.ok(definition.description.length > 0);
    assert.ok(definition.pdfColumns.length >= 4, 'Expected PDF columns for ' + definition.key);
  }
  assert.deepEqual(familyCounts, { MANAGEMENT: 6, MERCHANDISING: 6, COMMERCIAL: 5 });
  assert.equal(isReportKey('buyer-wise'), true);
  assert.equal(isReportKey('not-a-report'), false);
  assert.equal(getReportDefinition('buyer-wise')?.label, 'Buyer-wise performance');
  assert.equal(getReportDefinition('not-a-report'), null);

  const parsed = parseReportFilters({
    from: '2026-12-01',
    to: '2026-12-31',
    buyerId: 'not-a-uuid',
    merchandiserId: '00000000-0000-4000-8000-000000000000',
    department: '  SEWING ',
    status: 'confirmed',
    search: '  P7-A '
  });
  assert.equal(parsed.buyerId, '');
  assert.equal(parsed.merchandiserId, '00000000-0000-4000-8000-000000000000');
  assert.equal(parsed.department, 'SEWING');
  assert.equal(parsed.search, 'P7-A');
  assert.equal(parsed.status, 'confirmed');

  const swapped = parseReportFilters({ from: '2026-12-31', to: '2026-12-01' });
  assert.equal(swapped.from, '2026-12-01');
  assert.equal(swapped.to, '2026-12-31');
  assert.equal(parseReportFilters({ from: '2026-13-40' }).from, '');

  const query = reportFilterQuery(parsed, { report: 'buyer-wise', format: 'csv' });
  assert.match(query, /from=2026-12-01/);
  assert.match(query, /department=SEWING/);
  assert.match(query, /report=buyer-wise/);
  const roundTrip = parseReportFilters(Object.fromEntries(new URLSearchParams(query.slice(1))));
  assert.equal(roundTrip.search, 'P7-A');
  assert.equal(roundTrip.department, 'SEWING');

  assert.deepEqual(describeFilters(emptyFilters(), {}), ['All records (no filters applied)']);
  const described = describeFilters(
    { ...emptyFilters(), from: '2026-12-01', to: '2026-12-31', buyerId: '00000000-0000-4000-8000-000000000000' },
    { '00000000-0000-4000-8000-000000000000': 'Acme Buyer' }
  );
  assert.deepEqual(described, ['Period: 2026-12-01 to 2026-12-31', 'Buyer: Acme Buyer']);

  assert.deepEqual(presetRange('DAY', '2026-12-15'), { from: '2026-12-15', to: '2026-12-15' });
  assert.deepEqual(presetRange('WEEK', '2026-12-15'), { from: '2026-12-09', to: '2026-12-15' });
  assert.deepEqual(presetRange('MONTH', '2026-12-15'), { from: '2026-12-01', to: '2026-12-15' });
  assert.deepEqual(presetRange('YEAR', '2026-12-15'), { from: '2026-01-01', to: '2026-12-15' });
  assert.deepEqual(presetRange('ALL', '2026-12-15'), { from: '', to: '' });

  assert.equal(percent(1, 3), 33.33);
  assert.equal(percent(5, 0), 0);

  const performance = computeDeliveryPerformance([
    {
      orderId: '1',
      orderNo: 'O1',
      buyerName: 'B',
      factoryName: null,
      merchandiserName: null,
      dueDate: '2026-12-10',
      actualDate: '2026-12-08',
      shippedQuantity: 100,
      orderedQuantity: 100
    },
    {
      orderId: '2',
      orderNo: 'O2',
      buyerName: 'B',
      factoryName: null,
      merchandiserName: null,
      dueDate: '2026-12-10',
      actualDate: '2026-12-13',
      shippedQuantity: 50,
      orderedQuantity: 100
    },
    {
      orderId: '3',
      orderNo: 'O3',
      buyerName: 'B',
      factoryName: null,
      merchandiserName: null,
      dueDate: '2026-12-10',
      actualDate: null,
      shippedQuantity: 0,
      orderedQuantity: 100
    }
  ]);
  assert.equal(performance.totalOrders, 3);
  assert.equal(performance.shippedOrders, 2);
  assert.equal(performance.onTimeCount, 1);
  assert.equal(performance.lateCount, 1);
  assert.equal(performance.onTimePercent, 50);
  assert.equal(performance.averageDelayDays, 3);
  assert.equal(performance.worstDelayDays, 3);
  assert.equal(performance.shipPercent, 50);

  const accumulator = new CurrencyAccumulator();
  accumulator.add('usd', { orderValue: 100, orderCount: 1 });
  accumulator.add('EUR', { orderValue: 50, orderCount: 1 });
  accumulator.add('USD', { orderValue: 25.5, orderCount: 1 });
  const totals = accumulator.totals();
  assert.deepEqual(totals.map((line) => line.currency), ['EUR', 'USD']);
  assert.equal(totals[1].orderValue, 125.5);
  assert.equal(totals[1].orderCount, 2);

  const series = buildBucketSeries(
    [
      { date: '2026-12-01', count: 1 },
      { date: '2026-12-01', count: 1 },
      { date: '2026-12-15', count: 2, quantity: 10 }
    ],
    'WEEK',
    { from: '2026-12-01', to: '2026-12-21' }
  );
  assert.equal(series.length, 3);
  assert.equal(series[0].key, weekStart('2026-12-01'));
  assert.equal(series[0].count, 2);
  assert.equal(series[1].count, 0);
  assert.equal(series[2].quantity, 10);
});

// ---------------------------------------------------------------------------
// Reconciliation with an unbounded filter set
// ---------------------------------------------------------------------------

test('Unbounded reports reconcile with source transactions across every report', async () => {
  const f = await seedReportsFixture();
  const { ctx, ws, today } = f;
  const bundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: emptyFilters() });

  assert.equal(bundle.today, today);
  assert.deepEqual(
    bundle.tables.map((table) => table.key),
    REPORT_CATALOG.map((definition) => definition.key)
  );
  for (const table of bundle.tables) {
    assert.ok(table.title.length > 0, table.key + ' title');
    assert.ok(table.dateBasis.length > 0, table.key + ' dateBasis');
    assert.ok(table.emptyMessage.length > 0, table.key + ' emptyMessage');
    assert.ok(table.columns.length > 0, table.key + ' columns');
    assert.ok(Array.isArray(table.rows), table.key + ' rows');
    for (const row of table.rows) {
      for (const column of table.columns) {
        assert.ok(column.key in row, 'Missing ' + column.key + ' in ' + table.key + ' row');
      }
    }
    assert.equal(reportExportRows(table).header.length, table.columns.length);
  }

  // --- Management: buyer-wise ------------------------------------------------
  const buyerWise = tableFor(bundle, 'buyer-wise');
  assert.equal(buyerWise.rows.length, 2);
  const buyerOneRow = rowWhere(buyerWise, 'buyer', 'Buyer reports');
  assert.equal(buyerOneRow.currency, 'USD');
  assert.equal(buyerOneRow.orders, 2);
  assert.equal(buyerOneRow.orderedQuantity, 2000);
  assert.equal(buyerOneRow.orderValue, 11000);
  assert.equal(buyerOneRow.shippedQuantity, 1400);
  assert.equal(buyerOneRow.onTimePercent, 100);
  assert.equal(buyerOneRow.lateOrders, 0);
  assert.equal(buyerOneRow.openOrders, 2);
  const buyerTwoRow = rowWhere(buyerWise, 'buyer', 'Buyer Two reports');
  assert.equal(buyerTwoRow.currency, 'EUR');
  assert.equal(buyerTwoRow.orders, 1);
  assert.equal(buyerTwoRow.orderedQuantity, 1000);
  assert.equal(buyerTwoRow.orderValue, 5500);
  assert.equal(buyerTwoRow.shippedQuantity, 0);
  assert.equal(buyerTwoRow.onTimePercent, 0);
  assert.equal(buyerTwoRow.lateOrders, 0);
  assert.equal(buyerTwoRow.openOrders, 1);
  assert.deepEqual(buyerWise.currencyTotals, [
    {
      currency: 'EUR',
      orderValue: 5500,
      orderQuantity: 1000,
      orderCount: 1,
      invoicedValue: 0,
      confirmedReceived: 0,
      outstanding: 0
    },
    {
      currency: 'USD',
      orderValue: 11000,
      orderQuantity: 2000,
      orderCount: 2,
      invoicedValue: 0,
      confirmedReceived: 0,
      outstanding: 0
    }
  ]);
  assert.equal(summaryValue(buyerWise, 'Buyers'), '2');
  assert.equal(summaryValue(buyerWise, 'Orders'), '3');
  assert.equal(summaryValue(buyerWise, 'EUR order value'), '5,500.00');
  assert.equal(summaryValue(buyerWise, 'USD order value'), '11,000.00');

  // --- Management: factory-wise ---------------------------------------------
  const factoryWise = tableFor(bundle, 'factory-wise');
  assert.equal(factoryWise.rows.length, 2);
  const usdFactory = rowWhere(factoryWise, 'currency', 'USD');
  assert.equal(usdFactory.productionOrders, 2);
  assert.equal(usdFactory.quantity, 2000);
  assert.equal(usdFactory.value, 9000);
  assert.equal(usdFactory.shippedQuantity, 1400);
  assert.equal(usdFactory.producedQuantity, 400);
  assert.equal(usdFactory.progressPercent, 20);
  assert.equal(usdFactory.lateOrders, 0);
  const eurFactory = rowWhere(factoryWise, 'currency', 'EUR');
  assert.equal(eurFactory.productionOrders, 1);
  assert.equal(eurFactory.quantity, 1000);
  assert.equal(eurFactory.value, 4500);
  assert.equal(eurFactory.shippedQuantity, 0);
  assert.equal(eurFactory.progressPercent, 0);
  assert.equal(eurFactory.lateOrders, 1);
  // factory-wise groups by factory + currency, so one factory with USD and EUR books shows two lines.
  assert.equal(summaryValue(factoryWise, 'Factories'), '2');
  assert.equal(summaryValue(factoryWise, 'Production orders'), '3');
  assert.equal(summaryValue(factoryWise, 'Late production orders'), '1');
  assert.equal(currencyTotal(factoryWise, 'USD').orderValue, 9000);
  assert.equal(currencyTotal(factoryWise, 'EUR').orderValue, 4500);

  // --- Management: merchandiser performance ----------------------------------
  const overdueByOrder = await overdueActivitiesByOrder(ws, today);
  const merchandiserTable = tableFor(bundle, 'merchandiser-performance');
  assert.equal(merchandiserTable.rows.length, 2);
  const ownerRow = rowWhere(merchandiserTable, 'merchandiser', 'Workflow Owner');
  assert.equal(ownerRow.orders, 2);
  assert.equal(ownerRow.openOrders, 2);
  assert.equal(ownerRow.delayedOrders, 0);
  assert.equal(
    ownerRow.overdueActivities,
    (overdueByOrder.get(f.orderA.orderId) ?? 0) + (overdueByOrder.get(f.orderC.orderId) ?? 0)
  );
  const merchRow = rowWhere(merchandiserTable, 'merchandiser', 'Report Merchandiser');
  assert.equal(merchRow.orders, 1);
  assert.equal(merchRow.delayedOrders, 1);
  assert.equal(merchRow.overdueActivities, overdueByOrder.get(f.orderB.orderId) ?? 0);
  assert.equal(summaryValue(merchandiserTable, 'Merchandisers'), '2');
  assert.equal(summaryValue(merchandiserTable, 'Delayed orders'), '1');

  // --- Management: delivery performance --------------------------------------
  const deliveryPerformance = tableFor(bundle, 'delivery-performance');
  assert.equal(deliveryPerformance.rows.length, 3);
  const orderARow = rowWhere(deliveryPerformance, 'orderNo', f.orderA.orderNo);
  assert.equal(orderARow.delayDays, -5);
  assert.equal(orderARow.shippedQuantity, 1000);
  assert.equal(orderARow.orderedQuantity, 1000);
  assert.equal(orderARow.shippedDate, addDays(today, 55));
  assert.equal(summaryValue(deliveryPerformance, 'Orders measured'), '3');
  assert.equal(summaryValue(deliveryPerformance, 'Shipped orders'), '2');
  assert.equal(summaryValue(deliveryPerformance, 'On-time shipment'), '100.00%');
  assert.equal(summaryValue(deliveryPerformance, 'Late orders'), '0');
  assert.equal(summaryValue(deliveryPerformance, 'Shipped quantity'), '1400');
  assert.equal(summaryValue(deliveryPerformance, 'Shipment completion'), '46.67%');

  // --- Management: distressed orders -----------------------------------------
  const distressed = tableFor(bundle, 'distressed-orders');
  const distressedOrderNos = distressed.rows.map((row) => String(row.orderNo));
  assert.ok(distressedOrderNos.includes(f.orderB.orderNo), 'Expected the past-due order B to be distressed');
  assert.ok(!distressedOrderNos.includes(f.orderA.orderNo), 'Fully shipped order A must not be distressed');
  const distressedB = rowWhere(distressed, 'orderNo', f.orderB.orderNo);
  assert.equal(distressedB.overdueDays, 10);
  assert.equal(distressedB.orderedQuantity, 1000);
  assert.equal(distressedB.shippedQuantity, 0);
  const expectedAtRisk = 1 + ((overdueByOrder.get(f.orderC.orderId) ?? 0) > 0 ? 1 : 0);
  assert.equal(Number(summaryValue(distressed, 'At-risk orders')), expectedAtRisk);
  assert.ok(Number(summaryValue(distressed, 'Past contract date')) >= 1);

  // --- Management: pending T&A ---------------------------------------------
  const openTnaCount = await getSystemPrisma().tnaActivity.count({
    where: { workspaceId: ws, status: { notIn: CLOSED_ACTIVITY_STATUSES } }
  });
  assert.ok(openTnaCount > 0, 'Confirming orders should generate T&A activities');
  const pendingTna = tableFor(bundle, 'pending-tna');
  assert.equal(pendingTna.rows.length, openTnaCount);
  assert.equal(summaryValue(pendingTna, 'Open activities'), String(openTnaCount));
  const overdueTnaRows = pendingTna.rows.filter((row) => row.derivedStatus === 'Overdue');
  assert.equal(summaryValue(pendingTna, 'Overdue'), String(overdueTnaRows.length));
  assert.equal(Number(summaryValue(pendingTna, 'Overdue')), [ownerRow.overdueActivities, merchRow.overdueActivities].reduce((total, value) => total + Number(value), 0));

  // --- Merchandising: activity ----------------------------------------------
  const activity = tableFor(bundle, 'activity');
  const activitySum = (key: string) => activity.rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);
  assert.equal(summaryValue(activity, 'Samples'), '1');
  assert.equal(summaryValue(activity, 'Fabric bookings'), '1');
  assert.equal(summaryValue(activity, 'Trim bookings'), '1');
  assert.equal(summaryValue(activity, 'Production reports'), '1');
  assert.equal(summaryValue(activity, 'Produced quantity'), '400');
  assert.equal(summaryValue(activity, 'Shipments'), '2');
  assert.equal(activitySum('samples'), 1);
  assert.equal(activitySum('fabricBookings'), 1);
  assert.equal(activitySum('trimBookings'), 1);
  assert.equal(activitySum('productionReports'), 1);
  assert.equal(activitySum('producedQuantity'), 400);
  assert.equal(activitySum('shipments'), 2);
  assert.equal(activitySum('shippedQuantity'), 1400);

  // --- Merchandising: pending approvals --------------------------------------
  const pendingApprovals = tableFor(bundle, 'pending-approvals');
  assert.equal(pendingApprovals.rows.length, 2);
  assert.equal(pendingApprovals.rows[0].title, 'Approve artwork');
  assert.equal(pendingApprovals.rows[0].overdue, 'Yes');
  assert.equal(pendingApprovals.rows[0].type, 'Artwork');
  assert.equal(pendingApprovals.rows[1].title, 'Confirm price list');
  assert.equal(pendingApprovals.rows[1].overdue, 'No');
  assert.equal(pendingApprovals.rows[1].type, 'Price');
  assert.equal(summaryValue(pendingApprovals, 'Awaiting decision'), '2');
  assert.equal(summaryValue(pendingApprovals, 'Overdue'), '1');

  // --- Merchandising: sample status ------------------------------------------
  const sampleStatus = tableFor(bundle, 'sample-status');
  assert.equal(sampleStatus.rows.length, 1);
  assert.equal(sampleStatus.rows[0].title, 'Order C fit sample');
  assert.equal(sampleStatus.rows[0].category, 'Fit');
  assert.equal(sampleStatus.rows[0].revision, 1);
  assert.equal(sampleStatus.rows[0].requestDate, today);
  assert.equal(sampleStatus.rows[0].status, 'Requested');
  assert.equal(summaryValue(sampleStatus, 'Samples'), '1');
  assert.equal(summaryValue(sampleStatus, 'Open'), '1');
  assert.equal(summaryValue(sampleStatus, 'Overdue'), '0');
  assert.equal(summaryValue(sampleStatus, 'Approved'), '0');

  // --- Merchandising: material status ----------------------------------------
  const materialStatus = tableFor(bundle, 'material-status');
  assert.equal(materialStatus.rows.length, 2);
  const fabricRow = rowWhere(materialStatus, 'type', 'Fabric');
  assert.equal(fabricRow.itemName, 'Cotton jersey');
  assert.equal(fabricRow.requiredQuantity, 100);
  assert.equal(fabricRow.acceptedQuantity, 100);
  assert.equal(fabricRow.shortageQuantity, 0);
  assert.equal(fabricRow.status, 'Delivered');
  const trimRow = rowWhere(materialStatus, 'type', 'Trim');
  assert.equal(trimRow.itemName, 'Care label');
  assert.equal(trimRow.requiredQuantity, 500);
  assert.equal(trimRow.acceptedQuantity, 0);
  assert.equal(trimRow.shortageQuantity, 500);
  assert.equal(trimRow.status, 'Planned');
  assert.equal(summaryValue(materialStatus, 'Bookings'), '2');
  assert.equal(summaryValue(materialStatus, 'Overdue'), '0');
  assert.equal(summaryValue(materialStatus, 'Total shortage'), '500');
  assert.equal(summaryValue(materialStatus, 'Fully delivered'), '1');

  // --- Merchandising: production status --------------------------------------
  const productionStatus = tableFor(bundle, 'production-status');
  assert.equal(productionStatus.rows.length, 3);
  const orderCProduction = rowWhere(productionStatus, 'orderNo', f.orderC.orderNo);
  assert.equal(orderCProduction.quantity, 1000);
  assert.equal(orderCProduction.producedQuantity, 400);
  assert.equal(orderCProduction.shippedQuantity, 400);
  assert.equal(orderCProduction.progressPercent, 40);
  assert.equal(orderCProduction.reportCount, 1);
  const orderAProduction = rowWhere(productionStatus, 'orderNo', f.orderA.orderNo);
  assert.equal(orderAProduction.producedQuantity, 0);
  assert.equal(orderAProduction.shippedQuantity, 1000);
  assert.equal(summaryValue(productionStatus, 'Production orders'), '3');
  assert.equal(summaryValue(productionStatus, 'Ordered quantity'), '3000');
  assert.equal(summaryValue(productionStatus, 'Produced quantity'), '400');
  assert.equal(summaryValue(productionStatus, 'Overall progress'), '13.33%');
  assert.equal(summaryValue(productionStatus, 'Late production orders'), '1');

  // --- Merchandising: shipment status ----------------------------------------
  const shipmentStatus = tableFor(bundle, 'shipment-status');
  assert.equal(shipmentStatus.rows.length, 2);
  const shipmentARow = rowWhere(shipmentStatus, 'shipmentNo', f.shipmentA.shipmentNo);
  assert.equal(shipmentARow.status, 'Delivered');
  assert.equal(shipmentARow.buyerConfirmation, 'Confirmed');
  assert.equal(shipmentARow.shippedQuantity, 1000);
  assert.equal(shipmentARow.cartons, 10);
  const shipmentCRow = rowWhere(shipmentStatus, 'shipmentNo', f.shipmentC.shipmentNo);
  assert.equal(shipmentCRow.status, 'Booked');
  assert.equal(shipmentCRow.buyerConfirmation, 'Pending');
  assert.equal(shipmentCRow.shippedQuantity, 400);
  assert.equal(shipmentCRow.cartons, 4);
  assert.equal(summaryValue(shipmentStatus, 'Shipments'), '2');
  assert.equal(summaryValue(shipmentStatus, 'Shipped quantity'), '1400');
  assert.equal(summaryValue(shipmentStatus, 'Cartons'), '14');
  assert.equal(summaryValue(shipmentStatus, 'Awaiting buyer confirmation'), '1');
  assert.equal(summaryValue(shipmentStatus, 'Cancelled'), '0');

  // --- Commercial: order value ------------------------------------------------
  const orderValue = tableFor(bundle, 'order-value');
  assert.equal(orderValue.rows.length, 3);
  const orderAValueRow = rowWhere(orderValue, 'orderNo', f.orderA.orderNo);
  assert.equal(orderAValueRow.currency, 'USD');
  assert.equal(orderAValueRow.orderValue, 5500);
  assert.equal(orderAValueRow.invoiced, 5500);
  assert.equal(orderAValueRow.collected, 2000);
  assert.equal(orderAValueRow.outstanding, 3500);
  const orderBValueRow = rowWhere(orderValue, 'orderNo', f.orderB.orderNo);
  assert.equal(orderBValueRow.currency, 'EUR');
  assert.equal(orderBValueRow.invoiced, 5500);
  assert.equal(orderBValueRow.collected, 0);
  assert.equal(orderBValueRow.outstanding, 5500);
  const orderCValueRow = rowWhere(orderValue, 'orderNo', f.orderC.orderNo);
  assert.equal(orderCValueRow.invoiced, 0);
  assert.equal(orderCValueRow.collected, 0);
  assert.equal(orderCValueRow.outstanding, 0);
  assert.deepEqual(orderValue.currencyTotals, [
    {
      currency: 'EUR',
      orderValue: 5500,
      orderQuantity: 1000,
      orderCount: 1,
      invoicedValue: 5500,
      confirmedReceived: 0,
      outstanding: 5500
    },
    {
      currency: 'USD',
      orderValue: 11000,
      orderQuantity: 2000,
      orderCount: 2,
      invoicedValue: 5500,
      confirmedReceived: 2000,
      outstanding: 3500
    }
  ]);
  assert.equal(summaryValue(orderValue, 'Orders'), '3');
  assert.equal(summaryValue(orderValue, 'USD outstanding'), '3,500.00');
  assert.equal(summaryValue(orderValue, 'EUR outstanding'), '5,500.00');

  // --- Commercial: buyer-wise sales -------------------------------------------
  const buyerSales = tableFor(bundle, 'buyer-sales');
  assert.equal(buyerSales.rows.length, 2);
  const buyerSalesOne = rowWhere(buyerSales, 'buyer', 'Buyer reports');
  assert.equal(buyerSalesOne.orders, 2);
  assert.equal(buyerSalesOne.orderValue, 11000);
  assert.equal(buyerSalesOne.invoiced, 5500);
  assert.equal(buyerSalesOne.collected, 2000);
  assert.equal(buyerSalesOne.outstanding, 3500);
  assert.equal(buyerSalesOne.collectionPercent, 36.36);
  const buyerSalesTwo = rowWhere(buyerSales, 'buyer', 'Buyer Two reports');
  assert.equal(buyerSalesTwo.orderValue, 5500);
  assert.equal(buyerSalesTwo.invoiced, 5500);
  assert.equal(buyerSalesTwo.collected, 0);
  assert.equal(buyerSalesTwo.outstanding, 5500);
  assert.equal(buyerSalesTwo.collectionPercent, 0);
  assert.equal(summaryValue(buyerSales, 'USD sales'), '11,000.00');
  assert.equal(summaryValue(buyerSales, 'USD collected'), '2,000.00');
  assert.equal(summaryValue(buyerSales, 'EUR sales'), '5,500.00');
  assert.equal(summaryValue(buyerSales, 'EUR collected'), '0.00');
  assert.equal(currencyTotal(buyerSales, 'USD').outstanding, 3500);
  assert.equal(currencyTotal(buyerSales, 'EUR').outstanding, 5500);

  // --- Commercial: outstanding payments --------------------------------------
  const outstanding = tableFor(bundle, 'outstanding-payments');
  assert.equal(outstanding.rows.length, 2);
  const outstandingA = rowWhere(outstanding, 'orderNo', f.orderA.orderNo);
  assert.equal(outstandingA.currency, 'USD');
  assert.equal(outstandingA.total, 5500);
  assert.equal(outstandingA.paid, 2000);
  assert.equal(outstandingA.outstanding, 3500);
  assert.equal(outstandingA.bucket, 'Current');
  const outstandingB = rowWhere(outstanding, 'orderNo', f.orderB.orderNo);
  assert.equal(outstandingB.total, 5500);
  assert.equal(outstandingB.paid, 0);
  assert.equal(outstandingB.outstanding, 5500);
  assert.equal(summaryValue(outstanding, 'Open invoices'), '2');
  assert.equal(summaryValue(outstanding, 'Overdue invoices'), '0');
  assert.equal(summaryValue(outstanding, 'USD outstanding'), '3,500.00');
  assert.equal(summaryValue(outstanding, 'EUR outstanding'), '5,500.00');
  assert.deepEqual(
    outstanding.currencyTotals.map((line) => [line.currency, line.invoicedValue, line.confirmedReceived, line.outstanding]),
    [
      ['EUR', 5500, 0, 5500],
      ['USD', 5500, 2000, 3500]
    ]
  );

  // --- Commercial: shipment value --------------------------------------------
  const shipmentValue = tableFor(bundle, 'shipment-value');
  assert.equal(shipmentValue.rows.length, 2);
  const shipmentValueA = rowWhere(shipmentValue, 'shipmentNo', f.shipmentA.shipmentNo);
  assert.equal(shipmentValueA.currency, 'USD');
  assert.equal(shipmentValueA.shippedQuantity, 1000);
  assert.equal(shipmentValueA.shippedValue, 5500);
  const shipmentValueC = rowWhere(shipmentValue, 'shipmentNo', f.shipmentC.shipmentNo);
  assert.equal(shipmentValueC.shippedQuantity, 400);
  assert.equal(shipmentValueC.shippedValue, 2200);
  assert.equal(currencyTotal(shipmentValue, 'USD').invoicedValue, 7700);
  assert.equal(summaryValue(shipmentValue, 'Shipments'), '2');
  assert.equal(summaryValue(shipmentValue, 'Shipped quantity'), '1400');
  assert.equal(summaryValue(shipmentValue, 'USD shipped value'), '7,700.00');

  // --- Commercial: collection status -----------------------------------------
  const collectionStatus = tableFor(bundle, 'collection-status');
  assert.equal(collectionStatus.rows.length, 2);
  const collectionA = rowWhere(collectionStatus, 'orderNo', f.orderA.orderNo);
  assert.equal(collectionA.total, 5500);
  assert.equal(collectionA.received, 2000);
  assert.equal(collectionA.outstanding, 3500);
  assert.equal(collectionA.collectionPercent, 36.36);
  assert.equal(collectionA.state, 'Open');
  const collectionB = rowWhere(collectionStatus, 'orderNo', f.orderB.orderNo);
  assert.equal(collectionB.total, 5500);
  assert.equal(collectionB.received, 0);
  assert.equal(collectionB.outstanding, 5500);
  assert.equal(collectionB.collectionPercent, 0);
  assert.equal(summaryValue(collectionStatus, 'Invoices'), '2');
  assert.equal(summaryValue(collectionStatus, 'Fully collected'), '0');
  assert.equal(summaryValue(collectionStatus, 'Overdue'), '0');
  assert.equal(summaryValue(collectionStatus, 'USD collected'), '2,000.00 of 5,500.00');
  assert.equal(summaryValue(collectionStatus, 'EUR collected'), '0.00 of 5,500.00');

  // --- Filter option lists ---------------------------------------------------
  const options = await loadReportFilterOptions(ctx.userId, ws);
  assert.equal(options.buyers.length, 2);
  assert.equal(options.factories.length, 2);
  assert.equal(options.orders.length, 3);
  assert.equal(options.merchandisers.length >= 2, true);
  assert.ok(options.merchandisers.some((member) => member.id === f.merch.userId));
  assert.equal(options.families.length, 3);
  assert.deepEqual(
    options.families.map((family) => family.reports.length),
    [6, 6, 5]
  );
  assert.equal(options.statuses.length, 9);
  assert.ok(options.departments.length > 0);
});

// ---------------------------------------------------------------------------
// Narrowed filters
// ---------------------------------------------------------------------------

test('Narrowed filters scope every report to the matching subset', async () => {
  const f = await seedReportsFixture();
  const { ctx, ws, today } = f;

  // Buyer filter — only buyer two's order B (EUR).
  const buyerFilters: ReportFilters = { ...emptyFilters(), buyerId: f.buyer2.id };
  const buyerBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: buyerFilters });
  assert.equal(buyerBundle.labels[f.buyer2.id], 'Buyer Two reports');
  const buyerWise = tableFor(buyerBundle, 'buyer-wise');
  assert.equal(buyerWise.rows.length, 1);
  assert.equal(buyerWise.rows[0].buyer, 'Buyer Two reports');
  assert.equal(buyerWise.rows[0].orderValue, 5500);
  assert.deepEqual(buyerWise.currencyTotals.map((line) => line.currency), ['EUR']);
  const orderValueBuyer = tableFor(buyerBundle, 'order-value');
  assert.equal(orderValueBuyer.rows.length, 1);
  assert.equal(orderValueBuyer.rows[0].orderNo, f.orderB.orderNo);
  assert.equal(summaryValue(orderValueBuyer, 'Orders'), '1');
  assert.equal(tableFor(buyerBundle, 'factory-wise').rows.length, 1);
  assert.equal(tableFor(buyerBundle, 'merchandiser-performance').rows.length, 1);
  assert.equal(tableFor(buyerBundle, 'sample-status').rows.length, 0);
  assert.equal(tableFor(buyerBundle, 'material-status').rows.length, 0);
  assert.equal(tableFor(buyerBundle, 'shipment-status').rows.length, 0);
  assert.equal(tableFor(buyerBundle, 'pending-approvals').rows.length, 0);
  assert.equal(tableFor(buyerBundle, 'pending-approvals').emptyMessage.length > 0, true);

  // Date range binds to each report's natural date field: orders A and C only.
  const rangeFilters: ReportFilters = { ...emptyFilters(), from: addDays(today, 1), to: addDays(today, 70) };
  const rangeBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: rangeFilters });
  const rangeOrderValue = tableFor(rangeBundle, 'order-value');
  assert.deepEqual(
    rangeOrderValue.rows.map((row) => row.orderNo).sort(),
    [f.orderA.orderNo, f.orderC.orderNo].sort()
  );
  const rangeBuyerWise = tableFor(rangeBundle, 'buyer-wise');
  assert.equal(rangeBuyerWise.rows.length, 1);
  assert.equal(rangeBuyerWise.rows[0].orders, 2);
  assert.deepEqual(rangeBuyerWise.currencyTotals.map((line) => line.currency), ['USD']);
  const rangeDistressed = tableFor(rangeBundle, 'distressed-orders');
  assert.ok(!rangeDistressed.rows.some((row) => row.orderNo === f.orderB.orderNo));
  const rangeShipments = tableFor(rangeBundle, 'shipment-status');
  assert.equal(rangeShipments.rows.length, 2);

  // Merchandiser filter — only the invited merchandiser's order B.
  const merchFilters: ReportFilters = { ...emptyFilters(), merchandiserId: f.merch.userId };
  const merchBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: merchFilters });
  assert.equal(merchBundle.labels[f.merch.userId], 'Report Merchandiser');
  assert.deepEqual(
    tableFor(merchBundle, 'order-value').rows.map((row) => row.orderNo),
    [f.orderB.orderNo]
  );
  const merchPerf = tableFor(merchBundle, 'merchandiser-performance');
  assert.equal(merchPerf.rows.length, 1);
  assert.equal(merchPerf.rows[0].merchandiser, 'Report Merchandiser');

  // Order filter — a single order drives every order-scoped report.
  const orderFilters: ReportFilters = { ...emptyFilters(), orderId: f.orderA.orderId };
  const orderBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: orderFilters });
  const singleOrderValue = tableFor(orderBundle, 'order-value');
  assert.equal(singleOrderValue.rows.length, 1);
  assert.equal(singleOrderValue.rows[0].orderNo, f.orderA.orderNo);
  assert.equal(singleOrderValue.rows[0].collected, 2000);
  assert.equal(tableFor(orderBundle, 'shipment-status').rows.length, 1);
  assert.equal(tableFor(orderBundle, 'production-status').rows.length, 1);
  assert.equal(tableFor(orderBundle, 'material-status').rows.length, 0);
  assert.equal(tableFor(orderBundle, 'sample-status').rows.length, 0);
  const singleBuyerWise = tableFor(orderBundle, 'buyer-wise');
  assert.equal(singleBuyerWise.rows.length, 1);
  assert.equal(singleBuyerWise.rows[0].orders, 1);
  assert.equal(singleBuyerWise.rows[0].orderValue, 5500);

  // Status filter — all fixture orders remain CONFIRMED; a status nobody has returns nothing.
  const confirmed: ReportFilters = { ...emptyFilters(), status: 'CONFIRMED' };
  const confirmedBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: confirmed });
  assert.equal(tableFor(confirmedBundle, 'order-value').rows.length, 3);
  const shippedOnly: ReportFilters = { ...emptyFilters(), status: 'SHIPPED' };
  const shippedBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: shippedOnly });
  const emptyOrderValue = tableFor(shippedBundle, 'order-value');
  assert.equal(emptyOrderValue.rows.length, 0);
  assert.ok(emptyOrderValue.emptyMessage.length > 0);

  // Department filter — narrows T&A activities only.
  const departments = await getSystemPrisma().tnaActivity.findMany({
    where: { workspaceId: ws },
    select: { department: true },
    distinct: ['department']
  });
  const department = departments[0]?.department;
  assert.ok(department, 'Expected generated T&A activities with departments');
  const departmentFilters: ReportFilters = { ...emptyFilters(), department };
  const departmentBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: departmentFilters });
  const pendingTna = tableFor(departmentBundle, 'pending-tna');
  assert.ok(pendingTna.rows.length > 0);
  assert.equal(
    pendingTna.rows.every((row) => row.department === department),
    true
  );
  const expectedDepartmentCount = await getSystemPrisma().tnaActivity.count({
    where: { workspaceId: ws, department, status: { notIn: CLOSED_ACTIVITY_STATUSES } }
  });
  assert.equal(pendingTna.rows.length, expectedDepartmentCount);

  // Search filter — matches the order style number.
  const searchFilters: ReportFilters = { ...emptyFilters(), search: 'P7-B' };
  const searchBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: searchFilters });
  assert.deepEqual(
    tableFor(searchBundle, 'order-value').rows.map((row) => row.orderNo),
    [f.orderB.orderNo]
  );
});

// ---------------------------------------------------------------------------
// Screen/export parity, export files and audit rows
// ---------------------------------------------------------------------------

test('Screen tables and exports agree; CSV, XLSX and PDF exports are audited', async () => {
  const f = await seedReportsFixture();
  const { ctx, ws } = f;

  // Parity for every catalog report under a narrowed filter set.
  const filters: ReportFilters = { ...emptyFilters(), buyerId: f.ctx.buyerId };
  const screenBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters });
  for (const definition of REPORT_CATALOG) {
    const screenTable = tableFor(screenBundle, definition.key);
    const exported = await buildReportExport({
      userId: ctx.userId,
      workspaceId: ws,
      key: definition.key,
      filters
    });
    assert.ok(exported.table, 'Expected export table for ' + definition.key);
    assert.equal(exported.table.title, screenTable.title);
    assert.deepEqual(exported.table.rows, screenTable.rows);
    assert.deepEqual(exported.table.currencyTotals, screenTable.currencyTotals);
    const { header, rows, footer } = reportExportRows(exported.table);
    assert.deepEqual(header, exported.table.columns.map((column) => column.label));
    assert.equal(rows.length, exported.table.rows.length);
    for (const row of rows) {
      assert.equal(row.length, header.length);
      assert.equal(row.every((cell) => typeof cell === 'string'), true);
    }
    assert.equal(footer.length, exported.table.currencyTotals.length);
  }

  // CSV export with filters → meta header, rows and an audit row.
  const csvResponse = await exportReportResponse({
    workspaceId: ws,
    userId: ctx.userId,
    params: { report: 'order-value', format: 'csv', buyerId: f.buyer2.id }
  });
  assert.equal(csvResponse.status, 200);
  assert.match(csvResponse.headers.get('content-type') ?? '', /text\/csv/);
  assert.match(
    csvResponse.headers.get('content-disposition') ?? '',
    /filename="gmms-report-order-value-\d{4}-\d{2}-\d{2}\.csv"/
  );
  const csvText = await csvResponse.text();
  assert.ok(csvText.includes('Order value'));
  assert.ok(csvText.includes('Order delivery date'));
  assert.ok(csvText.includes('Buyer: Buyer Two reports'));
  assert.ok(csvText.includes('Generated at'));
  assert.ok(csvText.includes('5,500.00'));
  assert.ok(csvText.includes(f.orderB.orderNo));
  assert.ok(!csvText.includes(f.orderA.orderNo));

  const exportedAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'report.exported' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(exportedAudit);
  const exportedData = exportedAudit.afterData as Record<string, unknown>;
  assert.equal(exportedData.report, 'order-value');
  assert.equal(exportedData.title, 'Order value');
  assert.equal(exportedData.format, 'csv');
  assert.equal(exportedData.outcome, 'SUCCESS');
  assert.equal(exportedData.rowCount, 1);
  assert.deepEqual(exportedData.filters, ['Buyer: Buyer Two reports']);

  // XLSX export → spreadsheet bytes.
  const xlsxResponse = await exportReportResponse({
    workspaceId: ws,
    userId: ctx.userId,
    params: { report: 'buyer-wise', format: 'xlsx' }
  });
  assert.equal(xlsxResponse.status, 200);
  assert.match(
    xlsxResponse.headers.get('content-disposition') ?? '',
    /filename="gmms-report-buyer-wise-\d{4}-\d{2}-\d{2}\.xlsx"/
  );
  assert.match(xlsxResponse.headers.get('content-type') ?? '', /spreadsheetml/);
  const xlsxBytes = new Uint8Array(await xlsxResponse.arrayBuffer());
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);

  // PDF export → PDF bytes.
  const pdfResponse = await exportReportResponse({
    workspaceId: ws,
    userId: ctx.userId,
    params: { report: 'collection-status', format: 'pdf' }
  });
  assert.equal(pdfResponse.status, 200);
  assert.match(
    pdfResponse.headers.get('content-disposition') ?? '',
    /filename="gmms-report-collection-status-\d{4}-\d{2}-\d{2}\.pdf"/
  );
  assert.match(pdfResponse.headers.get('content-type') ?? '', /application\/pdf/);
  const pdfText = await pdfResponse.text();
  assert.ok(pdfText.startsWith('%PDF'));

  const formats = await getSystemPrisma().auditLog.findMany({
    where: { workspaceId: ws, action: 'report.exported' },
    select: { afterData: true }
  });
  const exportedFormats = formats.map((row) => (row.afterData as Record<string, unknown>).format);
  for (const format of ['csv', 'xlsx', 'pdf']) {
    assert.ok(exportedFormats.includes(format), 'Expected a success audit row for ' + format);
  }

  // Unknown report → 400 with a failure audit row.
  const unknownResponse = await exportReportResponse({
    workspaceId: ws,
    userId: ctx.userId,
    params: { report: 'not-a-report', format: 'csv' }
  });
  assert.equal(unknownResponse.status, 400);
  assert.equal(await unknownResponse.text(), 'Unknown report.');
  const failedAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'report.export_failed' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(failedAudit);
  const failedData = failedAudit.afterData as Record<string, unknown>;
  assert.equal(failedData.report, 'not-a-report');
  assert.equal(failedData.outcome, 'FAILED');
  assert.equal(failedData.reason, 'Unknown report key');

  // Unauthenticated export → 401 and no new audit rows.
  const auditCountBefore = await getSystemPrisma().auditLog.count({ where: { workspaceId: ws } });
  const unauthResponse = await exportReportResponse({
    workspaceId: ws,
    userId: null,
    params: { report: 'buyer-wise', format: 'csv' }
  });
  assert.equal(unauthResponse.status, 401);
  assert.equal(await unauthResponse.text(), 'Unauthorized');
  const auditCountAfter = await getSystemPrisma().auditLog.count({ where: { workspaceId: ws } });
  assert.equal(auditCountAfter, auditCountBefore);
});

// ---------------------------------------------------------------------------
// Tenant isolation and permission gates
// ---------------------------------------------------------------------------

test('Reports stay tenant-scoped and require the reports feature for read and export', async () => {
  const f = await seedReportsFixture();
  const { ctx, ws, today } = f;

  const other = await setupWorkspace('BUYING_HOUSE', 'other');
  const otherOrder = await confirmedOrder(other, 'P7-X', {
    confirmationDate: today,
    deliveryDate: addDays(today, 20),
    shipmentDate: addDays(today, 20)
  });
  assert.ok(otherOrder.orderNo);

  const otherBundle = await buildReport({
    userId: other.userId,
    workspaceId: other.workspaceId,
    filters: emptyFilters()
  });
  const otherBuyerWise = tableFor(otherBundle, 'buyer-wise');
  assert.equal(otherBuyerWise.rows.length, 1);
  assert.equal(otherBuyerWise.rows[0].buyer, 'Buyer other');
  assert.equal(otherBuyerWise.rows[0].orders, 1);
  assert.equal(otherBuyerWise.rows.some((row) => row.buyer === 'Buyer reports'), false);
  assert.equal(tableFor(otherBundle, 'order-value').rows.length, 1);
  assert.equal(tableFor(otherBundle, 'order-value').rows[0].orderNo, otherOrder.orderNo);

  // The first workspace never sees the second workspace's order (order numbers are
  // generated per workspace, so isolation is checked through row counts and money).
  const firstBundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: emptyFilters() });
  const firstOrderValue = tableFor(firstBundle, 'order-value');
  assert.equal(firstOrderValue.rows.length, 3);
  assert.equal(currencyTotal(firstOrderValue, 'USD').orderValue, 11000);
  assert.equal(currencyTotal(firstOrderValue, 'EUR').orderValue, 5500);
  assert.equal(tableFor(firstBundle, 'buyer-wise').rows.some((row) => row.buyer === 'Buyer other'), false);

  // Cross-tenant report reads and exports are refused.
  await rejectsWithCode(
    buildReport({ userId: ctx.userId, workspaceId: other.workspaceId, filters: emptyFilters() }),
    'NOT_FOUND'
  );
  const crossExport = await exportReportResponse({
    workspaceId: other.workspaceId,
    userId: ctx.userId,
    params: { report: 'buyer-wise', format: 'csv' }
  });
  assert.equal(crossExport.status, 404);

  // A member without report.read is refused with 403 before any data is read.
  await requireReportAccess(ctx.userId, ws);
  await setPlanFeature(ws, 'module.reports', { enabled: false });
  await rejectsWithCode(
    buildReport({ userId: ctx.userId, workspaceId: ws, filters: emptyFilters() }),
    'FEATURE_NOT_ENABLED'
  );
  const deniedExport = await exportReportResponse({
    workspaceId: ws,
    userId: ctx.userId,
    params: { report: 'buyer-wise', format: 'csv' }
  });
  assert.equal(deniedExport.status, 402);
  const failedAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'report.export_failed' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(failedAudit);
  const failedData = failedAudit.afterData as Record<string, unknown>;
  assert.equal(failedData.report, 'buyer-wise');
  assert.equal(failedData.outcome, 'FAILED');
  assert.ok(String(failedData.reason).includes('module.reports'));

  // Restoring the feature restores access.
  await setPlanFeature(ws, 'module.reports', { enabled: true });
  const restored = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: emptyFilters() });
  assert.equal(tableFor(restored, 'order-value').rows.length, 3);
});

// ---------------------------------------------------------------------------
// Dashboard delivery signals
// ---------------------------------------------------------------------------

test('Dashboard delivery signals match report definitions and drill down to existing records', async () => {
  const f = await seedReportsFixture();
  const { ctx, ws, today } = f;
  const access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  const signals = await getDeliverySignals(access);

  assert.equal(signals.today, today);
  // Two shipped orders inside the on-time window, both shipped before the due date.
  assert.equal(signals.onTimeMeasured, 2);
  assert.equal(signals.onTimeLate, 0);
  assert.equal(signals.onTimePercent, 100);

  const bundle = await buildReport({ userId: ctx.userId, workspaceId: ws, filters: emptyFilters() });
  const deliveryPerformance = tableFor(bundle, 'delivery-performance');
  assert.equal(summaryValue(deliveryPerformance, 'On-time shipment'), signals.onTimePercent.toFixed(2) + '%');

  // Delayed order drill-down resolves to order B.
  assert.equal(signals.delayedOrderCount, 1);
  assert.equal(signals.delayedOrders.length, 1);
  assert.equal(signals.delayedOrders[0].orderId, f.orderB.orderId);
  assert.equal(signals.delayedOrders[0].orderNo, f.orderB.orderNo);
  assert.equal(signals.delayedOrders[0].overdueDays, 10);
  assert.equal(signals.delayedOrders[0].orderedQuantity, 1000);
  assert.equal(signals.delayedOrders[0].shippedQuantity, 0);
  const drillTarget = await getSystemPrisma().order.findFirst({
    where: { id: signals.delayedOrders[0].orderId, workspaceId: ws },
    select: { id: true }
  });
  assert.ok(drillTarget, 'Expected the delayed-order drill-down target to exist');

  // Overdue activities are recomputed from the same definition as pending-tna.
  const dbActivities = await getSystemPrisma().tnaActivity.findMany({ where: { workspaceId: ws } });
  const overdue = dbActivities.filter(
    (row) => computeActivityView({ ...row, dependsOnCodes: parseStringList(row.dependsOnCodes) }, today).derivedStatus === 'OVERDUE'
  );
  assert.equal(signals.overdueActivityCount, overdue.length);
  assert.equal(signals.overdueActivities.length <= 5, true);
  for (const entry of signals.overdueActivities) {
    assert.ok(dbActivities.some((row) => row.id === entry.activityId), 'Drill-down activity must exist');
    assert.ok(entry.overdueDays > 0);
  }
  const pendingTna = tableFor(bundle, 'pending-tna');
  assert.equal(
    summaryValue(pendingTna, 'Overdue'),
    String(signals.overdueActivityCount)
  );

  assert.equal(signals.pendingApprovalCount, 2);
  assert.equal(signals.pendingApprovalOverdueCount, 1);

  // Allowed for a member with order.read and the module features enabled.
  const allowed = await getDeliverySignalsIfAllowed(access);
  assert.ok(allowed);

  // Hidden when both linked modules are disabled.
  await setPlanFeature(ws, 'module.orders', { enabled: false });
  await setPlanFeature(ws, 'module.reports', { enabled: false });
  const reducedAccess = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(reducedAccess);
  assert.equal(await getDeliverySignalsIfAllowed(reducedAccess), null);
});

// ---------------------------------------------------------------------------
// Platform analytics
// ---------------------------------------------------------------------------

test('Platform analytics stays behind the SUPER_ADMIN gate and defines MRR/ARR consistently', async () => {
  const f = await seedReportsFixture();
  assert.equal(await isPlatformAdmin(f.ctx.userId), false);

  // resetDatabase seeds the platform administrator from the test env.
  const seededAdmin = await getSystemPrisma().user.findUnique({ where: { email: 'admin@gmms.local' } });
  assert.ok(seededAdmin, 'Expected the seeded platform administrator');
  assert.equal(await isPlatformAdmin(seededAdmin.id), true);

  const subscription = await getSystemPrisma().subscription.findFirst({ where: { workspaceId: f.ws } });
  assert.ok(subscription);
  const prices = await getSystemPrisma().planPrice.findMany({ where: { planVersionId: subscription.planVersionId } });
  const monthly = prices.find((price) => price.billingInterval === 'MONTHLY' && price.currency === 'USD');
  const yearly = prices.find((price) => price.billingInterval === 'YEARLY' && price.currency === 'USD');
  assert.ok(monthly && yearly);
  await getSystemPrisma().planPrice.update({ where: { id: monthly.id }, data: { amount: new Prisma.Decimal('100.0000') } });
  await getSystemPrisma().planPrice.update({ where: { id: yearly.id }, data: { amount: new Prisma.Decimal('1200.0000') } });
  await getSystemPrisma().subscription.update({
    where: { id: subscription.id },
    data: {
      currentPlanPriceId: monthly.id,
      seatQuantity: 5,
      billingInterval: 'MONTHLY',
      status: 'ACTIVE',
      currency: 'USD'
    }
  });

  let analytics = await getPlatformAnalytics();
  assert.ok(analytics.totals.workspaceCount >= 1);
  assert.ok(analytics.totals.activeSubscriptions >= 1);
  assert.ok(analytics.totals.paidSeats >= 5);
  const usd = analytics.mrrByCurrency.find((line) => line.currency === 'USD');
  assert.ok(usd);
  assert.equal(usd.mrr, 500);
  assert.equal(usd.arr, 6000);
  assert.ok(usd.subscriptionCount >= 1);
  const planLine = analytics.revenueByPlan.find((line) => line.currency === 'USD');
  assert.ok(planLine);
  assert.equal(planLine.mrr, 500);
  assert.equal(planLine.arr, 6000);
  assert.equal(planLine.seats, 5);
  assert.ok(analytics.notes.some((note) => note.includes('MRR')));
  assert.equal(analytics.churn.windowDays, 30);

  // Yearly prices are normalised to a month before seats are applied.
  await getSystemPrisma().subscription.update({
    where: { id: subscription.id },
    data: { currentPlanPriceId: yearly.id, seatQuantity: 4, billingInterval: 'YEARLY' }
  });
  analytics = await getPlatformAnalytics();
  const yearlyUsd = analytics.mrrByCurrency.find((line) => line.currency === 'USD');
  assert.ok(yearlyUsd);
  assert.equal(yearlyUsd.mrr, 400);
  assert.equal(yearlyUsd.arr, 4800);
});

// ---------------------------------------------------------------------------
// Platform workspace administration (Super Admin)
// ---------------------------------------------------------------------------

async function seededPlatformAdmin() {
  const admin = await getSystemPrisma().user.findUnique({ where: { email: 'admin@gmms.local' } });
  assert.ok(admin, 'Expected the seeded platform administrator');
  return admin;
}

test('Platform workspace overview reports registered users, signups and workspace types', async () => {
  const owner = await registerVerified({
    email: 'owner-overview@phase7.test',
    name: 'Overview Owner',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Overview Knit Ltd'
  });
  // Unverified self-signup should count in totals and unverified, but not verified.
  await registerAccount({
    name: 'Pending Signup',
    email: 'pending-overview@phase7.test',
    password: PASSWORD,
    accountType: 'INDIVIDUAL',
    mode: 'FACTORY',
    countryCode: 'BD',
    baseCurrency: 'USD',
    timezone: TIME_ZONE
  });

  const now = new Date();
  const overview = await getPlatformWorkspaceOverview(now);
  assert.equal(overview.signupWindowDays, 30);
  assert.equal(overview.users.total, 3, 'seeded admin + verified owner + unverified signup');
  assert.equal(overview.users.verified, 2);
  assert.equal(overview.users.unverified, 1);
  assert.equal(overview.users.newLast30Days, 3);
  assert.equal(overview.users.newVerifiedLast30Days, 2);
  assert.equal(overview.workspaces.company, 1);
  assert.equal(overview.workspaces.personal, 2, 'one personal workspace per registered account');
  assert.equal(overview.workspaces.trialing, 3);

  const companyRow = overview.rows.find((row) => row.workspaceId === owner.workspaceId);
  assert.ok(companyRow, 'Expected the company workspace in the overview');
  assert.equal(companyRow.type, 'COMPANY');
  assert.equal(companyRow.mode, 'FACTORY');
  assert.equal(companyRow.name, 'Overview Knit Ltd');
  assert.equal(companyRow.ownerEmail, 'owner-overview@phase7.test');
  assert.equal(companyRow.memberCount, 1);
  assert.ok(companyRow.subscription);
  assert.equal(companyRow.subscription.effectiveStatus, 'TRIALING');
  assert.ok(companyRow.subscription.trialEnd, 'Expected a trial end date on the workspace list');
  assert.equal(companyRow.subscription.assignedSeats, 1);
  assert.equal(companyRow.subscription.seatQuantity, 5);

  const unverifiedUser = await getSystemPrisma().user.findUnique({
    where: { email: 'pending-overview@phase7.test' }
  });
  assert.ok(unverifiedUser);
  const personalRow = overview.rows.find(
    (row) => row.type === 'PERSONAL' && row.ownerEmail === 'pending-overview@phase7.test'
  );
  assert.ok(personalRow, 'Expected the unverified signup personal workspace');
  assert.equal(personalRow.subscription?.effectiveStatus, 'TRIALING');

  // Signup window counts only accounts created within the window.
  const future = new Date(now.getTime() + 40 * 24 * 60 * 60 * 1000);
  const laterOverview = await getPlatformWorkspaceOverview(future);
  assert.equal(laterOverview.users.newLast30Days, 0);
  assert.equal(laterOverview.users.total, 3);
});

test('Trial extension actions enforce SUPER_ADMIN, name the rule and log subscription events and audit entries', async () => {
  const owner = await registerVerified({
    email: 'owner-trial@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Trial Apparel'
  });
  const ws = owner.workspaceId;
  const admin = await seededPlatformAdmin();
  const before = await getSystemPrisma().subscription.findFirst({ where: { workspaceId: ws } });
  assert.ok(before);
  assert.ok(before.trialEnd);

  // Non-admins and inactive assignments are refused.
  await rejectsWithCode(extendWorkspaceTrial(owner.userId, ws, { days: 7 }), 'FORBIDDEN');
  await rejectsWithCode(setWorkspaceTrialEnd(owner.userId, ws, { trialEndDate: '2027-12-31' }), 'FORBIDDEN');
  await rejectsWithCode(grantWorkspaceFreeAccess(owner.userId, ws), 'FORBIDDEN');

  // Only the listed presets are accepted.
  await assert.rejects(
    extendWorkspaceTrial(admin.id, ws, { days: 10 }),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, 'VALIDATION_ERROR');
      assert.match((error as Error).message, /Choose 7, 14 or 30 days/);
      assert.match((error as { fieldErrors?: Record<string, string> }).fieldErrors?.days ?? '', /Choose 7, 14 or 30 days/);
      return true;
    }
  );

  // Extending a live trial adds days on top of the current trial end.
  const extended = await extendWorkspaceTrial(admin.id, ws, { days: 7 }, new Date());
  assert.equal(extended.changed, true);
  assert.equal(extended.status, 'TRIALING');
  assert.ok(extended.trialEnd);
  const addedDays = Math.round((extended.trialEnd.getTime() - before.trialEnd.getTime()) / (24 * 60 * 60 * 1000));
  assert.equal(addedDays, 7);

  const afterExtend = await getSystemPrisma().subscription.findFirst({ where: { workspaceId: ws } });
  assert.ok(afterExtend);
  assert.equal(afterExtend.status, 'TRIALING');
  assert.equal(afterExtend.trialEnd?.toISOString(), extended.trialEnd.toISOString());
  const extendEvent = await getSystemPrisma().subscriptionEvent.findFirst({
    where: { workspaceId: ws, eventType: 'TRIAL_EXTENDED' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(extendEvent);
  assert.equal(extendEvent.actorUserId, admin.id);
  assert.equal(extendEvent.fromStatus, 'TRIALING');
  assert.equal(extendEvent.toStatus, 'TRIALING');
  assert.equal((extendEvent.metadata as Record<string, unknown>).mode, 'PRESET');
  assert.equal((extendEvent.metadata as Record<string, unknown>).days, 7);
  const extendAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'platform.trial_extended' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(extendAudit);
  assert.equal(extendAudit.actorType, 'PLATFORM_ADMIN');
  assert.equal(extendAudit.actorUserId, admin.id);
  assert.equal(extendAudit.entityType, 'SUBSCRIPTION');
  assert.equal(extendAudit.entityId, before.id);
  assert.equal((extendAudit.afterData as Record<string, unknown>).extensionDays, 7);

  // An expired trial restarts from the current time rather than the past end date.
  await getSystemPrisma().subscription.update({
    where: { id: before.id },
    data: { status: 'EXPIRED', trialEnd: new Date('2026-11-01T00:00:00.000Z') }
  });
  const fixedNow = new Date('2027-03-01T10:00:00.000Z');
  const restarted = await extendWorkspaceTrial(admin.id, ws, { days: 14 }, fixedNow);
  assert.equal(restarted.status, 'TRIALING');
  assert.equal(restarted.trialEnd?.toISOString(), '2027-03-15T10:00:00.000Z');
  const restartEvent = await getSystemPrisma().subscriptionEvent.findFirst({
    where: { workspaceId: ws, eventType: 'TRIAL_EXTENDED' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(restartEvent);
  assert.equal(restartEvent.fromStatus, 'EXPIRED');
  assert.equal((restartEvent.metadata as Record<string, unknown>).days, 14);
});

test('Custom trial end dates are validated, set to end of day UTC and logged', async () => {
  const owner = await registerVerified({
    email: 'owner-date@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Date Apparel'
  });
  const ws = owner.workspaceId;
  const admin = await seededPlatformAdmin();
  const now = new Date('2027-03-01T10:00:00.000Z');

  await assert.rejects(setWorkspaceTrialEnd(admin.id, ws, { trialEndDate: '31/03/2027' }, now), /YYYY-MM-DD/);
  await rejectsWithCode(setWorkspaceTrialEnd(admin.id, ws, { trialEndDate: '2027-02-28' }, now), 'VALIDATION_ERROR');
  await assert.rejects(setWorkspaceTrialEnd(admin.id, ws, { trialEndDate: '2027-02-28' }, now), /today or later/);
  await assert.rejects(setWorkspaceTrialEnd(admin.id, ws, { trialEndDate: '2027-02-31' }, now), /real calendar date/);
  await assert.rejects(setWorkspaceTrialEnd(admin.id, ws, { trialEndDate: '2040-01-01' }, now), /within the next 10 years/);
  await rejectsWithCode(
    setWorkspaceTrialEnd(admin.id, '00000000-0000-0000-0000-000000000000', { trialEndDate: '2027-03-31' }, now),
    'NOT_FOUND'
  );

  const subscription = await getSystemPrisma().subscription.findFirstOrThrow({ where: { workspaceId: ws } });
  const result = await setWorkspaceTrialEnd(admin.id, ws, { trialEndDate: '2027-03-31' }, now);
  assert.equal(result.changed, true);
  assert.equal(result.status, 'TRIALING');
  assert.equal(result.trialEnd?.toISOString(), '2027-03-31T23:59:59.999Z');

  const updated = await getSystemPrisma().subscription.findUniqueOrThrow({ where: { id: subscription.id } });
  assert.equal(updated.status, 'TRIALING');
  assert.equal(updated.trialEnd?.toISOString(), '2027-03-31T23:59:59.999Z');
  const event = await getSystemPrisma().subscriptionEvent.findFirst({
    where: { workspaceId: ws, eventType: 'TRIAL_END_DATE_SET' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(event);
  assert.equal(event.actorUserId, admin.id);
  assert.equal((event.metadata as Record<string, unknown>).trialEndDate, '2027-03-31');
  const audit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'platform.trial_end_set' }
  });
  assert.ok(audit);
  assert.equal(audit.actorType, 'PLATFORM_ADMIN');
  assert.equal((audit.afterData as Record<string, unknown>).trialEndDate, '2027-03-31');
});

test('Free access grant re-enables an expired workspace, stays active through the billing job and logs once', async () => {
  const owner = await registerVerified({
    email: 'owner-free@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Free Access Apparel'
  });
  const ws = owner.workspaceId;
  const admin = await seededPlatformAdmin();
  const subscription = await getSystemPrisma().subscription.findFirstOrThrow({ where: { workspaceId: ws } });

  // Expire the trial: the workspace becomes read-only for its owner.
  await getSystemPrisma().subscription.update({
    where: { id: subscription.id },
    data: { status: 'TRIALING', trialEnd: new Date('2026-11-01T00:00:00.000Z') }
  });
  const expiredAccess = await getWorkspaceAccess(owner.userId, ws);
  assert.ok(expiredAccess);
  assert.equal(expiredAccess.entitlement.access.subscriptionStatus, 'EXPIRED');
  assert.equal(expiredAccess.entitlement.access.writes, false);

  const granted = await grantWorkspaceFreeAccess(admin.id, ws, new Date('2027-03-01T10:00:00.000Z'));
  assert.equal(granted.changed, true);
  assert.equal(granted.status, 'ACTIVE');
  assert.equal(granted.freeAccess, true);
  assert.equal(granted.trialEnd, null);
  assert.equal(granted.currentPeriodEnd, null);

  const updated = await getSystemPrisma().subscription.findUniqueOrThrow({ where: { id: subscription.id } });
  assert.equal(updated.status, 'ACTIVE');
  assert.equal(updated.trialEnd, null);
  assert.equal(updated.currentPeriodEnd, null);
  assert.equal(updated.autoRenew, false);
  assert.equal(updated.cancelAtPeriodEnd, false);

  const activeAccess = await getWorkspaceAccess(owner.userId, ws);
  assert.ok(activeAccess);
  assert.equal(activeAccess.entitlement.access.subscriptionStatus, 'ACTIVE');
  assert.equal(activeAccess.entitlement.access.writes, true);

  const event = await getSystemPrisma().subscriptionEvent.findFirst({
    where: { workspaceId: ws, eventType: 'FREE_ACCESS_GRANTED' }
  });
  assert.ok(event);
  assert.equal(event.actorUserId, admin.id);
  assert.equal(event.fromStatus, 'TRIALING');
  assert.equal(event.toStatus, 'ACTIVE');
  const audit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'platform.free_access_granted' }
  });
  assert.ok(audit);
  assert.equal(audit.actorType, 'PLATFORM_ADMIN');
  assert.equal((audit.afterData as Record<string, unknown>).freeAccess, true);

  // Repeating the action is idempotent and writes no duplicate history.
  const again = await grantWorkspaceFreeAccess(admin.id, ws);
  assert.equal(again.changed, false);
  assert.equal(again.freeAccess, true);
  assert.equal(
    await getSystemPrisma().subscriptionEvent.count({ where: { workspaceId: ws, eventType: 'FREE_ACCESS_GRANTED' } }),
    1
  );
  assert.equal(
    await getSystemPrisma().auditLog.count({ where: { workspaceId: ws, action: 'platform.free_access_granted' } }),
    1
  );

  // The billing job must not expire a free-access subscription with no period end.
  const job = await runBillingJob({ workspaceId: ws, now: new Date('2027-06-01T00:00:00.000Z') });
  assert.equal(job.trialsExpired, 0);
  const afterJob = await getSystemPrisma().subscription.findUniqueOrThrow({ where: { id: subscription.id } });
  assert.equal(afterJob.status, 'ACTIVE');
  assert.equal(afterJob.trialEnd, null);
  assert.equal(afterJob.currentPeriodEnd, null);

  const overview = await getPlatformWorkspaceOverview(new Date('2027-06-01T00:00:00.000Z'));
  const row = overview.rows.find((item) => item.workspaceId === ws);
  assert.ok(row);
  assert.equal(row.subscription?.freeAccess, true);
  assert.equal(overview.workspaces.freeAccess >= 1, true);
});

// ---------------------------------------------------------------------------
// Platform staff roles and workspace / user status controls
// ---------------------------------------------------------------------------

test('Platform staff roles: grant and revoke are SUPER_ADMIN only and logged', async () => {
  const owner = await registerVerified({
    email: 'owner-staff@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Staff Apparel'
  });
  const admin = await seededPlatformAdmin();

  await rejectsWithCode(
    grantPlatformStaffRole(owner.userId, { email: 'someone@phase7.test', role: 'SUPPORT_ADMIN' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    revokePlatformStaffRole(owner.userId, { userId: admin.id, role: 'SUPER_ADMIN' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    grantPlatformStaffRole(admin.id, { email: 'nobody@phase7.test', role: 'SUPPORT_ADMIN' }),
    'NOT_FOUND'
  );
  await assert.rejects(
    grantPlatformStaffRole(admin.id, { email: 'not-an-email', role: 'SUPPORT_ADMIN' }),
    /valid email address/i
  );

  const granted = await grantPlatformStaffRole(admin.id, {
    email: 'OWNER-STAFF@phase7.test',
    role: 'SUPPORT_ADMIN'
  });
  assert.equal(granted.changed, true);
  assert.equal(granted.userId, owner.userId);
  assert.equal(granted.role, 'SUPPORT_ADMIN');
  assert.equal(await isPlatformAdmin(owner.userId), false);
  assert.equal(await isPlatformStaff(owner.userId), true);

  // The same role cannot be granted twice; the grant audit entry is written once.
  const again = await grantPlatformStaffRole(admin.id, {
    email: 'owner-staff@phase7.test',
    role: 'SUPPORT_ADMIN'
  });
  assert.equal(again.changed, false);
  assert.equal(
    await getSystemPrisma().auditLog.count({
      where: { action: 'platform.staff_role_granted', entityId: owner.userId }
    }),
    1
  );

  const staffList = await listPlatformStaff();
  assert.ok(staffList.some((member) => member.userId === owner.userId && member.role === 'SUPPORT_ADMIN'));
  const activity = await listPlatformAudit({ limit: 20 });
  assert.ok(activity.some((entry) => entry.action === 'platform.staff_role_granted'));

  const revoked = await revokePlatformStaffRole(admin.id, { userId: owner.userId, role: 'SUPPORT_ADMIN' });
  assert.equal(revoked.changed, true);
  assert.equal(await isPlatformStaff(owner.userId), false);
  const assignment = await getSystemPrisma().platformRoleAssignment.findFirstOrThrow({
    where: { userId: owner.userId, role: 'SUPPORT_ADMIN' }
  });
  assert.equal(assignment.isActive, false);
  assert.ok(assignment.revokedAt);
  assert.equal(
    await getSystemPrisma().auditLog.count({
      where: { action: 'platform.staff_role_revoked', entityId: owner.userId }
    }),
    1
  );

  // The last Super Admin cannot be revoked.
  await assert.rejects(
    revokePlatformStaffRole(admin.id, { userId: admin.id, role: 'SUPER_ADMIN' }),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, 'LAST_SUPER_ADMIN');
      assert.match((error as Error).message, /last Super Admin/i);
      return true;
    }
  );
});

test('Support Admins can read the overview and analytics but cannot change access', async () => {
  const owner = await registerVerified({
    email: 'owner-support@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Support Apparel'
  });
  const admin = await seededPlatformAdmin();
  await grantPlatformStaffRole(admin.id, { email: 'owner-support@phase7.test', role: 'SUPPORT_ADMIN' });
  assert.equal(await isPlatformAdmin(owner.userId), false);
  assert.equal(await isPlatformStaff(owner.userId), true);

  const overview = await getPlatformWorkspaceOverview();
  assert.ok(overview.rows.some((row) => row.workspaceId === owner.workspaceId));
  const analytics = await getPlatformAnalytics();
  assert.ok(analytics.totals.workspaceCount >= 1);

  await rejectsWithCode(extendWorkspaceTrial(owner.userId, owner.workspaceId, { days: 7 }), 'FORBIDDEN');
  await rejectsWithCode(grantWorkspaceFreeAccess(owner.userId, owner.workspaceId), 'FORBIDDEN');
  await rejectsWithCode(
    setPlatformWorkspaceStatus(owner.userId, owner.workspaceId, { status: 'SUSPENDED' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(setPlatformUserActive(owner.userId, owner.userId, { active: false }), 'FORBIDDEN');
});

test('Workspace suspend, close and reactivate block access, sign members out and are logged', async () => {
  const owner = await registerVerified({
    email: 'owner-wsstatus@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Status Apparel'
  });
  const admin = await seededPlatformAdmin();
  const ws = owner.workspaceId;

  const suspended = await setPlatformWorkspaceStatus(admin.id, ws, { status: 'SUSPENDED' });
  assert.equal(suspended.changed, true);
  assert.equal(suspended.status, 'SUSPENDED');
  assert.equal(suspended.reason, null);
  const suspendedAccess = await getWorkspaceAccess(owner.userId, ws);
  assert.ok(suspendedAccess);
  assert.equal(suspendedAccess.entitlement.access.workspaceStatus, 'SUSPENDED');
  assert.equal(suspendedAccess.entitlement.access.read, false);
  assert.equal(suspendedAccess.entitlement.access.writes, false);

  // A suspended workspace stays visible in the chooser list (temporary pause).
  const suspendedList = await getUserWorkspaces(owner.userId);
  assert.ok(suspendedList.some((item) => item.workspaceId === ws && item.status === 'SUSPENDED'));

  const repeated = await setPlatformWorkspaceStatus(admin.id, ws, { status: 'SUSPENDED' });
  assert.equal(repeated.changed, false);
  assert.equal(
    await getSystemPrisma().auditLog.count({ where: { workspaceId: ws, action: 'platform.workspace_suspended' } }),
    1
  );

  // Closing requires a reason of at least five characters.
  await assert.rejects(
    setPlatformWorkspaceStatus(admin.id, ws, { status: 'CLOSED' }),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, 'VALIDATION_ERROR');
      assert.match((error as { fieldErrors?: Record<string, string> }).fieldErrors?.reason ?? '', /at least 5 characters/);
      return true;
    }
  );
  await assert.rejects(
    setPlatformWorkspaceStatus(admin.id, ws, { status: 'CLOSED', reason: '  ' }),
    /at least 5 characters/
  );
  await assert.rejects(
    setPlatformWorkspaceStatus(admin.id, ws, { status: 'CLOSED', reason: 'x'.repeat(501) }),
    /500 characters or fewer/
  );

  const closed = await setPlatformWorkspaceStatus(admin.id, ws, {
    status: 'CLOSED',
    reason: 'Customer requested account closure'
  });
  assert.equal(closed.changed, true);
  assert.equal(closed.status, 'CLOSED');
  assert.equal(closed.reason, 'Customer requested account closure');
  const closedAccess = await getWorkspaceAccess(owner.userId, ws);
  assert.ok(closedAccess);
  assert.equal(closedAccess.entitlement.access.read, false);
  const closedAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'platform.workspace_closed' }
  });
  assert.ok(closedAudit);
  assert.equal((closedAudit.afterData as Record<string, unknown>).reason, 'Customer requested account closure');
  assert.equal(
    await getSystemPrisma().auditLog.count({ where: { workspaceId: ws, action: 'platform.workspace_closed' } }),
    1
  );

  // A closed workspace disappears from the chooser and from the sign-in landing workspace.
  const closedList = await getUserWorkspaces(owner.userId);
  assert.equal(closedList.some((item) => item.workspaceId === ws), false);
  const signedIn = await login({ email: 'owner-wsstatus@phase7.test', password: PASSWORD });
  assert.notEqual(signedIn.firstWorkspaceId, ws);
  assert.ok(signedIn.firstWorkspaceId, 'Expected the personal workspace to remain available');

  const reactivated = await setPlatformWorkspaceStatus(admin.id, ws, { status: 'ACTIVE' });
  assert.equal(reactivated.changed, true);
  assert.equal(reactivated.status, 'ACTIVE');
  const activeAccess = await getWorkspaceAccess(owner.userId, ws);
  assert.ok(activeAccess);
  assert.equal(activeAccess.entitlement.access.workspaceStatus, 'ACTIVE');
  assert.equal(activeAccess.entitlement.access.read, true);
  assert.equal(activeAccess.entitlement.access.writes, true);
  const activeList = await getUserWorkspaces(owner.userId);
  assert.ok(activeList.some((item) => item.workspaceId === ws && item.status === 'ACTIVE'));

  const overview = await getPlatformWorkspaceOverview();
  const row = overview.rows.find((item) => item.workspaceId === ws);
  assert.ok(row);
  assert.equal(row.status, 'ACTIVE');
});

test('User deactivate blocks sign-in, revokes sessions and protects the last Super Admin', async () => {
  const owner = await registerVerified({
    email: 'owner-userstatus@phase7.test',
    accountType: 'COMPANY',
    companyName: 'User Status Apparel'
  });
  const admin = await seededPlatformAdmin();
  await grantPlatformStaffRole(admin.id, { email: 'owner-userstatus@phase7.test', role: 'SUPPORT_ADMIN' });

  await rejectsWithCode(
    setPlatformUserActive(admin.id, admin.id, { active: false }),
    'SELF_DEACTIVATION'
  );
  await rejectsWithCode(
    setPlatformUserActive(admin.id, '00000000-0000-0000-0000-000000000000', { active: false }),
    'NOT_FOUND'
  );

  const deactivated = await setPlatformUserActive(admin.id, owner.userId, { active: false });
  assert.equal(deactivated.changed, true);
  assert.equal(deactivated.isActive, false);
  const user = await getSystemPrisma().user.findUniqueOrThrow({ where: { id: owner.userId } });
  assert.equal(user.isActive, false);
  assert.equal(
    await getSystemPrisma().auditLog.count({
      where: { action: 'platform.user_deactivated', entityId: owner.userId }
    }),
    1
  );

  // The support role stays assigned, but the account can no longer be given roles while inactive.
  await rejectsWithCode(
    grantPlatformStaffRole(admin.id, { email: 'owner-userstatus@phase7.test', role: 'SUPER_ADMIN' }),
    'ACCOUNT_INACTIVE'
  );

  const reactivated = await setPlatformUserActive(admin.id, owner.userId, { active: true });
  assert.equal(reactivated.changed, true);
  assert.equal(reactivated.isActive, true);
  assert.equal((await getSystemPrisma().user.findUniqueOrThrow({ where: { id: owner.userId } })).isActive, true);
  assert.equal(
    await getSystemPrisma().auditLog.count({
      where: { action: 'platform.user_reactivated', entityId: owner.userId }
    }),
    1
  );

  const overview = await getPlatformWorkspaceOverview();
  const listed = overview.usersList.find((item) => item.userId === owner.userId);
  assert.ok(listed);
  assert.equal(listed.isActive, true);
  assert.ok(listed.platformRoles.includes('SUPPORT_ADMIN'));
});

// ---------------------------------------------------------------------------
// Moderator role, permanent delete and global activity log
// ---------------------------------------------------------------------------

test('Moderator role can extend trials and suspend or reactivate workspaces, but not free access, close, users or deletes', async () => {
  const owner = await registerVerified({
    email: 'owner-moderator@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Moderator Apparel'
  });
  const admin = await seededPlatformAdmin();
  const ws = owner.workspaceId;

  assert.equal(roleHasCapability('SUPER_ADMIN', 'DELETE'), true);
  assert.equal(roleHasCapability('MODERATOR', 'MANAGE_TRIAL'), true);
  assert.equal(roleHasCapability('MODERATOR', 'MANAGE_WORKSPACE_STATUS'), true);
  assert.equal(roleHasCapability('MODERATOR', 'GRANT_FREE_ACCESS'), false);
  assert.equal(roleHasCapability('MODERATOR', 'CLOSE_WORKSPACE'), false);
  assert.equal(roleHasCapability('MODERATOR', 'MANAGE_USERS'), false);
  assert.equal(roleHasCapability('MODERATOR', 'DELETE'), false);
  assert.equal(roleHasCapability('MODERATOR', 'MANAGE_STAFF'), false);
  assert.equal(roleHasCapability('SUPPORT_ADMIN', 'MANAGE_TRIAL'), false);
  assert.ok(capabilitiesForRole('MODERATOR').includes('VIEW_ACTIVITY'));
  assert.ok(capabilitiesForRole('SUPPORT_ADMIN').includes('VIEW_ANALYTICS'));

  const granted = await grantPlatformStaffRole(admin.id, {
    email: 'owner-moderator@phase7.test',
    role: 'MODERATOR'
  });
  assert.equal(granted.role, 'MODERATOR');
  assert.equal(await isPlatformAdmin(owner.userId), false);
  assert.equal(await isPlatformStaff(owner.userId), true);
  assert.equal(await getPlatformRole(owner.userId), 'MODERATOR');

  const extended = await extendWorkspaceTrial(owner.userId, ws, { days: 7 });
  assert.equal(extended.changed, true);
  const dated = await setWorkspaceTrialEnd(owner.userId, ws, { trialEndDate: futureDate(14) });
  assert.equal(dated.changed, true);

  const suspended = await setPlatformWorkspaceStatus(owner.userId, ws, { status: 'SUSPENDED' });
  assert.equal(suspended.status, 'SUSPENDED');
  const active = await setPlatformWorkspaceStatus(owner.userId, ws, { status: 'ACTIVE' });
  assert.equal(active.status, 'ACTIVE');

  await rejectsWithCode(grantWorkspaceFreeAccess(owner.userId, ws), 'FORBIDDEN');
  await rejectsWithCode(
    setPlatformWorkspaceStatus(owner.userId, ws, { status: 'CLOSED', reason: 'Moderator tries to close' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(setPlatformUserActive(owner.userId, owner.userId, { active: false }), 'FORBIDDEN');
  await rejectsWithCode(deleteWorkspacePermanently(owner.userId, ws), 'FORBIDDEN');
  await rejectsWithCode(deleteUserPermanently(owner.userId, owner.userId), 'FORBIDDEN');
  await rejectsWithCode(
    grantPlatformStaffRole(owner.userId, { email: 'owner-moderator@phase7.test', role: 'SUPPORT_ADMIN' }),
    'FORBIDDEN'
  );

  // A Moderator can reactivate a workspace that a Super Admin closed.
  const closed = await setPlatformWorkspaceStatus(admin.id, ws, {
    status: 'CLOSED',
    reason: 'Customer asked to close'
  });
  assert.equal(closed.status, 'CLOSED');
  const reopened = await setPlatformWorkspaceStatus(owner.userId, ws, { status: 'ACTIVE' });
  assert.equal(reopened.status, 'ACTIVE');
  const moderatorAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'platform.trial_extended', actorUserId: owner.userId }
  });
  assert.ok(moderatorAudit, 'Moderator action should be attributed to the Moderator user');
});

test('Permanent workspace delete requires an empty workspace and a Super Admin, and logs the deletion', async () => {
  const admin = await seededPlatformAdmin();

  const individual = await registerVerified({
    email: 'owner-delete-empty@phase7.test',
    accountType: 'INDIVIDUAL'
  });
  const emptyWs = individual.workspaceId;
  const emptyCheck = await getWorkspaceDeleteCheck(emptyWs);
  assert.equal(emptyCheck.canDelete, true);
  assert.deepEqual(emptyCheck.blockers, []);
  assert.equal(emptyCheck.type, 'PERSONAL');

  // Give the workspace some audit history and a live session so deletion detaches and revokes both.
  await writeAudit(getSystemPrisma(), {
    workspaceId: emptyWs,
    actorUserId: individual.userId,
    actorType: 'USER',
    action: 'test.workspace_note',
    entityType: 'WORKSPACE',
    entityId: emptyWs,
    afterData: { note: 'before delete' }
  });
  await login({ email: 'owner-delete-empty@phase7.test', password: PASSWORD });
  assert.ok((await getSystemPrisma().session.count({ where: { userId: individual.userId } })) > 0);

  const deleted = await deleteWorkspacePermanently(admin.id, emptyWs);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.workspaceName, emptyCheck.workspaceName);
  assert.ok(deleted.deletedRows > 0);
  assert.ok(deleted.deletedTables > 0);
  assert.equal(await getSystemPrisma().workspace.findUnique({ where: { id: emptyWs } }), null);
  assert.equal(await getSystemPrisma().workspaceMembership.count({ where: { workspaceId: emptyWs } }), 0);
  assert.equal(await getSystemPrisma().subscription.count({ where: { workspaceId: emptyWs } }), 0);
  assert.equal(
    await getSystemPrisma().session.count({ where: { userId: individual.userId, revokedAt: null } }),
    0
  );
  const deletionAudit = await getSystemPrisma().auditLog.findFirst({
    where: { action: 'platform.workspace_deleted', entityId: emptyWs }
  });
  assert.ok(deletionAudit);
  assert.equal(deletionAudit.workspaceId, null);
  assert.equal(deletionAudit.actorUserId, admin.id);
  assert.equal((deletionAudit.beforeData as Record<string, unknown>).name, emptyCheck.workspaceName);
  // Prior workspace audit rows stay in the global log with workspace_id NULL.
  const detached = await getSystemPrisma().auditLog.findFirst({
    where: { action: 'test.workspace_note', actorUserId: individual.userId }
  });
  assert.ok(detached);
  assert.equal(detached.workspaceId, null);

  // A non-empty workspace is blocked with an explanation naming the records.
  const company = await registerVerified({
    email: 'owner-delete-busy@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Busy Apparel'
  });
  await createBuyer(company.userId, company.workspaceId, {
    code: 'BUY-001',
    name: 'Busy Buyer',
    paymentTerms: 'TT 30 days'
  });
  const busyCheck = await getWorkspaceDeleteCheck(company.workspaceId);
  assert.equal(busyCheck.canDelete, false);
  assert.deepEqual(
    busyCheck.blockers.map((blocker) => [blocker.table, blocker.count]),
    [['buyers', 1]]
  );
  await assert.rejects(deleteWorkspacePermanently(admin.id, company.workspaceId), (error: unknown) => {
    assert.equal((error as { code?: string }).code, 'WORKSPACE_NOT_EMPTY');
    assert.match((error as Error).message, /buyers \(1\)/);
    assert.match((error as Error).message, /Close it instead/);
    return true;
  });
  assert.ok(await getSystemPrisma().workspace.findUnique({ where: { id: company.workspaceId } }));

  await rejectsWithCode(
    deleteWorkspacePermanently(admin.id, '00000000-0000-0000-0000-000000000000'),
    'NOT_FOUND'
  );
  await rejectsWithCode(deleteWorkspacePermanently(admin.id, ''), 'NOT_FOUND');
});

test('Permanent user delete requires a deactivated account with no company memberships or staff role', async () => {
  const admin = await seededPlatformAdmin();

  // Individual account with an empty personal workspace.
  const individual = await registerVerified({
    email: 'owner-delete-user@phase7.test',
    accountType: 'INDIVIDUAL'
  });
  const activeCheck = await getUserDeleteCheck(individual.userId);
  assert.equal(activeCheck.canDelete, false);
  assert.ok(activeCheck.blockers.some((blocker) => /Deactivate the account first/.test(blocker)));
  assert.equal(activeCheck.personalWorkspaceId, individual.workspaceId);
  await rejectsWithCode(deleteUserPermanently(admin.id, individual.userId), 'USER_NOT_DELETABLE');

  // Self-delete is blocked even for a Super Admin.
  await rejectsWithCode(deleteUserPermanently(admin.id, admin.id), 'SELF_DELETE');

  // A staff role blocks deletion until revoked.
  await grantPlatformStaffRole(admin.id, {
    email: 'owner-delete-user@phase7.test',
    role: 'SUPPORT_ADMIN'
  });
  await setPlatformUserActive(admin.id, individual.userId, { active: false });
  const staffCheck = await getUserDeleteCheck(individual.userId);
  assert.equal(staffCheck.canDelete, false);
  assert.ok(staffCheck.blockers.some((blocker) => /Revoke the platform staff role first/.test(blocker)));
  await revokePlatformStaffRole(admin.id, { userId: individual.userId, role: 'SUPPORT_ADMIN' });
  const readyCheck = await getUserDeleteCheck(individual.userId);
  assert.equal(readyCheck.canDelete, true);
  assert.deepEqual(readyCheck.blockers, []);

  const deleted = await deleteUserPermanently(admin.id, individual.userId);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.workspaceDeleted, true);
  assert.equal(await getSystemPrisma().user.findUnique({ where: { id: individual.userId } }), null);
  assert.equal(await getSystemPrisma().workspace.findUnique({ where: { id: individual.workspaceId } }), null);
  assert.equal(
    await getSystemPrisma().auditLog.count({
      where: { action: 'platform.user_deleted', entityId: individual.userId }
    }),
    1
  );
  assert.equal(
    await getSystemPrisma().auditLog.count({
      where: { action: 'platform.workspace_deleted', entityId: individual.workspaceId }
    }),
    1
  );

  // Company membership blocks deletion, even after deactivation.
  const company = await registerVerified({
    email: 'owner-delete-company@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Delete Company Apparel'
  });
  await setPlatformUserActive(admin.id, company.userId, { active: false });
  const companyCheck = await getUserDeleteCheck(company.userId);
  assert.equal(companyCheck.canDelete, false);
  assert.ok(
    companyCheck.blockers.some(
      (blocker) => /member of company workspace/.test(blocker) && blocker.includes('Delete Company Apparel')
    )
  );
  await rejectsWithCode(deleteUserPermanently(admin.id, company.userId), 'USER_NOT_DELETABLE');

  // Removed memberships in company workspaces do not block deletion (and are cleared).
  await getSystemPrisma().workspaceMembership.updateMany({
    where: { userId: company.userId, workspaceId: company.workspaceId },
    data: { status: 'REMOVED' }
  });
  const removedCheck = await getUserDeleteCheck(company.userId);
  assert.equal(removedCheck.canDelete, true);
  const companyDeleted = await deleteUserPermanently(admin.id, company.userId);
  assert.equal(companyDeleted.deleted, true);
  assert.equal(companyDeleted.workspaceDeleted, true);
  assert.equal(await getSystemPrisma().workspaceMembership.count({ where: { userId: company.userId } }), 0);

  await rejectsWithCode(
    deleteUserPermanently(admin.id, '00000000-0000-0000-0000-000000000000'),
    'NOT_FOUND'
  );
});

test('Global activity log filters by user, action, workspace and date, and exports CSV', async () => {
  const admin = await seededPlatformAdmin();
  const owner = await registerVerified({
    email: 'owner-activity@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Activity Apparel'
  });
  const ws = owner.workspaceId;
  const other = await registerVerified({
    email: 'owner-activity-other@phase7.test',
    accountType: 'COMPANY',
    companyName: 'Other Activity Apparel'
  });

  await extendWorkspaceTrial(admin.id, ws, { days: 7 });
  await writeAudit(getSystemPrisma(), {
    workspaceId: ws,
    actorUserId: owner.userId,
    actorType: 'USER',
    action: 'test.note_created',
    entityType: 'ORDER',
    entityId: 'entity-1',
    beforeData: { state: 'old' },
    afterData: 'a,b "quoted"'
  });
  await writeAudit(getSystemPrisma(), {
    workspaceId: other.workspaceId,
    actorUserId: other.userId,
    actorType: 'USER',
    action: 'test.other_note',
    entityType: 'ORDER',
    entityId: 'entity-2',
    afterData: { note: 'other' }
  });
  await grantPlatformStaffRole(admin.id, {
    email: 'owner-activity@phase7.test',
    role: 'SUPPORT_ADMIN'
  });

  const all = await listPlatformActivity({ pageSize: 100 });
  assert.ok(all.total >= 4);
  assert.ok(all.items.some((entry) => entry.action === 'platform.trial_extended' && entry.workspaceId === ws));
  assert.ok(all.items.some((entry) => entry.action === 'test.note_created' && entry.workspaceId === ws));
  assert.ok(all.items.some((entry) => entry.action === 'platform.staff_role_granted' && entry.workspaceId === null));

  const byWorkspace = await listPlatformActivity({ workspaceId: ws, pageSize: 100 });
  assert.ok(byWorkspace.total >= 2);
  assert.ok(byWorkspace.items.every((entry) => entry.workspaceId === ws));
  assert.ok(byWorkspace.items.some((entry) => entry.action === 'test.note_created'));
  assert.equal(
    byWorkspace.items.find((entry) => entry.action === 'test.note_created')?.actorName,
    'Workflow Owner'
  );

  const byAction = await listPlatformActivity({ action: 'trial', pageSize: 100 });
  assert.ok(byAction.total >= 1);
  assert.ok(byAction.items.every((entry) => entry.action.includes('trial')));

  const byActor = await listPlatformActivity({ actorUserId: owner.userId, pageSize: 100 });
  assert.ok(byActor.total >= 1);
  assert.ok(byActor.items.every((entry) => entry.actorUserId === owner.userId));

  const bySearch = await listPlatformActivity({ search: 'owner-activity@phase7.test', pageSize: 100 });
  assert.ok(bySearch.items.some((entry) => entry.action === 'test.note_created'));
  assert.ok(bySearch.items.every((entry) => entry.actorUserId === owner.userId));

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = futureDate(1);
  const inRange = await listPlatformActivity({ workspaceId: ws, from: today, to: today, pageSize: 100 });
  assert.ok(inRange.total >= 2);
  const outOfRange = await listPlatformActivity({ workspaceId: ws, from: tomorrow, pageSize: 100 });
  assert.equal(outOfRange.total, 0);

  // Pagination clamps and reports the same total.
  const firstPage = await listPlatformActivity({ workspaceId: ws, pageSize: 1, page: 1 });
  assert.equal(firstPage.items.length, 1);
  assert.ok(firstPage.total >= 2);
  const secondPage = await listPlatformActivity({ workspaceId: ws, pageSize: 1, page: 2 });
  assert.notEqual(secondPage.items[0].id, firstPage.items[0].id);
  const clamped = await listPlatformActivity({ workspaceId: ws, pageSize: 1, page: 9999 });
  assert.equal(clamped.page, firstPage.total);

  const options = await getPlatformActivityFilterOptions();
  assert.ok(options.workspaces.some((workspace) => workspace.id === ws && workspace.name === 'Activity Apparel'));
  assert.ok(options.actors.some((actor) => actor.id === owner.userId));
  assert.ok(options.actions.includes('platform.trial_extended'));
  assert.ok(options.actions.includes('test.note_created'));

  const exported = await exportPlatformActivity({ workspaceId: ws });
  assert.equal(exported.length, byWorkspace.total);
  assert.ok(exported.length >= 2);
  const csv = buildPlatformActivityCsv(exported);
  assert.ok(csv.startsWith('\uFEFF'));
  const lines = csv.slice(1).trim().split('\r\n');
  assert.equal(lines.length, exported.length + 1);
  assert.equal(
    lines[0],
    'When (UTC),Actor type,Actor name,Actor email,Action,Entity type,Entity ID,Workspace,Workspace ID,Before,After'
  );
  assert.ok(csv.includes('"a,b ""quoted"""'));
  assert.ok(csv.includes('platform.trial_extended'));
  assert.ok(csv.includes('Activity Apparel'));

  // Empty export still yields the header row.
  const emptyCsv = buildPlatformActivityCsv([]);
  assert.equal(emptyCsv.slice(1).trim().split('\r\n').length, 1);
});

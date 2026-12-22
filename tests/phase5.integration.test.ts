import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { registerAccount, verifyEmail } from '../src/lib/auth/auth-service';
import { getWorkspaceAccess } from '../src/lib/auth/access';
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
import { getOrder, updateOrder, confirmOrder, allocateProductionOrder } from '../src/lib/workflow/orders';
import { getDashboardSummary } from '../src/lib/dashboard/service';
import { getTnaPlanForProductionOrder } from '../src/lib/workflow/tna';
import { uploadDocument, listDocumentsForTarget } from '../src/lib/workflow/documents';
import {
  createFabricBooking,
  recordFabricDelivery,
  createTrimBooking,
  recordTrimDelivery
} from '../src/lib/workflow/materials';
import {
  computeEfficiencyPercent,
  summarizeProductionReports,
  evaluateProductionRisk,
  computeInspectionPassRate,
  computeDefectOverdueState
} from '../src/lib/workflow/production-calc';
import {
  createProductionPlan,
  updateProductionPlan,
  createProductionDailyReport,
  updateProductionDailyReport,
  closeProductionDailyReport,
  getProductionReport,
  listProductionReports,
  getProductionPlanOverview,
  listProductionPlans
} from '../src/lib/workflow/production';
import {
  createInspection,
  updateInspection,
  recordInspectionResult,
  createReinspection,
  cancelInspection,
  createDefect,
  updateDefect,
  closeDefect,
  getInspection,
  listInspections,
  getDefect,
  listDefects
} from '../src/lib/workflow/quality';
import { getOperationsRisk, getOrderRisk, riskFactorTypes } from '../src/lib/workflow/operations-risk';

const PASSWORD = 'CorrectHorse!1';
const MEMBER_PASSWORD = 'MemberPass!2026';
const TIME_ZONE = 'Asia/Dhaka';

const PHASE5_TABLES = [
  'production_plans',
  'production_plan_lines',
  'production_daily_reports',
  'quality_inspections',
  'quality_defects'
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
    email: 'owner-' + suffix + '@phase5.test',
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
  // Use the Woven category: its T&A template has zero shipment-offset shift, so a fresh
  // order with a future ship date has no pre-existing T&A risk factor.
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

test('Phase 5 calculations: production efficiency, cumulative WIP, risk, pass rate and defect overdue state', () => {
  assert.equal(computeEfficiencyPercent(80, 100), 80);
  assert.equal(computeEfficiencyPercent(1, 3), 33.33);
  assert.equal(computeEfficiencyPercent(10, 0), 0);
  assert.equal(computeEfficiencyPercent(120, 100), 120);

  const summarized = summarizeProductionReports([
    {
      id: 'day3',
      reportDate: new Date('2026-12-20T00:00:00.000Z'),
      section: 'SEWING',
      planQuantity: 50,
      actualQuantity: 40
    },
    {
      id: 'day1',
      reportDate: new Date('2026-12-18T00:00:00.000Z'),
      section: 'CUTTING',
      planQuantity: 100,
      actualQuantity: 90
    },
    {
      id: 'day2',
      reportDate: new Date('2026-12-19T00:00:00.000Z'),
      section: 'SEWING',
      planQuantity: 100,
      actualQuantity: 110
    }
  ]);
  assert.deepEqual(
    summarized.items.map((item) => item.id),
    ['day1', 'day2', 'day3']
  );
  assert.equal(summarized.items[0].efficiencyPercent, 90);
  assert.equal(summarized.items[0].varianceQuantity, -10);
  assert.equal(summarized.items[0].shortfallQuantity, 10);
  assert.equal(summarized.items[0].dailyWipQuantity, 10);
  assert.equal(summarized.items[0].cumulativePlanQuantity, 100);
  assert.equal(summarized.items[0].cumulativeActualQuantity, 90);
  assert.equal(summarized.items[0].cumulativeWipQuantity, 10);
  assert.equal(summarized.items[1].efficiencyPercent, 110);
  assert.equal(summarized.items[1].isShortfall, false);
  assert.equal(summarized.items[1].cumulativePlanQuantity, 200);
  assert.equal(summarized.items[1].cumulativeActualQuantity, 200);
  assert.equal(summarized.items[1].cumulativeWipQuantity, 0);
  assert.equal(summarized.items[2].efficiencyPercent, 80);
  assert.equal(summarized.items[2].cumulativePlanQuantity, 250);
  assert.equal(summarized.items[2].cumulativeActualQuantity, 240);
  assert.equal(summarized.items[2].cumulativeWipQuantity, 10);
  assert.equal(summarized.items[2].cumulativeEfficiencyPercent, 96);
  assert.deepEqual(summarized.summary, {
    totalPlanQuantity: 250,
    totalActualQuantity: 240,
    totalVarianceQuantity: -10,
    totalShortfallQuantity: 10,
    totalWipQuantity: 10,
    overallEfficiencyPercent: 96,
    reportCount: 3,
    shortfallReportCount: 2,
    lastReportDate: '2026-12-20'
  });

  const onTrack = summarizeProductionReports([
    { id: 'ok', reportDate: '2026-12-20', planQuantity: 100, actualQuantity: 100 }
  ]).summary;
  assert.equal(evaluateProductionRisk(onTrack, { status: 'ACTIVE', plannedShipDate: '2026-12-30', today: '2026-12-22' }).severity, 'NONE');
  assert.equal(
    evaluateProductionRisk(onTrack, { status: 'ACTIVE', plannedShipDate: '2026-12-30', today: '2026-12-22', targetEfficiencyPercent: 110 }).severity,
    'WARNING'
  );
  assert.equal(
    evaluateProductionRisk(onTrack, { status: 'ACTIVE', plannedShipDate: '2026-12-30', today: '2026-12-22', targetEfficiencyPercent: 110 }).lowEfficiency,
    true
  );
  assert.equal(evaluateProductionRisk(onTrack, { status: 'CANCELLED', plannedShipDate: '2026-12-20', today: '2026-12-22' }).severity, 'NONE');
  assert.equal(evaluateProductionRisk(onTrack, { status: 'COMPLETED', plannedShipDate: '2026-12-20', today: '2026-12-22' }).severity, 'NONE');

  const shortfall = evaluateProductionRisk(summarized.summary, {
    status: 'ACTIVE',
    plannedShipDate: '2026-12-30',
    today: '2026-12-22'
  });
  assert.equal(shortfall.severity, 'WARNING');
  assert.equal(shortfall.hasShortfall, true);
  assert.equal(shortfall.overduePlan, false);
  assert.match(shortfall.message, /short by 10 units/);

  const overdueShortfall = evaluateProductionRisk(summarized.summary, {
    status: 'ACTIVE',
    plannedShipDate: '2026-12-21',
    today: '2026-12-22'
  });
  assert.equal(overdueShortfall.severity, 'CRITICAL');
  assert.equal(overdueShortfall.overduePlan, true);

  const noReports = evaluateProductionRisk(
    summarizeProductionReports([]).summary,
    { status: 'ACTIVE', plannedShipDate: '2026-12-21', today: '2026-12-22' }
  );
  assert.equal(noReports.severity, 'CRITICAL');
  assert.match(noReports.message, /no daily reports/);

  assert.deepEqual(computeInspectionPassRate([]), { total: 0, passed: 0, failed: 0, passRatePercent: 0 });
  assert.deepEqual(
    computeInspectionPassRate([
      { status: 'PASS' },
      { status: 'FAIL' },
      { status: 'PENDING_REINSPECTION' },
      { status: 'SCHEDULED' },
      { status: 'CANCELLED' }
    ]),
    { total: 5, passed: 1, failed: 2, passRatePercent: 33.3 }
  );

  assert.deepEqual(computeDefectOverdueState('2026-12-21', 'OPEN', '2026-12-22'), { isOverdue: true, overdueDays: 1 });
  assert.deepEqual(computeDefectOverdueState('2026-12-22', 'OPEN', '2026-12-22'), { isOverdue: false, overdueDays: 0 });
  assert.deepEqual(computeDefectOverdueState('2026-12-20', 'CLOSED', '2026-12-22'), { isOverdue: false, overdueDays: 0 });
  assert.deepEqual(computeDefectOverdueState('2026-12-20', 'RESOLVED', '2026-12-22'), { isOverdue: false, overdueDays: 0 });
  assert.deepEqual(computeDefectOverdueState('2026-12-25', 'OPEN', '2026-12-22'), { isOverdue: false, overdueDays: 0 });
});

test('Production plans and daily reports: validation, line replacement, cumulative metrics, charts, risk and audit', async () => {
  const ctx = await setupWorkspace('FACTORY', 'production');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P5-PRD-100', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  const noPlan = await getProductionPlanOverview(ctx.userId, ws, productionOrderId);
  assert.equal(noPlan.plan, null);
  let plans = await listProductionPlans(ctx.userId, ws, {});
  assert.equal(plans.summary.productionOrders, 1);
  assert.equal(plans.summary.noPlan, 1);
  assert.equal(plans.items[0].hasPlan, false);
  await rejectsWithCode(
    createProductionDailyReport(ctx.userId, ws, {
      productionOrderId,
      section: 'CUTTING',
      planQuantity: 100,
      actualQuantity: 100
    }),
    'PRODUCTION_PLAN_REQUIRED'
  );

  await rejectsWithField(
    createProductionPlan(ctx.userId, ws, {
      productionOrderId,
      lines: [
        { section: 'CUTTING', lineName: 'Line A', plannedQuantity: 100 },
        { section: 'CUTTING', lineName: 'line a', plannedQuantity: 100 }
      ]
    }),
    'lines'
  );
  await rejectsWithField(
    createProductionPlan(ctx.userId, ws, {
      productionOrderId,
      lines: [
        {
          section: 'CUTTING',
          lineName: 'Line B',
          plannedQuantity: 100,
          plannedStartDate: addDays(today, 2),
          plannedEndDate: addDays(today, 1)
        }
      ]
    }),
    'lines'
  );

  const createdPlan = await createProductionPlan(ctx.userId, ws, {
    productionOrderId,
    lines: [
      {
        section: 'CUTTING',
        lineName: 'Line A',
        plannedQuantity: 500,
        targetEfficiencyPercent: 90,
        plannedStartDate: today,
        plannedEndDate: addDays(today, 2)
      },
      {
        section: 'CUTTING',
        lineName: 'Line B',
        plannedQuantity: 300,
        targetEfficiencyPercent: 80,
        plannedStartDate: addDays(today, 1),
        plannedEndDate: addDays(today, 3)
      },
      {
        section: 'SEWING',
        lineName: 'Line S1',
        plannedQuantity: 800,
        targetEfficiencyPercent: 85,
        plannedStartDate: addDays(today, 2),
        plannedEndDate: addDays(today, 5)
      }
    ]
  });
  assert.match(createdPlan.planNo, /^PPL-/);
  let overview = await getProductionPlanOverview(ctx.userId, ws, productionOrderId);
  assert.ok(overview.plan);
  assert.equal(overview.plan.status, 'DRAFT');
  assert.equal(overview.plan.plannedStartDate?.toISOString().slice(0, 10), today);
  assert.equal(overview.plan.plannedShipDate?.toISOString().slice(0, 10), addDays(today, 5));
  assert.equal(overview.plan.lines.length, 3);
  assert.equal(overview.plan.plannedLineTotal, 1600);
  await rejectsWithCode(
    createProductionPlan(ctx.userId, ws, {
      productionOrderId,
      lines: [{ section: 'CUTTING', lineName: 'Line C', plannedQuantity: 100 }]
    }),
    'PRODUCTION_PLAN_EXISTS'
  );

  const updatedPlan = await updateProductionPlan(ctx.userId, ws, createdPlan.id, {
    status: 'ACTIVE',
    plannedShipDate: addDays(today, 30),
    notes: 'Baseline production plan',
    lines: [
      {
        section: 'CUTTING',
        lineName: 'Line A',
        plannedQuantity: 500,
        targetEfficiencyPercent: 90,
        plannedStartDate: today,
        plannedEndDate: addDays(today, 2)
      },
      {
        section: 'CUTTING',
        lineName: 'Line B',
        plannedQuantity: 300,
        targetEfficiencyPercent: 80,
        plannedStartDate: addDays(today, 1),
        plannedEndDate: addDays(today, 3)
      },
      {
        section: 'SEWING',
        lineName: 'Line S1',
        plannedQuantity: 800,
        targetEfficiencyPercent: 85,
        plannedStartDate: addDays(today, 2),
        plannedEndDate: addDays(today, 5)
      }
    ]
  });
  assert.equal(updatedPlan.changed, true);
  overview = await getProductionPlanOverview(ctx.userId, ws, productionOrderId);
  assert.ok(overview.plan);
  assert.equal(overview.plan.status, 'ACTIVE');
  assert.equal(overview.plan.notes, 'Baseline production plan');
  assert.equal(overview.plan.plannedShipDate?.toISOString().slice(0, 10), addDays(today, 30));
  assert.equal(overview.plan.lines.length, 3);
  assert.equal(overview.plan.plannedLineTotal, 1600);
  assert.equal(overview.plan.targetEfficiencyPercent, 85.63);

  // Daily report validation happens before persistence.
  await rejectsWithField(
    createProductionDailyReport(ctx.userId, ws, {
      productionOrderId,
      section: 'CUTTING',
      lineName: 'Line A',
      planQuantity: 100,
      actualQuantity: 100,
      workingMinutes: 480,
      downtimeMinutes: 500
    }),
    'downtimeMinutes'
  );
  await rejectsWithField(
    createProductionDailyReport(ctx.userId, ws, {
      productionOrderId,
      section: 'CUTTING',
      lineName: 'Line A',
      planQuantity: 100,
      actualQuantity: 90
    }),
    'delayReason'
  );
  await rejectsWithField(
    createProductionDailyReport(ctx.userId, ws, {
      productionOrderId,
      section: 'CUTTING',
      lineName: 'Unknown line',
      planQuantity: 100,
      actualQuantity: 100
    }),
    'lineName'
  );
  await rejectsWithField(
    createProductionDailyReport(ctx.userId, ws, {
      productionOrderId,
      section: 'CUTTING',
      planQuantity: 100,
      actualQuantity: 100
    }),
    'lineName'
  );

  const day1 = await createProductionDailyReport(ctx.userId, ws, {
    productionOrderId,
    reportDate: addDays(today, -1),
    section: 'CUTTING',
    lineName: 'Line A',
    planQuantity: 400,
    actualQuantity: 360,
    manpower: 20,
    workingMinutes: 480,
    downtimeMinutes: 60,
    delayReason: 'Machine breakdown'
  });
  assert.match(day1.reportNo, /^PDR-/);
  assert.equal(day1.status, 'OPEN');
  assert.equal(day1.lineName, 'Line A');
  const day2 = await createProductionDailyReport(ctx.userId, ws, {
    productionOrderId,
    reportDate: today,
    section: 'CUTTING',
    lineName: 'Line A',
    planQuantity: 400,
    actualQuantity: 400,
    manpower: 20,
    workingMinutes: 480,
    downtimeMinutes: 0
  });
  const sewingReport = await createProductionDailyReport(ctx.userId, ws, {
    productionOrderId,
    reportDate: today,
    section: 'SEWING',
    planQuantity: 500,
    actualQuantity: 450,
    delayReason: 'Line balancing'
  });
  assert.equal(sewingReport.lineName, 'Line S1');
  assert.equal(sewingReport.workingMinutes, 480);
  assert.equal(sewingReport.downtimeMinutes, 0);

  const reportDetail = await getProductionReport(ctx.userId, ws, day1.id);
  assert.ok(reportDetail.metric);
  assert.equal(reportDetail.metric.efficiencyPercent, 90);
  assert.equal(reportDetail.metric.varianceQuantity, -40);
  assert.equal(reportDetail.metric.cumulativePlanQuantity, 400);
  assert.equal(reportDetail.metric.cumulativeActualQuantity, 360);
  assert.equal(reportDetail.metric.cumulativeWipQuantity, 40);
  assert.equal(reportDetail.planSummary.totalPlanQuantity, 1300);
  assert.equal(reportDetail.planSummary.totalActualQuantity, 1210);
  assert.equal(reportDetail.planSummary.totalShortfallQuantity, 90);
  assert.equal(reportDetail.planSummary.overallEfficiencyPercent, 93.08);

  overview = await getProductionPlanOverview(ctx.userId, ws, productionOrderId);
  assert.ok(overview.plan);
  assert.equal(overview.plan.summary.totalPlanQuantity, 1300);
  assert.equal(overview.plan.summary.totalActualQuantity, 1210);
  assert.equal(overview.plan.summary.totalVarianceQuantity, -90);
  assert.equal(overview.plan.summary.totalWipQuantity, 90);
  assert.equal(overview.plan.summary.overallEfficiencyPercent, 93.08);
  assert.equal(overview.plan.summary.reportCount, 3);
  assert.equal(overview.plan.summary.shortfallReportCount, 2);
  assert.equal(overview.plan.summary.lastReportDate, today);
  assert.equal(overview.plan.progressPercent, 75.6);
  assert.equal(overview.plan.dailySeries.length, 2);
  assert.deepEqual(overview.plan.dailySeries[0], {
    date: addDays(today, -1),
    planQuantity: 400,
    actualQuantity: 360,
    efficiencyPercent: 90,
    cumulativePlanQuantity: 400,
    cumulativeActualQuantity: 360,
    cumulativeWipQuantity: 40
  });
  assert.deepEqual(overview.plan.dailySeries[1], {
    date: today,
    planQuantity: 900,
    actualQuantity: 850,
    efficiencyPercent: 94.44,
    cumulativePlanQuantity: 1300,
    cumulativeActualQuantity: 1210,
    cumulativeWipQuantity: 90
  });
  assert.deepEqual(
    overview.plan.sections.map((section) => section.section),
    ['CUTTING', 'SEWING']
  );
  const cuttingSection = overview.plan.sections.find((section) => section.section === 'CUTTING');
  assert.ok(cuttingSection);
  assert.equal(cuttingSection.plannedQuantity, 800);
  assert.equal(cuttingSection.summary.totalPlanQuantity, 800);
  assert.equal(cuttingSection.summary.totalActualQuantity, 760);
  assert.equal(cuttingSection.summary.totalWipQuantity, 40);
  assert.equal(cuttingSection.risk.severity, 'WARNING');
  assert.equal(overview.plan.risk.severity, 'WARNING');
  assert.equal(overview.plan.risk.hasShortfall, true);

  const productionDoc = await uploadDocument(ctx.userId, ws, {
    targetType: 'PRODUCTION_REPORT',
    targetId: day1.id,
    title: 'Cutting daily report sheet',
    category: 'PRODUCTION_REPORT',
    fileName: 'cutting-day1.pdf',
    mimeType: 'application/pdf',
    content: Buffer.alloc(180, 4)
  });
  assert.equal((await listDocumentsForTarget(ctx.userId, ws, 'PRODUCTION_REPORT', day1.id)).length, 1);
  assert.ok(productionDoc.id);

  const editedDay1 = await updateProductionDailyReport(ctx.userId, ws, day1.id, {
    actualQuantity: 380,
    remarks: 'Recovered after line fix'
  });
  assert.equal(Number(editedDay1.actualQuantity), 380);
  await rejectsWithField(updateProductionDailyReport(ctx.userId, ws, day1.id, { delayReason: '' }), 'delayReason');
  overview = await getProductionPlanOverview(ctx.userId, ws, productionOrderId);
  assert.ok(overview.plan);
  assert.equal(overview.plan.summary.totalActualQuantity, 1230);
  assert.equal(overview.plan.summary.totalShortfallQuantity, 70);
  assert.equal(overview.plan.summary.overallEfficiencyPercent, 94.62);
  assert.equal(overview.plan.progressPercent, 76.9);
  assert.equal(overview.plan.risk.severity, 'WARNING');

  const closedDay1 = await closeProductionDailyReport(ctx.userId, ws, day1.id);
  assert.equal(closedDay1.status, 'CLOSED');
  assert.ok(closedDay1.closedBy);
  await rejectsWithCode(closeProductionDailyReport(ctx.userId, ws, day1.id), 'PRODUCTION_REPORT_CLOSED');
  await rejectsWithCode(
    updateProductionDailyReport(ctx.userId, ws, day1.id, { actualQuantity: 390 }),
    'PRODUCTION_REPORT_CLOSED'
  );

  let reports = await listProductionReports(ctx.userId, ws, {});
  assert.equal(reports.total, 3);
  assert.deepEqual(reports.summary, {
    totalReportCount: 3,
    openReportCount: 2,
    closedReportCount: 1,
    shortfallReportCount: 2,
    totalPlanQuantity: 1300,
    totalActualQuantity: 1230,
    efficiencyPercent: 94.62,
    wipQuantity: 70
  });
  const sewingReports = await listProductionReports(ctx.userId, ws, { section: 'SEWING' });
  assert.equal(sewingReports.total, 1);
  assert.equal(sewingReports.items[0].lineName, 'Line S1');
  assert.equal(sewingReports.items[0].id, sewingReport.id);
  assert.equal((await listProductionReports(ctx.userId, ws, { status: 'CLOSED' })).total, 1);
  assert.equal((await listProductionReports(ctx.userId, ws, { search: 'Line S1' })).total, 1);
  assert.equal((await listProductionReports(ctx.userId, ws, { fromDate: addDays(today, -1), toDate: addDays(today, -1) })).total, 1);
  assert.ok(day2.id);

  // Overdue shortfall escalates the plan and order risk to critical.
  await updateProductionPlan(ctx.userId, ws, createdPlan.id, { plannedShipDate: addDays(today, -1) });
  overview = await getProductionPlanOverview(ctx.userId, ws, productionOrderId);
  assert.ok(overview.plan);
  assert.equal(overview.plan.risk.severity, 'CRITICAL');
  assert.equal(overview.plan.risk.overduePlan, true);
  assert.equal(overview.plan.risk.hasShortfall, true);
  plans = await listProductionPlans(ctx.userId, ws, { delayedOnly: true });
  assert.equal(plans.total, 1);
  assert.equal(plans.items[0].riskSeverity, 'CRITICAL');
  assert.equal(plans.summary.criticalPlans, 1);
  assert.equal((await listProductionPlans(ctx.userId, ws, { status: 'ACTIVE' })).total, 1);

  const access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  let dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.production);
  assert.equal(dashboard.production.productionOrders, 1);
  assert.equal(dashboard.production.withPlan, 1);
  assert.equal(dashboard.production.activePlans, 1);
  assert.equal(dashboard.production.criticalPlans, 1);
  assert.equal(dashboard.production.todayPlanQuantity, 900);
  assert.equal(dashboard.production.todayActualQuantity, 850);
  assert.equal(dashboard.production.todayEfficiencyPercent, 94.44);
  assert.equal(dashboard.production.items[0].productionOrderId, productionOrderId);
  assert.equal(dashboard.production.items[0].riskSeverity, 'CRITICAL');
  assert.ok(dashboard.quality);
  assert.equal(dashboard.quality.totalInspections, 0);
  assert.ok(dashboard.operationsRisk);
  assert.equal(dashboard.operationsRisk.count, 1);
  assert.equal(dashboard.operationsRisk.criticalCount, 1);

  const orderRisk = await getOrderRisk(ctx.userId, ws, orderId);
  assert.equal(orderRisk.length, 1);
  assert.equal(orderRisk[0].severity, 'CRITICAL');
  assert.deepEqual(riskFactorTypes(orderRisk[0]), ['PRODUCTION']);
  assert.equal(orderRisk[0].factors[0].type, 'PRODUCTION');
  assert.equal(orderRisk[0].factors[0].severity, 'CRITICAL');
  assert.equal(orderRisk[0].factors[0].sourceId, createdPlan.id);
  assert.equal((await getOperationsRisk(ctx.userId, ws)).length, 1);

  // Cancelling the plan clears production risk and blocks edits/reports.
  await updateProductionPlan(ctx.userId, ws, createdPlan.id, { status: 'CANCELLED' });
  overview = await getProductionPlanOverview(ctx.userId, ws, productionOrderId);
  assert.ok(overview.plan);
  assert.equal(overview.plan.status, 'CANCELLED');
  assert.equal(overview.plan.risk.severity, 'NONE');
  await rejectsWithCode(
    updateProductionPlan(ctx.userId, ws, createdPlan.id, { notes: 'After cancel' }),
    'PRODUCTION_PLAN_CANCELLED'
  );
  await rejectsWithCode(
    createProductionDailyReport(ctx.userId, ws, {
      productionOrderId,
      section: 'SEWING',
      planQuantity: 100,
      actualQuantity: 100
    }),
    'PRODUCTION_PLAN_CANCELLED'
  );
  assert.deepEqual(await getOperationsRisk(ctx.userId, ws), []);
  dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.operationsRisk);
  assert.equal(dashboard.operationsRisk.count, 0);

  const order = await getOrder(ctx.userId, ws, orderId);
  const timelineTypes = new Set(order.timeline.map((event) => event.eventType));
  for (const expected of [
    'PRODUCTION_PLAN_CREATED',
    'PRODUCTION_PLAN_UPDATED',
    'PRODUCTION_REPORT_CREATED',
    'PRODUCTION_REPORT_UPDATED',
    'PRODUCTION_REPORT_CLOSED'
  ]) {
    assert.ok(timelineTypes.has(expected), 'Expected timeline event ' + expected);
  }
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.production_plan_created',
    'workflow.production_plan_updated',
    'workflow.production_report_created',
    'workflow.production_report_updated',
    'workflow.production_report_closed'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }
});

test('Quality inspections and defects: results, corrective actions, re-inspection, TNA sync, combined risk and audit', async () => {
  const ctx = await setupWorkspace('FACTORY', 'quality');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P5-QLT-200', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  const fabric = await createFabricBooking(ctx.userId, ws, {
    productionOrderId,
    fabricName: 'Cotton single jersey',
    requiredQuantity: 100,
    unit: 'm',
    bookingDate: today,
    requiredInHouseDate: addDays(today, 5)
  });
  await recordFabricDelivery(ctx.userId, ws, fabric.id, {
    deliveryDate: today,
    receivedQuantity: 100,
    acceptedQuantity: 100,
    rejectedQuantity: 0,
    referenceNo: 'FAB-P5-1'
  });
  const trim = await createTrimBooking(ctx.userId, ws, {
    productionOrderId,
    trimCategory: 'LABEL',
    itemName: 'Woven care label',
    requiredQuantity: 500,
    unit: 'pcs',
    bookingDate: today,
    requiredInHouseDate: addDays(today, 5)
  });
  await recordTrimDelivery(ctx.userId, ws, trim.id, {
    deliveryDate: today,
    receivedQuantity: 500,
    acceptedQuantity: 500,
    rejectedQuantity: 0,
    referenceNo: 'TRM-P5-1'
  });

  const fabricInspection = await createInspection(ctx.userId, ws, {
    productionOrderId,
    fabricBookingId: fabric.id,
    type: 'FABRIC',
    scheduledDate: addDays(today, 1),
    lotQuantity: 1000,
    inspectionQuantity: 1000,
    sampleSize: 50,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'Inspector One',
    inspectionCompany: 'SGS',
    remarks: 'Initial fabric check'
  });
  assert.match(fabricInspection.inspectionNo, /^QC-/);
  assert.equal((await getInspection(ctx.userId, ws, fabricInspection.id)).status, 'SCHEDULED');

  const reportDoc = await uploadDocument(ctx.userId, ws, {
    targetType: 'QUALITY_INSPECTION',
    targetId: fabricInspection.id,
    title: 'Fabric inspection report',
    category: 'QC_REPORT',
    fileName: 'fabric-qc.pdf',
    mimeType: 'application/pdf',
    content: Buffer.alloc(220, 2)
  });
  assert.equal((await listDocumentsForTarget(ctx.userId, ws, 'QUALITY_INSPECTION', fabricInspection.id)).length, 1);
  const updatedInspection = await updateInspection(ctx.userId, ws, fabricInspection.id, {
    scheduledDate: addDays(today, 2),
    sampleSize: 80,
    inspectorName: 'Inspector Two',
    reportDocumentId: reportDoc.id
  });
  assert.equal(updatedInspection.sampleSize, 80);
  assert.equal(updatedInspection.inspectorName, 'Inspector Two');
  assert.equal(updatedInspection.reportDocumentId, reportDoc.id);
  let inspectionDetail = await getInspection(ctx.userId, ws, fabricInspection.id);
  assert.equal(inspectionDetail.scheduledDateString, addDays(today, 2));
  assert.equal(inspectionDetail.resultRecorded, false);
  assert.equal(inspectionDetail.defects.length, 0);

  const trimInspection = await createInspection(ctx.userId, ws, {
    productionOrderId,
    trimBookingId: trim.id,
    type: 'TRIMS',
    scheduledDate: today,
    remarks: 'Trim check'
  });
  const trimPass = await recordInspectionResult(ctx.userId, ws, trimInspection.id, {
    status: 'PASS',
    inspectionDate: today,
    inspectionQuantity: 500,
    sampleSize: 32,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'Inspector Two',
    result: 'Passed trim check'
  });
  assert.equal(trimPass.status, 'PASS');
  assert.equal(trimPass.defectCount, 0);
  await rejectsWithCode(
    recordInspectionResult(ctx.userId, ws, trimInspection.id, {
      status: 'PASS',
      inspectionQuantity: 500,
      sampleSize: 32,
      aqlStandard: 'AQL 2.5',
      inspectorName: 'Inspector Two'
    }),
    'INSPECTION_RESULT_RECORDED'
  );

  const inlineInspection = await createInspection(ctx.userId, ws, {
    productionOrderId,
    type: 'INLINE',
    scheduledDate: today
  });
  await cancelInspection(ctx.userId, ws, inlineInspection.id, 'Duplicate booking');
  assert.equal((await getInspection(ctx.userId, ws, inlineInspection.id)).status, 'CANCELLED');
  await rejectsWithCode(cancelInspection(ctx.userId, ws, inlineInspection.id), 'INSPECTION_LOCKED');
  await rejectsWithCode(updateInspection(ctx.userId, ws, inlineInspection.id, { inspectorName: 'Blocked' }), 'INSPECTION_LOCKED');
  await rejectsWithCode(
    createDefect(ctx.userId, ws, {
      inspectionId: inlineInspection.id,
      code: 'X1',
      description: 'Blocked on cancelled inspection',
      correctiveAction: 'None',
      dueDate: today
    }),
    'INSPECTION_CANCELLED'
  );

  // Failed fabric inspection without explicit defects creates a default corrective action.
  const fabricFail = await recordInspectionResult(ctx.userId, ws, fabricInspection.id, {
    status: 'FAIL',
    inspectionDate: today,
    inspectionQuantity: 1000,
    sampleSize: 80,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'Inspector Two',
    result: 'Shade variation across rolls'
  });
  assert.equal(fabricFail.status, 'FAIL');
  assert.equal(fabricFail.defectCount, 1);
  await rejectsWithCode(updateInspection(ctx.userId, ws, fabricInspection.id, { inspectorName: 'Locked' }), 'INSPECTION_LOCKED');
  await rejectsWithCode(createReinspection(ctx.userId, ws, trimInspection.id, {}), 'INSPECTION_NOT_FAILED');
  inspectionDetail = await getInspection(ctx.userId, ws, fabricInspection.id);
  assert.equal(inspectionDetail.status, 'FAIL');
  assert.equal(inspectionDetail.resultRecorded, true);
  assert.equal(inspectionDetail.defects.length, 1);
  const fallbackDefect = inspectionDetail.defects[0];
  assert.equal(fallbackDefect.code, 'D1');
  assert.equal(fallbackDefect.severity, 'MAJOR');
  assert.equal(fallbackDefect.status, 'OPEN');
  assert.equal(fallbackDefect.dueDateString, addDays(today, 3));
  assert.equal(fallbackDefect.quantity, 80);
  assert.equal(fallbackDefect.overdue.isOverdue, false);

  let riskItems = await getOperationsRisk(ctx.userId, ws);
  assert.equal(riskItems.length, 1);
  assert.equal(riskItems[0].severity, 'WARNING');
  assert.equal(riskItems[0].factors.length, 2);
  assert.ok(riskItems[0].factors.every((factor) => factor.type === 'QUALITY' && factor.severity === 'WARNING'));
  assert.deepEqual(
    riskItems[0].factors.map((factor) => factor.sourceType).sort(),
    ['QUALITY_DEFECT', 'QUALITY_INSPECTION']
  );

  const updatedDefect = await updateDefect(ctx.userId, ws, fallbackDefect.id, {
    status: 'IN_PROGRESS',
    rootCause: 'Dye lot mismatch',
    correctiveAction: 'Re-dye and re-inspect',
    dueDate: addDays(today, 5)
  });
  assert.equal(updatedDefect.status, 'IN_PROGRESS');
  assert.equal(updatedDefect.dueDate.toISOString().slice(0, 10), addDays(today, 5));
  await rejectsWithCode(
    updateDefect(ctx.userId, ws, fallbackDefect.id, { status: 'CLOSED' }),
    'DEFECT_USE_CLOSE_ACTION'
  );

  // Re-inspection lifecycle and TNA synchronization for fabric inspection.
  const fabricReinspection = await createReinspection(ctx.userId, ws, fabricInspection.id, {
    scheduledDate: addDays(today, 1),
    inspectorName: 'Inspector Three',
    remarks: 'Re-check shade'
  });
  assert.notEqual(fabricReinspection.id, fabricInspection.id);
  assert.equal((await getInspection(ctx.userId, ws, fabricInspection.id)).status, 'PENDING_REINSPECTION');
  await rejectsWithCode(createReinspection(ctx.userId, ws, fabricInspection.id, {}), 'REINSPECTION_ALREADY_OPEN');
  const fabricReinspectionPass = await recordInspectionResult(ctx.userId, ws, fabricReinspection.id, {
    status: 'PASS',
    inspectionDate: today,
    inspectionQuantity: 1000,
    sampleSize: 80,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'Inspector Three',
    result: 'Shade within tolerance'
  });
  assert.equal(fabricReinspectionPass.status, 'PASS');
  inspectionDetail = await getInspection(ctx.userId, ws, fabricInspection.id);
  assert.equal(inspectionDetail.status, 'FAIL');
  assert.equal(inspectionDetail.reinspections.length, 1);
  assert.equal(inspectionDetail.reinspections[0].status, 'PASS');

  const planAfterFabric = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(planAfterFabric);
  const fabricActivity = planAfterFabric.plan.activities.find((activity) => activity.code === 'FABRIC_INSPECTION');
  assert.ok(fabricActivity);
  assert.equal(fabricActivity.status, 'COMPLETED');
  assert.equal(fabricActivity.delayReason, null);

  // Failed final inspection with explicit critical and minor defects.
  const finalInspection = await createInspection(ctx.userId, ws, {
    productionOrderId,
    type: 'FINAL',
    scheduledDate: today,
    lotQuantity: 500
  });
  const finalFail = await recordInspectionResult(ctx.userId, ws, finalInspection.id, {
    status: 'FAIL',
    inspectionDate: today,
    inspectionQuantity: 500,
    sampleSize: 32,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'Inspector Four',
    result: 'Critical seam defects found',
    defects: [
      {
        code: 'ST-01',
        description: 'Open seam at armhole',
        severity: 'CRITICAL',
        quantity: 5,
        rootCause: 'Machine tension',
        correctiveAction: 'Re-train stitching operator',
        responsibleParty: 'Sewing supervisor',
        dueDate: addDays(today, -1),
        reInspectionDate: addDays(today, 1)
      },
      {
        code: 'ST-02',
        description: 'Loose thread',
        severity: 'MINOR',
        quantity: 12,
        correctiveAction: 'Trim loose threads',
        dueDate: addDays(today, 2)
      }
    ]
  });
  assert.equal(finalFail.status, 'FAIL');
  assert.equal(finalFail.defectCount, 2);
  const finalDetail = await getInspection(ctx.userId, ws, finalInspection.id);
  assert.equal(finalDetail.defects.length, 2);
  const stitchDefect = finalDetail.defects.find((defect) => defect.code === 'ST-01');
  assert.ok(stitchDefect);
  assert.equal(stitchDefect.severity, 'CRITICAL');
  assert.equal(stitchDefect.overdue.isOverdue, true);
  assert.equal(stitchDefect.overdue.overdueDays, 1);
  assert.equal(stitchDefect.dueDateString, addDays(today, -1));
  const threadDefect = finalDetail.defects.find((defect) => defect.code === 'ST-02');
  assert.ok(threadDefect);
  assert.equal(threadDefect.overdue.isOverdue, false);
  const overdueDefects = await listDefects(ctx.userId, ws, { overdueOnly: true });
  assert.equal(overdueDefects.total, 1);
  assert.equal(overdueDefects.items[0].code, 'ST-01');
  const criticalDefects = await listDefects(ctx.userId, ws, { severity: 'CRITICAL' });
  assert.ok(criticalDefects.items.some((defect) => defect.id === stitchDefect.id));
  assert.ok(criticalDefects.summary.criticalOpen >= 1);

  const standaloneDefect = await createDefect(ctx.userId, ws, {
    inspectionId: finalInspection.id,
    code: 'ST-03',
    description: 'Missing care label',
    severity: 'MAJOR',
    quantity: 3,
    correctiveAction: 'Attach care labels',
    dueDate: addDays(today, 1)
  });
  assert.equal(standaloneDefect.status, 'OPEN');
  assert.equal((await getDefect(ctx.userId, ws, standaloneDefect.id)).code, 'ST-03');
  await rejectsWithField(
    createDefect(ctx.userId, ws, {
      inspectionId: finalInspection.id,
      code: 'ST-03',
      description: 'Duplicate code',
      correctiveAction: 'Should fail',
      dueDate: addDays(today, 1)
    }),
    'code'
  );
  await uploadDocument(ctx.userId, ws, {
    targetType: 'QUALITY_DEFECT',
    targetId: standaloneDefect.id,
    title: 'Corrective action photo',
    category: 'DEFECT_EVIDENCE',
    fileName: 'care-label.png',
    mimeType: 'image/png',
    content: Buffer.alloc(140, 6)
  });
  assert.equal((await listDocumentsForTarget(ctx.userId, ws, 'QUALITY_DEFECT', standaloneDefect.id)).length, 1);

  // Combined order risk: failed final inspection and open critical/overdue defects.
  let orderRisk = await getOrderRisk(ctx.userId, ws, orderId);
  assert.equal(orderRisk.length, 1);
  assert.equal(orderRisk[0].orderId, orderId);
  assert.equal(orderRisk[0].productionOrderId, productionOrderId);
  assert.equal(orderRisk[0].severity, 'CRITICAL');
  assert.equal(orderRisk[0].factors.length, 5);
  assert.ok(orderRisk[0].factors.every((factor) => factor.type === 'QUALITY'));
  assert.deepEqual(riskFactorTypes(orderRisk[0]), ['QUALITY']);
  const criticalFactors = orderRisk[0].factors.filter((factor) => factor.severity === 'CRITICAL');
  assert.equal(criticalFactors.length, 2);
  assert.ok(criticalFactors.some((factor) => factor.sourceType === 'QUALITY_INSPECTION' && factor.sourceId === finalInspection.id));
  assert.ok(criticalFactors.some((factor) => factor.sourceType === 'QUALITY_DEFECT' && factor.sourceId === stitchDefect.id));
  assert.ok(orderRisk[0].factors.slice(0, 2).every((factor) => factor.severity === 'CRITICAL'));
  assert.ok(orderRisk[0].factors.slice(2).every((factor) => factor.severity === 'WARNING'));
  const factorKeys = new Set(
    orderRisk[0].factors.map((factor) => factor.type + '|' + factor.sourceType + '|' + factor.sourceId + '|' + factor.message)
  );
  assert.equal(factorKeys.size, 5);

  // Passing final re-inspection clears the failed-inspection factor and finishes the TNA activity.
  const finalReinspection = await createReinspection(ctx.userId, ws, finalInspection.id, { scheduledDate: today });
  assert.equal((await getInspection(ctx.userId, ws, finalInspection.id)).status, 'PENDING_REINSPECTION');
  await rejectsWithCode(createReinspection(ctx.userId, ws, finalInspection.id, {}), 'REINSPECTION_ALREADY_OPEN');
  const finalReinspectionPass = await recordInspectionResult(ctx.userId, ws, finalReinspection.id, {
    status: 'PASS',
    inspectionDate: today,
    inspectionQuantity: 500,
    sampleSize: 32,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'Inspector Four',
    result: 'Re-inspection passed'
  });
  assert.equal(finalReinspectionPass.status, 'PASS');
  inspectionDetail = await getInspection(ctx.userId, ws, finalInspection.id);
  assert.equal(inspectionDetail.status, 'FAIL');
  assert.equal(inspectionDetail.reinspections[0].status, 'PASS');
  const planAfterFinal = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(planAfterFinal);
  const finalActivity = planAfterFinal.plan.activities.find((activity) => activity.code === 'FINAL_INSPECTION');
  assert.ok(finalActivity);
  assert.equal(finalActivity.status, 'COMPLETED');
  assert.equal(finalActivity.delayReason, null);
  const qualityChanges = await getSystemPrisma().tnaActivityChange.findMany({
    where: { workspaceId: ws, changeType: 'QUALITY_SYNC' }
  });
  assert.ok(qualityChanges.length >= 4);
  assert.ok(new Set(qualityChanges.map((change) => change.activityId)).size >= 2);

  orderRisk = await getOrderRisk(ctx.userId, ws, orderId);
  assert.equal(orderRisk.length, 1);
  assert.equal(orderRisk[0].factors.length, 4);
  assert.ok(orderRisk[0].factors.every((factor) => factor.sourceType === 'QUALITY_DEFECT'));

  // Closing defects removes them from risk; closing all defects clears order risk.
  assert.equal((await closeDefect(ctx.userId, ws, threadDefect.id, 'Threads trimmed')).status, 'CLOSED');
  await rejectsWithCode(closeDefect(ctx.userId, ws, threadDefect.id), 'DEFECT_CLOSED');
  await rejectsWithCode(updateDefect(ctx.userId, ws, threadDefect.id, { description: 'Closed edit' }), 'DEFECT_CLOSED');
  orderRisk = await getOrderRisk(ctx.userId, ws, orderId);
  assert.equal(orderRisk.length, 1);
  assert.equal(orderRisk[0].factors.length, 3);
  assert.equal(orderRisk[0].severity, 'CRITICAL');
  await closeDefect(ctx.userId, ws, stitchDefect.id, 'Seam rechecked');
  await closeDefect(ctx.userId, ws, fallbackDefect.id, 'Re-dye verified');
  await closeDefect(ctx.userId, ws, standaloneDefect.id, 'Labels attached');
  assert.deepEqual(await getOperationsRisk(ctx.userId, ws), []);

  const defects = await listDefects(ctx.userId, ws, {});
  assert.equal(defects.total, 4);
  assert.equal(defects.summary.open, 0);
  assert.equal(defects.summary.inProgress, 0);
  assert.equal(defects.summary.closed, 4);
  assert.equal(defects.summary.overdue, 0);
  assert.equal(defects.summary.criticalOpen, 0);

  const inspections = await listInspections(ctx.userId, ws, {});
  assert.equal(inspections.total, 6);
  assert.deepEqual(inspections.summary, {
    total: 6,
    scheduled: 0,
    passed: 3,
    failed: 2,
    pendingReinspection: 0,
    cancelled: 1,
    overdueScheduled: 0,
    failedFinal: 1,
    passRatePercent: 60
  });
  assert.equal((await listInspections(ctx.userId, ws, { status: 'FAIL' })).total, 2);
  assert.equal((await listInspections(ctx.userId, ws, { type: 'TRIMS' })).total, 1);

  const access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  const dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.quality);
  assert.equal(dashboard.quality.totalInspections, 6);
  assert.equal(dashboard.quality.passed, 3);
  assert.equal(dashboard.quality.failed, 2);
  assert.equal(dashboard.quality.pendingReinspection, 0);
  assert.equal(dashboard.quality.failedFinal, 1);
  assert.equal(dashboard.quality.passRatePercent, 60);
  assert.equal(dashboard.quality.openDefects, 0);
  assert.equal(dashboard.quality.overdueDefects, 0);
  assert.equal(dashboard.quality.criticalOpenDefects, 0);
  assert.ok(dashboard.operationsRisk);
  assert.equal(dashboard.operationsRisk.count, 0);

  const order = await getOrder(ctx.userId, ws, orderId);
  const timelineTypes = new Set(order.timeline.map((event) => event.eventType));
  for (const expected of [
    'QUALITY_INSPECTION_SCHEDULED',
    'QUALITY_INSPECTION_UPDATED',
    'QUALITY_INSPECTION_PASSED',
    'QUALITY_INSPECTION_FAILED',
    'QUALITY_INSPECTION_CANCELLED',
    'QUALITY_REINSPECTION_CREATED',
    'DEFECT_CORRECTIVE_ACTION_CREATED',
    'DEFECT_UPDATED',
    'DEFECT_CLOSED',
    'TNA_ACTIVITY_QUALITY_SYNCED'
  ]) {
    assert.ok(timelineTypes.has(expected), 'Expected timeline event ' + expected);
  }
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.quality_inspection_created',
    'workflow.quality_inspection_updated',
    'workflow.quality_inspection_result_recorded',
    'workflow.quality_reinspection_created',
    'workflow.quality_inspection_cancelled',
    'workflow.defect_created',
    'workflow.defect_updated',
    'workflow.defect_closed',
    'workflow.tna_activity_quality_synced'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }
});

test('Phase 5 permissions, role scope and subscription feature gates', async () => {
  const ctx = await setupWorkspace('FACTORY', 'permissions');
  const ws = ctx.workspaceId;
  const today = todayString();
  const order1 = await confirmedOrder(ctx, 'P5-PRM-100', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  const order2 = await confirmedOrder(ctx, 'P5-PRM-200', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(order1.productionOrderId);
  assert.ok(order2.productionOrderId);

  const plan1 = await createProductionPlan(ctx.userId, ws, {
    productionOrderId: order1.productionOrderId,
    status: 'ACTIVE',
    lines: [{ section: 'CUTTING', lineName: 'Line 1', plannedQuantity: 100 }]
  });
  const report1 = await createProductionDailyReport(ctx.userId, ws, {
    productionOrderId: order1.productionOrderId,
    section: 'CUTTING',
    planQuantity: 100,
    actualQuantity: 100
  });
  assert.equal(report1.lineName, 'Line 1');
  const inspection1 = await createInspection(ctx.userId, ws, {
    productionOrderId: order1.productionOrderId,
    type: 'INLINE',
    scheduledDate: today
  });

  const seatsBefore = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(seatsBefore.seats.assigned, 1);
  const productionUser = await inviteWithRole(ctx.userId, ws, 'production', 'production@phase5.test', 'Production User');
  const qualityUser = await inviteWithRole(ctx.userId, ws, 'quality', 'quality@phase5.test', 'Quality User');
  const merchandiser = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch@phase5.test', 'Merch User');
  const viewer = await inviteWithRole(ctx.userId, ws, 'viewer', 'viewer@phase5.test', 'Viewer User');
  const seatsAfter = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(seatsAfter.seats.assigned, 5);

  const passInput = {
    status: 'PASS' as const,
    inspectionDate: today,
    inspectionQuantity: 300,
    sampleSize: 32,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'QC Lead',
    result: 'Passed'
  };

  // Production role owns plans/reports but cannot record QC results or manage quality records.
  const productionPlan = await createProductionPlan(productionUser.userId, ws, {
    productionOrderId: order2.productionOrderId,
    lines: [{ section: 'SEWING', lineName: 'Line P', plannedQuantity: 200 }]
  });
  assert.match(productionPlan.planNo, /^PPL-/);
  assert.equal((await updateProductionPlan(productionUser.userId, ws, productionPlan.id, { status: 'ACTIVE' })).changed, true);
  const productionReport = await createProductionDailyReport(productionUser.userId, ws, {
    productionOrderId: order2.productionOrderId,
    section: 'SEWING',
    planQuantity: 100,
    actualQuantity: 90,
    delayReason: 'Line stop'
  });
  assert.equal(productionReport.lineName, 'Line P');
  assert.equal(Number((await updateProductionDailyReport(productionUser.userId, ws, productionReport.id, { actualQuantity: 95 })).actualQuantity), 95);
  assert.equal((await closeProductionDailyReport(productionUser.userId, ws, productionReport.id)).status, 'CLOSED');
  await rejectsWithCode(
    createProductionPlan(productionUser.userId, ws, {
      productionOrderId: order2.productionOrderId,
      lines: [{ section: 'SEWING', lineName: 'Line P2', plannedQuantity: 100 }]
    }),
    'PRODUCTION_PLAN_EXISTS'
  );
  await rejectsWithCode(recordInspectionResult(productionUser.userId, ws, inspection1.id, passInput), 'FORBIDDEN');
  await rejectsWithCode(
    createInspection(productionUser.userId, ws, { productionOrderId: order1.productionOrderId, type: 'TRIMS' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(updateInspection(productionUser.userId, ws, inspection1.id, { inspectorName: 'Blocked' }), 'FORBIDDEN');
  await rejectsWithCode(
    createDefect(productionUser.userId, ws, {
      inspectionId: inspection1.id,
      code: 'P1',
      description: 'Blocked',
      correctiveAction: 'None',
      dueDate: today
    }),
    'FORBIDDEN'
  );
  assert.ok((await listInspections(productionUser.userId, ws, {})).total >= 1);

  // Quality role owns inspections/defects but cannot create production plans or reports.
  const qualityInspection = await createInspection(qualityUser.userId, ws, {
    productionOrderId: order1.productionOrderId,
    type: 'MIDLINE',
    scheduledDate: today
  });
  await updateInspection(qualityUser.userId, ws, qualityInspection.id, {
    inspectorName: 'QC Lead',
    aqlStandard: 'AQL 2.5'
  });
  assert.equal((await recordInspectionResult(qualityUser.userId, ws, qualityInspection.id, passInput)).status, 'PASS');
  const qualityDefect = await createDefect(qualityUser.userId, ws, {
    inspectionId: qualityInspection.id,
    code: 'Q1',
    description: 'Loose stitch',
    severity: 'MINOR',
    correctiveAction: 'Fix stitch',
    dueDate: addDays(today, 1)
  });
  assert.equal((await updateDefect(qualityUser.userId, ws, qualityDefect.id, { status: 'IN_PROGRESS' })).status, 'IN_PROGRESS');
  assert.equal((await closeDefect(qualityUser.userId, ws, qualityDefect.id, 'Verified')).status, 'CLOSED');
  await rejectsWithCode(
    createProductionPlan(qualityUser.userId, ws, {
      productionOrderId: order1.productionOrderId,
      lines: [{ section: 'CUTTING', lineName: 'Line Q', plannedQuantity: 100 }]
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(updateProductionPlan(qualityUser.userId, ws, plan1.id, { notes: 'Blocked' }), 'FORBIDDEN');
  await rejectsWithCode(
    createProductionDailyReport(qualityUser.userId, ws, {
      productionOrderId: order2.productionOrderId,
      section: 'SEWING',
      planQuantity: 10,
      actualQuantity: 10
    }),
    'FORBIDDEN'
  );
  assert.ok((await listProductionPlans(qualityUser.userId, ws, {})).total >= 1);
  assert.ok((await listProductionReports(qualityUser.userId, ws, {})).total >= 1);

  // Merchandiser can update production plans per seeded permissions but cannot create/close or record QC results.
  assert.equal(
    (await updateProductionPlan(merchandiser.userId, ws, plan1.id, { notes: 'Merchandiser note' })).changed,
    true
  );
  assert.equal((await getProductionPlanOverview(merchandiser.userId, ws, order1.productionOrderId)).plan?.notes, 'Merchandiser note');
  await rejectsWithCode(
    createProductionPlan(merchandiser.userId, ws, {
      productionOrderId: order2.productionOrderId,
      lines: [{ section: 'SEWING', lineName: 'Merch line', plannedQuantity: 100 }]
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    createProductionDailyReport(merchandiser.userId, ws, {
      productionOrderId: order1.productionOrderId,
      section: 'CUTTING',
      planQuantity: 100,
      actualQuantity: 100
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(closeProductionDailyReport(merchandiser.userId, ws, report1.id), 'FORBIDDEN');
  await rejectsWithCode(recordInspectionResult(merchandiser.userId, ws, inspection1.id, passInput), 'FORBIDDEN');
  await rejectsWithCode(
    createInspection(merchandiser.userId, ws, { productionOrderId: order1.productionOrderId, type: 'FINAL' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    createDefect(merchandiser.userId, ws, {
      inspectionId: inspection1.id,
      code: 'M1',
      description: 'Blocked',
      correctiveAction: 'None',
      dueDate: today
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(closeDefect(merchandiser.userId, ws, qualityDefect.id), 'FORBIDDEN');
  assert.ok((await listInspections(merchandiser.userId, ws, {})).total >= 1);

  // Viewer is read-only across Phase 5 records.
  assert.ok((await listProductionPlans(viewer.userId, ws, {})).total >= 1);
  assert.ok((await getProductionPlanOverview(viewer.userId, ws, order1.productionOrderId)).plan);
  assert.ok((await getInspection(viewer.userId, ws, inspection1.id)).inspectionNo);
  assert.ok((await listDefects(viewer.userId, ws, {})).total >= 1);
  await rejectsWithCode(
    createProductionPlan(viewer.userId, ws, {
      productionOrderId: order1.productionOrderId,
      lines: [{ section: 'CUTTING', lineName: 'Viewer line', plannedQuantity: 100 }]
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(updateProductionPlan(viewer.userId, ws, plan1.id, { notes: 'Viewer edit' }), 'FORBIDDEN');
  await rejectsWithCode(
    createProductionDailyReport(viewer.userId, ws, {
      productionOrderId: order1.productionOrderId,
      section: 'CUTTING',
      planQuantity: 100,
      actualQuantity: 100
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(updateProductionDailyReport(viewer.userId, ws, report1.id, { remarks: 'Blocked' }), 'FORBIDDEN');
  await rejectsWithCode(
    createInspection(viewer.userId, ws, { productionOrderId: order1.productionOrderId, type: 'INLINE' }),
    'FORBIDDEN'
  );
  await rejectsWithCode(recordInspectionResult(viewer.userId, ws, inspection1.id, passInput), 'FORBIDDEN');
  await rejectsWithCode(updateDefect(viewer.userId, ws, qualityDefect.id, { description: 'Blocked' }), 'FORBIDDEN');
  await rejectsWithCode(closeDefect(viewer.userId, ws, qualityDefect.id), 'FORBIDDEN');

  // Feature gates hide modules from services and dashboard without deleting data.
  await setPlanFeature(ws, 'module.production', { enabled: false });
  await rejectsWithCode(listProductionPlans(ctx.userId, ws, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(getProductionPlanOverview(ctx.userId, ws, order1.productionOrderId), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    createProductionPlan(ctx.userId, ws, {
      productionOrderId: order1.productionOrderId,
      lines: [{ section: 'CUTTING', lineName: 'Gated', plannedQuantity: 10 }]
    }),
    'FEATURE_NOT_ENABLED'
  );
  let access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  let dashboard = await getDashboardSummary(access);
  assert.equal(dashboard.production, null);
  assert.ok(dashboard.quality);
  await setPlanFeature(ws, 'module.production', { enabled: true });
  dashboard = await getDashboardSummary(await getWorkspaceAccess(ctx.userId, ws).then((value) => {
    assert.ok(value);
    return value;
  }));
  assert.ok(dashboard.production);
  assert.ok((await listProductionPlans(ctx.userId, ws, {})).total >= 1);

  await setPlanFeature(ws, 'module.quality', { enabled: false });
  await rejectsWithCode(listInspections(ctx.userId, ws, {}), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(getInspection(ctx.userId, ws, inspection1.id), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    createInspection(ctx.userId, ws, { productionOrderId: order1.productionOrderId, type: 'INLINE' }),
    'FEATURE_NOT_ENABLED'
  );
  await rejectsWithCode(
    createDefect(ctx.userId, ws, {
      inspectionId: inspection1.id,
      code: 'GATE',
      description: 'Gated',
      correctiveAction: 'None',
      dueDate: today
    }),
    'FEATURE_NOT_ENABLED'
  );
  access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  dashboard = await getDashboardSummary(access);
  assert.equal(dashboard.quality, null);
  await setPlanFeature(ws, 'module.quality', { enabled: true });
  access = await getWorkspaceAccess(ctx.userId, ws);
  assert.ok(access);
  dashboard = await getDashboardSummary(access);
  assert.ok(dashboard.quality);
  assert.ok((await listInspections(ctx.userId, ws, {})).total >= 1);
});

test('Phase 5 isolation: cross-tenant denials, RLS on all tables, least-privilege grants and buying-house compatibility', async () => {
  const ctx = await setupWorkspace('FACTORY', 'isolation');
  const ws = ctx.workspaceId;
  const today = todayString();
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'P5-ISO-400', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.ok(productionOrderId);

  const plan = await createProductionPlan(ctx.userId, ws, {
    productionOrderId,
    status: 'ACTIVE',
    lines: [{ section: 'CUTTING', lineName: 'Line A', plannedQuantity: 100 }]
  });
  const report = await createProductionDailyReport(ctx.userId, ws, {
    productionOrderId,
    section: 'CUTTING',
    planQuantity: 100,
    actualQuantity: 100
  });
  const inspection = await createInspection(ctx.userId, ws, {
    productionOrderId,
    type: 'FINAL',
    scheduledDate: today
  });
  const failResult = await recordInspectionResult(ctx.userId, ws, inspection.id, {
    status: 'FAIL',
    inspectionDate: today,
    inspectionQuantity: 100,
    sampleSize: 100,
    aqlStandard: 'AQL 2.5',
    inspectorName: 'Inspector Guard',
    result: 'Guard failure'
  });
  assert.equal(failResult.defectCount, 1);
  const defect = await getSystemPrisma().qualityDefect.findFirstOrThrow({ where: { workspaceId: ws, inspectionId: inspection.id } });

  // Every Phase 5 table has rows for this workspace.
  const tenantCounts = await withTenant(ws, ctx.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE5_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of PHASE5_TABLES) {
    assert.ok((tenantCounts[table] ?? 0) > 0, 'Expected at least one row in ' + table);
  }

  // Without tenant context the application role sees zero rows in every Phase 5 table.
  const app = getAppPrisma();
  for (const table of PHASE5_TABLES) {
    const rows = (await app.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
      count: number;
    }>;
    assert.equal(rows[0]?.count, 0, 'Expected RLS to hide rows from ' + table + ' without context');
  }

  // Second tenant sees none of the first tenant's rows and cannot address them by ID.
  const other = await registerVerified({
    email: 'other-isolation@phase5.test',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Other Isolation Apparel'
  });
  const otherWs = other.workspaceId;
  const otherCounts = await withTenant(otherWs, other.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE5_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of PHASE5_TABLES) {
    assert.equal(otherCounts[table], 0, 'Expected other tenant to see zero rows in ' + table);
  }
  await rejectsWithCode(getProductionPlanOverview(other.userId, otherWs, productionOrderId), 'NOT_FOUND');
  await rejectsWithCode(updateProductionPlan(other.userId, otherWs, plan.id, { notes: 'Cross tenant' }), 'NOT_FOUND');
  await rejectsWithCode(
    createProductionPlan(other.userId, otherWs, {
      productionOrderId,
      lines: [{ section: 'CUTTING', lineName: 'Cross tenant', plannedQuantity: 10 }]
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    createProductionDailyReport(other.userId, otherWs, {
      productionOrderId,
      section: 'CUTTING',
      planQuantity: 10,
      actualQuantity: 10
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(updateProductionDailyReport(other.userId, otherWs, report.id, { actualQuantity: 50 }), 'NOT_FOUND');
  await rejectsWithCode(closeProductionDailyReport(other.userId, otherWs, report.id), 'NOT_FOUND');
  await rejectsWithCode(getProductionReport(other.userId, otherWs, report.id), 'NOT_FOUND');
  assert.equal((await listProductionPlans(other.userId, otherWs, {})).items.length, 0);
  assert.equal((await listProductionReports(other.userId, otherWs, {})).total, 0);
  await rejectsWithCode(
    createInspection(other.userId, otherWs, { productionOrderId, type: 'INLINE' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(getInspection(other.userId, otherWs, inspection.id), 'NOT_FOUND');
  await rejectsWithCode(updateInspection(other.userId, otherWs, inspection.id, { inspectorName: 'Cross' }), 'NOT_FOUND');
  await rejectsWithCode(
    recordInspectionResult(other.userId, otherWs, inspection.id, {
      status: 'PASS',
      inspectionQuantity: 100,
      sampleSize: 10,
      aqlStandard: 'AQL 2.5',
      inspectorName: 'Cross'
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(createReinspection(other.userId, otherWs, inspection.id, {}), 'NOT_FOUND');
  await rejectsWithCode(cancelInspection(other.userId, otherWs, inspection.id), 'NOT_FOUND');
  await rejectsWithCode(
    createDefect(other.userId, otherWs, {
      inspectionId: inspection.id,
      code: 'X1',
      description: 'Cross tenant',
      correctiveAction: 'None',
      dueDate: today
    }),
    'NOT_FOUND'
  );
  await rejectsWithCode(getDefect(other.userId, otherWs, defect.id), 'NOT_FOUND');
  await rejectsWithCode(updateDefect(other.userId, otherWs, defect.id, { description: 'Cross tenant' }), 'NOT_FOUND');
  await rejectsWithCode(closeDefect(other.userId, otherWs, defect.id, 'Cross tenant'), 'NOT_FOUND');
  assert.equal((await listInspections(other.userId, otherWs, {})).total, 0);
  assert.equal((await listDefects(other.userId, otherWs, {})).total, 0);
  assert.deepEqual(await getOperationsRisk(other.userId, otherWs), []);
  assert.equal(await withTenant(otherWs, other.userId, (tx) => tx.productionPlan.findUnique({ where: { id: plan.id } })), null);
  assert.equal(await withTenant(otherWs, other.userId, (tx) => tx.productionDailyReport.findUnique({ where: { id: report.id } })), null);
  assert.equal(await withTenant(otherWs, other.userId, (tx) => tx.qualityInspection.findUnique({ where: { id: inspection.id } })), null);
  assert.equal(await withTenant(otherWs, other.userId, (tx) => tx.qualityDefect.findUnique({ where: { id: defect.id } })), null);

  // Least-privilege grants: operational records are never deleted by the application role.
  const privileges = (await getSystemPrisma().$queryRawUnsafe(
    "SELECT has_table_privilege('gmms_app', 'production_plans', 'SELECT') AS plan_sel, has_table_privilege('gmms_app', 'production_plans', 'INSERT') AS plan_ins, has_table_privilege('gmms_app', 'production_plans', 'UPDATE') AS plan_upd, has_table_privilege('gmms_app', 'production_plans', 'DELETE') AS plan_del, " +
      "has_table_privilege('gmms_app', 'production_plan_lines', 'SELECT') AS line_sel, has_table_privilege('gmms_app', 'production_plan_lines', 'INSERT') AS line_ins, has_table_privilege('gmms_app', 'production_plan_lines', 'UPDATE') AS line_upd, has_table_privilege('gmms_app', 'production_plan_lines', 'DELETE') AS line_del, " +
      "has_table_privilege('gmms_app', 'production_daily_reports', 'SELECT') AS report_sel, has_table_privilege('gmms_app', 'production_daily_reports', 'INSERT') AS report_ins, has_table_privilege('gmms_app', 'production_daily_reports', 'UPDATE') AS report_upd, has_table_privilege('gmms_app', 'production_daily_reports', 'DELETE') AS report_del, " +
      "has_table_privilege('gmms_app', 'quality_inspections', 'SELECT') AS insp_sel, has_table_privilege('gmms_app', 'quality_inspections', 'INSERT') AS insp_ins, has_table_privilege('gmms_app', 'quality_inspections', 'UPDATE') AS insp_upd, has_table_privilege('gmms_app', 'quality_inspections', 'DELETE') AS insp_del, " +
      "has_table_privilege('gmms_app', 'quality_defects', 'SELECT') AS defect_sel, has_table_privilege('gmms_app', 'quality_defects', 'INSERT') AS defect_ins, has_table_privilege('gmms_app', 'quality_defects', 'UPDATE') AS defect_upd, has_table_privilege('gmms_app', 'quality_defects', 'DELETE') AS defect_del"
  )) as Array<Record<string, boolean>>;
  assert.deepEqual(privileges[0], {
    plan_sel: true,
    plan_ins: true,
    plan_upd: true,
    plan_del: false,
    line_sel: true,
    line_ins: true,
    line_upd: true,
    line_del: true,
    report_sel: true,
    report_ins: true,
    report_upd: true,
    report_del: false,
    insp_sel: true,
    insp_ins: true,
    insp_upd: true,
    insp_del: false,
    defect_sel: true,
    defect_ins: true,
    defect_upd: true,
    defect_del: false
  });

  const attempts: Array<{ label: string; sql: string }> = [
    {
      label: 'production_plans DELETE',
      sql: "DELETE FROM \"production_plans\" WHERE id = '" + plan.id + "'::uuid"
    },
    {
      label: 'production_daily_reports DELETE',
      sql: "DELETE FROM \"production_daily_reports\" WHERE id = '" + report.id + "'::uuid"
    },
    {
      label: 'quality_inspections DELETE',
      sql: "DELETE FROM \"quality_inspections\" WHERE id = '" + inspection.id + "'::uuid"
    },
    {
      label: 'quality_defects DELETE',
      sql: "DELETE FROM \"quality_defects\" WHERE id = '" + defect.id + "'::uuid"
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
  assert.equal(await getSystemPrisma().productionPlan.count({ where: { workspaceId: ws } }), 1);
  assert.equal(await getSystemPrisma().productionDailyReport.count({ where: { workspaceId: ws } }), 1);
  assert.equal(await getSystemPrisma().qualityInspection.count({ where: { workspaceId: ws } }), 1);
  assert.equal(await getSystemPrisma().qualityDefect.count({ where: { workspaceId: ws } }), 1);

  // Plan lines are editable child configuration rows and may be replaced/deleted.
  const deletedLine = await withTenant(ws, ctx.userId, async (tx) => {
    const tempLine = await tx.productionPlanLine.create({
      data: {
        workspaceId: ws,
        planId: plan.id,
        section: 'PACKING',
        lineName: 'Temporary line',
        plannedQuantity: new Prisma.Decimal(5)
      }
    });
    await tx.productionPlanLine.delete({ where: { id: tempLine.id } });
    return tx.productionPlanLine.findUnique({ where: { id: tempLine.id } });
  });
  assert.equal(deletedLine, null);

  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.production_plan_created',
    'workflow.production_report_created',
    'workflow.quality_inspection_created',
    'workflow.quality_inspection_result_recorded',
    'workflow.defect_created'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }

  // Buying-house compatibility: Phase 5 records attach to allocated production orders.
  const bh = await setupWorkspace('BUYING_HOUSE', 'bh-p5');
  const bhOrder = await confirmedOrder(bh, 'P5-BH-500', {
    confirmationDate: today,
    shipmentDate: addDays(today, 60)
  });
  assert.equal(bhOrder.productionOrderId, null);
  const allocation = await allocateProductionOrder(bh.userId, bh.workspaceId, bhOrder.orderId, {
    factoryId: bh.factoryA,
    quantity: 600,
    factoryPoNo: 'FPO-P5-1',
    shipmentDate: addDays(today, 45)
  });
  const bhPlan = await createProductionPlan(bh.userId, bh.workspaceId, {
    productionOrderId: allocation.id,
    lines: [{ section: 'SEWING', lineName: 'BH Line', plannedQuantity: 600 }]
  });
  const bhReport = await createProductionDailyReport(bh.userId, bh.workspaceId, {
    productionOrderId: allocation.id,
    section: 'SEWING',
    planQuantity: 300,
    actualQuantity: 300
  });
  const bhInspection = await createInspection(bh.userId, bh.workspaceId, {
    productionOrderId: allocation.id,
    type: 'MIDLINE',
    scheduledDate: today
  });
  assert.ok(bhPlan.id);
  assert.equal(bhReport.lineName, 'BH Line');
  assert.ok(bhInspection.inspectionNo.startsWith('QC-'));
  const bhOverview = await getProductionPlanOverview(bh.userId, bh.workspaceId, allocation.id);
  assert.ok(bhOverview.plan);
  assert.equal(bhOverview.plan.summary.totalActualQuantity, 300);
  // No cross-tenant access from the buying-house workspace to the factory workspace.
  await rejectsWithCode(getInspection(bh.userId, bh.workspaceId, inspection.id), 'NOT_FOUND');
  await rejectsWithCode(getProductionPlanOverview(bh.userId, bh.workspaceId, productionOrderId), 'NOT_FOUND');
  assert.ok(orderId);
});

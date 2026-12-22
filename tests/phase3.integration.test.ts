import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { registerAccount, verifyEmail } from '../src/lib/auth/auth-service';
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
import {
  getOrder,
  updateOrder,
  confirmOrder,
  allocateProductionOrder,
  updateProductionOrder
} from '../src/lib/workflow/orders';
import { uploadDocument, listDocumentsForTarget } from '../src/lib/workflow/documents';
import {
  TNA_STANDARD_ACTIVITIES,
  productCategorySeeds,
  reminderRuleSeeds
} from '../prisma/seed-data';
import {
  addDaysToDateString,
  applyRiskToViews,
  computeActivityView,
  computeTnaRisk,
  todayInTimeZone,
  type TnaActivityCalcInput
} from '../src/lib/workflow/tna-calc';
import {
  listTnaTemplates,
  getTnaTemplate,
  createTnaTemplate,
  updateTnaTemplate,
  setTnaTemplateActive,
  regenerateTnaPlan,
  getTnaBoard,
  listTnaPlans,
  getTnaPlanForProductionOrder,
  getTnaActivity,
  updateTnaActivity,
  listTnaCategories,
  type TnaTemplateInput
} from '../src/lib/workflow/tna';
import {
  createFollowUpEntry,
  correctFollowUpEntry,
  listFollowUpEntries,
  getFollowUpEntry,
  getFollowUpWorklist,
  listFollowUpTargetOptions
} from '../src/lib/workflow/followups';
import {
  listNotifications,
  markNotificationRead,
  getNotificationPreference,
  updateNotificationPreferences,
  listReminderRules,
  createReminderRule,
  updateReminderRule,
  setReminderRuleActive,
  runWorkspaceNotificationScheduler,
  runNotificationScheduler,
  listNotificationDeliveries,
  computeNotificationQuota,
  assertNotificationQuota,
  notificationMonthlyWindow
} from '../src/lib/workflow/notifications';

const PASSWORD = 'CorrectHorse!1';
const MEMBER_PASSWORD = 'MemberPass!2026';
const TIME_ZONE = 'Asia/Dhaka';

const PHASE3_TABLES = [
  'tna_templates',
  'tna_template_lines',
  'tna_plans',
  'tna_activities',
  'tna_activity_changes',
  'follow_up_entries',
  'notifications',
  'notification_preferences',
  'reminder_rules',
  'notification_deliveries',
  'notification_digests'
];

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
    email: 'owner-' + suffix + '@phase3.test',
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
    orderConfirmationDate: options.confirmationDate ?? todayInTimeZone(TIME_ZONE)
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

async function setPlanFeature(workspaceId: string, featureKey: string, data: { enabled?: boolean; limitValue?: number | null }) {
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

async function createTemplate(
  ctx: Ctx,
  input: { name: string; categoryId?: string | null; lines: TnaTemplateInput['lines'] }
) {
  return createTnaTemplate(ctx.userId, ctx.workspaceId, {
    name: input.name,
    categoryId: input.categoryId ?? null,
    description: 'Test T&A template',
    lines: input.lines
  });
}

async function deactivateCategoryTemplates(ctx: Ctx, categoryId: string, keepId?: string) {
  const templates = await listTnaTemplates(ctx.userId, ctx.workspaceId);
  for (const template of templates) {
    if (template.categoryId === categoryId && template.isActive && template.id !== keepId) {
      await setTnaTemplateActive(ctx.userId, ctx.workspaceId, template.id, false);
    }
  }
}

const templateLine = (overrides: Partial<TnaTemplateInput['lines'][number]> & { code: string; name: string }) => ({
  section: 'DEVELOPMENT',
  department: 'MERCHANDISING',
  offsetDays: 0,
  offsetBasis: 'ORDER_CONFIRMATION' as const,
  durationDays: 1,
  isCritical: false,
  requiresBuyerApproval: false,
  defaultPriority: 'MEDIUM' as const,
  dependsOnCodes: [],
  ...overrides
});

function calcActivity(overrides: Partial<TnaActivityCalcInput> & { code: string }): TnaActivityCalcInput {
  return {
    id: 'id-' + overrides.code,
    name: overrides.code + ' activity',
    section: 'DEVELOPMENT',
    department: 'MERCHANDISING',
    sortOrder: 1,
    plannedDate: null,
    revisedDate: null,
    actualDate: null,
    status: 'NOT_STARTED',
    priority: 'MEDIUM',
    isCritical: false,
    delayReason: null,
    remarks: null,
    buyerApprovalState: 'NOT_REQUIRED',
    dependsOnCodes: [],
    durationDays: 1,
    responsibleUserId: null,
    attachmentDocumentId: null,
    ...overrides
  };
}

beforeEach(resetDatabase);

after(async () => {
  await disconnectPrisma();
});

test('T&A calculations: statuses, delays, critical-path risk, and notification quota helpers', () => {
  const today = '2026-12-22';
  const base = calcActivity({ code: 'BASE', plannedDate: '2026-12-20' });

  const overdue = computeActivityView(base, today);
  assert.equal(overdue.derivedStatus, 'OVERDUE');
  assert.equal(overdue.overdueDays, 2);
  assert.equal(overdue.delayDays, 2);
  assert.equal(overdue.isOverdue, true);

  const dueToday = computeActivityView(calcActivity({ code: 'DUE', plannedDate: today }), today);
  assert.equal(dueToday.derivedStatus, 'DUE_TODAY');
  assert.equal(dueToday.overdueDays, 0);
  assert.equal(dueToday.isDueToday, true);

  const upcoming = computeActivityView(calcActivity({ code: 'UP', plannedDate: '2026-12-30' }), today);
  assert.equal(upcoming.derivedStatus, 'UPCOMING');

  const inProgress = computeActivityView(
    calcActivity({ code: 'WIP', plannedDate: '2026-12-25', status: 'IN_PROGRESS' }),
    today
  );
  assert.equal(inProgress.derivedStatus, 'IN_PROGRESS');

  const inProgressPast = computeActivityView(
    calcActivity({ code: 'WIP_PAST', plannedDate: '2026-12-21', status: 'IN_PROGRESS' }),
    today
  );
  assert.equal(inProgressPast.derivedStatus, 'OVERDUE');
  assert.equal(inProgressPast.overdueDays, 1);

  const completedOnTime = computeActivityView(
    calcActivity({ code: 'OK', plannedDate: '2026-12-21', actualDate: '2026-12-21', status: 'COMPLETED' }),
    today
  );
  assert.equal(completedOnTime.derivedStatus, 'COMPLETED');
  assert.equal(completedOnTime.lateCompletionDays, 0);
  assert.equal(completedOnTime.delayDays, 0);

  const completedLate = computeActivityView(
    calcActivity({ code: 'LATE', plannedDate: '2026-12-18', actualDate: '2026-12-21', status: 'COMPLETED' }),
    today
  );
  assert.equal(completedLate.derivedStatus, 'COMPLETED');
  assert.equal(completedLate.lateCompletionDays, 3);
  assert.equal(completedLate.delayDays, 3);
  assert.equal(completedLate.isCompletedLate, true);

  const skipped = computeActivityView(
    calcActivity({ code: 'SKIP', plannedDate: '2026-12-18', status: 'SKIPPED' }),
    today
  );
  assert.equal(skipped.derivedStatus, 'SKIPPED');
  assert.equal(skipped.overdueDays, 0);

  const unscheduled = computeActivityView(calcActivity({ code: 'NONE' }), today);
  assert.equal(unscheduled.derivedStatus, 'NOT_SCHEDULED');
  assert.equal(unscheduled.effectiveDate, null);

  const revised = computeActivityView(
    calcActivity({ code: 'REV', plannedDate: '2026-12-21', revisedDate: '2026-12-24' }),
    today
  );
  assert.equal(revised.effectiveDate, '2026-12-24');
  assert.equal(revised.derivedStatus, 'UPCOMING');
  assert.equal(revised.plannedDateString, '2026-12-21');
  assert.equal(revised.revisedDateString, '2026-12-24');

  // Critical overdue activity blocks the shipment risk view.
  const overdueCritical = computeTnaRisk(
    [
      calcActivity({
        code: 'A',
        plannedDate: '2026-12-20',
        durationDays: 1,
        isCritical: true
      }),
      calcActivity({ code: 'SHIPMENT', plannedDate: '2026-12-30', durationDays: 0, isCritical: true })
    ],
    { today, shipmentDate: '2026-12-30' }
  );
  assert.equal(overdueCritical.atRisk, true);
  assert.equal(overdueCritical.severity, 'CRITICAL');
  assert.equal(overdueCritical.blockingActivities.length, 1);
  assert.equal(overdueCritical.blockingActivities[0].code, 'A');
  assert.equal(overdueCritical.blockingActivities[0].reason, 'OVERDUE');
  assert.equal(overdueCritical.blockingActivities[0].overdueDays, 2);
  assert.equal(overdueCritical.riskByCode.A.criticalAtRisk, true);
  assert.equal(overdueCritical.projectedFinishDate, '2026-12-30');

  // Non-critical overdue work warns but does not flag the critical path.
  const warningOnly = computeTnaRisk(
    [calcActivity({ code: 'NONCRIT', plannedDate: '2026-12-20', isCritical: false })],
    { today, shipmentDate: '2026-12-30' }
  );
  assert.equal(warningOnly.atRisk, false);
  assert.equal(warningOnly.severity, 'WARNING');
  assert.equal(warningOnly.blockingActivities.length, 0);

  // Slippage propagates along dependencies onto a critical activity and past shipment.
  const propagated = computeTnaRisk(
    [
      calcActivity({ code: 'X', plannedDate: '2026-12-20', durationDays: 5, isCritical: false }),
      calcActivity({
        code: 'Y',
        plannedDate: '2026-12-24',
        durationDays: 1,
        isCritical: true,
        dependsOnCodes: ['X']
      }),
      calcActivity({ code: 'SHIPMENT', plannedDate: '2026-12-26', durationDays: 0, dependsOnCodes: ['Y'] })
    ],
    { today, shipmentDate: '2026-12-26' }
  );
  // X finishes today + 5 = 2026-12-27, pushing Y to 2026-12-27..2026-12-28.
  assert.equal(propagated.riskByCode.X.projectedFinishDate, '2026-12-27');
  assert.equal(propagated.riskByCode.Y.projectedFinishDate, '2026-12-28');
  assert.equal(propagated.projectedFinishDate, '2026-12-28');
  assert.equal(propagated.riskByCode.Y.threatensShipment, true);
  assert.equal(propagated.riskByCode.Y.criticalAtRisk, true);
  assert.equal(propagated.atRisk, true);
  assert.equal(propagated.riskByCode.X.overdue, true);
  assert.ok(!propagated.blockingActivities.some((item) => item.code === 'X'));
  assert.ok(
    propagated.blockingActivities.some(
      (item) => item.code === 'Y' && item.reason === 'PROJECTED_AFTER_SHIPMENT'
    )
  );

  // Completed late work is closed and cannot continue to block downstream activities.
  const closed = computeTnaRisk(
    [
      calcActivity({
        code: 'DONE',
        plannedDate: '2026-12-18',
        actualDate: '2026-12-21',
        status: 'COMPLETED',
        durationDays: 3,
        isCritical: true
      }),
      calcActivity({ code: 'NEXT', plannedDate: '2026-12-22', dependsOnCodes: ['DONE'], durationDays: 1 })
    ],
    { today, shipmentDate: '2026-12-26' }
  );
  assert.equal(closed.atRisk, false);
  assert.equal(closed.riskByCode.DONE.criticalAtRisk, false);
  assert.equal(closed.riskByCode.NEXT.projectedFinishDate, '2026-12-23');

  const enriched = applyRiskToViews(
    [computeActivityView(calcActivity({ code: 'A', plannedDate: '2026-12-20', isCritical: true }), today)],
    overdueCritical
  );
  assert.equal(enriched[0].criticalAtRisk, true);
  assert.equal(enriched[0].projectedFinishDate, '2026-12-23');

  // Quota arithmetic and remaining-limit messaging.
  const unlimited = computeNotificationQuota(null, 42, new Date('2026-12-22T06:00:00.000Z'));
  assert.equal(unlimited.unlimited, true);
  assert.equal(unlimited.remaining, null);
  assert.equal(unlimited.exhausted, false);
  assert.match(unlimited.message, /not capped/i);

  const limited = computeNotificationQuota(5, 3, new Date('2026-12-22T06:00:00.000Z'));
  assert.equal(limited.limit, 5);
  assert.equal(limited.used, 3);
  assert.equal(limited.remaining, 2);
  assert.equal(limited.exhausted, false);
  assert.match(limited.message, /2 of 5|3 of 5|2 remaining/);

  const exhausted = computeNotificationQuota(5, 5, new Date('2026-12-22T06:00:00.000Z'));
  assert.equal(exhausted.exhausted, true);
  assert.equal(exhausted.remaining, 0);
  assert.match(exhausted.message, /5 of 5|0 remaining|limit reached/i);

  assert.throws(
    () => assertNotificationQuota(5, 5, new Date('2026-12-22T06:00:00.000Z')),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, 'NOTIFICATION_QUOTA_EXCEEDED');
      assert.match((error as Error).message, /5 of 5 used/);
      assert.match((error as Error).message, /0 remaining/);
      assert.match((error as Error).message, /Upgrade/);
      return true;
    }
  );
  assertNotificationQuota(5, 4, new Date('2026-12-22T06:00:00.000Z'));

  const window = notificationMonthlyWindow(new Date('2026-12-22T06:00:00.000Z'));
  assert.equal(window.start.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(window.end.toISOString(), '2027-01-01T00:00:00.000Z');
});

test('T&A templates: seeded 29-activity templates, validation guards, and plan generation from configurable offsets', async () => {
  const ctx = await setupWorkspace('FACTORY', 'templates');
  const ws = ctx.workspaceId;

  const templates = await listTnaTemplates(ctx.userId, ws);
  assert.equal(templates.length, 1 + productCategorySeeds.length);
  const expectedCodes = TNA_STANDARD_ACTIVITIES.map((line) => line.code);
  for (const template of templates) {
    assert.equal(template.lines.length, 29, 'Expected 29 lines on ' + template.name);
    assert.deepEqual(
      template.lines.map((line) => line.code),
      expectedCodes,
      'Expected standard activity order on ' + template.name
    );
    assert.equal(template._count.lines, 29);
  }
  const globalTemplate = templates.find((template) => template.categoryId === null);
  assert.ok(globalTemplate);
  assert.equal(globalTemplate.isSystem, true);
  assert.equal(globalTemplate.name, 'Standard garment T&A (29 activities)');
  for (const category of productCategorySeeds) {
    const categoryTemplate = templates.find((template) => template.category?.code === category.code);
    assert.ok(categoryTemplate, 'Expected a template for ' + category.code);
    assert.equal(categoryTemplate.lines.length, 29);
  }
  const cuttingGlobal = globalTemplate.lines.find((line) => line.code === 'CUTTING_START');
  const cuttingKnit = templates
    .find((template) => template.category?.code === 'KNIT')
    ?.lines.find((line) => line.code === 'CUTTING_START');
  const cuttingOuterwear = templates
    .find((template) => template.category?.code === 'OUTERWEAR')
    ?.lines.find((line) => line.code === 'CUTTING_START');
  assert.equal(cuttingGlobal?.offsetBasis, 'SHIPMENT_DATE');
  assert.equal(cuttingGlobal?.offsetDays, -28);
  assert.equal(cuttingKnit?.offsetDays, -26);
  assert.equal(cuttingOuterwear?.offsetDays, -35);
  assert.equal(cuttingGlobal?.isCritical, true);
  const labDipApproval = globalTemplate.lines.find((line) => line.code === 'LAB_DIP_APPROVAL');
  assert.equal(labDipApproval?.requiresBuyerApproval, true);
  assert.deepEqual(
    globalTemplate.lines.find((line) => line.code === 'PP_SAMPLE')?.dependsOnCodes,
    ['SIZE_SET_APPROVAL', 'LAB_DIP_APPROVAL', 'FABRIC_TESTING']
  );

  const categories = await listTnaCategories(ctx.userId, ws);
  assert.equal(categories.length, productCategorySeeds.length);
  const selectedCategory = categories.find((category) => category.id === ctx.categoryId);
  assert.ok(selectedCategory);

  // Template line graph validation.
  const invalidInputs: Array<{ label: string; lines: TnaTemplateInput['lines'] }> = [
    {
      label: 'duplicate code',
      lines: [
        templateLine({ code: 'A', name: 'First A' }),
        templateLine({ code: 'A', name: 'Second A' })
      ]
    },
    {
      label: 'self dependency',
      lines: [templateLine({ code: 'A', name: 'Self', dependsOnCodes: ['A'] })]
    },
    {
      label: 'unknown dependency',
      lines: [templateLine({ code: 'A', name: 'Unknown dep', dependsOnCodes: ['MISSING'] })]
    },
    {
      label: 'cycle',
      lines: [
        templateLine({ code: 'A', name: 'Cycle A', dependsOnCodes: ['B'] }),
        templateLine({ code: 'B', name: 'Cycle B', dependsOnCodes: ['A'] })
      ]
    }
  ];
  for (const invalid of invalidInputs) {
    await rejectsWithCode(
      createTemplate(ctx, { name: 'Invalid ' + invalid.label, lines: invalid.lines }),
      'VALIDATION_ERROR'
    );
  }
  await rejectsWithCode(
    createTemplate(ctx, { name: 'Empty template', lines: [] }),
    'VALIDATION_ERROR'
  );

  // A template category from another workspace cannot be referenced.
  const other = await registerVerified({
    email: 'other-owner@phase3.test',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Other Templates Apparel'
  });
  const otherCategories = await listTnaCategories(other.userId, other.workspaceId);
  assert.ok(otherCategories.length > 0);
  await rejectsWithCode(
    createTemplate(ctx, {
      name: 'Cross tenant category',
      categoryId: otherCategories[0].id,
      lines: [templateLine({ code: 'A', name: 'Cross tenant' })]
    }),
    'VALIDATION_ERROR'
  );

  // Valid custom template for the order category.
  const custom = await createTemplate(ctx, {
    name: 'Custom two-step T&A',
    categoryId: ctx.categoryId,
    lines: [
      templateLine({
        code: 'A',
        name: 'Fabric booking',
        offsetDays: -5,
        offsetBasis: 'SHIPMENT_DATE',
        durationDays: 2,
        isCritical: true,
        requiresBuyerApproval: true,
        defaultPriority: 'HIGH'
      }),
      templateLine({
        code: 'B',
        name: 'Approval follow-up',
        offsetDays: 2,
        offsetBasis: 'ORDER_CONFIRMATION',
        durationDays: 1,
        defaultPriority: 'LOW',
        dependsOnCodes: ['A']
      })
    ]
  });
  assert.equal(custom.isSystem, false);
  assert.equal(custom.isActive, true);
  assert.equal(custom.lines.length, 2);
  assert.equal(custom.lines[0].code, 'A');
  assert.deepEqual(custom.lines[1].dependsOnCodes, ['A']);
  assert.equal(custom.lines[0].requiresBuyerApproval, true);

  await rejectsWithCode(
    createTemplate(ctx, {
      name: 'Custom two-step T&A',
      categoryId: ctx.categoryId,
      lines: [templateLine({ code: 'A', name: 'Duplicate name' })]
    }),
    'TNA_TEMPLATE_NAME_TAKEN'
  );

  const updated = await updateTnaTemplate(ctx.userId, ws, custom.id, {
    name: 'Custom two-step T&A v2',
    categoryId: ctx.categoryId,
    description: 'Updated offsets',
    lines: [
      templateLine({
        code: 'A',
        name: 'Fabric booking',
        offsetDays: -5,
        offsetBasis: 'SHIPMENT_DATE',
        durationDays: 2,
        isCritical: true,
        requiresBuyerApproval: true,
        defaultPriority: 'HIGH'
      }),
      templateLine({
        code: 'B',
        name: 'Approval follow-up',
        offsetDays: 3,
        offsetBasis: 'ORDER_CONFIRMATION',
        durationDays: 1,
        defaultPriority: 'LOW',
        dependsOnCodes: ['A']
      })
    ]
  });
  assert.equal(updated.name, 'Custom two-step T&A v2');
  assert.equal(updated.lines.find((line) => line.code === 'B')?.offsetDays, 3);

  const deactivated = await setTnaTemplateActive(ctx.userId, ws, custom.id, false);
  assert.equal(deactivated.isActive, false);
  const reactivated = await setTnaTemplateActive(ctx.userId, ws, custom.id, true);
  assert.equal(reactivated.isActive, true);
  const fetched = await getTnaTemplate(ctx.userId, ws, custom.id);
  assert.equal(fetched.lines.length, 2);

  // New orders use the active category template (the custom one once system category templates are inactive).
  await deactivateCategoryTemplates(ctx, ctx.categoryId, custom.id);
  const today = todayInTimeZone(TIME_ZONE);
  const shipment = addDaysToDateString(today, 30);
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'TPL-300', {
    confirmationDate: today,
    shipmentDate: shipment
  });
  assert.ok(productionOrderId);
  const result = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(result);
  assert.equal(result.plan.templateId, custom.id);
  assert.equal(result.plan.templateName, 'Custom two-step T&A v2');
  assert.equal(result.plan.anchorDateString, today);
  assert.equal(result.plan.shipmentDateString, shipment);
  assert.equal(result.plan.activities.length, 2);
  const activityA = result.plan.activities.find((activity) => activity.code === 'A');
  const activityB = result.plan.activities.find((activity) => activity.code === 'B');
  assert.ok(activityA && activityB);
  assert.equal(activityA.plannedDateString, addDaysToDateString(shipment, -5));
  assert.equal(activityA.durationDays, 2);
  assert.equal(activityA.isCritical, true);
  assert.equal(activityA.priority, 'HIGH');
  assert.equal(activityA.buyerApprovalState, 'PENDING');
  assert.equal(activityA.responsibleUserId, ctx.userId);
  assert.equal(activityB.plannedDateString, addDaysToDateString(today, 3));
  assert.equal(activityB.priority, 'LOW');
  assert.equal(activityB.buyerApprovalState, 'NOT_REQUIRED');
  assert.deepEqual(activityB.dependsOnCodes, ['A']);
  assert.equal(result.plan.orderId, orderId);

  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  for (const action of [
    'workflow.tna_template_created',
    'workflow.tna_template_updated',
    'workflow.tna_template_status_changed',
    'workflow.tna_plan_generated'
  ]) {
    assert.ok(auditActions.has(action), 'Expected audit action ' + action);
  }

  // Cross-tenant template read is not found.
  await rejectsWithCode(getTnaTemplate(other.userId, other.workspaceId, custom.id), 'NOT_FOUND');
});

test('T&A board, daily worklist, risk, activity history, attachments and approval permissions', async () => {
  const ctx = await setupWorkspace('FACTORY', 'tna');
  const ws = ctx.workspaceId;
  const today = todayInTimeZone(TIME_ZONE);
  const shipment = addDaysToDateString(today, 40);
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'TNA-100', {
    confirmationDate: today,
    shipmentDate: shipment
  });
  assert.ok(productionOrderId);

  let planResult = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(planResult);
  assert.equal(planResult.plan.activities.length, 29);
  assert.equal(planResult.plan.shipmentDateString, shipment);
  const byCode = new Map(planResult.plan.activities.map((activity) => [activity.code, activity]));
  const activityId = (code: string) => {
    const activity = byCode.get(code);
    assert.ok(activity, 'Expected activity ' + code);
    return activity.id;
  };

  // Overdue, due today, upcoming, in progress, revised-date overdue, late completion, skipped and unscheduled fixtures.
  await updateTnaActivity(ctx.userId, ws, activityId('ORDER_CONFIRMATION'), {
    plannedDate: addDaysToDateString(today, -3),
    status: 'NOT_STARTED',
    priority: 'CRITICAL',
    remarks: 'Awaiting signed PO'
  });
  await updateTnaActivity(ctx.userId, ws, activityId('TECH_PACK_RECEIVED'), {
    plannedDate: today,
    status: 'NOT_STARTED'
  });
  await updateTnaActivity(ctx.userId, ws, activityId('BOM_PREPARATION'), {
    plannedDate: addDaysToDateString(today, 5),
    status: 'NOT_STARTED'
  });
  await updateTnaActivity(ctx.userId, ws, activityId('FABRIC_BOOKING'), {
    plannedDate: addDaysToDateString(today, 4),
    status: 'IN_PROGRESS',
    department: 'SOURCING'
  });
  await updateTnaActivity(ctx.userId, ws, activityId('TRIMS_BOOKING'), {
    plannedDate: addDaysToDateString(today, -4),
    revisedDate: addDaysToDateString(today, -1),
    status: 'NOT_STARTED'
  });
  await updateTnaActivity(ctx.userId, ws, activityId('LAB_DIP_SUBMISSION'), {
    plannedDate: addDaysToDateString(today, -10),
    actualDate: addDaysToDateString(today, -7),
    status: 'COMPLETED'
  });
  await updateTnaActivity(ctx.userId, ws, activityId('LAB_DIP_APPROVAL'), {
    plannedDate: addDaysToDateString(today, -2),
    status: 'SKIPPED',
    remarks: 'Skipped by buyer'
  });
  await updateTnaActivity(ctx.userId, ws, activityId('FABRIC_DEVELOPMENT'), {
    plannedDate: null
  });

  // Document attachment on an activity.
  const doc = await uploadDocument(ctx.userId, ws, {
    targetType: 'TNA_ACTIVITY',
    targetId: activityId('ORDER_CONFIRMATION'),
    title: 'Signed order confirmation',
    category: 'ORDER_CONFIRMATION',
    fileName: 'po-confirmation.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4 po confirmation')
  });
  const updatedWithAttachment = await updateTnaActivity(ctx.userId, ws, activityId('ORDER_CONFIRMATION'), {
    attachmentDocumentId: doc.id,
    delayReason: 'Buyer PO pending'
  });
  assert.ok(updatedWithAttachment.changedFields.includes('attachmentDocumentId'));
  const activityDocs = await listDocumentsForTarget(ctx.userId, ws, 'TNA_ACTIVITY', activityId('ORDER_CONFIRMATION'));
  assert.equal(activityDocs.length, 1);
  assert.equal(activityDocs[0].id, doc.id);

  // Activity history records before/after values and is exposed on the detail view.
  const activityDetail = await getTnaActivity(ctx.userId, ws, activityId('ORDER_CONFIRMATION'));
  assert.equal(activityDetail.id, activityId('ORDER_CONFIRMATION'));
  assert.equal(activityDetail.derivedStatus, 'OVERDUE');
  assert.equal(activityDetail.overdueDays, 3);
  assert.equal(activityDetail.delayReason, 'Buyer PO pending');
  assert.equal(activityDetail.attachmentDocumentId, doc.id);
  assert.equal(activityDetail.responsibleName, 'Workflow Owner');
  assert.equal(activityDetail.changes.length, 2);
  const attachmentChange = activityDetail.changes.find((change) => change.changeType === 'UPDATED');
  assert.ok(attachmentChange);

  // No-op update writes no extra history entry.
  const changeCountBefore = await getSystemPrisma().tnaActivityChange.count({
    where: { workspaceId: ws, activityId: activityId('ORDER_CONFIRMATION') }
  });
  const noOp = await updateTnaActivity(ctx.userId, ws, activityId('ORDER_CONFIRMATION'), {
    delayReason: 'Buyer PO pending'
  });
  assert.deepEqual(noOp.changedFields, []);
  assert.equal(
    await getSystemPrisma().tnaActivityChange.count({
      where: { workspaceId: ws, activityId: activityId('ORDER_CONFIRMATION') }
    }),
    changeCountBefore
  );

  // Auto actual date when completing without an explicit actual date.
  const autoComplete = await updateTnaActivity(ctx.userId, ws, activityId('SIZE_SET_SAMPLE'), {
    status: 'COMPLETED'
  });
  assert.equal(autoComplete.actualDateString, today);
  assert.ok(autoComplete.changedFields.includes('actualDate'));

  const board = await getTnaBoard(ctx.userId, ws, { orderId });
  assert.equal(board.today, today);
  assert.equal(board.items.length, 29);
  const itemByCode = new Map(board.items.map((item) => [item.code, item]));

  const overdueItem = itemByCode.get('ORDER_CONFIRMATION');
  assert.equal(overdueItem?.derivedStatus, 'OVERDUE');
  assert.equal(overdueItem?.overdueDays, 3);
  assert.equal(overdueItem?.delayDays, 3);
  assert.equal(overdueItem?.isCritical, true);
  assert.equal(overdueItem?.criticalAtRisk, true);
  assert.equal(overdueItem?.responsibleName, 'Workflow Owner');
  assert.deepEqual(overdueItem?.attachments, [{ id: doc.id, title: 'Signed order confirmation' }]);

  assert.equal(itemByCode.get('TECH_PACK_RECEIVED')?.derivedStatus, 'DUE_TODAY');
  assert.equal(itemByCode.get('BOM_PREPARATION')?.derivedStatus, 'UPCOMING');
  assert.equal(itemByCode.get('FABRIC_BOOKING')?.derivedStatus, 'IN_PROGRESS');
  assert.equal(itemByCode.get('FABRIC_BOOKING')?.department, 'SOURCING');
  const revisedItem = itemByCode.get('TRIMS_BOOKING');
  assert.equal(revisedItem?.effectiveDate, addDaysToDateString(today, -1));
  assert.equal(revisedItem?.derivedStatus, 'OVERDUE');
  assert.equal(revisedItem?.overdueDays, 1);
  const completedLateItem = itemByCode.get('LAB_DIP_SUBMISSION');
  assert.equal(completedLateItem?.derivedStatus, 'COMPLETED');
  assert.equal(completedLateItem?.lateCompletionDays, 3);
  assert.equal(completedLateItem?.delayDays, 3);
  assert.equal(itemByCode.get('LAB_DIP_APPROVAL')?.derivedStatus, 'SKIPPED');
  assert.equal(itemByCode.get('FABRIC_DEVELOPMENT')?.derivedStatus, 'NOT_SCHEDULED');
  assert.equal(itemByCode.get('FABRIC_DEVELOPMENT')?.effectiveDate, null);
  assert.equal(itemByCode.get('SIZE_SET_SAMPLE')?.derivedStatus, 'COMPLETED');
  assert.equal(itemByCode.get('SIZE_SET_SAMPLE')?.actualDateString, today);

  const expectedSummary = {
    total: 29,
    overdue: board.items.filter((item) => item.derivedStatus === 'OVERDUE').length,
    dueToday: board.items.filter((item) => item.derivedStatus === 'DUE_TODAY').length,
    upcoming: board.items.filter((item) => item.derivedStatus === 'UPCOMING').length,
    inProgress: board.items.filter((item) => item.derivedStatus === 'IN_PROGRESS').length,
    completed: board.items.filter((item) => item.derivedStatus === 'COMPLETED').length,
    skipped: board.items.filter((item) => item.derivedStatus === 'SKIPPED').length,
    notScheduled: board.items.filter((item) => item.derivedStatus === 'NOT_SCHEDULED').length
  };
  assert.equal(board.summary.total, expectedSummary.total);
  assert.equal(board.summary.overdue, expectedSummary.overdue);
  assert.ok(board.summary.overdue >= 2);
  assert.ok(board.summary.dueToday >= 1);
  assert.ok(board.summary.upcoming >= 1);
  assert.ok(board.summary.inProgress >= 1);
  assert.ok(board.summary.completed >= 2);
  assert.ok(board.summary.skipped >= 1);
  assert.equal(board.summary.notScheduled, 1);
  assert.equal(board.summary.approvalsWaiting, board.items.filter(
    (item) => item.buyerApprovalState === 'PENDING' || item.buyerApprovalState === 'SUBMITTED'
  ).length);
  assert.equal(board.summary.overdueCritical, board.items.filter((item) => item.isOverdue && item.isCritical).length);
  assert.ok(board.summary.overdueCritical >= 1);

  // List, calendar, Gantt and timeline views are projections of the same activities.
  const scheduledItems = board.items.filter((item) => item.effectiveDate !== null);
  const calendarItems = board.calendar.flatMap((group) => group.items);
  assert.equal(board.calendar.length, new Set(scheduledItems.map((item) => item.effectiveDate)).size);
  assert.equal(calendarItems.length, scheduledItems.length);
  for (const item of scheduledItems) {
    const group = board.calendar.find((entry) => entry.date === item.effectiveDate);
    assert.ok(group, 'Expected calendar group for ' + item.effectiveDate);
    assert.ok(group.items.some((calendarItem) => calendarItem.id === item.id && calendarItem.derivedStatus === item.derivedStatus));

    const ganttRow = board.gantt.find((row) => row.id === item.id);
    assert.ok(ganttRow, 'Expected Gantt row for ' + item.code);
    assert.equal(ganttRow.effectiveDate, item.effectiveDate);
    assert.equal(ganttRow.startDate, item.actualDateString ?? item.effectiveDate);
    assert.equal(ganttRow.endDate, item.actualDateString ?? item.effectiveDate);

    const timelineRow = board.timeline.find((row) => row.id === item.id);
    assert.ok(timelineRow, 'Expected timeline row for ' + item.code);
    assert.equal(timelineRow.effectiveDate, item.effectiveDate);
    assert.equal(timelineRow.plannedDateString, item.plannedDateString);
    assert.equal(timelineRow.revisedDateString, item.revisedDateString);
    assert.equal(timelineRow.actualDateString, item.actualDateString);
    assert.equal(timelineRow.derivedStatus, item.derivedStatus);
  }
  assert.equal(board.gantt.length, board.items.length);
  assert.equal(board.timeline.length, board.items.length);

  // Date filters and search use the same derived dates.
  const filtered = await getTnaBoard(ctx.userId, ws, {
    orderId,
    fromDate: today,
    toDate: today
  });
  assert.ok(filtered.items.length >= 1);
  assert.ok(filtered.items.every((item) => item.effectiveDate === today));
  assert.ok(filtered.items.some((item) => item.code === 'TECH_PACK_RECEIVED'));

  // Plan list and detail expose the same overdue/risk summary.
  const plans = await listTnaPlans(ctx.userId, ws);
  const planSummary = plans.find((plan) => plan.productionOrderId === productionOrderId);
  assert.ok(planSummary);
  assert.equal(planSummary.overdue, board.summary.overdue);
  assert.equal(planSummary.dueToday, board.summary.dueToday);
  assert.equal(planSummary.completed, board.summary.completed);
  assert.equal(planSummary.atRisk, true);
  assert.equal(planSummary.riskSeverity, 'CRITICAL');
  assert.ok(planSummary.blockingActivities.some((item) => item.code === 'ORDER_CONFIRMATION' && item.reason === 'OVERDUE'));
  assert.equal(planResult.risk.severity, 'CRITICAL');
  assert.equal(planResult.risk.atRisk, true);

  // Viewer sees the same data but the daily worklist is only overdue/due-today items not assigned to them.
  const viewer = await inviteWithRole(ctx.userId, ws, 'viewer', 'viewer@phase3.test', 'Viewer User');
  const viewerBoard = await getTnaBoard(viewer.userId, ws, { orderId, worklist: true });
  assert.ok(viewerBoard.items.length > 0);
  assert.ok(viewerBoard.items.every((item) => item.derivedStatus === 'OVERDUE' || item.derivedStatus === 'DUE_TODAY'));
  assert.equal(viewerBoard.items.length, board.summary.overdue + board.summary.dueToday);
  await rejectsWithCode(
    updateTnaActivity(viewer.userId, ws, activityId('BOM_PREPARATION'), { remarks: 'No permission' }),
    'FORBIDDEN'
  );

  // Merchandiser can update T&A work but cannot record buyer approval decisions or manage templates/regeneration.
  const merchandiser = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch@phase3.test', 'Merch User');
  const merchUpdate = await updateTnaActivity(merchandiser.userId, ws, activityId('BOM_PREPARATION'), {
    remarks: 'BOM drafted',
    delayReason: 'Awaiting trim cards'
  });
  assert.equal(merchUpdate.remarks, 'BOM drafted');
  assert.equal(merchUpdate.delayReason, 'Awaiting trim cards');
  await rejectsWithCode(
    updateTnaActivity(merchandiser.userId, ws, activityId('BOM_PREPARATION'), {
      buyerApprovalState: 'APPROVED'
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    updateTnaActivity(merchandiser.userId, ws, activityId('BOM_PREPARATION'), {
      buyerApprovalState: 'REJECTED'
    }),
    'FORBIDDEN'
  );
  const ownerApproval = await updateTnaActivity(ctx.userId, ws, activityId('BOM_PREPARATION'), {
    buyerApprovalState: 'APPROVED'
  });
  assert.equal(ownerApproval.buyerApprovalState, 'APPROVED');
  const approvalChange = await getSystemPrisma().tnaActivityChange.findFirst({
    where: { workspaceId: ws, activityId: activityId('BOM_PREPARATION'), changedBy: ctx.userId },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(approvalChange);
  assert.equal((approvalChange.afterData as { buyerApprovalState?: string }).buyerApprovalState, 'APPROVED');
  await rejectsWithCode(regenerateTnaPlan(merchandiser.userId, ws, productionOrderId), 'FORBIDDEN');
  await rejectsWithCode(
    createTnaTemplate(merchandiser.userId, ws, {
      name: 'Merch template',
      description: 'Merchandiser cannot manage templates.',
      lines: [templateLine({ code: 'A', name: 'Merch A' })]
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    updateTnaActivity(merchandiser.userId, ws, activityId('BOM_PREPARATION'), {
      responsibleUserId: '00000000-0000-4000-8000-000000000000'
    }),
    'VALIDATION_ERROR'
  );

  // Timeline and audit trail include plan generation and every activity change.
  const order = await getOrder(ctx.userId, ws, orderId);
  const eventTypes = new Set(order.timeline.map((event) => event.eventType));
  for (const expected of ['ORDER_CONFIRMED', 'PRODUCTION_ORDER_CREATED', 'TNA_PLAN_GENERATED', 'TNA_ACTIVITY_UPDATED']) {
    assert.ok(eventTypes.has(expected), 'Expected timeline event ' + expected);
  }
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  assert.ok(auditActions.has('workflow.tna_activity_updated'));
  assert.ok(auditActions.has('workflow.tna_plan_generated'));
});

test('Daily follow-ups: immutable corrections, ordered history, worklist states, attachments and timeline', async () => {
  const ctx = await setupWorkspace('FACTORY', 'followups');
  const ws = ctx.workspaceId;
  const today = todayInTimeZone(TIME_ZONE);
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'FUP-100', {
    confirmationDate: today,
    shipmentDate: addDaysToDateString(today, 45)
  });
  assert.ok(productionOrderId);

  const attachment = await uploadDocument(ctx.userId, ws, {
    targetType: 'ORDER',
    targetId: orderId,
    title: 'Buyer email thread',
    category: 'COMMUNICATION',
    fileName: 'buyer-email.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4 email thread')
  });

  const original = await createFollowUpEntry(ctx.userId, ws, {
    orderId,
    productionOrderId,
    category: 'SAMPLE',
    subject: 'Fit sample with buyer',
    discussion: 'Shared fit sample photos; buyer to review by Thursday.',
    personContacted: 'Buyer QA Lead',
    nextAction: 'Call buyer for fit comments',
    nextFollowUpDate: today,
    responsibleUserId: ctx.userId,
    attachmentDocumentId: attachment.id
  });
  assert.equal(original.subject, 'Fit sample with buyer');
  assert.equal(original.responsibleUserId, ctx.userId);
  assert.equal(original.attachmentDocumentId, attachment.id);
  assert.equal(original.supersedesId, null);

  const overdueEntry = await createFollowUpEntry(ctx.userId, ws, {
    orderId,
    category: 'FABRIC',
    subject: 'Fabric mill chase',
    discussion: 'Mill has not confirmed greige booking.',
    nextAction: 'Escalate to mill manager',
    nextFollowUpDate: addDaysToDateString(today, -2)
  });
  const upcomingEntry = await createFollowUpEntry(ctx.userId, ws, {
    orderId,
    category: 'TRIMS',
    subject: 'Trim card approval',
    discussion: 'Awaiting trims card from buyer.',
    nextAction: 'Send reminder',
    nextFollowUpDate: addDaysToDateString(today, 3)
  });
  const laterEntry = await createFollowUpEntry(ctx.userId, ws, {
    orderId,
    category: 'SHIPMENT',
    subject: 'Booking window check',
    discussion: 'Check vessel space later.',
    nextFollowUpDate: addDaysToDateString(today, 30)
  });

  // Correction creates a new entry and leaves the original immutable.
  const correction = await correctFollowUpEntry(ctx.userId, ws, original.id, {
    discussion: 'Shared fit sample photos; buyer confirmed review by Friday.',
    nextFollowUpDate: addDaysToDateString(today, 1),
    correctionReason: 'Wrong deadline in original note'
  });
  assert.notEqual(correction.id, original.id);
  assert.equal(correction.supersedesId, original.id);
  assert.equal(correction.subject, original.subject);
  assert.equal(correction.discussion, 'Shared fit sample photos; buyer confirmed review by Friday.');
  assert.equal(correction.attachmentDocumentId, attachment.id);

  const storedOriginal = await getSystemPrisma().followUpEntry.findUniqueOrThrow({ where: { id: original.id } });
  assert.equal(storedOriginal.discussion, 'Shared fit sample photos; buyer to review by Thursday.');
  assert.equal(storedOriginal.nextFollowUpDate?.toISOString().slice(0, 10), today);

  await rejectsWithCode(
    correctFollowUpEntry(ctx.userId, ws, original.id, {
      discussion: 'Attempt to overwrite the superseded entry'
    }),
    'FOLLOW_UP_NOT_CURRENT'
  );

  const secondCorrection = await correctFollowUpEntry(ctx.userId, ws, correction.id, {
    category: 'TECH_PACK',
    subject: 'Fit sample with buyer QA',
    nextAction: 'Log buyer comments',
    correctionReason: 'Clarify category'
  });
  assert.equal(secondCorrection.supersedesId, correction.id);
  assert.equal(secondCorrection.category, 'TECH_PACK');
  assert.equal(secondCorrection.subject, 'Fit sample with buyer QA');

  // Detail view walks the full supersession chain from any entry.
  const detailFromOriginal = await getFollowUpEntry(ctx.userId, ws, original.id);
  assert.equal(detailFromOriginal.id, secondCorrection.id);
  assert.equal(detailFromOriginal.isCurrent, true);
  assert.equal(detailFromOriginal.history.length, 3);
  assert.deepEqual(
    detailFromOriginal.history.map((entry: { id: string }) => entry.id),
    [original.id, correction.id, secondCorrection.id]
  );
  assert.equal(detailFromOriginal.history[0].isCurrent, false);
  assert.equal(detailFromOriginal.history[0].supersededById, correction.id);
  assert.equal(detailFromOriginal.history[1].isCurrent, false);
  assert.equal(detailFromOriginal.history[2].isCurrent, true);
  assert.equal(detailFromOriginal.otherOrderEntryCount, 3);

  const historyFromLatest = await getFollowUpEntry(ctx.userId, ws, secondCorrection.id);
  assert.equal(historyFromLatest.history.length, 3);
  assert.equal(historyFromLatest.history[0].id, original.id);
  assert.equal(historyFromLatest.nextFollowUpDateString, addDaysToDateString(today, 1));

  // Lists expose both current and historical rows; currentOnly excludes superseded entries.
  const allEntries = await listFollowUpEntries(ctx.userId, ws, { orderId });
  assert.equal(allEntries.length, 6);
  const currentOnly = await listFollowUpEntries(ctx.userId, ws, { orderId, currentOnly: true });
  assert.equal(currentOnly.length, 4);
  assert.ok(!currentOnly.some((entry: { id: string }) => entry.id === original.id || entry.id === correction.id));
  assert.ok(allEntries.some((entry: { id: string }) => entry.id === original.id));
  assert.equal(original.id, (await getSystemPrisma().followUpEntry.findUniqueOrThrow({ where: { id: original.id } })).id);

  const search = await listFollowUpEntries(ctx.userId, ws, { orderId, search: 'mill' });
  assert.equal(search.length, 1);
  assert.equal(search[0].id, overdueEntry.id);
  const categoryFilter = await listFollowUpEntries(ctx.userId, ws, { orderId, category: 'tech_pack', currentOnly: true });
  assert.equal(categoryFilter.length, 1);
  assert.equal(categoryFilter[0].id, secondCorrection.id);

  // Daily worklist classifies current entries only.
  const worklist = await getFollowUpWorklist(ctx.userId, ws, { daysAhead: 7 });
  const itemById = new Map(worklist.items.map((item) => [item.id, item]));
  assert.equal(worklist.today, today);
  assert.equal(itemById.has(original.id), false);
  assert.equal(itemById.has(correction.id), false);
  assert.equal(itemById.has(laterEntry.id), false);
  assert.equal(itemById.get(secondCorrection.id)?.status, 'UPCOMING');
  assert.equal(itemById.get(secondCorrection.id)?.daysUntil, 1);
  assert.equal(itemById.get(overdueEntry.id)?.status, 'OVERDUE');
  assert.equal(itemById.get(overdueEntry.id)?.daysUntil, -2);
  assert.equal(itemById.get(upcomingEntry.id)?.status, 'UPCOMING');
  assert.equal(worklist.summary.overdue, 1);
  assert.equal(worklist.summary.dueToday, 0);
  assert.equal(worklist.summary.upcoming, 2);
  assert.equal(worklist.summary.total, 3);
  assert.equal(worklist.summary.assignedToMe, 3);

  // Target options list orders with production orders, and follow-up documents attach to the entry target.
  const options = await listFollowUpTargetOptions(ctx.userId, ws);
  assert.equal(options.length, 1);
  assert.equal(options[0].id, orderId);
  assert.equal(options[0].productionOrders.length, 1);
  const followUpDoc = await uploadDocument(ctx.userId, ws, {
    targetType: 'FOLLOW_UP',
    targetId: secondCorrection.id,
    title: 'Corrected fit comments',
    category: 'SAMPLE',
    fileName: 'fit-comments.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4 fit comments')
  });
  const followUpDocs = await listDocumentsForTarget(ctx.userId, ws, 'FOLLOW_UP', secondCorrection.id);
  assert.equal(followUpDocs.length, 1);
  assert.equal(followUpDocs[0].id, followUpDoc.id);

  // Automatic order timeline entries record the log and each correction.
  const order = await getOrder(ctx.userId, ws, orderId);
  const followUpEvents = order.timeline.filter(
    (event) => event.eventType === 'FOLLOW_UP_LOGGED' || event.eventType === 'FOLLOW_UP_CORRECTED'
  );
  assert.equal(followUpEvents.length, 6);
  assert.equal(followUpEvents.filter((event) => event.eventType === 'FOLLOW_UP_LOGGED').length, 4);
  assert.equal(followUpEvents.filter((event) => event.eventType === 'FOLLOW_UP_CORRECTED').length, 2);
  assert.ok(followUpEvents.some((event) => event.title.includes('Fit sample with buyer QA')));
  const auditActions = new Set(
    (await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } })).map(
      (row) => row.action
    )
  );
  assert.ok(auditActions.has('workflow.follow_up_created'));
  assert.ok(auditActions.has('workflow.follow_up_corrected'));

  // Viewer can read but cannot create or correct; merchandiser can create and correct.
  const viewer = await inviteWithRole(ctx.userId, ws, 'viewer', 'viewer@phase3.test', 'Viewer User');
  assert.equal((await listFollowUpEntries(viewer.userId, ws, { orderId, currentOnly: true })).length, 4);
  await rejectsWithCode(
    createFollowUpEntry(viewer.userId, ws, {
      orderId,
      category: 'GENERAL',
      subject: 'Viewer entry',
      discussion: 'Viewer cannot create follow-ups.'
    }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    correctFollowUpEntry(viewer.userId, ws, secondCorrection.id, { discussion: 'Viewer edit' }),
    'FORBIDDEN'
  );
  const merchandiser = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch@phase3.test', 'Merch User');
  const merchEntry = await createFollowUpEntry(merchandiser.userId, ws, {
    orderId,
    category: 'PRODUCTION',
    subject: 'Cutting line check',
    discussion: 'Cutting started on line 2.',
    nextFollowUpDate: addDaysToDateString(today, 2)
  });
  const merchCorrection = await correctFollowUpEntry(merchandiser.userId, ws, merchEntry.id, {
    discussion: 'Cutting started on line 2 at 09:00.',
    correctionReason: 'Add time'
  });
  assert.equal(merchCorrection.supersedesId, merchEntry.id);

  // Tenant isolation.
  const other = await registerVerified({
    email: 'other-owner@phase3.test',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Other Followups Apparel'
  });
  await rejectsWithCode(getFollowUpEntry(other.userId, other.workspaceId, original.id), 'NOT_FOUND');
  await rejectsWithCode(
    correctFollowUpEntry(other.userId, other.workspaceId, secondCorrection.id, { discussion: 'Cross tenant edit' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(
    createFollowUpEntry(other.userId, other.workspaceId, {
      orderId,
      category: 'GENERAL',
      subject: 'Cross tenant order',
      discussion: 'Should not see the order.'
    }),
    'NOT_FOUND'
  );
  assert.equal((await listFollowUpEntries(other.userId, other.workspaceId)).length, 0);
  assert.equal((await getFollowUpWorklist(other.userId, other.workspaceId)).items.length, 0);
});

test('Buying-house allocations generate T&A plans, schedule changes regenerate them, and template switches preserve history', async () => {
  const ctx = await setupWorkspace('BUYING_HOUSE', 'bh-tna');
  const ws = ctx.workspaceId;
  const today = todayInTimeZone(TIME_ZONE);
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'BH-TNA-200', {
    confirmationDate: today,
    shipmentDate: addDaysToDateString(today, 60)
  });
  assert.equal(productionOrderId, null);
  const order = await getOrder(ctx.userId, ws, orderId);
  assert.equal(order.productionOrders.length, 0);
  const plansBefore = await listTnaPlans(ctx.userId, ws);
  assert.equal(plansBefore.length, 0);

  const firstShipment = addDaysToDateString(today, 45);
  const production = await allocateProductionOrder(ctx.userId, ws, orderId, {
    factoryId: ctx.factoryA,
    quantity: 600,
    factoryPoNo: 'FPO-200-A',
    shipmentDate: firstShipment
  });
  const planResult = await getTnaPlanForProductionOrder(ctx.userId, ws, production.id);
  assert.ok(planResult);
  assert.equal(planResult.plan.activities.length, 29);
  assert.equal(planResult.plan.anchorDateString, today);
  assert.equal(planResult.plan.shipmentDateString, firstShipment);
  assert.ok(planResult.plan.templateId);
  const planTemplate = await getTnaTemplate(ctx.userId, ws, planResult.plan.templateId);
  const templateCutting = planTemplate.lines.find((line) => line.code === 'CUTTING_START');
  assert.ok(templateCutting, 'Expected CUTTING_START in the category template');
  assert.equal(templateCutting.offsetBasis, 'SHIPMENT_DATE');
  const cuttingOffset = templateCutting.offsetDays;
  const cutting = planResult.plan.activities.find((activity) => activity.code === 'CUTTING_START');
  assert.ok(cutting);
  assert.equal(cutting.plannedDateString, addDaysToDateString(firstShipment, cuttingOffset));

  // Record user edits on an activity before the schedule changes.
  const editedCutting = await updateTnaActivity(ctx.userId, ws, cutting.id, {
    remarks: 'Cutting line booked',
    delayReason: 'Fabric arrival pending',
    status: 'IN_PROGRESS',
    revisedDate: addDaysToDateString(today, 20)
  });
  assert.equal(editedCutting.status, 'IN_PROGRESS');
  assert.equal(editedCutting.remarks, 'Cutting line booked');

  const newShipment = addDaysToDateString(today, 55);
  await updateProductionOrder(ctx.userId, ws, production.id, { shipmentDate: newShipment });
  const regenerated = await getTnaPlanForProductionOrder(ctx.userId, ws, production.id);
  assert.ok(regenerated);
  assert.equal(regenerated.plan.shipmentDateString, newShipment);
  const regeneratedCutting = regenerated.plan.activities.find((activity) => activity.code === 'CUTTING_START');
  assert.ok(regeneratedCutting);
  assert.equal(regeneratedCutting.plannedDateString, addDaysToDateString(newShipment, cuttingOffset));
  assert.equal(regeneratedCutting.status, 'IN_PROGRESS');
  assert.equal(regeneratedCutting.remarks, 'Cutting line booked');
  assert.equal(regeneratedCutting.delayReason, 'Fabric arrival pending');
  assert.equal(regeneratedCutting.revisedDateString, addDaysToDateString(today, 20));
  const anchorActivity = regenerated.plan.activities.find((activity) => activity.code === 'ORDER_CONFIRMATION');
  assert.equal(anchorActivity?.plannedDateString, today);
  const cuttingChange = await getSystemPrisma().tnaActivityChange.findFirst({
    where: { workspaceId: ws, activityId: cutting.id, changeType: 'REGENERATED' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(cuttingChange);
  const orderAfter = await getOrder(ctx.userId, ws, orderId);
  assert.ok(orderAfter.timeline.some((event) => event.eventType === 'TNA_PLAN_REGENERATED'));

  // Switching to a one-line template marks removed open activities SKIPPED and preserves change history.
  const custom = await createTemplate(ctx, {
    name: 'Single milestone T&A',
    lines: [
      templateLine({
        code: 'MILESTONE',
        name: 'Single milestone',
        offsetDays: 0,
        offsetBasis: 'ORDER_CONFIRMATION',
        durationDays: 1,
        isCritical: true
      })
    ]
  });
  const switched = await regenerateTnaPlan(ctx.userId, ws, production.id, { templateId: custom.id });
  assert.equal(switched.created, false);
  assert.equal(switched.templateId, custom.id);
  assert.equal(switched.activityCount, 1);
  const switchedCounts = switched as { added: number; updated: number; skipped: number };
  assert.ok(switchedCounts.added >= 1);
  assert.ok(switchedCounts.skipped >= 1);
  const afterSwitch = await getTnaPlanForProductionOrder(ctx.userId, ws, production.id);
  assert.ok(afterSwitch);
  assert.equal(afterSwitch.plan.templateId, custom.id);
  const milestone = afterSwitch.plan.activities.find((activity) => activity.code === 'MILESTONE');
  assert.ok(milestone);
  assert.equal(milestone.plannedDateString, today);
  const oldAnchor = afterSwitch.plan.activities.find((activity) => activity.code === 'ORDER_CONFIRMATION');
  assert.ok(oldAnchor);
  assert.equal(oldAnchor.status, 'SKIPPED');
  const removedChange = await getSystemPrisma().tnaActivityChange.findFirst({
    where: { workspaceId: ws, activityId: oldAnchor.id, changeType: 'REGENERATED_REMOVED' }
  });
  assert.ok(removedChange);
  const regenerateAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: ws, action: 'workflow.tna_plan_regenerated' }
  });
  assert.ok(regenerateAudit);

  // Choosing an inactive template is rejected.
  await setTnaTemplateActive(ctx.userId, ws, custom.id, false);
  await rejectsWithCode(
    regenerateTnaPlan(ctx.userId, ws, production.id, { templateId: custom.id }),
    'TNA_TEMPLATE_INACTIVE'
  );
});

test('Notification scheduler: rules, preferences, quota skip messaging, idempotency, email outbox, digests and escalation', async () => {
  const ctx = await setupWorkspace('FACTORY', 'notify');
  const ws = ctx.workspaceId;
  const today = todayInTimeZone(TIME_ZONE);
  const now = new Date(today + 'T06:00:00.000Z'); // 12:00 in Asia/Dhaka

  // One simple plan with two activities due today.
  const custom = await createTemplate(ctx, {
    name: 'Scheduler two-line T&A',
    categoryId: ctx.categoryId,
    lines: [
      templateLine({
        code: 'DUE_A',
        name: 'Due activity A',
        offsetDays: 0,
        offsetBasis: 'ORDER_CONFIRMATION',
        durationDays: 1,
        isCritical: true
      }),
      templateLine({
        code: 'DUE_B',
        name: 'Due activity B',
        offsetDays: 0,
        offsetBasis: 'ORDER_CONFIRMATION',
        durationDays: 1,
        isCritical: false
      })
    ]
  });
  assert.equal(custom.lines.length, 2);
  await deactivateCategoryTemplates(ctx, ctx.categoryId, custom.id);
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'NOT-500', {
    confirmationDate: today,
    shipmentDate: addDaysToDateString(today, 20)
  });
  assert.ok(productionOrderId);
  const plan = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(plan);
  const activityA = plan.plan.activities.find((activity) => activity.code === 'DUE_A');
  const activityB = plan.plan.activities.find((activity) => activity.code === 'DUE_B');
  assert.ok(activityA && activityB);
  assert.equal(activityA.plannedDateString, today);
  assert.equal(activityB.plannedDateString, today);

  // Seeded rules and custom rule CRUD/validation.
  const seededRules = await listReminderRules(ctx.userId, ws);
  assert.equal(seededRules.length, reminderRuleSeeds.length);
  const seededTodayRule = seededRules.find((rule) => rule.ruleType === 'TNA_DUE' && rule.offsetDays === 0);
  assert.ok(seededTodayRule);
  assert.equal(seededTodayRule.isSystem, true);
  await rejectsWithCode(
    createReminderRule(ctx.userId, ws, {
      name: 'Bad offset rule',
      ruleType: 'TNA_DUE',
      offsetDays: 999
    }),
    'VALIDATION_ERROR'
  );
  await rejectsWithCode(
    createReminderRule(ctx.userId, ws, {
      name: 'Bad rule type',
      ruleType: 'NOT_A_RULE' as never,
      offsetDays: 1
    }),
    'VALIDATION_ERROR'
  );
  const customRule = await createReminderRule(ctx.userId, ws, {
    name: 'Custom due in two days',
    ruleType: 'TNA_DUE',
    offsetDays: 2,
    inAppEnabled: true,
    emailEnabled: true,
    escalateToManagers: true
  });
  assert.equal(customRule.isSystem, false);
  assert.equal(customRule.emailEnabled, true);
  const updatedRule = await updateReminderRule(ctx.userId, ws, customRule.id, {
    offsetDays: 3,
    emailEnabled: false
  });
  assert.equal(updatedRule.offsetDays, 3);
  assert.equal(updatedRule.emailEnabled, false);
  const deactivatedRule = await setReminderRuleActive(ctx.userId, ws, customRule.id, false);
  assert.equal(deactivatedRule.isActive, false);

  // Preferences validation and persistence.
  await rejectsWithCode(
    updateNotificationPreferences(ctx.userId, ws, { digestHour: 25 }),
    'VALIDATION_ERROR'
  );
  const preferences = await updateNotificationPreferences(ctx.userId, ws, {
    inAppEnabled: true,
    emailEnabled: true,
    remindersEnabled: true,
    escalationsEnabled: true,
    dailyDigestEnabled: false,
    digestHour: 8
  });
  assert.equal(preferences.emailEnabled, true);
  assert.equal((await getNotificationPreference(ctx.userId, ws)).digestHour, 8);

  // Only the seeded TNA_DUE today rule is active.
  for (const rule of seededRules) {
    await setReminderRuleActive(ctx.userId, ws, rule.id, rule.id === seededTodayRule.id);
  }

  // Quota limit of 1: first notification succeeds, second is skipped with a remaining-limit message.
  const quotaFeatureId = await setPlanFeature(ws, 'notifications.monthly.max', { limitValue: 1 });
  const firstRun = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  assert.equal(firstRun.skippedReason, null);
  assert.equal(firstRun.notificationsCreated, 1);
  assert.equal(firstRun.deliveriesCreated, 2);
  assert.equal(firstRun.skipped, 1);
  assert.equal(firstRun.failed, 0);
  assert.equal(firstRun.duplicatesSkipped, 0);
  assert.equal(firstRun.emailsQueued, 0);
  assert.equal(firstRun.quota.limit, 1);
  assert.equal(firstRun.quota.used, 1);
  assert.equal(firstRun.quota.remaining, 0);
  assert.equal(firstRun.quota.exhausted, true);
  assert.equal(firstRun.quota.message.length > 0, true);
  assert.ok(firstRun.errors.some((message) => /Monthly notification limit reached \(1 of 1 used, 0 remaining\)/.test(message)));
  assert.ok(firstRun.errors.some((message) => /Upgrade your plan or wait until next month/.test(message)));

  const deliveries = await listNotificationDeliveries(ctx.userId, ws);
  assert.equal(deliveries.length, 2);
  const sentDelivery = deliveries.find((delivery) => delivery.status === 'SENT');
  const skippedDelivery = deliveries.find((delivery) => delivery.status === 'SKIPPED');
  assert.ok(sentDelivery && skippedDelivery);
  assert.equal(sentDelivery.channel, 'IN_APP');
  assert.ok(sentDelivery.notificationId);
  assert.match(skippedDelivery.error ?? '', /Monthly notification limit reached \(1 of 1 used, 0 remaining\).*Upgrade/);
  assert.equal(skippedDelivery.channel, 'IN_APP');

  const inbox = await listNotifications(ctx.userId, ws);
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.items.length, 1);
  const firstNotification = inbox.items[0];
  assert.equal(firstNotification.type, 'TNA_DUE');
  assert.equal(firstNotification.severity, 'WARNING');
  assert.match(firstNotification.title, /T\&A due today/);
  assert.equal(firstNotification.actionUrl, '/app/' + ws + '/tna/' + (firstNotification.entityId === activityA.id ? activityA.id : activityB.id));
  const read = await markNotificationRead(ctx.userId, ws, firstNotification.id);
  assert.ok(read.readAt);
  const afterRead = await listNotifications(ctx.userId, ws, { unreadOnly: true });
  assert.equal(afterRead.items.length, 0);

  // Repeated scheduler run is idempotent through delivery/notification dedupe keys.
  await setPlanFeature(ws, 'notifications.monthly.max', { limitValue: null });
  const secondRun = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  assert.equal(secondRun.notificationsCreated, 0);
  assert.equal(secondRun.deliveriesCreated, 0);
  assert.equal(secondRun.skipped, 0);
  assert.equal(secondRun.duplicatesSkipped, 2);
  assert.equal(secondRun.failed, 0);
  assert.equal(secondRun.quota.limit, null);
  assert.equal(await getSystemPrisma().notification.count({ where: { workspaceId: ws } }), 1);
  assert.equal(await getSystemPrisma().notificationDelivery.count({ where: { workspaceId: ws } }), 2);

  // Email channel uses the adapter skeleton and queues mail in the outbox; in-app notifications are not duplicated.
  await updateReminderRule(ctx.userId, ws, seededTodayRule.id, { inAppEnabled: false, emailEnabled: true });
  const emailRun = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  assert.equal(emailRun.notificationsCreated, 0);
  assert.equal(emailRun.deliveriesCreated, 2);
  assert.equal(emailRun.emailsQueued, 2);
  assert.equal(emailRun.failed, 0);
  assert.equal(emailRun.duplicatesSkipped, 0);
  assert.equal(await getSystemPrisma().notification.count({ where: { workspaceId: ws } }), 1);
  const reminders = await getSystemPrisma().mailOutbox.findMany({
    where: { category: 'NOTIFICATION_REMINDER' },
    orderBy: { createdAt: 'asc' }
  });
  assert.equal(reminders.length, 2);
  assert.ok(reminders.every((mail) => mail.toEmail === 'owner-notify@phase3.test'));
  assert.ok(reminders.every((mail) => mail.subject.includes('[GMMS] T&A due today')));
  assert.ok(reminders.every((mail) => mail.textBody.includes('/app/' + ws + '/tna/')));
  const emailDeliveries = (await listNotificationDeliveries(ctx.userId, ws)).filter(
    (delivery) => delivery.channel === 'EMAIL'
  );
  assert.equal(emailDeliveries.length, 2);
  assert.ok(emailDeliveries.every((delivery) => delivery.status === 'SENT' && delivery.notificationId === null));

  // Daily digest is per user/date idempotent and queues one digest email when email is enabled.
  await updateNotificationPreferences(ctx.userId, ws, { dailyDigestEnabled: true, digestHour: 8 });
  const digestRun = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  assert.equal(digestRun.digestsCreated, 1);
  assert.equal(digestRun.emailsQueued, 1);
  const digestMails = await getSystemPrisma().mailOutbox.findMany({ where: { category: 'NOTIFICATION_DIGEST' } });
  assert.equal(digestMails.length, 1);
  assert.ok(digestMails[0].subject.includes(today));
  const digestRows = await withTenant(ws, ctx.userId, (tx) => tx.notificationDigest.findMany({ where: { workspaceId: ws } }));
  assert.equal(digestRows.length, 1);
  assert.equal(digestRows[0].notificationCount, 0);
  const digestRerun = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  assert.equal(digestRerun.digestsCreated, 0);
  assert.ok(digestRerun.duplicatesSkipped >= 3);
  assert.equal(await getSystemPrisma().notificationDigest.count({ where: { workspaceId: ws } }), 1);

  // Digest hour gate: a member whose digest hour is later is not included unless forced.
  const viewer = await inviteWithRole(ctx.userId, ws, 'viewer', 'digest-viewer@phase3.test', 'Digest Viewer');
  await updateNotificationPreferences(viewer.userId, ws, { dailyDigestEnabled: true, digestHour: 23 });
  const gatedRun = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  assert.equal(gatedRun.digestsCreated, 0);
  const forcedRun = await runWorkspaceNotificationScheduler(ws, {
    now,
    actorUserId: ctx.userId,
    forceDigest: true
  });
  assert.equal(forcedRun.digestsCreated, 1);
  const viewerDigests = await withTenant(ws, ctx.userId, (tx) =>
    tx.notificationDigest.findMany({ where: { workspaceId: ws, userId: viewer.userId } })
  );
  assert.equal(viewerDigests.length, 1);

  // Follow-up reminder rule triggers for current entries only.
  const followUp = await createFollowUpEntry(ctx.userId, ws, {
    orderId,
    category: 'SAMPLE',
    subject: 'Scheduler follow-up',
    discussion: 'Call buyer today.',
    nextFollowUpDate: today,
    responsibleUserId: ctx.userId
  });
  const seededFollowUpRule = seededRules.find((rule) => rule.ruleType === 'FOLLOWUP_DUE');
  assert.ok(seededFollowUpRule);
  await setReminderRuleActive(ctx.userId, ws, seededFollowUpRule.id, true);
  const followUpRun = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  const followUpNotifications = await withTenant(ws, ctx.userId, (tx) =>
    tx.notification.findMany({
      where: { workspaceId: ws, type: 'FOLLOWUP_DUE' },
      orderBy: { createdAt: 'asc' }
    })
  );
  assert.equal(followUpNotifications.length, 1);
  assert.equal(followUpNotifications[0].entityId, followUp.id);
  assert.equal(followUpNotifications[0].actionUrl, '/app/' + ws + '/orders/' + orderId);
  assert.ok(followUpRun.notificationsCreated >= 1);
  const correctedFollowUp = await correctFollowUpEntry(ctx.userId, ws, followUp.id, {
    nextFollowUpDate: addDaysToDateString(today, 5),
    discussion: 'Call buyer next week.'
  });
  assert.ok(correctedFollowUp.id !== followUp.id);

  // Escalation: overdue critical work escalates to managers; a recipient can opt out of escalations.
  const merch = await inviteWithRole(ctx.userId, ws, 'merchandiser', 'merch-escalate@phase3.test', 'Escalation Merch');
  await updateNotificationPreferences(merch.userId, ws, { escalationsEnabled: false });
  await updateTnaActivity(ctx.userId, ws, activityA.id, {
    plannedDate: addDaysToDateString(today, -5),
    responsibleUserId: merch.userId,
    status: 'NOT_STARTED'
  });
  const escalationRule = seededRules.find((rule) => rule.ruleType === 'ESCALATION');
  assert.ok(escalationRule);
  await setReminderRuleActive(ctx.userId, ws, escalationRule.id, true);
  await setReminderRuleActive(ctx.userId, ws, seededTodayRule.id, false);
  await setReminderRuleActive(ctx.userId, ws, seededFollowUpRule.id, false);
  await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  const escalationNotifications = await withTenant(ws, ctx.userId, (tx) =>
    tx.notification.findMany({
      where: { workspaceId: ws, type: 'TNA_ESCALATION' },
      orderBy: { createdAt: 'asc' }
    })
  );
  // Owner receives the manager escalation; the responsible merchandiser opted out.
  assert.ok(escalationNotifications.length >= 1);
  assert.ok(escalationNotifications.every((notification) => notification.userId === ctx.userId));
  assert.ok(escalationNotifications.some((notification) => notification.entityId === activityA.id));
  const escalationSkip = await getSystemPrisma().notificationDelivery.findFirst({
    where: {
      workspaceId: ws,
      recipientUserId: merch.userId,
      entityType: 'TNA_ACTIVITY',
      entityId: activityA.id,
      status: 'SKIPPED'
    }
  });
  assert.ok(escalationSkip);
  assert.match(escalationSkip.error ?? '', /escalation preference/);

  // Global scheduler wrapper iterates workspaces and aggregates totals.
  const campaign = await runNotificationScheduler({ workspaceId: ws, now, actorUserId: ctx.userId });
  assert.equal(campaign.runs.length, 1);
  assert.equal(campaign.totals.workspaces, 1);
  assert.equal(campaign.totals.notificationsCreated, campaign.runs[0].notificationsCreated);
  assert.equal(campaign.totals.emailsQueued, campaign.runs[0].emailsQueued);
  assert.ok(campaign.totals.duplicatesSkipped >= 1);

  await setPlanFeature(ws, 'notifications.monthly.max', { limitValue: null });
  assert.ok(quotaFeatureId);
});

test('Phase 3 guards: feature flags, tenant isolation, RLS on all tables, and append-only database protections', async () => {
  const ctx = await setupWorkspace('FACTORY', 'guards3');
  const ws = ctx.workspaceId;
  const today = todayInTimeZone(TIME_ZONE);
  const now = new Date(today + 'T06:00:00.000Z');

  const custom = await createTemplate(ctx, {
    name: 'Guard template',
    categoryId: ctx.categoryId,
    lines: [
      templateLine({
        code: 'GUARD',
        name: 'Guard activity',
        offsetDays: 0,
        offsetBasis: 'ORDER_CONFIRMATION',
        durationDays: 1,
        isCritical: true,
        requiresBuyerApproval: true
      })
    ]
  });
  assert.ok(custom.id);
  await deactivateCategoryTemplates(ctx, ctx.categoryId, custom.id);
  const { orderId, productionOrderId } = await confirmedOrder(ctx, 'GRD-700', {
    confirmationDate: today,
    shipmentDate: addDaysToDateString(today, 30)
  });
  assert.ok(productionOrderId);
  const plan = await getTnaPlanForProductionOrder(ctx.userId, ws, productionOrderId);
  assert.ok(plan);
  const activity = plan.plan.activities[0];
  assert.equal(activity.code, 'GUARD');
  const updatedActivity = await updateTnaActivity(ctx.userId, ws, activity.id, {
    plannedDate: today,
    remarks: 'Guard checks'
  });
  assert.equal(updatedActivity.remarks, 'Guard checks');

  const followUp = await createFollowUpEntry(ctx.userId, ws, {
    orderId,
    category: 'GENERAL',
    subject: 'Guard follow-up',
    discussion: 'Initial guard follow-up.',
    nextFollowUpDate: today
  });
  const correctedFollowUp = await correctFollowUpEntry(ctx.userId, ws, followUp.id, {
    discussion: 'Corrected guard follow-up.',
    correctionReason: 'Guard correction'
  });

  await updateNotificationPreferences(ctx.userId, ws, {
    inAppEnabled: true,
    emailEnabled: true,
    dailyDigestEnabled: true,
    digestHour: 8
  });
  const rules = await listReminderRules(ctx.userId, ws);
  const dueToday = rules.find((rule) => rule.ruleType === 'TNA_DUE' && rule.offsetDays === 0);
  assert.ok(dueToday);
  for (const rule of rules) {
    await setReminderRuleActive(ctx.userId, ws, rule.id, rule.id === dueToday.id);
  }
  const run = await runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId });
  assert.ok(run.notificationsCreated >= 1);
  assert.ok(run.digestsCreated >= 1);
  assert.ok(run.emailsQueued >= 1);

  const notifications = await listNotifications(ctx.userId, ws);
  assert.ok(notifications.items.length >= 1);
  const notificationId = notifications.items[0].id;

  // Every Phase 3 table has rows for this workspace.
  const tenantCounts = await withTenant(ws, ctx.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE3_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of PHASE3_TABLES) {
    assert.ok((tenantCounts[table] ?? 0) > 0, 'Expected at least one row in ' + table + ' for the owning tenant');
  }

  // Without tenant context the application role sees zero rows in every Phase 3 table.
  const app = getAppPrisma();
  for (const table of PHASE3_TABLES) {
    const rows = (await app.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
      count: number;
    }>;
    assert.equal(rows[0]?.count, 0, 'Expected RLS to hide rows from ' + table + ' without context');
  }

  // A second tenant sees only its own rows and cannot address the first tenant's records by ID.
  const other = await registerVerified({
    email: 'other-guard@phase3.test',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'Other Guard Apparel'
  });
  const otherWs = other.workspaceId;
  const otherTenantCounts = await withTenant(otherWs, other.userId, async (tx) => {
    const counts: Record<string, number> = {};
    for (const table of PHASE3_TABLES) {
      const rows = (await tx.$queryRawUnsafe('SELECT count(*)::int AS count FROM "' + table + '"')) as Array<{
        count: number;
      }>;
      counts[table] = rows[0]?.count ?? 0;
    }
    return counts;
  });
  for (const table of [
    'tna_plans',
    'tna_activities',
    'tna_activity_changes',
    'follow_up_entries',
    'notifications',
    'notification_preferences',
    'notification_deliveries',
    'notification_digests'
  ]) {
    assert.equal(otherTenantCounts[table], 0, 'Expected other tenant to see zero rows in ' + table);
  }
  assert.ok((otherTenantCounts.tna_templates ?? 0) > 0);
  assert.ok((otherTenantCounts.tna_template_lines ?? 0) > 0);
  assert.ok((otherTenantCounts.reminder_rules ?? 0) > 0);

  await rejectsWithCode(getTnaTemplate(other.userId, otherWs, custom.id), 'NOT_FOUND');
  await rejectsWithCode(getTnaActivity(other.userId, otherWs, activity.id), 'NOT_FOUND');
  await rejectsWithCode(
    updateTnaActivity(other.userId, otherWs, activity.id, { remarks: 'Cross tenant update' }),
    'NOT_FOUND'
  );
  assert.equal(await getTnaPlanForProductionOrder(other.userId, otherWs, productionOrderId), null);
  await rejectsWithCode(getFollowUpEntry(other.userId, otherWs, followUp.id), 'NOT_FOUND');
  await rejectsWithCode(
    correctFollowUpEntry(other.userId, otherWs, correctedFollowUp.id, { discussion: 'Cross tenant correction' }),
    'NOT_FOUND'
  );
  await rejectsWithCode(updateReminderRule(other.userId, otherWs, dueToday.id, { name: 'Hacked rule' }), 'NOT_FOUND');
  await rejectsWithCode(markNotificationRead(other.userId, otherWs, notificationId), 'NOT_FOUND');
  assert.equal((await getTnaBoard(other.userId, otherWs, { orderId })).items.length, 0);
  assert.equal((await listFollowUpEntries(other.userId, otherWs)).length, 0);
  assert.equal((await listNotifications(other.userId, otherWs)).items.length, 0);
  assert.equal((await listNotificationDeliveries(other.userId, otherWs)).length, 0);
  assert.equal((await runWorkspaceNotificationScheduler(otherWs, { now, actorUserId: other.userId })).notificationsCreated, 0);

  // Feature flags: disabling module.tna blocks T&A/follow-up access; disabling module.notifications blocks inbox and scheduler.
  await setPlanFeature(ws, 'module.tna', { enabled: false });
  await rejectsWithCode(getTnaBoard(ctx.userId, ws, { orderId }), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listTnaTemplates(ctx.userId, ws), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(regenerateTnaPlan(ctx.userId, ws, productionOrderId), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listFollowUpEntries(ctx.userId, ws), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    createFollowUpEntry(ctx.userId, ws, {
      orderId,
      category: 'GENERAL',
      subject: 'Blocked follow-up',
      discussion: 'Module disabled.'
    }),
    'FEATURE_NOT_ENABLED'
  );
  await setPlanFeature(ws, 'module.tna', { enabled: true });

  await setPlanFeature(ws, 'module.notifications', { enabled: false });
  await rejectsWithCode(listNotifications(ctx.userId, ws), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(listReminderRules(ctx.userId, ws), 'FEATURE_NOT_ENABLED');
  await rejectsWithCode(
    runWorkspaceNotificationScheduler(ws, { now, actorUserId: ctx.userId }),
    'FEATURE_NOT_ENABLED'
  );
  const backgroundSkip = await runWorkspaceNotificationScheduler(ws, { now });
  assert.equal(backgroundSkip.skippedReason, 'Notification module is not enabled on the workspace plan.');
  assert.equal(backgroundSkip.notificationsCreated, 0);
  await setPlanFeature(ws, 'module.notifications', { enabled: true });
  assert.ok((await listNotifications(ctx.userId, ws)).items.length >= 1);

  // Append-only tables: DB triggers exist and the application role cannot UPDATE or DELETE historic rows.
  const triggers = (await getSystemPrisma().$queryRawUnsafe(
    "SELECT tgname::text AS name FROM pg_trigger WHERE tgname IN ('follow_up_entries_append_only', 'tna_activity_changes_append_only') ORDER BY tgname"
  )) as Array<{ name: string }>;
  assert.deepEqual(
    triggers.map((row) => row.name),
    ['follow_up_entries_append_only', 'tna_activity_changes_append_only']
  );
  const privileges = (await getSystemPrisma().$queryRawUnsafe(
    "SELECT has_table_privilege('gmms_app', 'follow_up_entries', 'UPDATE') AS fu_upd, has_table_privilege('gmms_app', 'follow_up_entries', 'DELETE') AS fu_del, has_table_privilege('gmms_app', 'follow_up_entries', 'INSERT') AS fu_ins, has_table_privilege('gmms_app', 'tna_activity_changes', 'UPDATE') AS tac_upd, has_table_privilege('gmms_app', 'tna_activity_changes', 'DELETE') AS tac_del, has_table_privilege('gmms_app', 'tna_activity_changes', 'INSERT') AS tac_ins"
  )) as Array<Record<string, boolean>>;
  assert.deepEqual(privileges[0], {
    fu_upd: false,
    fu_del: false,
    fu_ins: true,
    tac_upd: false,
    tac_del: false,
    tac_ins: true
  });

  const changeRow = await getSystemPrisma().tnaActivityChange.findFirstOrThrow({
    where: { workspaceId: ws, activityId: activity.id }
  });
  const appendOnlyAttempts: Array<{ label: string; sql: string }> = [
    {
      label: 'follow_up_entries UPDATE',
      sql: "UPDATE \"follow_up_entries\" SET subject = 'Tampered' WHERE id = '" + followUp.id + "'::uuid"
    },
    {
      label: 'follow_up_entries DELETE',
      sql: "DELETE FROM \"follow_up_entries\" WHERE id = '" + followUp.id + "'::uuid"
    },
    {
      label: 'tna_activity_changes UPDATE',
      sql: "UPDATE \"tna_activity_changes\" SET note = 'Tampered' WHERE id = '" + changeRow.id + "'::uuid"
    },
    {
      label: 'tna_activity_changes DELETE',
      sql: "DELETE FROM \"tna_activity_changes\" WHERE id = '" + changeRow.id + "'::uuid"
    }
  ];
  for (const attempt of appendOnlyAttempts) {
    await assert.rejects(
      withTenant(ws, ctx.userId, (tx) => tx.$executeRawUnsafe(attempt.sql)),
      (error: unknown) => {
        assert.match(String((error as Error).message), /permission denied|append-only|42501/i, attempt.label);
        return true;
      },
      attempt.label + ' should be denied'
    );
  }
  const originalFollowUp = await getSystemPrisma().followUpEntry.findUniqueOrThrow({ where: { id: followUp.id } });
  assert.equal(originalFollowUp.subject, 'Guard follow-up');
  assert.equal(originalFollowUp.discussion, 'Initial guard follow-up.');
  const originalChange = await getSystemPrisma().tnaActivityChange.findUniqueOrThrow({ where: { id: changeRow.id } });
  assert.equal(originalChange.note, changeRow.note);

  // Activity changes cannot be deleted indirectly: original history remains readable after corrections.
  const history = await getFollowUpEntry(ctx.userId, ws, followUp.id);
  assert.equal(history.history.length, 2);
  assert.equal(history.id, correctedFollowUp.id);
});

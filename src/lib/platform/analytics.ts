import type { PlatformRole } from 'gmms-prisma-sqlite';
import { getSystemPrisma } from '../prisma';
import { PermissionError } from '../errors';

/**
 * Platform (Super Admin) analytics. This is the only surface that reads across
 * tenants, so it runs on the system client and is gated on an active
 * PlatformRoleAssignment rather than a workspace permission.
 */

export type PlatformActor = {
  userId: string;
  email: string;
  name: string;
  role: PlatformRole;
};

export async function getPlatformActor(roles: PlatformRole[] = ['SUPER_ADMIN']): Promise<PlatformActor> {
  // Imported lazily so the analytics functions stay importable outside a
  // request scope; the session helper carries the server-only marker.
  const { requireCurrentSession } = await import('../auth/next');
  const session = await requireCurrentSession('/platform/analytics');
  const assignments = await getSystemPrisma().platformRoleAssignment.findMany({
    where: { userId: session.userId, isActive: true, revokedAt: null, role: { in: roles } },
    select: { role: true }
  });
  // A user holding both roles acts with the stronger SUPER_ADMIN assignment.
  const assignment =
    assignments.find((row) => row.role === 'SUPER_ADMIN') ??
    assignments.find((row) => row.role === 'MODERATOR') ??
    assignments.find((row) => row.role === 'SUPPORT_ADMIN') ??
    assignments[0];
  if (!assignment) {
    throw new PermissionError('You do not have access to platform analytics.');
  }
  return {
    userId: session.userId,
    email: session.user.email,
    name: session.user.name,
    role: assignment.role
  };
}

export function platformRoleLabel(role: PlatformRole | null): string {
  if (role === 'SUPER_ADMIN') return 'Super Admin';
  if (role === 'MODERATOR') return 'Moderator';
  if (role === 'SUPPORT_ADMIN') return 'Support Admin';
  return 'Platform';
}

/**
 * Returns the signed-in user's strongest active platform role, if any.
 *
 * This only drives the platform banner on ordinary pages (for example the
 * workspace chooser), never an authorisation decision - capability checks go
 * through `requirePlatformCapability`. A failed read therefore degrades to
 * "not platform staff" instead of failing the whole page render.
 */
export async function getPlatformRole(userId: string): Promise<PlatformRole | null> {
  let assignments: { role: PlatformRole }[];
  try {
    assignments = await getSystemPrisma().platformRoleAssignment.findMany({
      where: { userId, isActive: true, revokedAt: null },
      select: { role: true }
    });
  } catch (error) {
    console.error('getPlatformRole: platform role lookup failed', error);
    return null;
  }
  const roles = assignments.map((row) => row.role);
  if (roles.includes('SUPER_ADMIN')) return 'SUPER_ADMIN';
  if (roles.includes('MODERATOR')) return 'MODERATOR';
  if (roles.includes('SUPPORT_ADMIN')) return 'SUPPORT_ADMIN';
  return null;
}

export async function isPlatformAdmin(userId: string): Promise<boolean> {
  const count = await getSystemPrisma().platformRoleAssignment.count({
    where: { userId, isActive: true, revokedAt: null, role: 'SUPER_ADMIN' }
  });
  return count > 0;
}

export async function isPlatformStaff(userId: string): Promise<boolean> {
  const count = await getSystemPrisma().platformRoleAssignment.count({
    where: { userId, isActive: true, revokedAt: null, role: { in: ['SUPER_ADMIN', 'SUPPORT_ADMIN', 'MODERATOR'] } }
  });
  return count > 0;
}

export type PlanRevenueLine = {
  planCode: string;
  planName: string;
  audience: string;
  currency: string;
  interval: string;
  subscriptionCount: number;
  mrr: number;
  arr: number;
  seats: number;
};

export type CountryRevenueLine = {
  countryCode: string;
  currency: string;
  subscriptionCount: number;
  mrr: number;
  invoicedTotal: number;
  collectedTotal: number;
};

export type PlatformAnalytics = {
  generatedAt: Date;
  totals: {
    workspaceCount: number;
    companyWorkspaces: number;
    personalWorkspaces: number;
    activeSubscriptions: number;
    trialingSubscriptions: number;
    pastDueSubscriptions: number;
    expiredSubscriptions: number;
    paidSeats: number;
  };
  mrrByCurrency: Array<{ currency: string; mrr: number; arr: number; subscriptionCount: number }>;
  revenueByPlan: PlanRevenueLine[];
  revenueByCountry: CountryRevenueLine[];
  churn: {
    windowDays: number;
    churnedSubscriptions: number;
    churnRatePercent: number;
    trialStarts: number;
    trialConversions: number;
    trialConversionPercent: number;
  };
  invoices: {
    issuedCount: number;
    paidCount: number;
    outstandingByCurrency: Array<{ currency: string; outstanding: number; invoiceCount: number }>;
    collectedByCurrency: Array<{ currency: string; collected: number; invoiceCount: number }>;
  };
  recentWorkspaces: Array<{
    workspaceId: string;
    name: string;
    type: string;
    countryCode: string | null;
    planName: string | null;
    status: string;
    seatQuantity: number;
    mrr: number;
    currency: string | null;
    createdAt: Date;
  }>;
  notes: string[];
};

const ACTIVE_SUBSCRIPTION_STATUSES = ['ACTIVE', 'PAST_DUE', 'GRACE'] as const;
const CHURN_WINDOW_DAYS = 30;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function monthlyAmount(amount: number, interval: string): number {
  if (interval === 'YEARLY' || interval === 'ANNUAL') return amount / 12;
  if (interval === 'QUARTERLY') return amount / 3;
  return amount;
}

/**
 * MRR is derived from the subscription's current plan price normalised to a
 * month, times its seat quantity. ARR is that MRR annualised. Collected
 * revenue comes from paid invoices and will differ from MRR by design: MRR is
 * a forward-looking run rate, invoices are actual billed and collected money.
 */
export async function getPlatformAnalytics(): Promise<PlatformAnalytics> {
  const prisma = getSystemPrisma();
  const now = new Date();
  const churnCutoff = new Date(now.getTime() - CHURN_WINDOW_DAYS * 86400000);

  const [workspaces, subscriptions, invoices, recentWorkspaces, churnedCount] = await Promise.all([
    prisma.workspace.findMany({ select: { id: true, type: true, countryCode: true, createdAt: true } }),
    prisma.subscription.findMany({
      select: {
        id: true,
        workspaceId: true,
        status: true,
        billingInterval: true,
        currency: true,
        seatQuantity: true,
        trialStart: true,
        trialEnd: true,
        endedAt: true,
        createdAt: true,
        currentPlanPrice: { select: { amount: true, currency: true, billingInterval: true } },
        planVersion: {
          select: { versionNo: true, plan: { select: { code: true, name: true, audience: true } } }
        }
      }
    }),
    prisma.invoice.findMany({
      select: {
        workspaceId: true,
        status: true,
        currency: true,
        total: true,
        amountPaid: true,
        amountDue: true,
        paidAt: true,
        issuedAt: true
      }
    }),
    prisma.workspace.findMany({
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: {
        id: true,
        name: true,
        type: true,
        countryCode: true,
        createdAt: true,
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            status: true,
            seatQuantity: true,
            currency: true,
            currentPlanPrice: { select: { amount: true, billingInterval: true } },
            planVersion: { select: { plan: { select: { name: true } } } }
          }
        }
      }
    }),
    prisma.subscription.count({
      where: {
        endedAt: { gte: churnCutoff },
        status: { in: ['EXPIRED', 'SUSPENDED', 'CANCELLED'] }
      }
    })
  ]);

  const workspaceById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));

  const mrrBuckets = new Map<string, { mrr: number; subscriptionCount: number }>();
  const planBuckets = new Map<string, PlanRevenueLine>();
  const countryBuckets = new Map<string, CountryRevenueLine>();

  let activeSubscriptions = 0;
  let trialingSubscriptions = 0;
  let pastDueSubscriptions = 0;
  let expiredSubscriptions = 0;
  let paidSeats = 0;
  let trialStarts = 0;
  let trialConversions = 0;

  for (const subscription of subscriptions) {
    if (subscription.trialStart) trialStarts += 1;
    const becamePaid =
      subscription.trialStart !== null &&
      (subscription.status === 'ACTIVE' || subscription.status === 'PAST_DUE' || subscription.status === 'GRACE');
    if (becamePaid) trialConversions += 1;

    if (subscription.status === 'TRIALING') trialingSubscriptions += 1;
    if (subscription.status === 'PAST_DUE') pastDueSubscriptions += 1;
    if (subscription.status === 'EXPIRED' || subscription.status === 'SUSPENDED') expiredSubscriptions += 1;

    const isPaying = (ACTIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(subscription.status);
    if (!isPaying) continue;
    activeSubscriptions += 1;
    paidSeats += subscription.seatQuantity;

    const price = subscription.currentPlanPrice;
    const currency = price?.currency ?? subscription.currency;
    const interval = price?.billingInterval ?? subscription.billingInterval;
    const unitAmount = price ? Number(price.amount.toString()) : 0;
    const mrr = round2(monthlyAmount(unitAmount, interval) * subscription.seatQuantity);
    if (mrr <= 0) continue;

    const mrrBucket = mrrBuckets.get(currency) ?? { mrr: 0, subscriptionCount: 0 };
    mrrBucket.mrr = round2(mrrBucket.mrr + mrr);
    mrrBucket.subscriptionCount += 1;
    mrrBuckets.set(currency, mrrBucket);

    const plan = subscription.planVersion.plan;
    const planKey = plan.code + '|' + currency + '|' + interval;
    const planLine = planBuckets.get(planKey) ?? {
      planCode: plan.code,
      planName: plan.name,
      audience: plan.audience,
      currency,
      interval,
      subscriptionCount: 0,
      mrr: 0,
      arr: 0,
      seats: 0
    };
    planLine.subscriptionCount += 1;
    planLine.mrr = round2(planLine.mrr + mrr);
    planLine.arr = round2(planLine.mrr * 12);
    planLine.seats += subscription.seatQuantity;
    planBuckets.set(planKey, planLine);

    const workspace = workspaceById.get(subscription.workspaceId);
    const countryCode = workspace?.countryCode ?? 'UNKNOWN';
    const countryKey = countryCode + '|' + currency;
    const countryLine = countryBuckets.get(countryKey) ?? {
      countryCode,
      currency,
      subscriptionCount: 0,
      mrr: 0,
      invoicedTotal: 0,
      collectedTotal: 0
    };
    countryLine.subscriptionCount += 1;
    countryLine.mrr = round2(countryLine.mrr + mrr);
    countryBuckets.set(countryKey, countryLine);
  }

  const issuedInvoices = invoices.filter((invoice) => invoice.status !== 'DRAFT' && invoice.status !== 'VOID');
  const outstandingBuckets = new Map<string, { outstanding: number; invoiceCount: number }>();
  const collectedBuckets = new Map<string, { collected: number; invoiceCount: number }>();
  let paidCount = 0;
  for (const invoice of issuedInvoices) {
    const currency = invoice.currency;
    const due = Number(invoice.amountDue.toString());
    const paid = Number(invoice.amountPaid.toString());
    if (invoice.status === 'PAID') paidCount += 1;

    if (due > 0) {
      const bucket = outstandingBuckets.get(currency) ?? { outstanding: 0, invoiceCount: 0 };
      bucket.outstanding = round2(bucket.outstanding + due);
      bucket.invoiceCount += 1;
      outstandingBuckets.set(currency, bucket);
    }
    if (paid > 0) {
      const bucket = collectedBuckets.get(currency) ?? { collected: 0, invoiceCount: 0 };
      bucket.collected = round2(bucket.collected + paid);
      bucket.invoiceCount += 1;
      collectedBuckets.set(currency, bucket);

      const workspace = workspaceById.get(invoice.workspaceId);
      const countryCode = workspace?.countryCode ?? 'UNKNOWN';
      const countryKey = countryCode + '|' + currency;
      const countryLine = countryBuckets.get(countryKey) ?? {
        countryCode,
        currency,
        subscriptionCount: 0,
        mrr: 0,
        invoicedTotal: 0,
        collectedTotal: 0
      };
      countryLine.invoicedTotal = round2(countryLine.invoicedTotal + Number(invoice.total.toString()));
      countryLine.collectedTotal = round2(countryLine.collectedTotal + paid);
      countryBuckets.set(countryKey, countryLine);
    }
  }

  const payingBase = activeSubscriptions + churnedCount;
  return {
    generatedAt: now,
    totals: {
      workspaceCount: workspaces.length,
      companyWorkspaces: workspaces.filter((workspace) => workspace.type === 'COMPANY').length,
      personalWorkspaces: workspaces.filter((workspace) => workspace.type === 'PERSONAL').length,
      activeSubscriptions,
      trialingSubscriptions,
      pastDueSubscriptions,
      expiredSubscriptions,
      paidSeats
    },
    mrrByCurrency: [...mrrBuckets.entries()]
      .map(([currency, bucket]) => ({
        currency,
        mrr: bucket.mrr,
        arr: round2(bucket.mrr * 12),
        subscriptionCount: bucket.subscriptionCount
      }))
      .sort((a, b) => a.currency.localeCompare(b.currency)),
    revenueByPlan: [...planBuckets.values()].sort((a, b) => b.mrr - a.mrr),
    revenueByCountry: [...countryBuckets.values()].sort((a, b) => b.mrr - a.mrr),
    churn: {
      windowDays: CHURN_WINDOW_DAYS,
      churnedSubscriptions: churnedCount,
      churnRatePercent: payingBase > 0 ? round2((churnedCount / payingBase) * 100) : 0,
      trialStarts,
      trialConversions,
      trialConversionPercent: trialStarts > 0 ? round2((trialConversions / trialStarts) * 100) : 0
    },
    invoices: {
      issuedCount: issuedInvoices.length,
      paidCount,
      outstandingByCurrency: [...outstandingBuckets.entries()]
        .map(([currency, bucket]) => ({ currency, ...bucket }))
        .sort((a, b) => a.currency.localeCompare(b.currency)),
      collectedByCurrency: [...collectedBuckets.entries()]
        .map(([currency, bucket]) => ({ currency, ...bucket }))
        .sort((a, b) => a.currency.localeCompare(b.currency))
    },
    recentWorkspaces: recentWorkspaces.map((workspace) => {
      const subscription = workspace.subscriptions[0] ?? null;
      const price = subscription?.currentPlanPrice ?? null;
      const mrr = price
        ? round2(monthlyAmount(Number(price.amount.toString()), price.billingInterval) * (subscription?.seatQuantity ?? 0))
        : 0;
      return {
        workspaceId: workspace.id,
        name: workspace.name,
        type: workspace.type,
        countryCode: workspace.countryCode,
        planName: subscription?.planVersion.plan.name ?? null,
        status: subscription?.status ?? 'NONE',
        seatQuantity: subscription?.seatQuantity ?? 0,
        mrr,
        currency: subscription?.currency ?? null,
        createdAt: workspace.createdAt
      };
    }),
    notes: [
      'MRR is the current plan price normalised to a month and multiplied by the subscription seat quantity.',
      'ARR is MRR multiplied by twelve. Figures are grouped by currency and never converted.',
      'Collected revenue comes from paid invoices; it differs from MRR because one is billed history and the other a forward run rate.',
      'Churn counts subscriptions that ended within the last ' + CHURN_WINDOW_DAYS + ' days against the paying base plus those churned.'
    ]
  };
}

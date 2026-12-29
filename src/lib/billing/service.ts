import { Prisma, type BillingInterval, type InvoiceStatus, type PaymentGatewayMode, type SubscriptionStatus } from 'gmms-prisma-sqlite';
import { withTenant, getSystemPrisma, withSystemTransaction } from '../prisma';
import { parseStringList, serializeStringList } from '../db/json-fields';
import { requireWorkspaceAccess } from '../auth/access';
import { writeAudit } from '../audit';
import { isPlatformAdmin } from '../platform/analytics';
import { AppError, ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { enqueueMail } from '../mail/outbox';
import { env } from '../env';
import {
  PAYMENT_PROVIDERS,
  PROVIDER_LABELS,
  createGatewayCheckout,
  isPaymentProvider,
  parsePaymentWebhook,
  signGatewayWebhook,
  type GatewayConfigLike,
  type GatewayMode,
  type PaymentEvent,
  type PaymentProvider
} from './gateways';

/**
 * Billing and payment services for Phase 8.
 *
 * All amounts are recomputed on the server from the invoice record — a browser
 * or webhook supplied amount is only ever compared, never trusted. Webhooks are
 * verified, deduplicated by (provider, eventId) and applied in one transaction,
 * so a replay or a concurrent duplicate cannot double-charge an invoice.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_GRACE_DAYS = 7;
const DEFAULT_RENEWAL_LEAD_DAYS = 3;
export const PAYABLE_INVOICE_STATUSES: InvoiceStatus[] = ['OPEN', 'PARTIALLY_PAID'];

// ---------------------------------------------------------------------------
// Platform admin guard + gateway configuration
// ---------------------------------------------------------------------------

async function requirePlatformAdmin(userId: string): Promise<void> {
  if (!userId) throw new PermissionError('Platform administrator access is required.');
  if (!(await isPlatformAdmin(userId))) {
    throw new PermissionError('Platform administrator access is required.');
  }
}

export type PaymentGatewayView = {
  id: string;
  provider: string;
  label: string;
  enabled: boolean;
  mode: GatewayMode;
  countries: string[];
  currencies: string[];
  priority: number;
  instructions: string | null;
  updatedAt: Date;
};

function toGatewayView(row: {
  id: string;
  provider: string;
  label: string;
  enabled: boolean;
  mode: PaymentGatewayMode;
  countries: string | string[];
  currencies: string | string[];
  priority: number;
  instructions: string | null;
  updatedAt: Date;
}): PaymentGatewayView {
  return {
    id: row.id,
    provider: row.provider,
    label: row.label,
    enabled: row.enabled,
    mode: row.mode as GatewayMode,
    countries: parseStringList(row.countries),
    currencies: parseStringList(row.currencies),
    priority: row.priority,
    instructions: row.instructions,
    updatedAt: row.updatedAt
  };
}

export async function listGatewayConfigs(): Promise<PaymentGatewayView[]> {
  const rows = await getSystemPrisma().paymentGatewayConfig.findMany({
    orderBy: [{ priority: 'asc' }, { provider: 'asc' }]
  });
  return rows.map(toGatewayView);
}

export async function getGatewayConfig(provider: string): Promise<PaymentGatewayView | null> {
  const row = await getSystemPrisma().paymentGatewayConfig.findUnique({ where: { provider } });
  return row ? toGatewayView(row) : null;
}

export function gatewaySupports(gateway: Pick<GatewayConfigLike, 'countries' | 'currencies'>, countryCode: string | null, currency: string): boolean {
  const country = (countryCode ?? '').trim().toUpperCase();
  const code = currency.trim().toUpperCase();
  const countryOk = gateway.countries.length === 0 || (country.length > 0 && gateway.countries.map((item) => item.toUpperCase()).includes(country));
  const currencyOk = gateway.currencies.length === 0 || gateway.currencies.map((item) => item.toUpperCase()).includes(code);
  return countryOk && currencyOk;
}

export async function updateGatewayConfig(
  actorUserId: string,
  provider: string,
  input: {
    enabled?: boolean;
    mode?: GatewayMode;
    countries?: string[];
    currencies?: string[];
    priority?: number;
    instructions?: string | null;
  }
): Promise<PaymentGatewayView> {
  await requirePlatformAdmin(actorUserId);
  if (!isPaymentProvider(provider)) {
    throw new ValidationError('Choose a supported payment gateway.', { provider: 'Unknown gateway.' });
  }
  const existing = await getSystemPrisma().paymentGatewayConfig.findUnique({ where: { provider } });
  if (!existing) throw new NotFoundError('The payment gateway configuration could not be found.');
  if (input.mode !== undefined && input.mode !== 'SANDBOX' && input.mode !== 'LIVE') {
    throw new ValidationError('Choose SANDBOX or LIVE mode.', { mode: 'Invalid mode.' });
  }
  if (input.priority !== undefined && (!Number.isInteger(input.priority) || input.priority < 0 || input.priority > 10000)) {
    throw new ValidationError('Priority must be a whole number between 0 and 10000.', { priority: 'Invalid priority.' });
  }
  const normalizeList = (values: string[] | undefined, max: number, pattern: RegExp, field: string): string[] | undefined => {
    if (values === undefined) return undefined;
    const cleaned = Array.from(new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean)));
    if (cleaned.length > max) throw new ValidationError('Too many values supplied.', { [field]: 'Too many values.' });
    if (cleaned.some((value) => !pattern.test(value))) {
      throw new ValidationError('Check the ' + field + ' list.', { [field]: 'Use valid codes.' });
    }
    return cleaned;
  };
  const countries = normalizeList(input.countries, 100, /^[A-Z]{2}$/, 'countries');
  const currencies = normalizeList(input.currencies, 50, /^[A-Z]{3}$/, 'currencies');
  const data: Prisma.PaymentGatewayConfigUpdateInput = { updatedBy: actorUserId };
  if (input.enabled !== undefined) data.enabled = input.enabled;
  if (input.mode !== undefined) data.mode = input.mode;
  if (countries !== undefined) data.countries = serializeStringList(countries);
  if (currencies !== undefined) data.currencies = serializeStringList(currencies);
  if (input.priority !== undefined) data.priority = input.priority;
  if (input.instructions !== undefined) data.instructions = input.instructions ? input.instructions.trim().slice(0, 2000) : null;
  const updated = await getSystemPrisma().paymentGatewayConfig.update({ where: { provider }, data });
  await getSystemPrisma().auditLog.create({
    data: {
      actorUserId,
      actorType: 'PLATFORM_ADMIN',
      action: 'billing.gateway_config_updated',
      entityType: 'PAYMENT_GATEWAY_CONFIG',
      entityId: updated.id,
      beforeData: {
        enabled: existing.enabled,
        mode: existing.mode,
        countries: parseStringList(existing.countries),
        currencies: parseStringList(existing.currencies),
        priority: existing.priority
      },
      afterData: {
        enabled: updated.enabled,
        mode: updated.mode,
        countries: parseStringList(updated.countries),
        currencies: parseStringList(updated.currencies),
        priority: updated.priority
      }
    }
  });
  return toGatewayView(updated);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function addInterval(start: Date, interval: BillingInterval): Date {
  const next = new Date(start.getTime());
  if (interval === 'YEARLY') next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toNumber(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Number(value.toString());
}

function dateOnly(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

function alertFailure(error: unknown): void {
  console.error('Billing notification could not be queued', error);
}

async function queueBillingMail(input: {
  workspaceId: string;
  to: string | null | undefined;
  subject: string;
  text: string;
  category: string;
}): Promise<void> {
  if (!input.to) return;
  try {
    await enqueueMail({
      to: input.to,
      subject: input.subject,
      text: input.text,
      category: input.category,
      workspaceId: input.workspaceId
    });
  } catch (error) {
    alertFailure(error);
  }
}

async function billingAddressForWorkspace(
  workspaceId: string
): Promise<{ email: string | null; countryCode: string | null; currency: string }> {
  const system = getSystemPrisma();
  const [workspace, account] = await Promise.all([
    system.workspace.findUnique({
      where: { id: workspaceId },
      select: { billingEmail: true, countryCode: true, baseCurrency: true, ownerUser: { select: { email: true } } }
    }),
    system.billingAccount.findUnique({
      where: { workspaceId },
      select: { billingEmail: true, countryCode: true, currency: true }
    })
  ]);
  return {
    email: account?.billingEmail ?? workspace?.billingEmail ?? workspace?.ownerUser?.email ?? null,
    countryCode: account?.countryCode ?? workspace?.countryCode ?? null,
    currency: (account?.currency ?? workspace?.baseCurrency ?? 'USD').toUpperCase()
  };
}

async function planFeatureNumber(planVersionId: string, featureKey: string, fallback: number): Promise<number> {
  const feature = await getSystemPrisma().planFeature.findUnique({
    where: { planVersionId_featureKey: { planVersionId, featureKey } }
  });
  if (!feature || !feature.enabled || feature.limitValue === null) return fallback;
  const value = Number(feature.limitValue.toString());
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

// ---------------------------------------------------------------------------
// Invoice settlement (shared by gateway webhooks and manual transfer verification)
// ---------------------------------------------------------------------------

type SettlementInput = {
  workspaceId: string;
  invoiceId: string;
  amount: number;
  currency: string;
  provider: string;
  providerPaymentId?: string | null;
  paidAt: Date;
  metadata?: Record<string, unknown>;
};

type SettlementResult = {
  invoiceId: string;
  invoiceNumber: string;
  invoiceStatus: InvoiceStatus;
  paymentId: string;
  fullyPaid: boolean;
  subscriptionStatus: SubscriptionStatus | null;
};

async function applyInvoicePaymentInTx(tx: Prisma.TransactionClient, input: SettlementInput): Promise<SettlementResult> {
  const invoice = await tx.invoice.findFirst({ where: { id: input.invoiceId, workspaceId: input.workspaceId } });
  if (!invoice) throw new NotFoundError('The invoice could not be found.');
  if (invoice.status === 'DRAFT') throw new ConflictError('A draft invoice cannot receive payments.', 'INVOICE_NOT_PAYABLE');
  if (invoice.status === 'VOID' || invoice.status === 'UNCOLLECTIBLE') {
    throw new ConflictError('This invoice is closed and cannot receive payments.', 'INVOICE_NOT_PAYABLE');
  }
  if (invoice.status === 'PAID') throw new ConflictError('The invoice is already paid.', 'INVOICE_ALREADY_PAID');
  if (invoice.currency.toUpperCase() !== input.currency.toUpperCase()) {
    throw new ConflictError('Payment currency does not match the invoice currency.', 'CURRENCY_MISMATCH');
  }
  const amount = round2(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ValidationError('Payment amount must be greater than zero.', { amount: 'Enter a positive amount.' });
  }
  const total = toNumber(invoice.total);
  const alreadyPaid = toNumber(invoice.amountPaid);
  const due = round2(total - alreadyPaid);
  if (amount > due + 0.00005) {
    throw new ConflictError(
      'The payment amount exceeds the outstanding balance of ' + due.toFixed(2) + ' ' + invoice.currency + '.',
      'PAYMENT_EXCEEDS_OUTSTANDING'
    );
  }
  const payment = await tx.payment.create({
    data: {
      invoiceId: invoice.id,
      workspaceId: invoice.workspaceId,
      provider: input.provider.slice(0, 40),
      providerPaymentId: input.providerPaymentId ? input.providerPaymentId.slice(0, 160) : null,
      status: 'SUCCEEDED',
      amount: new Prisma.Decimal(amount),
      currency: invoice.currency,
      paidAt: input.paidAt,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue
    }
  });
  const newPaid = round2(alreadyPaid + amount);
  const newDue = round2(Math.max(total - newPaid, 0));
  const fullyPaid = newDue <= 0.00005;
  const nextStatus: InvoiceStatus = fullyPaid ? 'PAID' : 'PARTIALLY_PAID';
  await tx.invoice.update({
    where: { id: invoice.id },
    data: {
      amountPaid: new Prisma.Decimal(newPaid),
      amountDue: new Prisma.Decimal(newDue),
      status: nextStatus,
      ...(fullyPaid ? { paidAt: input.paidAt } : {})
    }
  });

  let subscriptionStatus: SubscriptionStatus | null = null;
  if (fullyPaid) {
    const subscription = await tx.subscription.findFirst({
      where: { id: invoice.subscriptionId, workspaceId: invoice.workspaceId }
    });
    if (subscription) {
      const previousStatus = subscription.status;
      const periodStart = invoice.periodStart ?? input.paidAt;
      const periodEnd =
        invoice.periodEnd ??
        addInterval(periodStart > input.paidAt ? periodStart : input.paidAt, subscription.billingInterval);
      const next: Prisma.SubscriptionUpdateInput = {
        status: 'ACTIVE',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        graceEndsAt: null,
        endedAt: null
      };
      await tx.subscription.update({ where: { id: subscription.id }, data: next });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          workspaceId: invoice.workspaceId,
          eventType: previousStatus === 'ACTIVE' ? 'PAYMENT_SUCCEEDED' : 'SUBSCRIPTION_ACTIVATED',
          fromStatus: previousStatus,
          toStatus: 'ACTIVE',
          effectiveAt: input.paidAt,
          reason: 'Invoice ' + invoice.invoiceNumber + ' paid via ' + input.provider + '.',
          metadata: {
            invoiceId: invoice.id,
            paymentId: payment.id,
            provider: input.provider,
            amount,
            currency: invoice.currency
          }
        }
      });
      subscriptionStatus = 'ACTIVE';
    }
  }

  await writeAudit(tx, {
    workspaceId: invoice.workspaceId,
    actorType: 'SYSTEM',
    action: fullyPaid ? 'billing.invoice_paid' : 'billing.invoice_payment_recorded',
    entityType: 'INVOICE',
    entityId: invoice.id,
    beforeData: { status: invoice.status, amountPaid: alreadyPaid, amountDue: due },
    afterData: {
      status: nextStatus,
      amountPaid: newPaid,
      amountDue: newDue,
      paymentId: payment.id,
      provider: input.provider
    }
  });

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceStatus: nextStatus,
    paymentId: payment.id,
    fullyPaid,
    subscriptionStatus
  };
}

type FailedPaymentInput = {
  workspaceId: string;
  invoiceId: string;
  provider: string;
  providerPaymentId?: string | null;
  reason?: string | null;
  now: Date;
};

async function applyFailedPaymentInTx(tx: Prisma.TransactionClient, input: FailedPaymentInput): Promise<{ paymentId: string | null; subscriptionStatus: SubscriptionStatus | null; graceEndsAt: Date | null }> {
  const invoice = await tx.invoice.findFirst({ where: { id: input.invoiceId, workspaceId: input.workspaceId } });
  if (!invoice) throw new NotFoundError('The invoice could not be found.');
  let paymentId: string | null = null;
  if (input.providerPaymentId) {
    const existing = await tx.payment.findUnique({
      where: { provider_providerPaymentId: { provider: input.provider, providerPaymentId: input.providerPaymentId } },
      select: { id: true }
    });
    if (existing) {
      paymentId = existing.id;
    }
  }
  if (!paymentId) {
    const payment = await tx.payment.create({
      data: {
        invoiceId: invoice.id,
        workspaceId: invoice.workspaceId,
        provider: input.provider,
        providerPaymentId: input.providerPaymentId ? input.providerPaymentId.slice(0, 160) : null,
        status: 'FAILED',
        amount: invoice.amountDue,
        currency: invoice.currency,
        metadata: { reason: input.reason ?? 'Payment failed' }
      }
    });
    paymentId = payment.id;
  }
  if (invoice.status === 'PAID' || invoice.status === 'VOID') {
    return { paymentId, subscriptionStatus: null, graceEndsAt: null };
  }

  const subscription = await tx.subscription.findFirst({
    where: { id: invoice.subscriptionId, workspaceId: invoice.workspaceId },
    include: { planVersion: { select: { id: true } } }
  });
  let subscriptionStatus: SubscriptionStatus | null = null;
  let graceEndsAt: Date | null = null;
  if (subscription) {
    subscriptionStatus = subscription.status;
    graceEndsAt = subscription.graceEndsAt;
    if (subscription.status === 'ACTIVE' || subscription.status === 'TRIALING') {
      const graceDays = await planFeatureNumber(subscription.planVersion.id, 'billing.grace.days', DEFAULT_GRACE_DAYS);
      graceEndsAt = new Date(input.now.getTime() + graceDays * DAY_MS);
      await tx.subscription.update({
        where: { id: subscription.id },
        data: { status: 'PAST_DUE', graceEndsAt }
      });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          workspaceId: invoice.workspaceId,
          eventType: 'PAYMENT_FAILED',
          fromStatus: subscription.status,
          toStatus: 'PAST_DUE',
          effectiveAt: input.now,
          reason: input.reason ?? 'Payment failed for invoice ' + invoice.invoiceNumber + '.',
          metadata: { invoiceId: invoice.id, paymentId, provider: input.provider, graceEndsAt: graceEndsAt.toISOString() }
        }
      });
      subscriptionStatus = 'PAST_DUE';
    }
  }

  await writeAudit(tx, {
    workspaceId: invoice.workspaceId,
    actorType: 'SYSTEM',
    action: 'billing.payment_failed',
    entityType: 'INVOICE',
    entityId: invoice.id,
    afterData: {
      paymentId,
      provider: input.provider,
      reason: input.reason ?? null,
      subscriptionStatus,
      graceEndsAt: graceEndsAt ? graceEndsAt.toISOString() : null
    }
  });

  return { paymentId, subscriptionStatus, graceEndsAt };
}

// ---------------------------------------------------------------------------
// Checkout sessions
// ---------------------------------------------------------------------------

function checkoutReference(now: Date): string {
  const random = Math.random().toString(16).slice(2, 10).toUpperCase().padEnd(8, '0').slice(0, 8);
  return 'CHK-' + now.getUTCFullYear() + '-' + random;
}

export type CheckoutSessionView = {
  id: string;
  reference: string;
  provider: string;
  status: string;
  amount: string;
  currency: string;
  checkoutUrl: string | null;
  instructions: string | null;
  expiresAt: Date | null;
};

export async function createCheckoutSession(
  userId: string,
  workspaceId: string,
  input: { invoiceId: string; provider: string },
  options: { now?: Date } = {}
): Promise<CheckoutSessionView> {
  await requireWorkspaceAccess(userId, workspaceId, { permission: 'subscription.manage', mode: 'write' });
  const now = options.now ?? new Date();
  const provider = String(input.provider ?? '').trim().toLowerCase();
  if (!isPaymentProvider(provider)) {
    throw new ValidationError('Choose a supported payment gateway.', { provider: 'Unknown gateway.' });
  }
  const config = await getGatewayConfig(provider);
  if (!config || !config.enabled) {
    throw new ConflictError('This payment gateway is not enabled.', 'GATEWAY_DISABLED');
  }
  const created = await withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.invoice.findFirst({ where: { id: input.invoiceId, workspaceId } });
    if (!invoice) throw new NotFoundError('The invoice could not be found in this workspace.');
    if (!PAYABLE_INVOICE_STATUSES.includes(invoice.status) || toNumber(invoice.amountDue) <= 0) {
      throw new ConflictError('This invoice cannot be paid.', 'INVOICE_NOT_PAYABLE');
    }
    const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { countryCode: true, baseCurrency: true, billingEmail: true } });
    const account = await tx.billingAccount.findUnique({ where: { workspaceId } });
    const countryCode = account?.countryCode ?? workspace?.countryCode ?? null;
    if (!gatewaySupports(config, countryCode, invoice.currency)) {
      throw new ConflictError(
        'This gateway does not support ' + invoice.currency + ' billing in ' + (countryCode ?? 'this country') + '.',
        'GATEWAY_NOT_AVAILABLE'
      );
    }
    const reference = checkoutReference(now);
    const session = await tx.checkoutSession.create({
      data: {
        workspaceId,
        invoiceId: invoice.id,
        provider,
        reference,
        status: 'PENDING',
        amount: invoice.amountDue,
        currency: invoice.currency,
        expiresAt: new Date(now.getTime() + DAY_MS),
        createdBy: userId
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'billing.checkout_session_created',
      entityType: 'CHECKOUT_SESSION',
      entityId: session.id,
      afterData: { provider, reference, invoiceId: invoice.id, amount: toNumber(invoice.amountDue), currency: invoice.currency }
    });
    return {
      session,
      invoice,
      customerEmail: account?.billingEmail ?? workspace?.billingEmail ?? null
    };
  });

  try {
    const checkout = await createGatewayCheckout(provider as PaymentProvider, {
      reference: created.session.reference,
      amount: toNumber(created.session.amount).toFixed(2),
      currency: created.session.currency,
      invoiceNumber: created.invoice.invoiceNumber,
      workspaceId,
      invoiceId: created.invoice.id,
      customerEmail: created.customerEmail,
      customerName: null,
      appUrl: env.APP_URL,
      mode: config.mode,
      config: null
    });
    await getSystemPrisma().checkoutSession.update({
      where: { id: created.session.id },
      data: {
        checkoutUrl: checkout.checkoutUrl,
        providerRef: checkout.providerRef
      }
    });
    return {
      id: created.session.id,
      reference: created.session.reference,
      provider,
      status: 'PENDING',
      amount: toNumber(created.session.amount).toFixed(2),
      currency: created.session.currency,
      checkoutUrl: checkout.checkoutUrl,
      instructions: checkout.instructions,
      expiresAt: created.session.expiresAt
    };
  } catch (error) {
    await getSystemPrisma().checkoutSession.updateMany({
      where: { id: created.session.id, status: 'PENDING' },
      data: { status: 'FAILED' }
    });
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Webhook handling
// ---------------------------------------------------------------------------

export type WebhookOutcome = {
  httpStatus: number;
  body: Record<string, unknown>;
};

function webhookError(httpStatus: number, code: string, message: string): WebhookOutcome {
  return { httpStatus, body: { error: { code, message } } };
}

export async function handlePaymentWebhook(
  providerInput: string,
  rawBody: string,
  headers: Headers,
  options: { now?: Date } = {}
): Promise<WebhookOutcome> {
  const now = options.now ?? new Date();
  const provider = String(providerInput ?? '').trim().toLowerCase();
  if (!isPaymentProvider(provider)) {
    return webhookError(404, 'UNKNOWN_GATEWAY', 'Unknown payment gateway.');
  }
  if (provider === 'bank_transfer') {
    return webhookError(400, 'UNSUPPORTED_GATEWAY', 'Manual bank transfers are verified in the platform console.');
  }
  const config = await getGatewayConfig(provider);
  const mode: GatewayMode = config?.mode ?? 'SANDBOX';
  let event: PaymentEvent;
  try {
    event = await parsePaymentWebhook(provider as PaymentProvider, mode, rawBody, headers);
  } catch (error) {
    if (error instanceof AppError) return webhookError(error.httpStatus, error.code, error.message);
    console.error('Payment webhook could not be parsed', error);
    return webhookError(400, 'INVALID_WEBHOOK', 'The payment webhook could not be parsed.');
  }
  if (!event.eventId) {
    return webhookError(422, 'VALIDATION_ERROR', 'The payment webhook has no event id.');
  }
  let parsedPayload: Prisma.InputJsonValue;
  try {
    parsedPayload = JSON.parse(rawBody) as Prisma.InputJsonValue;
  } catch {
    parsedPayload = {};
  }

  const system = getSystemPrisma();
  let webhookId: string;
  try {
    const row = await system.webhookEvent.create({
      data: {
        provider,
        eventId: event.eventId.slice(0, 200),
        eventType: event.rawType ? event.rawType.slice(0, 80) : null,
        status: 'RECEIVED',
        payload: parsedPayload
      }
    });
    webhookId = row.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { httpStatus: 200, body: { received: true, duplicate: true } };
    }
    throw error;
  }

  try {
    const outcome = await withSystemTransaction(async (tx) => {
      const markEvent = async (status: 'PROCESSED' | 'IGNORED' | 'FAILED', errorMessage?: string) => {
        await tx.webhookEvent.update({
          where: { id: webhookId },
          data: { status, error: errorMessage ?? null, processedAt: new Date() }
        });
      };

      if (event.type === 'IGNORED' || !event.reference) {
        await markEvent('IGNORED');
        return { httpStatus: 200, body: { received: true, status: 'IGNORED' } };
      }
      const session = await tx.checkoutSession.findUnique({ where: { reference: event.reference } });
      if (!session) {
        await markEvent('IGNORED');
        return { httpStatus: 200, body: { received: true, status: 'IGNORED', reason: 'Unknown checkout reference.' } };
      }
      if (session.provider !== provider) {
        await markEvent('FAILED', 'Provider mismatch for checkout session.');
        return webhookError(409, 'PROVIDER_MISMATCH', 'The webhook provider does not match the checkout session.');
      }

      if (event.type === 'PAYMENT_FAILED') {
        if (session.status === 'COMPLETED') {
          await markEvent('IGNORED');
          return { httpStatus: 200, body: { received: true, status: 'IGNORED', reason: 'Session already completed.' } };
        }
        await tx.checkoutSession.update({
          where: { id: session.id },
          data: { status: 'FAILED', providerRef: event.providerPaymentId ?? session.providerRef }
        });
        const failed = await applyFailedPaymentInTx(tx, {
          workspaceId: session.workspaceId,
          invoiceId: session.invoiceId,
          provider,
          providerPaymentId: event.providerPaymentId ?? 'fail_' + event.eventId,
          reason: 'Payment failed at ' + provider + '.',
          now
        });
        await markEvent('PROCESSED');
        return {
          httpStatus: 200,
          body: { received: true, status: 'PROCESSED', payment: 'FAILED', subscriptionStatus: failed.subscriptionStatus }
        };
      }

      // PAYMENT_SUCCEEDED
      if (session.status === 'COMPLETED') {
        await markEvent('PROCESSED');
        return { httpStatus: 200, body: { received: true, status: 'IGNORED', reason: 'Session already completed.' } };
      }
      if (session.status === 'EXPIRED' || session.status === 'CANCELLED') {
        await markEvent('FAILED', 'Checkout session is closed.');
        return webhookError(409, 'SESSION_CLOSED', 'The checkout session is no longer payable.');
      }
      const expectedAmount = toNumber(session.amount);
      if (event.amount === null || Math.abs(Number(event.amount) - expectedAmount) > 0.00005) {
        await markEvent('FAILED', 'Amount mismatch.');
        return webhookError(422, 'AMOUNT_MISMATCH', 'The payment amount does not match the checkout session.');
      }
      if (event.currency && event.currency.toUpperCase() !== session.currency.toUpperCase()) {
        await markEvent('FAILED', 'Currency mismatch.');
        return webhookError(422, 'CURRENCY_MISMATCH', 'The payment currency does not match the checkout session.');
      }
      const providerPaymentId = event.providerPaymentId ?? 'evt_' + event.eventId;
      const duplicatePayment = await tx.payment.findUnique({
        where: { provider_providerPaymentId: { provider, providerPaymentId } },
        select: { id: true }
      });
      if (duplicatePayment) {
        await markEvent('PROCESSED');
        return { httpStatus: 200, body: { received: true, duplicate: true, status: 'IGNORED' } };
      }
      const settled = await applyInvoicePaymentInTx(tx, {
        workspaceId: session.workspaceId,
        invoiceId: session.invoiceId,
        amount: expectedAmount,
        currency: session.currency,
        provider,
        providerPaymentId,
        paidAt: event.paidAt ?? now,
        metadata: { checkoutSessionId: session.id, reference: session.reference, webhookEventId: event.eventId }
      });
      await tx.checkoutSession.update({
        where: { id: session.id },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          providerRef: providerPaymentId
        }
      });
      await tx.checkoutSession.updateMany({
        where: { workspaceId: session.workspaceId, invoiceId: session.invoiceId, status: 'PENDING', id: { not: session.id } },
        data: { status: 'CANCELLED' }
      });
      await markEvent('PROCESSED');
      return {
        httpStatus: 200,
        body: {
          received: true,
          status: 'PROCESSED',
          invoiceStatus: settled.invoiceStatus,
          fullyPaid: settled.fullyPaid,
          subscriptionStatus: settled.subscriptionStatus
        }
      };
    });
    return outcome;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Payment webhook processing failed';
    await system.webhookEvent.update({ where: { id: webhookId }, data: { status: 'FAILED', error: message.slice(0, 2000), processedAt: new Date() } }).catch(() => undefined);
    if (error instanceof AppError) return webhookError(error.httpStatus, error.code, error.message);
    console.error('Payment webhook processing failed', error);
    return webhookError(500, 'WEBHOOK_FAILED', 'The payment webhook could not be processed.');
  }
}

// ---------------------------------------------------------------------------
// Sandbox checkout simulator
// ---------------------------------------------------------------------------

export async function simulateSandboxCheckout(
  reference: string,
  outcome: 'success' | 'failure',
  options: { now?: Date } = {}
): Promise<{ httpStatus: number; body: Record<string, unknown>; workspaceId: string | null; outcome: 'success' | 'failure' }> {
  const system = getSystemPrisma();
  const session = await system.checkoutSession.findUnique({ where: { reference } });
  if (!session) {
    return { httpStatus: 404, body: { error: { code: 'NOT_FOUND', message: 'Checkout session not found.' } }, workspaceId: null, outcome };
  }
  const config = await getGatewayConfig(session.provider);
  if (!config || config.mode !== 'SANDBOX') {
    return { httpStatus: 403, body: { error: { code: 'SANDBOX_DISABLED', message: 'The sandbox simulator is only available in sandbox mode.' } }, workspaceId: session.workspaceId, outcome };
  }
  if (session.status !== 'PENDING') {
    return {
      httpStatus: 200,
      body: { status: 'IGNORED', reason: 'Checkout session is not pending.', sessionStatus: session.status },
      workspaceId: session.workspaceId,
      outcome
    };
  }
  const now = options.now ?? new Date();
  const eventId = 'sbx_' + Math.random().toString(36).slice(2, 12) + '_' + now.getTime();
  const payload = {
    eventId,
    type: outcome === 'success' ? 'payment.succeeded' : 'payment.failed',
    reference: session.reference,
    providerPaymentId: 'sbx_pay_' + eventId,
    amount: toNumber(session.amount).toFixed(2),
    currency: session.currency,
    paidAt: now.toISOString()
  };
  const signed = signGatewayWebhook(session.provider, payload);
  const result = await handlePaymentWebhook(session.provider, signed.rawBody, new Headers(signed.headers), { now });
  return { httpStatus: result.httpStatus, body: result.body, workspaceId: session.workspaceId, outcome };
}

// ---------------------------------------------------------------------------
// Manual bank transfers
// ---------------------------------------------------------------------------

export type ManualTransferView = {
  id: string;
  workspaceId: string;
  invoiceId: string;
  amount: string;
  currency: string;
  reference: string;
  bankReference: string | null;
  senderName: string | null;
  paidAt: Date | null;
  proofNote: string | null;
  status: string;
  decisionNote: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
  invoiceNumber?: string;
  workspaceName?: string;
};

export async function listWorkspaceManualTransfers(userId: string, workspaceId: string): Promise<ManualTransferView[]> {
  await requireWorkspaceAccess(userId, workspaceId, { permission: 'subscription.read', mode: 'read' });
  return withTenant(workspaceId, userId, async (tx) => {
    const rows = await tx.manualTransfer.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 25 });
    return rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      invoiceId: row.invoiceId,
      amount: row.amount.toString(),
      currency: row.currency,
      reference: row.reference,
      bankReference: row.bankReference,
      senderName: row.senderName,
      paidAt: row.paidAt,
      proofNote: row.proofNote,
      status: row.status,
      decisionNote: row.decisionNote,
      verifiedAt: row.verifiedAt,
      createdAt: row.createdAt
    }));
  });
}

export async function listWorkspacePayments(userId: string, workspaceId: string): Promise<Array<{
  id: string;
  invoiceId: string;
  provider: string;
  status: string;
  amount: string;
  currency: string;
  paidAt: Date | null;
  createdAt: Date;
}>> {
  await requireWorkspaceAccess(userId, workspaceId, { permission: 'subscription.read', mode: 'read' });
  return withTenant(workspaceId, userId, async (tx) => {
    const rows = await tx.payment.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 25 });
    return rows.map((row) => ({
      id: row.id,
      invoiceId: row.invoiceId,
      provider: row.provider,
      status: row.status,
      amount: row.amount.toString(),
      currency: row.currency,
      paidAt: row.paidAt,
      createdAt: row.createdAt
    }));
  });
}

export async function submitManualTransfer(
  userId: string,
  workspaceId: string,
  input: {
    invoiceId: string;
    reference: string;
    bankReference?: string | null;
    senderName?: string | null;
    paidAt?: string | null;
    proofNote?: string | null;
  }
): Promise<{ id: string; reference: string; amount: string; currency: string; status: string }> {
  await requireWorkspaceAccess(userId, workspaceId, { permission: 'subscription.manage', mode: 'write' });
  const reference = String(input.reference ?? '').trim();
  if (reference.length < 3 || reference.length > 120) {
    throw new ValidationError('Enter the bank transfer reference.', { reference: 'Reference must be between 3 and 120 characters.' });
  }
  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.invoice.findFirst({ where: { id: input.invoiceId, workspaceId } });
    if (!invoice) throw new NotFoundError('The invoice could not be found in this workspace.');
    if (!PAYABLE_INVOICE_STATUSES.includes(invoice.status) || toNumber(invoice.amountDue) <= 0) {
      throw new ConflictError('This invoice cannot receive a manual transfer.', 'INVOICE_NOT_PAYABLE');
    }
    const transfer = await tx.manualTransfer.create({
      data: {
        workspaceId,
        invoiceId: invoice.id,
        amount: invoice.amountDue,
        currency: invoice.currency,
        reference,
        bankReference: input.bankReference ? String(input.bankReference).trim().slice(0, 200) : null,
        senderName: input.senderName ? String(input.senderName).trim().slice(0, 200) : null,
        paidAt: dateOnly(input.paidAt),
        proofNote: input.proofNote ? String(input.proofNote).trim().slice(0, 2000) : null,
        status: 'PENDING',
        submittedBy: userId
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'billing.manual_transfer_submitted',
      entityType: 'MANUAL_TRANSFER',
      entityId: transfer.id,
      afterData: { invoiceId: invoice.id, reference, amount: transfer.amount.toString(), currency: transfer.currency }
    });
    return {
      id: transfer.id,
      reference: transfer.reference,
      amount: transfer.amount.toString(),
      currency: transfer.currency,
      status: transfer.status
    };
  });
}

export async function listManualTransfersForPlatform(): Promise<ManualTransferView[]> {
  const system = getSystemPrisma();
  const rows = await system.manualTransfer.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 100 });
  const invoiceIds = Array.from(new Set(rows.map((row) => row.invoiceId)));
  const workspaceIds = Array.from(new Set(rows.map((row) => row.workspaceId)));
  const [invoices, workspaces] = await Promise.all([
    system.invoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, invoiceNumber: true } }),
    system.workspace.findMany({ where: { id: { in: workspaceIds } }, select: { id: true, name: true } })
  ]);
  const invoiceMap = new Map(invoices.map((row) => [row.id, row.invoiceNumber]));
  const workspaceMap = new Map(workspaces.map((row) => [row.id, row.name]));
  return rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspaceId,
    invoiceId: row.invoiceId,
    amount: row.amount.toString(),
    currency: row.currency,
    reference: row.reference,
    bankReference: row.bankReference,
    senderName: row.senderName,
    paidAt: row.paidAt,
    proofNote: row.proofNote,
    status: row.status,
    decisionNote: row.decisionNote,
    verifiedAt: row.verifiedAt,
    createdAt: row.createdAt,
    invoiceNumber: invoiceMap.get(row.invoiceId),
    workspaceName: workspaceMap.get(row.workspaceId)
  }));
}

export async function verifyManualTransfer(
  actorUserId: string,
  transferId: string,
  decision: 'VERIFIED' | 'REJECTED',
  note?: string | null,
  options: { now?: Date } = {}
): Promise<{ id: string; status: string; invoiceStatus: string | null; subscriptionStatus: string | null }> {
  await requirePlatformAdmin(actorUserId);
  const now = options.now ?? new Date();
  if (decision !== 'VERIFIED' && decision !== 'REJECTED') {
    throw new ValidationError('Choose VERIFIED or REJECTED.', { decision: 'Invalid decision.' });
  }
  const system = getSystemPrisma();
  return withSystemTransaction(async (tx) => {
    const transfer = await tx.manualTransfer.findUnique({ where: { id: transferId } });
    if (!transfer) throw new NotFoundError('The manual transfer could not be found.');
    if (transfer.status !== 'PENDING') {
      throw new ConflictError('This manual transfer has already been decided.', 'TRANSFER_ALREADY_DECIDED');
    }
    const decisionNote = note ? note.trim().slice(0, 2000) : null;
    if (decision === 'REJECTED') {
      await tx.manualTransfer.update({
        where: { id: transfer.id },
        data: { status: 'REJECTED', verifiedBy: actorUserId, verifiedAt: now, decisionNote }
      });
      await tx.auditLog.create({
        data: {
          workspaceId: transfer.workspaceId,
          actorUserId,
          actorType: 'PLATFORM_ADMIN',
          action: 'billing.manual_transfer_rejected',
          entityType: 'MANUAL_TRANSFER',
          entityId: transfer.id,
          afterData: { decision: 'REJECTED', decisionNote }
        }
      });
      return { id: transfer.id, status: 'REJECTED', invoiceStatus: null, subscriptionStatus: null };
    }
    const settled = await applyInvoicePaymentInTx(tx, {
      workspaceId: transfer.workspaceId,
      invoiceId: transfer.invoiceId,
      amount: toNumber(transfer.amount),
      currency: transfer.currency,
      provider: 'bank_transfer',
      providerPaymentId: 'manual_' + transfer.id,
      paidAt: transfer.paidAt ?? now,
      metadata: { manualTransferId: transfer.id, reference: transfer.reference }
    });
    await tx.manualTransfer.update({
      where: { id: transfer.id },
      data: {
        status: 'VERIFIED',
        verifiedBy: actorUserId,
        verifiedAt: now,
        decisionNote,
        paymentId: settled.paymentId
      }
    });
    await tx.auditLog.create({
      data: {
        workspaceId: transfer.workspaceId,
        actorUserId,
        actorType: 'PLATFORM_ADMIN',
        action: 'billing.manual_transfer_verified',
        entityType: 'MANUAL_TRANSFER',
        entityId: transfer.id,
        afterData: {
          decision: 'VERIFIED',
          decisionNote,
          paymentId: settled.paymentId,
          invoiceId: transfer.invoiceId,
          amount: transfer.amount.toString(),
          currency: transfer.currency
        }
      }
    });
    return {
      id: transfer.id,
      status: 'VERIFIED',
      invoiceStatus: settled.invoiceStatus,
      subscriptionStatus: settled.subscriptionStatus
    };
  });
}

// ---------------------------------------------------------------------------
// Invoice generation, renewals, dunning and plan changes
// ---------------------------------------------------------------------------

async function nextInvoiceNumber(tx: Prisma.TransactionClient, now: Date): Promise<string> {
  const prefix = 'INV-' + now.getUTCFullYear() + '-';
  const rows = await tx.invoice.findMany({
    where: { invoiceNumber: { startsWith: prefix } },
    select: { invoiceNumber: true }
  });
  let max = 0;
  for (const row of rows) {
    const value = Number(row.invoiceNumber.slice(prefix.length));
    if (Number.isFinite(value) && value > max) max = value;
  }
  return prefix + String(max + 1).padStart(4, '0');
}

export type GeneratedInvoice = {
  invoiceId: string;
  invoiceNumber: string;
  amount: string;
  currency: string;
  created: boolean;
};

export async function generateSubscriptionInvoiceForTx(
  tx: Prisma.TransactionClient,
  params: {
    workspaceId: string;
    subscriptionId: string;
    periodStart: Date;
    periodEnd: Date;
    now: Date;
    reason: 'RENEWAL' | 'INITIAL' | 'MANUAL';
  }
): Promise<GeneratedInvoice> {
  const { workspaceId, subscriptionId, periodStart, periodEnd, now, reason } = params;
  const subscription = await tx.subscription.findFirst({
    where: { id: subscriptionId, workspaceId },
    include: {
      planVersion: { include: { plan: true, prices: true } },
      currentPlanPrice: true
    }
  });
  if (!subscription) throw new NotFoundError('The subscription could not be found.');
  const existing = await tx.invoice.findFirst({
    where: {
      workspaceId,
      subscriptionId,
      periodStart,
      status: { not: 'VOID' }
    },
    select: { id: true, invoiceNumber: true, total: true, currency: true }
  });
  if (existing) {
    return {
      invoiceId: existing.id,
      invoiceNumber: existing.invoiceNumber,
      amount: existing.total.toString(),
      currency: existing.currency,
      created: false
    };
  }
  const price =
    subscription.currentPlanPrice &&
    subscription.currentPlanPrice.billingInterval === subscription.billingInterval &&
    subscription.currentPlanPrice.currency === subscription.currency
      ? subscription.currentPlanPrice
      : subscription.planVersion.prices.find(
          (row) =>
            row.billingInterval === subscription.billingInterval &&
            row.currency === subscription.currency &&
            row.isActive
        ) ?? null;
  if (!price) {
    throw new ConflictError(
      'No active price is configured for ' + subscription.planVersion.plan.name + ' (' + subscription.billingInterval + ' ' + subscription.currency + ').',
      'PLAN_PRICE_MISSING'
    );
  }
  const seats = subscription.planVersion.plan.audience === 'COMPANY' ? subscription.seatQuantity : 1;
  const unitAmount = toNumber(price.amount);
  const total = round2(unitAmount * seats);
  const invoiceNumber = await nextInvoiceNumber(tx, now);
  const dueAt = new Date(periodStart.getTime());
  const invoice = await tx.invoice.create({
    data: {
      workspaceId,
      subscriptionId: subscription.id,
      invoiceNumber,
      status: 'OPEN',
      currency: subscription.currency,
      subtotal: new Prisma.Decimal(total),
      discountTotal: new Prisma.Decimal(0),
      taxTotal: new Prisma.Decimal(0),
      total: new Prisma.Decimal(total),
      amountPaid: new Prisma.Decimal(0),
      amountDue: new Prisma.Decimal(total),
      issuedAt: now,
      dueAt,
      periodStart,
      periodEnd,
      billingSnapshot: {
        planCode: subscription.planVersion.plan.code,
        planName: subscription.planVersion.plan.name,
        planVersionId: subscription.planVersionId,
        billingInterval: subscription.billingInterval,
        seatQuantity: seats,
        unitAmount,
        currency: subscription.currency,
        reason
      } as Prisma.InputJsonValue,
      lines: {
        create: [
          {
            workspaceId,
            description:
              subscription.planVersion.plan.name + ' — ' + (subscription.billingInterval === 'YEARLY' ? 'yearly' : 'monthly') +
              ' × ' + seats + ' seat' + (seats === 1 ? '' : 's'),
            quantity: new Prisma.Decimal(seats),
            unitAmount: new Prisma.Decimal(unitAmount),
            amount: new Prisma.Decimal(total),
            metadata: { planVersionId: subscription.planVersionId, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString() }
          }
        ]
      }
    }
  });
  await tx.subscriptionEvent.create({
    data: {
      subscriptionId: subscription.id,
      workspaceId,
      eventType: reason === 'RENEWAL' ? 'RENEWAL_INVOICED' : 'INVOICE_ISSUED',
      toStatus: subscription.status,
      effectiveAt: now,
      reason: 'Invoice ' + invoice.invoiceNumber + ' issued for ' + total.toFixed(2) + ' ' + subscription.currency + '.',
      metadata: { invoiceId: invoice.id, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), reason }
    }
  });
  await writeAudit(tx, {
    workspaceId,
    actorType: 'SYSTEM',
    action: 'billing.invoice_generated',
    entityType: 'INVOICE',
    entityId: invoice.id,
    afterData: { invoiceNumber, total, currency: subscription.currency, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), reason }
  });
  return { invoiceId: invoice.id, invoiceNumber, amount: total.toFixed(2), currency: subscription.currency, created: true };
}

export type BillingJobResult = {
  downgradesApplied: number;
  renewalsCreated: number;
  overdueMarked: number;
  graceExpired: number;
  trialsExpired: number;
  cancellationsExpired: number;
  invoices: GeneratedInvoice[];
};

export async function runBillingJob(
  options: { now?: Date; workspaceId?: string } = {}
): Promise<BillingJobResult> {
  const system = getSystemPrisma();
  const now = options.now ?? new Date();
  const result: BillingJobResult = {
    downgradesApplied: 0,
    renewalsCreated: 0,
    overdueMarked: 0,
    graceExpired: 0,
    trialsExpired: 0,
    cancellationsExpired: 0,
    invoices: []
  };
  const subscriptions = await system.subscription.findMany({
    where: { ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}) },
    orderBy: { createdAt: 'asc' },
    include: { planVersion: { include: { plan: true, prices: true } } }
  });

  for (const subscription of subscriptions) {
    const graceDays = await planFeatureNumber(subscription.planVersionId, 'billing.grace.days', DEFAULT_GRACE_DAYS);
    const renewalLeadDays = await planFeatureNumber(subscription.planVersionId, 'billing.renewal_lead_days', DEFAULT_RENEWAL_LEAD_DAYS);
    const address = await billingAddressForWorkspace(subscription.workspaceId);

    // 1. Apply a scheduled downgrade when the paid period has ended.
    if (subscription.scheduledPlanVersionId && subscription.currentPeriodEnd && subscription.currentPeriodEnd.getTime() <= now.getTime()) {
      const scheduled = subscription.scheduledPlanVersionId;
      const applied = await withSystemTransaction(async (tx) => {
        const current = await tx.subscription.findUnique({ where: { id: subscription.id } });
        if (!current || current.scheduledPlanVersionId !== scheduled) return null;
        const target = await tx.planVersion.findUnique({
          where: { id: scheduled },
          include: { plan: true, prices: true }
        });
        if (!target || target.status !== 'PUBLISHED') {
          await tx.subscription.update({ where: { id: current.id }, data: { scheduledPlanVersionId: null } });
          return null;
        }
        const price = target.prices.find(
          (row) => row.billingInterval === current.billingInterval && row.currency === current.currency && row.isActive
        );
        if (!price) return null;
        await tx.subscription.update({
          where: { id: current.id },
          data: {
            planVersionId: target.id,
            currentPlanPriceId: price.id,
            seatQuantity: Math.min(Math.max(current.seatQuantity, target.minSeats), target.maxSeats ?? current.seatQuantity),
            scheduledPlanVersionId: null
          }
        });
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: current.id,
            workspaceId: current.workspaceId,
            eventType: 'SUBSCRIPTION_DOWNGRADE_APPLIED',
            toStatus: current.status,
            effectiveAt: now,
            reason: 'Scheduled downgrade to ' + target.plan.name + ' applied at period end.',
            metadata: { fromPlanVersionId: current.planVersionId, toPlanVersionId: target.id }
          }
        });
        await writeAudit(tx, {
          workspaceId: current.workspaceId,
          actorType: 'SYSTEM',
          action: 'billing.downgrade_applied',
          entityType: 'SUBSCRIPTION',
          entityId: current.id,
          afterData: { planVersionId: target.id, planCode: target.plan.code }
        });
        return target.id;
      });
      if (applied) result.downgradesApplied += 1;
      if (!applied) continue;
    }
    // Reload after a possible downgrade so renewal uses the new plan.
    const fresh = await system.subscription.findUnique({
      where: { id: subscription.id },
      include: { planVersion: { include: { plan: true, prices: true } } }
    });
    if (!fresh) continue;

    // 2. Renewal invoices for active subscriptions approaching period end.
    if (fresh.status === 'ACTIVE' && fresh.currentPeriodEnd) {
      const leadMs = renewalLeadDays * DAY_MS;
      if (fresh.currentPeriodEnd.getTime() <= now.getTime() + leadMs) {
        const periodStart = fresh.currentPeriodEnd;
        const periodEnd = addInterval(periodStart, fresh.billingInterval);
        try {
          const generated = await withSystemTransaction((tx) =>
            generateSubscriptionInvoiceForTx(tx, {
              workspaceId: fresh.workspaceId,
              subscriptionId: fresh.id,
              periodStart,
              periodEnd,
              now,
              reason: 'RENEWAL'
            })
          );
          if (generated.created) {
            result.renewalsCreated += 1;
            result.invoices.push(generated);
            await queueBillingMail({
              workspaceId: fresh.workspaceId,
              to: address.email,
              subject: 'GMMS renewal invoice ' + generated.invoiceNumber,
              text:
                'Your GMMS subscription renews soon.\n\nInvoice ' + generated.invoiceNumber + ' for ' + generated.amount + ' ' +
                generated.currency + ' is now due for the period starting ' + periodStart.toISOString().slice(0, 10) + '.\n\n' +
                'Open billing in GMMS: ' + env.APP_URL + '/app/' + fresh.workspaceId + '/billing\n',
              category: 'BILLING_RENEWAL_INVOICE'
            });
          }
        } catch (error) {
          console.error('Renewal invoice generation failed', error);
        }
      }
    }

    // 3. Overdue invoices move an active/trialing subscription into grace.
    if (fresh.status === 'ACTIVE' || fresh.status === 'TRIALING') {
      const overdue = await system.invoice.findFirst({
        where: {
          workspaceId: fresh.workspaceId,
          subscriptionId: fresh.id,
          status: { in: ['OPEN', 'PARTIALLY_PAID'] },
          amountDue: { gt: new Prisma.Decimal(0) },
          dueAt: { lt: now }
        },
        orderBy: { dueAt: 'asc' },
        select: { id: true, invoiceNumber: true }
      });
      if (overdue) {
        const graceEndsAt = new Date(now.getTime() + graceDays * DAY_MS);
        await withSystemTransaction(async (tx) => {
          await tx.subscription.update({ where: { id: fresh.id }, data: { status: 'PAST_DUE', graceEndsAt } });
          await tx.subscriptionEvent.create({
            data: {
              subscriptionId: fresh.id,
              workspaceId: fresh.workspaceId,
              eventType: 'PAYMENT_OVERDUE',
              fromStatus: fresh.status,
              toStatus: 'PAST_DUE',
              effectiveAt: now,
              reason: 'Invoice ' + overdue.invoiceNumber + ' is past due; grace period started.',
              metadata: { invoiceId: overdue.id, graceEndsAt: graceEndsAt.toISOString() }
            }
          });
          await writeAudit(tx, {
            workspaceId: fresh.workspaceId,
            actorType: 'SYSTEM',
            action: 'billing.subscription_past_due',
            entityType: 'SUBSCRIPTION',
            entityId: fresh.id,
            beforeData: { status: fresh.status },
            afterData: { status: 'PAST_DUE', invoiceId: overdue.id, graceEndsAt: graceEndsAt.toISOString() }
          });
        });
        result.overdueMarked += 1;
        await queueBillingMail({
          workspaceId: fresh.workspaceId,
          to: address.email,
          subject: 'GMMS payment overdue for invoice ' + overdue.invoiceNumber,
          text:
            'Invoice ' + overdue.invoiceNumber + ' is past due. Your workspace enters a grace period until ' +
            graceEndsAt.toISOString().slice(0, 10) + '; pay the invoice to keep full access.\n\n' +
            'Open billing in GMMS: ' + env.APP_URL + '/app/' + fresh.workspaceId + '/billing\n',
          category: 'BILLING_PAYMENT_OVERDUE'
        });
      }
    }

    // 4. Grace/period expiry stops writes without deleting any data.
    if (fresh.status === 'PAST_DUE' || fresh.status === 'GRACE') {
      if (fresh.graceEndsAt && fresh.graceEndsAt.getTime() <= now.getTime()) {
        await withSystemTransaction(async (tx) => {
          await tx.subscription.update({ where: { id: fresh.id }, data: { status: 'EXPIRED' } });
          await tx.subscriptionEvent.create({
            data: {
              subscriptionId: fresh.id,
              workspaceId: fresh.workspaceId,
              eventType: 'SUBSCRIPTION_EXPIRED',
              fromStatus: fresh.status,
              toStatus: 'EXPIRED',
              effectiveAt: now,
              reason: 'Grace period ended without payment; workspace is now read-only.'
            }
          });
          await writeAudit(tx, {
            workspaceId: fresh.workspaceId,
            actorType: 'SYSTEM',
            action: 'billing.subscription_expired',
            entityType: 'SUBSCRIPTION',
            entityId: fresh.id,
            beforeData: { status: fresh.status },
            afterData: { status: 'EXPIRED', graceEndsAt: fresh.graceEndsAt?.toISOString() ?? null }
          });
        });
        result.graceExpired += 1;
        await queueBillingMail({
          workspaceId: fresh.workspaceId,
          to: address.email,
          subject: 'GMMS subscription expired',
          text:
            'The grace period ended without payment, so the workspace is now read-only. Your data has not been deleted; paying an open invoice restores access.\n\n' +
            'Open billing in GMMS: ' + env.APP_URL + '/app/' + fresh.workspaceId + '/billing\n',
          category: 'BILLING_SUBSCRIPTION_EXPIRED'
        });
      }
    } else if (fresh.status === 'TRIALING' && fresh.trialEnd && fresh.trialEnd.getTime() <= now.getTime()) {
      await withSystemTransaction(async (tx) => {
        await tx.subscription.update({ where: { id: fresh.id }, data: { status: 'EXPIRED' } });
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: fresh.id,
            workspaceId: fresh.workspaceId,
            eventType: 'TRIAL_ENDED',
            fromStatus: 'TRIALING',
            toStatus: 'EXPIRED',
            effectiveAt: now,
            reason: 'Trial ended without a paid subscription; workspace is now read-only.'
          }
        });
        await writeAudit(tx, {
          workspaceId: fresh.workspaceId,
          actorType: 'SYSTEM',
          action: 'billing.trial_expired',
          entityType: 'SUBSCRIPTION',
          entityId: fresh.id,
          afterData: { status: 'EXPIRED' }
        });
      });
      result.trialsExpired += 1;
    } else if (
      fresh.status === 'ACTIVE' &&
      fresh.cancelAtPeriodEnd &&
      fresh.currentPeriodEnd &&
      fresh.currentPeriodEnd.getTime() <= now.getTime()
    ) {
      await withSystemTransaction(async (tx) => {
        await tx.subscription.update({ where: { id: fresh.id }, data: { status: 'EXPIRED' } });
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: fresh.id,
            workspaceId: fresh.workspaceId,
            eventType: 'SUBSCRIPTION_CANCELLED_AT_PERIOD_END',
            fromStatus: 'ACTIVE',
            toStatus: 'EXPIRED',
            effectiveAt: now,
            reason: 'Subscription cancelled at period end.'
          }
        });
        await writeAudit(tx, {
          workspaceId: fresh.workspaceId,
          actorType: 'SYSTEM',
          action: 'billing.subscription_expired',
          entityType: 'SUBSCRIPTION',
          entityId: fresh.id,
          afterData: { status: 'EXPIRED', reason: 'CANCELLED_AT_PERIOD_END' }
        });
      });
      result.cancellationsExpired += 1;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Plan changes (upgrade now, downgrade scheduled at period end)
// ---------------------------------------------------------------------------

export type PlanChangeResult = {
  changed: boolean;
  scheduling: 'IMMEDIATE' | 'SCHEDULED';
  planVersionId: string;
  planName: string;
};

export async function changeSubscriptionPlan(
  userId: string,
  workspaceId: string,
  input: { planVersionId: string; billingInterval?: BillingInterval }
): Promise<PlanChangeResult> {
  const access = await requireWorkspaceAccess(userId, workspaceId, { permission: 'subscription.manage', mode: 'write' });
  if (access.workspace.type === 'PERSONAL') {
    throw new PermissionError('Plan changes are managed from a company workspace.');
  }
  return withTenant(workspaceId, userId, async (tx) => {
    const subscription = await tx.subscription.findFirst({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: { planVersion: { include: { plan: true, prices: true } }, currentPlanPrice: true }
    });
    if (!subscription) throw new NotFoundError('The workspace subscription could not be found.');
    const target = await tx.planVersion.findUnique({
      where: { id: input.planVersionId },
      include: { plan: true, prices: true }
    });
    if (!target || target.status !== 'PUBLISHED' || !target.plan.isActive) {
      throw new NotFoundError('The target plan version could not be found.');
    }
    if (target.plan.audience !== 'COMPANY') {
      throw new ConflictError('This plan is not available for company workspaces.', 'PLAN_AUDIENCE_MISMATCH');
    }
    const interval: BillingInterval = input.billingInterval ?? subscription.billingInterval;
    const targetPrice = target.prices.find(
      (row) => row.billingInterval === interval && row.currency === subscription.currency && row.isActive
    );
    if (!targetPrice) {
      throw new ConflictError(
        'The target plan has no active ' + interval + ' ' + subscription.currency + ' price.',
        'PLAN_PRICE_MISSING'
      );
    }
    const seats = subscription.seatQuantity;
    if (seats < target.minSeats || (target.maxSeats !== null && seats > target.maxSeats)) {
      throw new ConflictError(
        'Your seat quantity (' + seats + ') is outside the target plan range (' + target.minSeats + '–' + (target.maxSeats === null ? 'unlimited' : target.maxSeats) + ').',
        'PLAN_SEAT_RANGE'
      );
    }
    if (target.id === subscription.planVersionId && interval === subscription.billingInterval) {
      return { changed: false, scheduling: 'IMMEDIATE', planVersionId: target.id, planName: target.plan.name };
    }
    const monthly = (amount: Prisma.Decimal | number, billingInterval: BillingInterval): number =>
      billingInterval === 'YEARLY' ? Number(amount.toString()) / 12 : Number(amount.toString());
    const currentMonthly =
      subscription.currentPlanPrice && subscription.currentPlanPrice.currency === subscription.currency
        ? monthly(subscription.currentPlanPrice.amount, subscription.currentPlanPrice.billingInterval)
        : 0;
    const targetMonthly = monthly(targetPrice.amount, interval);
    const periodEnded = !subscription.currentPeriodEnd || subscription.currentPeriodEnd.getTime() <= Date.now();
    const isUpgrade = targetMonthly >= currentMonthly;

    if (isUpgrade || periodEnded || subscription.status === 'TRIALING') {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          planVersionId: target.id,
          currentPlanPriceId: targetPrice.id,
          billingInterval: interval,
          scheduledPlanVersionId: null
        }
      });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          workspaceId,
          eventType: 'SUBSCRIPTION_UPGRADED',
          toStatus: subscription.status,
          effectiveAt: new Date(),
          reason: 'Plan changed from ' + subscription.planVersion.plan.name + ' to ' + target.plan.name + '.',
          metadata: {
            fromPlanVersionId: subscription.planVersionId,
            toPlanVersionId: target.id,
            fromInterval: subscription.billingInterval,
            toInterval: interval,
            monthlyAmount: targetMonthly
          }
        }
      });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'subscription.plan_changed',
        entityType: 'SUBSCRIPTION',
        entityId: subscription.id,
        beforeData: { planVersionId: subscription.planVersionId, billingInterval: subscription.billingInterval },
        afterData: { planVersionId: target.id, billingInterval: interval, scheduling: 'IMMEDIATE' }
      });
      return { changed: true, scheduling: 'IMMEDIATE', planVersionId: target.id, planName: target.plan.name };
    }

    await tx.subscription.update({
      where: { id: subscription.id },
      data: { scheduledPlanVersionId: target.id }
    });
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        workspaceId,
        eventType: 'SUBSCRIPTION_DOWNGRADE_SCHEDULED',
        toStatus: subscription.status,
        effectiveAt: subscription.currentPeriodEnd ?? new Date(),
        reason: 'Downgrade to ' + target.plan.name + ' scheduled for the end of the current period.',
        metadata: { fromPlanVersionId: subscription.planVersionId, toPlanVersionId: target.id }
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'subscription.plan_change_scheduled',
      entityType: 'SUBSCRIPTION',
      entityId: subscription.id,
      beforeData: { planVersionId: subscription.planVersionId, scheduledPlanVersionId: subscription.scheduledPlanVersionId },
      afterData: { scheduledPlanVersionId: target.id, effectiveAt: subscription.currentPeriodEnd?.toISOString() ?? null }
    });
    return { changed: true, scheduling: 'SCHEDULED', planVersionId: target.id, planName: target.plan.name };
  });
}

// ---------------------------------------------------------------------------
// Plan catalogue for the billing screen
// ---------------------------------------------------------------------------

export type PlanChangeOption = {
  planVersionId: string;
  planName: string;
  planCode: string;
  description: string | null;
  versionNo: number;
  minSeats: number;
  maxSeats: number | null;
  monthlyAmount: string | null;
  yearlyAmount: string | null;
  currency: string;
  monthlyNormalised: number | null;
  isCurrent: boolean;
  effect: 'CURRENT' | 'UPGRADE' | 'DOWNGRADE';
};

export type PlanChangeOptions = {
  currentPlanVersionId: string | null;
  currentMonthlyNormalised: number;
  currency: string;
  options: PlanChangeOption[];
};

/**
 * Read model for the plan-change form. Prices come from plan versions exactly
 * as stored; the UI never hardcodes an amount or a plan list. Seat-range
 * mismatch is reported as a blocker rather than silently disabled, so an
 * operator can see why a plan is unavailable.
 */
export async function getPlanChangeOptions(userId: string, workspaceId: string): Promise<PlanChangeOptions> {
  const access = await requireWorkspaceAccess(userId, workspaceId, { permission: 'subscription.read', mode: 'read' });
  return withTenant(workspaceId, userId, async (tx) => {
    const subscription = await tx.subscription.findFirst({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: { planVersion: { include: { plan: true } }, currentPlanPrice: true }
    });
    if (!subscription) {
      return { currentPlanVersionId: null, currentMonthlyNormalised: 0, currency: access.workspace.baseCurrency, options: [] };
    }
    const monthly = (amount: Prisma.Decimal | number, interval: BillingInterval): number =>
      interval === 'YEARLY' ? Number(amount.toString()) / 12 : Number(amount.toString());
    const currentMonthly = subscription.currentPlanPrice
      ? monthly(subscription.currentPlanPrice.amount, subscription.currentPlanPrice.billingInterval)
      : 0;
    const versions = await tx.planVersion.findMany({
      where: { status: 'PUBLISHED', plan: { isActive: true, audience: 'COMPANY' } },
      include: { plan: true, prices: { where: { isActive: true, currency: subscription.currency } } },
      orderBy: [{ plan: { sortOrder: 'asc' } }, { versionNo: 'desc' }]
    });
    // Keep only the newest published version per plan code.
    const latestByPlan = new Map<string, (typeof versions)[number]>();
    for (const version of versions) {
      if (!latestByPlan.has(version.plan.code)) latestByPlan.set(version.plan.code, version);
    }
    const options: PlanChangeOption[] = Array.from(latestByPlan.values()).map((version) => {
      const monthPrice = version.prices.find((price) => price.billingInterval === 'MONTHLY');
      const yearPrice = version.prices.find((price) => price.billingInterval === 'YEARLY');
      const reference = monthPrice ?? yearPrice;
      const normalised = monthPrice
        ? monthly(monthPrice.amount, 'MONTHLY')
        : yearPrice
          ? monthly(yearPrice.amount, 'YEARLY')
          : null;
      const isCurrent = version.id === subscription.planVersionId;
      const effect: PlanChangeOption['effect'] = isCurrent
        ? 'CURRENT'
        : normalised !== null && normalised < currentMonthly
          ? 'DOWNGRADE'
          : 'UPGRADE';
      return {
        planVersionId: version.id,
        planName: version.plan.name,
        planCode: version.plan.code,
        description: version.plan.description,
        versionNo: version.versionNo,
        minSeats: version.minSeats,
        maxSeats: version.maxSeats,
        monthlyAmount: monthPrice ? monthPrice.amount.toString() : null,
        yearlyAmount: yearPrice ? yearPrice.amount.toString() : null,
        currency: reference ? reference.currency : subscription.currency,
        monthlyNormalised: normalised,
        isCurrent,
        effect
      };
    });
    options.sort((a, b) => (a.monthlyNormalised ?? 0) - (b.monthlyNormalised ?? 0));
    return {
      currentPlanVersionId: subscription.planVersionId,
      currentMonthlyNormalised: currentMonthly,
      currency: subscription.currency,
      options
    };
  });
}

export { PROVIDER_LABELS, PAYMENT_PROVIDERS };

/**
 * Issues a MANUAL invoice for the workspace's current period from the stored
 * plan price. Amounts and the billing snapshot always come from the database;
 * callers pass only the period and reason.
 */
export async function generateInvoiceForWorkspace(
  workspaceId: string,
  input: { reason?: 'INITIAL' | 'MANUAL' | 'RENEWAL'; periodDays?: number; now?: Date } = {}
): Promise<GeneratedInvoice> {
  const now = input.now ?? new Date();
  const system = getSystemPrisma();
  const subscription = await system.subscription.findFirst({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, currentPeriodStart: true, billingInterval: true }
  });
  if (!subscription) throw new NotFoundError('The subscription could not be found.');
  const periodDays = input.periodDays ?? (subscription.billingInterval === 'YEARLY' ? 365 : 30);
  const periodStart = subscription.currentPeriodStart ?? now;
  const periodEnd = new Date(periodStart.getTime() + periodDays * DAY_MS);
  return withSystemTransaction((tx) =>
    generateSubscriptionInvoiceForTx(tx, {
      workspaceId,
      subscriptionId: subscription.id,
      periodStart,
      periodEnd,
      now,
      reason: input.reason ?? 'MANUAL'
    })
  );
}

// Keep imports explicit for consumers that only need types.
export type { GatewayConfigLike, PaymentEvent };

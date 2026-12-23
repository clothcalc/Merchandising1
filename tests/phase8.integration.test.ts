import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { registerAccount, verifyEmail } from '../src/lib/auth/auth-service';
import { disconnectPrisma, getSystemPrisma } from '../src/lib/prisma';
import { seedAll } from '../prisma/seed-runtime';
import { createBuyer } from '../src/lib/crm/buyers';
import { createContact } from '../src/lib/crm/contacts';
import { enqueueMail } from '../src/lib/mail/outbox';
import { dispatchMailOutbox, requeueFailedMail, MAIL_RETRY_BASE_MINUTES } from '../src/lib/mail/dispatcher';
import type { MailProvider } from '../src/lib/mail/provider';
import {
  processInboundEmail,
  verifyInboundRequest,
  extractInboundWorkspaceId
} from '../src/lib/mail/inbound';
import { hmacSha256Hex } from '../src/lib/mail/signature';
import { signGatewayWebhook } from '../src/lib/billing/gateways';
import {
  createCheckoutSession,
  handlePaymentWebhook,
  simulateSandboxCheckout,
  submitManualTransfer,
  verifyManualTransfer,
  runBillingJob,
  listGatewayConfigs,
  updateGatewayConfig,
  generateInvoiceForWorkspace,
  listWorkspaceManualTransfers
} from '../src/lib/billing/service';

const PASSWORD = 'CorrectHorse!1';
const TIME_ZONE = 'Asia/Dhaka';
const PAYMENT_SECRET = 'phase8-payment-webhook-secret';
const INBOUND_SECRET = 'phase8-inbound-email-secret';
const BILLING_EMAIL = 'billing-desk@phase8.test';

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

async function registerVerified(input: { email: string; companyName?: string }) {
  const reg = await registerAccount({
    name: 'Billing Owner',
    email: input.email,
    password: PASSWORD,
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: input.companyName ?? 'Phase Eight Apparel',
    countryCode: 'BD',
    baseCurrency: 'USD',
    timezone: TIME_ZONE
  });
  await verifyEmail(reg.verificationToken);
  const ws = reg.companyWorkspaceId ?? reg.personalWorkspaceId;
  assert.ok(ws, 'Expected a workspace');
  return { userId: reg.userId, workspaceId: ws };
}

/**
 * Builds an ACTIVE monthly subscription with a real price, so invoices have a
 * non-zero total. Seed prices are all 0.0000 UAT fixtures, so the price and
 * the current price pointer are set explicitly here.
 */
async function readySubscription(workspaceId: string, options: { seats?: number; periodEnd?: Date; status?: 'ACTIVE' | 'TRIALING' } = {}) {
  const subscription = await getSystemPrisma().subscription.findFirst({ where: { workspaceId } });
  assert.ok(subscription, 'Expected a subscription for the workspace');
  const prices = await getSystemPrisma().planPrice.findMany({ where: { planVersionId: subscription.planVersionId } });
  const monthly = prices.find((price) => price.billingInterval === 'MONTHLY' && price.currency === 'USD');
  assert.ok(monthly, 'Expected a monthly USD plan price');
  await getSystemPrisma().planPrice.update({
    where: { id: monthly.id },
    data: { amount: new Prisma.Decimal('200.0000') }
  });
  const updated = await getSystemPrisma().subscription.update({
    where: { id: subscription.id },
    data: {
      currentPlanPriceId: monthly.id,
      currency: 'USD',
      billingInterval: 'MONTHLY',
      seatQuantity: options.seats ?? 2,
      status: options.status ?? 'ACTIVE',
      currentPeriodStart: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
      currentPeriodEnd: options.periodEnd ?? new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      autoRenew: true,
      cancelAtPeriodEnd: false
    }
  });
  // Provisioning creates a billing account whose email wins over the
  // workspace and owner addresses, so billing mail is asserted against it.
  await getSystemPrisma().workspace.update({
    where: { id: workspaceId },
    data: { billingEmail: BILLING_EMAIL }
  });
  await getSystemPrisma().billingAccount.update({
    where: { workspaceId },
    data: { billingEmail: BILLING_EMAIL }
  });
  return { subscription: updated, price: monthly };
}

async function readyInvoice(workspaceId: string, amount = 400) {
  const invoice = await generateInvoiceForWorkspace(workspaceId, { reason: 'MANUAL', periodDays: 30 });
  return invoice;
}

function failingProvider(failures: number): { provider: MailProvider; calls: () => number } {
  let count = 0;
  return {
    provider: {
      name: 'test-failing',
      async send() {
        count += 1;
        if (count <= failures) throw new Error('Simulated relay outage');
        return { providerMessageId: 'test-msg-' + count };
      }
    },
    calls: () => count
  };
}

// ---------------------------------------------------------------------------
// 1. Outgoing mail: success, retry backoff and terminal failure
// ---------------------------------------------------------------------------

test('Mail outbox dispatches, backs off on failure and stops after the attempt limit', async () => {
  const owner = await registerVerified({ email: 'mail-owner@phase8.test' });

  // Registration also queued a verification email. Drain it first so the
  // counts below describe only the messages this test enqueues.
  await dispatchMailOutbox({
    provider: { name: 'test-ok', async send() { return { providerMessageId: 'pre-msg' }; } },
    now: new Date()
  });

  await enqueueMail({
    to: 'buyer@phase8.test',
    subject: 'Order confirmation',
    text: 'Please confirm the order.',
    category: 'TEST_MAIL',
    workspaceId: owner.workspaceId
  });

  const queued = await getSystemPrisma().mailOutbox.findFirstOrThrow({ where: { toEmail: 'buyer@phase8.test' } });
  assert.equal(queued.status, 'QUEUED');
  assert.equal(queued.attempts, 0);
  // Reply-To is only set when INBOUND_EMAIL_DOMAIN is configured.
  assert.equal(queued.replyTo, null);

  const first = await dispatchMailOutbox({
    provider: { name: 'test-ok', async send() { return { providerMessageId: 'msg-1' }; } },
    category: 'TEST_MAIL'
  });
  assert.equal(first.sent, 1);
  assert.equal(first.failed, 0);
  const sent = await getSystemPrisma().mailOutbox.findUniqueOrThrow({ where: { id: queued.id } });
  assert.equal(sent.status, 'SENT');
  assert.equal(sent.attempts, 1);
  assert.equal(sent.provider, 'test-ok');
  assert.equal(sent.providerMessageId, 'msg-1');
  assert.ok(sent.sentAt);

  // A failing provider records the error and schedules a linear backoff.
  await enqueueMail({ to: 'retry@phase8.test', subject: 'Retry me', text: 'body', category: 'TEST_MAIL' });
  const now = new Date();
  const failing = failingProvider(1);
  const second = await dispatchMailOutbox({ provider: failing.provider, now });
  assert.equal(second.failed, 1);
  const retried = await getSystemPrisma().mailOutbox.findFirstOrThrow({ where: { toEmail: 'retry@phase8.test' } });
  assert.equal(retried.status, 'QUEUED');
  assert.equal(retried.attempts, 1);
  assert.match(retried.lastError ?? '', /Simulated relay outage/);
  assert.ok(retried.nextAttemptAt);
  const expectedDelay = MAIL_RETRY_BASE_MINUTES * 60_000;
  assert.equal(retried.nextAttemptAt!.getTime(), now.getTime() + expectedDelay);

  // Not due yet: nothing is picked up before the backoff elapses.
  const early = await dispatchMailOutbox({ provider: failingProvider(0).provider, now: new Date(now.getTime() + 60_000) });
  assert.equal(early.picked, 0);

  // Once due, the retry succeeds and clears the error.
  const late = await dispatchMailOutbox({
    provider: { name: 'test-ok', async send() { return { providerMessageId: 'msg-retry' }; } },
    now: new Date(now.getTime() + expectedDelay + 1000)
  });
  assert.equal(late.sent, 1);
  const recovered = await getSystemPrisma().mailOutbox.findUniqueOrThrow({ where: { id: retried.id } });
  assert.equal(recovered.status, 'SENT');
  assert.equal(recovered.attempts, 2);
  assert.equal(recovered.lastError, null);

  // Terminal failure after MAX_MAIL_ATTEMPTS, then manual requeue resets it.
  await enqueueMail({ to: 'dead@phase8.test', subject: 'Dead letter', text: 'body', category: 'TEST_MAIL' });
  let clock = new Date();
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await dispatchMailOutbox({ provider: failingProvider(1).provider, now: clock });
    clock = new Date(clock.getTime() + 24 * 60 * 60 * 1000);
  }
  const dead = await getSystemPrisma().mailOutbox.findFirstOrThrow({ where: { toEmail: 'dead@phase8.test' } });
  assert.equal(dead.status, 'FAILED');
  assert.equal(dead.attempts, 5);
  assert.equal(dead.nextAttemptAt, null);

  const requeued = await requeueFailedMail(new Date());
  assert.ok(requeued.requeued >= 1);
  const live = await getSystemPrisma().mailOutbox.findUniqueOrThrow({ where: { id: dead.id } });
  assert.equal(live.status, 'QUEUED');
  assert.equal(live.attempts, 0);
  assert.equal(live.lastError, null);
});

// ---------------------------------------------------------------------------
// 2. Inbound email association and signature rejection
// ---------------------------------------------------------------------------

test('Inbound email verifies its signature and associates replies to CRM records and orders', async () => {
  const owner = await registerVerified({ email: 'inbound-owner@phase8.test', companyName: 'Inbound Apparel' });
  const buyer = await createBuyer(owner.userId, owner.workspaceId, { code: 'BUY-500', name: 'Reply Buyer', paymentTerms: 'TT 30 days' });
  await createContact(owner.userId, owner.workspaceId, 'BUYER', buyer.id, {
    name: 'Replies Buyer',
    email: 'buyer-reply@phase8.test',
    isPrimary: true
  });

  const body = JSON.stringify({
    from: 'buyer-reply@phase8.test',
    to: ['reply+' + owner.workspaceId + '@inbound.phase8.test'],
    subject: 'Re: Order update',
    text: 'Confirmed, please proceed.',
    messageId: '<abc@phase8.test>'
  });
  const headers = new Headers({
    'content-type': 'application/json',
    'x-inbound-signature': 'sha256=' + hmacSha256Hex(INBOUND_SECRET, body)
  });

  assert.equal(extractInboundWorkspaceId(['reply+' + owner.workspaceId + '@x.test']), owner.workspaceId);
  assert.equal(verifyInboundRequest(body, headers, INBOUND_SECRET).ok, true);
  assert.equal(verifyInboundRequest(body, new Headers({ 'x-inbound-signature': 'sha256=deadbeef' }), INBOUND_SECRET).ok, false);

  const accepted = await processInboundEmail(body, headers, { secret: INBOUND_SECRET });
  assert.equal(accepted.httpStatus, 201);
  assert.equal(accepted.body.status, 'CREATED');
  const communicationId = String(accepted.body.communicationId);
  const communication = await getSystemPrisma().communication.findUniqueOrThrow({
    where: { id: communicationId },
    include: { links: true }
  });
  assert.equal(communication.direction, 'INBOUND');
  assert.equal(communication.type, 'EMAIL');
  assert.ok(communication.links.some((link) => link.targetType === 'BUYER' && link.targetId === buyer.id));

  const audit = await getSystemPrisma().auditLog.findFirst({
    where: { action: 'communication.inbound_email_recorded', entityId: communicationId }
  });
  assert.ok(audit, 'Expected an inbound email audit record');

  // A forged signature is refused before anything is written.
  const forged = await processInboundEmail(
    JSON.stringify({ from: 'buyer-reply@phase8.test', to: ['reply+' + owner.workspaceId + '@inbound.phase8.test'], subject: 'x', text: 'y' }),
    new Headers({ 'x-inbound-signature': 'sha256=bad' }),
    { secret: INBOUND_SECRET }
  );
  assert.equal(forged.httpStatus, 401);
  assert.equal(String((forged.body.error as { code: string }).code), 'INVALID_SIGNATURE');

  // Replies to another tenant's address never leak into this workspace.
  const other = await registerVerified({ email: 'inbound-other@phase8.test', companyName: 'Other Apparel' });
  const crossBody = JSON.stringify({
    from: 'buyer-reply@phase8.test',
    to: ['reply+' + other.workspaceId + '@inbound.phase8.test'],
    subject: 'Wrong tenant',
    text: 'Should not appear in the first workspace.'
  });
  const crossHeaders = new Headers({ 'x-inbound-signature': 'sha256=' + hmacSha256Hex(INBOUND_SECRET, crossBody) });
  const cross = await processInboundEmail(crossBody, crossHeaders, { secret: INBOUND_SECRET });
  assert.equal(cross.httpStatus, 202);
  const leaked = await getSystemPrisma().communication.count({ where: { workspaceId: owner.workspaceId, subject: 'Wrong tenant' } });
  assert.equal(leaked, 0);
});

// ---------------------------------------------------------------------------
// 3. Payment gateway checkout and webhooks
// ---------------------------------------------------------------------------

test('Sandbox checkout settles an invoice once and ignores replays and failed payments', async () => {
  const owner = await registerVerified({ email: 'pay-owner@phase8.test', companyName: 'Pay Apparel' });
  await readySubscription(owner.workspaceId, { seats: 2 });
  const invoice = await readyInvoice(owner.workspaceId);
  assert.equal(invoice.amount, '400.00');

  const gateways = await listGatewayConfigs();
  assert.ok(gateways.some((gateway) => gateway.provider === 'stripe' && gateway.mode === 'SANDBOX'));

  const checkout = await createCheckoutSession(owner.userId, owner.workspaceId, { invoiceId: invoice.invoiceId, provider: 'stripe' });
  assert.equal(checkout.provider, 'stripe');
  assert.equal(checkout.amount, '400.00');
  assert.equal(checkout.currency, 'USD');
  assert.match(checkout.checkoutUrl ?? '', /\/api\/payments\/sandbox\/checkout\?reference=/);

  // A payment below the invoice amount is rejected and leaves the invoice open.
  const shortBody = JSON.stringify({
    eventId: 'evt_short',
    type: 'payment.succeeded',
    reference: checkout.reference,
    providerPaymentId: 'pay_short',
    amount: '10.00',
    currency: 'USD'
  });
  const shortSigned = signGatewayWebhook('stripe', JSON.parse(shortBody), { secret: PAYMENT_SECRET });
  const shortResult = await handlePaymentWebhook('stripe', shortSigned.rawBody, new Headers(shortSigned.headers));
  assert.equal(shortResult.httpStatus, 422);
  assert.equal(String((shortResult.body.error as { code: string }).code), 'AMOUNT_MISMATCH');
  assert.equal((await getSystemPrisma().invoice.findUniqueOrThrow({ where: { id: invoice.invoiceId } })).status, 'OPEN');

  // An unsigned webhook is refused outright.
  const unsigned = await handlePaymentWebhook('stripe', signedPayload('evt_unsigned', checkout.reference, '400.00'), new Headers());
  assert.equal(unsigned.httpStatus, 401);

  const success = await simulateSandboxCheckout(checkout.reference, 'success');
  assert.equal(success.httpStatus, 200);
  assert.equal(success.body.status, 'PROCESSED');
  assert.equal(String(success.body.invoiceStatus), 'PAID');
  assert.equal(success.body.fullyPaid, true);

  const settled = await getSystemPrisma().invoice.findUniqueOrThrow({ where: { id: invoice.invoiceId } });
  assert.equal(settled.status, 'PAID');
  assert.equal(settled.amountDue.toString(), '0');
  const subscription = await getSystemPrisma().subscription.findFirstOrThrow({ where: { workspaceId: owner.workspaceId } });
  assert.equal(subscription.status, 'ACTIVE');
  const payments = await getSystemPrisma().payment.findMany({ where: { workspaceId: owner.workspaceId } });
  assert.equal(payments.length, 1);
  assert.equal(payments[0].status, 'SUCCEEDED');

  // Replaying the same provider event id is acknowledged without a second charge.
  const replay = await simulateSandboxCheckout(checkout.reference, 'success');
  assert.equal(replay.httpStatus, 200);
  assert.equal(await getSystemPrisma().payment.count({ where: { workspaceId: owner.workspaceId } }), 1);

  // A failed payment on a fresh invoice does not mark it paid. The first
  // invoice and its period are already settled, so the helper is driven with
  // an explicit later period to issue a second, distinct invoice.
  // Period columns are nullable because DRAFT invoices exist, so coerce.
  const settledPeriodEnd = settled.periodEnd ?? settled.issuedAt ?? new Date();
  await getSystemPrisma().subscription.update({
    where: { id: subscription.id },
    data: {
      currentPeriodStart: settledPeriodEnd,
      currentPeriodEnd: new Date(settledPeriodEnd.getTime() + 30 * 24 * 60 * 60 * 1000)
    }
  });
  const invoice2 = await readyInvoice(owner.workspaceId);
  assert.notEqual(invoice2.invoiceId, invoice.invoiceId);
  const checkout2 = await createCheckoutSession(owner.userId, owner.workspaceId, { invoiceId: invoice2.invoiceId, provider: 'paypal' });
  const failed = await simulateSandboxCheckout(checkout2.reference, 'failure');
  assert.equal(failed.httpStatus, 200);
  assert.equal(String(failed.body.payment), 'FAILED');
  const untouched = await getSystemPrisma().invoice.findUniqueOrThrow({ where: { id: invoice2.invoiceId } });
  assert.notEqual(untouched.status, 'PAID');

  // Gateway configuration changes are platform-admin only.
  await rejectsWithCode(
    updateGatewayConfig(owner.userId, 'stripe', { enabled: false }),
    'FORBIDDEN'
  );
  const admin = await getSystemPrisma().user.findUniqueOrThrow({ where: { email: 'admin@gmms.local' } });
  const updated = await updateGatewayConfig(admin.id, 'stripe', { enabled: false });
  assert.equal(updated.enabled, false);
  await updateGatewayConfig(admin.id, 'stripe', { enabled: true });
});

function signedPayload(eventId: string, reference: string, amount: string): string {
  return JSON.stringify({
    eventId,
    type: 'payment.succeeded',
    reference,
    providerPaymentId: 'pay_' + eventId,
    amount,
    currency: 'USD'
  });
}

// ---------------------------------------------------------------------------
// 4. Manual bank transfers
// ---------------------------------------------------------------------------

test('Manual transfers settle only after platform verification and can be rejected', async () => {
  const owner = await registerVerified({ email: 'transfer-owner@phase8.test', companyName: 'Transfer Apparel' });
  await readySubscription(owner.workspaceId);
  const invoice = await readyInvoice(owner.workspaceId);

  const submitted = await submitManualTransfer(owner.userId, owner.workspaceId, {
    invoiceId: invoice.invoiceId,
    reference: 'BANK-REF-001',
    bankReference: 'TXN-9988',
    senderName: 'Transfer Apparel Ltd',
    paidAt: futureDate(0)
  });
  assert.equal(submitted.status, 'PENDING');
  // Both come from Decimal columns, which stringify without trailing zeros.
  assert.equal(Number(submitted.amount), Number(invoice.amount));
  assert.equal(submitted.currency, invoice.currency);

  // The amount is taken from the invoice, never from the caller.
  const listed = await listWorkspaceManualTransfers(owner.userId, owner.workspaceId);
  assert.equal(listed.length, 1);
  // Decimal columns stringify without trailing zeros.
  assert.equal(Number(listed[0].amount), 400);
  assert.equal(listed[0].currency, 'USD');

  await rejectsWithCode(verifyManualTransfer(owner.userId, submitted.id, 'VERIFIED'), 'FORBIDDEN');

  const admin = await getSystemPrisma().user.findUniqueOrThrow({ where: { email: 'admin@gmms.local' } });
  const verified = await verifyManualTransfer(admin.id, submitted.id, 'VERIFIED', 'Matched on bank statement');
  assert.equal(verified.status, 'VERIFIED');
  assert.equal(verified.invoiceStatus, 'PAID');
  assert.equal((await getSystemPrisma().invoice.findUniqueOrThrow({ where: { id: invoice.invoiceId } })).status, 'PAID');

  // A transfer cannot be decided twice.
  await rejectsWithCode(verifyManualTransfer(admin.id, submitted.id, 'REJECTED'), 'TRANSFER_ALREADY_DECIDED');

  // Rejection leaves the invoice payable and records the decision. Issuing a
  // second invoice needs a new period, otherwise the settled one is reused.
  const paidInvoice = await getSystemPrisma().invoice.findUniqueOrThrow({ where: { id: invoice.invoiceId } });
  const periodEnd = paidInvoice.periodEnd ?? paidInvoice.issuedAt ?? new Date();
  const current = await getSystemPrisma().subscription.findFirstOrThrow({ where: { workspaceId: owner.workspaceId } });
  await getSystemPrisma().subscription.update({
    where: { id: current.id },
    data: {
      currentPeriodStart: periodEnd,
      currentPeriodEnd: new Date(periodEnd.getTime() + 30 * 24 * 60 * 60 * 1000)
    }
  });
  const invoice2 = await readyInvoice(owner.workspaceId);
  assert.notEqual(invoice2.invoiceId, invoice.invoiceId);
  const second = await submitManualTransfer(owner.userId, owner.workspaceId, {
    invoiceId: invoice2.invoiceId,
    reference: 'BANK-REF-002'
  });
  const rejected = await verifyManualTransfer(admin.id, second.id, 'REJECTED', 'No matching credit');
  assert.equal(rejected.status, 'REJECTED');
  assert.equal((await getSystemPrisma().invoice.findUniqueOrThrow({ where: { id: invoice2.invoiceId } })).status, 'OPEN');
  const audit = await getSystemPrisma().auditLog.findFirst({
    where: { action: 'billing.manual_transfer_rejected', entityId: second.id }
  });
  assert.ok(audit, 'Expected a rejection audit record');
});

// ---------------------------------------------------------------------------
// 5. Billing job: renewal, dunning, grace expiry
// ---------------------------------------------------------------------------

test('Billing job renews, duns overdue invoices and expires after grace without deleting data', async () => {
  const owner = await registerVerified({ email: 'job-owner@phase8.test', companyName: 'Job Apparel' });
  const periodEnd = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  await readySubscription(owner.workspaceId, { seats: 2, periodEnd });

  // Renewal invoice is generated inside the lead window.
  const renewal = await runBillingJob({ workspaceId: owner.workspaceId });
  assert.equal(renewal.renewalsCreated, 1);
  const invoice = await getSystemPrisma().invoice.findFirstOrThrow({
    where: { workspaceId: owner.workspaceId, periodStart: periodEnd }
  });
  assert.equal(invoice.total.toString(), '400');
  // mail_outbox has no tenant column: the invoice above already scopes this to the tenant.
  const renewalMail = await getSystemPrisma().mailOutbox.findFirst({
    where: { category: 'BILLING_RENEWAL_INVOICE', toEmail: BILLING_EMAIL }
  });
  assert.ok(renewalMail, 'Expected a renewal billing email at the workspace billing address');
  assert.match(renewalMail.subject, /renewal invoice/);

  // Running again is idempotent: no duplicate invoice for the same period.
  const again = await runBillingJob({ workspaceId: owner.workspaceId });
  assert.equal(again.renewalsCreated, 0);

  // Past the due date the subscription moves to PAST_DUE with a grace window.
  const overdueNow = new Date(invoice.dueAt!.getTime() + 24 * 60 * 60 * 1000);
  await getSystemPrisma().subscription.update({
    where: { id: (await getSystemPrisma().subscription.findFirstOrThrow({ where: { workspaceId: owner.workspaceId } })).id },
    data: { currentPeriodEnd: overdueNow, graceEndsAt: null }
  });
  const dunning = await runBillingJob({ workspaceId: owner.workspaceId, now: overdueNow });
  assert.equal(dunning.overdueMarked, 1);
  const pastDue = await getSystemPrisma().subscription.findFirstOrThrow({ where: { workspaceId: owner.workspaceId } });
  assert.equal(pastDue.status, 'PAST_DUE');
  assert.ok(pastDue.graceEndsAt);
  assert.ok(pastDue.graceEndsAt!.getTime() > overdueNow.getTime());

  // Once grace ends the workspace becomes read-only, but nothing is deleted.
  const afterGrace = new Date(pastDue.graceEndsAt!.getTime() + 60_000);
  const expiry = await runBillingJob({ workspaceId: owner.workspaceId, now: afterGrace });
  assert.equal(expiry.graceExpired, 1);
  const expired = await getSystemPrisma().subscription.findFirstOrThrow({ where: { workspaceId: owner.workspaceId } });
  assert.equal(expired.status, 'EXPIRED');
  assert.ok(await getSystemPrisma().invoice.count({ where: { workspaceId: owner.workspaceId } }));
  assert.ok(await getSystemPrisma().workspace.findUniqueOrThrow({ where: { id: owner.workspaceId } }));

  const expiredAudit = await getSystemPrisma().auditLog.findFirst({
    where: { workspaceId: owner.workspaceId, action: 'billing.subscription_expired' }
  });
  assert.ok(expiredAudit, 'Expected an expiry audit record');
});

beforeEach(async () => {
  process.env.PAYMENT_WEBHOOK_SECRET = PAYMENT_SECRET;
  process.env.INBOUND_EMAIL_SECRET = INBOUND_SECRET;
  await resetDatabase();
});

after(async () => {
  await disconnectPrisma();
});

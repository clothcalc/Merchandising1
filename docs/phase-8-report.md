# Phase 8 implementation report - Email integration, advanced notifications, optimization and payment go-live

**Status:** Phase 8 implemented, verified locally and submitted for review. Phase 1 remains deployed live at `https://gmms.clothcalc.workers.dev`; Phases 2-8 have been verified against the local PostgreSQL database and have not been applied or deployed to the live Supabase/Cloudflare environment yet.
**Date:** 2026-12-23
**Scope source:** Phase 8 outcomes and exit gate in [09-delivery-roadmap.md](09-delivery-roadmap.md), with the notification rules in [03-factory-workflow.md](03-factory-workflow.md), the role/permission catalogue in [02-rbac-matrix.md](02-rbac-matrix.md), the billing/subscription model in [07-data-model.md](07-data-model.md) and the deployment constraints in [13-cloudflare-deployment.md](13-cloudflare-deployment.md). Delivered as one pass: provider-agnostic mail, inbound email association, advanced notifications with escalation and retries, an optional WhatsApp relay adapter, and the full payment billing rail (gateways, checkout, webhooks, manual transfers, invoices, dunning/grace, plan changes) in one contract.

## 1. Outcome

Phase 8 closes the operational loop of Phases 1-7 with outbound/inbound communication and a working subscription billing rail:

- **One mail pipeline, no vendor lock-in.** Every notification, invitation, verification and billing message is written to `mail_outbox` and delivered by a dispatcher that resolves a provider from configuration (`outbox`, `resend`, `webhook`). Nothing in the application code knows the provider; swapping providers is a configuration change, not a code change.
- **Inbound replies return to the right tenant.** Outbound mail carries `Reply-To: reply+<workspaceId>@<INBOUND_EMAIL_DOMAIN>`; the inbound webhook verifies a shared secret or HMAC-SHA256 signature over the raw body, routes the message by address, matches the sender against active buyer/factory/supplier contacts and an `ORD-YYYY-NNNN` pattern in the subject/body, then records an INBOUND `Communication` linked to those records.
- **Delivery is observable and retried.** Mail failure never blocks a business action: rows go `QUEUED -> SENT` or `QUEUED -> FAILED` after `MAX_MAIL_ATTEMPTS` (5), with linear backoff (`5 min x attempts`) recorded in `next_attempt_at`, the last error preserved, and a manual `requeueFailedMail` path.
- **Notifications grew a channel and a retry loop.** Channels are now `IN_APP | EMAIL | WHATSAPP`. WhatsApp is an optional relay adapter driven by `WHATSAPP_WEBHOOK_URL`/`WHATSAPP_WEBHOOK_TOKEN`; no WhatsApp credentials are stored in the database. WhatsApp deliveries are created `PENDING` inside the tenant transaction and attempted after commit; failures retry through `retryFailedNotificationDeliveries` with `MAX_NOTIFICATION_ATTEMPTS` (5) and a 5-minute base backoff.
- **Payments run end to end in sandbox.** Six gateways (Stripe, PayPal, SSLCOMMERZ, bKash, Nagad, manual bank transfer) share one adapter contract (`createGatewayCheckout`, `parsePaymentWebhook`). SANDBOX is fully local through a signed simulator; LIVE reads secrets only from environment variables and is inert until they exist.
- **Money moves only through verified, idempotent, transactional paths.** Payment amounts are always recomputed from the invoice, webhooks are signature-verified and deduplicated by `(provider, eventId)` in `webhook_events`, and settlement happens in one transaction that moves the invoice to `PARTIALLY_PAID`/`PAID` and activates or extends the subscription.
- **Dunning is automated and never destructive.** A billing job applies scheduled downgrades, issues renewal invoices inside the configured lead window, moves overdue subscriptions `ACTIVE`/`TRIALING -> PAST_DUE` with a `billing.grace.days` window, and expires them to `EXPIRED` (read-only) once grace or a cancelled period ends. Expiry never deletes data.

## 2. Delivered features

### 2.1 Provider-agnostic outgoing mail

- `src/lib/mail/provider.ts` resolves the provider from `MAIL_PROVIDER` (`outbox` default, `resend`, `webhook`) and exposes a single `MailProvider` contract with `send(message)` returning `{ providerMessageId }`. `resend` uses `RESEND_API_KEY` + `MAIL_FROM`; `webhook` uses `MAIL_WEBHOOK_URL` + optional `MAIL_WEBHOOK_TOKEN`. A misconfigured provider throws a clear configuration error instead of silently dropping mail.
- `src/lib/mail/outbox.ts` owns enqueueing: `enqueueMail` normalises the recipient, stores text/HTML, category and `reply_to`, and every existing transactional mail (verification, password reset, invitation) now flows through it. `replyToForWorkspace` builds the inbound reply address when `INBOUND_EMAIL_DOMAIN` is configured.
- `src/lib/mail/dispatcher.ts` implements `dispatchMailOutbox({ limit, now, provider, maxAttempts, category })`: it picks due `QUEUED` rows, records `SENT`/`FAILED` with attempt counts, provider name and message id, applies the linear backoff, and reports `{ provider, picked, sent, failed, remaining }`. `requeueFailedMail` resets terminal rows for a manual retry. The optional `category` filter allows targeted runs (for example billing-only) without touching other queues.
- `GET/POST /api/jobs/mail` is the job entry point for the scheduled dispatcher.

### 2.2 Inbound email association

- `src/lib/mail/inbound.ts`: `verifyInboundRequest` accepts either `x-inbound-secret` (constant-time compare) or `x-inbound-signature: sha256=<hex>` HMAC over the raw body, and requires a secret of at least 16 characters. `extractInboundWorkspaceId` parses `reply+<uuid>@domain`.
- `processInboundEmail` returns `201 CREATED` with the new communication id, `202` when the message matches no tenant/contact/order (accepted but not associated), and `401 INVALID_SIGNATURE` for forged requests. Association matches active contacts of buyers, factories and suppliers plus an order number in the subject or body.
- Every accepted message writes an INBOUND EMAIL `Communication` with links and an `communication.inbound_email_recorded` audit row.
- `POST /api/webhooks/inbound-email` is the provider-facing route.

### 2.3 Advanced notifications, escalation and delivery retries

- `src/lib/workflow/notifications.ts` gained the `WHATSAPP` channel, `whatsapp_enabled` on `notification_preferences` and `reminder_rules`, delivery `payload`, `next_attempt_at`, and `retryFailedNotificationDeliveries`.
- Preferences and reminder rules are edited on `/app/[workspaceId]/notifications` with a WhatsApp checkbox, a channel summary and per-rule WhatsApp toggles; server actions in `src/app/actions/phase3.ts` validate and persist them with audit rows.
- Reminder scheduling, manager escalation and configurable rules from Phase 3 continue to run through `runNotificationScheduler`; Phase 8 adds the retry pass and the extra channel.

### 2.4 Payment gateways, checkout and webhooks

- `src/lib/billing/gateways.ts` holds all six adapters, the signature helpers (`signGatewayWebhook` for the sandbox simulator and tests), currency/country capability checks and `GATEWAY_LIVE_NOT_READY` for Nagad LIVE until RSA keys exist.
- `payment_gateway_configs` is platform-owned reference data seeded as `stripe`, `paypal`, `sslcommerz`, `bkash`, `nagad`, `bank_transfer`, all `SANDBOX` by default. Only `SUPER_ADMIN`/platform admin can read or update them; tenants see availability only.
- `createCheckoutSession(userId, workspaceId, { invoiceId, provider })` requires `subscription.manage`, refuses non-payable invoices (`INVOICE_NOT_PAYABLE`), refuses disabled gateways and unsupported country/currency pairs, recomputes the amount from `invoice.amountDue`, and writes a `checkout_sessions` row plus a `billing.checkout_session_created` audit row.
- `handlePaymentWebhook(provider, rawBody, headers)` verifies the signature, normalises the event, deduplicates by `(provider, eventId)` in `webhook_events`, and applies settlement transactionally. `POST /api/webhooks/payments/[provider]` exposes it.
- `simulateSandboxCheckout(reference, 'success' | 'failure')` and `GET /api/payments/sandbox/checkout` provide the signed local simulator used by UAT and tests.

### 2.5 Invoices, manual transfers, dunning and plan changes

- `applyInvoicePaymentInTx` is the only settlement path: it validates invoice state, currency and amount, records the `Payment`, moves `OPEN -> PARTIALLY_PAID -> PAID`, and on full payment activates or renews the subscription with a fresh period.
- `generateSubscriptionInvoiceForTx` issues invoices from the stored plan price and seat quantity with a full `billing_snapshot`; `generateInvoiceForWorkspace` wraps it for MANUAL issues. Amounts always come from the database, never from the caller.
- Manual bank transfers: tenants submit against an invoice; the amount is taken from the invoice, not the form. `verifyManualTransfer(actorUserId, transferId, 'VERIFIED' | 'REJECTED', note)` is platform-admin only, is single-shot (`TRANSFER_ALREADY_DECIDED`) and writes decision audit rows.
- `runBillingJob({ now, workspaceId })` applies scheduled downgrades at period end, creates renewal invoices inside `billing.renewal_lead_days`, marks overdue subscriptions `PAST_DUE` with `grace_ends_at`, expires after grace/trial/cancel-at-period-end to `EXPIRED`, and queues `BILLING_RENEWAL_INVOICE`, `BILLING_PAYMENT_OVERDUE` and `BILLING_SUBSCRIPTION_EXPIRED` mail. Every pass is idempotent and writes audit rows.
- Plan changes: upgrades apply immediately, downgrades are scheduled on `subscriptions.scheduled_plan_version_id` and applied at period end. `getPlanChangeOptions` exposes the catalogue read model.

### 2.6 Billing UI

`src/app/app/[workspaceId]/billing/page.tsx` with `src/app/actions/billing.ts` now shows:

- payable invoices with a gateway checkout button each, labelled sandbox/live, plus a plain notice when a gateway is unavailable;
- a manual bank-transfer form (reference, bank reference, sender, paid date) against the selected invoice;
- payments and manual-transfer history with statuses and decision notes;
- plan upgrade/downgrade cards driven by the database catalogue, showing whether a change is immediate or scheduled.

### 2.7 Permissions, isolation and audit

- Gateway configuration is platform-only; billing reads require `subscription.read`, billing writes `subscription.manage`; manual-transfer decisions require platform admin. Refusals are `FORBIDDEN` (403).
- `checkout_sessions` and `manual_transfers` carry tenant RLS and `SELECT/INSERT/UPDATE` grants only (no delete). `payment_gateway_configs` is read-only for the tenant role. `webhook_events` is a platform inbox processed with the system client.
- Audit actions added: `billing.checkout_session_created`, `billing.invoice_generated`, `billing.manual_transfer_submitted`, `billing.manual_transfer_verified`, `billing.manual_transfer_rejected`, `billing.downgrade_applied`, `billing.subscription_expired`, `communication.inbound_email_recorded`.

## 3. Key implementation files

- Mail: `src/lib/mail/{provider,outbox,dispatcher,inbound,signature,whatsapp}.ts`; routes `src/app/api/jobs/mail/route.ts`, `src/app/api/webhooks/inbound-email/route.ts`.
- Billing: `src/lib/billing/{gateways,service}.ts`; routes `src/app/api/webhooks/payments/[provider]/route.ts`, `src/app/api/payments/sandbox/checkout/route.ts`, `src/app/api/jobs/billing/route.ts`.
- Notifications: `src/lib/workflow/notifications.ts`, `src/app/actions/phase3.ts`, `src/app/app/[workspaceId]/notifications/page.tsx`.
- Billing UI: `src/app/actions/billing.ts`, `src/app/app/[workspaceId]/billing/page.tsx`.
- Schema/seed: `prisma/schema.prisma`, `prisma/migrations/20261223000000_phase8_billing_email/migration.sql`, `prisma/migrations/20261223001000_phase8_rls/migration.sql`, `prisma/seed-data.ts`, `prisma/seed-runtime.ts`.
- Tests: `tests/phase8.integration.test.ts`, appended to the `npm test` chain in `package.json`.

## 4. Database changes

Two migrations, applied to the local `gmms` and `gmms_test` databases:

`20261223000000_phase8_billing_email`:

- `mail_outbox`: added `reply_to`, `status` (default `QUEUED`), `attempts`, `last_error`, `next_attempt_at`, `sent_at`, `provider`, `provider_message_id`, with indexes on `created_at` and `(status, next_attempt_at)`.
- `notification_preferences.whatsapp_enabled`, `reminder_rules.whatsapp_enabled`, `notification_deliveries.next_attempt_at` and `notification_deliveries.payload`; `NotificationChannel` gained `WHATSAPP`.
- `subscriptions.scheduled_plan_version_id`.
- New enums `PaymentGatewayMode`, `CheckoutSessionStatus`, `ManualTransferStatus`, `WebhookEventStatus`.
- New models `PaymentGatewayConfig`, `CheckoutSession`, `WebhookEvent`, `ManualTransfer`.

`20261223001000_phase8_rls`:

- Tenant RLS on `checkout_sessions` and `manual_transfers`.
- `SELECT, INSERT, UPDATE` grants for `gmms_app` on those tables (no `DELETE`); `SELECT` only on `payment_gateway_configs`; `webhook_events` reserved for the system client.

Seeded reference data: the six gateway configurations (all SANDBOX) and two new plan features, `billing.grace.days` (7) and `billing.renewal_lead_days` (3). No prices or commercial limits are hardcoded.

## 5. Verification findings and corrections

- **Mail recipient/tenant mismatch in the test fixture:** registration already queues a verification email, so a naive "dispatch sent 1" assertion counted the auth mail as well. The suite now drains the queue before counting, and `dispatchMailOutbox` exposes an optional `category` filter so targeted runs are possible in production too.
- **Billing address precedence:** provisioning creates a `billing_accounts` row whose `billing_email` is the owner's login, and that wins over `workspace.billing_email` and the owner email. The test now asserts the resolved billing address rather than the workspace field, documenting the real precedence chain.
- **Invoice reuse by period:** `generateSubscriptionInvoiceForTx` is idempotent per `(subscription, period_start)`, so issuing a second invoice in the same period returns the first. The tests advance the subscription period before issuing a second invoice, which is also the behaviour a real billing run follows.
- **Decimal formatting:** `Decimal` columns stringify without trailing zeros (`'400'`, not `'400.00'`), while generated-invoice views return `toFixed(2)`. Assertions compare numerically where the raw column is read.
- **Nullable invoice periods:** `Invoice.period_start`/`period_end` are intentionally nullable because `DRAFT` invoices exist; the tests coalesce instead of tightening the schema.
- **Small production additions made while testing:** `generateInvoiceForWorkspace` (MANUAL invoice issuance from stored prices) and the `dispatchMailOutbox` `category` option.

## 6. Testing and verification

Command: `npm test` (runs `tsc -p tsconfig.test.json` and the Phase 1-8 suites against `gmms_test` with `.env.test`). The destructive test database is reset/seeded before each test.

**Result (2026-12-23):**

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Phase 3 integration suite | 7 tests passed, 0 failed |
| Phase 4 integration suite | 6 tests passed, 0 failed |
| Phase 5 integration suite | 5 tests passed, 0 failed |
| Phase 6 integration suite | 6 tests passed, 0 failed |
| Phase 7 integration suite | 7 tests passed, 0 failed |
| Phase 8 integration suite | 5 tests passed, 0 failed |
| Application typecheck (`npm run typecheck`) | 0 errors |
| Test build (`tsc -p tsconfig.test.json`) | Passed |
| Next.js production build (`npm run build`) | Passed; billing, notifications, job and webhook routes compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed; worker saved to `.open-next/worker.js` |

Phase 8 tests (`tests/phase8.integration.test.ts`):

| Test | Coverage |
|---|---|
| Mail outbox dispatch | Enqueue normalisation and `QUEUED`/0 attempts; successful dispatch sets `SENT`, attempt count, provider and message id; a failing provider records the error and schedules `next_attempt_at = now + 5 min`; not-due rows are not picked up; the retry succeeds and clears the error; five consecutive failures reach `FAILED` with attempts 5 and no next attempt; `requeueFailedMail` resets the row to `QUEUED`/0 attempts. |
| Inbound email | `extractInboundWorkspaceId` parses the reply address; a correct HMAC verifies and a forged signature does not; a signed reply is recorded as an INBOUND EMAIL communication linked to the matching buyer contact with an audit row; a bad signature returns `401 INVALID_SIGNATURE` and writes nothing; a reply addressed to a second workspace is accepted but never appears in the first. |
| Sandbox payments | Gateway seed includes stripe SANDBOX; checkout is created from the invoice amount/currency with a sandbox URL; a short payment returns `422 AMOUNT_MISMATCH` and leaves the invoice `OPEN`; an unsigned webhook returns `401`; a successful sandbox payment settles the invoice to `PAID`, sets `amount_due` 0, keeps the subscription `ACTIVE` and records one `SUCCEEDED` payment; replaying the same event adds no second payment; a failed payment leaves a fresh invoice unpaid; non-admin gateway configuration changes are refused with `FORBIDDEN` while the platform admin can toggle the gateway. |
| Manual transfers | Submission is `PENDING` with the invoice amount and currency; the listing returns the amount from the invoice; a workspace owner cannot verify (`FORBIDDEN`); platform verification settles the invoice to `PAID`; a second decision is refused with `TRANSFER_ALREADY_DECIDED`; rejection leaves a fresh invoice `OPEN` and writes a `billing.manual_transfer_rejected` audit row. |
| Billing job | A renewal invoice inside the lead window is created for the next period with the correct total and a `BILLING_RENEWAL_INVOICE` mail to the billing address; a second run creates no duplicate; past the due date the subscription becomes `PAST_DUE` with a grace window; after grace it becomes `EXPIRED`, invoices and the workspace still exist, and a `billing.subscription_expired` audit row is written. |

Verification notes:

- The payment, inbound-email, job and webhook routes are included in the production build and OpenNext Worker bundle. No browser E2E or `workerd` HTTP smoke test was added; behaviour is verified at service/integration level plus production/OpenNext build compilation.
- The live Cloudflare Worker remains the Phase 1 deployment. The Workers Free plan 10 ms CPU limitation (error 1102/503) is unchanged; no paid upgrade or crypto parameter change was made.

## 7. Documentation updated

- [README.md](../README.md) - Phase 1-8 status, Phase 8 delivered features, test/build results, Phase 8 test coverage list and documentation index.
- [docs/09-delivery-roadmap.md](09-delivery-roadmap.md) - Phase 8 implementation status with link to this report.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **Live payment gateways are not activated.** Every gateway ships in SANDBOX mode. LIVE mode is implemented but inert until real credentials exist (`STRIPE_SECRET_KEY`, `PAYPAL_*`, `SSLCOMMERZ_*`, `BKASH_*`); Nagad LIVE returns `GATEWAY_LIVE_NOT_READY` because its RSA key exchange is not implemented. No real money has moved.
2. **No live mail provider is configured.** The default is the local `outbox` provider. Resend and the generic webhook relay are implemented but untested against a live endpoint.
3. **Inbound email depends on provider capability.** Association requires the mail provider to post replies to the webhook and honour `Reply-To`; a provider that rewrites `Reply-To` breaks routing. There is no IMAP/POP polling fallback.
4. **WhatsApp is relay-only.** The adapter posts to a contracted relay; it stores no WhatsApp credentials and does not implement Meta Cloud API templates or delivery receipts.
5. **No managed scheduler.** Mail dispatch, notification retries and the billing job are HTTP endpoints intended for a cron/queue trigger. No cron binding or CI pipeline was added; they must be scheduled in the target environment.
6. **Live Phase 8 deployment is pending.** Both Phase 8 migrations and the updated Worker still need to be applied to the live Supabase/Cloudflare environment. The Workers Free plan CPU limit remains a deployment blocker for reliable live use.
7. **Performance and security review items are partially formalised.** Query/index review for the new tables was done at schema level (status/attempt indexes), and authorization/tenant tests exist for every new table and route. A dedicated load smoke test, dependency/secret scan report, CSP/header audit and backup/restore drill are not yet executed as separate artefacts.
8. **No invoice PDF or dunning email sequence beyond the three queued notices.** Invoice PDFs reuse the existing document pipeline; there is no multi-step dunning campaign editor.

## 9. Phase 8 exit-gate checklist

- [x] Provider-agnostic email sending with retries and failure handling.
- [x] Inbound email association to buyer/factory contacts and orders with signature verification and tenant isolation.
- [x] Advanced notifications with an additional channel, configurable rules and delivery retries.
- [x] Optional WhatsApp adapter behind a contracted relay.
- [x] Payment gateways for Stripe, PayPal, SSLCOMMERZ, bKash, Nagad and manual bank transfer behind one contract, with sandbox verification.
- [x] Webhook signature verification and `(provider, eventId)` idempotency.
- [x] Monthly/yearly billing, renewal invoices, upgrade/downgrade (immediate upgrade, scheduled downgrade), dunning and grace.
- [x] Manual transfer verification restricted to platform admins with audit rows.
- [x] Subscription invoice generation from stored prices; no hardcoded prices or limits.
- [x] Expiry is read-only and deletes nothing.
- [x] Passing automated tests for mail, inbound email, payments, manual transfers and the billing job.
- [x] Earlier phases still pass: Phase 1 (7/7), Phase 2 (5/5), Phase 3 (7/7), Phase 4 (6/6), Phase 5 (5/5), Phase 6 (6/6), Phase 7 (7/7) and Phase 8 (5/5); typecheck, production build and OpenNext Cloudflare build pass.
- [x] Documentation updated before this report.
- [ ] Phase 8 owner review/approval - pending.
- [ ] Live gateway credentials, live mail provider and production scheduler configuration - pending.
- [ ] Live Phase 8 migration and Worker redeployment - pending (Workers Paid plan decision still required for reliable live usage).

## 10. Recommended next step

Review this report, the README, the billing/notifications UI changes, the mail and billing service contracts and the Phase 8 suite. Focus on the gateway mode switch (sandbox to live), the `Reply-To`-based inbound routing assumption against the chosen mail provider, and the renewal/dunning timings (`billing.renewal_lead_days`, `billing.grace.days`). After Phase 8 approval, the remaining work is operational: apply the Phase 2-8 migrations, configure real gateway and mail credentials, schedule the job endpoints, and resolve the Workers Free CPU limit before live deployment.

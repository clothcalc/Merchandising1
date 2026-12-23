# GMMS — Garments Merchandising Management System

**Stage: Phase 1, Phase 2, Phase 3, Phase 4, Phase 5, Phase 6, Phase 7 and Phase 8 implemented and tested locally.** Phase 0 (architecture, workflows, data model, design direction) was approved. Phase 1 is deployed at **https://gmms.clothcalc.workers.dev** (subject to the Cloudflare Workers Free plan CPU limit noted below). Phases 2, 3, 4, 5, 6, 7 and 8 are implemented and verified against the local PostgreSQL database, documented in [docs/phase-2-report.md](docs/phase-2-report.md), [docs/phase-3-report.md](docs/phase-3-report.md), [docs/phase-4-report.md](docs/phase-4-report.md), [docs/phase-5-report.md](docs/phase-5-report.md), [docs/phase-6-report.md](docs/phase-6-report.md), [docs/phase-7-report.md](docs/phase-7-report.md) and [docs/phase-8-report.md](docs/phase-8-report.md), and have not been deployed live yet. The eight-phase roadmap is preserved in [docs/09-delivery-roadmap.md](docs/09-delivery-roadmap.md): no phase is skipped, merged or reordered.

GMMS is a subscription-based, multi-tenant SaaS ERP for individual apparel merchandisers, garment manufacturers (factory merchandising) and buying houses. The Phase 1 foundation covers the account, workspace, team, RBAC, subscription and CRM base that every later merchandising module depends on. Phase 2 adds the inquiry-to-order merchandising workflow for both factory and buying-house workspaces. Phase 3 adds T&A management, the daily follow-up log and the in-app reminder/notification system. Phase 4 adds samples, buyer approvals, lab dips, fabric and trims with material delivery reconciliation and storage usage enforcement. Phase 5 adds production plans and daily reports, quality inspections and corrective actions, and combined order risk across T&A, approvals, materials, production and quality. Phase 6 adds partial/consolidated shipments, printable commercial documents and invoice/receipt payment follow-up with aging. Phase 7 adds the reconciled reporting engine, server-side exports, dashboard delivery signals and platform analytics. Phase 8 adds provider-agnostic email with inbound reply association, advanced notifications with delivery retries, and the subscription payment rail (gateways, checkout, webhooks, manual transfers, invoicing, dunning and grace).

## Phase 1 delivered

- **Authentication and account security** — email/password registration with Argon2id hashing, email verification, login throttling, password reset, password change, active DB-backed sessions, opaque HTTP-only session cookies and session revocation from the account page.
- **Workspaces** — individual and company registration, a private personal workspace for every user, a company workspace for company registrations, an active-workspace switcher, workspace settings and immutable workspace type/mode/slug.
- **Team and RBAC** — invitations, resend/revoke, acceptance, roles, departments, member role/department assignment, suspend/reactivate/remove, seat transfer, last-owner protection and per-request permission checks. Permissions and role templates are database-seeded and custom roles are supported.
- **Subscription foundation** — plans, plan versions, features, prices, subscriptions, licence seats, access policies, billing account/invoice/payment skeletons, entitlement evaluation and subscription event history. Plans, limits, prices and policies are read from the database; no subscription price or business rule is hardcoded in application code.
- **CRM** — buyers, factories, suppliers, contacts and communications with create/view/edit/archive/restore, search and filtering, duplicate detection, primary-contact rules, linked communications, follow-up dates and CSV exports.
- **Tenant isolation** — every workspace request is authorised by application guards and PostgreSQL row-level security using a least-privilege application role. Direct ID/URL tampering, cross-workspace lists, search and exports are covered by tests.
- **Audit and dashboard** — workspace audit log with search/filter and CSV export, dashboard summary, CRM counts, follow-ups and recent communications.
- **Local email outbox** — verification, reset and invitation emails are queued in the database. A development-only mailbox is available at `/dev/mailbox` when `ENABLE_DEV_MAILBOX=true`. No live email provider, payment gateway or upload endpoint is included in Phase 1.
- **Cloudflare Workers deployment** — the application builds with the OpenNext Cloudflare adapter (`@opennextjs/cloudflare`), runs on the Workers runtime with Prisma's `pg` driver adapter, Cloudflare Hyperdrive bindings and a pure-JavaScript Argon2id implementation, and ships with `wrangler.jsonc`, a sanitised build script and a local `workerd` preview workflow. It is deployed at **https://gmms.clothcalc.workers.dev** against a dedicated Supabase PostgreSQL project (`gmms`, ref `yaklmsdsveaxucrhnyoi`, org `shaharia63's Org` / `pjjowzxqlzwftjngjmvz`). **The Cloudflare account is on the Workers Free plan (10 ms CPU), so live requests intermittently fail with CPU error 1102/503 until Workers Paid (~$5/month) is enabled.** See [docs/13-cloudflare-deployment.md](docs/13-cloudflare-deployment.md).

The detailed Phase 1 review package is [docs/phase-1-report.md](docs/phase-1-report.md).

## Phase 2 delivered

- **Inquiries, styles and documents** — inquiry references and lifecycle transitions, buyer/style linkage, product categories, style records, RFQs and linked document uploads (confidentiality flag, version history, listing and authenticated download). Document files are stored in PostgreSQL with extension/MIME, 10 MB and tenancy checks.
- **Costing** — configurable costing templates per category, costing sheets tied to an inquiry, immutable versions, server-calculated cost lines, subtotal/final FOB with service charge, margin and commission, revisions, submit/approve/reject workflow, remarks and revision history.
- **Quotations and negotiation** — one quotation per inquiry with versioned price/quantity/validity changes, submission, negotiation history, internal approval, acceptance, rejection, withdrawal, expiry enforcement and idempotent conversion of an accepted quotation to an order.
- **Buying-house sourcing** — RFQs to factories, factory quotations with FOB/MOQ/lead time/validity/documents, factory quotation revision versions and side-by-side comparison highlighting lowest FOB and fastest lead time. Buying-house costing and quotation records retain commission, service charge and margin fields.
- **Orders and production** — order creation from accepted quotations, buyer PO and operational fields, revision history, colour/size breakdowns validated against order quantity, confirmation, status/cancellation rules, automatic production-order creation in factory mode, and factory allocation with factory PO numbers and over-allocation guards in buying-house mode.
- **Subscription and permission enforcement** — workflow services check module features (`module.inquiry`, `module.costing`, `module.quotation`, `module.orders`), workspace mode, role permissions and database-configured plan limits. The active-order limit is read from `orders.active.max`; confirmation is blocked with an upgrade/restore message when the limit is reached. Trial and subscription states remain visible on the dashboard and workspace header; self-service checkout is still not implemented (see Phase 1 limitations).
- **Audit, timeline and exports** — every workflow command writes audit and timeline records. CSV/XLSX exports cover inquiries, costings, quotations and orders; costings, quotations and orders also support PDF export. All export/download routes enforce tenant access and permissions.
- **UI** — navigation and workspace pages for inquiries, costing sheets/templates, quotations, orders, production orders and the product/style catalogue, with dashboard quick actions and roadmap status updated for Phase 2.

The detailed Phase 2 review package is [docs/phase-2-report.md](docs/phase-2-report.md).

## Phase 3 delivered

- **T&A templates** — per-workspace global and product-category templates seeded with the 29 standard garment T&A activities, configurable offset basis (`ORDER_CONFIRMATION`, `SHIPMENT_DATE`, `DELIVERY_DATE`), offsets, durations, departments, priority, critical-path and buyer-approval flags and a validated dependency graph (duplicate codes, self/unknown dependencies and cycles rejected). Owner/manager template actions cover create, edit, activate/deactivate and plan regeneration.
- **Order-wise T&A plans** — plans per production order generated automatically on factory-mode order confirmation and buying-house factory allocation, and regenerated when order/production shipment or delivery dates change or a different active template is selected. Activities track planned/revised/actual dates, responsible member, department, status, priority, delay reason, remarks, attachment document and buyer approval state; activity changes are logged append-only with before/after values.
- **T&A board and calculations** — list, calendar, Gantt and timeline projections derived from the same activity/date calculations, with filters, derived statuses (`NOT_SCHEDULED`, `UPCOMING`, `DUE_TODAY`, `OVERDUE`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`), overdue/late-completion delay days and critical-path shipment risk (overdue or projected-after-shipment critical activities, non-critical warnings, dependency slippage).
- **Daily follow-up** — append-only follow-up entries per order (optionally production order) with category, subject, discussion, person contacted, next action, next follow-up date, responsible member and attachment; corrections create a superseding entry and preserve the full history; daily worklist classifies overdue/due-today/upcoming entries and every log/correction appears on the order timeline.
- **Dashboard** — T&A worklist (today/overdue/upcoming), approvals waiting, sample deadlines, material delays, production/quality delays, upcoming inspections and shipments, orders at risk, daily follow-up worklist, unread notifications and quota status, quick actions, and an explicit payments-due placeholder until Phase 6.
- **Notifications** — in-app inbox with read/unread actions, per-user channel/reminder/escalation/digest preferences, configurable reminder rules with seeded TNA/follow-up/approval/escalation defaults, idempotent scheduler/worker with escalation and manager recipients, email adapter skeleton through the existing mail outbox, per-user/day digest jobs, delivery log and manual run action.
- **Scheduler endpoint** — `POST /api/jobs/notifications` accepts optional `workspaceId`, `now` and `forceDigest`; callable with a configured `CRON_SECRET` (at least 16 characters via `x-cron-secret` or `Authorization: Bearer`) or a signed-in session with `notification.manage`.
- **Subscription and control gates** — `module.tna` and `module.notifications` feature gates, `notifications.monthly.max` monthly notification quota with remaining-limit/upgrade messaging and `SKIPPED` delivery records, role permissions including `tna.approve` for final buyer approval decisions, append-only database protections, audit/timeline records and RLS on all 11 Phase 3 tables. No automatic deletion occurs on quota exhaustion or expiry.

The detailed Phase 3 review package is [docs/phase-3-report.md](docs/phase-3-report.md).

## Phase 4 delivered

- **Samples and revisions** — sample requests per order or production order with category (`DEVELOPMENT`, `PROTO`, `FIT`, `SIZE_SET`, `SALESMAN`, `PHOTO`, `PP`, `TOP`, `SHIPMENT`, `REFERENCE`), due/completion/submission/resubmission dates, size, quantity, sample room, courier/tracking, notes and attached photos/documents. Rejections preserve old revisions and create a new revision; locked revisions cannot be overwritten; cancelling expires open approvals while keeping history.
- **Unified buyer approvals** — one approval record for fit, size set, PP/shipment samples, lab dips, fabric, trims, artwork, print, embroidery, price and other decisions, with deadlines, responsible owner, append-only submission/decision history (`CREATED`, `SUBMITTED`, `RESUBMITTED`, `APPROVED`, `REJECTED`, `WAIVED`, `EXPIRED`, `REVISION_REQUESTED`, `CANCELLED`), evidence documents and overdue tracking. Owner/manager `approval.decide`/`approval.waive` permissions are enforced separately from creation/submission.
- **Lab dips** — colour lab dip records linked to production orders and optionally fabric bookings, submitted in rounds with per-round buyer approval requests and round-by-round decision history.
- **Fabric bookings and deliveries** — supplier/mill, composition, construction, GSM, colour, consumption, required quantity/unit, dates, lab dip requirement, bulk dyeing/testing/inspection statuses and in-house tracking. Partial deliveries are append-only records; accepted + rejected must equal received; received/accepted/rejected/shortage/progress and delivery status are calculated, including `SHORT` when a past-due booking still has a shortage.
- **Trim bookings and deliveries** — 14 trim categories with item details, quantities/units, supplier, dates, production/inspection statuses and the same immutable partial-delivery reconciliation and shortage tracking.
- **T&A blocking/warnings** — sample approvals, lab dips, rejected/pending buyer approvals and fabric/trim shortages synchronise with linked T&A activities and appear as warning/critical alerts on the T&A board, T&A activity detail and dashboard; approvals complete the activity and shortages clear when resolved.
- **Dashboards and exports** — sample worklist and due states, pending/overdue buyer approvals, material/trims/lab dip dashboard (`/materials`), combined material exceptions, storage usage panel and CSV/XLSX/PDF export routes for samples, approvals, fabric, trims and lab dips.
- **Storage and subscription controls** — storage enforcement for all uploads and new versions using the database `storage.gb.max` plan feature with remaining-limit/upgrade messaging (`STORAGE_LIMIT_REACHED`), reconciled workspace storage/document/version counters (`/materials` panel), `module.samples`/`module.materials` gates, sample coordinator seat consumption through the existing licence-seat system, and no automatic deletion on quota exhaustion or expiry.

The detailed Phase 4 review package is [docs/phase-4-report.md](docs/phase-4-report.md).

## Phase 5 delivered

- **Production plans** — one plan per production order with cutting/sewing/finishing/packing lines, line names unique per section, planned quantities, target efficiency, line planned dates, plan-level start/ship dates, status, notes and plan-line replacement on update. Cancelled plans block updates and new reports.
- **Daily production reports** — date, section, line, plan quantity, actual quantity, manpower, working minutes, downtime minutes, delay reason and remarks; open/closed workflow with closed-report locks. Line names resolve against plan lines for the section, and shortfalls require a delay reason.
- **Production calculations and charts** — per-report and cumulative plan/actual/variance/shortfall/WIP/efficiency from shared pure helpers, per-section and plan summaries, weighted target efficiency, progress, daily chart series, plan risk and an inline SVG plan/actual/cumulative chart.
- **Quality inspections** — fabric, trims, inline, midline, final and other inspections with scheduled/inspection dates, lot/inspection quantity, sample size, AQL standard, inspector/company, pass/fail result, report attachments and locked cancelled/completed inspections.
- **Defects, corrective actions and re-inspection** — failed inspections create default or explicit defects with severity, root cause, corrective action, responsible party, due date and evidence; standalone defects, status transitions, dedicated close action, overdue tracking, re-inspections linked to the original inspection (one open re-inspection at a time) and pass/fail result propagation.
- **T&A quality sync** — fabric and final inspection results synchronise to `FABRIC_INSPECTION` / `FINAL_INSPECTION` T&A activities with append-only `QUALITY_SYNC` change records and workflow events.
- **Combined order risk** — T&A critical/overdue risk, approvals, material shortages, production risk, failed inspections (cleared by a passing re-inspection) and open overdue/critical defects combine into deduplicated, severity-sorted risk factors on `/risk`, order risk and the dashboard; the dashboard also exposes dedicated production and quality sections.
- **Subscription and permission hardening** — `module.production` / `module.quality` feature gates, seeded production/quality/merchandiser/viewer role boundaries, server-side validation, tenant RLS on all five Phase 5 tables, least-privilege grants (operational records cannot be deleted by `gmms_app`; only plan lines are deletable), audit/timeline events and no hardcoded commercial limits or automatic deletion on expiry.

The detailed Phase 5 review package is [docs/phase-5-report.md](docs/phase-5-report.md).

## Phase 6 delivered

- **Shipments and allocations** — one commercial order can have many shipments with status (`DRAFT`, `BOOKED`, `IN_TRANSIT`, `DELIVERED`, `CANCELLED`), mode (sea/air/road/rail/courier/multimodal) and type (`FULL`, `PARTIAL`, `CONSOLIDATED`, `BALANCE`), forwarder/carrier/vessel/voyage, container/seal, BL number/date, ports, destination, incoterms, ETD/ETA, ex-factory/cargo-handover/actual-shipment dates, cartons, weights and CBM. Allocations link one or more production orders of the order with shipped quantity and cartons, supporting partial and consolidated buying-house shipments while keeping order quantity totals consistent.
- **Short/excess/balance and exceptions** — per-production-order and order-level shipped/balance/short/excess/progress calculations from active shipments. Over-shipment is blocked with `OVER_SHIPMENT_EXCEPTION_REQUIRED` until an exception is requested and approved; pending/approved/rejected exception history feeds the order summary. Allocations are editable only in draft, booking requires an allocation, cancelled/delivered shipments are locked and cancellation requires a reason.
- **Buyer shipment confirmation** — recorded PENDING/CONFIRMED/DISPUTED confirmation with confirmer, date and note.
- **Commercial invoices** — one active invoice per order, draft line editing with server-calculated totals, issue/cancel guards, revision marking the prior invoice `SUPERSEDED` with a new revision number and unique invoice number, and blocks once receipts exist.
- **Payment receipts and aging** — draft/confirmed/cancelled receipts on issued invoices, currency and overpayment guards, status recomputation to `ISSUED`/`PARTIALLY_PAID`/`PAID`, outstanding/overdue amounts and aging buckets (`CURRENT`, `1-30`, `31-60`, `61-90`, over 90). Payments overview, invoice list/detail and dashboard share the same calculations.
- **Printable commercial documents** — server-rendered plain-CSS print views for the shipment advice/cover sheet, per-shipment packing list (production-order quantity/carton breakdown) and commercial invoice; uploaded document versions for shipments, invoices and receipts use the existing document system. No PDF library or new dependency was added.
- **Commercial risk and dashboard** — overdue shipment ETD/ETA, overdue invoices and stale draft receipts combine into the order risk and `/risk`; the dashboard replaces the payments-due placeholder with gated shipment and payment sections (status counts, confirmations, overdue ETD/ETA, pending exceptions, invoiced/outstanding/overdue amounts and aging).
- **Subscription and permission hardening** — `module.shipment` / `module.payments` feature gates, seeded commercial/merchandiser/production/viewer role boundaries, server-side validation, tenant RLS on all six Phase 6 tables, least-privilege grants (operational records cannot be deleted by `gmms_app`; only allocations and invoice lines are deletable), audit/timeline events and no hardcoded commercial limits or automatic deletion on expiry.

Forwarder master data and certificate-of-origin links are deferred to a later phase under the agreed Phase 6 scope.

The detailed Phase 6 review package is [docs/phase-6-report.md](docs/phase-6-report.md).

## Phase 7 delivered

- **One report engine for 17 reports** — `buildReport` loads the filtered source rows once inside a single tenant transaction and derives every table, so the screen, exports and dashboard cannot disagree. Management reports (buyer-wise, factory-wise, merchandiser performance, delivery performance, delayed/at-risk orders, pending T&A), Merchandising reports (day/week/month activity, pending approvals, sample status, fabric and trims status, production progress, shipment status) and Commercial reports (order value, buyer-wise sales, outstanding payments, shipment value, collection status) all share one `ReportTable` contract with summary tiles, column layouts and per-currency totals. Cross-order money is grouped per currency and never converted; delivery performance compares the contractual delivery date with the first confirmed shipment actual date.
- **Shared filters and `/reports` page** — date range with presets, buyer, factory, merchandiser, order, department, status and search filters; malformed dates/ids are discarded server-side; order-scoped filters narrow the order set once while record-level filters narrow their own report. The page renders one report at a time with the shared filter bar, summary tiles, per-currency totals, empty states and export links gated on `report.export`; the entry lives in the Merchandising navigation group.
- **Server-side exports with audit** — `GET /api/workspaces/[workspaceId]/exports/reports` returns CSV, XLSX or PDF with a meta header (title, date basis, filter summary, generated-at timestamp), the report's lead table and per-currency footer, using the existing hand-rolled writers (no new dependency). Every generated file writes a `report.exported` audit row; rejected or failed attempts write `report.export_failed` rows with the reason; audit failures are logged and never fatal.
- **Dashboard delivery signals** — compact strip with on-time shipment %, delayed orders, overdue T&A and pending approvals, plus worst-5 drill-down lists linking to existing order, shipment and T&A detail pages. Definitions match the delivery-performance/pending-T&A reports and the strip hides when the member or plan cannot reach them.
- **Platform analytics and billing panel** — dedicated `/platform/analytics` route segment guarded by an active SUPER_ADMIN assignment: MRR/ARR by currency (monthly-normalised current plan price × seats), revenue by plan and country, subscription state counts, paid seats, churn/trial windows, invoice collection by currency, recent workspaces and definition notes. The workspace billing page adds a compact read-only recurring-revenue panel using the same rule.
- **Isolation and permissions** — `report.read`/`report.export` permissions and the `module.reports` feature gate, tenant RLS through `withTenant`, cross-tenant refusal, and seeded-role boundaries verified by the integration suite. No new tables or migrations were required.

The detailed Phase 7 review package is [docs/phase-7-report.md](docs/phase-7-report.md).

## Phase 8 delivered

- **Provider-agnostic mail with retries** - every transactional message is written to `mail_outbox` and delivered by a dispatcher that resolves a provider from configuration (`outbox` default, `resend`, generic `webhook` relay). Delivery state, attempt count, provider message id and the last error live on the row; failures back off linearly (5 min x attempts) and stop at `MAX_MAIL_ATTEMPTS` (5), with a manual requeue path and an optional per-category run filter. `/api/jobs/mail` drives the queue.
- **Inbound email association** - outbound mail sets `Reply-To: reply+<workspaceId>@<domain>` when `INBOUND_EMAIL_DOMAIN` is configured. `POST /api/webhooks/inbound-email` verifies a shared secret or HMAC-SHA256 signature over the raw body, routes the reply by address, matches the sender against active buyer/factory/supplier contacts and an `ORD-YYYY-NNNN` reference, then records an INBOUND communication linked to those records with an audit row. Forged signatures are refused; unknown senders are accepted but not associated.
- **Advanced notifications and delivery retries** - channels are IN_APP, EMAIL and WHATSAPP. WhatsApp is an optional relay adapter configured by `WHATSAPP_WEBHOOK_URL`/`WHATSAPP_WEBHOOK_TOKEN`; deliveries are created PENDING inside the tenant transaction, attempted after commit and retried with bounded backoff. Preferences and reminder rules gained WhatsApp toggles on the notifications page.
- **Payment gateways and checkout** - Stripe, PayPal, SSLCOMMERZ, bKash, Nagad and manual bank transfer share one adapter contract. All gateways ship in SANDBOX mode (fully local, signed simulator at `/api/payments/sandbox/checkout`); LIVE mode reads credentials only from environment variables and stays inert until they exist. Gateway availability by country and currency is checked per invoice, and gateway configuration is platform-admin-only reference data.
- **Webhooks, invoices and settlement** - payment amounts are always recomputed from the invoice, webhooks are signature-verified and deduplicated by `(provider, eventId)` in `webhook_events`, and settlement applies in one transaction: `OPEN -> PARTIALLY_PAID -> PAID` with a recorded payment, activating or renewing the subscription on full payment. Invoices are generated from stored plan prices and seat counts with a full billing snapshot.
- **Manual transfers, dunning and plan changes** - tenants submit a bank transfer against an invoice (the amount comes from the invoice, never the form); only platform admins can verify or reject, once, with decision audit rows. The billing job applies scheduled downgrades at period end, issues renewal invoices inside `billing.renewal_lead_days`, moves overdue subscriptions to PAST_DUE with `billing.grace.days`, and expires them to read-only EXPIRED without deleting data. Upgrades apply immediately; downgrades are scheduled. The billing page adds per-invoice gateway checkout, a transfer form, payment/transfer history and plan-change cards.

The detailed Phase 8 review package is [docs/phase-8-report.md](docs/phase-8-report.md).

## Stack as built

| Layer | Phase 1 implementation |
|---|---|
| Runtime | Node.js 24 (`.node-version`, `engines.node >= 20.9`); Cloudflare Workers runtime (`workerd`) via `@opennextjs/cloudflare` 1.21.2 |
| Web | Next.js 15.5.31 App Router, React 19.2.8, strict TypeScript 5.9.3 |
| Styling | Tailwind CSS 3.4.19, local GMMS design tokens and the approved visual language |
| Forms | React Server Actions and `useActionState`, Zod 3.25.76 |
| Database | PostgreSQL 17.6 locally; Supabase PostgreSQL 17 in production; Prisma 6.19.3 with the `@prisma/adapter-pg` driver adapter (per-request clients on Workers, Cloudflare Hyperdrive in production) |
| Auth | Custom database sessions and opaque tokens; Argon2id via pure-JavaScript `@noble/hashes` (Workers-compatible, PHC-format hashes compatible with earlier `@node-rs/argon2` hashes) |
| Tests | `node:test` integration suites (Phase 1, Phase 2, Phase 3, Phase 4, Phase 5 and Phase 6) compiled with TypeScript and run against a real PostgreSQL database |
| Deployment | OpenNext Cloudflare adapter + Wrangler 4.176.0 (`wrangler.jsonc`, `open-next.config.ts`, `scripts/cf-build.mjs`); live Worker `gmms` at `https://gmms.clothcalc.workers.dev` with Hyperdrive bindings; Workers Paid plan required for CPU limits |
| Email/payments | Database outbox and billing skeletons only; no live provider |

## Local setup

The existing workspace uses a native PostgreSQL 17.6 instance on port **55432**. The application connects as the non-owner role `gmms_app`; migrations and seeds use `DIRECT_URL` (the database owner).

1. Use Node.js 24 and install dependencies:

   ```powershell
   npm install
   ```

2. Copy the example environment and adjust it if needed:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Ensure the `gmms` and `gmms_test` databases exist, with the `gmms_app` role created before migrations. Apply the Phase 1, Phase 2, Phase 3, Phase 4, Phase 5 and Phase 6 migrations (including the RLS migrations) with `npm run db:deploy` (or the repository's `.local/setup-db.sql` and `psql` workflow on Windows when Prisma CLI process spawning is restricted).

4. Seed the permission/feature/plan/access-policy catalogue and the local platform admin. The seed reads account values from environment variables:

   ```powershell
   npm run db:seed
   ```

   Workflow defaults (product categories, costing templates and lines, T&A templates with 29 standard activities per category and reminder rules) are seeded per workspace during provisioning and lazily ensured inside workflow transactions when missing; the global seed only creates the platform catalogue. To trigger reminder/digest processing manually, open `/app/<workspaceId>/notifications` and run the scheduler, or call `POST /api/jobs/notifications` with `workspaceId` while signed in; automated callers should set `CRON_SECRET` (16+ characters) and pass it via `x-cron-secret` or `Authorization: Bearer`.

5. Start the application:

   ```powershell
   npm run dev
   ```

   Open `http://localhost:3000` and register an account. Registration does not sign the user in; open the dev mailbox (or use the local platform tooling) to verify the email link. The seeded platform admin is a local UAT account and is not a tenant owner. Use `admin@gmms.local` only with the password configured in `.env`.

6. Optional — run the app in the Cloudflare Workers runtime locally (PostgreSQL must be running):

   ```powershell
   Copy-Item .dev.vars.example .dev.vars
   npm run preview
   ```

   `npm run preview` performs a sanitised OpenNext build (local `.env*` files are never inlined) and serves the Worker at `http://127.0.0.1:8787`. Deployment steps are in [docs/13-cloudflare-deployment.md](docs/13-cloudflare-deployment.md).

No environment file with real secrets is committed. `.env` and `.env.test` are ignored by git.

## Tests and verification

The integration suite runs against **`gmms_test`**. Its `beforeEach` truncates every application table and re-seeds the catalogue. **Never point `.env.test` at development or production data.**

```powershell
Copy-Item .env.test.example .env.test
npm run test
```

The script compiles all seven integration suites to `.test-dist` and runs `phase1.integration.test.js`, then `phase2.integration.test.js`, then `phase3.integration.test.js`, then `phase4.integration.test.js`, then `phase5.integration.test.js`, then `phase6.integration.test.js`, then `phase7.integration.test.js`, then `phase8.integration.test.js` in one process with `--env-file=.env.test`. This avoids test runner child-process isolation in the Windows sandbox. On a normal workstation the same script works with Node 24; use Node 20.6+ for `--env-file`.

Current verified result (2026-12-23):

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed (includes legacy Argon2id hash compatibility) |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Phase 3 integration suite | 7 tests passed, 0 failed |
| Phase 4 integration suite | 6 tests passed, 0 failed |
| Phase 5 integration suite | 5 tests passed, 0 failed |
| Phase 6 integration suite | 6 tests passed, 0 failed |
| Phase 7 integration suite | 7 tests passed, 0 failed |
| Phase 8 integration suite | 5 tests passed, 0 failed (mail queue, inbound email, sandbox payments, manual transfers, billing job) |
| Application typecheck | 0 errors |
| Next.js production build (`npm run build`) | Passed; all application routes including Phase 7 `/reports`, `/platform/analytics` and the Phase 8 billing, job and webhook routes compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed after Phase 8; worker saved to `.open-next/worker.js` |
| Workers runtime preview (`workerd`) | Phase 1: 34 signed-in route checks and login → dashboard → buyer-creation Server Action passed. Phases 2-7 have not yet been HTTP-smoke-tested in `workerd` |
| Live Cloudflare deployment (`https://gmms.clothcalc.workers.dev`) | Phase 1 deployed with dedicated Supabase project `gmms` (`yaklmsdsveaxucrhnyoi`) + Hyperdrive. Live registration, email verification, dashboard, team pages and buyer creation verified; buyer detail, CSV exports and other requests intermittently hit Workers Free plan CPU error 1102/503 (Workers Paid required). Phases 2-7 are local only and not deployed |
| Wrangler deploy dry-run | Phase 1 bundle accepted (9.5 MB upload / 2.27 MB gzip) |

The seven Phase 1 integration tests cover:

1. registration, email verification, login, password reset, reset-token reuse, password change and session revocation;
2. login throttling per email/IP without blocking another IP;
3. invitation reserve/accept/revoke, seat assignment and release, suspension, transfer, session revocation after membership changes, last-owner protection and seat-quantity adjustment;
4. seeded role permission matrix, custom roles, system-role immutability, role-in-use archive protection and privilege-escalation rejection;
5. tenant isolation for direct workspace/ID tampering, cross-tenant search/create/export guards and PostgreSQL RLS with and without tenant context;
6. CRM duplicate detection, archive/restore, primary-contact rules, archived-parent constraints, communication links and audit entries;
7. entitlement evaluation for ACTIVE, TRIALING, GRACE and EXPIRED states, including blocked writes and allowed reads.

The five Phase 2 integration tests cover:

1. factory mode end-to-end: inquiry → costing template/sheet/version → immutable version revisions, rejection and approval → document upload, versioning and download → quotation creation, negotiation, revision, approval, acceptance and expiry/approval guards → idempotent order conversion → order revisions and breakdowns → confirmation with automatic production order → timeline and audit entries;
2. buying-house mode: multi-factory RFQs, duplicate/cancel guards, factory quotation revisions and lowest-FOB/fastest-lead-time comparison, order confirmation, partial factory allocations with factory PO numbers, over-allocation denial, production-order update preservation/transitions and cancellation guards;
3. quotation lifecycle guards for withdrawal, revisions, unapproved acceptance, expired validity, buyer rejection and blocked conversion;
4. permissions, module feature flags, workspace-mode restriction, database-driven active-order quota enforcement and release, cross-tenant isolation and PostgreSQL RLS on all 23 Phase 2 tables;
5. PDF/XLSX helper output structure and download headers used by the Phase 2 export routes (the routes also return CSV through the Phase 1 CSV helper).

The seven Phase 3 integration tests cover:

1. T&A calculation helpers: derived statuses, overdue/due-today/late-completion delay days, revised-date precedence, critical-path blockage and dependency slippage projection, non-critical warning behavior and notification quota arithmetic/messages;
2. seeded 29-activity global and six category T&A templates, template line validation (duplicates, self/unknown dependency, cycle, empty lines, cross-tenant category), template CRUD/activation and plan generation from configurable offsets, audit and cross-tenant read denial;
3. T&A board fixtures (all statuses, revised dates, late completion, skipped and unscheduled), activity attachment upload, field-level history/no-op behavior, auto actual date, summary and list/calendar/Gantt/timeline consistency, filters, risk/plan agreement, role permissions (`tna.approve` restriction, template/regeneration denials), order timeline and audit checks;
4. daily follow-ups: append-only corrections and supersede chain, correction-of-superseded denial, history order/current flags, current-only filtering and search, worklist classification, attachments, logs/corrections on order timeline, viewer/merchandiser permissions and tenant isolation;
5. buying-house allocation-driven T&A generation, shipment-change regeneration preserving user edits, template switch with `SKIPPED`/`REGENERATED_REMOVED` history and inactive-template denial;
6. notification scheduler: seeded/custom reminder rules, preference validation, quota-exhaustion skip delivery with remaining-limit/upgrade message, inbox read state, repeated-run idempotency, email outbox adapter, per-user/day digest idempotency and digest-hour gate/force, follow-up reminders, escalation to managers with recipient opt-out and global scheduler aggregation;
7. Phase 3 guards: feature flags, cross-tenant denials/empty lists, PostgreSQL RLS on all 11 Phase 3 tables, append-only triggers and `gmms_app` privilege denial on `follow_up_entries` and `tna_activity_changes`, with original rows unchanged after denied mutations.

The six Phase 4 integration tests cover:

1. Phase 4 calculations: delivery reconciliation/status projection, sample and approval timeline states, sample/approval-to-TNA mappings, feature mapping and storage quota messages;
2. samples and buyer approvals: sample request/update/submission auto-approval, Fit sample approval syncing T&A, merchant decision/waiver denials, rejection reason validation, owner approval locking sample/updating TNA, PP sample rejection and new revision/resubmission with preserved old revision, cancellation expiring approvals, timeline/audit;
3. materials and lab dips: fabric/trim bookings, lab dip round submission/rejection/second round/approval with TNA sync, duplicate pending-round and approved-round guards, dashboard samples/materials/approvals sections, fabric/trim partial deliveries and reconciliation, SHORT/PARTIAL/DELIVERED statuses, T&A material alert add/clear, standalone PRICE approval, timeline/audit;
4. storage and subscription controls: sample photo/document uploads and versions, counter reconciliation, storage quota enforcement for uploads/versions (`STORAGE_LIMIT_REACHED`), disabled storage feature denial, `module.samples`/`module.materials` gates, sample coordinator seat assignment and permission boundaries;
5. Phase 4 isolation: cross-tenant denials/empty lists, PostgreSQL RLS on all 11 Phase 4 tables, append-only triggers/privilege denial on `approval_submissions`, `fabric_deliveries` and `trim_deliveries`, linked approval feature gate and buying-house allocation-based sample/material creation;
6. approval permissions and revisions: draft/submit/decision/waiver boundaries, return-for-changes and resubmission history, sample revision requests and lab dip cancel guards.

The five Phase 5 integration tests cover:

1. Phase 5 calculations: efficiency rounding/guards, cumulative plan/actual/variance/WIP/efficiency and summary fixtures, production risk evaluation (on track, low efficiency, shortfall, overdue shortfall, no reports, cancelled/completed), inspection pass-rate arithmetic and defect overdue state;
2. production plans and daily reports: plan creation/line validation, duplicate plan conflict, plan update/date defaults, report creation guards (missing plan, downtime, delay reason, line resolution), cumulative report metrics and overview, daily chart series, report document attach, update/close locks, list/filter summaries, risk escalation/cancellation and combined order risk, dashboard production/operations-risk sections, timeline/audit;
3. quality inspections and defects: scheduling/update/attachment, PASS result and duplicate result denial, cancellation locks, FAIL default corrective action due date, explicit defects and overdue flags, standalone defect/duplicate code guards, defect update/close locks, re-inspection lifecycle and pass/fail propagation, fabric/final TNA `QUALITY_SYNC` changes, combined risk escalation/clearing, inspection/defect summaries, dashboard quality section, timeline/audit;
4. Phase 5 permissions and feature gates: production/quality/merchandiser/viewer role scope and seat assignment, denied cross-role actions, `module.production`/`module.quality` gates and dashboard section visibility without data deletion;
5. Phase 5 isolation and compatibility: rows in all five Phase 5 tables, zero rows for app role without tenant context and for a second tenant, cross-tenant service denials/empty lists and direct lookup hiding, least-privilege SELECT/INSERT/UPDATE/DELETE privilege checks and denied direct DELETEs for operational records, deletable plan lines, buying-house allocation-based production/quality records and cross-tenant read denial, audit coverage.

The six Phase 6 integration tests cover:

1. Phase 6 calculations: allocation summaries and per-production-order shipment state, order short/excess/balance/progress, over-shipment coverage by approved exceptions (order-level approval does not mask a production-order overage), invoice payment summaries and aging bucket boundaries/labels;
2. shipments and lifecycle: ETA/ETD and allocation validation, multi-field creation, metadata update/no-op/date guards, draft allocation replacement, over-shipment denial with exception request/reject/approve, booking without allocation denial, cancel reason/cancelled lock, status transitions, delivered lock, buyer confirmation, shipment advice/packing-list print data and carton source, shipment document versioning, dashboard shipment section, timeline/audit;
3. commercial invoices and receipts: currency/line validation, one active invoice per order, draft editing/no-op/date guards, issue and non-draft guard, receipt number/currency/date/overpayment guards, confirm/cancel status recomputation, cancel/revision blocked by receipts, revision supersession/numbering and zero-total issue guard, invoice/receipt lists, summaries and order options, payments overview and dashboard payments section, invoice/receipt document uploads, timeline/audit;
4. Phase 6 permissions and feature gates: commercial full workflow; merchandiser shipment read/update/export and commercial read-only with denied cancel/decide/confirm/invoice/receipt commands; production shipment read-only; viewer read-only with denied uploads; `module.shipment`/`module.payments` gates and dashboard section visibility;
5. commercial risk, dashboard and print data: overdue ETD (critical), ETA (warning), overdue invoice (critical after 30 days) and stale draft receipt (warning) factors, order risk, dashboard shipment/payment/aging sections, payments overview, shipment advice and packing-list print totals;
6. Phase 6 isolation and buying-house coordination: rows in all six Phase 6 tables, zero rows for the app role without tenant context and for a second tenant, cross-tenant service denials/empty lists/direct lookup hiding, least-privilege privilege checks and denied DELETEs with deletable allocations/invoice lines, two-factory partial/consolidated shipment with balance shipment and over-shipment denial, invoice linked to both shipments, cross-workspace denial and audit coverage.

The seven Phase 7 integration tests cover:

1. report building blocks: 17-definition catalogue across three families, report-key lookup, filter parsing/normalisation/round-trip, resolved filter summaries and presets, delivery-performance math, per-currency accumulation and zero-filled activity bucket series;
2. unbounded reconciliation: a three-order, two-currency (USD/EUR), two-merchandiser, two-buyer fixture (on-time shipped + partially paid; past-due unshipped + open invoice; in-production with partial shipment, plan/daily report, sample, fabric/trim bookings and open/overdue approvals) asserted against every report table: groupings, quantities, per-currency totals, invoiced/collected/outstanding, shipment value, aging buckets, summary tiles, pending-T&A counts against stored activities and filter option lists;
3. narrowed filters: buyer, date range (per-report natural date field), merchandiser, single order, status, department and search filters, including empty states;
4. screen/export parity and exports: all 17 screen tables equal their export tables, CSV/XLSX/PDF responses with meta header, filter summary and timestamp, per-format `report.exported` audit rows, `report.export_failed` for unknown reports and 401 with no audit row for unauthenticated requests;
5. tenant isolation and permission gates: second workspace isolation, cross-tenant `NOT_FOUND`/404 refusals, `module.reports` feature disable/restore with `FEATURE_NOT_ENABLED` and failure audit row;
6. dashboard delivery signals: on-time and delayed definitions matching the delivery-performance report, drill-down ids resolving to existing orders/activities, pending approval counts and `null` when both linked modules are disabled;
7. platform analytics: SUPER_ADMIN gate via `isPlatformAdmin`, MRR/ARR from monthly and yearly prices normalised to a month × seats, per-currency and per-plan revenue lines, seats, notes and churn window.

The five Phase 8 integration tests cover:

1. mail queue: enqueue normalisation, successful dispatch with provider/message id, linear backoff after a send failure, not-due rows skipped, recovery on retry, terminal FAILED after five attempts and manual requeue;
2. inbound email: reply-address parsing, HMAC verification and forged-signature refusal, INBOUND communication linked to a matching buyer contact with an audit row, and cross-tenant replies that never appear in the receiving workspace;
3. sandbox payments: checkout created from the invoice amount and currency, short payment refused with AMOUNT_MISMATCH, unsigned webhook refused, successful settlement to PAID with a single SUCCEEDED payment, replay idempotency, failed payment leaving a fresh invoice unpaid, and platform-admin-only gateway configuration;
4. manual transfers: submission pinned to the invoice amount and currency, owner verification refused, platform verification settling the invoice, single-shot decisions and rejection audit row;
5. billing job: renewal invoice inside the lead window with a billing email, idempotent re-run, PAST_DUE with a grace window after the due date, and read-only EXPIRED after grace with invoices and workspace intact.

The production build and OpenNext Cloudflare build both pass on this workstation without temporary sandbox flags. The live deployment, Supabase database setup, Hyperdrive bindings and the Workers Free plan CPU limitation are documented in [docs/13-cloudflare-deployment.md](docs/13-cloudflare-deployment.md).

Other useful checks:

```powershell
npm run typecheck
npm run build
node node_modules/typescript/bin/tsc -p tsconfig.test.json
npm run cf:build
npm run preview
```

## Seeded data and UAT caveats

- All six plans are seeded as **zero-USD UAT fixtures** with trial days, seat ranges and quota values. They are not commercial pricing. Replace them through the database/seed configuration before any real billing use.
- The seed creates permissions, features, plans, access policies and the configured platform admin. It does not create a demo company owner. Register company/individual accounts through the UI or use the auth service in a local script.
- Individual workspaces use the `individual_owner` role and do not have team/role/department management. Company workspaces receive the seeded company roles.
- No live payment gateway checkout or self-service subscription upgrade UI exists; billing accounts, invoices and payments are data skeletons, and plan/limit values are managed in the database. CRM/audit exports are CSV; Phase 2 adds PostgreSQL-backed document uploads (10 MB limit, no external object storage or malware scanner) and CSV/XLSX/PDF workflow exports. Phase 3 adds an app scheduler service and HTTP endpoint plus email outbox queueing for reminders/digests, but no managed background cron, live email provider or Redis queue is configured yet.
- Phase 2-6 workflow defaults (product categories, costing templates, T&A templates with 29 standard activities, reminder rules) are provisioned per workspace, not by the global seed. The `storage.gb.max` feature is enforced on every document upload/version (its DB precision is 4 decimal GB; null = unlimited in the seeded fixtures), with `workspace_storage_usage` counters reconciled from `document_versions`; the `orders.active.max` quota is enforced on order confirmation; `notifications.monthly.max` is enforced by the notification scheduler (null = unlimited). Phase 4 adds Phase 4 sample/material dashboards and keeps T&A-derived sample/material cards as fallback; Phase 5 adds production/quality dashboards and combined order risk; Phase 6 adds shipment/payment dashboards, invoice aging and commercial risk, and removes the earlier payments-due placeholder. Phase 5 production and quality actions are gated by the seeded `module.production` and `module.quality` features, and Phase 6 shipment/invoice/payment actions by `module.shipment` and `module.payments`; no Phase 5/6 commercial limits were added. Live email delivery remains an outbox skeleton.

## Documentation

| # | Deliverable | File |
|---|---|---|
| 1 | Project baseline and scope | [docs/00-project-baseline.md](docs/00-project-baseline.md) |
| 2 | System architecture | [docs/01-system-architecture.md](docs/01-system-architecture.md) |
| 3 | Role and permission matrix | [docs/02-rbac-matrix.md](docs/02-rbac-matrix.md) |
| 4 | Factory merchandising workflow | [docs/03-factory-workflow.md](docs/03-factory-workflow.md) |
| 5 | Buying house merchandising workflow | [docs/04-buying-house-workflow.md](docs/04-buying-house-workflow.md) |
| 6 | SaaS subscription architecture | [docs/05-saas-subscription-architecture.md](docs/05-saas-subscription-architecture.md) |
| 7 | Subscription, licence and seat design | [docs/06-license-management.md](docs/06-license-management.md) |
| 8 | Data model and ERD | [docs/07-data-model.md](docs/07-data-model.md) |
| 9 | UI/UX direction and screen map | [docs/08-ui-ux-direction.md](docs/08-ui-ux-direction.md) |
| 10 | Eight-phase delivery roadmap and test gates | [docs/09-delivery-roadmap.md](docs/09-delivery-roadmap.md) |
| 11 | Target folder structure | [docs/10-folder-structure.md](docs/10-folder-structure.md) |
| 12 | Technology and installation requirements | [docs/11-tech-and-installation.md](docs/11-tech-and-installation.md) |
| 13 | Decisions needing sign-off | [docs/12-open-decisions.md](docs/12-open-decisions.md) |
| 14 | Phase 1 implementation report | [docs/phase-1-report.md](docs/phase-1-report.md) |
| 15 | Phase 2 implementation report | [docs/phase-2-report.md](docs/phase-2-report.md) |
| 16 | Cloudflare Workers deployment | [docs/13-cloudflare-deployment.md](docs/13-cloudflare-deployment.md) |
| 17 | Phase 3 implementation report | [docs/phase-3-report.md](docs/phase-3-report.md) |
| 18 | Phase 4 implementation report | [docs/phase-4-report.md](docs/phase-4-report.md) |
| 19 | Phase 5 implementation report | [docs/phase-5-report.md](docs/phase-5-report.md) |
| 20 | Phase 6 implementation report | [docs/phase-6-report.md](docs/phase-6-report.md) |
| 21 | Phase 7 implementation report | [docs/phase-7-report.md](docs/phase-7-report.md) |
| 22 | Phase 8 implementation report | [docs/phase-8-report.md](docs/phase-8-report.md) |

The relational diagram source is [docs/diagrams/gmms.dbml](docs/diagrams/gmms.dbml). The approved visual references live in [design-refs/](design-refs/README.md).

## What happens next

Review the [Phase 1 report](docs/phase-1-report.md), the [Phase 2 report](docs/phase-2-report.md), the [Phase 3 report](docs/phase-3-report.md), the [Phase 4 report](docs/phase-4-report.md), the [Phase 5 report](docs/phase-5-report.md), the [Phase 6 report](docs/phase-6-report.md), the [Phase 7 report](docs/phase-7-report.md), the [Phase 8 report](docs/phase-8-report.md) and the delivered application. Phase 8 is implemented and verified locally in sandbox mode: live email and payment credentials, the production scheduler for the mail, notification-retry and billing job endpoints, and live deployment are the remaining operational steps. Before a live Phase 2-8 deployment, apply the Phase 2-8 migrations/RLS to the production database, address defaults/backfill for existing workspaces and resolve the Cloudflare Workers Free plan CPU limit (see [docs/13-cloudflare-deployment.md](docs/13-cloudflare-deployment.md)).

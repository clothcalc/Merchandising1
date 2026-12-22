# GMMS — Garments Merchandising Management System

**Stage: Phase 1, Phase 2 and Phase 3 implemented and tested locally.** Phase 0 (architecture, workflows, data model, design direction) was approved. Phase 1 is deployed at **https://gmms.clothcalc.workers.dev** (subject to the Cloudflare Workers Free plan CPU limit noted below). Phase 2 and Phase 3 are implemented and verified against the local PostgreSQL database, documented in [docs/phase-2-report.md](docs/phase-2-report.md) and [docs/phase-3-report.md](docs/phase-3-report.md), and have not been deployed live yet. Phase 4 has not started. The eight-phase roadmap is preserved in [docs/09-delivery-roadmap.md](docs/09-delivery-roadmap.md): no phase is skipped, merged or reordered.

GMMS is a subscription-based, multi-tenant SaaS ERP for individual apparel merchandisers, garment manufacturers (factory merchandising) and buying houses. The Phase 1 foundation covers the account, workspace, team, RBAC, subscription and CRM base that every later merchandising module depends on. Phase 2 adds the inquiry-to-order merchandising workflow for both factory and buying-house workspaces. Phase 3 adds T&A management, the daily follow-up log and the in-app reminder/notification system.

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

## Stack as built

| Layer | Phase 1 implementation |
|---|---|
| Runtime | Node.js 24 (`.node-version`, `engines.node >= 20.9`); Cloudflare Workers runtime (`workerd`) via `@opennextjs/cloudflare` 1.21.2 |
| Web | Next.js 15.5.31 App Router, React 19.2.8, strict TypeScript 5.9.3 |
| Styling | Tailwind CSS 3.4.19, local GMMS design tokens and the approved visual language |
| Forms | React Server Actions and `useActionState`, Zod 3.25.76 |
| Database | PostgreSQL 17.6 locally; Supabase PostgreSQL 17 in production; Prisma 6.19.3 with the `@prisma/adapter-pg` driver adapter (per-request clients on Workers, Cloudflare Hyperdrive in production) |
| Auth | Custom database sessions and opaque tokens; Argon2id via pure-JavaScript `@noble/hashes` (Workers-compatible, PHC-format hashes compatible with earlier `@node-rs/argon2` hashes) |
| Tests | `node:test` integration suites (Phase 1, Phase 2 and Phase 3) compiled with TypeScript and run against a real PostgreSQL database |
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

3. Ensure the `gmms` and `gmms_test` databases exist, with the `gmms_app` role created before migrations. Apply the Phase 1, Phase 2 and Phase 3 migrations (including the RLS migrations) with `npm run db:deploy` (or the repository's `.local/setup-db.sql` and `psql` workflow on Windows when Prisma CLI process spawning is restricted).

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

The script compiles all three integration suites to `.test-dist` and runs `phase1.integration.test.js`, then `phase2.integration.test.js`, then `phase3.integration.test.js` in one process with `--env-file=.env.test`. This avoids test runner child-process isolation in the Windows sandbox. On a normal workstation the same script works with Node 24; use Node 20.6+ for `--env-file`.

Current verified result (2026-12-22):

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed (includes legacy Argon2id hash compatibility) |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Phase 3 integration suite | 7 tests passed, 0 failed |
| Application typecheck | 0 errors |
| Next.js production build (`npm run build`) | Passed; all application routes and `POST /api/jobs/notifications` compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed after Phase 3; worker saved to `.open-next/worker.js` |
| Workers runtime preview (`workerd`) | Phase 1: 34 signed-in route checks and login → dashboard → buyer-creation Server Action passed. Phase 2 and Phase 3 have not yet been HTTP-smoke-tested in `workerd` |
| Live Cloudflare deployment (`https://gmms.clothcalc.workers.dev`) | Phase 1 deployed with dedicated Supabase project `gmms` (`yaklmsdsveaxucrhnyoi`) + Hyperdrive. Live registration, email verification, dashboard, team pages and buyer creation verified; buyer detail, CSV exports and other requests intermittently hit Workers Free plan CPU error 1102/503 (Workers Paid required). Phase 2 and Phase 3 are local only and not deployed |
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
- Phase 2/3 workflow defaults (product categories, costing templates, T&A templates with 29 standard activities, reminder rules) are provisioned per workspace, not by the global seed. The `storage.gb.max` feature is seeded for future document storage enforcement but is not currently checked by uploads; the `orders.active.max` quota is enforced on order confirmation; `notifications.monthly.max` is enforced by the notification scheduler (null = unlimited in the seeded fixtures). Dashboard "Payments due" is a placeholder until Phase 6, and sample/material/production/inspection dashboard widgets are derived from T&A sections/dates until their dedicated Phase 4-5 modules exist. Live email delivery remains an outbox skeleton.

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

The relational diagram source is [docs/diagrams/gmms.dbml](docs/diagrams/gmms.dbml). The approved visual references live in [design-refs/](design-refs/README.md).

## What happens next

Review the [Phase 1 report](docs/phase-1-report.md), the [Phase 2 report](docs/phase-2-report.md), the [Phase 3 report](docs/phase-3-report.md) and the delivered application. Phase 4 (samples, fabric, trims and materials) starts only after explicit Phase 3 approval and does not begin automatically from this report. Before a live Phase 2/3 deployment, apply the Phase 2 and Phase 3 migrations/RLS to the production database, address defaults/backfill for existing workspaces and resolve the Cloudflare Workers Free plan CPU limit (see [docs/13-cloudflare-deployment.md](docs/13-cloudflare-deployment.md)).

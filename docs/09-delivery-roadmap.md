# 09 — Delivery roadmap and phase gates

**Status:** Draft for review.  
**Rule:** The eight phases run in this order. They are not skipped, merged, or removed. Subscription work is integrated into the phases as required by the brief.

No phase begins with production code until the preceding phase has been accepted. Each phase ends with a report containing what was built, completed features, database changes, how to test, known limitations, updated documentation, and regression results for earlier modules.

## Phase overview

| Phase | Name | Primary outcome | Subscription work integrated |
|---|---|---|---|
| 1 | Authentication, User Management, Company Setup, Buyer and Factory Management | Secure identity, individual and company workspaces, RBAC, license data structures, buyers/factories/suppliers | Individual/company architecture, subscription ownership, tenancy, license structure, subscription and billing data models, entitlement service boundary |
| 2 | Inquiry Management, Costing, Quotation, and Order Management | Working demand-to-order workflow | Plan-based feature permissions, subscription limits, workspace access rules, trial management |
| 3 | T&A Management, Daily Follow-up, and Notification System | Daily operating rhythm and automated reminders | Plan limits on active orders and notifications; trial/billing-state display |
| 4 | Sample Management, Fabric, Trims, and Material Follow-up | Product development and material readiness execution | Feature gates, storage and usage tracking, company license management |
| 5 | Production Monitoring and Quality Management | Production and quality execution | Continued access enforcement, seat checks, quota checks |
| 6 | Shipment, Commercial Documentation, and Payment Follow-up | Fulfilment and receivables tracking | Access enforcement, storage tracking, license/seat behavior at scale |
| 7 | Reports, Analytics, and Management Dashboard | Decision support and exports | Subscription analytics, revenue reports, customer analytics |
| 8 | Email Integration, Advanced Notifications, and Optimization | Connected, production-ready platform | Payment gateway integration, monthly/yearly billing, auto-renewal, webhooks, billing notifications, subscription invoice generation, final subscription testing |

## Phase 1 — Authentication, user management, company setup, buyers and factories

### Outcomes
- Email/password registration (individual) and company registration (company admin + company workspace).
- Personal workspace and company workspace creation; workspace switcher.
- Member invitation, acceptance, role assignment, department assignment, suspension, removal, seat reservation and assignment.
- RBAC with configurable roles; platform roles separate.
- Buyers, contacts, factories, contacts, suppliers, contacts, communications (basic CRUD linked to CRM records).
- Workspace and membership data isolation enforced by application guards and RLS.
- Subscription architecture: plans, plan versions, features, prices, subscriptions, license seats, billing account, invoice/payment skeletons, entitlement service, subscription event history. No live gateway checkout.
- Account/security essentials: email verification, password reset, login throttling, session revocation, audit logs for identity and admin changes.

### Delivered tests
- Registration/login/reset/session revocation.
- Invite/accept/seat consumption/seat release/transfer/last-owner protection.
- Permission matrix for seeded roles; custom role behavior.
- Tenant isolation: direct URL/id tampering across workspaces rejected; no cross-tenant list/search/export/upload leakage.
- Buyer/factory/supplier CRUD, duplicate detection, archive behavior, contact constraints.
- Entitlement evaluations for active, trial, grace, expired states using seeded test plan configurations (test fixtures only; no real prices in code).

### Exit gate
- A company can register, invite users within its licensed seats, create buyers/factories/suppliers, assign roles, and see only its data.
- An individual can register separately and use a private personal workspace.
- No Phase 2 workflow screens are enabled beyond placeholders that clearly state “available in Phase 2”.

## Phase 2 — Inquiry, costing, quotation, and order

### Outcomes
- Inquiry creation and lifecycle, tech pack and document uploads linked to inquiries.
- Costing templates, costing sheets, immutable versions, cost lines, revisions, approvals, PDF/Excel export.
- Quotations, versions, negotiation history, validity, approval, acceptance, conversion to order.
- Factory quotations for buying-house sourcing, cost/lead-time comparison, buyer quotation preparation, commission/service charge/margin fields.
- Order confirmation, buyer PO data, revisions, color/size breakdowns, production order creation, factory allocation (buying-house mode), factory PO numbers.
- Automatic order timeline from inquiry to order; audit entries.
- Subscription work: enforce module/feature permissions and relevant limits on inquiry/quotation/order actions; trial state and upgrade prompts; active-order limit behavior with clear accounting.

### Exit gate
- A complete tested path: inquiry -> costing version -> quotation -> negotiation -> accepted quotation -> order -> auto production order (factory mode) or factory allocations (buying-house mode), with revision history and denial of unauthorized/over-limit transitions.
- Existing Phase 1 tests still pass.

## Phase 3 — T&A, daily follow-up, and notifications

> **Implementation status (2026-12-22):** Implemented and verified locally against local PostgreSQL (Phase 3 integration suite 7/7; Phase 1 7/7 and Phase 2 5/5 regression suites still pass; typecheck, Next.js production build and OpenNext Cloudflare build pass). Not yet applied/deployed to the live Supabase/Cloudflare environment. See [phase-3-report.md](phase-3-report.md).

### Outcomes
- T&A templates by product category; 29 standard seeded activities; configurable offset basis and dependencies.
- Order-wise T&A generation per production order with planned/revised/actual dates, responsible person, department, status, priority, delay reason, remarks, attachments, buyer approval state.
- Calendar, Gantt, list, and timeline views from the same data; planned vs actual; delay calculations; critical-path risk flagging.
- Daily follow-up side sheet and activity log; immutable history with supersedes corrections; automatic order timeline entries.
- Dashboard: today, overdue, approvals waiting, sample deadlines, material delays, production delays, upcoming inspections/shipments, payments due, orders at risk, quick actions.
- In-app notifications, email adapter skeleton, notification preferences, reminder rules, scheduler/worker, escalation hooks; daily digest jobs.
- Subscription work: notification quota, feature gates, remaining-limit messaging.

### Exit gate
- A merchandiser can log in and get an accurate daily worklist for assigned orders.
- T&A dates in list, calendar, and Gantt agree; overdue states and delay calculations match test fixtures.
- Follow-ups are not overwritten; corrections preserve old entries and order timeline shows the history.
- Reminder jobs are idempotent and tenant-safe.
- Earlier phases still pass.

## Phase 4 — Samples, fabric, trims, and materials

> **Implementation status (2026-12-22):** Implemented and verified locally against local PostgreSQL (Phase 4 integration suite 6/6; Phase 1 7/7, Phase 2 5/5 and Phase 3 7/7 regression suites still pass; typecheck, Next.js production build and OpenNext Cloudflare build pass). Not yet applied/deployed to the live Supabase/Cloudflare environment. See [phase-4-report.md](phase-4-report.md).

### Outcomes
- Sample categories and lifecycle: request, due, completion, submission, resubmission, approvals, rejection reasons, revisions, courier/tracking, photos/documents.
- Lab dip rounds and buyer decision tracking.
- Fabric booking and supplier follow-up; delivery records; inspection/test status; shortage and in-house tracking.
- Trim categories, booking, approvals, production, inspection, delivery, shortage; partial deliveries.
- Buyer approval requests covering fit, size set, PP, shipment sample, fabric, trim, lab dip, artwork, print, embroidery; approval deadlines and revision history.
- Material/Mills/Trims dashboards and related reports.
- Subscription work: storage enforcement for sample photos and documents, document count/storage counters, feature checks, license-seat behavior for sample coordinators.

### Exit gate
- Sample approvals and lab dips block/warn T&A activities appropriately.
- Partial fabric and trim deliveries reconcile totals; shortages update status and dashboard.
- Storage/usage counters reconcile with actual document versions.
- Earlier phases still pass.

## Phase 5 — Production and quality

> **Implementation status (2026-12-22):** Implemented and verified locally against local PostgreSQL (Phase 5 integration suite 5/5; Phase 1 7/7, Phase 2 5/5, Phase 3 7/7 and Phase 4 6/6 regression suites still pass; typecheck, Next.js production build and OpenNext Cloudflare build pass). Not yet applied/deployed to the live Supabase/Cloudflare environment. See [phase-5-report.md](phase-5-report.md).

### Outcomes
- Production plans, cutting/sewing/finishing/packing plans and daily reports; line allocation; efficiency, target vs actual, WIP, downtime/delay reasons; production charts.
- Quality inspections (fabric, trims, inline, midline, final); AQL, sample size, pass/fail; defect details; corrective actions, due dates, status, re-inspection; report attachments.
- Order risk rules that combine T&A, approvals, materials, production, and failed inspection.
- Subscription work: enforcement hardening across production and quality actions, usage/limits checks, seat scope.

### Exit gate
- Daily production totals and efficiency calculations match fixtures; cumulative output and WIP reconcile.
- Failed inspections flag order risk and create corrective actions in workflow.
- Role scope prevents merchandising-only roles from approving QC results.
- Earlier phases still pass.

## Phase 6 — Shipment, commercial documentation, and payment follow-up

> **Implementation status (2026-12-22):** Implemented and verified locally against local PostgreSQL (Phase 6 integration suite 6/6; Phase 1 7/7, Phase 2 5/5, Phase 3 7/7, Phase 4 6/6 and Phase 5 5/5 regression suites still pass; typecheck, Next.js production build and OpenNext Cloudflare build pass). Not yet applied/deployed to the live Supabase/Cloudflare environment. Delivered under the slimmed option C scope: forwarder master data and certificate-of-origin links are deferred to a later phase. See [phase-6-report.md](phase-6-report.md).

### Outcomes
- Forwarders, shipment plans, bookings, ETD/ETA, ex-factory, cargo handover, actual shipment, container/BL, multi-shipment orders, shipment allocations, short/excess/balance calculations.
- Commercial invoices, packing lists, shipping documents, certificate of origin links, document versions.
- Payment follow-up: advance/balance receipts, outstanding, due dates, aging, notes, attachments.
- Buying-house shipment coordination across factories; buyer shipment confirmation record.
- Subscription work: access enforcement for commercial roles, storage/usage checks, license reporting.

### Exit gate
- An order with multiple production orders can have partial/consolidated shipments without breaking quantity totals.
- Invoice outstanding amounts match receipts; over-shipment requires an approved exception.
- Documentation versioning and permissions work.
- Earlier phases still pass.

## Phase 7 — Reports, analytics, and management dashboard

> **Implementation status (2026-12-23):** Implemented and verified locally against local PostgreSQL (Phase 7 integration suite 7/7; Phase 1 7/7, Phase 2 5/5, Phase 3 7/7, Phase 4 6/6, Phase 5 5/5 and Phase 6 6/6 regression suites still pass; typecheck, Next.js production build and OpenNext Cloudflare build pass). No new migrations were required. Not yet applied/deployed to the live Supabase/Cloudflare environment. See [phase-7-report.md](phase-7-report.md).

### Outcomes
- Management reports: buyer-wise orders, factory-wise orders, merchandiser performance, delivery performance, on-time shipment percentage, delayed orders, pending T&A.
- Merchandising reports: daily/weekly/monthly activity, pending approvals, sample, fabric, trims, production, shipment.
- Commercial reports: order value, buyer-wise sales, outstanding payments, shipment value, collection status.
- Filters by date, buyer, factory, merchandiser, order, department, status; Excel and PDF exports with filter summary and timestamp.
- Management dashboard with risk and delivery signals.
- Subscription work: Super Admin analytics — MRR, ARR, revenue, active/expired/trial/cancelled subscriptions, customer mix, growth, churn, trial conversion, revenue by country, popular plans.

### Exit gate
- Report totals reconcile with source transactions across filters and exports.
- Excel/PDF exports are generated server-side with selected filters and tenant permissions.
- MRR/ARR/revenue definitions agree between dashboard and exports.
- Earlier phases still pass.

## Phase 8 — Email integration, advanced notifications, optimization, and payment go-live

> **Implementation status (2026-12-23):** Implemented and verified locally against local PostgreSQL (Phase 8 integration suite 5/5; Phase 1 7/7, Phase 2 5/5, Phase 3 7/7, Phase 4 6/6, Phase 5 5/5, Phase 6 6/6 and Phase 7 7/7 regression suites still pass; typecheck, Next.js production build and OpenNext Cloudflare build pass). Two migrations added (`20261223000000_phase8_billing_email`, `20261223001000_phase8_rls`). Payment gateways run in SANDBOX mode by default; LIVE mode reads credentials only from environment variables and is not yet activated. Not yet applied/deployed to the live Supabase/Cloudflare environment. See [phase-8-report.md](phase-8-report.md).

### Outcomes
- Provider-agnostic email sending; inbound email association to buyers/factories/orders where provider capability allows; communication history links.
- Advanced notifications and manager escalation; configurable reminder rules; optional WhatsApp adapter where a supported provider is contracted; delivery retries and failure handling.
- Payment gateway go-live: Stripe, PayPal, SSLCOMMERZ, bKash, Nagad, manual bank transfer; checkout, renewal attempts where supported, webhook verification/idempotency, billing notifications, subscription invoice generation, dunning/grace automation; gateway availability by country/currency.
- Performance optimization: query/index review, slow-query analysis, queue tuning, Gantt/report performance.
- Security review: tenant isolation audit, authorization tests, dependency/secret scan, headers/CSP, rate limits, file scan, backup/restore drill.
- Database optimization and migration review.
- Final testing: regression, E2E critical flows, load smoke test, payment sandbox tests, support-access drill.
- Production deployment preparation: environment matrix, backup policy, monitoring, runbooks, release checklist.

### Exit gate
- Production-readiness checklist signed off.
- Payment sandbox and billing automated tests pass, including webhook replay/idempotency, failure -> grace -> expiry, renewal, upgrade/downgrade, manual transfer verification.
- Security review has no unresolved critical/high tenant-isolation or authorization findings.
- All phase regression suites pass.

## Cross-cutting controls enforced in every phase

- Server-side validation on every command and route.
- Tenant isolation and RLS tests for every new table/route.
- Permission tests for every role-sensitive action.
- Audit and timeline records for important changes.
- Idempotency and transaction boundaries for money, approvals, invitations, order conversion, and jobs.
- No hardcoded subscription prices or business limits.
- No automatic data deletion on subscription expiry.
- Responsive design checks for phone, tablet, desktop at each phase's UI entry points.
- Documentation update before the phase report.
- Explicit approval gate before the next phase.

## Testing strategy (summary)

1. **Unit tests** for calculations: costing, FOB, margin, T&A delay, critical path, quota usage, invoice outstanding, shipment balances, discount/proration, seat availability.
2. **Integration tests** against a real PostgreSQL instance for every repository/service and route: transaction, constraint, RLS, and audit behavior.
3. **Tenant-isolation suite** that runs against every table and entity route with a second workspace, verifying read, list, search, update, delete/archive, export, file, and notification paths.
4. **Authorization suite** for role/permission matrix plus subscription-state combinations. Test the “role allows but plan denies” and “plan allows but role denies” intersections.
5. **E2E browser tests** using Playwright for each phase's primary journey: company registration, invite/accept, buyer creation, inquiry-to-order, T&A/follow-up, sampling/materials, production/QC, shipment/payment, reports, billing sandbox.
6. **Regression** run of all previous phase suites at every gate.
7. **UAT scripts** with realistic apparel data; user acceptance is part of gate approval.

## Assumptions and constraints

- Phase estimates will be produced after Phase 0 decisions are approved and the environment/provider accounts are known. No calendar promise is hidden in this roadmap.
- Phase 1 can start with local services only. Payment/email provider accounts are needed later (Phase 8; email skeleton earlier).
- If a requested change affects an earlier phase's data model or permissions, it is recorded as a change request, implemented with regression tests, and noted in the next phase report rather than silently folded into the current phase.

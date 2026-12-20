# 01 — System architecture

**Status:** Draft for review. This document defines the boundaries for all eight phases.

## 1. Architecture in one view

~~~text
Browser (desktop / tablet / mobile)
        |
        v
Next.js App Router (React Server Components + Server Actions)
  - auth session
  - workspace resolution
  - entitlement checks
  - UI
        |
        |  Route Handlers (/api/*) for webhooks, integrations, uploads, and REST
        v
Application services and domain policies
  - tenant-scoped repositories
  - RBAC + plan entitlements
  - transactions + audit
        |
        +----------------------------+-----------------------------+
        |                            |                             |
        v                            v                             v
PostgreSQL (Prisma + RLS)       Redis + BullMQ worker        S3-compatible storage
  shared schema, tenant keys       reminders, billing,           documents + signed URLs
  append-only audit/history        emails, exports
        ^                            |
        |                            +--> Email provider
        +----------------------------+--> Payment gateways + webhooks
                                      +--> Optional WhatsApp adapter
~~~

The web app and worker are separate processes from the same repository. Both run on Node runtime. The web app never waits on long jobs; a database transaction records the intent and the worker delivers it.

## 2. Stack decisions

| Area | Decision | Reason |
|---|---|---|
| Web | Next.js App Router, React, TypeScript strict mode | Server-rendered ERP shell, fast data entry, typed server boundaries |
| Styling | Tailwind CSS with a local design-token layer and accessible primitives | Consistent product UI; no duplicated ad-hoc CSS |
| Data access | PostgreSQL + Prisma ORM + SQL migrations | Relational integrity, typed access, migration control |
| Tenant safety | workspaceId on every tenant record + application guard + Postgres RLS | Defence in depth against IDOR and accidental cross-tenant queries |
| Auth | Auth.js with credentials provider and database sessions; Argon2id password hashes | Revocable sessions, secure cookies, optional second factors later |
| Validation | Zod at every command/API boundary | One validation contract shared by UI and server |
| Tables/forms | TanStack Table, React Hook Form | Large filterable tables and fast data entry |
| Charts | Recharts plus purpose-built SVG/CSS charts for Gantt and floor views | Consistent, accessible visuals without a heavy dashboard framework |
| Exports | ExcelJS for XLSX; React PDF or Playwright-based HTML-to-PDF for PDF | Server-generated, branded, repeatable exports |
| Queue | BullMQ + Redis | Reliable delayed jobs, retries, schedulers, escalation |
| Files | S3-compatible storage; metadata in Postgres; short-lived signed URLs | Cloud-portable, no files on app disk |
| Email | Provider adapter; Resend as initial default, Mailpit locally | Swap providers without touching domain code |
| Payments | Provider adapter interface: Stripe, PayPal, SSLCOMMERZ, bKash, Nagad, manual bank transfer | Location-aware gateways and webhook verification |
| Search | PostgreSQL full-text and trigram indexes; planned index tuning | Enough for initial scale; avoids a second search service |
| Testing | Vitest + Testing Library, integration tests against Postgres, Playwright for critical flows | Unit, data-isolation, and real browser coverage |
| Deployment | Container-ready Node web + worker; managed Postgres, Redis, object storage; region close to users | Portable deployment and background processing |

The exact provider choices are in [11-tech-and-installation.md](11-tech-and-installation.md). They are replaceable through adapters.

## 3. Multi-tenancy and isolation

### 3.1 Tenant boundary

The workspace is the tenant. Platform-owned tables (plans, gateway settings) have no workspace. Identity tables can be cross-workspace (users). Every operational table has workspace_id, including children that could otherwise infer it.

Examples: a T&A activity gets workspace_id even though its production_order_id implies it. This makes RLS, indexes, bulk export, and deletion safeguards direct and uniform.

### 3.2 Request flow

1. Authenticate the session.
2. Resolve the selected workspace from the route and prove active membership.
3. Verify that workspace type and operating mode are permitted by the active subscription entitlement.
4. Begin a database transaction with the tenant context set: select set_config('app.workspace_id', workspace_id, true).
5. Execute application service queries through the tenant-scoped Prisma transaction.
6. Verify record ownership and role permission before mutation.
7. Write the domain change, audit log, timeline event, and any outbox/notification record in the same transaction.
8. Commit. Queue email/reminder work only after commit.

If any step fails, the transaction rolls back and no partial history is written.

### 3.3 RLS policy pattern

- Tenant tables have RLS enabled.
- A policy allows rows where workspace_id = current_setting('app.workspace_id', true)::uuid.
- The application role has no BYPASSRLS.
- Platform jobs that must scan across workspaces use a separate narrowly scoped database role and service function. That role is never used by normal user requests.
- SUPER_ADMIN reads through explicit platform services, not by inheriting tenant-wide SELECT.
- Support access uses a grant that scopes and logs the exact workspace and permission set.

### 3.4 Query and storage safety

- Every repository method accepts a workspace context and never accepts an arbitrary workspace_id from the client.
- IDs are UUIDs; display references such as INQ-2026-0418 and ABC-2026-001 are separate human-facing codes.
- Uploads are written under a storage prefix derived from the resolved workspace id, not from user-provided paths.
- Signed document URLs are short-lived and issued only after a record-permission check.
- Search queries are scoped by workspace before text matching.
- Exports and printed reports use the same tenant guard as screen queries.
- Cross-tenant access attempts are rejected and logged as security events, not silently ignored.

## 4. Authentication and authorization

- Email/password registration for individuals; company registration creates a company admin and a company workspace.
- Company admins invite employees, assign roles, deactivate memberships, and manage licenses. Invitations create a reservation against a free license seat.
- Sessions are database-backed, HTTP-only, Secure (in production), SameSite=Lax cookies, rotated on login and privilege change.
- Authorization is checked on the server for every query and mutation. UI permission checks only control presentation.
- Roles are workspace-scoped and configurable. System role templates are seeded into a workspace and may be edited or copied into custom roles.
- Platform roles are separate from workspace roles. A platform support user cannot open a tenant workspace without a support grant.
- An access check resolves: active membership + role permissions + workspace status + subscription entitlement + resource ownership. All five must pass.
- The detailed matrix is [02-rbac-matrix.md](02-rbac-matrix.md).

## 5. Subscription and entitlement enforcement

Billing records and access decisions are separate concerns:

- Billing answers: what was sold, what is due, what was paid, and what is the subscription state?
- Entitlements answer: can this workspace perform this operation right now?

The server evaluates entitlement on each request from a server-side policy, not only from a cached plan name:

~~~text
allow(workspace, feature, quantity = 1)
  if subscription state is ACTIVE or TRIALING: use current plan entitlements
  if status is GRACE or PAST_DUE: use frozen entitlements until grace_ends_at
  if expired/cancelled-at-period-end and period ended: read-only/export policy
  verify module access, quota, license seat, and role permission
  return ALLOW, DENY, or LIMIT_REACHED with a safe next action
~~~

- Plan features and limits come from PlanFeature rows seeded by Super Admin configuration. No price, seat limit, storage limit, or order limit is written into application code.
- Seat licences and active employees are checked separately. A subscription may be active while an invitation is blocked because the workspace has no free seat.
- Grace-period behavior is a configurable platform policy. Data is never auto-deleted on expiry.
- Upgrade/downgrade uses a subscription change record; proration policy is configurable and billing integration lands in Phase 8.
- Detailed design: [05-saas-subscription-architecture.md](05-saas-subscription-architecture.md) and [06-license-management.md](06-license-management.md).

## 6. Module boundaries

~~~text
Identity & tenancy     users, workspaces, memberships, roles, permissions, invitations
Billing & plans        plans, prices, features, subscriptions, licenses, invoices, payments
CRM                    buyers, factories, suppliers, contacts, communications
Demand                 styles, inquiries, RFQs, costing, quotations, negotiations
Ordering               commercial orders, production orders, allocations, revisions
Planning               T&A templates, T&A plans/activities, dependencies, delay analysis
Execution              follow-ups, samples, lab dips, fabric, trims, production reports
Quality                inspections, defects, corrective actions, re-inspection
Logistics & finance    shipments, forwarders, commercial invoices, receipts
Documents              document records, versions, links, upload history
Engagement             approvals, notifications, preferences, reminder rules
Audit & reporting      audit logs, timeline events, management reports, platform analytics
~~~

Each module owns its data and exposes application services. Cross-module writes happen through services in one transaction, not by reaching into another module's tables from a route handler.

## 7. Background work

Use an outbox pattern for reliability: a business transaction writes a queued job record, then a worker claims and processes it. Jobs are idempotent and carry workspace_id.

Job families:

- T&A deadline and overdue reminders.
- Buyer approval chase and escalation.
- Sample submission deadlines and approval chases.
- Fabric/trim delivery and shortage reminders.
- Production delay and inspection reminders.
- Shipment and payment-due reminders.
- Subscription renewal reminders, trial ending, grace expiry, invoice generation, payment retries, failed-payment notices.
- Daily merchandiser digest and management escalation.
- Export generation and document processing.

Each job checks the current authorization/business state at execution time. A stale job never grants access or charges a card merely because it was queued earlier.

## 8. Documents and files

- Create a Document record and immutable DocumentVersion for each uploaded file.
- Storage key: workspace_id/document_id/version_id/file; never trust original filenames.
- Record size, MIME type, checksum, uploader, timestamp, and scan status.
- Enforce storage quota from plan features at upload time using usage counters and the actual sum of versions.
- Use a short-lived signed download URL after permission and link checks.
- Link documents to buyers, inquiries, orders, production orders, samples, shipments, approvals, and other records with DocumentLink.
- Preview PDFs/images in-app where possible; otherwise provide controlled download.
- Future versions add a new DocumentVersion; historical versions remain available for audit.

## 9. Search and reporting

**Global search** covers workspace-scoped buyer, factory, supplier, style, PO, internal order, inquiry, production order, invoice, document name, and fabric reference. Postgres ILIKE plus trigram indexes handles names and codes; tsvector indexes cover document titles and long text. Search results always show the record type and are permission-filtered before returning.

**Reports** are generated from read models or SQL queries scoped to the workspace, with filters for date, buyer, factory, merchandiser, order, department, and status. Exports are generated with the same service as the on-screen report and include a generated timestamp and filter summary. Heavy report export runs asynchronously through the worker.

## 10. Payment architecture

Payment gateway integrations arrive in Phase 8, but the boundaries exist now:

- Payment provider adapters implement create-checkout, verify-webhook, capture/refund where supported, and normalize status.
- Webhook events are stored before processing, deduplicated by provider + event ID, signature-verified, and processed idempotently.
- Subscription invoices, invoice lines, payments, refunds, manual bank-transfer submissions, and gateway settings are database records.
- Raw card data never touches GMMS servers or database. Only provider references, brand, last four digits, and expiry metadata may be stored.
- Gateway availability is config-driven by billing country and currency.
- Manual bank transfer requires proof upload and an authorized verifier.

## 11. Error handling and observability

- Expected errors are typed: validation, unauthorized, forbidden, not found, limit reached, conflict, and gateway failure.
- APIs return stable machine-readable codes with safe human messages. Stack traces and provider secrets never reach the browser.
- Every request has a request ID; domain events and audit logs carry it.
- Structured logs include workspace id, user id (when safe), action, duration, and outcome. Sensitive values are redacted.
- Idempotency keys are required for payment and webhook actions; order conversions and approvals use optimistic concurrency checks.
- Database backups, restore drills, and migration rollback procedures are part of Phase 8 preparation.

## 12. Deployment posture

- Local: Docker Compose for Postgres, Redis, MinIO, Mailpit; Next.js web and worker on host Node.
- Staging and production: managed Postgres with RLS, managed Redis, S3-compatible bucket, web and worker containers, TLS, secret manager, automated backups.
- Production web and worker run under separate service accounts and separate database roles.
- Cron-style scheduler is in the worker, not in a browser or user request.
- A migration must be backward-compatible during deploy windows; destructive changes require a backup and explicit approval.

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Cross-tenant leakage through a missed filter | Consistent workspace context + RLS + isolation test suite for every entity and route |
| Subscription state leaks into business logic | A single entitlement service; all gates call it; no plan-name checks in components |
| T&A complexity makes the UI unusable | Server-computed status/delay summaries, template-driven activities, calendar/Gantt/list projections of the same data |
| Buying-house allocations fragment order truth | Explicit commercial Order + ProductionOrder hierarchy; totals always recomputed from allocations and validated |
| Timezone and date drift | Calendar dates for commitments, timestamptz for events, workspace timezone for display and reminder scheduling |
| Expensive Gantt/report queries | Derived summary tables or materialized read models introduced only after measured need; indexed by workspace and date |
| Background job duplication | Idempotent jobs, provider event dedupe, explicit processing state and retries |
| Payment gateway variance | Adapter interface and normalized payment records; provider-specific logic isolated |
| Data loss on expiry/cancellation | No automatic purge; read-only/export mode; retention policy is a documented separate decision |

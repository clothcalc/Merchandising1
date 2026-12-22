# Phase 3 implementation report - T&A, daily follow-up and notifications

**Status:** Phase 3 implemented, verified locally and submitted for review. Phase 1 remains deployed live at `https://gmms.clothcalc.workers.dev`; Phase 2 and Phase 3 have been verified against the local PostgreSQL database and have not been applied or deployed to the live Supabase/Cloudflare environment yet. **Update (2026-12-22):** Phase 4 (samples, buyer approvals, lab dips, fabric and trims) was subsequently implemented and verified locally; see [phase-4-report.md](phase-4-report.md). **Update (2026-12-22):** Phase 5 (production plans/reports, quality inspections/defects and combined order risk) was also implemented and verified locally; see [phase-5-report.md](phase-5-report.md). **Update (2026-12-22):** Phase 6 (shipments, commercial documents and payment follow-up) was also implemented and verified locally; see [phase-6-report.md](phase-6-report.md).
**Date:** 2026-12-22
**Scope source:** Phase 3 outcomes and exit gate in [09-delivery-roadmap.md](09-delivery-roadmap.md), with the workflow designs in [03-factory-workflow.md](03-factory-workflow.md) and [04-buying-house-workflow.md](04-buying-house-workflow.md).

## 1. Outcome

Phase 3 adds the daily operating rhythm on top of the Phase 2 order workflow:

- **T&A templates:** per-workspace global and product-category templates, each seeded with the 29 standard garment T&A activities, with configurable offset basis (`ORDER_CONFIRMATION`, `SHIPMENT_DATE`, `DELIVERY_DATE`), offsets, durations, departments, priority, critical-path flag, buyer-approval requirement and dependency graph. Template lines are validated for duplicate codes, self-dependencies, unknown dependencies and cycles.
- **Order-wise T&A plans:** plans are generated per production order automatically on factory-mode order confirmation, on buying-house factory allocation, and are regenerated when the production order/order schedule changes. Activities store planned, revised and actual dates, responsible member, department, status, priority, delay reason, remarks, attachment document and buyer approval state.
- **Unified views and risk:** list, calendar, Gantt and timeline projections are derived from the same activity records and date calculations (`tna-calc.ts`), so dates and derived statuses agree across views. Delay days, late completion and critical-path shipment risk are computed server-side.
- **Daily follow-up log:** append-only entries tied to orders and optionally production orders, with category, subject, discussion, person contacted, next action, next follow-up date, responsible member and attachment. Corrections create a new entry that supersedes the previous one; the supersession chain is preserved and the original rows are immutable.
- **Dashboard:** daily T&A worklist (today/overdue/upcoming), buyer approvals waiting, sample deadlines, material delays, production/quality delays, upcoming inspections and shipments from T&A data, orders at risk (computed critical-path/shipment risk), follow-up worklist, unread notifications with quota status, quick actions, and an explicit placeholder for payments due until Phase 6.
- **Notifications:** in-app inbox, read/unread actions, per-user preferences, configurable reminder rules, idempotent scheduler/worker, reminder and escalation delivery, email adapter skeleton through the existing mail outbox, daily digest jobs, delivery log and monthly quota enforcement with remaining-limit messaging.
- **Subscription and control gates:** `module.tna`, `module.notifications`, `notifications.monthly.max` (database plan feature), permissions for T&A/follow-up/notification actions, workspace mode boundaries, audit and timeline entries, and tenant/RLS protections on every new table.

## 2. Delivered features

### 2.1 T&A templates and defaults

- New tables `tna_templates` and `tna_template_lines` with per-workspace template name uniqueness, category validation inside the tenant, active/system flags and ordered activity lines.
- Seed catalogue `TNA_STANDARD_ACTIVITIES` contains 29 standard activities (from order confirmation and tech pack through BOM, fabric/trims booking, lab dips, samples, approvals, cutting, sewing, finishing, packing, inspection, shipment and documents) with section, department, offset basis/days, duration, critical flag, buyer-approval flag, default priority and dependencies.
- Workspace provisioning (and lazy ensure for existing workspaces) creates one global template plus one category-adjusted template for each seeded product category (`WOVEN`, `KNIT`, `SWEATER`, `OUTERWEAR`, `WORKWEAR`, `BAGS_CAPS`). Category templates adjust shipment-based offsets while keeping activity codes and dependencies consistent.
- Template create/update/activate/deactivate with server-side validation. Dependency cycles, self-dependencies, unknown dependencies, duplicate codes and empty line sets are rejected (`VALIDATION_ERROR`); duplicate names return `TNA_TEMPLATE_NAME_TAKEN`; template permission requires `tna.manage_template` (owner/manager roles).
- Plan generation resolves the active template by the order's product category, falling back to the active global template. Regeneration accepts an explicit active template id (`TNA_TEMPLATE_INACTIVE` for inactive templates).

### 2.2 T&A plans, calculations and board

- `tna-calc.ts` provides pure date helpers and `computeActivityView` / `computeTnaRisk` / `applyRiskToViews`:
  - base status `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`; derived status `NOT_SCHEDULED`, `OVERDUE`, `DUE_TODAY`, `IN_PROGRESS`, `UPCOMING`, `COMPLETED`, `SKIPPED`;
  - effective date uses revised date when present, otherwise planned date; delay days use late completion days for completed work and overdue days for open work;
  - risk propagation respects planned gaps, projects finish dates along dependencies and flags critical activities that are overdue or projected after shipment as blocking (`CRITICAL`), while non-critical overdue work produces a warning without flagging the critical path.
- Plan generation (`generateTnaPlanInTx`) is hooked into:
  - factory-mode `confirmOrder` after the automatic production order is created;
  - buying-house `allocateProductionOrder` for each factory production order;
  - `updateProductionOrder` / order schedule changes through `regenerateTnaPlanInTx`.
- Regeneration preserves existing status, actual dates, revised dates, remarks, delay reasons, attachments and approval states, recalculates planned dates from the current template offsets and records `TnaActivityChange` rows plus `TNA_PLAN_REGENERATED` timeline/audit entries. Switching to a template that drops activities marks removed open activities `SKIPPED` with `REGENERATED_REMOVED` change history.
- `getTnaBoard` returns a single list with summary counts and synchronized `calendar`, `gantt` and `timeline` projections, with filters by order, production order, category/section/department/status/priority/responsible/date range/search and a worklist mode restricted to overdue/due-today items. `listTnaPlans` and `getTnaPlanForProductionOrder` expose the same summary/risk data.
- `updateTnaActivity` validates referenced active members and workspace documents, auto-sets the workspace-local actual date when completing without an explicit date, logs field-level before/after `TnaActivityChange` rows (no-op updates write no history), records workflow events and requires `tna.approve` for `APPROVED`/`REJECTED` buyer approval decisions. `getTnaActivity` returns the activity, derived view, change history, documents and order timeline history.

### 2.3 Daily follow-up

- `followup_entries` is append-only: entries are created, never updated or deleted. A correction creates a new entry with `supersedes_id` pointing at the current version; nested corrections form a chain. Correcting an already-superseded entry is rejected with `FOLLOW_UP_NOT_CURRENT`.
- Entry fields: order, optional production order belonging to that order, category (`TECH_PACK`, `SAMPLE`, `FABRIC`, `TRIMS`, `PRODUCTION`, `QUALITY`, `SHIPMENT`, `COMMUNICATION`, `APPROVAL`, `GENERAL`), subject, discussion, person contacted, next action, next follow-up date, responsible member (defaults to production/order merchandiser), attachment document, occurred timestamp and creator.
- `getFollowUpEntry` walks the full supersession chain from any entry in the chain and returns the current entry, ordered history (oldest first, with `isCurrent`/`supersededById`), and count of other entries on the order.
- `getFollowUpWorklist` classifies current entries by next follow-up date into `OVERDUE`, `DUE_TODAY`, `UPCOMING` (within configurable days ahead, default 7) and excludes superseded entries; `listFollowUpEntries` supports order/production/category/responsible/search filters and `currentOnly`.
- Every log and correction writes a workflow event on the order timeline (`FOLLOW_UP_LOGGED`, `FOLLOW_UP_CORRECTED`) and an audit record; documents can be attached to `FOLLOW_UP` and `TNA_ACTIVITY` targets through the existing document system.
- UI: `/follow-ups` worklist and log, `/follow-ups/new`, and `/follow-ups/[entryId]` detail with history, correction form, documents and order timeline.

### 2.4 Notifications, reminder rules, scheduler and digests

- New tables: `notifications`, `notification_preferences`, `reminder_rules`, `notification_deliveries`, `notification_digests`.
- Inbox (`listNotifications`) returns the user's notifications, unread count and monthly quota view; mark-read and mark-all-read actions enforce ownership and tenant context. Preferences control in-app/email channels, reminders, escalations, daily digest and digest hour (validated 0-23). Missing preference rows fall back to safe defaults (`inAppEnabled`, `remindersEnabled`, `escalationsEnabled`; email/digest off).
- Seeded reminder rules: TNA due in 3 days, due tomorrow, due today, overdue reminder, overdue escalation to managers, follow-up due, buyer approval deadline. Rules can be listed, created, updated, activated/deactivated with `notification.manage`; validation bounds offsets to -30..365 days and restricts rule types. Rule writes are audited.
- `buildTriggers` evaluates active rules against TNA and follow-up candidates for the workspace-local date: due-date windows, overdue thresholds, escalation (manager recipients plus responsible member), buyer approval pending and follow-up due/overdue. Recipient preferences can skip a delivery with a recorded reason (for example escalation opt-out).
- Scheduler (`runWorkspaceNotificationScheduler`, `runNotificationScheduler`):
  - requires active workspace, subscription automation access and `module.notifications`; background runs without an actor return a `skippedReason` instead of throwing, while interactive runs require `notification.manage`;
  - creates deduplicated in-app notifications and `notification_deliveries` rows keyed by workspace/rule/entity/recipient/channel/bucket so repeated runs skip duplicates (`duplicatesSkipped`) and are idempotent;
  - enforces the monthly quota read from the plan feature `notifications.monthly.max` (`null` = unlimited); when exhausted, logs a `SKIPPED` delivery with the message "Monthly notification limit reached (used of limit used, remaining remaining). Upgrade your plan or wait until next month." and reports the same in run errors;
  - email channel uses the existing outbox adapter skeleton (`enqueueMail`, categories `NOTIFICATION_REMINDER` and `NOTIFICATION_DIGEST`) without creating duplicate in-app notifications;
  - creates at most one daily digest per workspace/user/date after the user's local digest hour (or when `forceDigest` is set), recording the unread count and optionally queueing a digest email;
  - writes no deletions and leaves existing notifications/deliveries intact when quota or plan state changes.
- HTTP endpoint `POST /api/jobs/notifications` accepts optional `workspaceId`, `now` ISO timestamp and `forceDigest`. Access is granted either with a configured `CRON_SECRET` of at least 16 characters via `x-cron-secret` or `Authorization: Bearer`, or with a signed-in session plus `workspaceId` (requiring `notification.manage`). Invalid/missing credentials return 401; invalid timestamps return 422. A cron secret run without `workspaceId` processes all active workspaces.
- UI: `/notifications` with inbox, preferences, reminder rules, delivery log and manual scheduler run.

### 2.5 Dashboard and navigation

- Dashboard Phase 3 widgets, shown only when the module feature and matching read permission are present:
  - T&A worklist (today, overdue, upcoming) scoped to assigned work with fallback to workspace items;
  - approvals waiting, sample deadlines, material delays, production/quality delays, upcoming inspections (from T&A sections/dates), upcoming shipments (confirmed/active orders with shipment dates in the next 14 days), and orders at risk (plans with warning/critical critical-path risk and blocking activities);
  - daily follow-up worklist (overdue/due today/upcoming, current entries only);
  - unread notifications, latest notifications and notification quota message;
  - quick actions to log a follow-up, open the T&A board and open T&A templates based on permissions.
- "Payments due" is an explicit unavailable placeholder noting that order payment milestones arrive with the Phase 6 shipment and payment module. It is not backed by subscription invoice/payment tables.
- Navigation/shell updated for T&A board, daily follow-up, T&A templates and notifications; roadmap/dashboard status updated for Phase 3.

### 2.6 Permissions, subscription gating and tenant isolation

- Seeded permissions include `tna.read/create/update/approve/regenerate/manage_template/export`, `followup.read/create/correct/export`, `notification.read/manage`.
- Owner/manager roles receive full T&A, follow-up and notification management (including template management, regeneration and `tna.approve`); merchandisers and senior roles can work T&A and follow-ups but cannot manage templates, regenerate plans or record final buyer approval decisions; department roles (production, quality, commercial, sample coordinator) can update T&A and log/correct follow-ups; viewer can read T&A/follow-ups/notifications only.
- Every command calls `requireWorkflowAccess` with the relevant permission, feature (`module.tna` or `module.notifications`), subscription access policy and write-mode checks. Quota/limit values and module flags come from database plan features; no commercial price or notification limit is hardcoded in application code.
- No automatic deletion occurs on subscription expiry, feature disablement or quota exhaustion.

## 3. Database changes

Two migrations were added and applied to the local `gmms` and `gmms_test` databases:

1. `prisma/migrations/20261222000000_phase3_tna/migration.sql` - enums and 11 tables:
   - T&A: `tna_templates`, `tna_template_lines`, `tna_plans`, `tna_activities`, `tna_activity_changes`.
   - Follow-up: `follow_up_entries`.
   - Notifications: `notifications`, `notification_preferences`, `reminder_rules`, `notification_deliveries`, `notification_digests`.
2. `prisma/migrations/20261222001000_phase3_rls/migration.sql`:
   - enables PostgreSQL row-level security on all 11 Phase 3 tables with tenant-isolation policies using the existing `app_current_workspace_id()` / `app_has_workspace_access()` helpers;
   - grants the least-privilege `gmms_app` role only the required table privileges (no UPDATE/DELETE on `follow_up_entries`, no UPDATE/DELETE on `tna_activity_changes`, no DELETE on notification tables);
   - adds append-only `BEFORE UPDATE` / `BEFORE DELETE` triggers on `follow_up_entries` and `tna_activity_changes`.

Notable constraints and indexes:

- unique template name per workspace; unique plan per production order; unique activity code per plan; unique `(workspace_id, user_id, dedupe_key)` on notifications; unique `dedupe_key` on deliveries; unique `(workspace_id, user_id, digest_date)` on digests; unique reminder rule name per workspace; unique preference per workspace/user; follow-up supersession is one-to-many through `supersedes_id`.
- Relevant indexes support plan/order/activity lookups, notification inbox reads, monthly quota counting and delivery dedupe.

Local migrations were applied with `psql`; `_prisma_migrations` bookkeeping is absent locally as in Phase 2, and the migration folders remain the source of truth. Workspace defaults in `src/lib/workflow/defaults.ts` now also seed T&A templates/lines and reminder rules through provisioning and lazy ensure.

## 4. Key implementation files

- Calculation: `src/lib/workflow/tna-calc.ts`.
- Services: `src/lib/workflow/{tna,followups,notifications,defaults,documents,orders}.ts`; dashboard aggregation in `src/lib/dashboard/service.ts`.
- Server actions: `src/app/actions/phase3.ts`.
- Scheduler route: `src/app/api/jobs/notifications/route.ts`.
- UI: `src/app/app/[workspaceId]/{tna,templates,follow-ups,notifications}/**`, updated dashboard, navigation and shell.
- Schema/migrations: `prisma/schema.prisma`, `prisma/migrations/20261222000000_phase3_tna/`, `prisma/migrations/20261222001000_phase3_rls/`.
- Seed catalogue: `prisma/seed-data.ts` (TNA standard activities, template seeds, reminder rule seeds, permissions).
- Tests: `tests/phase3.integration.test.ts`, run by `npm test` after Phase 1 and Phase 2.

## 5. Verification findings and corrections

- **Test fixture alignment with documented service contracts:** integration fixtures were aligned where the initial expectations did not match the intended contract:
  - only critical-path activities are listed in `blockingActivities`; a non-critical overdue activity is reported in `riskByCode` as overdue with warning severity but does not block the critical path;
  - email deliveries use the channel-specific dedupe key, so switching a rule from in-app to email creates new email delivery rows rather than counting as duplicate deliveries;
  - `getTnaPlanForProductionOrder` returns `null` for a production order outside the caller's tenant instead of throwing;
  - the scheduler interactive run requires `notification.manage`, so digest-hour gating tests run as an owner actor while checking another member's digest preference;
  - follow-up entry/timeline counts and completed-activity effective dates were corrected to match the append-only and revised/planned effective-date semantics.
- **Template selection:** custom category templates are preferred only when active and resolution keeps its documented order (`isSystem desc, createdAt asc`); the tests explicitly deactivate competing category templates while preserving the template under test. No application change was required after this alignment.
- No schema or RLS changes were needed after the final verification pass.

## 6. Testing and verification

Command: `npm test` (runs `tsc -p tsconfig.test.json`, then the Phase 1, Phase 2 and Phase 3 suites against `gmms_test` with `.env.test`). The destructive test database is reset/seeded before each test as in earlier phases.

**Result (2026-12-22):**

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Phase 3 integration suite | 7 tests passed, 0 failed |
| Application typecheck (`npm run typecheck`) | 0 errors |
| Test build (`tsc -p tsconfig.test.json`) | Passed |
| Next.js production build (`npm run build`) | Passed; Phase 3 pages and scheduler route compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed; worker bundled to `.open-next/worker.js` |

Phase 3 tests:

| Test | Coverage |
|---|---|
| T&A calculations and quota helpers | Derived statuses for overdue/due today/upcoming/in progress/completed/late/skipped/unscheduled/revised dates; delay and late-completion day counts; critical-path risk, blocking reasons, dependency slippage projection, non-critical warning behavior and closed completed work; risk decoration; notification monthly window, unlimited/limited/exhausted quota messaging and `NOTIFICATION_QUOTA_EXCEEDED` assertion. |
| Templates and plan generation | 29-activity global and six category templates; category offset shifts; dependency/priority/approval defaults; duplicate code, self-dependency, unknown dependency, cycle and empty-line validation; cross-tenant category rejection; duplicate name protection; template update/activate/deactivate; plan generation from custom category template with shipment/order-confirmation offsets, priority, buyer-approval state, responsible member and dependency metadata; audit actions; cross-tenant template read denial. |
| T&A board and permissions | Overdue, due-today, upcoming, in-progress, revised-date overdue, late completion, skipped and unscheduled fixtures; activity attachments via document upload; field-level history and no-op update behavior; auto actual date on completion; board summary; calendar/list/Gantt/timeline date agreement; date filters; plan summary/risk agreement; viewer read vs update denial; merchandiser update allowed but approval decision/template/regeneration denied (`FORBIDDEN`); invalid responsible member rejection; owner approval decision audited; order timeline and audit checks. |
| Daily follow-ups | Create, attachment, corrections superseding originals, rejection of correcting superseded entries (`FOLLOW_UP_NOT_CURRENT`), nested correction chain, history order/current flags/other-entry count, current-only filtering, search/category filters, worklist classification and `assignedToMe`, target options with production orders, follow-up documents, order timeline log/correct events, audit entries, viewer read-only denials, merchandiser create/correct, tenant isolation. |
| Buying-house T&A and regeneration | Allocation generates a 29-activity plan anchored to order confirmation and production shipment; custom template offset verification; activity edits preserved when shipment date changes; planned dates and shipment date updated; `REGENERATED` change and timeline/audit; switching to a one-line template adds new activity, marks removed activity `SKIPPED` with `REGENERATED_REMOVED`; inactive template regeneration rejected (`TNA_TEMPLATE_INACTIVE`). |
| Notification scheduler | Seeded rules and CRUD/validation; preference validation/persistence; quota limit of 1 creates one in-app notification and logs one `SKIPPED` delivery with remaining-limit/upgrade wording; inbox read/unread; repeated run idempotency (`duplicatesSkipped`, no duplicate notification/delivery); email adapter queues outbox mail without duplicate in-app notification; per-user/date digest idempotency, digest email, digest-hour gate and forced digest; follow-up due reminder targeting current entries; escalation to managers with escalation-preference opt-out skip; global scheduler aggregation. |
| Phase 3 guards | Feature flags `module.tna` and `module.notifications` block reads/writes/scheduler with `FEATURE_NOT_ENABLED` and background skip reason; cross-tenant service denials/empty lists; PostgreSQL RLS returns zero rows for all 11 Phase 3 tables without tenant context and hides another workspace's plan/activity/history/follow-up/notification data; append-only triggers exist; `gmms_app` lacks UPDATE/DELETE privileges on `follow_up_entries` and `tna_activity_changes`; direct UPDATE/DELETE attempts fail (`42501`) and original rows remain unchanged. |

Additional verification notes:

- `npm run build` and `npm run cf:build` succeeded with the Phase 3 pages and `POST /api/jobs/notifications` route included in the manifests and worker bundle.
- No `workerd` HTTP smoke test or automated browser E2E test was added for Phase 3; behavior is verified at service/integration level plus production and OpenNext build compilation.
- The live Cloudflare Worker remains the Phase 1 deployment. The Workers Free plan 10 ms CPU limitation (error 1102/503) is unchanged; no paid upgrade or crypto parameter change was made.

## 7. Documentation updated

- [README.md](../README.md) - Phase 1-3 status, Phase 3 delivered features, setup/migration notes, 19-test verification results, Phase 3 coverage list, scheduler/preferences caveats and documentation index.
- [docs/03-factory-workflow.md](03-factory-workflow.md) and [docs/04-buying-house-workflow.md](04-buying-house-workflow.md) - implementation-status notes for Phase 3 T&A/templates/follow-ups/notifications covering factory and buying-house paths, with later execution phases still marked planned.
- [docs/09-delivery-roadmap.md](09-delivery-roadmap.md) - Phase 3 implementation status updated with link to this report.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **Live Phase 3 deployment is pending.** The Phase 3 migrations/RLS have been applied only to local `gmms`/`gmms_test`; production Supabase still needs the Phase 3 migrations/RLS applied with the owner role, defaults provisioned/ensured for existing workspaces, and the Worker redeployed. The Workers Free plan CPU limit remains a deployment blocker for reliable live use.
2. **Scheduler trigger is manual/external.** The `POST /api/jobs/notifications` endpoint and manual dashboard/action trigger exist, but no managed cron/scheduler service is configured in Cloudflare yet. In production a cron trigger or external scheduler must call the endpoint with `CRON_SECRET` (at least 16 characters). Phase 8 covers advanced notification operations and retry/failure hardening.
3. **Email is an outbox adapter skeleton.** Notification and digest emails are queued in the existing database mail outbox with the standard reminder/digest content; no live email provider delivery is implemented (as in earlier phases). Delivery rows record SENT when queued/enqueued by the skeleton, not provider-confirmed delivery.
4. **Dashboard widget sources are T&A-derived until later phases.** Sample deadlines, material delays, production/quality delays and inspections are computed from T&A sections/activity names/dates; dedicated sample, fabric/trim, production and QC records arrive in Phases 4-5. Upcoming shipments use order shipment dates. "Payments due" is an explicit placeholder for Phase 6.
5. **No order-wise payment or subscription billing integration.** `notifications.monthly.max` and module features are read from the existing subscription plan features; no self-service upgrade/checkout exists. Seeded plans/limits remain UAT fixtures, not commercial pricing.
6. **Attachments are any workspace document.** T&A/follow-up attachment fields validate that the document belongs to the workspace and display document links, but do not restrict which uploaded document category can be attached.
7. **No browser E2E or `workerd` Phase 3 smoke test.** Services/actions/routes compile in production and Cloudflare builds; route handlers and Server Actions are not covered by automated HTTP/browser tests in this phase.
8. **No CI pipeline or automated deployment yet.** Tests/builds are run manually; Git/GitHub push is the only automation step currently configured.

## 9. Phase 3 exit-gate checklist

- [x] Global and per-product-category T&A templates seeded with 29 standard activities; configurable offset bases, dependencies, critical-path and buyer-approval flags; template validation guards.
- [x] Order-wise T&A plans per production order generated on factory confirmation and buying-house allocation, regenerated on schedule/template changes with history preserved.
- [x] Planned, revised and actual dates, responsible person, department, status, priority, delay reason, remarks, attachments and buyer approval state.
- [x] List, calendar, Gantt and timeline views derived from the same activity/date calculations; overdue/delay calculations and critical-path/shipment risk match fixtures.
- [x] Daily follow-up worklist for assigned/current entries; append-only entries with superseding corrections, preserved history and automatic order timeline events.
- [x] Dashboard widgets for today/overdue, approvals waiting, sample deadlines, material/production delays, upcoming inspections/shipments, orders at risk, follow-up worklist, notifications/quota and quick actions (payments due explicitly deferred to Phase 6).
- [x] In-app notifications, preferences, reminder rules, scheduler/worker, escalation hooks, email adapter skeleton, daily digest jobs, idempotency and tenant safety.
- [x] Subscription controls: `notifications.monthly.max` quota with remaining-limit/upgrade messaging, `module.tna`/`module.notifications` feature gates, role permissions, no automatic deletion, no hardcoded prices/limits.
- [x] PostgreSQL RLS, append-only triggers/privileges and cross-tenant checks for all 11 Phase 3 tables; audit/timeline records on mutations.
- [x] Phase 1 tests still pass (7/7), Phase 2 tests still pass (5/5), Phase 3 tests pass (7/7).
- [x] Typecheck, Next.js production build and OpenNext Cloudflare build pass.
- [x] Documentation updated before this report.
- [ ] Phase 3 owner review/approval - pending.
- [ ] Live Phase 3 migration/deployment and `workerd`/browser smoke verification - pending (Workers Paid plan decision still required for reliable live usage).

## 10. Recommended next step

Review this report, the README and the local application, focusing on T&A date/risk calculations, follow-up correction history and notification quota/escalation wording. After Phase 3 approval, plan Phase 4 (samples, fabric/trims and materials) behind its own gate; do not begin Phase 4 before approval. Apply the Phase 2/3 migrations and Worker deployment only after resolving the Workers Free CPU limit and planning the production data/defaults backfill.

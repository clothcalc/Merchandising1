# Phase 4 implementation report - Samples, buyer approvals, lab dips, fabric and trims

**Status:** Phase 4 implemented, verified locally and submitted for review. Phase 1 remains deployed live at `https://gmms.clothcalc.workers.dev`; Phase 2, Phase 3 and Phase 4 have been verified against the local PostgreSQL database and have not been applied or deployed to the live Supabase/Cloudflare environment yet. **Update (2026-12-22):** Phase 5 (production plans/reports, quality inspections/defects and combined order risk) was subsequently implemented and verified locally; see [phase-5-report.md](phase-5-report.md). **Update (2026-12-22):** Phase 6 (shipments, commercial documents and payment follow-up) was also implemented and verified locally; see [phase-6-report.md](phase-6-report.md).
**Date:** 2026-12-22
**Scope source:** Phase 4 outcomes and exit gate in [09-delivery-roadmap.md](09-delivery-roadmap.md), with the workflow designs in [03-factory-workflow.md](03-factory-workflow.md), [04-buying-house-workflow.md](04-buying-house-workflow.md) and [07-data-model.md](07-data-model.md).

## 1. Outcome

Phase 4 adds product development and material readiness execution on top of T&A and follow-ups:

- **Samples:** request, due, completion, submission and resubmission with immutable revision history. Rejections preserve the old revision and create a new revision that can be reworked and resubmitted.
- **Unified buyer approvals:** one `ApprovalRequest` record for fit, size set, PP and shipment samples, lab dips, fabric, trims, artwork, print, embroidery, price and other decisions, with append-only submission/decision history, deadlines, responsible owner, evidence documents and overdue tracking.
- **Lab dips:** colour records linked to production orders and optionally fabric bookings, with round-by-round submission and buyer decisions through linked approval requests.
- **Fabric and trims:** bookings tied to production orders and suppliers, process/testing/inspection statuses, immutable partial-delivery records and calculated received/accepted/rejected/shortage totals. Shortages update the booking projection, T&A material alerts and dashboards.
- **T&A integration:** sample approvals, lab dips and material shortages/rejections synchronise into linked T&A activities and expose blocking/warning alerts on the T&A board, activity detail and dashboard.
- **Dashboards and exports:** sample worklist, pending buyer approvals, material exceptions, lab dip overdue tracking and a materials dashboard with CSV/XLSX/PDF exports for samples, approvals, fabric, trims and lab dips.
- **Subscription and storage controls:** storage enforcement for all document uploads (including sample photos and reports) using the database `storage.gb.max` plan feature, reconciled workspace storage/document/version counters, `module.samples` and `module.materials` feature gates, and sample-coordinator seat consumption through the existing licence-seat system.

## 2. Delivered features

### 2.1 Samples and revisions

- `samples` header records store reference (`SMP-YYYY-0001`), order, optional production order, category (`DEVELOPMENT`, `PROTO`, `FIT`, `SIZE_SET`, `SALESMAN`, `PHOTO`, `PP`, `TOP`, `SHIPMENT`, `REFERENCE`), title, responsible member, current revision number and status projection.
- `sample_revisions` store revision number, status, request/due/completion/submission/resubmission dates, size, quantity, sample room, courier/tracking, buyer comments, rejection reason, revision reason and creator. Old revisions are preserved untouched when a new revision is created.
- Lifecycle statuses: `REQUESTED`, `IN_DEVELOPMENT`, `SUBMITTED`, `APPROVAL_PENDING`, `APPROVED`, `REJECTED`, `REVISION_REQUESTED`, `RESUBMITTED`, `CANCELLED`. Submitting a sample creates a pending buyer approval request of the matching type (`FIT_SAMPLE`, `SIZE_SET`, `PP_SAMPLE`, `SHIPMENT_SAMPLE` or `OTHER`), sets submission/resubmission dates and updates the linked T&A approval activity.
- Rejected or revision-requested samples must use `reviseSample` to create a new revision; editing locked (approval pending/approved/rejected/cancelled) revisions is rejected with `SAMPLE_LOCKED`. Cancelling a sample expires any open approval request and preserves the sample/history.
- Sample photos, tech packs and reports attach through the existing document system with the new `SAMPLE` document target.

### 2.2 Unified buyer approvals

- `approval_requests` hold reference (`APR-YYYY-0001`), order, optional production order, optional sample/sample revision/lab dip/lab dip round/fabric booking/trim booking links, type, title, description, status (`DRAFT_REQUEST`, `PENDING`, `APPROVED`, `REJECTED`, `WAIVED`, `EXPIRED`), deadline, submitted/decided timestamps, buyer comments, rejection reason, responsible member and creator. Every request requires an order link and validates all linked records belong to the same workspace and order.
- `approval_submissions` is append-only (no UPDATE/DELETE grants plus a database trigger) and records each `CREATED`, `SUBMITTED`, `RESUBMITTED`, `APPROVED`, `REJECTED`, `WAIVED`, `EXPIRED`, `REVISION_REQUESTED` or `CANCELLED` entry with revision number, status, deadline, comments/reason, actor and timestamp.
- Actions: create (draft or submit now), submit/resubmit, record decision, and return for changes. Decisions validate pending state, require a rejection reason for rejection, and are permission-gated (`approval.submit`, `approval.decide`, `approval.waive`). By default owner/manager roles hold decision/waiver permissions; merchandisers and sample coordinators can create/submit sample or lab dip workflows through their domain permissions but cannot record standalone decisions.
- Decisions update linked sample revision/header status and buyer comments/rejection reason, linked lab dip round/header status, and synchronise the mapped T&A activity (`FIT_SAMPLE_APPROVAL`, `SIZE_SET_APPROVAL`, `PP_SAMPLE_APPROVAL`, `LAB_DIP_APPROVAL`, `BULK_FABRIC_IN_HOUSE`, `BULK_TRIMS_IN_HOUSE`). Approved/waived decisions complete the T&A activity; rejected/expired decisions keep it open, set a delay reason and create blocking alerts; pending submissions set the T&A buyer approval state to submitted.
- Approval list/detail views expose linked records, deadline timeline state (`isOverdue`, `overdueDays`, `daysUntilDue`), submission history, evidence documents (`APPROVAL_REQUEST` target) and order timeline.

### 2.3 Lab dips

- `lab_dips` store reference (`LDP-YYYY-0001`), order, optional production order, optional fabric booking, supplier, colour name/code, target date, status, current round number, responsible member, remarks and creator. Fabric booking links must belong to the same production order.
- `lab_dip_rounds` store round number, status (`SUBMITTED`, `APPROVED`, `REJECTED`, `REVISION_REQUESTED`), submitted date, buyer comments, rejection reason and creator, and are linked one-to-one with an approval request (`LAB_DIP`).
- Submitting a round creates and submits a pending approval request; only one round may be awaiting a decision at a time (`LAB_DIP_ROUND_PENDING`). After rejection, a new round can be submitted and both rounds/approval histories remain readable. Approved or cancelled lab dips are locked from new rounds; cancellation is blocked while a round is awaiting a decision.

### 2.4 Fabric bookings and deliveries

- `fabric_bookings` store reference (`FAB-YYYY-0001`), production order/order, optional supplier, fabric name, composition, construction, GSM, colour, consumption per piece, required quantity, unit, booking date, required in-house date, lab dip requirement, bulk dyeing/testing/inspection statuses and dates, in-house date, responsible member, remarks and status projection.
- `fabric_deliveries` are append-only partial-delivery records with delivery date, received/accepted/rejected quantities, reference number, rejected reason and remarks. Accepted plus rejected must equal received; rejected quantity requires a reason.
- Received, accepted, rejected, shortage quantity, progress and derived delivery status are calculated from delivery rows: full accepted quantity produces `DELIVERED`; partial receipts produce `PARTIAL_DELIVERED` or `SHORT` when the required in-house date has passed with a remaining shortage. In-house date tracks accepted deliveries; updating a booking recalculates status but delivery rows remain immutable. Shortages feed T&A material alerts and dashboards and disappear once fully delivered.

### 2.5 Trim bookings and deliveries

- `trim_bookings` store reference (`TRM-YYYY-0001`), production order/order, optional supplier, trim category (zipper, button, elastic, label, thread, polybag, carton, hangtag, drawcord, buckle, gum tape, PP belt, rope, other), item name, description, required quantity/unit, booking/in-house dates, production/inspection statuses and dates, responsible member, remarks and status projection.
- `trim_deliveries` follow the same append-only partial-delivery and reconciliation rules as fabric deliveries, with the same validation, shortage calculation, status projection, T&A alerts and dashboard reporting.

### 2.6 T&A integration and dashboards

- `getPhase4TnaAlerts` derives alerts from pending/rejected approval requests and fabric/trim shortages. `getTnaBoard` attaches matched alerts to each board item (`phase4Alerts`) and adds summary counts (`phase4Alerts`, `approvalBlocked`, `materialBlocked`); `getTnaActivity` returns alerts for the activity detail; the T&A list shows approval/material badges and the activity page shows full alert messages.
- Dashboard summary now includes:
  - `samples`: overdue/due-today/upcoming counts, approvals waiting, approved/rejected counts and a sample worklist.
  - `materials`: fabric and trim totals/shortages/partial/delivered/delayed/due-soon counts, lab dip pending/overdue/approved/rejected counts and a combined exception list linking to the relevant booking/lab dip.
  - `approvals`: pending/overdue/due-soon counts and pending buyer approvals sorted by deadline.
- Dedicated `/materials` page shows storage usage, fabric/mill bookings, trim bookings and lab dips with shortage/status summaries and CSV export links. `/samples` shows sample worklist/list plus request form; `/approvals` shows register/summary/filters plus create/detail pages with submission history and decision forms.
- CSV/XLSX/PDF export routes:
  - `/api/workspaces/[workspaceId]/exports/samples`
  - `/api/workspaces/[workspaceId]/exports/approvals`
  - `/api/workspaces/[workspaceId]/exports/materials?type=fabric|trims|lab_dips`

### 2.7 Storage, usage counters and subscription controls

- New `workspace_storage_usage` table stores per-workspace `storage_bytes`, `document_count` and `document_version_count`. Uploads and new document versions calculate actual usage from `document_versions`, enforce the plan's `storage.gb.max` quota before insert, and synchronise counters in the same transaction. Existing data is backfilled from `document_versions` in the DDL migration.
- Storage enforcement applies to every document upload/version (including Phase 2/3 targets and the new sample/lab dip/fabric/trim/approval targets). Exhausting the limit returns `STORAGE_LIMIT_REACHED` with used/remaining/upgrade messaging; disabling the storage feature returns `FEATURE_NOT_ENABLED`. Existing documents are never deleted on quota exhaustion or expiry.
- `getStorageUsage` and `reconcileStorageUsage` expose actual usage, stored counters, reconciliation state and quota; the materials page displays used storage, document count, version count and percentage. Quota values come from the database plan feature only; no commercial limits are hardcoded.
- Module gates: samples and sample approvals require `module.samples`; lab dips, fabric and trims require `module.materials`; order-level `PRICE` approvals require `module.orders`. Approval lists/detail respect the enabled module features and filter allowed approval types.
- Licence-seat behavior: sample coordinators are invited through the existing team/licence-seat system and consume an assigned seat; the seeded sample coordinator role can create/update/submit samples and create lab dip rounds, can read fabric/trim bookings, and cannot create fabric/trim bookings or decide/waive buyer approvals. No new seat-pricing or commercial rule was introduced.

## 3. Database changes

Two migrations were added and applied to the local `gmms` and `gmms_test` databases:

1. `prisma/migrations/20261222010000_phase4_samples_materials/migration.sql` - enums and 11 tables:
   - approvals: `approval_requests`, `approval_submissions`.
   - samples: `samples`, `sample_revisions`.
   - lab dips: `lab_dips`, `lab_dip_rounds`.
   - materials: `fabric_bookings`, `fabric_deliveries`, `trim_bookings`, `trim_deliveries`.
   - storage: `workspace_storage_usage` plus backfill from existing `documents`/`document_versions`.
2. `prisma/migrations/20261222011000_phase4_rls/migration.sql`:
   - enables PostgreSQL row-level security on all 11 Phase 4 tables with tenant-isolation policies using `app_current_workspace_id()` / `app_has_workspace_access()`;
   - grants `gmms_app` SELECT/INSERT/UPDATE on booking/request/revision/round/usage tables (no DELETE), and SELECT/INSERT only on `approval_submissions`, `fabric_deliveries` and `trim_deliveries`;
   - adds append-only `BEFORE UPDATE` / `BEFORE DELETE` triggers on `approval_submissions`, `fabric_deliveries` and `trim_deliveries` using the shared `gmms_block_append_only_mutation()` function.

Notable constraints and indexes:

- unique approval/reference/booking numbers per workspace; unique links from approval request to sample revision, lab dip round, fabric booking and trim booking; unique `(sample_id, revision_no)` and `(lab_dip_id, round_no)`; unique approval submission `(approval_request_id, revision_no)`.
- tenant-prefixed indexes for status/deadline/order/production queries, delivery lookups and storage usage primary key.

Local migrations were applied with `psql`; `_prisma_migrations` bookkeeping remains absent locally as in earlier phases and migration folders are the source of truth. Prisma client generated successfully from the updated schema.

## 4. Key implementation files

- Pure calculations: `src/lib/workflow/materials-calc.ts` (delivery reconciliation/status projection, sample/approval timeline state, approval/TNA mappings, storage quota messaging).
- Storage and documents: `src/lib/workflow/storage.ts`, extended `src/lib/workflow/documents.ts` (new targets `SAMPLE`, `LAB_DIP`, `LAB_DIP_ROUND`, `FABRIC_BOOKING`, `TRIM_BOOKING`, `APPROVAL_REQUEST`; quota enforcement; counter sync).
- Workflow services: `src/lib/workflow/{samples,approvals,materials,phase4-tna}.ts`; extended `src/lib/workflow/tna.ts` (phase4 alerts) and `src/lib/dashboard/service.ts` (samples/materials/approvals sections).
- Server actions: `src/app/actions/phase4.ts`.
- API routes: `src/app/api/workspaces/[workspaceId]/exports/{samples,approvals,materials}/route.ts`.
- UI: `src/app/app/[workspaceId]/{samples,materials,approvals}/**`, updated T&A board/activity alert display, navigation/icons and dashboard widgets.
- Schema/migrations: `prisma/schema.prisma`, `prisma/migrations/20261222010000_phase4_samples_materials/`, `prisma/migrations/20261222011000_phase4_rls/`.
- Tests: `tests/phase4.integration.test.ts`, run by `npm test` after Phase 1-3.

## 5. Verification findings and corrections

- **Standalone approval permissions:** `approval.submit` is a distinct permission from `approval.create` in the seeded roles; merchandisers/sample coordinators create drafts or submit through sample/lab dip domain flows, while owner/manager roles submit/resubmit standalone approval requests and record decisions/waivers. Tests assert the `FORBIDDEN` boundaries explicitly.
- **Plan quota precision:** `plan_features.limit_value` is `numeric(18,4)` in GB, so the smallest positive storage test quota is `0.0001 GB` (~107 KB). The quota tests use that representable value; no schema or hardcoded limit change was made.
- **Storage counters:** uploads/versions synchronise counters from actual `document_versions` aggregates in the same transaction, so counters reconcile after every upload and remain unchanged after rejected over-quota attempts. The migration backfills counters for existing documents.
- **Delivery status projection:** shortages on a past-due in-house date derive `SHORT`; partial receipts before the due date derive `PARTIAL_DELIVERED`; full accepted quantity derives `DELIVERED`; delivery rows themselves are immutable.
- No schema or RLS changes were required after the final verification pass.

## 6. Testing and verification

Command: `npm test` (runs `tsc -p tsconfig.test.json` and the Phase 1-4 suites against `gmms_test` with `.env.test`). The destructive test database is reset/seeded before each test.

**Result (2026-12-22):**

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Phase 3 integration suite | 7 tests passed, 0 failed |
| Phase 4 integration suite | 6 tests passed, 0 failed |
| Application typecheck (`npm run typecheck`) | 0 errors |
| Test build (`tsc -p tsconfig.test.json`) | Passed |
| Next.js production build (`npm run build`) | Passed (see verification note below) |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed (see verification note below) |

Phase 4 tests:

| Test | Coverage |
|---|---|
| Calculations | Delivery reconciliation and status projection (partial/short/delivered), sample and approval timeline states, sample/approval-to-TNA mappings, feature mapping and storage quota messages. |
| Samples and approvals | Sample creation/first revision, update/status dates, submission auto-creating a pending FIT_SAMPLE approval, TNA `FIT_SAMPLE_APPROVAL` SUBMITTED sync and board/dashboard alerts, approval register/detail, permission denials for merchandiser decide/waive, rejection-reason validation, owner approval updating sample/T&A activity and blocking further decisions/edits, PP sample rejection preserving revision 1, TNA rejection alert, new revision 2, resubmission approval and final approval, cancellation expiring open approvals, immutable revision history, order timeline events and audit actions. |
| Materials and lab dips | Fabric/trim bookings, lab dip update, round submission creating LAB_DIP approval and TNA sync, duplicate pending-round denial, overdue lab dip/approval detection, rejection and second round, dashboard samples/approvals/materials exception counts and links, approval completion clearing TNA activity, fabric partial delivery validation and reconciliation/in-house tracking/delivered state, shortage alert appearing and clearing, trim overdue partial delivery SHORT status and dashboard delay counts, multi-delivery reconciliation, standalone PRICE approval with submitNow/submission guard/filtering, timeline and audit coverage. |
| Storage, feature gates and seats | Storage counter initial state, sample photo upload, version update, second document, counter reconciliation with `workspace_storage_usage`, `getStorageUsage`/`reconcileStorageUsage`, GB quota enforcement for upload and version with `STORAGE_LIMIT_REACHED` and upgrade/remaining messaging, disabled storage feature denial, module.samples/module.materials feature denials, sample coordinator seat assignment increment, coordinator sample/lab dip creation/submission, decision forbidden, fabric booking creation forbidden, owner approval of coordinator sample. |
| Phase 4 isolation | Rows present in all 11 Phase 4 tables for owning workspace, zero rows for app role without tenant context and for a second workspace, cross-tenant service denials/empty lists for samples/approvals/fabric/trim/lab dips and uploads, append-only triggers/privilege checks and denied direct UPDATE/DELETE with original rows unchanged, linked material approval feature gate, buying-house allocation-based sample/material creation and cross-tenant read denial. |
| Approval permissions & revisions | Draft creation by merchandiser, submit forbidden, owner submission with actor names, owner-only decision/waiver, return-for-changes history (`REVISION_REQUESTED`), resubmission (`RESUBMITTED`), waiver approval, sample request-changes moving to `REVISION_REQUESTED`, lab dip cancel guards while pending/after approval. |

Verification notes:

- Phase 4 pages (samples, approvals, materials/fabric/trims/lab dips) and the samples/approvals/materials export routes are included in the production build and OpenNext Worker bundle. No browser E2E or `workerd` HTTP smoke test was added; behavior is verified at service/integration level plus production/OpenNext build compilation.
- The live Cloudflare Worker remains the Phase 1 deployment. The Workers Free plan 10 ms CPU limitation (error 1102/503) is unchanged; no paid upgrade or crypto parameter change was made.

## 7. Documentation updated

- [README.md](../README.md) - Phase 1-4 status, Phase 4 delivered features, migration/setup notes, 25-test verification results, Phase 4 coverage list, storage/quota/email caveats and documentation index.
- [docs/03-factory-workflow.md](03-factory-workflow.md) and [docs/04-buying-house-workflow.md](04-buying-house-workflow.md) - implementation-status notes for Phase 4 samples/templates/approvals/lab dips/fabric/trims and buying-house production-order linkage, with later production/quality/shipment/payment steps still planned.
- [docs/09-delivery-roadmap.md](09-delivery-roadmap.md) - Phase 4 implementation status with link to this report.
- [docs/phase-1-report.md](phase-1-report.md), [docs/phase-2-report.md](phase-2-report.md) and [docs/phase-3-report.md](phase-3-report.md) - status lines updated to reflect subsequent local Phase 4 implementation.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **Live Phase 4 deployment is pending.** The Phase 4 migrations/RLS have been applied only to local `gmms`/`gmms_test`; production Supabase still needs Phase 2-4 migrations/RLS applied with the owner role and the Worker redeployed. The Workers Free plan CPU limit remains a deployment blocker for reliable live use.
2. **Storage quota granularity.** `storage.gb.max` is stored as `numeric(18,4)` in GB, so plan limits below 0.0001 GB (~107 KB) are not representable. Storage counters track all document uploads/versions; there is no document deletion/archival UI in Phase 4, so quota recovery relies on plan upgrade or future archive tooling.
3. **Buyer decisions are recorded internally.** There is no external buyer portal or live email decision capture; an authorised workspace user records the buyer's decision. Phase 8 covers live email and advanced notification workflows.
4. **Delivery corrections are new records only.** Fabric and trim deliveries are immutable append-only rows; there is no reversal/adjustment workflow for a mistakenly entered delivery in Phase 4 (a future adjustment record or controlled correction flow is required).
5. **Approval reminders are T&A-driven.** Approval requests sync buyer approval state and deadlines into TNA activities and dashboard alerts; the Phase 3 scheduler's `APPROVAL_DUE` rule remains driven by TNA candidates rather than scanning standalone approval requests directly. Approval dashboard/overdue views cover the gap.
6. **Dashboard sample/material widgets now use Phase 4 records when modules are enabled.** T&A-derived sample/material cards remain as fallback when Phase 4 modules are unavailable; production/quality/inspection/shipment/payment modules remain future phases, and "Payments due" stays a Phase 6 placeholder.
7. **Exports are intentionally lightweight.** Phase 4 CSV/XLSX/PDF exports reuse the existing minimal generators (no styling/charts/advanced filters). The `/materials` dashboard and T&A alerts are not covered by browser E2E tests.
8. **No live email provider, payment gateway, managed cron or CI pipeline.** Those remain Phase 8/future operations work.

## 9. Phase 4 exit-gate checklist

- [x] Sample categories and lifecycle with request/due/completion/submission/resubmission dates; rejection creates a new revision and preserves old revisions; courier/tracking, buyer comments, rejection reasons and attached photos/documents.
- [x] Unified approval requests covering fit, size set, PP/shipment samples, lab dip, fabric, trim, artwork, print, embroidery and price with deadlines, responsible owner, append-only revision history, overdue tracking and review/waive permissions.
- [x] Lab dip rounds with buyer decisions and round history, linked to production orders and optionally fabric bookings.
- [x] Fabric bookings with supplier/mill details, composition, construction, GSM, required quantity, dates, dyeing/testing/inspection statuses, delivery records and calculated shortages.
- [x] Trim categories/bookings with booking/production/inspection/delivery/in-house statuses and partial deliveries; accepted + rejected reconciles to received, totals and shortages calculated and status projection updated.
- [x] Sample approvals and lab dips synchronise with T&A approval activities and expose blocking/warning alerts; material shortages/rejections expose T&A warnings and clear when resolved.
- [x] Sample worklist, pending approval dashboard, material/trims/lab dip dashboard, quick/navigation entries and sample/approval/material exports.
- [x] Storage enforcement for sample photos and documents with plan quota/remaining messaging, document/version/storage counters reconciled against `document_versions`, and database backfill for existing documents.
- [x] Module feature gates (`module.samples`, `module.materials`), role permissions, sample coordinator seat consumption and permission boundaries.
- [x] PostgreSQL RLS, append-only triggers/privileges and cross-tenant checks for all 11 Phase 4 tables; audit and timeline records on mutations.
- [x] Phase 1 (7/7), Phase 2 (5/5), Phase 3 (7/7) and Phase 4 (6/6) tests pass; typecheck, production build and OpenNext Cloudflare build pass.
- [x] Documentation updated before this report.
- [ ] Phase 4 owner review/approval - pending.
- [ ] Live Phase 4 migration/deployment and `workerd`/browser smoke verification - pending (Workers Paid plan decision still required for reliable live usage).

## 10. Recommended next step

Review this report, the README, the `/samples`, `/materials` and `/approvals` pages and the local test suite, focusing on sample revision immutability, delivery reconciliation and storage quota behavior. After Phase 4 approval, plan Phase 5 (production monitoring and quality management) behind its own gate; do not begin Phase 5 before approval. Apply the Phase 2-4 migrations and Worker deployment only after resolving the Workers Free CPU limit and planning production data/defaults backfill.

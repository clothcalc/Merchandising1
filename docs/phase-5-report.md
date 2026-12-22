# Phase 5 implementation report - Production monitoring, quality and combined order risk

**Status:** Phase 5 implemented, verified locally and submitted for review. Phase 1 remains deployed live at `https://gmms.clothcalc.workers.dev`; Phases 2, 3, 4 and 5 have been verified against the local PostgreSQL database and have not been applied or deployed to the live Supabase/Cloudflare environment yet. **Update (2026-12-22):** Phase 6 (shipments, commercial documents and payment follow-up) was subsequently implemented and verified locally; see [phase-6-report.md](phase-6-report.md).
**Date:** 2026-12-22
**Scope source:** Phase 5 outcomes and exit gate in [09-delivery-roadmap.md](09-delivery-roadmap.md), with the workflow designs in [03-factory-workflow.md](03-factory-workflow.md), [04-buying-house-workflow.md](04-buying-house-workflow.md) and [07-data-model.md](07-data-model.md).

## 1. Outcome

Phase 5 adds production execution, quality control and combined order risk on top of the Phase 1-4 workflow:

- **Production plans:** one plan per production order with cutting, sewing, finishing and packing lines, planned quantities, target efficiency, line-level dates, plan-level planned start/ship dates, status and notes.
- **Daily production reports:** date, section, line, plan quantity, actual quantity, manpower, working minutes, downtime minutes, delay reason and remarks; open/closed workflow with close tracking.
- **Production calculations and charts:** daily and cumulative plan/actual/variance/shortfall/WIP output, efficiency and weighted target efficiency, per-section and plan-level summaries, daily chart series and production risk evaluation.
- **Quality inspections:** fabric, trims, inline, midline, final and other inspections with scheduled date, lot/inspection quantity, sample size, AQL standard, inspector/company, pass/fail result, attachments and re-inspection links.
- **Defects and corrective actions:** defect code, description, severity, quantity, root cause, corrective action, responsible member/party, due date, status, re-inspection date and evidence; failed inspections create corrective actions with due dates, and re-inspections link back to the original inspection.
- **Combined order risk:** T&A critical/overdue risk, pending/rejected approvals, fabric/trim shortages, production shortfall/overdue plans, failed inspections and open overdue/critical defects are combined into one order/production-order risk view and dashboard section.
- **Subscription and permission enforcement:** production and quality actions are gated by `module.production` / `module.quality`, distinct role permissions, workspace membership/tenant RLS and server-side validation; operational records are never deleted by the application role.

## 2. Delivered features

### 2.1 Production plans

- `production_plans` store reference (`PPL-YYYY-0001`), order, production order, planned start/ship dates, status (`DRAFT`, `ACTIVE`, `ON_HOLD`, `COMPLETED`, `CANCELLED`), notes, creator and timestamps. One plan is allowed per production order (`PRODUCTION_PLAN_EXISTS`).
- `production_plan_lines` store section (`CUTTING`, `SEWING`, `FINISHING`, `PACKING`), line name, planned quantity, optional target efficiency percent, line planned start/end dates and remarks. Line names are unique within a section per plan (case-insensitive validation); end date before start date is rejected.
- When plan dates are omitted, planned start defaults to the earliest line start and planned ship date to the latest line end. Updating a plan can replace its lines; plan lines are editable child configuration rows and are the only Phase 5 table granted DELETE to the application role.
- Cancelled plans are locked from updates and new daily reports (`PRODUCTION_PLAN_CANCELLED`). Production updates require `production_report.update`; existing cancelled plans remain readable with full history.
- Plan list and detail views expose status, line counts, planned quantity, progress, weighted target efficiency, summary and risk.

### 2.2 Daily production reports, calculations and charts

- `production_daily_reports` store reference (`PDR-YYYY-0001`), plan/order/production order, report date, section, line name, plan quantity, actual quantity, manpower, working minutes (1-1440, default 480), downtime minutes (0-working minutes, default 0), delay reason, remarks, open/closed status and reporter/closer/closed timestamp.
- A report requires an existing plan (`PRODUCTION_PLAN_REQUIRED`). Line names are resolved against the plan lines for the report section: a single line is selected automatically, multiple lines require an explicit valid line, and a section without lines is rejected.
- Actual quantity below plan quantity requires a delay reason. Open reports can be edited and closed; closing records `closedBy`/`closedAt`, and closed reports reject edits and repeated closes with `PRODUCTION_REPORT_CLOSED`.
- Pure calculations in `production-calc.ts`:
  - `computeEfficiencyPercent(actual, plan)` rounds to 2 decimal places and returns 0 when plan quantity is not positive.
  - `summarizeProductionReports` sorts by report date/created/id and produces per-report efficiency, variance, shortfall, daily WIP, cumulative plan/actual/variance/WIP and cumulative efficiency, plus summary totals, overall efficiency, report count, shortfall count and last report date.
  - `evaluateProductionRisk` returns `NONE` for cancelled/completed plans, `CRITICAL` for an overdue plan with a shortfall or no reports, `WARNING` for a shortfall or efficiency below target, and `NONE` otherwise.
- `buildProductionPlanView` composes plan lines, reports, per-section summaries/risk, overall summary/progress, weighted target efficiency, daily chart series (plan/actual bars and cumulative line) and plan risk. `getProductionPlanOverview` exposes the overview for the production page; `listProductionPlans` and `listProductionReports` return filtered summaries.
- `src/components/workflow/production-chart.tsx` renders the plan-vs-actual and cumulative production chart from the same daily series used by the report table.

### 2.3 Quality inspections

- `quality_inspections` store reference (`QC-YYYY-0001`), order, production order, optional fabric/trim booking link, type (`FABRIC`, `TRIMS`, `INLINE`, `MIDLINE`, `FINAL`, `OTHER`), status (`SCHEDULED`, `PASS`, `FAIL`, `PENDING_REINSPECTION`, `CANCELLED`), scheduled/inspection dates, lot quantity, inspection quantity, sample size, AQL standard, inspector/company, result, remarks, report document, re-inspection parent link and creator.
- Only `SCHEDULED` inspections can be edited or cancelled; other statuses return `INSPECTION_LOCKED`. Cancelling a scheduled inspection sets `CANCELLED` and preserves history.
- Result recording requires `status` (`PASS` or `FAIL`), inspection quantity, sample size, AQL standard and inspector name. A second result on the same inspection returns `INSPECTION_RESULT_RECORDED`.
- A PASS result sets status `PASS`; a FAIL result sets status `FAIL`. If a FAIL result has no explicit defects, a default corrective action is created (`code: D1`, severity `MAJOR`, due date today + 3 days, corrective action text and responsible fallback).
- Explicit defects supplied with a FAIL result require code, description, corrective action and due date; defect codes are unique per inspection.
- Re-inspection creates a new scheduled inspection linked to the original (`reinspectionOfId`). Only failed or pending-re-inspection inspections can be re-inspected (`INSPECTION_NOT_FAILED`), and only one open re-inspection is allowed at a time (`REINSPECTION_ALREADY_OPEN`); creating one sets the original to `PENDING_REINSPECTION`. Recording a re-inspection result updates the original: a passing re-inspection restores the original to `FAIL` (keeping the failed inspection history while showing the passing re-inspection), and a failing re-inspection keeps it `PENDING_REINSPECTION`.
- `FABRIC` and `FINAL` inspection results synchronise with the linked T&A activities (`FABRIC_INSPECTION`, `FINAL_INSPECTION`): PASS completes the activity and clears an inspection delay reason; FAIL reopens/sets the delay reason. Each sync writes a `TnaActivityChange` with `changeType: 'QUALITY_SYNC'` and a workflow event.
- Inspection report documents and evidence attach through the existing document system with the new `QUALITY_INSPECTION` and `QUALITY_DEFECT` targets.

### 2.4 Defects and corrective actions

- `quality_defects` store inspection/order/production order links, code, description, severity (`MINOR`, `MAJOR`, `CRITICAL`), quantity, root cause, corrective action, responsible member/party, due date, status (`OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`, `CANCELLED`), re-inspection date, evidence document, closer and timestamps.
- Standalone defects can be added to non-cancelled inspections (`INSPECTION_CANCELLED` blocks cancelled inspections); duplicate codes per inspection are rejected.
- Updating a defect cannot set `CLOSED` (dedicated `closeDefect` action, `DEFECT_USE_CLOSE_ACTION`); closed/cancelled defects are locked (`DEFECT_CLOSED`). Allowed status transitions are validated (`INVALID_STATUS_TRANSITION`).
- `computeDefectOverdueState` derives overdue days for open/in-progress/resolved defects based on due date; closed and cancelled defects are never overdue.
- `/quality/defects` and `/quality/defects/[defectId]` provide filters, summary counts, corrective-action forms and evidence attachments.

### 2.5 Combined order risk

- `operations-risk.ts` builds one risk item per order/production-order group with deduplicated factors sorted critical first, then type; items are sorted by severity then order number.
- Risk factors combine:
  - T&A critical-path and overdue risk from `computeTnaRisk`;
  - Phase 4 approval/material alerts (pending/rejected approvals and fabric/trim shortages);
  - production shortfall, overdue plan or low-efficiency risk from `buildProductionPlanView`;
  - failed or pending-re-inspection quality inspections, escalated to `CRITICAL` for final inspections, pending re-inspection or open critical defects, and cleared when a passing re-inspection exists;
  - open corrective actions/defects, escalated to `CRITICAL` when overdue or critical severity.
- `getOperationsRisk` reads the combined risk list with workspace read access; `getOrderRisk` filters to an order; `/risk` displays summary, filters and grouped factors. The dashboard summary adds gated `production`, `quality` and `operationsRisk` sections.

### 2.6 Subscription, permission and audit controls

- Module gates: production services require `module.production` and a production permission; quality services require `module.quality` and a quality/defect permission. Disabled modules return `FEATURE_NOT_ENABLED` and hide the corresponding dashboard sections without deleting data.
- Seeded role scope verified in tests:
  - `production` role manages plans and daily reports but cannot record QC results or manage inspections/defects.
  - `quality` role manages inspections, results, re-inspections and defects but cannot create/update production plans or reports.
  - `merchandiser` can update production plans per its seeded `production_report.update` permission and read production/quality, but cannot create plans/reports, close reports, create inspections/defects, record QC results or close defects.
  - `viewer` is read-only across Phase 5 records.
- Every production and quality command runs zod validation server-side, resolves records inside the tenant transaction, logs audit actions (`workflow.production_*`, `workflow.quality_*`, `workflow.defect_*`, `workflow.tna_activity_quality_synced`) and adds order timeline events.
- No new commercial limits or pricing are hardcoded. Seat/licence behaviour continues through the existing team membership system, and no automatic deletion occurs on quota exhaustion or subscription expiry.

## 3. Database changes

Two migrations were added and applied to the local `gmms` and `gmms_test` databases:

1. `prisma/migrations/20261222020000_phase5_production_quality/migration.sql` - enums (`ProductionSection`, `ProductionPlanStatus`, `ProductionReportStatus`, `QualityInspectionType`, `QualityInspectionStatus`, `DefectSeverity`, `DefectStatus`) and five tables:
   - production: `production_plans`, `production_plan_lines`, `production_daily_reports`;
   - quality: `quality_inspections`, `quality_defects`.
2. `prisma/migrations/20261222021000_phase5_rls/migration.sql`:
   - enables PostgreSQL row-level security on all five Phase 5 tables with tenant-isolation policies using `app_current_workspace_id()` / `app_has_workspace_access()`;
   - grants `gmms_app` SELECT/INSERT/UPDATE on `production_plans`, `production_daily_reports`, `quality_inspections` and `quality_defects` (no DELETE), and SELECT/INSERT/UPDATE/DELETE on `production_plan_lines`;
   - relies on missing DELETE grants for operational records (no Phase 5 triggers were added).

Notable constraints and indexes:

- unique plan number per workspace, one production plan per production order, unique report number per workspace, unique inspection number per workspace, unique `(plan_id, section, line_name)` and unique `(inspection_id, code)`;
- tenant-prefixed indexes for plan status/order, plan line section, daily report order/date/section, inspection status/date/type/order and defect status/due date/order queries.

Local migrations were applied with `psql`; `_prisma_migrations` bookkeeping remains absent locally as in earlier phases and migration folders are the source of truth. Prisma client validation and generation succeeded from the updated schema.

## 4. Key implementation files

- Pure calculations: `src/lib/workflow/production-calc.ts`.
- Workflow services: `src/lib/workflow/production.ts`, `src/lib/workflow/quality.ts`, `src/lib/workflow/operations-risk.ts`; extended `src/lib/workflow/documents.ts` (new targets `QUALITY_INSPECTION`, `QUALITY_DEFECT`, `PRODUCTION_REPORT`) and `src/lib/dashboard/service.ts` (production/quality/operationsRisk sections).
- Server actions: `src/app/actions/phase5.ts`.
- UI: `src/app/app/[workspaceId]/{production,quality,risk}/**`, `src/components/forms/plan-lines-editor.tsx`, `src/components/workflow/production-chart.tsx`, updated dashboard quick actions/watchlists, navigation and icons.
- Schema/migrations: `prisma/schema.prisma`, `prisma/migrations/20261222020000_phase5_production_quality/`, `prisma/migrations/20261222021000_phase5_rls/`.
- Tests: `tests/phase5.integration.test.ts`, run by `npm test` after Phase 1-4.

## 5. Verification findings and corrections

- **Production plan view snapshot:** `production_plan_lines` are replaced on plan update so line changes remain authoritative; plans, reports, inspections and defects are never deleted by `gmms_app`, and tests assert the missing DELETE privilege and denied direct DELETE attempts.
- **Plan line validation:** line uniqueness is checked case-insensitively per section in the service before persistence; database unique index enforces the stored tuple.
- **Quality result / reinspection linkage:** a passing re-inspection keeps the original inspection record in `FAIL` (with `PENDING_REINSPECTION` only while awaiting a re-inspection), so the failed inspection remains visible in history while the combined risk rule clears the failed-inspection factor when a passing re-inspection exists.
- **Defect close action:** updating a defect directly to `CLOSED` returns `DEFECT_USE_CLOSE_ACTION` before the transition check; the dedicated close action records the closer and prevents repeat close (`DEFECT_CLOSED`).
- **TNA quality sync scope:** only `FABRIC` and `FINAL` inspections sync to T&A activities by design; TNA changes are appended with `changeType: 'QUALITY_SYNC'`.
- **Test fixture category:** Phase 5 tests use the Woven category/template (zero shipment-offset shift) so a fresh future-shipment order has no pre-existing TNA risk factor, isolating production/quality risk assertions.
- No schema, RLS or grant changes were required after the final verification pass.

## 6. Testing and verification

Command: `npm test` (runs `tsc -p tsconfig.test.json` and the Phase 1-5 suites against `gmms_test` with `.env.test`). The destructive test database is reset/seeded before each test.

**Result (2026-12-22):**

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Phase 3 integration suite | 7 tests passed, 0 failed |
| Phase 4 integration suite | 6 tests passed, 0 failed |
| Phase 5 integration suite | 5 tests passed, 0 failed |
| Application typecheck (`npm run typecheck`) | 0 errors |
| Test build (`tsc -p tsconfig.test.json`) | Passed |
| Next.js production build (`npm run build`) | Passed; all application routes and Phase 5 pages compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed; worker saved to `.open-next/worker.js` |

Phase 5 tests:

| Test | Coverage |
|---|---|
| Calculations | Efficiency rounding/guards, cumulative plan/actual/variance/WIP/efficiency and summary fixtures, production risk states (on track, low efficiency, shortfall, overdue shortfall, no reports, cancelled/completed), inspection pass-rate arithmetic and defect overdue state. |
| Production plans and reports | Plan creation/line validation/unique line/date guards/duplicate plan conflict, plan update/status/date defaults, report creation guards (missing plan, downtime, delay reason, line resolution), cumulative report metrics and overview, chart daily series, production document attach, report update/close and closed-report locks, list/filter summaries, risk escalation to critical, combined order risk and dashboard production/operations-risk sections, plan cancellation locks and risk clearing, timeline/audit coverage. |
| Quality inspections and defects | Inspection scheduling/update/attachment, PASS result and duplicate result denial, cancellation locks, FAIL default corrective action due date, explicit critical/minor defects and overdue flags, standalone defect/duplicate code guard, defect update/close locks, re-inspection lifecycle (passing and failing, duplicate open re-inspection denial), fabric/final TNA sync and `QUALITY_SYNC` changes, combined risk escalation and clearing, defect/stored inspection summaries, dashboard quality section, timeline/audit coverage. |
| Permissions and feature gates | Seat assignment for invited production/quality/merchandiser/viewer roles; production role plan/report management and denied QC actions; quality role inspection/defect management and denied production plan/report actions; merchandiser plan-update read/update scope with denied create/close/QC-result/defect management; viewer read-only; `module.production` and `module.quality` feature gates and dashboard section visibility; audit/validation boundaries. |
| Isolation and compatibility | Rows in all five Phase 5 tables for owning workspace, zero rows for app role without tenant context and for second workspace; cross-tenant `NOT_FOUND`/empty-list denials across production/quality/risk services; direct `withTenant` lookups hidden; least-privilege privilege checks (SELECT/INSERT/UPDATE true and DELETE false for plans/reports/inspections/defects, DELETE true on plan_lines) and denied direct DELETEs; buying-house allocation-based production plan/report/inspection creation and cross-tenant denial; audit actions. |

Verification notes:

- Phase 5 pages (`/production`, `/production/[productionOrderId]`, `/quality`, `/quality/new`, `/quality/[inspectionId]`, `/quality/defects`, `/quality/defects/[defectId]`, `/risk`) and dashboard changes are included in the production build and OpenNext Worker bundle. No browser E2E or `workerd` HTTP smoke test was added; behavior is verified at service/integration level plus production/OpenNext build compilation.
- The live Cloudflare Worker remains the Phase 1 deployment. The Workers Free plan 10 ms CPU limitation (error 1102/503) is unchanged; no paid upgrade or crypto parameter change was made.

## 7. Documentation updated

- [README.md](../README.md) - Phase 1-5 status, Phase 5 delivered features, test/build results, Phase 5 test coverage list, setup/migration notes and documentation index.
- [docs/03-factory-workflow.md](03-factory-workflow.md) and [docs/04-buying-house-workflow.md](04-buying-house-workflow.md) - implementation-status notes for Phase 5 production/quality/combined risk, with shipment/payment steps still planned.
- [docs/09-delivery-roadmap.md](09-delivery-roadmap.md) - Phase 5 implementation status with link to this report.
- [docs/phase-1-report.md](phase-1-report.md), [docs/phase-2-report.md](phase-2-report.md), [docs/phase-3-report.md](phase-3-report.md) and [docs/phase-4-report.md](phase-4-report.md) - status lines updated to reflect subsequent local Phase 5 implementation.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **Live Phase 5 deployment is pending.** Phases 2-5 migrations/RLS have been applied only to local `gmms`/`gmms_test`; production Supabase still needs the Phase 2-5 migrations/RLS applied with the owner role and the Worker redeployed. The Workers Free plan CPU limit remains a deployment blocker for reliable live use.
2. **Production and quality exports are not included in Phase 5.** Phase 5 delivers on-screen production/quality/risk views and charts; dedicated CSV/XLSX/PDF export routes for production plans/reports, inspections/defects or combined risk are not added in this phase.
3. **Quality-TNA sync is limited to fabric and final inspections.** Inline, midline, trims and other inspection results are tracked in quality records and combined risk but do not update TNA activities directly.
4. **Passing re-inspection keeps the original inspection status as `FAIL`.** The original failed inspection remains in history with its defect records, while the linked passing re-inspection clears the failed-inspection risk factor; users see both records in the inspection detail. There is no automatic defect closure when a re-inspection passes (defects close through the corrective-action workflow).
5. **No automatic deletion or archival.** Operational Phase 5 records are retained; plans/reports/inspections/defects cannot be deleted by the application role. Plan line replacement is the only deletion path.
6. **No external quality portal or live notifications.** Inspection/defect records are maintained internally; there is no buyer/inspector portal or quality-specific reminder scheduler. Reminder/escalation expansion remains Phase 8.
7. **Combined risk is derived on read.** Order risk is computed from live TNA, approval/material, production and quality records rather than stored as a mutable flag, so it reflects source fixes immediately; it is not a historical risk-snapshot report.
8. **No live email provider, payment gateway, managed cron or CI pipeline.** Those remain Phase 8/future operations work.

## 9. Phase 5 exit-gate checklist

- [x] Production plans for cutting/sewing/finishing/packing with line allocation, planned quantities, line dates, target efficiency and plan status/notes; daily reports with date, section, line, plan/actual quantity, manpower, working minutes, downtime and delay reasons.
- [x] Accurate daily production totals, efficiency, target vs actual, cumulative output and WIP calculations verified against pure fixtures and persisted report/overview fixtures; production charts use consistent totals.
- [x] Quality inspections (fabric, trims, inline, midline, final/other) with AQL, sample size, pass/fail result, re-inspection links and report attachments; defects/corrective actions with due dates, severity, status, evidence and close action; failed inspections create corrective actions and flag order risk.
- [x] Combined order risk rules combine T&A, approvals, materials, production and failed inspections/defects, with deduplicated sorted factors and passing re-inspection clearing; dashboard and `/risk` views expose the result.
- [x] Permissions, role scope, subscription feature gates (production/quality), validation, tenant isolation, RLS and least-privilege grants verified for all five Phase 5 tables; audit and timeline records on mutations.
- [x] Phase 1 (7/7), Phase 2 (5/5), Phase 3 (7/7), Phase 4 (6/6) and Phase 5 (5/5) tests pass; typecheck, production build and OpenNext Cloudflare build pass.
- [x] Documentation updated before this report.
- [ ] Phase 5 owner review/approval - pending.
- [ ] Live Phase 5 migration/deployment and `workerd`/browser smoke verification - pending (Workers Paid plan decision still required for reliable live usage).

## 10. Recommended next step

Review this report, the README, the `/production`, `/quality` and `/risk` pages and the local test suite, focusing on production cumulative calculations, failed-inspection corrective actions/re-inspections, TNA quality sync and combined order risk. After Phase 5 approval, proceed to Phase 6 (shipment, commercial documentation and payment follow-up) behind its own gate; do not begin Phase 6 before approval. Apply the Phase 2-5 migrations and Worker deployment only after resolving the Workers Free CPU limit and planning production data/defaults backfill.

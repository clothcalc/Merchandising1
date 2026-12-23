# Phase 7 implementation report - Reports, analytics and management dashboard

**Status:** Phase 7 implemented, verified locally and submitted for review. Phase 1 remains deployed live at `https://gmms.clothcalc.workers.dev`; Phases 2-7 have been verified against the local PostgreSQL database and have not been applied or deployed to the live Supabase/Cloudflare environment yet.
**Date:** 2026-12-23
**Scope source:** Phase 7 outcomes and exit gate in [09-delivery-roadmap.md](09-delivery-roadmap.md), with the reporting rules in [03-factory-workflow.md](03-factory-workflow.md), [04-buying-house-workflow.md](04-buying-house-workflow.md), [07-data-model.md](07-data-model.md) and the role/permission catalogue in [02-rbac-matrix.md](02-rbac-matrix.md). Delivered as one pass across the whole Phase 7 scope: 17 report definitions (the 15 roadmap reports plus `outstanding-payments` and `shipment-value`), the shared `/reports` page, the export route, dashboard delivery signals with drill-downs, `/platform/analytics` and a billing MRR/ARR panel.

## 1. Outcome

Phase 7 turns the operational ledger of Phases 2-6 into reconciled reporting and management visibility:

- **One report engine, one source of truth.** `buildReport` loads the filtered source rows once inside a single `withTenant` transaction and derives every requested report from that one `ReportContext`. The screen, the CSV/XLSX/PDF exports and the dashboard therefore cannot disagree about order value, shipped quantity, collection percentage or on-time delivery.
- **All 15 roadmap reports plus 2 commercial roll-ups** across Management, Merchandising and Commercial families, each with its own natural date basis, columns, summary tiles and per-currency totals.
- **Shared filter bar** for date range, buyer, factory, merchandiser, order, department, status and search; order-scoped filters narrow the order set once, record-level filters (department, status) narrow their own report. Every filter is validated server-side; malformed dates and ids are discarded rather than widening a query.
- **Server-side exports** (CSV, XLSX, PDF) with a filter summary, date basis, generated-at timestamp and per-currency footer; each export writes a `report.exported` audit row and each rejected or failed attempt writes a `report.export_failed` row.
- **Dashboard delivery signals**: compact strip for on-time shipment %, delayed orders, overdue T&A and pending approvals, with worst-5 drill-down lists linking to existing order/shipment/T&A detail pages. The signal definitions match the Phase 7 reports exactly.
- **Super Admin platform analytics** at `/platform/analytics` (dedicated route segment with a SUPER_ADMIN gate): MRR, ARR, revenue by plan/country, active/trialing/past-due/expired counts, paid seats, churn and trial-conversion windows, invoice collection by currency, recent workspaces and documented definitions. A compact read-only MRR/ARR panel was added to the workspace billing page using the same monthly-normalised price × seats rule.
- **Isolation and permissions:** `report.read`/`report.export` permissions, the `module.reports` feature gate, tenant RLS through the existing `withTenant` transaction, cross-tenant refusal and audit of export outcomes.

## 2. Delivered features

### 2.1 Report catalogue

`src/lib/reports/catalog.ts` is the single registry. Route handlers validate the `report` query value against it, so an unknown key can never reach the data layer. Column layouts drive both the screen table and the export writers, and the PDF layout reuses the same label/width/alignment metadata.

| Family | Report key | Title | Date basis |
|---|---|---|---|
| Management | `buyer-wise` | Buyer-wise performance | Order delivery date |
| Management | `factory-wise` | Factory-wise performance | Production order delivery date |
| Management | `merchandiser-performance` | Merchandiser performance | Order delivery date |
| Management | `delivery-performance` | Delivery performance | Order delivery date (due vs first confirmed shipment) |
| Management | `distressed-orders` | Delayed and at-risk orders | Order delivery date |
| Management | `pending-tna` | Pending T&A activities | Effective planned date |
| Merchandising | `activity` | Merchandising activity (day/week/month grouping) | Natural date of each record |
| Merchandising | `pending-approvals` | Pending buyer approvals | Approval deadline |
| Merchandising | `sample-status` | Sample status | Sample request date |
| Merchandising | `material-status` | Fabric and trims status | Required in-house date |
| Merchandising | `production-status` | Production progress | Production order delivery date |
| Merchandising | `shipment-status` | Shipment status | Actual shipment date, ETD fallback |
| Commercial | `order-value` | Order value | Order delivery date |
| Commercial | `buyer-sales` | Buyer-wise sales | Order delivery date |
| Commercial | `outstanding-payments` | Outstanding payments | Invoice issue date |
| Commercial | `shipment-value` | Shipment value | Actual shipment date, ETD fallback |
| Commercial | `collection-status` | Collection status | Invoice due date |

- Each `ReportTable` carries `key`, `title`, `dateBasis`, `columns`, `rows`, formatted `summary` tiles, `currencyTotals`, and an `emptyMessage`. Every table satisfies the same contract, so partial screen/export drift is structurally impossible.
- Cross-order money is grouped **by currency only** (`CurrencyAccumulator`); currencies are never summed or converted. Per-currency totals are populated for the seven money-bearing reports and emitted in export footers.
- Missing dates: once a date range is applied, records without a natural date cannot be proven to belong to the range and are excluded; the activity report keeps the full bucket series for bounded ranges.
- Delivery performance is measured at order level: contractual delivery date vs the first confirmed (non-cancelled) shipment actual date, with unshipped orders counted as unmeasured rather than on time. The dashboard uses the same definition.

### 2.2 Filters and query helpers

`src/lib/reports/filters.ts`:

- `parseReportFilters` normalises and discards malformed dates/uuids, swaps an inverted `from`/`to` pair and trims text filters to a bounded length. `reportFilterQuery` serialises filters back into links (used by the page and by exports). `describeFilters` produces the human-readable `Filters` summary including resolved buyer/factory/merchandiser/order labels. `presetRange`/`parseReportPeriod` provide All/Day/Week/Month/Year presets against the workspace-local today.
- `src/lib/reports/context.ts` loads every source row the reports need: orders (with buyer, production orders, factory), T&A activities, approval requests, samples (with latest revision), fabric and trim bookings (with deliveries), daily production reports, shipments (with allocations) and commercial invoices (with receipts). The loader applies the order-scoped filters once and derives shared lite structures plus filter labels. Each collection is capped at `MAX_SOURCE_ROWS = 15000`; the bundle reports `truncated` when a cap is reached and the page shows a banner.
- `src/lib/reports/calc.ts` holds the pure calculations: `CurrencyAccumulator` (per-currency rollups, rounded at add time), `computeDeliveryPerformance`, `buildBucketSeries` (continuous day/week/month buckets with zero-filled gaps), `percent`, `round2`, `round4`.

### 2.3 Reports page

`/app/[workspaceId]/reports` (`src/app/app/[workspaceId]/reports/page.tsx`):

- One page with a report-type selector grouped by family, a shared filter bar (date range + presets, buyer, factory, merchandiser, order, department, status, search, activity grouping), and one report rendered at a time.
- Each report renders its title, date basis, summary tiles (with tone colours), per-currency totals and the responsive table. Empty results show the report's `emptyMessage`.
- Export links (`CSV`, `XLSX`, `PDF`) carry the selected report key, grouping and filter query string, and are shown only when the member has `report.export`.
- The page is entered from the Merchandising navigation group; the active navigation state is wired in `app-shell.tsx`.

### 2.4 Export route and audit

- `GET /api/workspaces/[workspaceId]/exports/reports` (`src/app/api/workspaces/[workspaceId]/exports/reports/route.ts`) is a thin `getCurrentSession()` wrapper over `exportReportResponse` in `src/lib/reports/export.ts`.
- `exportReportResponse({ workspaceId, userId, params })` validates the report key and format, parses the same filters as the page, builds the report through `buildReportExport` (which requires `report.export`), and returns:
  - **CSV** (`text/csv; charset=utf-8`), **XLSX** (OpenXML spreadsheet bytes) or **PDF** (generated with the hand-rolled table renderer in `src/lib/workflow/office.ts`).
  - Meta header rows: title, `Date basis`, `Filters` (joined summary, or `All records (no filters applied)`), `Generated at` (`<ISO> UTC`) and a blank row, followed by column header, data rows and per-currency footer rows.
  - Filenames `gmms-report-<key>-<YYYY-MM-DD>.<csv|xlsx|pdf>` and `Cache-Control: no-store`.
- Every successful export writes one `report.exported` audit row (`entityType: REPORT_EXPORT`) carrying report key, title, format, filter summary, row count, outcome `SUCCESS`. Unknown report keys (400), application errors and thrown errors write `report.export_failed` rows with the outcome `FAILED` and a reason. Audit writes run inside the tenant transaction for the actor; an audit failure is logged and never turns a response into an error, and unauthenticated requests return 401 without writing a row.
- No new dependency was added: CSV uses the existing writer, XLSX and the table PDF renderer reuse `src/lib/workflow/office.ts` (`buildTablePdf`/`pdfTableResponse` added additively; the existing `pdfResponse` output is unchanged for Phase 2-6 tests).

### 2.5 Dashboard delivery signals

- `src/lib/dashboard/delivery-signals.ts` adds `getDeliverySignals(access)` and the feature/permission-aware `getDeliverySignalsIfAllowed(access)`.
- Signals: on-time shipment percentage over orders with a confirmed shipment actual date in the last 90 days (same definition as the delivery-performance report), delayed open orders (past contractual date with an unshipped balance), overdue T&A count plus the five worst activities, and pending approval count/overdue count.
- The dashboard (`src/app/app/[workspaceId]/dashboard/page.tsx`) renders a compact strip with these figures and worst-5 drill-down lists linking directly into the existing order, shipment and T&A detail pages (new tab). The strip is hidden when the member cannot read orders or the linked modules are disabled.

### 2.6 Platform analytics and billing MRR/ARR

- `src/lib/platform/analytics.ts` provides `getPlatformActor`, `isPlatformAdmin` and `getPlatformAnalytics`. Platform analytics is the only cross-tenant surface: it reads with the system Prisma client and is gated solely on an active `PlatformRoleAssignment` (`SUPER_ADMIN`), not a workspace permission. `getPlatformActor` loads the session helper lazily so the pure analytics functions remain importable outside a request scope while the page still redirects/denies through `PermissionError`.
- `/platform/analytics` (`src/app/platform/analytics/page.tsx` + `src/app/platform/layout.tsx`) is a dedicated route segment outside the workspace shell with its own SUPER_ADMIN guard. It shows workspace counts (company/personal), subscription state counts, paid seats, MRR/ARR by currency, revenue by plan and by country, churn/trial conversion windows, invoices outstanding/collected by currency, recent workspaces, and the definition notes.
- Revenue basis (documented in code and on the page): **MRR** is `Subscription.currentPlanPrice` normalised to a month (yearly ÷ 12) × `seatQuantity` for paying statuses (`ACTIVE`, `PAST_DUE`, `GRACE`); **ARR** is MRR × 12; figures are grouped by currency and never converted. **Collected revenue** comes from billing invoices (paid/amount due), which differs from MRR by design (billed history versus forward run rate).
- The workspace billing page (`src/app/app/[workspaceId]/billing/page.tsx`) adds a compact read-only recurring-revenue panel (MRR, ARR, paid seats, billing interval, definition note) using the same monthly-normalised price × seats rule, and stays gated by the existing billing permissions.

### 2.7 Permissions, isolation and audit

- `requireReportAccess(userId, workspaceId, permission = 'report.read')` composes `requireWorkspaceAccess` with the `module.reports` feature. `buildReport` checks `report.read`; `buildReportExport` checks `report.export`. Disabled feature → `FEATURE_NOT_ENABLED` (402); non-member/cross-tenant → `NOT_FOUND` (404); missing permission → `FORBIDDEN` (403).
- All report reads run inside `withTenant`, so PostgreSQL RLS and the least-privilege `gmms_app` role apply unchanged; no new tables or migrations were needed.
- Export attempts are audited on success and failure as described in 2.4.
- The report catalogue labels and definitions are read from TypeScript code (not hardcoded commercial limits); no prices or business limits were introduced in this phase.

## 3. Key implementation files

- Report engine: `src/lib/reports/{types,catalog,filters,calc,context,service,export}.ts`.
- Export route: `src/app/api/workspaces/[workspaceId]/exports/reports/route.ts`; table PDF helper in `src/lib/workflow/office.ts` (`PdfColumn`, `PdfTableOptions`, `buildTablePdf`, `pdfTableResponse`).
- Reports page: `src/app/app/[workspaceId]/reports/page.tsx`.
- Dashboard signals: `src/lib/dashboard/delivery-signals.ts`, wired in `src/app/app/[workspaceId]/dashboard/page.tsx`.
- Platform analytics: `src/lib/platform/analytics.ts`, `src/app/platform/analytics/page.tsx`, `src/app/platform/layout.tsx`; billing panel in `src/app/app/[workspaceId]/billing/page.tsx`.
- Navigation: `src/components/app/nav.ts` (Reports added to the Merchandising group), `src/components/app/app-shell.tsx`.
- Tests: `tests/phase7.integration.test.ts`, appended to the `npm test` chain in `package.json`.

## 4. Database changes

None. Phase 7 reads the tables created in Phases 2-6 through the existing tenant RLS; no migration, view or index was added. (Indexes introduced by earlier phases already cover the report queries' workspace-scoped order/date filters.)

## 5. Verification findings and corrections

- **Deterministic ordering for screen/export parity:** the first parity run exposed that tied rows in T&A activities/approvals/samples/daily reports could be returned in different order by two identical queries, making the screen and export row order differ. `loadReportContext` now uses total `orderBy` clauses with an `id` tiebreaker for those collections (plus production-order ordering inside each order), so repeated builds and exports are identical.
- **Platform analytics test importability:** `platform/analytics.ts` statically imported the session helper through `src/lib/auth/next.ts`, which carries the `server-only` marker and blocked importing the analytics module in the integration suite. The import is now lazy inside `getPlatformActor`; the session gate and page behaviour are unchanged, while `isPlatformAdmin`/`getPlatformAnalytics` remain testable.
- **Factory-wise summary semantics:** the factory-wise report groups by factory + currency, so one factory with USD and EUR books shows two lines; the summary "Factories" count reflects the grouped lines rather than distinct factory names. The suite asserts the grouped behaviour and the per-currency totals.
- **Export route extraction:** the whole export pipeline (success, unknown report, thrown error, audit rows) lives in `src/lib/reports/export.ts` so the integration suite exercises the shipped code path rather than a copy; the route is a thin `getCurrentSession()` wrapper.
- **Cross-tenant audit attempt:** when a caller tries to export another workspace's report, the refusal is returned (404) and the audit write inside the target tenant transaction is refused by RLS; the audit failure is logged and never fatal, which the suite verifies alongside the status code.
- **T&A generation in fixtures:** confirming fixture orders auto-generates T&A plans; overdue T&A-driven figures (distressed at-risk orders, merchandiser overdue counts, dashboard overdue count) are recomputed by the test directly from the stored activities using the same `computeActivityView` definition, so assertions are independent of template dates relative to today.

## 6. Testing and verification

Command: `npm test` (runs `tsc -p tsconfig.test.json` and the Phase 1-7 suites against `gmms_test` with `.env.test`). The destructive test database is reset/seeded before each test.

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
| Application typecheck (`npm run typecheck`) | 0 errors |
| Test build (`tsc -p tsconfig.test.json`) | Passed |
| Next.js production build (`npm run build`) | Passed; `/reports`, `/platform/analytics` and the export route compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed; worker saved to `.open-next/worker.js` |

Phase 7 tests (`tests/phase7.integration.test.ts`):

| Test | Coverage |
|---|---|
| Building blocks | Catalogue size/families/unique keys/PDF columns, report-key lookup, filter parsing (invalid dates, inverted range, malformed uuids, trimmed text, round-trip query, resolved filter summary, presets), `percent`, delivery-performance math (on-time, late, unshipped), per-currency accumulation, week bucket series with zero-filled gaps. |
| Unbounded reconciliation (multi-currency, multi-merchandiser fixture) | Three orders (USD on-time fully shipped + partially paid invoice; EUR past-due unshipped + open invoice; USD in production with partial booked shipment, plan/daily report, sample, fabric+trim bookings, open/overdue approvals), two buyers, two merchandisers. Every one of the 17 report tables is asserted against fixture figures: row shapes, buyer/factory/merchandiser groupings, ordered/shipped/produced quantities, per-currency totals, invoiced/collected/outstanding splits, shipment value, aging buckets, summary tiles, report row counts for pending T&A against stored activities, and `loadReportFilterOptions`. |
| Narrowed filters | Buyer filter (single buyer, single currency), date range bound to each report's natural date field, merchandiser filter, single-order filter across order/record reports, order status filter (matching and non-matching), department filter for pending T&A against stored activities, search filter. Also asserts empty-state messages and that order-scoped filters shrink record-level reports. |
| Screen/export parity and exports | For every one of the 17 report definitions under a narrowed filter set: `buildReport` screen table equals `buildReportExport` table (rows and currency totals) and `reportExportRows` matches column labels, cell count and footer. CSV export asserts content type, filename, title, date basis, resolved filter summary, generated timestamp, cell values and filter exclusion; XLSX export asserts filename and zip magic; PDF export asserts filename, content type and `%PDF` header; success audit rows for csv/xlsx/pdf; unknown report returns 400 and writes `report.export_failed` with reason `Unknown report key`; unauthenticated export returns 401 and writes no audit row. |
| Tenant isolation and permission gates | Second workspace (buying-house) order is invisible from the first workspace and the first workspace's rows/totals are unchanged; the second workspace sees only its own order; cross-tenant `buildReport` throws `NOT_FOUND` and cross-tenant export returns 404; disabling `module.reports` makes `buildReport` throw `FEATURE_NOT_ENABLED` (402) and export write a `report.export_failed` row; re-enabling restores access. |
| Dashboard delivery signals | On-time measurement and percentage equal the delivery-performance report definition; delayed open order drill-down points to the past-due order with the right overdue days and quantities and resolves to an existing order; overdue T&A count matches a recomputation from stored activities and drill-down ids exist; pending approval counts; `getDeliverySignalsIfAllowed` returns signals when allowed and `null` when both linked modules are disabled. |
| Platform analytics | Regular workspace owner is not a platform admin; seeded platform administrator is; MRR/ARR computed from an explicitly priced subscription (`currentPlanPrice`, seats, interval) matches both per-currency totals and the per-plan revenue line (monthly `100 × 5 = 500` MRR / `6000` ARR); yearly `1200 × 4 seats` normalises to `400` MRR / `4800` ARR; totals, paid seats, definition notes and churn window are asserted. |

Verification notes:

- `/reports`, `/platform/analytics` and the report export route are included in the production build and OpenNext Worker bundle. No browser E2E or `workerd` HTTP smoke test was added; behaviour is verified at service/integration level plus production/OpenNext build compilation.
- The live Cloudflare Worker remains the Phase 1 deployment. The Workers Free plan 10 ms CPU limitation (error 1102/503) is unchanged; no paid upgrade or crypto parameter change was made.

## 7. Documentation updated

- [README.md](../README.md) - Phase 1-7 status, Phase 7 delivered features, test/build results, Phase 7 test coverage list and documentation index.
- [docs/09-delivery-roadmap.md](09-delivery-roadmap.md) - Phase 7 implementation status with link to this report.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **Live Phase 7 deployment is pending.** There are no new migrations for Phase 7, but the Phase 2-6 migrations/RLS and the updated Worker still need to be applied/redeployed to the live Supabase/Cloudflare environment. The Workers Free plan CPU limit remains a deployment blocker for reliable live use.
2. **No currency conversion.** Cross-order monetary totals are grouped by currency only; there is no FX table or conversion to the workspace base currency, by design.
3. **Source-row cap.** Each report collection is capped at 15,000 rows per request with a truncation banner; very large ledgers would need a server-side summary job rather than the on-request aggregate.
4. **Single-table exports.** Exports carry the selected report's lead table (header, rows, per-currency footer) with the filter/date/timestamp meta header; multi-sheet workbooks, scheduled/emailed reports and saved report definitions are not included.
5. **PDF renderer is hand-rolled.** Table PDFs use the plain text-only renderer in `office.ts` (no embedded fonts, charts or images) and keep the Phase 2-6 no-new-dependency constraint; no browser print flow for the new reports was added (downloads only).
6. **Activity buckets only.** The activity report buckets by day/week/month; cross-order value/cost rollups beyond the listed reports are not included.
7. **Platform analytics reads the live system database.** Figures reflect current subscription and billing invoice records; there is no historical snapshot table or period-over-period growth series beyond the 30-day churn/trial window.
8. **No automatic deletion or archival.** Report queries are read-only and do not change operational data.
9. **No live email provider, payment gateway, managed cron or CI pipeline.** Those remain Phase 8/future operations work.

## 9. Phase 7 exit-gate checklist

- [x] Report totals reconcile with source transactions across filters and exports: all 17 report definitions are asserted against the multi-currency fixture (unbounded and narrowed), and screen/export tables are byte-comparable through `reportExportRows`.
- [x] Excel/PDF exports are generated server-side with selected filters and tenant permissions: CSV/XLSX/PDF responses, meta header/filter summary/timestamp, permission/feature gates, tenant isolation and success/failure audit rows are covered.
- [x] MRR/ARR/revenue definitions agree between dashboard and exports: platform analytics and the billing recurring-revenue panel share the monthly-normalised price × seats rule; monthly and yearly normalisation cases are asserted.
- [x] Dashboard delivery signals reconcile with report definitions and drill down to existing records.
- [x] Subscription feature gate (`module.reports`), `report.read`/`report.export` permissions, tenant isolation and export audit outcomes are verified.
- [x] Earlier phases still pass: Phase 1 (7/7), Phase 2 (5/5), Phase 3 (7/7), Phase 4 (6/6), Phase 5 (5/5), Phase 6 (6/6) and Phase 7 (7/7) tests pass; typecheck, production build and OpenNext Cloudflare build pass.
- [x] Documentation updated before this report.
- [ ] Phase 7 owner review/approval - pending.
- [ ] Live Phase 7 Worker redeployment and `workerd`/browser smoke verification - pending (Workers Paid plan decision still required for reliable live usage).

## 10. Recommended next step

Review this report, the README, the `/reports`, `/platform/analytics` and dashboard/billing changes and the local test suite, focusing on report reconciliation for multi-currency/multi-merchandiser portfolios, export filter summaries and audit rows, dashboard drill-downs and the MRR/ARR definition split between run-rate and collected revenue. After Phase 7 approval, proceed to Phase 8 (email integration, advanced notifications, performance/security work and payment gateway go-live) behind its own gate; do not begin Phase 8 before approval. Apply the Phase 2-6 migrations and Worker deployment only after resolving the Workers Free CPU limit and planning production data/defaults backfill.

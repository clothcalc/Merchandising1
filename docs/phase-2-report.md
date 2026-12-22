# Phase 2 implementation report — Inquiry, costing, quotation and orders

**Status:** Phase 2 implemented, verified locally and submitted for review. Phase 1 remains deployed live at `https://gmms.clothcalc.workers.dev`; Phase 2 has not been applied or deployed to the live Supabase/Cloudflare environment yet. **Update (2026-12-22):** Phase 3 (T&A, daily follow-up and notifications) was subsequently implemented and verified locally; see [phase-3-report.md](phase-3-report.md). **Update (2026-12-22):** Phase 4 (samples, buyer approvals, lab dips, fabric and trims) was also implemented and verified locally; see [phase-4-report.md](phase-4-report.md). **Update (2026-12-22):** Phase 5 (production plans/reports, quality inspections/defects and combined order risk) was also implemented and verified locally; see [phase-5-report.md](phase-5-report.md). **Update (2026-12-22):** Phase 6 (shipments, commercial documents and payment follow-up) was also implemented and verified locally; see [phase-6-report.md](phase-6-report.md).
**Date:** 2026-12-21
**Scope source:** Phase 2 outcomes and exit gate in [09-delivery-roadmap.md](09-delivery-roadmap.md), with the workflow designs in [03-factory-workflow.md](03-factory-workflow.md) and [04-buying-house-workflow.md](04-buying-house-workflow.md).

## 1. Outcome

Phase 2 adds the complete commercial workflow from buyer inquiry to confirmed order:

- **Factory mode:** inquiry -> costing template/sheet -> immutable costing versions, revisions and approvals -> quotation versions, negotiation, approval and acceptance -> idempotent conversion to an order -> order confirmation -> automatic production order for the factory.
- **Buying-house mode:** the same path plus multi-factory RFQs, factory quotation versions, side-by-side FOB/lead-time comparison, costing with commission/service-charge/margin fields, and order confirmation followed by manual factory allocations with factory PO numbers and over-allocation guards.

Every command is validated server-side and runs inside a tenant transaction with role permissions, module feature checks, workspace-mode checks and subscription/active-order-limit enforcement. The Phase 1 integration suite still passes unchanged, and the new Phase 2 suite exercises the full paths, revision history and denial cases against a real PostgreSQL database.

## 2. Delivered features

### 2.1 Catalog, inquiries and documents

- Product categories, buyer categories, buyer styles and a style catalogue page (`/catalog`), seeded per workspace with sensible default categories/templates and editable through catalog services.
- Inquiry creation, listing, detail and update with automatic workspace references (`INQ-YYYY-0001` format), buyer/contact/style/category links, quantity, target FOB, currency, target delivery date, fabric/measurement/sample fields and assigned merchandiser.
- Inquiry lifecycle statuses `NEW`, `UNDER_REVIEW`, `COSTING_IN_PROGRESS`, `QUOTATION_SUBMITTED`, `NEGOTIATION`, `CONFIRMED`, `REJECTED`, `ON_HOLD`, with transition checks, automatic status updates from costing/quotation actions, timeline events and audit records.
- Buying-house RFQs per inquiry and factory, with duplicate-open-RFQ protection, cancellation before a quote, and guards against quoting a cancelled RFQ.
- Document upload linked to `INQUIRY`, `ORDER`, `QUOTATION` or `COSTING_VERSION` targets, with title/category/description/confidentiality, extension and MIME validation, 10 MB single-file limit, SHA-256 checksum, immutable version history, authenticated download and per-target listing. Files are stored in PostgreSQL `bytea`.

### 2.2 Costing

- Per-workspace costing templates and template lines, with template creation, cloning and listing; default templates are provisioned for new workspaces and lazily ensured if missing.
- Costing sheets per inquiry, selecting a template copies its lines into a new draft version.
- Immutable costing versions with server-side line computation (`consumption × unit cost`), inclusion flags, subtotal, service charge, profit margin percent, final FOB, buyer/factory target prices, commission percent, remarks and currency/quantity basis.
- Draft editing, submit (`INTERNAL_REVIEW`), approve/reject, revision creation from a prior version and automatic `SUPERSEDED` status for the previous approved version.
- Client-side totals are never trusted: all line amounts and final FOB values are recalculated in the service. Locked (submitted/approved/rejected/superseded) versions reject edits.

### 2.3 Quotations and negotiation

- Exactly one quotation parent per inquiry (references `QTN-YYYY-0001`); changes create new quotation versions from an approved costing version and keep the source costing version link.
- Quotation versions record quantity, unit price (initial value from the approved costing `finalFob`), currency, incoterms, validity date, notes, commission/service charge/margin snapshots, status and author.
- Status lifecycle `DRAFT`, `SUBMITTED`, `UNDER_NEGOTIATION`, `ACCEPTED`, `REJECTED`, `EXPIRED`, `WITHDRAWN`, `SUPERSEDED`; withdrawal places the inquiry on hold.
- Negotiation history entries record buyer target, quoted price, proposed price, stage, outcome, notes and timestamp; price revisions create a new version plus a negotiation entry.
- Internal approval is required before acceptance; approval/acceptance reject expired validity dates; accepted quotations are locked. Acceptance updates the inquiry to `CONFIRMED` and an accepted quotation can be converted once.

### 2.4 Factory sourcing (buying-house mode)

- Factory quotations tied to an inquiry and optional RFQ/factory, with FOB price, currency, MOQ, whole-day lead time, capacity notes, validity, notes and optional document link.
- Factory quotation revisions create new versions and mark previous received versions `SUPERSEDED`.
- Comparison endpoint/service returns latest versions per factory with lowest-FOB and fastest-lead-time flags plus overall lowest FOB and shortest lead time.
- Factory-only workspaces are denied RFQ and factory-quotation actions (`MODE_NOT_ALLOWED`); buying-house services also enforce `mode.buying_house` and module features.

### 2.5 Orders, production orders and allocation

- Conversion from an accepted quotation creates a draft order (references `ORD-YYYY-0001`) with buyer, style, description, quantity, unit price, order value, currency, delivery/shipment dates, payment terms, incoterms, assigned merchandiser and source quotation version link. Conversion is idempotent through the unique source quotation version constraint: repeated calls return the existing order with `created: false`.
- Order update/revision records field-level `OrderRevision` rows with previous/new values, reason and actor; colour/size breakdown rows are validated so totals must equal order quantity (or be repaired before confirmation); revision and breakdown changes write timeline/audit events.
- Order confirmation checks the active-order quota, locks the order as `CONFIRMED`, records the confirmation date and updates order value if needed. In `FACTORY` mode it automatically creates one `ProductionOrder` for the factory's own factory (or the first active factory) with generated `PRD-...`/factory PO reference. In `BUYING_HOUSE` mode no automatic production order is created.
- Manual order status changes follow the validated manual transition map (`ON_HOLD`, `IN_PRODUCTION`, `READY_TO_SHIP`, `COMPLETED` from shipped) while confirmation, cancellation and shipment-set statuses are reserved; cancellation requires a reason and records history.
- Buying-house allocation creates a `ProductionOrder` per factory with optional source factory quotation version, factory PO/style numbers, unit price/currency, delivery/shipment dates and assigned merchandiser. Allocation sums are validated against the confirmed order quantity; exceeding the remaining quantity is denied (`ALLOCATION_EXCEEDS_ORDER`); allocations before confirmation or on closed orders are denied. Production-order updates preserve unspecified fields, generate factory PO numbers when absent and validate status transitions and close/cancel permissions.

### 2.6 Subscription, permission and mode controls

- Workflow commands use `requireWorkflowAccess` to check role permission keys (for example `inquiry.create`, `costing.approve`, `quotation.convert`, `order.update.commercial`, `production_order.allocate`, `document.upload`), module features (`module.inquiry`, `module.costing`, `module.quotation`, `module.orders`), subscription access policies and workspace mode.
- Feature/limit values come from the database plan version (`PlanFeature`). Disabling a module blocks its actions with `FEATURE_NOT_ENABLED`; an incompatible mode returns `MODE_NOT_ALLOWED`; missing permission returns `FORBIDDEN`.
- The active-order limit reads the subscription's `orders.active.max` feature. `limitValue: null` means unlimited; otherwise the count of active orders (`CONFIRMED`, `ON_HOLD`, `IN_PRODUCTION`, `READY_TO_SHIP`, `PARTIALLY_SHIPPED`, `SHIPPED`) is checked at confirmation and a breach returns `ACTIVE_ORDER_LIMIT_REACHED` with an explanation that a closed order or plan upgrade is required. Existing records are never deleted or hidden when a limit is reached.
- Trial/subscription status is displayed in the workspace header and dashboard (including trial/period end dates and restriction banners). Upgrade/restore messaging appears in subscription error responses; self-service checkout/plan-change remains out of scope because no payment gateway exists.
- No commercial price or order limit is hardcoded in application code; seeded plan/limit values remain zero-USD UAT fixtures.

### 2.7 Audit, timeline, exports and UI

- Every workflow mutation writes an `AuditLog` entry and a `TimelineEvent`; inquiry, quotation and order detail pages show timeline/history, revision history, negotiation history and linked documents.
- Export routes:
  - `/api/workspaces/[workspaceId]/exports/inquiries` — CSV and XLSX.
  - `/api/workspaces/[workspaceId]/exports/costings` — CSV/XLSX list and CSV/XLSX/PDF sheet or version detail.
  - `/api/workspaces/[workspaceId]/exports/quotations` — CSV, XLSX and PDF.
  - `/api/workspaces/[workspaceId]/exports/orders` — CSV, XLSX and PDF.
  - `/api/workspaces/[workspaceId]/documents/[documentId]/download` — authenticated version-aware document download.
  All routes require a session, enforce tenant access and the matching `.export`/`document.download` permission, and return `no-store` responses.
- Workspace pages: `/inquiries`, `/inquiries/new`, `/inquiries/[inquiryId]`, `/costing`, `/costing/templates`, `/costing/[sheetId]`, `/quotations`, `/quotations/new`, `/quotations/[quotationId]`, `/orders`, `/orders/[orderId]`, `/production-orders`, `/catalog`; navigation, icons, dashboard quick actions and roadmap state updated for Phase 2.
- Pure-JavaScript minimal XLSX (stored ZIP + SpreadsheetML) and PDF 1.4 generators in `src/lib/workflow/office.ts`; no new native or runtime-specific dependency was added.

## 3. Database changes

Two migrations were added and applied to the local `gmms` and `gmms_test` databases:

1. `prisma/migrations/20261221000000_phase2_workflow/migration.sql` — 23 tables and supporting enums/foreign keys/indexes:
   - Catalog/inquiry: `product_categories`, `buyer_categories`, `styles`, `inquiries`, `inquiry_rfqs`.
   - Costing: `costing_templates`, `costing_template_lines`, `costing_sheets`, `costing_versions`, `costing_lines`.
   - Quotation/sourcing: `quotations`, `quotation_versions`, `quotation_negotiations`, `factory_quotations`, `factory_quotation_versions`.
   - Orders/production: `orders`, `order_revisions`, `order_breakdowns`, `production_orders`.
   - Documents/timeline: `documents`, `document_versions`, `document_links`, `timeline_events`.
2. `prisma/migrations/20261221001000_phase2_rls/migration.sql` — enables PostgreSQL row-level security with tenant isolation policies on all Phase 2 tables and grants the least-privilege `gmms_app` role only the required table privileges.

Notable constraints:

- One quotation per `(workspace_id, inquiry_id)`; one order per `source_quotation_version_id` (idempotent conversion); unique order numbers and production-order numbers per workspace; unique breakdown `(order_id, color, size)`.
- `order_revisions` is unique on `(order_id, revision_no, field_name)` so a single order revision can record multiple field changes under one revision number; this was found and corrected during verification.
- Money is stored as `numeric(18,4)`; quantities/percentages use the existing Prisma decimal conventions.

Local migrations were applied with `psql` and no `_prisma_migrations` bookkeeping exists in the local databases; migration folders remain the source of truth for applying the same DDL/RLS to Supabase. Workspace workflow defaults are seeded by `src/lib/workflow/defaults.ts` through provisioning and lazy `ensureDefaults` inside tenant transactions.

## 4. Key implementation files

- Workflow services: `src/lib/workflow/{shared,catalog,documents,inquiries,costing,factory-quotations,quotations,orders,timeline,defaults,office,page-access}.ts`.
- Server actions: `src/app/actions/workflow.ts`.
- API routes: `src/app/api/workspaces/[workspaceId]/exports/{inquiries,costings,quotations,orders}/route.ts` and `documents/[documentId]/download/route.ts`.
- UI: `src/app/app/[workspaceId]/{inquiries,costing,quotations,orders,production-orders,catalog}/**`, `src/components/workflow/*`, updated shell/nav/dashboard and shared form fields.
- Schema: `prisma/schema.prisma`; migrations under `prisma/migrations/20261221000000_phase2_workflow/` and `20261221001000_phase2_rls/`.
- Tests: `tests/phase2.integration.test.ts`, run by `npm test` after the Phase 1 suite.

## 5. Defects found and fixed during verification

1. **Optional update fields were clearing stored values.** `optionalText`, `optionalDateField` and `optionalCurrencyField` converted an omitted (`undefined`) value to `null`, so partial updates such as setting an order's buyer PO or a production order's status cleared unrelated fields (and tracked false order revisions). The shared schemas now preserve `undefined` for omitted fields, return `null` only for explicit empty/null values, and `updateProductionOrder` treats omitted unit price as unchanged. Tests assert field preservation after partial updates.
2. **Order revisions could not store multiple field changes at once.** The original unique constraint on `(order_id, revision_no)` rejected the second field row in one revision. The constraint and migration were changed to `(order_id, revision_no, field_name)` and applied to local databases.
3. **Costing revision return shape and test assumptions corrected.** Revision creation returns `versionId`; verification expectations were aligned with the service contract.
4. **Quotation revisions record negotiation history.** Each revision writes both a `QUOTATION_REVISED` history/audit entry and a negotiation row; tests assert both entries.
5. **Nested transaction fix in template cloning (found during implementation).** Template cloning now uses the existing tenant transaction rather than starting a nested transaction.
6. **Earlier Phase 2 page/export typing fixes.** Nullable category/template relations are guarded; `TextField` gained `maxLength`; costing queries include the fields needed by pages and exports. `npx tsc --noEmit -p tsconfig.json` now reports 0 errors.

## 6. Testing and verification

Command: `npm test` (runs `tsc -p tsconfig.test.json`, then the Phase 1 suite, then the Phase 2 suite against `gmms_test` with `.env.test`). The destructive test database was reset/seeded before each test as in Phase 1.

**Result (2026-12-21):**

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Application typecheck (`npm run typecheck`) | 0 errors |
| Test build (`tsc -p tsconfig.test.json`) | Passed |
| Next.js production build (`npm run build`) | Passed; Phase 2 pages and export/download routes compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed; worker bundled to `.open-next/worker.js` |

Phase 2 tests:

| Test | Coverage |
|---|---|
| Factory workflow end-to-end | Inquiry creation/timeline, template-driven costing sheet, draft totals, locked-version edit denial, submit/approve/reject, revision v2 rejected and v3 approved superseding v1, document upload/version/list/download by version, quotation creation uniqueness, negotiation history, revision, approval, acceptance, inquiry confirmation, idempotent order conversion, order revision preserving fields, breakdown quantity mismatch denial and valid breakdown, manual order status transition and invalid transition denial, confirmation with automatic production order, active usage, order/production lists, timeline and audit action checks. |
| Buying-house workflow | RFQs to two factories, duplicate-open-RFQ denial, factory quotation creation and revision, cancelled/unavailable RFQ guards, comparison lowest FOB/fastest lead time and selected version IDs, costing and accepted quotation, conversion, allocation-before-confirmation denial, confirmation without automatic production order, partial allocations across two factories with generated factory PO number and source quotation link, over-allocation denial, cross-factory source quotation validation, production-order field preservation on status-only update, invalid production-order transition denial, cancellation and closed-order mutation denials. |
| Quotation lifecycle guards | Withdrawal and inquiry `ON_HOLD`, resubmission denial, revision back to draft, acceptance before approval denial (`QUOTATION_NOT_APPROVED`), expired validity denial (`QUOTATION_EXPIRED`), further revision, buyer rejection and conversion denial (`QUOTATION_NOT_ACCEPTED`). |
| Phase 2 guards | Viewer role denied inquiry/costing creation, document-version upload and export access (`FORBIDDEN`) while allowed to read; owner export access allowed; buyer-only/factory-mode restrictions (`MODE_NOT_ALLOWED`) in a factory workspace; disabling `module.costing` returns `FEATURE_NOT_ENABLED`; `orders.active.max = 1` allows the first confirmation, blocks the second (`ACTIVE_ORDER_LIMIT_REACHED`), and allows it after the first order is cancelled; resetting the quota; cross-workspace read/mutate denials and wrong-tenant context; PostgreSQL RLS returns zero rows for all 23 Phase 2 tables without tenant context and for another workspace's context. |
| Export builders | XLSX starts with ZIP magic, contains worksheet XML and escaped cell text, and returns the spreadsheet MIME type/filename; PDF starts with `%PDF-1.4`, contains the supplied title/lines and ends with `%%EOF`, and returns the PDF MIME type/filename. |

Additional verification notes:

- `npm run cf:build` compiled the Phase 2 routes and server actions into the Workers bundle. Local `workerd` HTTP smoke-testing of the new Phase 2 pages was not repeated in this pass; Phase 2 behavior is covered at the service layer plus production/OpenNext build compilation.
- The live Cloudflare Worker remains the Phase 1 deployment. Its Workers Free plan 10 ms CPU limitation (error 1102/503) is unchanged; no paid upgrade or crypto parameter change was made.

## 7. Documentation updated

- [README.md](../README.md) — Phase 1/Phase 2 status, Phase 2 delivered features, setup notes for migrations/defaults, 12-test verification results, Phase 2 coverage list, caveats and documentation index.
- [docs/phase-1-report.md](phase-1-report.md) — status updated for Phase 2 local implementation, stale production-build/upload/git limitations corrected, post-review section extended with Phase 2 summary.
- [docs/03-factory-workflow.md](03-factory-workflow.md) and [docs/04-buying-house-workflow.md](04-buying-house-workflow.md) — implementation-status notes distinguishing Phase 2 scope from planned later-phase execution steps.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **Live Phase 2 deployment is pending.** The Phase 2 migrations/RLS have been applied only to local `gmms`/`gmms_test`; the production Supabase database still has Phase 1 schema/catalogue only. Deploying Phase 2 requires applying both migrations to Supabase with the owner role, provisioning workflow defaults for existing workspaces as needed, and redeploying the Worker. The Workers Free plan CPU limit remains a deployment blocker for reliable live use.
2. **No self-service plan upgrade or payment flow.** Trial/period status and limit/feature denials are visible in the UI, but there is no checkout or plan-change action; plan features/limits are database-managed UAT fixtures. `storage.gb.max` is seeded but document upload quota enforcement is not implemented.
3. **Document storage is database-backed.** No external object storage, CDN, antivirus/malware scanning, OCR or preview rendering is included. The 10 MB per-file limit and extension/MIME checks are enforced server-side; quotas and retention policies are future work.
4. **Exports are intentionally lightweight.** PDF output is a minimal single-font text PDF (non-ASCII characters are replaced with `?`); XLSX output is an uncompressed ZIP with inline strings, sufficient for spreadsheet opening and data transfer but without styling, formulas or charts. CSV/XLSX/PDF exports return consistent permission-checked data, but route-level browser downloads were not exercised with a logged-in browser session.
5. **No browser E2E or `workerd` Phase 2 smoke test.** Integration tests call the services directly against PostgreSQL; Next.js route handlers and server actions are compiled by both production and OpenNext builds but are not covered by an automated HTTP/browser test.
6. **Later-phase modules.** T&A, daily follow-up and notifications were delivered in Phase 3 ([phase-3-report.md](phase-3-report.md)); samples, buyer approvals, lab dips, fabric and trims were delivered in Phase 4 ([phase-4-report.md](phase-4-report.md)); production monitoring, quality, shipment and payments remain Phase 5+ scope per the roadmap. Phase 5 has not started.
7. **Local migration bookkeeping.** Local databases were migrated with `psql` without `_prisma_migrations`; use the SQL files and existing deployment procedure rather than assuming Prisma migration history locally. On Supabase, apply the migration SQL/RLS as owner and validate `gmms_app` grants.
8. **No CI pipeline or automated deployment yet.** Tests/builds are run manually; Git/GitHub push is the only automation step currently configured.

## 9. Phase 2 exit-gate checklist

- [x] Complete tested path inquiry -> costing version -> quotation -> negotiation -> accepted quotation -> order -> automatic production order in factory mode.
- [x] Complete tested buying-house path with RFQs, factory quotations, comparison, quotation, order and factory allocations/factory PO numbers.
- [x] Revision history for costing versions, quotations, factory quotation versions, order changes and production orders.
- [x] Denial of unauthorized transitions, wrong workspace mode, disabled module features, over-limit active-order confirmation, over-allocation, closed-record edits and cross-tenant access.
- [x] Phase 1 tests still pass (7/7) and new Phase 2 tests pass (5/5).
- [x] Server-side validation/calculation on every command; idempotent quotation-to-order conversion; audit and timeline records.
- [x] Active-order limit read from DB plan feature with no automatic deletion on expiry/reach; upgrade/restore messaging in subscription errors.
- [x] PostgreSQL RLS and tenant isolation checks for every new Phase 2 table; document upload/download tenancy checks at service level.
- [x] Typecheck, Next.js production build and OpenNext Cloudflare build pass.
- [x] Documentation updated before this report.
- [ ] Phase 2 owner review/approval — pending.
- [ ] Live Phase 2 deployment and `workerd` preview verification — pending (Workers Paid plan decision still required for reliable live usage).

## 10. Recommended next step

Review this report, the README and the local application, focusing on the workflow rules and billing/limit wording. After Phase 2 approval, deploy the Phase 2 migrations and Worker only after addressing the Workers Free CPU limit, then begin Phase 3 (T&A, daily follow-up and notifications) behind its own gate. Do not begin Product Development or later phases before Phase 3 approval.

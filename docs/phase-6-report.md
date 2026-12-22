# Phase 6 implementation report - Shipments, commercial documents and payment follow-up

**Status:** Phase 6 implemented, verified locally and submitted for review. Phase 1 remains deployed live at `https://gmms.clothcalc.workers.dev`; Phases 2-6 have been verified against the local PostgreSQL database and have not been applied or deployed to the live Supabase/Cloudflare environment yet. Phase 7 has not started.
**Date:** 2026-12-22
**Scope source:** Phase 6 outcomes and exit gate in [09-delivery-roadmap.md](09-delivery-roadmap.md), with the workflow designs in [03-factory-workflow.md](03-factory-workflow.md), [04-buying-house-workflow.md](04-buying-house-workflow.md) and [07-data-model.md](07-data-model.md). Delivered under the slimmed option C scope: forwarder master data and certificate-of-origin links are deferred to a later phase.

## 1. Outcome

Phase 6 closes the commercial loop after production and quality:

- **Shipments:** one commercial order can have many shipments, each allocated across one or more production orders for partial, consolidated or balance shipments, with short/excess/balance calculations, transport and document fields, and an explicit over-shipment exception workflow.
- **Buyer shipment confirmation:** a recorded PENDING/CONFIRMED/DISPUTED buyer confirmation with confirmer, date and note.
- **Commercial invoices:** exactly one active invoice per order, draft line editing, issue, cancel and revision/supersession with revision numbers and unique invoice numbers.
- **Payment follow-up:** draft/confirmed/cancelled receipts that recompute invoice status, outstanding balances, overdue state and aging buckets.
- **Printable commercial documents:** shipment advice/cover sheet, packing list and commercial invoice rendered server-side with plain print CSS (no new dependency, no PDF library).
- **Commercial risk and dashboard visibility:** overdue shipment ETD/ETA, overdue invoices and stale draft receipts feed the combined order risk, and gated shipment/payment dashboard sections replace the earlier payments-due placeholder.
- **Subscription and permission enforcement:** `module.shipment` and `module.payments` gates, seeded commercial/merchandiser/production/viewer role scope, server-side validation, tenant RLS on all six new tables, least-privilege grants, audit and timeline records.

## 2. Delivered features

### 2.1 Shipments and allocations

- `shipments` store reference (`SHP-YYYY-0001`), order, status (`DRAFT`, `BOOKED`, `IN_TRANSIT`, `DELIVERED`, `CANCELLED`), mode (`SEA`, `AIR`, `ROAD`, `RAIL`, `COURIER`, `MULTIMODAL`) and type (`FULL`, `PARTIAL`, `CONSOLIDATED`, `BALANCE`), forwarder/carrier/vessel/voyage, container/seal, BL number/date, loading/discharge ports, destination country, incoterms, ETD/ETA, ex-factory/cargo-handover/actual-shipment dates, cartons, gross/net weight, CBM and notes.
- `shipment_allocations` link a shipment to one or more production orders of the same order with shipped quantity, optional per-allocation cartons and remarks. A production order may appear only once per shipment.
- Shipment allocations are editable only while the shipment is `DRAFT` (`SHIPMENT_NOT_EDITABLE`). Booking requires at least one allocation (`SHIPMENT_HAS_NO_ALLOCATIONS`); `DELIVERED` shipments are locked (`SHIPMENT_LOCKED`); `CANCELLED` shipments reject edits (`SHIPMENT_CANCELLED`).
- Status transitions are DRAFT -> BOOKED -> IN_TRANSIT -> DELIVERED, with DRAFT/BOOKED/IN_TRANSIT -> CANCELLED; cancelling requires a reason and is gated by `shipment.cancel`.
- Shipped, balance, short and excess quantities are derived per production order and for the whole order from active (non-cancelled) allocations. Progress percentages and `NOT_SHIPPED`/`PARTIAL`/`SHIPPED`/`OVER_SHIPPED` states drive the order shipment summary.
- Over-shipment is blocked with `OVER_SHIPMENT_EXCEPTION_REQUIRED` until an exception is approved. `shipment_exceptions` record the production order (or order-level), excess quantity, reason, PENDING/APPROVED/REJECTED status, decider/decision note and timestamps. Pending exceptions show on the order summary; an already-decided exception returns `EXCEPTION_ALREADY_DECIDED`.
- Buyer shipment confirmation is recorded with `shipment.confirm`: PENDING/CONFIRMED/DISPUTED, optional confirmer/date and note; the default confirmer is the acting member and the default date is today.
- Order and production-order shipment summaries, order options for shipment creation and filtered shipment lists support the UI.

### 2.2 Commercial invoices

- `commercial_invoices` store reference (`CINV-YYYY-0001`), order, revision number, optional `supersedesId`, currency (must match the order), issue/due dates, payment terms, buyer reference, notes, status (`DRAFT`, `ISSUED`, `PARTIALLY_PAID`, `PAID`, `SUPERSEDED`, `CANCELLED`), totals, cancel reason and creator.
- At most one active (`DRAFT`/`ISSUED`/`PARTIALLY_PAID`/`PAID`) invoice exists per order (`ACTIVE_INVOICE_EXISTS`); superseded and cancelled invoices remain readable for history.
- Draft invoices are editable with line replacement (`commercial_invoice.update`); line items carry description, style number, quantity, unit and unit price, and the invoice total is server-calculated to 4 decimal places.
- Issue (`commercial_invoice.confirm`) requires at least one line and a positive total, defaults the issue date to the workspace today and validates the due date against the issue date. Non-draft issue attempts return `INVOICE_NOT_DRAFT`; zero-value invoices return `INVOICE_ZERO_TOTAL`.
- Cancel (`commercial_invoice.cancel`) is allowed only for issued/partially paid invoices without receipts (`INVOICE_NOT_CANCELLABLE`, `INVOICE_HAS_CONFIRMED_RECEIPTS`, `INVOICE_HAS_DRAFT_RECEIPTS`).
- Revision (`commercial_invoice.update`) marks the prior invoice `SUPERSEDED`, creates the next revision number linked through `supersedesId`, keeps the currency and order, starts as DRAFT (issue date only when supplied) and blocks revision of superseded invoices or invoices with receipts. Invoice numbers stay unique per workspace (`INVOICE_NUMBER_TAKEN`).
- Invoice detail exposes payment summary, overdue/aging state, receipts, revision chain and linked shipments, plus capabilities (`canEdit`, `canIssue`, `canCancel`, `canRevise`, `canReceivePayments`, `paymentsEnabled`, `hasConfirmedReceipts`).

### 2.3 Payment receipts and aging

- `payment_receipts` store reference (`RCPT-YYYY-0001`), invoice/order, amount, currency (must match the invoice), received date, method (`BANK_TRANSFER`, `LC`, `TT`, `CHEQUE`, `CASH`, `OTHER`), reference, bank name, notes, status (`DRAFT`, `CONFIRMED`, `CANCELLED`), recorder/confirmer/canceller and timestamps.
- Receipts are accepted only on `ISSUED`/`PARTIALLY_PAID` invoices (`INVOICE_NOT_RECEIVABLE`, `INVOICE_ALREADY_PAID`), and draft plus confirmed receipts cannot exceed the invoice total (`RECEIPT_EXCEEDS_OUTSTANDING`). Manual receipt numbers remain unique per workspace (`RECEIPT_NUMBER_TAKEN`).
- Draft receipts are editable; confirming requires `payment_receipt.confirm` and recomputes the invoice status to `ISSUED`, `PARTIALLY_PAID` or `PAID`; cancelling requires `payment_receipt.cancel` and recomputes the same way. Confirmed receipts are not editable (`RECEIPT_NOT_EDITABLE`), a repeated confirm returns `RECEIPT_NOT_DRAFT` and a repeated cancel returns `RECEIPT_ALREADY_CANCELLED`.
- Pure helpers in `shipment-calc.ts` compute confirmed/draft/cancelled receipt totals, outstanding/overpaid amounts, paid state and aging buckets (`CURRENT`, `1_30`, `31_60`, `61_90`, `OVER_90`).
- The payments overview exposes invoiced/outstanding/overdue totals, confirmed and draft receipt amounts, receipt counts, aging summary, invoice rows and recent receipts; the invoice list and detail reuse the same calculations.

### 2.4 Printable commercial documents

- Server-rendered print views use plain print CSS and the browser print action; no PDF library or new dependency was added.
  - `/shipments/[shipmentId]/advice` - shipment advice/cover sheet with shipment and booking references, BL/container details, ETD/ETA, ports, and allocated production orders.
  - `/shipments/[shipmentId]/packing-list` - packing list with per-allocation production-order quantity and carton breakdown plus shipment-level carton totals.
  - `/invoices/[invoiceId]/print` - commercial invoice with workspace/buyer details, line items, totals, payment summary and revision reference.
- `getShipmentPrintData` resolves carton totals from the shipment figure or allocation cartons (`SHIPMENT`/`ALLOCATIONS`/`NONE`) and includes approved exception quantities.
- Document uploads and versioning now cover `SHIPMENT`, `COMMERCIAL_INVOICE` and `PAYMENT_RECEIPT` targets through the existing Phase 2/4 document system, with tenant checks and storage quota enforcement.

### 2.5 Risk, dashboard and timeline

- `operations-risk.ts` adds shipment and payment factors: DRAFT/BOOKED shipments with ETD before today (critical at 7+ days), IN_TRANSIT shipments with ETA before today (critical at 7+ days), issued/partially paid overdue invoices with outstanding balances (critical after 30 days overdue) and draft receipts waiting 3+ days for confirmation (critical at 7+ days). The risk page and order risk show these alongside T&A, approval/material, production and quality factors.
- The dashboard adds gated `shipments` and `payments` sections: shipment counts by status, pending confirmations, overdue ETD/ETA, pending exceptions and active allocated quantity; invoiced/outstanding/overdue amounts, confirmed/draft receipts, aging buckets and invoice rows. The earlier payments-due placeholder is removed, and the roadmap text now marks Phase 6 implemented with Phase 7 next.
- Shipment and commercial-invoice timelines list shipment, exception, invoice and receipt events, and order timelines include the commercial events. Every Phase 6 command writes audit actions (`workflow.shipment_*`, `workflow.commercial_invoice_*`, `workflow.payment_receipt_*`).

### 2.6 Subscription, permission and audit controls

- Module gates: shipment services and print views require `module.shipment`; payment receipts and the payments overview require `module.payments`; commercial invoice services are part of the shipment/documentation module. Disabled modules return `FEATURE_NOT_ENABLED` and hide dashboard sections without deleting data.
- Seeded role scope verified in tests:
  - `commercial` manages shipments, allocations, exceptions, buyer confirmation, invoices and receipts.
  - `merchandiser` reads shipments/invoices/receipts, updates shipment metadata/allocations, requests exceptions and books shipments, but cannot cancel shipments, decide exceptions, confirm shipments, create/edit/issue/cancel/revise invoices or manage receipts.
  - `production` reads shipments and print data only; no invoice or payment access.
  - `viewer` is read-only across Phase 6 records and cannot upload documents.
- Every Phase 6 command runs zod validation server-side, resolves records inside the tenant transaction, checks permissions and features, and writes audit plus timeline records. No new commercial limits or prices are hardcoded, and no automatic deletion occurs on expiry.

## 3. Database changes

Two migrations were added and applied to the local `gmms` and `gmms_test` databases:

1. `prisma/migrations/20261222030000_phase6_shipments_documents/migration.sql` - enums (`ShipmentStatus`, `ShipmentMode`, `ShipmentConfirmationStatus`, `ShipmentExceptionStatus`, `CommercialInvoiceStatus`, `PaymentMethod`, `PaymentReceiptStatus`) and six tables: `shipments`, `shipment_allocations`, `shipment_exceptions`, `commercial_invoices`, `commercial_invoice_lines`, `payment_receipts`.
2. `prisma/migrations/20261222031000_phase6_rls/migration.sql`:
   - enables PostgreSQL row-level security on all six Phase 6 tables with tenant-isolation policies using `app_current_workspace_id()` / `app_has_workspace_access()`;
   - grants `gmms_app` SELECT/INSERT/UPDATE on `shipments`, `shipment_exceptions`, `commercial_invoices` and `payment_receipts` (no DELETE), and SELECT/INSERT/UPDATE/DELETE on `shipment_allocations` and `commercial_invoice_lines`;
   - relies on missing DELETE grants for operational records (no Phase 6 triggers were added).

Notable constraints and indexes:

- unique shipment number, receipt number and invoice number per workspace, one allocation per `(shipment, production order)`, and one revision per `(order, revision number)`;
- tenant-prefixed indexes for shipment status/search/order, allocation shipment/order, exception shipment/status, invoice status/order/due date, invoice line invoice and receipt invoice/status/date queries.

Local migrations were applied with `psql`; `_prisma_migrations` bookkeeping remains absent locally as in earlier phases and migration folders are the source of truth. Prisma client validation and generation succeeded from the updated schema.

## 4. Key implementation files

- Pure calculations: `src/lib/workflow/shipment-calc.ts`.
- Workflow services: `src/lib/workflow/shipments.ts`, `src/lib/workflow/commercial-documents.ts`, `src/lib/workflow/payments.ts`; extended `src/lib/workflow/operations-risk.ts`, `src/lib/workflow/documents.ts`, `src/lib/workflow/timeline.ts` and `src/lib/dashboard/service.ts`.
- Server actions: `src/app/actions/phase6.ts`.
- UI: `src/app/app/[workspaceId]/{shipments,invoices,payments}/**`, `src/components/workflow/phase6-ui.tsx`, `src/components/workflow/print-button.tsx`, print CSS in `src/app/globals.css`, updated navigation/icons, dashboard, risk page and order detail page.
- Schema/migrations: `prisma/schema.prisma`, `prisma/migrations/20261222030000_phase6_shipments_documents/`, `prisma/migrations/20261222031000_phase6_rls/`.
- Tests: `tests/phase6.integration.test.ts`, run by `npm test` after Phase 1-5.

## 5. Verification findings and corrections

- **Bulk allocation insert ordering:** the over-shipment guard runs before shipment creation and compares cumulative shipped quantities per production order plus approved exceptions, so a rejected allocation never leaves a partial shipment behind.
- **Partial shipment update bug (fixed during verification):** the optional `cartons`, `grossWeightKg`, `netWeightKg` and `cbm` parsers converted omitted values to `null` in update payloads, so a metadata-only `updateShipment` cleared those fields and a no-op update reported `changed: true`. The shipment schemas now preserve `undefined` on update and default to `null` only on create; the integration suite asserts that a no-op update returns `changed: false` and that omitted fields survive metadata edits.
- **One active invoice per order:** `createCommercialInvoice` rejects a second active invoice per order and continues revision numbering after cancellation, so a fresh invoice after a cancelled revision receives the next revision number.
- **Receipt status recomputation:** invoice status is derived from confirmed receipts only; draft receipts reserve outstanding capacity for overpayment checks but do not mark the invoice partially paid.
- **Shipment edit locks:** allocation edits stop at booking, shipment metadata edits stop at delivery, and cancellation requires a reason through `shipment.cancel`; these rules are enforced in the service and covered by tests.
- **Test fixture category:** Phase 6 tests use the Woven category/template (zero shipment-offset shift) so a fresh future-shipment order has no pre-existing TNA risk factor, isolating shipment/payment risk assertions.
- No schema, RLS or grant changes were required after the final verification pass.

## 6. Testing and verification

Command: `npm test` (runs `tsc -p tsconfig.test.json` and the Phase 1-6 suites against `gmms_test` with `.env.test`). The destructive test database is reset/seeded before each test.

**Result (2026-12-22):**

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed |
| Phase 2 integration suite | 5 tests passed, 0 failed |
| Phase 3 integration suite | 7 tests passed, 0 failed |
| Phase 4 integration suite | 6 tests passed, 0 failed |
| Phase 5 integration suite | 5 tests passed, 0 failed |
| Phase 6 integration suite | 6 tests passed, 0 failed |
| Application typecheck (`npm run typecheck`) | 0 errors |
| Test build (`tsc -p tsconfig.test.json`) | Passed |
| Next.js production build (`npm run build`) | Passed; all application routes and Phase 6 pages compiled |
| OpenNext Cloudflare build (`npm run cf:build`) | Passed; worker saved to `.open-next/worker.js` |

Phase 6 tests:

| Test | Coverage |
|---|---|
| Calculations | Allocation summaries and per-production-order state, order short/excess/balance/progress, over-shipment coverage by approved exceptions (including order-level approval not masking production-order overage), invoice payment summaries and aging bucket boundaries/labels. |
| Shipments and lifecycle | Shipment validation (ETA/ETD, duplicate/zero allocations), multi-field creation, metadata update/no-op/date guard, draft allocation replacement, over-shipment denial and exception request/reject/approve, booking-without-allocation guard, cancel reason and cancelled lock, status transitions, delivered lock, buyer confirmation (confirmed/disputed), shipment print/advice data with carton source and approved exception quantity, shipment document upload/versioning, dashboard shipment section, timeline/audit coverage. |
| Commercial invoices and receipts | Currency/lines validation, active-invoice uniqueness, draft editing/no-op/date guard, issue and non-draft guard, receipt creation (number uniqueness, currency/date/overpayment guards), confirm/cancel and status recomputation, cancel/revision blocked by receipts, revision supersession and numbering, zero-total issue guard, lists/filters/summaries/order options, payments overview and dashboard payments section, invoice/receipt document uploads, timeline/audit coverage. |
| Permissions and feature gates | Seat assignment for invited commercial/merchandiser/production/viewer roles; full commercial workflow; merchandiser shipment read/update/export and commercial read-only with denied cancel/decide/confirm/invoice/receipt commands; production shipment read-only; viewer read-only with denied document upload; `module.shipment` and `module.payments` gates and dashboard section visibility. |
| Risk, dashboard and print data | Overdue ETD (critical), overdue ETA (warning), overdue invoice (critical after 30 days) and stale draft receipt (warning) factors with `SHIPMENT`/`PAYMENT` types; order risk; dashboard shipment/payment sections and aging; payments overview and invoice aging; shipment advice/packing-list print data and carton sources. |
| Isolation and compatibility | Rows in all six Phase 6 tables, zero rows for app role without tenant context and for a second tenant, cross-tenant `NOT_FOUND`/empty-list denials and direct lookup hiding, least-privilege privilege checks (DELETE false on parents, true on allocations/invoice lines) with denied direct DELETEs and editable child rows, buying-house two-factory partial/consolidated shipment flow with balance shipment and over-shipment denial, invoice linked to both shipments, cross-workspace denial, audit coverage. |

Verification notes:

- Phase 6 pages (`/shipments`, `/shipments/new`, `/shipments/[shipmentId]`, advice, packing list, `/invoices`, `/invoices/new`, `/invoices/[invoiceId]`, invoice print, `/payments`) and dashboard/risk/order changes are included in the production build and OpenNext Worker bundle. No browser E2E or `workerd` HTTP smoke test was added; behavior is verified at service/integration level plus production/OpenNext build compilation.
- The live Cloudflare Worker remains the Phase 1 deployment. The Workers Free plan 10 ms CPU limitation (error 1102/503) is unchanged; no paid upgrade or crypto parameter change was made.

## 7. Documentation updated

- [README.md](../README.md) - Phase 1-6 status, Phase 6 delivered features, test/build results, Phase 6 test coverage list, setup/migration notes and documentation index.
- [docs/03-factory-workflow.md](03-factory-workflow.md) and [docs/04-buying-house-workflow.md](04-buying-house-workflow.md) - implementation-status notes for Phase 6 shipment, print document and payment receipt steps.
- [docs/09-delivery-roadmap.md](09-delivery-roadmap.md) - Phase 6 implementation status with link to this report and deferral note.
- [docs/phase-1-report.md](phase-1-report.md), [docs/phase-2-report.md](phase-2-report.md), [docs/phase-3-report.md](phase-3-report.md), [docs/phase-4-report.md](phase-4-report.md) and [docs/phase-5-report.md](phase-5-report.md) - status lines updated to reflect subsequent local Phase 6 implementation.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **Live Phase 6 deployment is pending.** Phases 2-6 migrations/RLS have been applied only to local `gmms`/`gmms_test`; production Supabase still needs the Phase 2-6 migrations/RLS applied with the owner role and the Worker redeployed. The Workers Free plan CPU limit remains a deployment blocker for reliable live use.
2. **Forwarder master data is deferred.** Phase 6 stores forwarder/carrier/vessel/voyage text on each shipment; there is no reusable forwarder address book, contact management or forwarder performance history yet.
3. **Certificate-of-origin links are deferred.** The commercial document set covers shipment advice/cover sheet, packing list and commercial invoice print views plus uploaded document versions; certificate-of-origin records and generated origin documents are not built in this phase.
4. **No generated PDF files.** Print views are intended for the browser print dialog; there is no server-side PDF rendering or emailed document pack.
5. **One active invoice per order.** Multi-invoice orders, proforma invoices, debit/credit notes and multi-currency invoice conversion are not supported; revisions preserve prior versions instead.
6. **Payment follow-up is receivable tracking, not accounting.** Receipts record amounts and references for buyer collections; there is no general ledger, bank reconciliation, tax filing, FX gain/loss or automatic reminder scheduler for due invoices beyond dashboard/risk visibility.
7. **Shipment status is manual.** ETD/ETA and actual shipment dates are user-entered; no carrier/forwarder API, automatic tracking or document OCR is integrated.
8. **No automatic deletion or archival.** Operational Phase 6 records are retained; only allocations and invoice lines are deletable child rows, and cancelled/superseded/delivered records remain as history.
9. **No live email provider, payment gateway, managed cron or CI pipeline.** Those remain Phase 8/future operations work.

## 9. Phase 6 exit-gate checklist

- [x] An order with multiple production orders supports partial, consolidated and balance shipments without breaking quantity totals; allocations/short/balance/excess/progress are derived from active shipments and verified for factory and buying-house orders.
- [x] Over-shipment requires an approved exception, with pending/approved/rejected exception history and production-order/order-level coverage; invoice outstanding amounts and aging match confirmed/draft receipts.
- [x] Commercial documentation versioning works through uploaded document versions for shipments/invoices/receipts, print views render shipment advice, packing list and commercial invoice, and permissions gate commercial commands, print data and uploads.
- [x] Subscription feature gates (`module.shipment`/`module.payments`), seeded role scope, validation, tenant isolation, RLS and least-privilege grants are verified for all six Phase 6 tables; audit, timeline and combined risk/dashboard records are covered.
- [x] Phase 1 (7/7), Phase 2 (5/5), Phase 3 (7/7), Phase 4 (6/6), Phase 5 (5/5) and Phase 6 (6/6) tests pass; typecheck, production build and OpenNext Cloudflare build pass.
- [x] Documentation updated before this report.
- [ ] Phase 6 owner review/approval - pending.
- [ ] Live Phase 6 migration/deployment and `workerd`/browser smoke verification - pending (Workers Paid plan decision still required for reliable live usage).
- [ ] Forwarder master data and certificate-of-origin links - deferred to a later phase.

## 10. Recommended next step

Review this report, the README, the `/shipments`, `/invoices`, `/payments` and print pages and the local test suite, focusing on consolidated shipment allocation, over-shipment exceptions, invoice revision/supersession, receipt status recomputation and aging. After Phase 6 approval, proceed to Phase 7 (reports, analytics and management dashboard) behind its own gate; do not begin Phase 7 before approval. Apply the Phase 2-6 migrations and Worker deployment only after resolving the Workers Free CPU limit and planning production data/defaults backfill.

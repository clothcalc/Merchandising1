# 04 — Buying house merchandising workflow

**Workspace mode:** BUYING_HOUSE  
**Purpose:** Coordinate multiple international buyers, multiple garment factories, and suppliers, while keeping the buyer commitment and factory execution separate.

> **Implementation status (2026-12-22):** Phase 2 implemented the core commercial path through step 6 — buyer/factory CRM (from Phase 1), multiple RFQs per inquiry, factory quotations with revision versions and lowest-FOB/fastest-lead-time comparison, costing with commission/service-charge/margin fields, buyer quotation negotiation/approval/acceptance, order confirmation and factory allocations with factory PO numbers and over-allocation guards. Phase 3 adds T&A templates with 29 standard activities, per-production-order T&A plan generation on factory allocation and regeneration on schedule/template changes, the unified T&A board (list/calendar/Gantt/timeline) with delay and critical-path/shipment risk, the append-only daily follow-up log with superseding corrections, dashboard worklists and notifications/reminder scheduler with digests (email adapter skeleton via the mail outbox). Phase 4 adds sample requests/revisions and unified buyer approvals, colour lab dip rounds, fabric/trim bookings with append-only partial deliveries and calculated shortages/statuses, T&A approval/material alerts, sample/material/approval dashboards and exports, and storage quota enforcement with reconciled document/storage counters. Phase 5 adds production plans for cutting/sewing/finishing/packing and daily production reports with efficiency/target-vs-actual/cumulative WIP calculations, charts, delay reasons and risk; quality inspections (fabric, trims, inline, midline, final) with AQL/sample size/results, defects and corrective actions with due dates and re-inspections, attachments and fabric/final TNA sync; combined order risk across T&A, approvals, materials, production and quality; and production/quality module gates, role boundaries and RLS. Phase 6 adds multi-factory consolidated/partial shipment allocation with over-shipment exceptions and buyer confirmation, printable shipment advice/packing lists and commercial invoices, invoice revisions/supersession, and payment receipts with outstanding/overdue aging and combined commercial risk; forwarder master data and certificate-of-origin links remain deferred. See [phase-2-report.md](phase-2-report.md), [phase-3-report.md](phase-3-report.md), [phase-4-report.md](phase-4-report.md) and [phase-5-report.md](phase-5-report.md).

## 1. End-to-end flow

~~~mermaid
flowchart LR
  A[Buyer inquiry] --> B[Tech pack + target price + quantity + date]
  B --> C[Select candidate factories]
  C --> D[Send RFQs]
  D --> E[Receive factory quotations]
  E --> F[Compare price, lead time, capability, compliance]
  F --> G[Prepare buyer quotation]
  G --> H[Buyer negotiation and approval]
  H --> I[Buyer order confirmed]
  I --> J[Allocate production orders to one or more factories]
  J --> K[Create factory POs and T&A per production order]
  K --> L[Factory follow-up, samples, materials, production]
  L --> M[Buyer approvals and inspections]
  M --> N[Shipment coordination and documents]
  N --> O[Buyer payment follow-up]
~~~

## 2. Step-by-step

### Step 1 — Buyers

Buying house maintains buyer companies, countries, contacts, product categories, payment and shipping terms, buyer requirements, instructions, and communication history. A single buyer can have multiple contacts and multiple active programs.

### Step 2 — Factory network

Maintain factories with address, contact people (merchandising, production, compliance), capacity, specialization, compliance certificates, audit status, approved buyer list, payment terms, and performance history.

Performance snapshots capture on-time delivery, quality, capacity, price competitiveness, communication, and compliance readiness. A snapshot is a dated record, not a value overwritten each week. Factory approval for a buyer is explicit: factory + buyer + status + validity + note.

### Step 3 — Suppliers

Maintain fabric mills, trims suppliers, printing, embroidery, washing, packaging, and other subcontractors. Supplier quotations record lead time, price, MOQ, validity, and document evidence. Quotations may link to an inquiry or a production order.

### Step 4 — Inquiry and factory sourcing

The buyer inquiry carries the buyer ref, style, product description, category, fabric data, colors, sizes, quantity, buyer target FOB, target delivery date, tech pack, measurement chart, artwork, sample requirements, inquiry date, quotation deadline, and assigned merchandiser.

The sourcing flow beneath one inquiry is explicitly multiple-RFQ:

1. Select candidate factories from the network.
2. Send an RFQ to each — one RFQ record per factory.
3. Track sent, quoted, declined, and expired responses.
4. Receive factory quotations with factory FOB, currency, MOQ, lead time, capacity note, validity, and documents.
5. Compare price, lead time, capability, compliance, and (where recorded) delivery history side by side.
6. Choose a sourcing strategy; no factory is forced as selected until the buyer quotation is prepared.
7. Prepare a buyer quotation with buying-house commission, service charge, margin, and final buyer price.

All factory quotations against the inquiry remain available for comparison and audit. Figures are never overwritten; revisions create new versions.

### Step 5 — Costing and negotiation

The buying house keeps factory cost, factory quoted FOB, negotiated FOB, buying-house target, buyer target, commission, service charge, profit margin, and final buyer price as separate, traceable values.

- Factory quotation version history records price and lead-time revisions.
- Negotiation entries record what changed, who changed it, and the outcome.
- Buyer quotation versions record quoted price, validity, submission, buyer response, and revision number.
- An indicative comparison highlights price and lead-time differences but never changes the underlying quotes automatically.

### Step 6 — Buyer order and allocation

A confirmed buyer order records buyer PO, buyer style, description, quantity, color/size breakdown, FOB price, order value, currency, delivery date, shipment date, payment terms, and assigned merchandiser.

One commercial Order can be split into multiple ProductionOrders:

- Each ProductionOrder has a factory, factory PO number, factory style number, quantity, factory FOB/price, factory delivery date, shipment date, assigned merchandiser, source factory quotation, and status.
- The sum of allocation quantities is validated against the buyer order quantity. Partial allocation is allowed; over-allocation requires an approved revision and is audited.
- Factory POs are generated or recorded per ProductionOrder. Revisions retain history.
- Order totals and buyer values remain at commercial Order level; factory execution stays at ProductionOrder level.
- If the buyer order has multiple buyer POs under one style, each PO can be its own commercial Order under the same Style; full history remains.

### Step 7 — Factory follow-up

Every ProductionOrder has factory-specific follow-up and execution records:

- Tech pack confirmation, sample development, lab dip, fabric booking, trims booking, bulk fabric, material in-house.
- Production status, daily production updates, quality status, inspection, packing, and shipment readiness.
- Factory communication records linked to the production order and/or order.
- Mandatory daily follow-up entries with next action and follow-up date.

The commercial Order's timeline aggregates all production-order activity, so a buyer-facing view can answer “where is my order?” while the factory execution view can answer “which factory needs chasing?”

### Step 8 — Buyer approval management

Unified ApprovalRequest records cover price, fabric, lab dip, trim, artwork, print, embroidery, fit, size set, PP, and shipment sample.

Each approval tracks submission date, approval deadline, buyer comments, approval status, revision history, responsible merchandiser, and evidence. An approval may be linked to a commercial Order (shared buyer decisions) or a ProductionOrder (factory-specific samples and materials).

The consolidated pending-approval dashboard shows which order/factory is blocked, how long it has been waiting, and who owns the chase.

### Step 9 — Inspection and shipment

- Inspection booking: inspection company, date, AQL, quantity, report, pass/fail, and re-inspection.
- Quality results from each ProductionOrder roll into the buyer order's risk status.
- Shipment booking: forwarder, method, ETD, ETA, ex-factory date, cargo handover, actual shipment date, container and BL number.
- A shipment may include allocations from one or more production orders under the same buyer order (consolidation), while preserving each factory's shipped quantity.
- Buyer shipment confirmation and commercial documents are linked to the shipment.

**Implemented (Phase 5):** Inspection booking/result/defect/re-inspection and quality risk are implemented on allocated production orders (`/production`, `/quality`, `/risk`), with production plans/daily reports per allocation and quality results rolling into the commercial order's combined risk.

**Implemented (Phase 6):** Shipment booking, multi-factory consolidated/partial shipment allocation and balance shipments are implemented on the buyer order (`/shipments`), with over-shipment exceptions, buyer confirmation and printable shipment advice/packing-list views; commercial invoices, receipts and aging are covered in Step 10.

### Step 10 - Buyer payment follow-up

Record the commercial invoice, advance payment, balance payment, due date, received date, outstanding amount, status, and remarks. Payment aging and reminders feed the order timeline and dashboard. Receipts are immutable; corrections are audited.

**Implemented (Phase 6):** Buyer invoices and receipt follow-up are implemented across `/invoices`, `/payments` and the dashboard/risk pages. Revision/supersession preserves prior invoices, receipts move through draft/confirmed/cancelled with status recomputation, and outstanding/overdue amounts and aging buckets are available per invoice and across the workspace. Forwarder master data and certificate-of-origin links remain deferred.

## 3. Shared versus separate

| Area | Shared component | Buying-house-specific behavior |
|---|---|---|
| Contacts and communications | Buyer/Factory/Supplier records, contact log, timeline | Multi-buyer and multi-factory relationship views; RFQ and allocation links |
| Documents and approvals | Document versions, DocumentLink, ApprovalRequest | Factory-specific approval links inside an aggregated buyer order view |
| T&A | Template and activity engine | T&A sits on ProductionOrder, aggregated at Order level |
| Samples, materials, quality | Same domain records on ProductionOrder | Consolidated comparison across factories |
| Orders | Commercial Order + Style + revisions | Allocations create ProductionOrders and factory POs |
| Reports | Shared filter/export engine | Factory-wise comparison and allocation reports |

Factory-mode screens for RFQs, factory comparison, and factory POs are not exposed unless the workspace mode is BUYING_HOUSE. Roles remain configurable, but default access reflects the mode.

## 4. Critical rules

1. The buyer order is never silently overwritten by factory allocations. Totals are recomputed and checked.
2. Factory quotations and buyer quotations are separate price records. The difference is the buying house's commercial position.
3. One RFQ can receive many factory quotations; one inquiry can produce one buyer quotation with many versions.
4. One buyer order may map to many production orders; one factory can have many active production orders.
5. Every production order has its own T&A, samples, materials, production, QC, and shipment records.
6. No allocation, approval, inspection, or shipment can reference a record in another workspace.
7. All changes are permission-checked and audited. Finance-sensitive fields are not editable by a Viewer or a role without explicit permission.
8. Subscription limits are checked before new active orders or new factory allocations are committed; reaching the limit never deletes existing records.

## 5. Daily dashboard for a buying-house merchandiser

The same dashboard contract applies, plus:

- Factory RFQs awaiting a quote and quotes awaiting comparison.
- Pending buyer approvals by deadline, grouped by order and factory.
- Factory confirmations pending.
- Material and production delays by factory.
- Inspection and shipment readiness by production order.
- Allocation gaps: buyer order quantity not yet allocated to a factory.
- Over-allocation or quantity mismatch alerts.
- Buyer payment follow-up and outstanding invoices.

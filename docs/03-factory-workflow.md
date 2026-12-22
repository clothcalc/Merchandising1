# 03 — Factory merchandising workflow

**Workspace mode:** FACTORY  
**Purpose:** Run buyer-facing merchandising and in-house production execution in one workspace.

> **Implementation status (2026-12-22):** Phase 2 implemented the core commercial path of this workflow — buyer/inquiry intake, documents, costing versions/revisions/approvals, quotation negotiation/approval/acceptance, order confirmation, revisions/breakdowns and automatic factory `ProductionOrder` creation — Phase 3 adds T&A templates with 29 standard activities, per-production-order T&A plans generated on order confirmation and regenerated on shipment/template changes, the unified T&A board (list/calendar/Gantt/timeline) with delay and critical-path/shipment risk, per-category templates, the append-only daily follow-up log with superseding corrections, dashboard worklists and notifications/reminder scheduler/digests (email adapter skeleton). Phase 4 adds sample requests with immutable revisions, unified buyer approval requests with append-only submission/decision history, colour lab dip rounds linked to fabric bookings, fabric/trim bookings with append-only partial deliveries and calculated shortages/statuses, T&A approval/material alerts, materials/samples/approvals dashboards and exports, and storage quota enforcement with reconciled document/storage counters. Phase 5 adds production plans for cutting/sewing/finishing/packing with line allocation and daily reports, calculated efficiency/target-vs-actual/cumulative WIP/production charts and risk; quality inspections (fabric, trims, inline, midline, final) with AQL/sample size/results, defects and corrective actions with due dates and linked re-inspections, report/evidence attachments and fabric/final TNA sync; and combined order risk across T&A, approvals, materials, production and failed inspections/defects. Phase 6 adds partial/consolidated shipments with multi-production-order allocations, over-shipment exceptions, buyer confirmation, printable shipment advice/packing lists and commercial invoices, invoice revisions/supersession, and payment receipts with outstanding/overdue aging and commercial risk. Forwarder master data and certificate-of-origin links remain deferred. Factory-only restrictions are enforced in services (RFQ/factory-allocation operations are buying-house-only). See [phase-2-report.md](phase-2-report.md), [phase-3-report.md](phase-3-report.md), [phase-4-report.md](phase-4-report.md) and [phase-5-report.md](phase-5-report.md).

## 1. End-to-end flow

~~~mermaid
flowchart LR
  A[Buyer inquiry] --> B[Costing versions]
  B --> C[Buyer quotation]
  C --> D{Negotiation}
  D -->|rejected/expired| A
  D -->|accepted| E[Commercial order confirmed]
  E --> F[ProductionOrder created automatically]
  F --> G[T&A plan from category template]
  G --> H[Samples and buyer approvals]
  G --> I[Fabric and trims booking]
  H --> J[Production planning and daily output]
  I --> J
  J --> K[Quality inspections and corrective action]
  K --> L[Finishing and packing completion]
  L --> M[Shipment booking and handover]
  M --> N[Commercial invoice and payment follow-up]
  N --> O[Order timeline complete]
~~~

Every arrow is backed by a record in the database. A stage cannot be skipped by editing a status field; the related records and permission checks determine what is valid.

## 2. Step-by-step

### Step 1 — Buyer and contacts

**Roles:** Owner, Manager, Senior Merchandiser, Merchandiser (assigned scope)

- Create a buyer record: company name, country, address, product categories, payment terms, incoterms, approved requirements, and buyer-specific instructions.
- Maintain multiple contacts under the buyer; mark one primary contact.
- Log email, phone, WhatsApp, meeting, video conference, and visit records in the communication log.
- A buyer is not hard-deleted. It is archived; existing inquiries, orders, and history remain intact.
- Duplicate check: same workspace + normalized name or buyer code prompts a review rather than silently merging records.

**Created:** Buyer, BuyerContact, Communication links.

### Step 2 — Inquiry intake

**Roles:** Merchandiser (assigned), Senior Merchandiser, Manager, Owner

An inquiry receives a unique workspace reference such as INQ-2026-0418. Required minimum fields: buyer, inquiry reference, style number, product description, category, quantity, target FOB and currency, target delivery date, and assigned merchandiser.

Capture: fabric composition, fabric construction, GSM, colorways, size range, estimated quantity, target FOB, target delivery date, sample requirements, technical files, measurement chart, artwork, reference images, inquiry received date, and quotation deadline.

Status flow:

~~~text
NEW -> UNDER_REVIEW -> COSTING_IN_PROGRESS -> QUOTATION_SUBMITTED
    -> NEGOTIATION -> CONFIRMED | REJECTED
    -> ON_HOLD (from any active state)
~~~

Rules:

- Every status change writes an audit event and appears on the order/inquiry timeline.
- Documents are linked, not copied into multiple records.
- A deadline reminder is scheduled for the quotation deadline.
- In a factory workspace, RFQ comparison is hidden unless the factory explicitly sources a style. The demand record remains the same.

### Step 3 — Costing

**Roles:** Merchandiser creates versions; Manager/Owner approves; Senior Merchandiser reviews.

The workspace maintains a CostingSheet per inquiry (and optionally per style) with immutable versions. A new revision creates a new version; an approved version is never overwritten.

Configurable costing template lines cover: fabric consumption and price, trims and accessories, CM/CMT, CMPT, printing, embroidery, washing, testing, commercial expenses, transport, polybag, carton, sewing thread, other expenses, and profit margin.

Each version stores:

- Currency, exchange-rate reference if applicable, quantity basis, buyer target price, factory/internal target price.
- Line items with consumption, unit, unit cost, amount, inclusion flag, and supplier reference where useful.
- Subtotal, profit margin, final FOB, remarks, status, author, timestamps.
- Approval/rejection reason and approver.

Rules:

- Calculations are server-side; a stored line amount is not trusted from the browser.
- The final FOB is computed from included lines and the configured margin; the calculation is versioned with the cost.
- Templates can be cloned per product category (woven garments, knitwear, sweaters, outerwear, workwear, bags, caps, and so on).
- PDF and Excel exports render the selected version and show version number and approval state.

Status flow: DRAFT -> INTERNAL_REVIEW -> APPROVED or REJECTED; a superseded version becomes SUPERSEDED when a newer approved/active version takes over.

### Step 4 — Quotation and negotiation

**Roles:** Merchandiser drafts, Manager/Owner approves where required.

A quotation has a reference, inquiry, buyer, style, quantity, quoted price, currency, validity, submission date, revision number, buyer response, negotiation history, and approval status.

- A quotation version is created from an approved costing version. The system records the source costing version.
- Price revisions create a new quotation version and a negotiation entry; old versions remain visible.
- Negotiation history records buyer target, quoted price, proposed price, outcome, note, author, and timestamp.
- Status: DRAFT -> SUBMITTED -> UNDER_NEGOTIATION -> ACCEPTED / REJECTED / EXPIRED / WITHDRAWN.
- Only an ACCEPTED quotation can be converted to an order, and conversion is idempotent: repeated clicks cannot create duplicates.

### Step 5 — Order confirmation and production file

**Roles:** Manager/owner confirms commercial terms; Merchandiser maintains operational fields.

An Order is created from the accepted quotation, or from an accepted buyer PO when the buyer was sourced outside the inquiry flow. It records internal order number, buyer PO number, buyer, style, description, quantity, color/size breakdown, unit price, order value, currency, delivery date, shipment date, payment terms, incoterms, production factory, assigned merchandiser, confirmation date, and linked tech pack/buyer PO documents.

One style may have multiple buyer POs, represented as multiple commercial Orders under the same Style. Multiple styles may exist under one buyer.

On confirmation:

1. A ProductionOrder is created automatically for the factory's own production unit, with the same quantity and operational dates.
2. A T&A plan is generated from the product category's default template.
3. Reminder jobs are scheduled for T&A deadlines.
4. The order timeline and dashboard immediately include the new obligations.
5. A capacity/active-order entitlement check is made before confirmation. If the plan limit is hit, the action is blocked with a safe explanation.

Revisions create order revision records with old value, new value, reason, effective date, and actor. Cancellation is a status transition plus an audit event; it does not delete history.

### Step 6 — T&A management

**Roles:** Merchandiser maintains; Senior reviews; Manager monitors; department roles update their own activities.

Standard seed activities (templates may add, remove, reorder, and set offsets):

1. Order Confirmation
2. Tech Pack Received
3. BOM Preparation
4. Fabric Booking
5. Trims Booking
6. Lab Dip Submission
7. Lab Dip Approval
8. Fabric Development
9. Fabric Testing
10. Fit Sample
11. Fit Sample Submission
12. Fit Sample Approval
13. Size Set Sample
14. Size Set Approval
15. PP Sample
16. PP Sample Approval
17. Bulk Fabric In-house
18. Bulk Trims In-house
19. Fabric Inspection
20. Cutting Start
21. Sewing Start
22. Sewing Completion
23. Finishing Start
24. Final Inspection
25. Packing Completion
26. Shipment Booking
27. Cargo Handover
28. Shipment
29. Document Submission

Each activity stores: planned date, revised date, actual completion date, responsible person, department, base status, priority, delay reason, remarks, attachment link, buyer approval status, dependency links, and critical-path flag.

Views: list, calendar, timeline, and Gantt. All are projections of the same activity records. The Gantt plan and list never disagree.

Derived status rules:

- Not completed and effective due date is before today: **Overdue (red)**, with overdue days.
- Not completed and effective due date is today: **Due today** (a special case of in-progress/upcoming styling).
- Not completed and effective due date is in the future: **Upcoming (yellow)** if not started, **In progress (blue)** if started.
- Completed: **Completed (green)**; a completed-late activity retains its late completion marker.
- Not started with no date yet: **Not started (grey)**.

Effective due date uses the revised date when present, otherwise the planned date. Original dates are never destroyed.

Critical path: activities marked critical and their dependency chains are analysed. If a critical activity is overdue or a chain threatens the shipment date, the order is flagged at risk with the blocking activities named.

### Step 7 — Samples and approvals

**Roles:** Sample Coordinator (manage), Merchandiser (request/follow-up), Manager (escalation), Buyer (external decision recorded by an authorized user).

Categories: Development, Proto, Fit, Size Set, Salesman, Photo, PP, TOP, Shipment, Reference.

An ApprovalRequest is the single source of truth for a buyer decision (fit, size set, PP, shipment sample, lab dip, fabric, trim, artwork, print, embroidery, price). It records submission date, approval deadline, buyer comments, status, revision history, responsible merchandiser, and evidence attachments.

A sample record stores request, due, completion, submission, resubmission and revision history; size, quantity, sample room, courier, tracking, buyer comments, approval/rejection status, rejection reason, and attachments.

- Rejections create a new revision/resubmission rather than overwriting the old sample.
- Approval reminders use the linked approval request deadline.
- An approval request can be order-level (price, artwork) or production-order-level (fit, PP, shipment sample).

### Step 8 — Fabric and trims

**Roles:** Merchandiser, Sample Coordinator (lab dip support), Quality (inspection), Manager (escalation).

Fabric bookings store supplier, composition, construction, GSM, color, consumption per piece, required quantity, booking date, lab dip status, bulk dyeing status, testing, inspection, in-house date, shortage quantity, delivery status, and remarks.

Trims bookings cover zipper, button, elastic, label, thread, polybag, carton, hangtag, drawcord, buckle, gum tape, PP belt, rope, and other accessories. Track booking, approval, production, inspection, delivery, in-house status, and shortage.

Partial deliveries are separate delivery records; total received, accepted, rejected, and shortage are calculated, not manually overwritten. Lab dips have rounds and an approval request.

### Step 9 — Production planning and monitoring

**Roles:** Production Team (plan/report), Merchandiser (readiness/status), Manager (monitor).

- Plan cutting, sewing, finishing, and packing, with planned ship date and line allocation.
- Daily reports record section, line, plan quantity, actual quantity, WIP, efficiency, manpower, downtime, and delay reason.
- Target vs actual, cumulative output, efficiency, and WIP are derived from reports and plans.
- Delays trigger dashboard risk signals and optional manager escalation.
- Production progress charts use consistent totals with the daily report table.

**Implemented (Phase 5):** `/production` and `/production/[productionOrderId]` provide plan creation/update with section lines (unique line names, target efficiency, line dates), plan-level dates/status/notes, daily report create/edit/close with line resolution, delay-reason validation for shortfalls, cumulative summaries, risk and an inline plan-vs-actual chart. Production plans/reports require `module.production` and the seeded production permissions; plan cancellation blocks further edits/reports; closed reports are locked. No production export route was added in Phase 5.

### Step 10 - Quality

**Roles:** Quality Team (record/close), Merchandiser and Manager (view/escalate).

Inspection types: fabric, trims, inline, midline, final, and any configured additional type. Each inspection records date, quantity, sample size, AQL standard, pass/fail, inspection quantity, inspector/company, result, and report document.

Defects record code, description, severity, quantity, root cause, corrective action, responsible party, due date, status, re-inspection date, and evidence. A re-inspection links to the original. A failed final inspection creates a risk flag on the order.

**Implemented (Phase 5):** `/quality`, `/quality/new`, `/quality/[inspectionId]`, `/quality/defects` and `/quality/defects/[defectId]` provide inspection scheduling/editing/cancelling, PASS/FAIL result recording with AQL/sample size/inspector details, default or explicit corrective actions with due dates, standalone defects with unique codes, status transitions and dedicated close action, overdue tracking, linked re-inspections (one open at a time) and report/evidence attachments. Fabric and final inspection results synchronise to T&A `FABRIC_INSPECTION` / `FINAL_INSPECTION` activities with `QUALITY_SYNC` history. `/risk` combines T&A, approval/material, production and quality risk factors per order/production order. Quality actions require `module.quality` and the seeded quality/defect permissions; merchandiser/viewer roles cannot record QC results or close defects without the relevant permissions.

### Step 11 — Shipment

**Roles:** Commercial/Shipping (create/confirm), Merchandiser (readiness/status), Manager (approve exceptions).

A shipment records plan, booking date, forwarder, shipping method, ETD, ETA, ex-factory date, cargo handover, actual shipment date, container number, BL number, shipment status, and document links.

- One commercial order may have multiple shipments.
- A shipment has quantity allocations to one or more production orders, supporting consolidated or partial shipments in the buying-house mode.
- Short, excess, and balance quantities are computed against ordered and previously shipped quantities; over-shipment requires explicit approval.
- Packing list, commercial invoice, certificate of origin, BL, and other documents are linked versions.

**Implemented (Phase 6):** `/shipments`, `/shipments/new` and `/shipments/[shipmentId]` cover partial, consolidated and balance booking with multi-production-order allocations, transport/date/container/BL fields, short/excess/balance summaries, over-shipment exception request/approval, status transitions, cancellation, buyer confirmation and document uploads. Server-rendered `advice` and `packing-list` print views use plain print CSS. Certificate-of-origin links and forwarder master data are deferred.

### Step 12 — Payment follow-up

**Roles:** Commercial/Shipping and Manager/Owner.

- Create a commercial invoice from the order/shipment with invoice number, value, currency, terms, issue date, due date, and status.
- Record advances, balance payments, and other receipts. Each receipt is immutable; corrections use reversal/correction records with audit.
- Outstanding amount is invoice value minus posted receipts. Aging is derived from due date.
- Payment due reminders and overdue alerts appear on the dashboard and in the order timeline.
- This module is receivable follow-up for the buyer; it is not a general ledger or tax filing system.

**Implemented (Phase 6):** `/invoices`, `/invoices/new`, `/invoices/[invoiceId]` and `/invoices/[invoiceId]/print` provide one active invoice per order with draft line editing, issue/cancel, revision/supersession, unique invoice numbers, printable commercial invoice and linked shipments. `/payments` records draft/confirmed/cancelled receipts with method/reference/bank details, recomputes invoice status and exposes outstanding, overdue and aging buckets; stale draft receipts and overdue invoices appear in combined order risk and the dashboard. These actions require `module.payments`/`module.shipment` and seeded commercial permissions. Letter-of-credit, bank reconciliation, certificate-of-origin links and forwarder master data remain out of scope.

## 3. Lifecycle status reference

~~~text
Inquiry:      NEW, UNDER_REVIEW, COSTING_IN_PROGRESS, QUOTATION_SUBMITTED,
              NEGOTIATION, CONFIRMED, REJECTED, ON_HOLD
Costing:      DRAFT, INTERNAL_REVIEW, APPROVED, REJECTED, SUPERSEDED
Quotation:    DRAFT, SUBMITTED, UNDER_NEGOTIATION, ACCEPTED, REJECTED,
              EXPIRED, WITHDRAWN, SUPERSEDED
Order:        DRAFT, CONFIRMED, ON_HOLD, IN_PRODUCTION, READY_TO_SHIP,
              PARTIALLY_SHIPPED, SHIPPED, COMPLETED, CANCELLED
T&A base:     NOT_STARTED, IN_PROGRESS, COMPLETED, SKIPPED
T&A derived:  UPCOMING, DUE_TODAY, OVERDUE
Sample:       REQUESTED, IN_DEVELOPMENT, SUBMITTED, APPROVAL_PENDING,
              APPROVED, REJECTED, REVISION_REQUESTED, RESUBMITTED, CANCELLED
Approval:     DRAFT_REQUEST, PENDING, APPROVED, REJECTED, WAIVED, EXPIRED
Inspection:   SCHEDULED, PASS, FAIL, PENDING_REINSPECTION
Shipment:     DRAFT, BOOKED, IN_TRANSIT, DELIVERED, CANCELLED
Commercial invoice: DRAFT, ISSUED, PARTIALLY_PAID, PAID, SUPERSEDED, CANCELLED
Payment receipt:    DRAFT, CONFIRMED, CANCELLED
~~~

Status names can be configured for display in settings, but internal transition codes remain stable. Transitions are validated by services, not by free-text status edits.

## 4. Daily control loop

Each morning the merchandiser's dashboard composes, from live records:

- Activities due today and overdue (T&A, sample deadlines, payment follow-ups).
- Pending buyer approvals sorted by deadline.
- Pending factory confirmations (for sourced production or subcontract work).
- Samples due for submission and pending decisions.
- Fabric and trim deliveries, shortages, and in-house dates.
- Production delays and low-efficiency lines.
- Upcoming inspections and shipments.
- Orders at risk from critical T&A delay, approval block, material shortage, failed inspection, or shipment risk.

A **daily follow-up** is an append-only record: date/time, order/production order, buyer/factory, category, subject, discussion, person contacted, next action, next follow-up date, responsible person, and attachment. It appears immediately in the relevant order timeline. Corrections use a new record that supersedes the old one; the original remains visible in history.

Quick actions create the relevant record in a side sheet without leaving the dashboard: Add Follow-up, Update T&A, Add New Inquiry, Create New Order, Update Sample, Update Fabric, Update Trims, Add Buyer Communication, Add Factory Communication, Upload Document.

## 5. Factory versus buying-house boundary

The factory module uses Buyer, Inquiry, Costing, Quotation, Order, ProductionOrder, T&A, sampling, materials, production, quality, shipment, and receivables. It does not expose factory allocation, RFQ comparison, or factory POs as buying-house workflow steps. Those screens and permissions exist only when the workspace operating mode is BUYING_HOUSE.

Shared components (buyers, suppliers, documents, approvals, append-only audit and timeline, T&A engine) keep behavior consistent without pretending the two businesses are the same.

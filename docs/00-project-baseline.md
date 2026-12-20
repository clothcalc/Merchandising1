# 00 — Project baseline

**Status:** Draft for review  
**Product:** GMMS — Garments Merchandising Management System  
**Delivery style:** Eight mandatory phases, each ending at an approval gate.

## 1. Objective

Provide a single, professional workspace where merchandising teams can run the entire apparel merchandising lifecycle:

**Buyer inquiry → costing → quotation → order confirmation → product development → sampling → material sourcing → production → quality control → finishing → packing → shipment → payment follow-up.**

The daily experience must answer, without searching: what is due, what is overdue, what is waiting on the buyer, what is late from a supplier, which orders are at risk, and which shipments are approaching.

## 2. Product surface

### Factory merchandising workspace
A garment manufacturer manages buyers, inquiries, factory costing, quotations, buyer orders, production orders, T&A, samples, fabric and trims, production, quality, shipment, commercial documents, and payments.

### Buying house merchandising workspace
A buying house manages international buyers, multiple factories and suppliers, buyer inquiries, RFQs, factory quotations, cost comparison, buyer negotiations, factory allocation, buyer approvals, factory follow-up, inspection, shipment coordination, documentation, and payment follow-up.

### Individual workspace
An individual merchandiser can register independently and receive a private personal workspace with the same operational core, without joining a company.

### Platform administration
A separate Super Admin dashboard manages customers, plans, prices, features, limits, subscriptions, billing, payments, analytics, and platform configuration. A Support Admin role provides time-bound, audited customer assistance.

## 3. Workspace and tenancy baseline

- A **workspace** is the tenant boundary. Every operational record belongs to exactly one workspace.
- Workspace types are **PERSONAL** and **COMPANY**. A user may belong to one personal workspace and one or multiple company workspaces.
- A workspace operates as **FACTORY** or **BUYING_HOUSE** — one operating mode per workspace — so the two workflows stay distinct. An individual selects a mode for their personal workspace.
- Subscriptions belong to the workspace, not to an employee account. This keeps company ownership stable when staff change.
- Company administrators can see company records permitted by role. They cannot see an employee's personal workspace.
- An employee's personal data is never copied or promoted into a company workspace automatically.
- Support access requires an explicit, time-bound grant and is audited.

## 4. Core domain objects

Identity and billing: User, Workspace, Membership, Role, Permission, Plan, PlanPrice, PlanFeature, Subscription, LicenseSeat, Invoice, Payment.

Relationships: Buyer, BuyerContact, Factory, FactoryContact, Supplier, SupplierContact, Communication.

Demand: Style, Inquiry, InquiryRFQ, CostingSheet, CostingVersion, Quotation, FactoryQuotation.

Fulfilment: Order, ProductionOrder, TA plan and activities, FollowUp, Sample, LabDip, FabricBooking, TrimBooking, ProductionReport, QualityInspection, Defect, Shipment, CommercialInvoice, PaymentReceipt.

Shared services: Document and DocumentVersion, ApprovalRequest, Notification, AuditLog, TimelineEvent.

The complete schema source is [gmms.dbml](diagrams/gmms.dbml). The entity explanations and domain ER diagrams are in [07-data-model.md](07-data-model.md).

## 5. Order and production order decision

A **commercial Order** is the buyer-facing commitment: buyer, buyer PO, style, price, quantity, delivery, payment terms, and shipment commitments.

A **ProductionOrder** is the factory-specific execution unit. It carries the factory, factory PO number, allocated quantity, factory price, and factory-specific milestones.

- In a factory workspace, one ProductionOrder is created automatically for the factory's own production unit. The UI presents it as the order file, so users do not experience an extra layer.
- In a buying house workspace, one commercial Order can create multiple ProductionOrders, one per factory allocation. T&A, samples, materials, production, quality, and readiness then remain factory-specific.
- Shipments and factory-level follow-up can reference the ProductionOrder; the commercial Order remains the buyer-facing total.

This is the single most important structural decision because it keeps factory allocation and buyer totals consistent. It is called out here for explicit review.

## 6. Scope boundaries and assumptions

Assumptions for Phase 1, easily changed now:

- English-first interface with timezone, currency, and locale fields ready for later localization.
- Platform reporting currency defaults to USD but is configurable. Each workspace has its own base currency.
- Money is stored in the transaction currency with ISO currency code. Base-currency reporting values and the FX rate are captured at payment/invoice time.
- Dates that are commitments (planned dates, delivery dates) are calendar dates; events (submitted, approved, received) are timestamps with timezone.
- One active subscription per workspace. Upgrades, downgrades, trials, and grace states are handled through subscription events.
- Users authenticate with email and password. Email verification, password reset, and optional TOTP for privileged accounts are part of Phase 1 security.
- File storage is S3-compatible so local MinIO and production object storage use the same code path.
- Payment gateways are Phase 8 integrations, but the billing data model, invoice/payment boundaries, webhook event storage, and entitlement enforcement are designed in Phase 1.
- A company may use one operating mode per workspace. A group that needs both factory and buying-house operations can use separate workspaces. This keeps role and workflow behavior unambiguous.
- Subscription expiry does not delete customer data. Expired workspaces retain export/read-only access according to policy.

## 7. Out of scope for the initial build

The following are not being invented before they are requested or contracted: full accounting/GST/VAT filing, payroll, HR, full warehouse/inventory management, marketplace payments to factories, buyer-facing self-service portal, native mobile apps, complex MRP/ERP scheduling, and third-party logistics execution. Data structures may leave room for integrations, but they are not promised in the eight phases.

## 8. Definition of done for every phase

A phase is complete only when all of the following are true:

1. Promised features are functional in a real database and API, not only static UI.
2. Input validation, authorization checks, and tenant checks exist on the server.
3. Relevant audit and history records are written.
4. Automated tests cover permissions, tenant isolation, validation, and primary happy paths.
5. Existing modules from earlier phases still pass regression tests.
6. Documentation is updated with setup, testing steps, schema changes, and limitations.
7. A phase report is presented, and approval is received before the next phase starts.

## 9. Product success criteria

- A merchandiser sees today's work and at-risk orders immediately after login.
- No cross-workspace read or write is possible through UI, API, export, search, or background job.
- Subscription limits are enforced from configuration, never from hardcoded prices or limits.
- Every follow-up, approval, costing revision, T&A change, and shipment record is traceable to who did it and when.
- An order's full story from inquiry to payment is available on one timeline.
- The platform owner can operate plans, customers, licenses, and revenue without editing code.

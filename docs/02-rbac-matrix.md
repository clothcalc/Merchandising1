# 02 — Role and permission matrix

**Status:** Draft for review. This is the default role set, not a hard-coded final policy. Workspace owners will be able to create and edit custom roles from the permission catalog.

## 1. Two authorization planes

### Platform plane (outside any tenant workspace)

| Capability | SaaS Super Admin | Support Administrator |
|---|---|---|
| View customer account metadata (registration, plan, status, usage summary) | Yes | Yes, support-relevant fields |
| Suspend / reactivate / close a customer account | Yes | No |
| Create, edit, activate, archive plans, prices, features, limits | Yes | No |
| View subscriptions, invoices, and payments | Yes | Yes |
| Extend trial or grace, apply promotional discount, apply credit | Yes | Only within configured support limits, fully audited |
| Issue refunds | Yes | No |
| Verify manual bank transfers | Yes | No |
| Manage payment gateway settings | Yes | No |
| View platform revenue and growth analytics | Yes | Read-only operational summary |
| Grant or revoke support access to a workspace | Yes | No (may request) |
| Access a customer workspace's business records | Only through an explicit, time-limited support grant; audited | Only through an approved support grant; read-only unless a specific write scope is granted |

**Privacy rule:** platform administration is not automatic access to customer operational content. The Super Admin dashboard manages accounts, billing, and analytics. Reading an inquiry, order, cost sheet, or document inside a customer workspace still requires a generated support grant. This protects individual and company workspaces.

### Workspace plane (inside one tenant workspace)

Roles are assigned per workspace membership. A user's roles in one workspace never grant access in another.

Default roles:

- **Owner / Administrator** — full workspace control, employees, departments, roles, licenses, buyers/factories/suppliers, orders, reports.
- **Merchandising Manager** — monitors all merchandising, reviews T&A, approves costings/quotations where authorized, assigns responsibilities.
- **Senior Merchandiser** — manages assigned buyers and orders; assigns tasks to junior merchandisers; reviews activities.
- **Merchandiser** — manages assigned orders, follow-ups, T&A, samples, materials, production/shipment status.
- **Sample Coordinator** — sample development, submissions, approvals, and sample-room coordination.
- **Production Team** — daily production plans, reports, delays, and production milestones.
- **Quality Team** — inspections, defects, corrective actions, re-inspection.
- **Commercial / Shipping Team** — shipments, forwarders, export documents, invoices, payment follow-up.
- **Viewer / Management** — read-only dashboards and reports within an explicitly authorized scope.

Every company receives editable copies of these as its starting role templates. An individual workspace receives an **Individual Owner** role with all operational permissions and no employee-management capability.

## 2. Permission vocabulary

| Symbol | Meaning |
|---|---|
| **V** | View |
| **C** | Create |
| **E** | Edit / update existing records |
| **A** | Approve / authorize a business decision |
| **X** | Export / download (subject to the same view scope) |
| **M** | Manage the module: create, edit, archive/configure master data; includes view |
| **—** | No access by default |

**Scope marks**

- An asterisk (C*, E*, X*) means the action is limited to records assigned to the user, their team, or their department, according to the role. Assignment is checked on the server.
- **op** means operational fields only. Price, payment terms, incoterms, buyer PO number, cancellation, and confirmed order quantity/delivery date revisions require an explicit commercial-order permission or approval permission.
- **dep** means only activities or records owned by the user's department.
- **M** includes archive but not uncontrolled hard delete. Business history is retained.

**Important:** deletion is not ordinary CRUD. Records are archived, cancelled, or corrected with history. Historical follow-ups, approvals, costing versions, quotation versions, order revisions, and audit entries are not silently overwritten.

## 3. Default workspace permission matrix

| Module / capability | Owner | Manager | Senior Merch | Merchandiser | Sample Coord | Production | Quality | Commercial | Viewer |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Dashboard and alerts | V | V | V | V | V | V | V | V | V |
| Buyers and contacts | M X | M X | C E X | C* E* X* | V | V | V | V | V |
| Factories and contacts | M X | M X | C E X | C* E* X* | V | V | V | V | V |
| Suppliers and contacts | M X | M X | C E X | C* E* X* | V | V | V | V | V |
| Inquiries and factory RFQs | M A X | M A X | C E X | C* E* X* | V | V | V | V | V |
| Costings and versions | M A X | M A X | C E X | C* E* X* | — | — | — | V | V |
| Quotations and negotiation | M A X | M A X | C E X | C* E* X* | — | — | — | V | V |
| Orders and revisions | M A X | M A X | C E(op) X | C* E*op X* | V | V | V | V | V |
| T&A plans and activities | M A X | M A X | C E X | C* E* X* | E* dep | E* dep | E* dep | E* dep | V |
| Daily follow-ups and activity log | M X | M X | C E X | C* E* X* | C* E* | C* E* | C* E* | C* E* | V |
| Buyer approvals | A X | A X | C* X | C* X | C* | V | V | V | V |
| Samples and lab dips | M X | M X | C E X | C* E* X* | M X | V | V | V | V |
| Fabric and trims follow-up | M X | M X | C E X | C* E* X* | V | V | V | V | V |
| Production plans and reports | M X | M X | C E X | V E* X* | V | M X | V | V | V |
| Quality inspections and defects | M A X | M A X | V X | V | V | V | M A X | V | V |
| Shipments and forwarders | M A X | M A X | C E X | V E* X | V | V | V | M A X | V |
| Commercial invoices and receipts | M A X | M A X | V X | V | — | — | — | M X | V |
| Documents | M X | M X | C E X | C E* X* | C E* | C E* | C E* | C E* | V |
| Reports and analytics | X | X | X* | X* | X* | X* | X* | X* | X |
| Team, departments, and roles | M | V | — | — | — | — | — | — | — |
| Subscription and licenses | M | V | — | — | — | — | — | — | — |
| Audit log | V X | V X | — | — | — | — | — | — | — |
| Workflow templates, categories, settings | M | V | — | — | — | — | — | — | — |

### Matrix interpretation notes

1. A merchandiser sees only buyers, orders, and production orders assigned to them unless a role is explicitly widened by the Owner.
2. A Senior Merchandiser can see and act on their team's assignments. Team membership is determined by an explicit manager/team assignment, not job title text.
3. Sample, Production, Quality, and Commercial roles can update T&A activities owned by their department; they cannot edit a merchandiser's commercial plan merely because they can view it.
4. A Manager's approval permission is a default. The Owner can remove approval from a custom Manager role or grant approval to a Senior Merchandiser. This is a permission, not a job-title rule.
5. Viewer is not automatically allowed to view costings, invoices, or audit logs. View permissions are explicit and read-only.
6. Owner can always manage subscription and licenses. Other roles need a custom grant, and seat limits still apply.
7. Cross-module access must also pass the subscription entitlement check. The matrix never bypasses a plan limit or an expired-subscription policy.

## 4. Permission catalog outline (seeded in Phase 1)

The permission table uses resource.action keys. Initial resource groups:

- buyer, factory, supplier, contact: read, create, update, archive, export.
- inquiry, rfq, costing, quotation, factory_quotation: read, create, update, submit, approve, reject, export, convert.
- order: read, create, update.operational, update.commercial, revise, cancel, approve, export.
- production_order: read, create, allocate, update, close.
- tna: read, create, update, approve, regenerate, manage_template.
- followup: read, create, correct, export.
- approval: read, create, submit, decide, waive, export.
- sample, lab_dip, fabric_booking, trim_booking: read, create, update, approve_internal, export.
- production_report, quality_inspection, defect: read, create, update, close, export.
- shipment, commercial_invoice, payment_receipt: read, create, update, confirm, cancel, export.
- document: read, upload, update, archive, download, manage_access.
- report: read, export.
- team, role, department: read, manage.
- subscription, license: read, manage.
- audit: read, export.
- settings: read, manage.

Special actions (approve, convert, cancel, submit) are separate permissions and can be granted or removed independently from create/edit.

## 5. Enforcement rules

- Authorization is evaluated on every request from active membership + role permissions + resource scope + subscription entitlement. A hidden button is never a security control.
- Permission changes and membership deactivation take effect on the next request. Sessions are not trusted to carry stale permission claims.
- Company admins and managers cannot query an employee's personal workspace. Personal workspace IDs are not visible in company admin lists.
- Support grants record: support user, target workspace, allowed actions, reason, approver, start time, expiry, and every access/action.
- A user with no active membership in a workspace receives no workspace data, even if they know a record URL.
- A custom role with zero permissions is denied everything. All logic defaults to deny.
- Seat/license checks happen before an invitation or membership activation, not only at signup.

## 6. Individual workspace role

An individual subscriber gets a personal workspace with one seat and the **Individual Owner** role. It can use every feature enabled by the individual plan for the chosen operating mode. It cannot invite employees or buy corporate seats. If the individual later joins a company, the personal workspace remains separate and private.

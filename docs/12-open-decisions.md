# 12 — Decisions needing sign-off

**Status:** Recommended defaults are shown. Reply with approval of all defaults or list changes. These decisions most affect the schema and workflow implementation.

| # | Decision | Recommended default | Why it matters |
|---:|---|---|---|
| 1 | Workspace operating mode | One mode per workspace: FACTORY or BUYING_HOUSE. A personal workspace also selects one mode. A group needing both uses separate workspaces. | Keeps workflows, roles, and screens unambiguous; the brief requires separate modules. |
| 2 | Order structure | Commercial **Order** (buyer commitment) + **ProductionOrder** (factory execution). Factory mode auto-creates one production order; buying-house mode creates one per factory allocation. | Preserves buyer totals while supporting multi-factory allocation, partial shipments, and factory-specific T&A. |
| 3 | T&A placement | T&A, samples, materials, production, QC, and readiness live on ProductionOrder. The commercial Order timeline aggregates them. Buyer approvals can be order-level or production-order-level. | Avoids duplicated T&A in buying-house mode while keeping factory accountability. |
| 4 | Platform admin access to customer content | Super Admin sees account, subscription, billing, and analytics data. Reading a customer's operational content requires an explicit time-bound support grant (even for Super Admin). Support writes require a specific approved scope. | Protects customer data and satisfies limited access with proper authorization. |
| 5 | Active-order limit definition | Count commercial Orders in CONFIRMED, ON_HOLD, IN_PRODUCTION, READY_TO_SHIP, PARTIALLY_SHIPPED. Draft, shipped, completed, cancelled are excluded. One buyer order counts once regardless of factory allocations. | Needs one rule for UI, API, and billing; otherwise limits are arguable. |
| 6 | Personal-to-company conversion | No in-place conversion in the initial eight phases. An individual can create or join a company workspace separately; personal data stays private. | Preserves personal/company isolation and clear subscription ownership. |
| 7 | Reporting currency | Platform base currency defaults to USD and is configurable. Each workspace has its own base currency. Capture base amount + FX rate on financial records. | Makes revenue and order reports meaningful across currencies. |
| 8 | During expiry/grace | Configurable grace period, default 7 days. After grace: read-only + export; no new orders/invites/paid writes. Data is retained. | Required by the brief; exact days are a policy, not a code decision. |
| 9 | Support access approvals | Super Admin can grant support access; Support Admin can request it. A grant includes workspace, scope, reason, expiry, and audit. | Need a simple approval route; can be refined if a larger support team is planned. |
| 10 | Email and WhatsApp providers | Email: provider adapter with Resend as initial default and Mailpit locally. WhatsApp: optional adapter in Phase 8 only if a supported provider is contracted. | Avoids promising an integration that requires paid provider setup. |
| 11 | Initial payment gateways | Stripe, PayPal, SSLCOMMERZ, bKash, Nagad, and manual bank transfer adapters. Enable by country/currency in platform settings. Provider go-live depends on merchant accounts. | Matches the brief; sandbox accounts are needed before Phase 8 testing. |
| 12 | Language/localization | English UI first; locale, timezone, and currency fields built in. Bangla UI or other languages can be added later through translation resources. | Avoids delaying the core system while keeping localization possible. |
| 13 | “Free Trial” commercial option | Represent it as a configurable plan/trial offer: Super Admin can publish an individual or corporate trial plan with zero or configured price and trial days; the subscription state is TRIALING. No trial state is hardcoded to a single plan. | Keeps pricing and trial design configurable while matching the suggested plan list. |
| 14 | Company registration verification | Self-service company registration with email verification. The company admin is created immediately; the platform may suspend accounts for review. Optional domain verification or manual approval can be added later. | Faster onboarding; no hidden approval bottleneck. |
| 15 | Data deletion policy | No automatic deletion on subscription expiry. Only platform Super Admin can process an explicit audited deletion/export request; routine business records are archived or cancelled, not hard-deleted. | Required data safety; legal retention specifics can be added later. |
| 16 | Report and PDF engine | Excel: ExcelJS. PDF: server-rendered HTML converted to PDF with a consistent engine (or React PDF for simple templates). Pick one in a Phase 1/2 technical spike. | Impacts styling and deployment footprint; can wait until the first report job. |
| 17 | Notification default channels | In-app + email enabled by default for essential events; WhatsApp off by default; user preferences stored per workspace/category. | Sensible default without unsolicited WhatsApp messages. |
| 18 | Buyer/Factory archive | No hard delete from UI; archive action available to roles with manage permission. | Preserves order, approval, and financial history. |

## Additional facts to provide later (not blockers for Phase 1)

- Preferred company/legal name for the product and logo direction (GMMS can remain the product name).
- Desired landing/marketing domain and branding.
- Initial plan names, prices, trial lengths, currencies, and limits. Until provided, Super Admin can configure them in the UI; no prices are hardcoded.
- Target production hosting region and provider (needed before Phase 8, not before Phase 1).
- Payment merchant accounts and email sender domain (needed before Phase 8 live testing).
- Any company-specific terminology or approval rules beyond the default role matrix.

## Approval statement

If the recommendations above are accepted, Phase 1 can begin with these rules and no further discovery session is required. Any change is recorded as a decision update before the affected phase starts.

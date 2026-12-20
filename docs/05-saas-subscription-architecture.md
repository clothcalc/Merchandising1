# 05 — SaaS subscription architecture

**Status:** Draft for review. All prices, prices-per-seat, limits, and discounts are runtime configuration. No subscription price or plan limit will be hard-coded in application code.

## 1. Core model

| Concept | Meaning |
|---|---|
| **Plan** | Stable commercial product identity, audience (individual or corporate), description, status, and ordering |
| **PlanVersion** | A published/snapshotted set of plan rules, included features, limits, trial days, and seat bounds. Gives a clean answer to “what did this customer buy?” |
| **PlanFeature** | A feature flag or quota that belongs to a PlanVersion, for example module.factory, orders.active.max, storage.gb.max, or reports.advanced |
| **PlanPrice** | Immutable price for a PlanVersion, billing interval (month/year), currency, and effective window |
| **AddOn** | Optional purchasable capacity or service, such as extra user seats or extra storage; priced separately per currency/interval |
| **Coupon / Promotion** | Configurable discount code or campaign with plan/interval scope, validity, redemption limits, and audit |
| **Subscription** | Workspace-owned agreement referencing a PlanVersion, price, billing interval, seat quantity, status, and billing period |
| **SubscriptionEvent** | Append-only record of trial start, activation, renewal, payment failure, grace, upgrade, downgrade, cancellation, suspension, or expiry |
| **LicenseSeat** | Materialized seat inside a subscription, available, reserved, or assigned to one membership |

A company subscription belongs to the company workspace. It survives changes of employees, owner accounts, or company administrator. An employee's personal subscription and workspace remain independent.

## 2. Plan content

Super Admin configures:

- Plan name, code, audience (individual/corporate), internal description, public visibility, and display order.
- Trial period in days (zero means no trial).
- Monthly and yearly pricing per supported currency. Prices are PlanPrice records, not text fields on the plan.
- Included seats (corporate) and allowed minimum and maximum seats.
- Active commercial order limit.
- Document storage limit.
- Available modules (factory merchandising, buying-house merchandising).
- Reporting access level.
- Monthly notification limit.
- Support level label/SLA metadata.
- Additional features as boolean flags or quotas.

The seed UI presents suggested plan families — Individual (trial, monthly, yearly), Corporate (Small Team, Business, Enterprise) — but prices and final limits are entered or changed by the platform owner. Example price tables in discussions are illustrative only and will never ship as application constants.

### Quota semantics

- enabled = false means the feature is off.
- For boolean features, limit is absent/ignored.
- For a quota, limit_value is the allowed amount; null means unlimited only for features where the platform allows unlimited.
- Each feature definition declares whether it is a boolean or quota and its unit (count, GB, month, level).
- Quota periods are explicit (for example notifications per monthly billing period). Storage is a current-usage check.
- Limit checks happen on the server at the command boundary and are revalidated inside the transaction.

### Active-order limit definition

A commercial Order counts as active when it is CONFIRMED, ON_HOLD, IN_PRODUCTION, READY_TO_SHIP, or PARTIALLY_SHIPPED. Draft and cancelled orders do not count. Shipped and completed orders do not count. In buying-house mode, one commercial buyer order counts once, regardless of how many factory production orders it is allocated to. This definition will be configurable if needed, but it will be one documented rule across UI, API, reports, and entitlement checks.

## 3. Trial, billing, and lifecycle

### Trial

- A workspace starts a trial when it first subscribes to a plan with trial_days greater than zero.
- The trial end date is stored on the subscription. Trial reminders are configurable (for example, 7 days, 3 days, and 1 day before).
- At trial end, if a payment method exists and auto-renew is enabled, the first paid period is invoiced. If not, the subscription becomes expired/read-only according to policy.
- Trial use is recorded; repeated abuse prevention is a configurable platform rule (device/email/domain checks), not a silent deletion of accounts.

### Paid period and renewal

- Monthly and yearly intervals are supported.
- Invoices are generated before the period starts when possible; the invoice and its lines snapshot the plan, price, discount, quantity, currency, and tax fields at that time.
- Auto-renew is attempted for gateways that support recurring charges. Gateways without reliable recurring support use invoices and reminders for manual renewal.
- Manual renewal means a user pays an open invoice (or support verifies a bank transfer); payment posting activates or extends the period.
- Renewal reminders and failed-payment retries use configurable schedules. Jobs are idempotent.
- Cancellation sets cancel_at_period_end where applicable. Access continues until the paid period ends. Immediate cancellation is audited and follows refund policy.

### Subscription states

| State | Access |
|---|---|
| TRIALING | Plan features and limits apply; trial end reminders |
| ACTIVE | Full entitlements for the current plan version |
| PAST_DUE | Payment failed; access as configured, normally inside grace |
| GRACE | Time-boxed continue-access period; visible warning; new orders/invites may be blocked by policy |
| EXPIRED | Read-only and export mode; data retained; no new active orders, invites, or paid writes |
| SUSPENDED | Platform suspension for policy/security reasons; access blocked; data retained; support contact shown |
| CANCELLED | Used with cancel_at_period_end while access continues, then transitions to EXPIRED |

The entitlement service is the single authority. UI badges mirror its result; they do not decide it.

### Failed payment and grace

1. Payment fails or invoice goes unpaid past due date.
2. Subscription enters PAST_DUE; grace policy starts (duration configurable by platform/plan).
3. In-app and email notices are sent; a safe payment screen is shown.
4. If paid, status returns to ACTIVE with the appropriate period.
5. If grace ends unpaid, writes stop and the workspace becomes EXPIRED/read-only. Data is never deleted automatically.

## 4. Upgrade, downgrade, seat changes, and proration

- Upgrade can take effect immediately when the new plan supports the current operating mode and seat count.
- Downgrade takes effect at the next renewal by default so the customer does not lose a paid period. A configurable policy may allow immediate proration.
- Downgrade is blocked or scheduled if current usage exceeds the new plan's limits (for example, active orders above the target limit, or seats below active employees). Existing records are never deleted to force a downgrade.
- Price changes use published plan versions/prices. Existing subscriptions remain on their purchased price through the paid period; the next renewal uses the then-current offered price unless a fixed-term commitment exists.
- Adding seats records an add-on quantity and produces a prorated or next-cycle charge according to configured billing policy.
- Removing seats is blocked below the number of active/reserved seats. Reduction can be scheduled for renewal.
- Every change writes SubscriptionEvent, Invoice (when money is due), and AuditLog records.

## 5. Currency and tax boundary

- Each plan price is defined per currency. A workspace checkout shows only supported currencies offered for its billing country.
- Subscription currency is stored on the subscription; invoices and payments keep their transaction currency.
- For platform reporting, payment and invoice records capture a base-currency amount and the FX rate used at that time. Reports state the base currency.
- Tax fields are first-class on invoices (subtotal, discount, tax, total) so tax rules can be added without schema change. Full tax automation is not part of the initial eight phases unless separately approved.
- Display formatting uses locale; monetary storage uses fixed-precision decimals, never floating point.

## 6. Payment gateway architecture (Phase 8 implementation)

Adapters:

| Provider | Notes |
|---|---|
| Stripe | International cards, wallets where available, recurring billing, webhooks |
| PayPal | International checkout and PayPal account payments |
| SSLCOMMERZ | Bangladesh payment aggregation |
| bKash | Bangladesh mobile financial service; only enable in supported mode |
| Nagad | Bangladesh mobile financial service |
| Bank transfer | Manual instructions, upload proof, verifier marks paid/rejected, audit |

Gateway availability is configured per billing country and currency in platform settings. A gateway can be disabled without removing historical payments.

Security requirements:

- No raw card number, CVV, or full magnetic data is stored, logged, or transmitted through GMMS servers.
- Provider tokens/customer IDs are stored, never secret keys in the database. Secrets live in a managed secret store/environment.
- Checkout amounts are recomputed on the server from the invoice; a browser-sent amount is never trusted.
- Webhooks verify signatures, check timestamps, deduplicate by provider event ID, and process idempotently.
- A webhook can mark an invoice paid only after re-fetching the provider transaction when the provider supports it.
- Refunds and manual transfers require an authorized platform permission and produce audit events.
- Payment status changes never delete an invoice or payment history.

## 7. Access-control integration

A request is allowed only when all checks pass:

1. User has an active account and membership.
2. User's roles include the required permission.
3. Workspace operating mode and role scope are appropriate for the resource.
4. Subscription state permits the operation.
5. Plan/version entitlements allow the module and feature.
6. Quota and license-seat checks allow the action.
7. Resource ownership is verified inside the same tenant transaction.

Expired workspaces can still read and export data if policy allows; they cannot start new active orders, invite users, upload beyond read-only allowances, or use paid automation.

## 8. Super Admin dashboard

### Customers

Total registered individuals, total registered companies, active customers, inactive customers, new registrations by period, and workspace status counts.

### Subscriptions

Active, expired, cancelled, trial, grace, past-due, and suspended counts; upcoming renewals; plan distribution; price/plan version usage; create/edit/publish plan versions; seats and add-ons; discounts; extend trial/grace; suspend/reactivate with reason and audit.

### Revenue

- MRR: normalized monthly recurring revenue for active paid subscriptions, using each subscription's recurring amount divided by its interval (yearly / 12). Excludes taxes. Discounted amounts are used. Mark MRR as platform reporting currency.
- ARR: MRR × 12, not a separate cash metric.
- Total revenue, monthly revenue, yearly revenue: posted payments/receipts in the reporting currency, using captured base amounts and stated FX rate.
- Failed payments, pending payments, upcoming renewals, and refunds are explicit lists with links to invoices and events.
- Revenue by country uses the billing address country on the invoice/payment snapshot.

### Analytics

Individual vs corporate mix, subscription growth, churn, trial-to-paid conversion, revenue by country, popular plans, and plan/feature adoption. Each metric defines its date basis and filters. Definitions are documented in the implementation so charts and CSV exports agree.

## 9. Phase mapping (as required by the brief)

| Phase | Subscription work included |
|---|---|
| Phase 1 | Individual/company account models, workspace ownership, plan/plan version/feature/price, subscription, license seat, billing account, invoice/payment skeleton, entitlement service boundary |
| Phase 2–3 | Plan-based feature permissions, limits, individual/company workspace access checks, trial management, active-order limits |
| Phase 4–6 | Enforcement for storage, usage tracking, company licenses and seats, module access across sampling/materials/production/shipping |
| Phase 7 | Subscription analytics, revenue dashboard definitions, customer/plan reports |
| Phase 8 | Payment gateway integration, monthly/yearly billing, auto-renewal, webhooks, dunning, billing notifications, subscription invoice generation, final subscription testing |

## 10. Non-negotiable rules

- Prices and limits come from configuration and snapshots, never from code.
- A subscription does not grant permission beyond role permission; both must allow.
- A role permission cannot bypass plan quotas.
- Expiry does not delete data.
- Payment provider responses are evidence, not instructions. Only verified, idempotent processing changes payment state.
- Every financial and subscription state change is auditable.

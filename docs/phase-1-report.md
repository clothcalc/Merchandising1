# Phase 1 implementation report — Foundation, tenancy, team, subscriptions and CRM

**Status:** Phase 1 implemented, tested and verified; Phase 2, Phase 3, Phase 4, Phase 5 and Phase 6 were subsequently implemented locally and are reported in [phase-2-report.md](phase-2-report.md), [phase-3-report.md](phase-3-report.md), [phase-4-report.md](phase-4-report.md), [phase-5-report.md](phase-5-report.md) and [phase-6-report.md](phase-6-report.md). The phases await owner review; Phase 7 has not started.
**Date:** 2026-12-20 (Phase 1 report); post-Phase 1 deployment and local Phase 2 updates recorded 2026-12-21.
**Scope source:** Approved Phase 1 scope, the eight-phase roadmap in [09-delivery-roadmap.md](09-delivery-roadmap.md) and the approved Phase 0 decisions.

## 1. Outcome

Phase 1 delivers the shared foundation required by every later merchandising phase: account security, personal and company workspaces, invitations and licence seats, configurable RBAC, subscription entitlement evaluation, tenant isolation, CRM master data, communications, audit history and a workspace dashboard.

The implementation is a working Next.js application backed by PostgreSQL. The Phase 1 integration suite passes 7/7 tests against a real PostgreSQL database. Application and library TypeScript checks pass with 0 errors. An HTTP smoke run against a development server returned the expected status for all 34 checked public pages, authenticated workspace pages and CSV export routes.

No commercial subscription price, seat allowance or access rule is hardcoded in application logic. The seeded plans are zero-USD UAT fixtures; see section 8.

## 2. Delivered features

### Accounts and authentication

- Individual and company registration with validation, Argon2id password hashing and normalised email uniqueness.
- Registration creates a private personal workspace for every user. A company registration additionally creates a company workspace in the selected operating mode (factory or buying house).
- Registration does not sign the user in; email verification signs the user in and consumes the token once.
- Login with generic invalid-credential responses, active-account and verified-email checks, database sessions with hashed opaque tokens, HTTP-only SameSite=Lax cookie (`gmms_session`) and HTTPS-only Secure flag when the app URL is HTTPS.
- Login throttling by email/IP and by email, using database login-attempt records and environment-configured thresholds.
- Password reset by queued email token; reset is one-time, marks email verified if it was unset and revokes every existing session.
- Password change from the account page: current password required, reuse rejected, other sessions revoked while the current session is kept.
- Account profile editing (name, phone, timezone) and active-session listing with per-session revocation and "sign out other sessions".
- Resend verification email and mail outbox-backed verification/reset links.

### Workspaces and settings

- Personal and company workspace provisioning with a per-workspace slug, currency, timezone, country and owner.
- Default signup plan selection by audience and DB flags, a latest PUBLISHED plan version, an active plan price and trial days.
- Workspace switcher and header showing type/mode; workspace type, mode and slug are immutable after creation.
- Workspace settings: name, legal name, country, base currency, timezone and billing email, with read/manage permissions.

### Team, invitations, seats and RBAC

- Company invitations with role and optional department, pending-invitation uniqueness per workspace/email, resend, revoke, expiry handling, email-queued tokens and acceptance by a new or existing verified account.
- Licence seat lifecycle: AVAILABLE → RESERVED on invitation → ASSIGNED on acceptance; release on revoke, expiry, suspension, removal or transfer; seats are protected by transactional locks and `FOR UPDATE SKIP LOCKED`.
- Seat quantity adjustment with plan min/max limits and a block when the requested quantity is below ASSIGNED + RESERVED seats.
- Members: list, role assignment, department assignment, suspend (releases seat, keeps roles, revokes sessions), reactivate, remove (releases seat, deletes role assignments, revokes sessions) and seat transfer between an active member and a suspended member (moves the same seat, revokes both users' sessions).
- Last-owner protection on role change, suspension and removal: an active owner cannot be changed, suspended or removed when doing so would leave no active owner.
- Seeded permission catalogue, ten system role templates (company and personal variants), custom role creation/edit/archive, permission checks on grant/manage, system-role immutability and archive protection while a role is in use.
- Members, invitations, roles and departments pages with server actions, permission-aware navigation and clear access-denied/restriction states.

### Subscription foundation

- Database models and seeded data for plans, plan versions, features, plan prices, subscriptions, subscription events, licence seats, subscription access policies, billing accounts, invoices, invoice lines and payments.
- Default plan selection by audience and `isDefaultForSignup`; seeded plans: Individual Free Trial, Individual Monthly, Individual Yearly, Corporate Small Team, Corporate Business, Corporate Enterprise.
- Subscription access policy read from the database by effective status. Effective status derives TRIALING expiration, GRACE expiration and CANCELLED-at-period-end expiry; the workspace must be ACTIVE.
- Entitlement snapshot exposes plan/version, feature flags/limits, current price, seat counts (quantity, assigned, reserved, available, revoked) and access flags (read, writes, invites, new orders, automation).
- Application guards enforce read/write/invite/new-order/automation modes and feature flags. Expired workspaces remain readable/exportable where policy allows but writes and invites are blocked.
- Subscription event history, seat quantity changes, billing overview (account, invoices and events) and a read-only billing page. No live checkout or payment gateway is present.

### CRM and communications

- Buyers, factories and suppliers with code/name/country/contact details, type or ownership fields, archive/restore, pagination, search and status filters.
- Duplicate handling: code uniqueness per workspace (including archived records); active name uniqueness (case-insensitive); archived records cannot be edited until restored; restoring a record whose name is now used by an active record is rejected.
- Contacts for buyers, factories and suppliers: primary-contact rule (only one primary per parent), active flag, archive/restore, parent-archived constraints, and role type for factory contacts.
- Communications: type, direction, occurred time, subject, summary, decision, pending action and next follow-up; links to CRM records with permission/active-target checks; archive/restore and list filters.
- CRM, contact and audit CSV exports with BOM, spreadsheet formula-injection guarding and `no-store`; exports require permissions and workspace access.
- Dashboard summary, CRM counts, pending follow-ups, recent communications, plan status and roadmap placeholders for later phases.
- Audit log page with filters and export; core mutation services write audit records.

### Tenant isolation and security

- Two PostgreSQL clients: a non-owner, `NOBYPASSRLS` application role (`gmms_app`) for tenant business data and a system/owner client for trusted auth, mail, and platform operations.
- Tenant operations run through `withTenant`, which sets transaction-local `app.workspace_id` and `app.user_id` GUCs; RLS policies and helper functions restrict rows per workspace.
- Workspace access is re-checked on every server page/service call before queries. Cross-workspace IDs/URLs return not-found rather than leaking existence.
- Input validation with Zod, unique/foreign-key error handling, permission-aware UI, no cross-tenant list/search/export access, and an explicit audit trail for sensitive membership and CRM changes.
- Session revocation for membership changes runs after tenant transactions commit because the application role intentionally lacks grants on auth tables.

## 3. Database changes

The Phase 1 schema is in `prisma/schema.prisma` (39 models, 22 enums; snake_case table mappings).

| Migration | Purpose |
|---|---|
| `prisma/migrations/20261220000000_phase1_core/migration.sql` | Core Phase 1 tables, indexes, enums and constraints: users, sessions, tokens, login attempts, mail, platform roles, workspaces, memberships, roles/permissions, invitations, support grants, plans/features/prices/subscriptions/seats/access policies, billing skeletons, departments, CRM entities, communications, audit log and number sequences. |
| `prisma/migrations/20261220001000_phase1_rls/migration.sql` | Application role grants and RLS policies/helper functions for tenant tables. |

Both migrations were applied to `gmms` and `gmms_test`. The catalogue seed creates 163 permissions, 20 features, 10 role templates, 6 plans, their plan versions/features/prices, 7 subscription access policies and the configured platform admin. Company workspaces receive 9 company roles; personal workspaces receive only `individual_owner`.

Notable constraints and indexes include: one pending invitation per (`workspace_id`, lower(email)); one primary contact per parent; one active CRM name per workspace; one personal workspace per owner; one active subscription per workspace; one PUBLISHED version per plan; one default signup plan per audience; licence-seat status/source enums; money as `numeric(18,4)` and currency as `char(3)`.

## 4. Defects found and fixed during verification

1. **Company signup failed with a role-permission foreign-key error.** The role-template helper double-qualified permission keys (for example `buyer.buyer.read`), so company workspace provisioning could not insert `role_permissions`. The helper now uses the already-qualified keys from the catalogue. This defect would have blocked every company registration and every company invitation acceptance; it is covered indirectly by the team, RBAC, tenant, CRM and entitlement tests (all of which create company workspaces).
2. **Missing T&A export permission.** After fixing the key helper, `tna.export` was referenced by role templates but absent from the resource catalogue. `export` was added to T&A resource actions, and the consistency check now reports 0 roles with unknown keys.
3. **UUID/text operator errors in row-locking SQL.** Raw `SELECT ... FOR UPDATE` statements compared UUID columns to untyped text parameters, producing PostgreSQL error 42883. UUID casts (`::uuid`, plus `::timestamptz` for invitation expiry) were added to workspace, subscription, licence-seat, invitation and CRM-parent lock queries. Without this fix, invitations, role/department edits, contact pages and seat adjustments were broken.
4. **Dashboard nullable fields** — the dashboard communication summary now handles nullable subject/direction values without invalid indexing.
5. **Sandbox build tooling** — `webpackBuildWorker: false` was set in `next.config.ts` so webpack compilation/type checking can run without a build worker in restricted environments. This is a build-performance setting only and does not change application behaviour.

## 5. Testing

### Automated integration suite

Command: `npm run test`.

At the Phase 1 review the script ran `node node_modules/typescript/bin/tsc -p tsconfig.test.json`, then executed the compiled suite directly with `node --env-file=.env.test .test-dist/tests/phase1.integration.test.js`. Tests use `node:test` and real PostgreSQL. Each test truncates every public application table in `gmms_test` and re-runs the catalogue seed. The test configuration lowers login-throttle thresholds to 3 email/IP and 5 email failures to make throttling deterministic.

**Result (Phase 1):** 7 tests, 7 passed, 0 failed.

**Later update (2026-12-21):** `npm test` now compiles and runs both `tests/phase1.integration.test.js` (7/7) and `tests/phase2.integration.test.js` (5/5). Phase 2 coverage is documented in [phase-2-report.md](phase-2-report.md).

| Test | User-requested coverage |
|---|---|
| auth: verification, password reset and session revocation | Registration, unverified-login rejection, verification, login, reset mail/token, one-time reset, old-password rejection, reset-revokes-all-sessions, password change with other-session revocation and current-session retention. |
| auth: throttling | Repeated failures from one email/IP are throttled; the same account can still sign in from another IP while the email-only threshold is not reached. |
| team: invitations, seats, last owner and transfer | Invite, pending-duplicate rejection, reserved seat, acceptance, assigned seat, last-owner protection against role change/suspend/remove, revoke releases seat, suspension releases seat and revokes session, seat transfer moves the exact seat and revokes the source user's sessions, seat quantity increase, over-reduction block and valid reduction. |
| rbac: seeded matrix, custom roles and escalation | Owner holds all permissions; manager excludes listed management permissions; personal workspace has only `individual_owner` and no team/role/department permissions; system roles cannot be edited/archived; custom role creation; role-in-use archive block; HR-style custom role cannot create roles with ungranted permissions or assign the owner role; a permitted custom role can be created; role can be archived after reassignment. |
| tenant isolation | Cross-workspace `getBuyer`, cross-workspace `createBuyer`, cross-workspace export permission check, cross-workspace search, direct RLS query with another workspace's tenant context and query without tenant context. Export-specific guard is tested through `requireWorkspaceAccess` with `buyer.export`; there are no upload routes to test. |
| CRM | Code/name duplicates, archive visibility, edit-while-archived block, restore-name conflict, primary contact demotion, contact archive, archived-parent contact block, communication link/detail/filter/archive and audit-log entries. |
| entitlements | ACTIVE, TRIALING, TRIALING-expired → EXPIRED, GRACE, ACTIVE restored and CANCELLED-at-period-end → EXPIRED, with policy access flag assertions; expired state still allows reads but blocks a CRM write. |

The test DB is destructive and is isolated from development. `.env.test` is ignored; `.env.test.example` documents the required values.

### Type checking

- `node node_modules/typescript/bin/tsc -p .local/tsconfig.lib.json --pretty false` → exit 0, empty log.
- `node node_modules/typescript/bin/tsc -p .local/tsconfig.app.json --pretty false` → exit 0, empty log.
- The test build (`tsconfig.test.json`) compiled with exit 0 after the final changes.
- The production-build limitation recorded at the Phase 1 review was resolved during post-review hardening; `npm run build` and `npm run cf:build` now pass (see section 11).

### Runtime smoke checks

A programmatic Next.js development server was started on `http://127.0.0.1:3100` against the local `gmms` database with a verified company owner and seeded CRM/role records. The dev server needed `experimental.workerThreads: true` in that sandbox because its normal static-paths worker forks a child process that the sandbox blocks. The flag was temporary for this smoke run and is not in the final committed configuration.

34 HTTP checks passed: `/` redirect, login/register/forgot-password/dev-mailbox pages, workspaces, dashboard, all three CRM list/new pages, buyer detail/edit, contact new/edit, factory/supplier new pages, communication list/new/detail/edit, members, invitations, roles list/new/detail, departments list/new, billing, settings, account and audit pages, and CRM/audit CSV export routes. All expected statuses were returned (200 or redirect as appropriate); the server log contained zero error/warning hits after the final smoke run.

The smoke run used GET requests only. Server-action form submissions are exercised at the service layer by the integration suite; a full browser interaction E2E suite is deferred.

### Commands used in this environment

Because of Windows sandbox restrictions on child processes, the verified commands were run directly with Node and the compiled bundles:

```powershell
node node_modules/typescript/bin/tsc -p tsconfig.test.json
node --env-file=.env.test .test-dist/tests/phase1.integration.test.js
node node_modules/typescript/bin/tsc -p .local/tsconfig.lib.json --pretty false
node node_modules/typescript/bin/tsc -p .local/tsconfig.app.json --pretty false
```

`npm run test` wraps the first two steps. Prisma CLI `migrate`/`db push`, `tsx` and Next build workers can fail with `spawn EPERM` in this sandbox; DDL generation plus `psql` and compiled `tsc` output were used as workarounds. These workarounds do not change the application schema.

## 6. Runtime and security notes

- The application role has no grants on sessions, auth tokens, login attempts, mail outbox or platform role assignments. Trusted auth flows use the owner/system client; tenant flows use the least-privilege client.
- `withTenant` always sets both tenant GUCs inside a transaction; RLS helper functions use those values. The tenant isolation test verifies both a wrong tenant context and missing context.
- Session tokens are stored only as SHA-256 hashes; raw tokens exist in cookies/email links. Passwords are Argon2id hashed. Login errors do not distinguish missing users from bad passwords.
- Export responses include a UTF-8 BOM, use `Cache-Control: no-store` and guard CSV cells beginning with spreadsheet formula characters.
- Phase 1 had no upload route. Phase 2 later added authenticated, tenant-scoped document uploads/versioning/downloads stored in PostgreSQL with type and 10 MB size checks; external object storage, malware scanning and document quota enforcement remain future work (see [phase-2-report.md](phase-2-report.md)).

## 7. Documentation and developer experience

Updated or added:

- [README.md](../README.md) — Phase 1 status, features, stack, setup, test commands, verified results, UAT caveats and documentation index.
- [prisma/schema.prisma](../prisma/schema.prisma) and both Phase 1 migrations.
- [tests/phase1.integration.test.ts](../tests/phase1.integration.test.ts), `tsconfig.test.json`, `.env.test.example`.
- `.gitignore` — ignores dependencies, build output, `.local`, compiled seed/test output, local logs and real environment files.
- `package.json` scripts — test compilation/run, seed compilation, and the build-worker setting.
- This report.

## 8. Limitations, known gaps and UAT caveats

1. **No live payments or checkout.** Billing accounts, invoices, invoice lines, payments and subscription events are data skeletons. There is no gateway integration, checkout, payment webhook, plan upgrade/downgrade action or invoice generation job. Seat quantity adjustment is the only live subscription mutation UI.
2. **UAT plan fixtures are zero-priced.** All seeded prices are `0.0000` USD and seat/feature values are fixtures, not commercial decisions. Update plan versions/prices/limits in the database or seed configuration before commercial use.
3. **No platform admin UI.** Platform administrators can be seeded, but role assignment/plan publishing/access-policy editing are database/seed responsibilities in Phase 1.
4. **Email delivery is outbox-only.** No SMTP/API provider worker, retry policy or bounce handling exists. Verification/reset/invitation emails are queued in `mail_outbox`; the dev mailbox requires `ENABLE_DEV_MAILBOX=true` and must be disabled outside local/UAT.
5. **Cleanup jobs are not implemented.** Expired invitations are lazily expired; expired sessions are rejected on lookup. There is no cron/worker for purging old sessions, consumed tokens or outbox rows.
6. **Production build static generation (resolved).** The original sandbox could not complete static-generation workers; the `workerThreads` flag was removed and `npm run build` now passes on this workstation, as does `npm run cf:build`. The OpenNext/Workers runtime remains subject to the Free plan CPU limit documented in section 11.
7. **No browser E2E suite.** HTTP GET smoke and service-level integration tests cover routing and mutations; there is no Playwright browser test yet for form interactions, responsive layout, accessibility or visual regression.
8. **No external object storage.** Phase 2 adds PostgreSQL-backed document uploads (10 MB per file, allowed extensions/MIME checks, SHA-256 checksum, version history); S3/MinIO-style object storage, malware scanning and enforcement of `storage.gb.max` remain deferred.
9. **Billing email duplication.** Workspace `billingEmail` and a `BillingAccount` are separate records and are not synchronised; the billing page can be read without editing a billing account.
10. **Role-management UI approximation.** The members page approximates assignable-role visibility by comparing current user permissions with role permissions; the service layer remains the authority and rejects escalation. Custom role editing does not expose a full historical diff view.
11. **Local-only test setup.** The integration suite resets `gmms_test`; it is not safe to point at a shared/staging database. `gmms_app` must exist before the RLS migration.
12. **No CI pipeline yet.** The project is tracked in Git at `https://github.com/clothcalc/Merchandising1` (branch `main`), with `origin` configured. Build, test and deployment automation are still run manually; no CI workflow exists yet.

## 9. Phase approval checklist

- [x] Individual and company registration, personal/company workspaces and switcher.
- [x] Email verification, password reset, login throttling and session revocation.
- [x] Invitations, acceptance, roles, departments, suspension, removal, seat reservation/assignment/release/transfer and last-owner protection.
- [x] Seeded and custom RBAC permission matrix and tenant-scoped guards.
- [x] Subscription plans/versions/features/prices/subscriptions/seats/policies/billing skeletons and entitlement evaluation.
- [x] Buyer, factory, supplier, contact and communication CRUD with duplicate/archive/contact/link rules.
- [x] Tenant isolation for direct IDs/URLs, list/search/create/export guards and PostgreSQL RLS.
- [x] Audit logs and CSV exports.
- [x] Verified integration test suite (7/7), type checks (0 errors) and 34-route HTTP smoke test.
- [x] Updated documentation, environment templates and test instructions.
- [x] No live gateway checkout and no commercial prices hardcoded.
- [ ] Phase 1 owner review and approval — pending.
- [x] Phase 2 kickoff — completed 2026-12-21 with Phase 2 implemented and verified locally ([phase-2-report.md](phase-2-report.md)).
- [ ] Phase 2 owner review and approval — pending.
- [x] Phase 3 kickoff — completed 2026-12-22 with Phase 3 implemented and verified locally ([phase-3-report.md](phase-3-report.md)).
- [ ] Phase 3 owner review and approval — pending.
- [x] Phase 4 kickoff — completed 2026-12-22 with Phase 4 implemented and verified locally ([phase-4-report.md](phase-4-report.md)).
- [ ] Phase 4 owner review and approval — pending; Phase 5 not started.

## 10. Recommended next step

This section was written at the Phase 1 review gate: review the report and the running application, then proceed only to Phase 2. **Update (2026-12-21):** Phase 2 (Inquiry → Costing → Quotation → Orders) was subsequently implemented and verified locally; see [phase-2-report.md](phase-2-report.md). **Update (2026-12-22):** Phase 3 (T&A, daily follow-up and notifications) was subsequently implemented and verified locally; see [phase-3-report.md](phase-3-report.md). **Update (2026-12-22):** Phase 4 (samples, buyer approvals, lab dips, fabric and trims) was subsequently implemented and verified locally; see [phase-4-report.md](phase-4-report.md). Phase 5 (production monitoring and quality management) has not started and requires explicit Phase 4 approval. Before a live Phase 2-4 deployment, apply the Phase 2-4 migrations/RLS to the production database, replace zero-USD fixture prices/limits with approved commercial data, establish secrets management for the platform admin, cron secret and email/database credentials, and resolve the Cloudflare Workers Free plan CPU limit (see [13-cloudflare-deployment.md](13-cloudflare-deployment.md)).

## 11. Post-review hardening — Cloudflare Workers readiness (2026-12-21)

Changes made after the Phase 1 report, ahead of the first deployment:

1. **Cloudflare Workers runtime support** — Next.js upgraded 15.5.29 → 15.5.31; added `@opennextjs/cloudflare` 1.21.2 and Wrangler 4.176.0; added `wrangler.jsonc`, `open-next.config.ts`, `public/_headers`, `.node-version`, `.dev.vars.example` and `scripts/cf-build.mjs`. Full details: [13-cloudflare-deployment.md](13-cloudflare-deployment.md).
2. **Prisma on Workers** — replaced native query engine clients with `@prisma/adapter-pg` + `pg`. `src/lib/prisma.ts` now exports `getSystemPrisma()` / `getAppPrisma()`; on Workers the two clients are created per request and keyed by OpenNext's request context, on Node they remain process-wide. All callers were updated.
3. **Workers-compatible Argon2id** — replaced the native `@node-rs/argon2` addon with pure-JavaScript `@noble/hashes/argon2.js` (same 19 MiB / t=2 / p=1 parameters and PHC string format). The existing native Argon2id hash remains in the auth integration test to prove backward compatibility. Workers requires the Paid plan for the Argon2 CPU cost (Free plan has 10 ms CPU).
4. **Phase 1 defects fixed**:
   - `next.config.ts` no longer sets `workerThreads: true`; a clean `npm run build` now passes.
   - Sidebar/team links pointed at non-existent `/app/{id}/team/...` paths; they now use `/members`, `/invitations`, `/roles`, `/departments`.
   - Dashboard "Invite a team member" now links to `/invitations`, and the team card's "Members" link uses `/members`.
   - The header/avatar account links pointed at `/app/{id}/account`; they now use `/account`.
   - The audit page's "Export CSV" link now points at `/api/workspaces/{id}/exports/audit` instead of the missing `/app/{id}/audit/export`.
5. **Verification** — typecheck 0 errors; integration suite 7/7 passed (now also asserting Argon2id PHC compatibility and fresh hash format); `npm run build` passed; `npm run cf:build` produced a worker with no local env values inlined; `wrangler deploy --dry-run` accepted the bundle; local `workerd` preview passed 34 signed-in route checks and a login → dashboard → create-buyer Server Action flow.
6. **Live deployment (2026-12-21)** — Worker `gmms` deployed at `https://gmms.clothcalc.workers.dev` using Cloudflare Hyperdrive (system + `gmms_app` bindings, because Workers TLS does not trust Supabase's pooler CA). Dedicated Supabase project `gmms` (`yaklmsdsveaxucrhnyoi`, org `shaharia63's Org` / `pjjowzxqlzwftjngjmvz`) created with database `gmms` and dedicated roles `gmms_owner` / `gmms_app`; Phase 1 migrations and catalogue seed applied; PUBLIC and Data API privileges revoked. Live registration (Argon2id), email verification, dashboard, team pages and buyer creation were verified on the new project. **Blocker:** the Cloudflare account is on the Workers Free plan (10 ms CPU per request), so most live requests fail with error 1102/503 ("Worker exceeded CPU time limit"); Workers Paid (~$5/month) is required for the deployment to be usable. Smoke-test accounts were removed; the database contains only the seeded catalogue and platform admin. See [13-cloudflare-deployment.md](13-cloudflare-deployment.md).
7. **Phase 2 local implementation (2026-12-21)** — Inquiry, costing, quotation, factory sourcing, order, production-order/allocation and document workflows added for both workspace modes, with subscription/permission checks, active-order quota, audit/timeline records, exports and UI pages. Verified locally with 5 new integration tests (`npm test` now 12/12 across both suites), typecheck, `npm run build` and `npm run cf:build`. Details and limitations are in [phase-2-report.md](phase-2-report.md). Phase 2 is not yet applied or deployed to the live Supabase/Cloudflare environment.

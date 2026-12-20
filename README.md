# GMMS — Garments Merchandising Management System

**Stage: Phase 1 implemented, tested and awaiting review.** Phase 0 (architecture, workflows, data model, design direction) was approved. Phase 2 has not started. The eight-phase roadmap is preserved in [docs/09-delivery-roadmap.md](docs/09-delivery-roadmap.md): no phase is skipped, merged or reordered.

GMMS is a subscription-based, multi-tenant SaaS ERP for individual apparel merchandisers, garment manufacturers (factory merchandising) and buying houses. The Phase 1 foundation covers the account, workspace, team, RBAC, subscription and CRM base that every later merchandising module depends on.

## Phase 1 delivered

- **Authentication and account security** — email/password registration with Argon2id hashing, email verification, login throttling, password reset, password change, active DB-backed sessions, opaque HTTP-only session cookies and session revocation from the account page.
- **Workspaces** — individual and company registration, a private personal workspace for every user, a company workspace for company registrations, an active-workspace switcher, workspace settings and immutable workspace type/mode/slug.
- **Team and RBAC** — invitations, resend/revoke, acceptance, roles, departments, member role/department assignment, suspend/reactivate/remove, seat transfer, last-owner protection and per-request permission checks. Permissions and role templates are database-seeded and custom roles are supported.
- **Subscription foundation** — plans, plan versions, features, prices, subscriptions, licence seats, access policies, billing account/invoice/payment skeletons, entitlement evaluation and subscription event history. Plans, limits, prices and policies are read from the database; no subscription price or business rule is hardcoded in application code.
- **CRM** — buyers, factories, suppliers, contacts and communications with create/view/edit/archive/restore, search and filtering, duplicate detection, primary-contact rules, linked communications, follow-up dates and CSV exports.
- **Tenant isolation** — every workspace request is authorised by application guards and PostgreSQL row-level security using a least-privilege application role. Direct ID/URL tampering, cross-workspace lists, search and exports are covered by tests.
- **Audit and dashboard** — workspace audit log with search/filter and CSV export, dashboard summary, CRM counts, follow-ups and recent communications.
- **Local email outbox** — verification, reset and invitation emails are queued in the database. A development-only mailbox is available at `/dev/mailbox` when `ENABLE_DEV_MAILBOX=true`. No live email provider, payment gateway or upload endpoint is included in Phase 1.

The detailed Phase 1 review package is [docs/phase-1-report.md](docs/phase-1-report.md).

## Stack as built

| Layer | Phase 1 implementation |
|---|---|
| Runtime | Node.js 24.21.0 |
| Web | Next.js 15.5.29 App Router, React 19.2.8, strict TypeScript 5.9.3 |
| Styling | Tailwind CSS 3.4.19, local GMMS design tokens and the approved visual language |
| Forms | React Server Actions and `useActionState`, Zod 3.25.76 |
| Database | PostgreSQL 17.6, Prisma 6.19.3 |
| Auth | Custom database sessions and opaque tokens; Argon2id via `@node-rs/argon2` 2.2.2 |
| Tests | `node:test` integration suite compiled with TypeScript and run against a real PostgreSQL database |
| Email/payments | Database outbox and billing skeletons only; no live provider |

## Local setup

The existing workspace uses a native PostgreSQL 17.6 instance on port **55432**. The application connects as the non-owner role `gmms_app`; migrations and seeds use `DIRECT_URL` (the database owner).

1. Use Node.js 24 and install dependencies:

   ```powershell
   npm install
   ```

2. Copy the example environment and adjust it if needed:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Ensure the `gmms` and `gmms_test` databases exist, with the `gmms_app` role created before migrations. Apply the two Phase 1 migrations with `npm run db:deploy` (or the repository's `.local/setup-db.sql` and `psql` workflow on Windows when Prisma CLI process spawning is restricted).

4. Seed the permission/feature/plan/access-policy catalogue and the local platform admin. The seed reads account values from environment variables:

   ```powershell
   npm run db:seed
   ```

5. Start the application:

   ```powershell
   npm run dev
   ```

   Open `http://localhost:3000` and register an account. Registration does not sign the user in; open the dev mailbox (or use the local platform tooling) to verify the email link. The seeded platform admin is a local UAT account and is not a tenant owner. Use `admin@gmms.local` only with the password configured in `.env`.

No environment file with real secrets is committed. `.env` and `.env.test` are ignored by git.

## Tests and verification

The integration suite runs against **`gmms_test`**. Its `beforeEach` truncates every application table and re-seeds the catalogue. **Never point `.env.test` at development or production data.**

```powershell
Copy-Item .env.test.example .env.test
npm run test
```

The script compiles `tests/phase1.integration.test.ts` to `.test-dist` and runs the compiled suite in one process with `--env-file=.env.test`. This avoids the test runner's child-process isolation, which is blocked by the current Windows sandbox. On a normal workstation the same script works with Node 24; use Node 20.6+ for `--env-file`.

Current verified result:

| Check | Result |
|---|---|
| Phase 1 integration suite | 7 tests passed, 0 failed |
| Application typecheck | 0 errors |
| Library/seed typecheck | 0 errors |
| HTTP smoke checks | 34 pages/routes returned expected status; 0 failures |

The seven integration tests cover:

1. registration, email verification, login, password reset, reset-token reuse, password change and session revocation;
2. login throttling per email/IP without blocking another IP;
3. invitation reserve/accept/revoke, seat assignment and release, suspension, transfer, session revocation after membership changes, last-owner protection and seat-quantity adjustment;
4. seeded role permission matrix, custom roles, system-role immutability, role-in-use archive protection and privilege-escalation rejection;
5. tenant isolation for direct workspace/ID tampering, cross-tenant search/create/export guards and PostgreSQL RLS with and without tenant context;
6. CRM duplicate detection, archive/restore, primary-contact rules, archived-parent constraints, communication links and audit entries;
7. entitlement evaluation for ACTIVE, TRIALING, GRACE and EXPIRED states, including blocked writes and allowed reads.

The HTTP smoke run used a temporary local development configuration with `experimental.workerThreads` enabled because the Windows sandbox blocks Next.js worker child processes. That flag is **not** kept in the final configuration; it causes a known static-generation serialisation error during a production build. The committed configuration keeps `webpackBuildWorker: false` so compilation and type checking can run without the build worker. A full `next build` static-generation step could not be completed inside this sandboxed session; run `npm run build` on an unrestricted workstation before deployment and treat the 34-route dev smoke run as the runtime evidence for Phase 1.

Other useful checks:

```powershell
npm run typecheck
node node_modules/typescript/bin/tsc -p tsconfig.test.json
```

The repository has no git metadata, so no `git` commands are required or expected.

## Seeded data and UAT caveats

- All six plans are seeded as **zero-USD UAT fixtures** with trial days, seat ranges and quota values. They are not commercial pricing. Replace them through the database/seed configuration before any real billing use.
- The seed creates permissions, features, plans, access policies and the configured platform admin. It does not create a demo company owner. Register company/individual accounts through the UI or use the auth service in a local script.
- Individual workspaces use the `individual_owner` role and do not have team/role/department management. Company workspaces receive the seeded company roles.
- No live payment gateway checkout, subscription upgrade UI, file upload route, background mail worker or Redis queue exists in Phase 1. Billing accounts, invoices and payments are data skeletons; CSV export is implemented for CRM, contacts and audit log.

## Documentation

| # | Deliverable | File |
|---|---|---|
| 1 | Project baseline and scope | [docs/00-project-baseline.md](docs/00-project-baseline.md) |
| 2 | System architecture | [docs/01-system-architecture.md](docs/01-system-architecture.md) |
| 3 | Role and permission matrix | [docs/02-rbac-matrix.md](docs/02-rbac-matrix.md) |
| 4 | Factory merchandising workflow | [docs/03-factory-workflow.md](docs/03-factory-workflow.md) |
| 5 | Buying house merchandising workflow | [docs/04-buying-house-workflow.md](docs/04-buying-house-workflow.md) |
| 6 | SaaS subscription architecture | [docs/05-saas-subscription-architecture.md](docs/05-saas-subscription-architecture.md) |
| 7 | Subscription, licence and seat design | [docs/06-license-management.md](docs/06-license-management.md) |
| 8 | Data model and ERD | [docs/07-data-model.md](docs/07-data-model.md) |
| 9 | UI/UX direction and screen map | [docs/08-ui-ux-direction.md](docs/08-ui-ux-direction.md) |
| 10 | Eight-phase delivery roadmap and test gates | [docs/09-delivery-roadmap.md](docs/09-delivery-roadmap.md) |
| 11 | Target folder structure | [docs/10-folder-structure.md](docs/10-folder-structure.md) |
| 12 | Technology and installation requirements | [docs/11-tech-and-installation.md](docs/11-tech-and-installation.md) |
| 13 | Decisions needing sign-off | [docs/12-open-decisions.md](docs/12-open-decisions.md) |
| 14 | Phase 1 implementation report | [docs/phase-1-report.md](docs/phase-1-report.md) |

The relational diagram source is [docs/diagrams/gmms.dbml](docs/diagrams/gmms.dbml). The approved visual references live in [design-refs/](design-refs/README.md).

## What happens next

Review the [Phase 1 report](docs/phase-1-report.md) and the delivered application. Phase 2 (Inquiry → Costing → Quotation → Orders) starts only after explicit Phase 1 approval and does not begin automatically from this report.

# 10 — Target project folder structure

**Status:** Design for Phase 0. This is the target shape; Phase 1 scaffolds only what it needs, without dead modules.

~~~text
gmms/
├─ apps/
│  ├─ web/                           Next.js App Router application
│  │  ├─ app/
│  │  │  ├─ (auth)/                  sign-in, register, verify, reset-password
│  │  │  ├─ (workspace)/
│  │  │  │  └─ [workspaceSlug]/      tenant-aware routes
│  │  │  │     ├─ dashboard/
│  │  │  │     ├─ buyers/
│  │  │  │     ├─ factories/
│  │  │  │     ├─ suppliers/
│  │  │  │     ├─ inquiries/
│  │  │  │     ├─ costings/
│  │  │  │     ├─ quotations/
│  │  │  │     ├─ orders/
│  │  │  │     ├─ production-orders/
│  │  │  │     ├─ tna/
│  │  │  │     ├─ follow-ups/
│  │  │  │     ├─ samples/
│  │  │  │     ├─ materials/
│  │  │  │     ├─ production/
│  │  │  │     ├─ quality/
│  │  │  │     ├─ shipments/
│  │  │  │     ├─ finance/
│  │  │  │     ├─ documents/
│  │  │  │     ├─ reports/
│  │  │  │     ├─ team/
│  │  │  │     └─ settings/
│  │  │  ├─ (platform)/              Super Admin and Support console
│  │  │  │  ├─ customers/
│  │  │  │  ├─ plans/
│  │  │  │  ├─ subscriptions/
│  │  │  │  ├─ billing/
│  │  │  │  ├─ analytics/
│  │  │  │  └─ settings/
│  │  │  ├─ api/
│  │  │  │  ├─ webhooks/             payment/email/inbound webhooks
│  │  │  │  ├─ v1/                   external REST surface where required
│  │  │  │  └─ files/                signed-download and upload orchestration
│  │  │  ├─ layout.tsx
│  │  │  └─ globals.css
│  │  ├─ features/                   route-facing feature UI and server actions
│  │  │  ├─ auth/
│  │  │  ├─ workspaces/
│  │  │  ├─ buyers/
│  │  │  ├─ factories/
│  │  │  ├─ suppliers/
│  │  │  ├─ inquiries/
│  │  │  ├─ costing/
│  │  │  ├─ quotations/
│  │  │  ├─ orders/
│  │  │  ├─ tna/
│  │  │  ├─ follow-ups/
│  │  │  ├─ samples/
│  │  │  ├─ materials/
│  │  │  ├─ production/
│  │  │  ├─ quality/
│  │  │  ├─ shipments/
│  │  │  ├─ finance/
│  │  │  ├─ documents/
│  │  │  ├─ reports/
│  │  │  ├─ team/
│  │  │  └─ billing/
│  │  ├─ components/                 app-level composition only
│  │  ├─ lib/                        session, workspace resolution, server helpers
│  │  ├─ middleware.ts               session/route guard; no business authorization
│  │  └─ public/
│  └─ worker/                        BullMQ processors, schedulers, cron triggers
│     └─ src/
│        ├─ jobs/
│        ├─ processors/
│        └─ index.ts
├─ packages/
│  ├─ db/                            Prisma schema, migrations, seed scripts, generated client
│  │  ├─ prisma/
│  │  │  ├─ schema.prisma
│  │  │  └─ migrations/
│  │  └─ src/
│  ├─ core/                          application services + domain rules + tenant guards
│  │  └─ src/
│  │     ├─ tenancy/                 workspace context, RLS helpers, guards
│  │     ├─ identity/
│  │     ├─ crm/
│  │     ├─ demand/                  inquiries, costing, quotations, RFQs
│  │     ├─ orders/                  commercial orders, production orders, allocations
│  │     ├─ planning/                T&A engine, calendars, critical path
│  │     ├─ execution/               follow-ups, samples, materials, production
│  │     ├─ quality/
│  │     ├─ logistics/               shipments, forwarders, allocations
│  │     ├─ finance/                 commercial invoices, receipts
│  │     ├─ documents/
│  │     ├─ approval/
│  │     ├─ timeline/
│  │     ├─ notifications/
│  │     └─ audit/
│  ├─ auth/                          Auth.js config, password hashing, session revocation
│  ├─ entitlements/                  plan/feature/quota/trial/grace access policy
│  ├─ billing/                       plans, subscriptions, licenses, invoices, payment adapters
│  ├─ storage/                       S3 adapter, signed URLs, checksum, scan hook
│  ├─ notifications/                 channel adapters, templates, digest builders
│  ├─ exports/                       Excel and PDF rendering
│  ├─ ui/                            design tokens, primitives, tables, forms, charts
│  ├─ config/                        typed environment schema, shared constants
│  └─ testkit/                       fixtures, test DB, tenant-isolation harness
├─ docs/                             this review package and future phase docs
├─ design-refs/                      visual direction images and source
├─ scripts/                          operational/dev scripts
├─ docker-compose.yml                postgres, redis, minio, mailpit
├─ pnpm-workspace.yaml
├─ package.json
├─ turbo.json
├─ tsconfig.base.json
├─ .env.example
├─ .gitignore
└─ README.md
~~~

## Dependency direction

~~~text
app routes -> features -> packages/core -> packages/db
                         |                |
                         +-> auth / entitlements / billing adapters
                         +-> storage / notifications / exports
~~~

- Route handlers and server actions are thin: authenticate, resolve workspace, validate input, call a core service, map the result.
- Core services own transactions and policies. They never import React or Next.js.
- Database access goes through repositories or tenant-scoped Prisma helpers. A UI feature never calls Prisma directly.
- The UI package contains no business logic and no data access.
- Worker jobs call the same core services; they do not duplicate business rules.
- Status codes, permission strings, feature keys, and event names live in shared typed constants, not scattered string literals.

## Naming conventions

- Database tables and columns: snake_case via Prisma mapping; TypeScript field names camelCase.
- Codes: INQ-YYYY-####, QUO-YYYY-####, ORD-YYYY-####, PRD-YYYY-####, SHP-YYYY-####, INV-YYYY-####, RCP-YYYY-####. The generation pattern is per workspace and transaction-safe.
- Module boundaries use domain names (demand, planning, execution), not vendor names.
- File names: kebab-case for route folders, PascalCase for React components, camelCase for modules.
- Tests sit next to code (unit) and in test/ for integration/E2E; tenant-isolation tests are a first-class suite.

## What Phase 1 creates first

Phase 1 scaffolds the monorepo, the web app, the worker app, the database package, core tenancy/identity/CRM packages, auth, entitlements, the billing package with subscription structures (not live gateway checkout), UI, config, and testkit. It does not create empty Phase 2–8 feature modules in the UI.

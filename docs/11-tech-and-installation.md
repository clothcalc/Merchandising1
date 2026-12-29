# 11 — Technology and installation requirements

**Status:** Baseline approved. Sections 1-10 are the original pre-implementation design baseline (PostgreSQL/Redis/S3 planning). The stack actually built and now live is SQLite locally + Cloudflare D1 on Workers (no PostgreSQL, Redis or S3); see section 11 below and [13-cloudflare-deployment.md](13-cloudflare-deployment.md), which take precedence over the baseline.

## 1. Development workstation

Required for local development and testing:

- Windows 10/11, macOS, or a modern Linux distribution. The current workspace is Windows, so Windows setup notes are included.
- Git.
- Node.js 22 LTS (or the current LTS at Phase 1 kickoff) with Corepack.
- pnpm 10.x via Corepack.
- Docker Desktop with WSL2 backend on Windows (recommended) for PostgreSQL, Redis, MinIO, and Mailpit. Native services are acceptable if Docker is unavailable.
- PostgreSQL 16+ with standard features; no extension is required for the core schema.
- Redis 7+ for BullMQ.
- An S3-compatible local bucket via MinIO.
- A modern browser: current Chrome, Edge, Firefox, or Safari for app and Playwright testing.
- VS Code or another TypeScript-aware editor is recommended; Prisma and Tailwind extensions are helpful.
- Playwright browser binaries for E2E tests.

No paid external service is required for Phase 1 local development. Email is captured by Mailpit; file storage is local MinIO; payments are not live in Phase 1.

## 2. Application stack

| Layer | Baseline |
|---|---|
| Language | TypeScript, strict mode |
| Framework | Next.js with the App Router and React Server Components; current stable version pinned at kickoff |
| UI | Current stable React; Tailwind CSS 4; accessible headless primitives; local design tokens |
| Forms and validation | React Hook Form + Zod |
| Tables | TanStack Table |
| Charts | Recharts for standard charts; purpose-built Gantt/floor visuals as needed |
| Server logic | Next.js Server Actions for internal mutations; Route Handlers for webhooks and external REST |
| ORM / DB | Prisma + PostgreSQL |
| Auth | Auth.js with Credentials provider and database sessions; Argon2id hashing; secure HTTP-only cookies |
| Jobs | BullMQ + Redis; separate worker app |
| File storage | AWS SDK v3 S3 client against S3-compatible storage |
| Exports | ExcelJS for XLSX; a PDF renderer (React PDF or controlled Chromium print) for PDF |
| Testing | Vitest, Testing Library, integration tests on a real PostgreSQL database, Playwright |
| Observability | Structured server logs with request IDs; error tracking adapter; slow-query logging |
| Code quality | ESLint, Prettier, TypeScript strict, dependency and secret checks |

## 3. Local services

Suggested Docker Compose services and default host ports:

| Service | Host port | Purpose |
|---|---:|---|
| PostgreSQL | 5432 | Application database with RLS |
| Redis | 6379 | Queue and cache |
| MinIO API / console | 9000 / 9001 | S3-compatible document storage |
| Mailpit SMTP / UI | 1025 / 8025 | Local email capture and viewing |
| Web app | 3000 | Next.js |
| Worker | no public port | BullMQ processes and scheduler |

The compose file is created in Phase 1. Data directories are persisted and not committed. Database and Redis are not exposed to the public internet in production.

## 4. Environment configuration

Typed environment validation (Zod) rejects missing or malformed values at startup. Initial categories:

~~~text
# Application
APP_URL
NODE_ENV
AUTH_SECRET
SESSION_COOKIE_NAME
TZ

# Database
DATABASE_URL                 # application role, RLS enforced
DATABASE_URL_MIGRATE         # migration owner role, local only
DATABASE_URL_PLATFORM        # narrow platform job role (production)

# Redis / jobs
REDIS_URL
WORKER_CONCURRENCY

# Object storage
S3_ENDPOINT
S3_REGION
S3_BUCKET
S3_ACCESS_KEY_ID
S3_SECRET_ACCESS_KEY
S3_FORCE_PATH_STYLE
S3_PUBLIC_BASE_URL           # only if needed; signed URLs preferred

# Email (later phases; Mailpit locally)
EMAIL_PROVIDER
EMAIL_FROM
SMTP_HOST
SMTP_PORT
SMTP_USER
SMTP_PASSWORD
EMAIL_WEBHOOK_SECRET

# Payments (Phase 8)
STRIPE_SECRET_KEY
STRIPE_WEBHOOK_SECRET
PAYPAL_CLIENT_ID
PAYPAL_CLIENT_SECRET
SSLCOMMERZ_STORE_ID
SSLCOMMERZ_STORE_PASSWORD
BKASH_APP_KEY
BKASH_APP_SECRET
NAGAD_MERCHANT_ID
NAGAD_PRIVATE_KEY

# Observability / security
LOG_LEVEL
SENTRY_DSN
RATE_LIMIT_REDIS_PREFIX
~~~

Secrets are never committed. .env.example contains names and safe placeholders only. Real wallet keys and gateway secrets live in the deployment secret store. Different keys are used for development, staging, and production.

## 5. Database roles and migration safety

- **migration role** owns schema objects and runs Prisma migrations.
- **application role** is used by the web app, has no schema ownership and no BYPASSRLS.
- **worker role** is separate from the application role, with least privilege for jobs.
- **platform job role** is a narrowly scoped cross-workspace role used only by explicit platform services. It is never used for tenant requests.
- Backups are scheduled and a restore drill is documented before production.
- Production migrations are reviewed for lock time, backfills, RLS policies, and rollback. Destructive migrations require backup + approval.

## 6. Production baseline (Phase 8 preparation)

- HTTPS everywhere, HSTS, secure cookies, CSP, frame and MIME protections.
- Managed PostgreSQL in a region close to users, with point-in-time recovery and automated backups.
- Managed Redis with authentication and TLS; separate worker service.
- S3-compatible object storage with server-side encryption, lifecycle rules, and restricted bucket policy; downloads through short-lived signed URLs.
- Email provider with authenticated domain (SPF/DKIM/DMARC); inbound email capability checked before promising email-to-order association.
- Payment gateway accounts and sandbox credentials before Phase 8 integration tests. Gateways unavailable for the customer's country are disabled in platform settings, not hidden by hacks.
- Monitoring: health endpoints, uptime checks, error tracking, queue depth, failed jobs, slow queries, disk/backup alerts.
- Incident/runbook sections: payment webhook replay, stuck jobs, failed migration rollback, tenant data export, support grant revocation.

## 7. Deployment shape

~~~text
Internet -> TLS reverse proxy / platform ingress
              |-> web (Next.js)      -> PostgreSQL, Redis, S3, email, payment APIs
              |-> worker (BullMQ)    -> PostgreSQL, Redis, S3, email, payment APIs
~~~

Only the web app exposes HTTP. The worker has outbound access and no public ingress. Web and worker use separate secrets roles where possible. Background jobs run after commit; the queue is not used as the source of truth.

## 8. Local bootstrap (to be created in Phase 1)

~~~text
corepack enable
pnpm install
docker compose up -d
pnpm db:migrate
pnpm db:seed
pnpm dev
pnpm dev:worker
pnpm test
pnpm test:e2e
~~~

The seeded development data creates a test user, a sample company workspace, default role templates, and feature/plan shells with zero or placeholder prices only. It never embeds real pricing or production credentials. Automated tests create their own isolated data.

## 9. Browser and device support

- Desktop: current Chrome, Edge, Firefox, Safari; minimum design width 1366 px; usable at 1280 px.
- Tablet: 768 px+; navigation collapses appropriately; tables provide horizontal/record views.
- Phone: 360 px+; layouts stack; quick follow-up and status views are usable without pinch-zoom.
- Accessible keyboard navigation, focus states, semantic labels, sufficient contrast, and reduced-motion behavior are required.

## 10. What is needed from the project owner before Phase 1

1. Approval of this blueprint and the open decisions.
2. A local machine prepared with Node, pnpm, and Docker (or native Postgres/Redis/MinIO alternatives).
3. No production credentials needed for Phase 1.
4. Before Phase 8: payment gateway merchant/sandbox accounts, email provider/domain, and a production hosting target decision.

## 11. Phase 1 as-built delta

The original sections above remain the approved design baseline. Phase 1 was implemented with the following concrete, verified stack.

| Area | Baseline in this document | Phase 1 as built |
|---|---|---|
| Runtime | Node.js 22 LTS, pnpm 10 | Node.js 24.21.0; npm is used by the documented commands |
| Web | Next.js App Router, Tailwind CSS 4 | Next.js 15.5.29 App Router, React 19.2.8, strict TypeScript 5.9.3, Tailwind CSS 3.4.19 with local tokens |
| Forms | React Hook Form + Zod | React Server Actions with `useActionState` and Zod 3.25.76 |
| ORM / DB | Prisma + PostgreSQL | Prisma 6.19.3 with SQLite locally (`@prisma/adapter-better-sqlite3`) and Cloudflare D1 in production (`@prisma/adapter-d1`); generated client `gmms-prisma-sqlite`, schema `prisma/schema.sqlite.prisma` |
| Auth | Auth.js Credentials + database sessions | Custom database sessions with opaque tokens (SHA-256 hash at rest), WebCrypto PBKDF2-SHA256 (`pbkdf2-sha256$30000$...`, minimum 10 characters) and HTTP-only SameSite=Lax cookies; legacy bcrypt/Argon2id hashes require reset |
| Jobs | BullMQ + Redis worker | No Redis dependency. HTTP job routes (`/api/jobs/mail`, `/api/jobs/notifications`, `/api/jobs/billing`) and a Worker `scheduled()` handler draining mail every 5 minutes |
| File storage | S3-compatible object storage | Document bytes stored in the database (SQLite/D1); 10 MB limit; no external object storage |
| Email | Mailpit locally | Database `mail_outbox`; dev mailbox when `ENABLE_DEV_MAILBOX=true`; Brevo dispatcher in production |
| Exports | ExcelJS/PDF | Hand-rolled CSV/XLSX/PDF writers (no ExcelJS/PDF dependency) for workflow and report exports |
| Tests | Vitest, Testing Library, Playwright | `node:test` integration suites (Phase 1-8, 48 tests) against a dedicated SQLite file (`.local/tmp/gmms-test.db`), compiled by TypeScript and run directly with Node |

### Actual Phase 1 environment variables

`.env.example` is the source of truth. Phase 1 reads:

- `SQLITE_DATABASE_URL` (local SQLite file, e.g. `file:./.local/tmp/gmms-sqlite.db`); Workers uses the D1 binding `DB` instead
- `APP_URL`
- `SESSION_TTL_DAYS`, `INVITATION_TTL_HOURS`, `EMAIL_TOKEN_TTL_HOURS`
- `LOGIN_MAX_FAILURES_EMAIL_IP`, `LOGIN_MAX_FAILURES_EMAIL`, `LOGIN_WINDOW_MINUTES`, `PASSWORD_MIN_LENGTH`
- `ENABLE_DEV_MAILBOX`
- `SEED_PLATFORM_ADMIN_EMAIL`, `SEED_PLATFORM_ADMIN_PASSWORD`, `SEED_DEMO_OWNER_EMAIL`, `SEED_DEMO_OWNER_PASSWORD`

There are no Redis, S3 or live payment/email credentials in Phase 1. `.env` and `.env.test` are ignored; `.env.example` and `.env.test.example` are the templates.

### Actual Phase 1 commands

```powershell
npm install
npm run db:sqlite:generate   # emits node_modules/gmms-prisma-sqlite
npm run db:sqlite:migrate    # applies prisma/sqlite-migrations to the local file
npm run db:seed              # permissions, features, plans, access policies, platform admin
npm run dev
npm test                     # destructive against .env.test SQLite file
npm run typecheck
```

On Windows when Prisma CLI process spawning is blocked by the sandbox, migrations were applied from generated DDL with `psql` and seeds were compiled with `tsc` and run with `node --env-file=.env`. Those are environment workarounds, not alternative project standards. See [phase-1-report.md](phase-1-report.md) sections 5 and 8 for the verified workarounds and limitations.


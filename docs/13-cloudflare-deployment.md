# 13 - Cloudflare Workers deployment (D1)

**Status:** Cloudflare-only D1 port implemented, deployed and verified on 2026-12-29.
**Adapter:** `@opennextjs/cloudflare` 1.21.2 with Wrangler 4.176.0.
**Live URL:** `https://gmms.clothcalc.workers.dev`
**Database:** Cloudflare D1 `gmms` (binding `DB`, database id `5e91e5ac-6dcd-4539-8bf8-bffcd2c37934`, primary region APAC / served from the `SIN` colo).

## 1. What changed for Cloudflare

| Area | Before (PostgreSQL) | Now (D1 / SQLite) |
|---|---|---|
| Database | Supabase PostgreSQL 17 via Cloudflare Hyperdrive | **Cloudflare D1** in production; local SQLite file (`better-sqlite3`) on Node |
| Prisma | `@prisma/client` + `@prisma/adapter-pg` | Generated client package `gmms-prisma-sqlite` with `engineType = "client"`; `@prisma/adapter-d1` on Workers and `@prisma/adapter-better-sqlite3` on Node |
| Schema / migrations | `prisma/schema.prisma`, PostgreSQL migrations | `prisma/schema.sqlite.prisma`, `prisma/sqlite-migrations/0001_init` (99 tables, 221 indexes, 57 enums, `COLLATE NOCASE` on case-insensitive text columns) and `0002_integrity_triggers` (18 triggers) |
| Tenant isolation | PostgreSQL RLS + least-privilege `gmms_app` role | Prisma tenant isolation extension on the dedicated app client + `AsyncLocalStorage` tenant context; SQLite triggers replace append-only and delete-protection grants (see section 1.2) |
| Transactions | Interactive `$transaction` | Node uses real transactions; D1 rejects interactive transactions, so `withTransaction` / `withSystemTransaction` run the callback directly on Workers (see section 4) |
| Password hashing | Argon2id (`@noble/hashes` / `@node-rs/argon2`) | WebCrypto **PBKDF2-SHA256** (`pbkdf2-sha256$30000$<salt>$<hash>`); legacy bcrypt/Argon2id hashes are rejected and those accounts use password reset (or are re-hashed during import) |
| JSON list fields | PostgreSQL `text[]` / `jsonb` | JSON text columns read/written through `parseStringList` / `serializeStringList` |
| Raw SQL | PostgreSQL-specific dashboard `jsonb` statements | Typed Prisma ORM calls only; the raw SQL sites were ported |
| Cached Prisma client | Traced from `src/generated` into the bundle | Emitted to `node_modules/gmms-prisma-sqlite` and externalised in Next (`serverExternalPackages`) so OpenNext resolves the package's `workerd` export to `wasm.js` |
| Worker placement | `placement.mode: smart` (drifted to `remote-DFW` under low traffic, far from D1) | **Targeted placement** `region: "aws:ap-southeast-1"` -> Worker runs in `SIN` next to the D1 primary (verified by the `cf-placement: remote-SIN` response header) |
| Background mail | Cron calling `/api/jobs/mail` through the self service binding | Unchanged: `worker-entry.mjs` drains `mail_outbox` every 5 minutes via D1 now |

### 1.1 Prisma client packaging

- `prisma/schema.sqlite.prisma` sets `engineType = "client"` and generator `output = "../node_modules/gmms-prisma-sqlite"`.
- `next.config.ts` lists `serverExternalPackages: ['gmms-prisma-sqlite']`; OpenNext esbuild resolves the package's `workerd` export to `wasm.js`, and wrangler bundles `query_compiler_bg.wasm`.
- The generated package is not committed. On a clean checkout run `npm run db:sqlite:generate` before typecheck, tests or builds. After changing `prisma/schema.sqlite.prisma`, regenerate it and add a SQLite migration under `prisma/sqlite-migrations/`.

### 1.2 Integrity triggers (replacing RLS and grants)

- Append-only tables reject `UPDATE` and `DELETE` with `Table <t> is append-only; corrections must create a new record.`
- Delete-protected tables reject `DELETE` with `Table <t> is delete-protected; records cannot be deleted.`
- Child/link tables stay deletable as before.
- Trigger names: `<table>_append_only_update`, `<table>_append_only_delete`, `<table>_delete_protected`.
- Prisma surfaces the trigger as `P2003`; the trigger message is in `error.meta.driverAdapterError.cause.originalMessage` (raw `$executeRawUnsafe` shows it directly).
- The tenant extension injects/validates `workspaceId` for all 83 tenant models and leaves the 16 global models unscoped; raw SQL is not allowed to bypass tenant scoping except through the explicit `runWithoutTenant` platform escape hatch.

### 1.3 Password hashing

- `src/lib/passwords.ts` uses WebCrypto PBKDF2-SHA256 with 30,000 iterations (tuned for the Workers CPU budget), stored as `pbkdf2-sha256$30000$<hex salt>$<hex hash>`.
- Pre-port bcrypt (`$2a$...`) and Argon2id hashes are no longer accepted at login; affected users reset their password once. Known accounts (`shaharia63@gmail.com`, the platform admin) were re-hashed during import.
- Do not change the algorithm or iteration count without a security/CPU review.

## 2. Files

| File | Purpose |
|---|---|
| `prisma/schema.sqlite.prisma` | SQLite/D1 Prisma schema (99 models, 57 enums), generator output `node_modules/gmms-prisma-sqlite` |
| `prisma/sqlite-migrations/0001_init/migration.sql` | Baseline schema DDL |
| `prisma/sqlite-migrations/0002_integrity_triggers/migration.sql` | 18 append-only / delete-protection triggers |
| `scripts/sqlite-migrate.mjs` | Local SQLite migrator (same migration folders as D1) |
| `scripts/gen-tenant-models.mjs` / `src/lib/db/tenant-models.ts` | Generated list of tenant vs global models |
| `scripts/pg-to-sqlite-import.ts` | PostgreSQL -> local SQLite staging importer (scalar lists to JSON, Decimal/BigInt/DateTime, rehash, counts, FK check) |
| `scripts/sqlite-to-d1-sql.cjs` | Exports staging rows as a data-only SQL file for `wrangler d1 execute` |
| `src/lib/db/tenant-extension.ts`, `tenant-guard.ts`, `tenant-context.ts`, `json-fields.ts` | Tenant isolation extension, guard errors, AsyncLocalStorage context, JSON list codecs |
| `src/lib/prisma-sqlite.ts` | D1 / better-sqlite3 client factories (per-request clients on Workers) |
| `src/lib/prisma.ts` | `getSystemPrisma`, `getAppPrisma`, `withTenant`, `withTransaction`, `withSystemTransaction`, `runWithoutTenant` |
| `wrangler.jsonc` | Worker `gmms`, `nodejs_compat`, `global_fetch_strictly_public`, `ASSETS`, `DB` D1 binding + migrations dir, self-reference binding, targeted placement, cron `*/5 * * * *`, observability, `keep_vars`, runtime vars |
| `open-next.config.ts` | `defineCloudflareConfig({})` (no incremental cache) |
| `worker-entry.mjs` | Wraps `.open-next/worker.js` and adds the `scheduled` handler that calls `/api/jobs/mail` via the self service binding |
| `scripts/cf-build.mjs` | Sanitised OpenNext build (temporarily moves local `.env*` aside, sets only the `APP_URL` placeholder) |
| `.dev.vars.example` | Local preview template (`NEXTJS_ENV`, `APP_URL`, `ENABLE_DEV_MAILBOX`) |

### Runtime secrets and variables

Worker **secrets** (set with `wrangler secret put`, never committed):

| Secret | Notes |
|---|---|
| `APP_URL` | `https://gmms.clothcalc.workers.dev` - absolute URL for verification/reset/invitation links |
| `BREVO_API_KEY` | Brevo transactional email (free tier); sandbox sender is `GMMS <shaharia63@gmail.com>`, authorized-IP restriction is OFF |
| `CRON_SECRET` | At least 16 characters; authenticates the `/api/jobs/*` routes called by the cron handler |

Optional secrets for later integrations: `INBOUND_EMAIL_SECRET`, payment gateway credentials, `WHATSAPP_WEBHOOK_URL`/`WHATSAPP_WEBHOOK_TOKEN` (all inert until set).

The Worker no longer needs any database secret: the D1 binding grants access. The stale `DATABASE_URL` and `DIRECT_URL` secrets were deleted on 2026-12-29.

Non-secret defaults live in `wrangler.jsonc` `vars`: `SESSION_TTL_DAYS`, `INVITATION_TTL_HOURS`, `EMAIL_TOKEN_TTL_HOURS`, login throttle thresholds, `PASSWORD_MIN_LENGTH=10`, `ENABLE_DEV_MAILBOX=false`, `MAIL_PROVIDER=brevo`, `MAIL_FROM`. Never enable `ENABLE_DEV_MAILBOX` on a public deployment.

Node-side environment (`.env`, gitignored): `SQLITE_DATABASE_URL="file:./.local/tmp/gmms-sqlite.db"`, `APP_URL`, lifecycle/security vars, and `SEED_PLATFORM_ADMIN_EMAIL` / `SEED_PLATFORM_ADMIN_PASSWORD`. `.env.test` points at `file:./.local/tmp/gmms-test.db` and is truncated by every test run - never point it at development or production data.

## 3. Local development and preview

### 3.1 Node.js (dev server, seeds, tests)

```powershell
npm install
npm run db:sqlite:generate          # emits node_modules/gmms-prisma-sqlite
Copy-Item .env.example .env         # SQLITE_DATABASE_URL, APP_URL, seed admin values
npm run db:sqlite:migrate           # applies 0001_init + 0002_integrity_triggers
npm run db:seed                     # catalogue + platform admin (reads .env through the seed config)
npm run dev                         # http://localhost:3000
```

The integration suite (48 tests across 8 phase suites) runs against a dedicated SQLite file:

```powershell
Copy-Item .env.test.example .env.test
npm run db:sqlite:test              # resets .local/tmp/gmms-test.db with both migrations
npm test                            # compiles tests + runs 8 suites (~3 min)
npm run typecheck
```

`npm test` truncates and re-seeds the file named by `.env.test` before each test. The SQLite assertions cover the tenant extension (`MissingTenantScopeError` code `MISSING_TENANT_SCOPE`), trigger-enforced append-only/delete protection, and tenant-scoped typed counts.

### 3.2 Local Workers runtime (`workerd`) + local D1

1. Apply migrations to local D1: `npx wrangler d1 migrations apply gmms --local`.
2. Populate local D1 with data. Build a local SQLite staging file (either with `scripts/pg-to-sqlite-import.ts` from a local PostgreSQL copy, or by migrating/seeding `.local/tmp/gmms-sqlite.db`), then export and load it:
   ```powershell
   node scripts/sqlite-to-d1-sql.cjs .local/tmp/gmms-sqlite.db .local/tmp/d1-local-data.sql
   npx wrangler d1 execute gmms --local --file .local/tmp/d1-local-data.sql
   ```
3. ```powershell
   Copy-Item .dev.vars.example .dev.vars
   npm run preview
   ```
   `npm run preview` runs the sanitised OpenNext build and serves the Worker at `http://127.0.0.1:8787`.

On Windows, set `$env:TEMP` and `$env:TMP` to a writable folder inside the workspace (for example `.local\tmp`) before running wrangler/OpenNext commands to avoid `EXDEV` cross-device rename and miniflare email-store directory errors.

## 4. Deploying to Cloudflare Workers

### 4.1 D1 migrations

The D1 database already exists (id in `wrangler.jsonc`). To create a fresh one:

```powershell
npx wrangler d1 create gmms     # copy database_id into wrangler.jsonc
npx wrangler d1 migrations apply gmms --remote
```

`wrangler.jsonc` points `migrations_dir` at `prisma/sqlite-migrations` with `migrations_pattern: "prisma/sqlite-migrations/*/migration.sql"`. Applying the two migrations on a fresh remote database executes 321 commands and creates 99 application tables plus 18 triggers. Verify:

```powershell
npx wrangler d1 execute gmms --remote --command "SELECT (SELECT count(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%') AS tables, (SELECT count(*) FROM sqlite_master WHERE type='trigger') AS triggers;"
npx wrangler d1 execute gmms --remote --command "PRAGMA foreign_key_check;"
```

### 4.2 Importing existing data from PostgreSQL

The importer reads a PostgreSQL source (for example the previous Supabase `gmms` database) into a local SQLite staging file, and the exporter turns that file into data-only SQL for D1.

```powershell
# 1. Empty staging schema with both SQLite migrations
node scripts/sqlite-migrate.mjs --target file:./.local/tmp/gmms-staging.db --reset

# 2. Copy every table (add --rehash for each known account so old bcrypt/Argon2id
#    hashes are replaced with PBKDF2; accounts not listed must use password reset)
npx tsx --tsconfig tsconfig.json scripts/pg-to-sqlite-import.ts `
  --source "<postgresql connection string>" `
  --target "file:./.local/tmp/gmms-staging.db" `
  --rehash "shaharia63@gmail.com=<password>" `
  --rehash "admin@gmms.clothcalc.workers.dev=<password>"

# 3. Data-only SQL, parents before children, migration bookkeeping skipped
node scripts/sqlite-to-d1-sql.cjs .local/tmp/gmms-staging.db .local/tmp/d1-data.sql

# 4. Apply to remote D1 (runs in a single uploaded SQL batch)
npx wrangler d1 execute gmms --remote --file .local/tmp/d1-data.sql
```

The importer verifies row counts, checks foreign keys, and converts scalar lists, Decimals and dates. The SQL file starts with `PRAGMA foreign_keys = ON;` and renders every column explicitly (`NULL`, numbers, text, blobs). It is not idempotent - load it into a freshly migrated database (or clear the tables first).

Verify after import:

```powershell
npx wrangler d1 execute gmms --remote --command "SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM workspaces) AS workspaces, (SELECT count(*) FROM workspace_memberships) AS memberships, (SELECT count(*) FROM sqlite_master WHERE type='trigger') AS triggers;"
npx wrangler d1 execute gmms --remote --command "SELECT email, substr(password_hash, 1, 22) AS hash_prefix FROM users ORDER BY email;"
npx wrangler d1 execute gmms --remote --command "PRAGMA foreign_key_check;"
```

### 4.3 Secrets and deployment

```powershell
npx wrangler secret put APP_URL
npx wrangler secret put BREVO_API_KEY
npx wrangler secret put CRON_SECRET
npm run db:sqlite:generate
npm run deploy
```

`npm run deploy` runs `scripts/cf-build.mjs` (Next.js + OpenNext build with local `.env*` files hidden) followed by `opennextjs-cloudflare deploy`. `keep_vars: true` preserves runtime vars across deploys. The bundle is about 14.0 MB upload / 3.0 MB gzip; startup was ~170 ms in the last deployment log.

For Workers Builds (GitHub), use `npm run db:sqlite:generate && npm run cf:build` as the build command and `npx opennextjs-cloudflare deploy` as the deploy command, keep D1 migrations as a manual/release step, and configure the three secrets in the dashboard. Do not commit `.env` files.

### 4.4 Placement and latency

- D1 `gmms` is in the APAC region and its queries are served from the `SIN` colo.
- With `placement.mode: smart` the Worker had been placed at `remote-DFW` (Dallas) because of earlier low/one-region traffic. Every D1 statement then paid a trans-Pacific round trip and pages took 3-5 s.
- `wrangler.jsonc` now uses an explicit placement hint:
  ```jsonc
  "placement": {
    "mode": "targeted",
    "region": "aws:ap-southeast-1"
  }
  ```
  which runs the Worker in Singapore next to D1. Verify with `curl -sI https://gmms.clothcalc.workers.dev/login` and check for `Cf-Placement: remote-SIN`.
- After this change, warm page loads from Dhaka (including the placement hop) are roughly 0.3-1.3 s: dashboard ~0.7-1.3 s (heaviest: ~132 KB HTML plus ~40 queries), roles/tna/catalog/workspaces/reports ~0.35-0.8 s, login ~0.75 s. Server-side `wallTime` is ~0.2-1.6 s with `cpuTime` ~0.1-1.0 s depending on the page; the login POST alone is ~0.3-0.4 s server time.
- `wrangler d1 insights gmms` reports SQL execution time only (fractions of a millisecond per statement); it does not include Worker-to-D1 networking. Use `wrangler tail --format json` for `wallTime`/`cpuTime` and the `cf-placement` header for execution location.
- If dashboard latency needs to drop further, the next step is reducing/batching the dashboard and access/entitlement queries (for example D1 batch transactions / nested relation selects); there is no placement issue left to fix.

### 4.5 Current deployment (2026-12-29)

| Item | Value |
|---|---|
| Live URL | `https://gmms.clothcalc.workers.dev` |
| Cloudflare Worker | `gmms` (account `36f9124787dc53619e3b9a2e0fc42130`) |
| D1 | `gmms`, id `5e91e5ac-6dcd-4539-8bf8-bffcd2c37934`, region APAC, served from `SIN` |
| Placement | targeted `aws:ap-southeast-1` (`remote-SIN`) |
| Migrations | `0001_init` + `0002_integrity_triggers` (321 commands); 99 tables, 18 triggers |
| Imported data | 1,422 rows across 31 non-empty tables from the previous Supabase database; users 3, workspaces 2, memberships 2, tna_template_lines 406, role_permissions 318, audit_logs 71; 0 FK violations |
| Secrets | `APP_URL`, `BREVO_API_KEY`, `CRON_SECRET` (no database secrets) |
| Cron | `*/5 * * * *` -> `/api/jobs/mail` via `WORKER_SELF_REFERENCE` |
| Status | Live and serving on D1; previous Supabase project left untouched as an archive/rollback copy and no longer referenced by the Worker |

## 5. Verified checks (2026-12-29)

| Check | Result |
|---|---|
| `npm test` (SQLite integration suite) | 48/48 passed (Phase 1: 7, Phase 2: 5, Phase 3: 7, Phase 4: 6, Phase 5: 5, Phase 6: 6, Phase 7: 7, Phase 8: 5), 0 failed |
| `npx tsc --noEmit` | 0 errors |
| `npm run cf:build` | Next.js build + OpenNext build complete; `gmms-prisma-sqlite` WASM externalised as intended |
| `npm run deploy` | Deployed successfully; bundle 13,992.89 KiB upload / 3,025.51 KiB gzip; worker startup 170 ms; `DB` D1 binding present |
| Remote D1 migrations + import | Two migrations applied; 1,422 data rows loaded; 18 triggers present; `PRAGMA foreign_key_check` returns 0 rows; `shaharia63@gmail.com` and platform admin use `pbkdf2-sha256$30000$...` hashes |
| Local `workerd` preview + local D1 | Login, dashboard, buyer creation through the Server Action form (303 to the new buyer), buyer list/detail, and cross-workspace buyer access (no data leak) all passed; validation messages name the field |
| Live smoke - auth and pages | Login (`shaharia63@gmail.com`) 200 with session cookie; dashboard, workspaces, catalog, T&NA, templates, roles, billing, reports and risk all 200; response headers show `Cf-Placement: remote-SIN`; `wrangler tail` shows no exceptions for these requests |
| Live smoke - validation and platform | Invalid login returns a `VALIDATION_ERROR` naming `password`; platform-admin login succeeds, `/platform/analytics` returns 200; `POST /api/jobs/mail` returns 200 with provider `brevo`, picked 0 (no pending mail) |
| Write-path scope | Buyer creation and tenant-isolation checks were exercised on the local Workers runtime + local D1 (not on production data) to avoid polluting the live workspace |

## 6. Notes and limits

- **D1 transactions:** D1 does not support interactive `$transaction(callback)`. `withTransaction` / `withSystemTransaction` in `src/lib/prisma.ts` use real Prisma transactions on Node and call the callback directly on Workers. Do not add new bare `$transaction(callback)` calls to app code; if a future operation needs atomic multi-statement writes on D1, use a single statement, a D1 batch/array `$transaction([...])` where supported, or a compensating workflow.
- **D1 limits:** free plan limits are 500 MB per database, 10 databases, 100 columns per table; this database is ~2.4 MB and the widest table is 38 columns, so it fits comfortably. D1 read replication is disabled.
- **D1 compatibility:** `COLLATE NOCASE` on selected text columns preserves the previous case-insensitive equality/unique behavior. `mode: 'insensitive'` was removed (SQLite ignores it). Scalar-list fields are JSON strings parsed at the mapper boundary.
- **Workers CPU:** password hashing is deliberately tuned to the Workers CPU budget and the page render CPU is partly spent in Prisma's WASM query engine and React SSR. The account handles the observed CPU times; keep an eye on `cpuTime` from `wrangler tail` if routes grow heavier.
- **No paid services:** Brevo free tier is used for email; payments remain sandbox-only; no paid plan was added.
- **Cleanup items:** the probe account `t1798098574565@example.org` and its timing-probe workspace came from earlier benchmarking and are still present in the imported data; remove them if a clean production dataset is wanted.

## 7. Resetting a forgotten password

`scripts/reset-admin-password.mjs` resets any existing account password using the app's PBKDF2-HMAC-SHA256 format (`pbkdf2-sha256$30000$<salt>$<hash>`). It revokes the account's active sessions and clears its failed-login attempts so the new password works immediately.

```powershell
# Live Cloudflare D1 database "gmms" (generates and prints a temporary password):
npm run admin:reset-password -- --remote --email admin@gmms.clothcalc.workers.dev

# Supply your own password instead:
npm run admin:reset-password -- --remote --email admin@gmms.clothcalc.workers.dev --password "YourNewPassword123"

# Local development SQLite database:
npm run admin:reset-password -- --db .local/tmp/gmms-sqlite.db --email admin@gmms.local
```

- `--remote` targets the live D1 database through Wrangler; `--db <file>` targets a local SQLite file.
- `--email` defaults to `admin@gmms.clothcalc.workers.dev`.
- Without `--password`, a strong 25-character temporary password is generated and printed once; store it safely and change it after signing in under **Account** in the app.
- Passwords must be 10–200 characters (the same rule the sign-up form validates).

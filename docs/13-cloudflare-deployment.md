# 13 — Cloudflare Workers deployment

**Status:** Implemented and verified in the local Workers runtime (`workerd`) on 2026-12-21.
**Adapter:** [`@opennextjs/cloudflare`](https://opennext.js.org/cloudflare) 1.21.2 with Wrangler 4.176.0.
**A live Cloudflare deployment additionally needs a Cloudflare-reachable PostgreSQL database and the two database secrets (see §4).**

## 1. What changed for Cloudflare

| Area | Before | Now |
|---|---|---|
| Next.js | 15.5.29 | **15.5.31** (minimum required by `@opennextjs/cloudflare` 1.21.x) |
| Node.js | 24.21 documented | **24** pinned with `.node-version` and `engines.node >= 20.9` |
| Prisma | Native query engine binary | **`@prisma/adapter-pg` + `pg`** on Node and Workers |
| Prisma clients | Module-level singletons | **Per-request clients on Workers** (see §2) |
| Database connections on Workers | Direct TCP to PostgreSQL | **Cloudflare Hyperdrive** (two bindings: system owner role + least-privilege `gmms_app` role) |
| Password hashing | `@node-rs/argon2` native addon | **`@noble/hashes` Argon2id (pure JavaScript)**; PHC hashes stay compatible |
| Next config | `workerThreads` experiment | Removed; OpenNext dev hook only in development |
| Worker config | none | `wrangler.jsonc`, `open-next.config.ts`, `public/_headers`, `scripts/cf-build.mjs` |

### Why these changes were required

- **Workers has no native addons.** `@node-rs/argon2` is a Rust/N-API binary and cannot run in `workerd`. `hash-wasm` was evaluated first but its embedded WebAssembly is compiled dynamically, which Workers disallows (`CompileError: Wasm code generation disallowed by embedder`). `@noble/hashes/argon2.js` is pure JavaScript, passes the same Argon2id parameters, and verifies existing `@node-rs/argon2` PHC hashes (covered by the integration test).
- **Workers cannot use Prisma's Rust query engine.** The Prisma client runs through the `pg` driver adapter instead. The generated client stays at the default `prisma-client-js` location so OpenNext can patch it for the Workers runtime.
- **Workers cannot reuse TCP sockets across requests.** `src/lib/prisma.ts` detects the Workers runtime (`navigator.userAgent === 'Cloudflare-Workers'`) and creates a small pair of Prisma clients per request, stored in a `WeakMap` keyed by the request-scoped context returned by `getCloudflareContext()` (OpenNext's `AsyncLocalStorage` store). All queries inside one request reuse the same connection pool; nothing survives to the next request. Node.js development, tests and scripts keep shared module-level clients.
- **`next build` must not start Miniflare.** `initOpenNextCloudflareForDev()` is only called when `NODE_ENV === 'development'`.
- **Workers cannot validate Supabase's pooler certificate.** The Supabase pooler chain ends in Supabase's own CA, which `workerd` rejects (`UnknownIssuer`), while direct pooler connections over plaintext are not acceptable. Two **Cloudflare Hyperdrive** configurations therefore sit in front of the Supabase direct endpoint: `HYPERDRIVE_SYSTEM` (owner role `gmms_owner`, used by the trusted system client) and `HYPERDRIVE_APP` (least-privilege `gmms_app`, used by the RLS tenant client). `src/lib/prisma.ts` reads those bindings through `getCloudflareContext().env` by default (`DATABASE_DRIVER=hyperdrive` in `wrangler.jsonc`); `.dev.vars` sets `DATABASE_DRIVER=direct` so local `workerd` preview uses local PostgreSQL URLs instead. Hyperdrive pools the upstream connections, so creating a Prisma client per request is cheap.

### CPU and plan note

Argon2id (19 MiB, t=2, p=1) takes roughly **0.5–1.0 s of CPU** in pure JavaScript on Workers (login, registration, password change, invitation acceptance), and Next.js rendering/Prisma adds more CPU. Cloudflare's Free plan allows only **10 ms CPU per request**; even trivial routes intermittently fail with **error 1102 "Worker exceeded CPU time limit"** on that plan. The **Workers Paid plan** (30 s default CPU limit, about $5/month) is required for a usable deployment. Do not lower Argon2 parameters just to fit the Free plan without a security review.

## 2. Files

| File | Purpose |
|---|---|
| `wrangler.jsonc` | Worker `gmms`, `.open-next/worker.js`, `nodejs_compat`, `global_fetch_strictly_public`, `ASSETS` binding, self-reference service binding, `HYPERDRIVE_SYSTEM` and `HYPERDRIVE_APP` Hyperdrive bindings with local emulation strings, `workers_dev: true`, observability, `keep_vars: true`, non-secret runtime vars (including `DATABASE_DRIVER=hyperdrive`) |
| `open-next.config.ts` | `defineCloudflareConfig({})` — no incremental cache; all pages are dynamic |
| `public/_headers` | Long-lived immutable caching for `/_next/static/*` |
| `.node-version` | Node 24 for local tooling and Workers Builds |
| `.dev.vars.example` | Template for local `npm run preview` runtime variables (copy to `.dev.vars`, gitignored) |
| `scripts/cf-build.mjs` | Runs the OpenNext build while temporarily moving local `.env*` files aside so they are never inlined in the worker bundle; restores them afterwards |
| `src/lib/crypto.ts` | Argon2id hash/verify with PHC encoding and parameter bounds |
| `src/lib/prisma.ts` | `getSystemPrisma()` / `getAppPrisma()`, `withTenant()`, per-request Workers clients, Hyperdrive bindings with direct-URL fallback |

### Environment variables

Required at runtime (set as Worker **secrets**, never committed):

| Variable | Example | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql://gmms_app.<project-ref>:<password>@<pooler-host>:5432/<db>?sslmode=require&schema=public` | Least-privilege `gmms_app` role, subject to RLS. Used on Node.js and as a fallback when Hyperdrive is not bound. |
| `DIRECT_URL` | `postgresql://<owner>.<project-ref>:<password>@<pooler-host>:5432/<db>?sslmode=require&schema=public` | Migration/owner role used by trusted system flows (auth, sessions, mail) and as fallback. |
| `APP_URL` | `https://gmms.clothcalc.workers.dev` | Absolute URL used in verification/reset/invitation links |

The two Hyperdrive bindings (`HYPERDRIVE_SYSTEM` and `HYPERDRIVE_APP`) carry their own origin credentials in Cloudflare; the Worker does not need the pooler URLs or database passwords to reach the database when `DATABASE_DRIVER=hyperdrive`.

Non-secret defaults are declared in `wrangler.jsonc` `vars` (`SESSION_TTL_DAYS`, `INVITATION_TTL_HOURS`, `EMAIL_TOKEN_TTL_HOURS`, login-throttle thresholds, `PASSWORD_MIN_LENGTH`, `ENABLE_DEV_MAILBOX=false`). Never enable `ENABLE_DEV_MAILBOX` on a public deployment: the mailbox shows verification, reset and invitation tokens.

## 3. Local Workers preview

1. Start the local PostgreSQL 17 instance (port 55432) and apply migrations/seed as described in the README.
2. Copy `.dev.vars.example` to `.dev.vars` and adjust credentials if needed. The example points at the local `gmms` database and enables the local mailbox.
3. Run:

   ```powershell
   npm run preview
   ```

   `npm run preview` runs `scripts/cf-build.mjs` (sanitised OpenNext build) and starts the Worker in `workerd` via Wrangler on `http://127.0.0.1:8787`.

4. Optional checks: `npm run typecheck`, `npm test`, `npm run cf:build`, `npx wrangler deploy --dry-run`.

> OpenNext prints a warning that Windows is not fully supported and recommends WSL/Linux. The build and preview were verified on Windows with Node 24 by pointing `TEMP`/`TMP` at a writable workspace temp directory; Linux/macOS/CI are recommended for day-to-day builds.

## 4. Deploying to Cloudflare Workers

### 4.1 Database preparation

GMMS needs a PostgreSQL 17 database reachable from Cloudflare Workers. The database must contain two roles before migrations run:

- an **owner/migration role** (table owner; used for `DIRECT_URL`), and
- `gmms_app` — `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS` (used for `DATABASE_URL`).

Run migrations and the catalogue seed from a machine that can reach the database, with `DATABASE_URL` and `DIRECT_URL` pointing at the cloud database (`.env` is not used for this on the Worker):

```powershell
$env:DATABASE_URL = 'postgresql://gmms_app:<password>@<host>:5432/<db>?sslmode=require'
$env:DIRECT_URL   = 'postgresql://<owner>:<password>@<host>:5432/<db>?sslmode=require'
npx prisma migrate deploy
npm run db:seed
```

The seed creates 163 permissions, 20 features, 10 role templates, 6 UAT plans (zero-USD fixtures), 7 access policies and the platform admin from `SEED_PLATFORM_ADMIN_EMAIL` / `SEED_PLATFORM_ADMIN_PASSWORD`. Replace the zero-USD fixtures before commercial use.

**Cloudflare Hyperdrive** is required in practice for Workers: direct TLS connections from `workerd` to Supabase fail because Supabase's self-signed CA is not trusted by the Workers runtime. Create two Hyperdrive configurations against the Supabase **direct** endpoint (`db.<project-ref>.supabase.co:5432`): one with the owner role and one with `gmms_app`, then bind them in `wrangler.jsonc` as `HYPERDRIVE_SYSTEM` and `HYPERDRIVE_APP` (including `localConnectionString` values for local emulation):

```powershell
npx wrangler hyperdrive create gmms-hyperdrive --connection-string="postgres://gmms_owner:<password>@db.<project-ref>.supabase.co:5432/<db>?sslmode=require"
npx wrangler hyperdrive create gmms-hyperdrive-app --connection-string="postgres://gmms_app:<password>@db.<project-ref>.supabase.co:5432/<db>?sslmode=require"
```

The Worker still requires both database roles. `DATABASE_URL` / `DIRECT_URL` remain as Node.js/fallback URLs and are still used by `prisma migrate deploy` and `db:seed` through the Supabase session pooler (`aws-<index>-<region>.pooler.supabase.com:5432` with usernames `<role>.<project-ref>`).

### 4.2 Worker secrets and deploy

```powershell
npx wrangler secret put DATABASE_URL
npx wrangler secret put DIRECT_URL
npx wrangler secret put APP_URL
npm run deploy
```

- `npm run deploy` runs the sanitised OpenNext build and `opennextjs-cloudflare deploy`.
- `wrangler.jsonc` sets `keep_vars: true` so dashboard/CLI variables are not removed by later deployments.
- The worker name is `gmms`; on the maintained account (`clothcalc`) the URL is `https://gmms.clothcalc.workers.dev`. A custom domain can be attached in the Cloudflare dashboard.
- **Workers Builds (GitHub)** is the recommended CI path: connect the repository, set the build command to `npm run cf:build` (or `npx opennextjs-cloudflare build` — the repository has no `.env` files) and the deploy command to `npx opennextjs-cloudflare deploy`, then add the runtime variables/secrets in the Workers dashboard. Do not commit `.env` files.

### 4.3 Notes and limits

- Prisma opens up to 5 pooled connections per client per request (one system client, one tenant client); Hyperdrive pools the upstream connections.
- **Workers Paid plan is required.** On the Free plan's 10 ms CPU limit the Worker fails with error 1102 / HTTP 503 on normal pages and cannot run Argon2id hashing. Upgrade at Cloudflare Dashboard → Workers & Pages → Plans.
- Cloudflare Workers cannot reach private/loopback addresses. `localhost` database URLs only work in local preview.
- Direct Supabase connections are IPv6-only. Hyperdrive reaches the direct IPv6 endpoint; local tooling uses the shared IPv4 session pooler.
- The GMMS deployment uses a dedicated Supabase project `gmms` in the `shaharia63's Org` organisation (`pjjowzxqlzwftjngjmvz`), project ref `yaklmsdsveaxucrhnyoi` (region `ap-northeast-2`), with an isolated database `gmms` and dedicated roles. PUBLIC connect and public-schema privileges were revoked; the Supabase Data API does not expose this database.
- Bundle size from the dry-run: ~9.5 MB upload / ~2.3 MB gzip (includes Next.js server, Prisma client and the pure-JS Argon2id code).
- No email provider or payment gateway is part of Phase 1; the outbox and billing skeletons behave the same on Workers.

### 4.4 Current deployment (2026-12-21)

| Item | Value |
|---|---|
| Live URL | `https://gmms.clothcalc.workers.dev` |
| Cloudflare Worker | `gmms` (account `36f9124787dc53619e3b9a2e0fc42130`, workers.dev subdomain `clothcalc`) |
| Hyperdrive | `HYPERDRIVE_SYSTEM` = `2230b8f873134896b977f4f1551dce5f` (owner), `HYPERDRIVE_APP` = `013f7fb6a57e47189d54c2a46a7cfe4a` (`gmms_app`) |
| Supabase project | `yaklmsdsveaxucrhnyoi` (`gmms`, org `shaharia63's Org` / `pjjowzxqlzwftjngjmvz`, region `ap-northeast-2`), database `gmms` |
| Pooler (local tooling) | `aws-1-ap-northeast-2.pooler.supabase.com:5432` (direct host for Hyperdrive: `db.yaklmsdsveaxucrhnyoi.supabase.co:5432`) |
| Database roles | `gmms_owner` (owner/system), `gmms_app` (RLS tenant role, `NOBYPASSRLS`) |
| Migrations / seed | Both Phase 1 migrations applied; 40 tables (39 models + `_prisma_migrations`), RLS on 27 tenant tables, 163 permissions, 20 features, 6 plans, 7 access policies seeded; one platform admin (`admin@gmms.clothcalc.workers.dev`) |
| Secrets | `DATABASE_URL`, `DIRECT_URL`, `APP_URL` stored as Worker secrets; role passwords and the platform-admin password are kept locally in `.local/gmms-cloud-notes.json` (gitignored) |
| Status | Code deployed against the dedicated Supabase project; Hyperdrive origins point to `db.yaklmsdsveaxucrhnyoi.supabase.co` with the new role credentials. On Cloudflare the Worker is on the **Workers Free plan**, so live requests intermittently fail with CPU error 1102/503 (`outcome=exceededCpu`, 10 ms CPU limit) until the account is upgraded to Workers Paid. Smoke-test accounts and test workspaces were removed; the database currently contains only the seeded catalogue and platform admin. |

## 5. What was verified

| Check | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `npm test` (real PostgreSQL, integration suite incl. legacy Argon2id hash verification) | 7/7 tests passed |
| `npm run build` (Next.js production build, no `workerThreads` flag) | Passed; all application routes compiled |
| `npm run cf:build` | OpenNext build complete; `next-env.mjs` contains no local env values |
| `npx wrangler deploy --dry-run` | Bundle accepted (9.5 MB / 2.27 MB gzip) |
| Worker preview (`workerd`, local PostgreSQL) — signed-in GET smoke | 34 checks across public pages, workspace pages, account, CRM, communications, team, roles, departments, billing, settings, audit and all three CSV export routes; 0 failures with `.dev.vars` local mailbox enabled (`/dev/mailbox` returns 404 when `ENABLE_DEV_MAILBOX=false`) |
| Worker preview — interactive Server Action flow | Login (Argon2id verify + session cookie), dashboard, create buyer via the form Server Action, buyer detail shows the new record |
| Supabase cloud database from Node with Prisma adapter | Registration, email verification, login, migrations and seed all succeeded through the session pooler |
| Live Worker (Hyperdrive) end-to-end | On the dedicated Supabase project: registration (Server Action, Argon2id), outbox verification token, email verification, session cookie, dashboard, account, team pages and buyer creation succeeded. Buyer detail, CRM/audit exports and other requests returned Cloudflare 1102/503 (`outcome=exceededCpu`, 10 ms CPU limit) — Workers Paid required. Smoke-test accounts/workspaces were removed after verification. |

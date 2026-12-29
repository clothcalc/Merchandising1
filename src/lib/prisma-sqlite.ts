// Prisma clients for the SQLite/D1 backend.
//
// This replaces the Hyperdrive + pg adapter setup in src/lib/prisma.ts. The same
// two-client split is kept:
//
//   system client - trusted: auth, sessions, tokens, mail, platform tables.
//                   Not tenant-scoped, because it is what establishes identity
//                   and workspace membership in the first place.
//   app client    - business data only. Extended with tenantIsolationExtension,
//                   so every query is confined to the active workspace, which is
//                   the job row level security used to do on PostgreSQL.
//
// On Cloudflare Workers the app client talks to the D1 binding; on Node (tests,
// scripts, `next dev`) it opens the SQLite file named by SQLITE_DATABASE_URL.

import { PrismaClient } from 'gmms-prisma-sqlite';
import { PrismaBetterSQLite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaD1 } from '@prisma/adapter-d1';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { env } from './env';
import { tenantIsolationExtension } from './db/tenant-extension';

/** The app client is the generated client plus the tenant isolation extension. */
export type AppPrisma = ReturnType<typeof createAppClient>;

type Clients = {
  systemPrisma: PrismaClient;
  appPrisma: AppPrisma;
};

export type D1Binding = {
  prepare: (query: string) => unknown;
  batch: (statements: unknown[]) => Promise<unknown>;
  exec: (query: string) => Promise<unknown>;
};

const isWorkersRuntime = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';

const baseOptions = {
  log: (process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']) as ('warn' | 'error')[]
};

/** Reads the D1 binding from the Workers request context, if there is one. */
function getD1Binding(): D1Binding | undefined {
  try {
    const cfEnv = getCloudflareContext().env as unknown as { DB?: D1Binding };
    return cfEnv.DB;
  } catch {
    return undefined;
  }
}

/** Resolves the local SQLite file used on Node, normalising a file: URL. */
function getSqliteUrl(): string {
  const raw = env.SQLITE_DATABASE_URL ?? 'file:./.local/tmp/gmms-sqlite.db';
  return raw.startsWith('file:') ? raw : `file:${raw}`;
}

function createSystemClient(): PrismaClient {
  if (isWorkersRuntime) {
    const binding = getD1Binding();
    if (!binding) throw new Error('D1 binding "DB" is missing from the Cloudflare environment.');
    return new PrismaClient({ ...baseOptions, adapter: new PrismaD1(binding as never) });
  }
  return new PrismaClient({
    ...baseOptions,
    adapter: new PrismaBetterSQLite3({ url: getSqliteUrl() })
  });
}

function createAppClient() {
  const base = createSystemClient();
  return base.$extends(tenantIsolationExtension);
}

function createClients(): Clients {
  const systemPrisma = createSystemClient();
  // A separate client instance so the tenant extension cannot leak onto system
  // queries (the extension is attached per client, not globally).
  let appPrisma: AppPrisma;
  if (isWorkersRuntime) {
    const binding = getD1Binding();
    if (!binding) throw new Error('D1 binding "DB" is missing from the Cloudflare environment.');
    appPrisma = new PrismaClient({ ...baseOptions, adapter: new PrismaD1(binding as never) }).$extends(
      tenantIsolationExtension
    );
  } else {
    appPrisma = new PrismaClient({
      ...baseOptions,
      adapter: new PrismaBetterSQLite3({ url: getSqliteUrl() })
    }).$extends(tenantIsolationExtension);
  }
  return { systemPrisma, appPrisma };
}

type GlobalClients = typeof globalThis & { gmmsSqliteClients?: Clients };

const globalForClients = globalThis as GlobalClients;

/**
 * Workers tie resources to the request that opened them, so clients are created
 * per request there. Node reuses one pair for the process lifetime.
 */
const requestClients = new WeakMap<object, Clients>();

function getClients(): Clients {
  if (isWorkersRuntime) {
    const context = getCloudflareContext();
    let clients = requestClients.get(context);
    if (!clients) {
      clients = createClients();
      requestClients.set(context, clients);
    }
    return clients;
  }
  if (!globalForClients.gmmsSqliteClients) {
    globalForClients.gmmsSqliteClients = createClients();
  }
  return globalForClients.gmmsSqliteClients;
}

/** Trusted client: identity, sessions, mail and platform data. Not tenant-scoped. */
export function getSystemPrisma(): PrismaClient {
  return getClients().systemPrisma;
}

/** Tenant-scoped client: every business-data query is confined to the active workspace. */
export function getAppPrisma(): AppPrisma {
  return getClients().appPrisma;
}

export async function disconnectSqlitePrisma(): Promise<void> {
  const clients = globalForClients.gmmsSqliteClients;
  if (clients) {
    delete globalForClients.gmmsSqliteClients;
    await Promise.all([clients.systemPrisma.$disconnect(), clients.appPrisma.$disconnect()]);
  }
}

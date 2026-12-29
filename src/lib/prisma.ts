// Database entry point for the Cloudflare-only port.
//
// The application now runs on SQLite locally and on Cloudflare D1 in
// production. PostgreSQL-specific pieces (Hyperdrive, the pg driver adapter and
// the set_config tenant context) are gone; tenant isolation is enforced by the
// tenant-scoped app client's Prisma extension using AsyncLocalStorage.
//
//   system client - trusted: auth, sessions, tokens, mail, platform tables.
//   app client    - business data only, tenant-scoped by extension.

import type { Prisma, PrismaClient } from 'gmms-prisma-sqlite';
import {
  disconnectSqlitePrisma,
  getAppPrisma as getSqliteAppPrisma,
  getSystemPrisma as getSqliteSystemPrisma
} from './prisma-sqlite';
import { runAsPlatform, runAsTenant } from './db/tenant-context';

export type { Prisma, PrismaClient };

export type DbClient = PrismaClient | Prisma.TransactionClient;

const isWorkersRuntime =
  typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';

/** Trusted system client: auth, sessions, mail and platform data. */
export function getSystemPrisma(): PrismaClient {
  return getSqliteSystemPrisma();
}

/**
 * Runs a callback as a transaction on Node (SQLite file), where Prisma supports
 * interactive transactions. Cloudflare D1 rejects them, so on Workers the
 * callback runs against the client directly; D1 has no multi-statement
 * interactive transaction support to emulate.
 */
export async function withTransaction<T>(
  client: PrismaClient,
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number }
): Promise<T> {
  if (isWorkersRuntime) {
    return callback(client as unknown as Prisma.TransactionClient);
  }
  return client.$transaction(callback, options);
}

/** Trusted system-data transaction (auth, sessions, mail, platform tables). */
export function withSystemTransaction<T>(
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number }
): Promise<T> {
  return withTransaction(getSystemPrisma(), callback, options);
}

/** Tenant-scoped business-data client. Queries require an active tenant context. */
export function getAppPrisma() {
  return getSqliteAppPrisma();
}

/**
 * Runs a business-data operation with the tenant scope attached to the
 * AsyncLocalStorage context. On Node the callback runs inside a transaction;
 * Cloudflare D1 does not support interactive transactions (the Prisma D1
 * adapter runs them as individual statements), so on Workers the callback uses
 * the tenant-scoped client directly.
 */
export async function withTenant<T>(
  workspaceId: string,
  userId: string,
  callback: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return runAsTenant(workspaceId, userId, () => {
    const client = getSqliteAppPrisma();
    if (isWorkersRuntime) {
      return callback(client as unknown as Prisma.TransactionClient);
    }
    return client.$transaction(
      async (tx) => callback(tx as unknown as Prisma.TransactionClient),
      { maxWait: 10000, timeout: 30000 }
    );
  });
}

/**
 * Deliberate cross-workspace escape hatch (cron jobs, platform administration,
 * billing webhooks, report exports). Every call is greppable.
 */
export function runWithoutTenant<T>(reason: string, callback: () => Promise<T>): Promise<T> {
  return runAsPlatform(reason, callback);
}

export async function disconnectPrisma(): Promise<void> {
  await disconnectSqlitePrisma();
}

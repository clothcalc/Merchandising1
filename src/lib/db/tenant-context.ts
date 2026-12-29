// Ambient tenant context for SQLite/D1.
//
// The Prisma extension that enforces tenant isolation gets no per-call
// parameters, so the active workspace is carried in AsyncLocalStorage. Every
// .withTenant() call runs its callback inside a tenant store; anything that runs
// without one is refused, which is what stops a new query from silently reading
// across workspaces now that PostgreSQL row level security is gone.
//
// The store lives on globalThis rather than in a module-level constant because
// the same module can be loaded twice (relative and aliased import paths, and
// the CJS/ESM split). Two module instances would mean two AsyncLocalStorage
// objects, and a query would silently lose its tenant scope.

import { AsyncLocalStorage } from 'node:async_hooks';

export type TenantContext =
  | { kind: 'tenant'; workspaceId: string; userId: string }
  | { kind: 'platform'; reason: string };

type ContextGlobal = typeof globalThis & { gmmsTenantStorage?: AsyncLocalStorage<TenantContext> };

const globalScope = globalThis as ContextGlobal;

const storage: AsyncLocalStorage<TenantContext> =
  globalScope.gmmsTenantStorage ?? (globalScope.gmmsTenantStorage = new AsyncLocalStorage<TenantContext>());

/** Runs a callback with tenant scoping applied to every tenant-model query. */
export async function runAsTenant<T>(
  workspaceId: string,
  userId: string,
  callback: () => Promise<T>
): Promise<T> {
  // The callback is awaited *inside* storage.run on purpose. Prisma returns lazy
  // promises that only execute when awaited, so returning the promise to the
  // caller would run the query after the tenant scope had already been left.
  return storage.run({ kind: 'tenant', workspaceId, userId }, async () =>
    callback()
  );
}

/**
 * Runs a callback with tenant scoping explicitly disabled. Only for legitimate
 * cross-workspace work: cron jobs, platform administration, billing webhooks and
 * reporting exports. Every use is greppable, which replaces the old database
 * owner role that bypassed RLS.
 */
export async function runAsPlatform<T>(reason: string, callback: () => Promise<T>): Promise<T> {
  return storage.run({ kind: 'platform', reason }, async () => callback());
}

/** Returns the active context, or undefined outside withTenant/runWithoutTenant. */
export function currentTenantContext(): TenantContext | undefined {
  return storage.getStore();
}

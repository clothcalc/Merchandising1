// Shared SQLite helpers for the integration test suite.
import { Prisma } from 'gmms-prisma-sqlite';
import { getSystemPrisma } from '../../src/lib/prisma';
import { MissingTenantScopeError } from '../../src/lib/db/tenant-extension';
import { seedAll } from '../../prisma/seed-runtime';

/** Map of database table name -> Prisma client delegate property. */
const tableDelegates = new Map<string, string>();

function toSnakeCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

for (const model of Prisma.dmmf.datamodel.models) {
  const name = model.name;
  const delegate = name[0].toLowerCase() + name.slice(1);
  const table = (model as { dbName?: string }).dbName ?? toSnakeCase(name);
  tableDelegates.set(table, delegate);
}

/**
 * Empties every application table and re-seeds the catalog.
 *
 * SQLite triggers block DELETE on append-only and delete-protected tables, so
 * the reset snapshots the trigger definitions, drops them, clears every table
 * with foreign keys disabled, and restores the triggers before seeding. The
 * protected-table triggers are therefore still active for every test.
 */
export async function resetSqliteDatabase(): Promise<void> {
  const db = getSystemPrisma();

  const triggerDefs = await db.$queryRawUnsafe<Array<{ name: string; sql: string | null }>>(
    "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name"
  );
  const tables = await db.$queryRawUnsafe<Array<{ name: string }>>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_gmms_sqlite_migrations'"
  );

  await db.$executeRawUnsafe('PRAGMA foreign_keys = OFF');
  try {
    for (const trigger of triggerDefs) {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger.name.replace(/"/g, '""')}"`);
    }
    for (const table of tables) {
      await db.$executeRawUnsafe(`DELETE FROM "${table.name.replace(/"/g, '""')}"`);
    }
  } finally {
    await db.$executeRawUnsafe('PRAGMA foreign_keys = ON');
    for (const trigger of triggerDefs) {
      if (trigger.sql) await db.$executeRawUnsafe(trigger.sql);
    }
  }

  await seedAll(db);
}

/** Resolves the Prisma delegate property for a database table name. */
export function delegateForTable(table: string): string {
  const delegate = tableDelegates.get(table);
  if (!delegate) throw new Error(`No Prisma model is mapped to table "${table}"`);
  return delegate;
}

/**
 * Counts rows through the tenant-aware Prisma client. On the app client this
 * requires an active tenant scope; on a scoped client the extension injects
 * the workspace filter.
 */
export async function countTableRows(client: unknown, table: string): Promise<number> {
  const delegate = delegateForTable(table);
  const model = (client as Record<string, { count: (args?: unknown) => Promise<number> }>)[delegate];
  if (!model || typeof model.count !== 'function') {
    throw new Error(`Prisma client has no model delegate "${delegate}" for table "${table}"`);
  }
  return model.count();
}

/** Counts rows for every table in the list inside the active tenant scope. */
export async function countTables(client: unknown, tables: readonly string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of tables) {
    counts[table] = await countTableRows(client, table);
  }
  return counts;
}

/**
 * Asserts that the app client refuses a tenant-model query when called outside
 * withTenant/runWithoutTenant. This replaces the old PostgreSQL assertion that
 * row level security simply returned zero rows without a tenant context.
 */
export async function assertMissingTenantScope(client: unknown, table: string, label?: string): Promise<void> {
  const delegate = tableDelegates.get(table);
  if (!delegate) throw new Error(`No Prisma model is mapped to table "${table}"`);
  let caught: unknown;
  try {
    await countTableRows(client, table);
  } catch (error) {
    caught = error;
  }
  if (!(caught instanceof MissingTenantScopeError)) {
    throw new Error(
      `${label ?? table}: expected MissingTenantScopeError (MISSING_TENANT_SCOPE) without context, got ${
        caught instanceof Error ? `${caught.name}: ${caught.message}` : String(caught)
      }`
    );
  }
  if ((caught as { code?: string }).code !== 'MISSING_TENANT_SCOPE') {
    throw new Error(`${label ?? table}: expected code MISSING_TENANT_SCOPE, got ${String((caught as { code?: string }).code)}`);
  }
}

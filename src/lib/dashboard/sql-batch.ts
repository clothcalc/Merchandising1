import type { Prisma } from 'gmms-prisma-sqlite';
import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * Batched read helper for the dashboard.
 *
 * Prisma emits one round trip per query and cannot join relations on the D1
 * adapter, so a dashboard render used to send dozens of statements to D1 one
 * after another. On Workers the D1 binding's `batch()` sends every statement
 * of a read group in a single request and returns the results in order; on
 * Node (tests, `next dev`) the same statements run through the Prisma
 * transaction client. Every statement includes its own `workspace_id` filter
 * because raw SQL is not rewritten by the Prisma tenant extension.
 */

export type SqlStatement = {
  key: string;
  sql: string;
  params?: unknown[];
};

export type SqlRow = Record<string, unknown>;

type D1Result = { results?: unknown[] };

type D1Statement = {
  bind: (...values: unknown[]) => unknown;
};

type D1Database = {
  prepare: (sql: string) => D1Statement;
  batch: (statements: unknown[]) => Promise<D1Result[]>;
};

const isWorkersRuntime = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';

/** Formats a Date the way Prisma stores DateTime values in SQLite. */
export function sqlDate(value: Date): string {
  return value.toISOString().replace('Z', '+00:00');
}

export async function runSqlBatch(
  tx: Prisma.TransactionClient,
  statements: SqlStatement[]
): Promise<Record<string, SqlRow[]>> {
  if (statements.length === 0) return {};
  if (isWorkersRuntime) {
    const cfEnv = getCloudflareContext().env as unknown as { DB?: D1Database };
    const binding = cfEnv.DB;
    if (!binding) throw new Error('D1 binding "DB" is missing from the Cloudflare environment.');
    const prepared = statements.map((statement) => binding.prepare(statement.sql).bind(...(statement.params ?? [])));
    const results = await binding.batch(prepared);
    const out: Record<string, SqlRow[]> = {};
    statements.forEach((statement, index) => {
      out[statement.key] = (results[index]?.results ?? []) as SqlRow[];
    });
    return out;
  }
  const out: Record<string, SqlRow[]> = {};
  for (const statement of statements) {
    out[statement.key] = await tx.$queryRawUnsafe<SqlRow[]>(statement.sql, ...(statement.params ?? []));
  }
  return out;
}

/** Coerces a raw SQLite/Prisma value into a Date, or null when absent. */
export function asDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

/** Coerces a raw SQLite/Prisma numeric value into a JS number. */
export function asNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  const parsed = Number(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Coerces SQLite's 0/1 integers and adapter booleans into a boolean. */
export function asBool(value: unknown): boolean {
  return value === true || value === 1 || value === 1n || value === '1' || value === 'true';
}

// Runtime tenant isolation for SQLite/D1.
//
// On PostgreSQL every tenant table was protected by a row level security policy:
// a row outside the active workspace simply did not exist, and a write that
// named another workspace failed. SQLite and D1 have no RLS, so this module
// reproduces exactly those semantics for the 83 tenant-scoped models:
//
//   - reads  look only inside the active workspace: the workspaceId filter is
//            injected when a query omits it (which is what most existing
//            findUnique / update / delete calls do, relying on RLS today);
//   - writes stamp the active workspaceId into the created row, and reject a
//            payload that names a different workspace.
//
// The lists come from src/lib/db/tenant-models.ts, generated from
// prisma/schema.sqlite.prisma by scripts/gen-tenant-models.mjs.

import { isTenantModel } from './tenant-models';

/** Thrown when a tenant-scoped query tries to cross into another workspace. */
export class TenantIsolationError extends Error {
  readonly code = 'TENANT_ISOLATION';
  readonly model: string;
  readonly operation: string;

  constructor(model: string, operation: string, reason: string) {
    super(`Tenant isolation violation on ${model}.${operation}: ${reason}`);
    this.name = 'TenantIsolationError';
    this.model = model;
    this.operation = operation;
  }
}

/** Operations whose entire argument object is the where filter. */
const WHERE_ONLY_OPERATIONS = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'count',
  'aggregate',
  'groupBy',
  'updateMany',
  'updateManyAndReturn',
  'deleteMany'
]);

/** Operations that take an argument object containing `where`. */
const WHERE_PROPERTY_OPERATIONS = new Set(['findUnique', 'findUniqueOrThrow', 'update', 'delete', 'upsert']);

/**
 * Returns the workspaceId a where clause pins, when it can be determined.
 * Handles the direct form, `{ equals }`, and the compound unique key form used
 * by Prisma for tenant tables (`{ workspaceId_id: { workspaceId, id } }`).
 */
function pinnedWorkspaceId(where: Record<string, unknown>): string | undefined {
  const direct = where.workspaceId;
  if (typeof direct === 'string') return direct;
  if (direct && typeof direct === 'object') {
    const nested = direct as Record<string, unknown>;
    if (typeof nested.equals === 'string') return nested.equals;
  }

  for (const [key, value] of Object.entries(where)) {
    if (!key.startsWith('workspaceId')) continue;
    if (value && typeof value === 'object') {
      const compound = (value as Record<string, unknown>).workspaceId;
      if (typeof compound === 'string') return compound;
    }
  }
  return undefined;
}

/**
 * Adds the tenant filter to a where clause without disturbing the caller's own
 * conditions. When the caller already pins the same workspace the clause is
 * returned unchanged; when it pins a different one the call is rejected, which
 * is what the RLS WITH CHECK did on Postgres.
 */
export function scopeWhere(model: string, operation: string, where: unknown, workspaceId: string, allowEmpty = false): object {
  if (!where || typeof where !== 'object') {
    if (allowEmpty && (where === undefined || where === null)) return { workspaceId };
    throw new TenantIsolationError(model, operation, 'missing where clause');
  }
  const record = where as Record<string, unknown>;
  const pinned = pinnedWorkspaceId(record);

  if (pinned !== undefined) {
    if (pinned !== workspaceId) {
      throw new TenantIsolationError(model, operation, `where targets workspace ${pinned}, not ${workspaceId}`);
    }
    return record;
  }

  return { ...record, workspaceId };
}

/**
 * Stamps the tenant onto a write payload, replicating the RLS WITH CHECK rule:
 * a payload naming the active workspace is accepted, one naming another is
 * rejected, and one that omits the workspace gets the active id.
 */
export function scopeData(model: string, operation: string, data: unknown, workspaceId: string): object {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TenantIsolationError(model, operation, 'missing data payload');
  }
  const record = data as Record<string, unknown>;
  const existing = record.workspaceId;

  if (typeof existing === 'string' && existing !== workspaceId) {
    throw new TenantIsolationError(model, operation, `data targets workspace ${existing}, not ${workspaceId}`);
  }
  if (existing && typeof existing === 'object') {
    // Prisma field operations (set / increment) are not meaningful for a
    // workspaceId column; refuse rather than guess.
    throw new TenantIsolationError(model, operation, 'workspaceId cannot be written with a field operation');
  }

  return { ...record, workspaceId };
}

/**
 * Applies tenant scoping to one Prisma model operation and returns the
 * arguments to execute. Global / user-scoped models pass through untouched.
 */
export function scopeOperation(model: string, operation: string, args: unknown, workspaceId: string): unknown {
  if (!isTenantModel(model)) return args;

  // Connection / transaction controls are not row operations.
  if (operation.startsWith('$')) return args;

  const argsRecord = (args ?? {}) as Record<string, unknown>;

  if (WHERE_ONLY_OPERATIONS.has(operation)) {
    // findMany / count / updateMany / deleteMany keep their filter on `where`
    // and may omit it entirely (meaning "all rows"), so an absent where becomes
    // a tenant-only filter rather than an unfiltered query.
    return {
      ...argsRecord,
      where: scopeWhere(model, operation, argsRecord.where, workspaceId, true)
    };
  }

  if (WHERE_PROPERTY_OPERATIONS.has(operation)) {
    const scoped: Record<string, unknown> = {
      ...argsRecord,
      where: scopeWhere(model, operation, argsRecord.where, workspaceId)
    };

    if ((operation === 'update' || operation === 'upsert') && argsRecord.data !== undefined) {
      scoped.data = scopeData(model, operation, argsRecord.data, workspaceId);
      // Upsert also creates, so the create branch must be stamped too.
      if (operation === 'upsert' && argsRecord.create !== undefined) {
        scoped.create = scopeData(model, `${operation}.create`, argsRecord.create, workspaceId);
      }
    }
    return scoped;
  }

  if (operation === 'create') {
    return { ...argsRecord, data: scopeData(model, operation, argsRecord.data, workspaceId) };
  }

  if (operation === 'createMany' || operation === 'createManyAndReturn') {
    const data = argsRecord.data;
    if (Array.isArray(data)) {
      return { ...argsRecord, data: data.map((row) => scopeData(model, operation, row, workspaceId)) };
    }
    return { ...argsRecord, data: scopeData(model, operation, data, workspaceId) };
  }

  return args;
}

// Prisma extension that applies tenant isolation to the app client.
//
// Before the SQLite/D1 port this guard was PostgreSQL row level security, which
// only applied to the least-privilege gmms_app role. The same split is kept
// here: the app client is extended, the system client is not. That keeps auth,
// sessions, mail and platform tables working across workspaces while every
// business-data query is confined to the active tenant.

import { Prisma } from 'gmms-prisma-sqlite';
import { currentTenantContext } from './tenant-context';
import { scopeOperation } from './tenant-guard';

/** Thrown when a tenant-model query runs outside withTenant/runWithoutTenant. */
export class MissingTenantScopeError extends Error {
  readonly code = 'MISSING_TENANT_SCOPE';
  readonly model: string;
  readonly operation: string;

  constructor(model: string, operation: string) {
    super(
      `Query ${model}.${operation} ran without a tenant scope. Wrap it in withTenant(workspaceId, userId, ...) ` +
        `or, for deliberate cross-workspace work, runWithoutTenant(reason, ...).`
    );
    this.name = 'MissingTenantScopeError';
    this.model = model;
    this.operation = operation;
  }
}

/**
 * Arguments for one tenant model operation, scoped to the active workspace.
 * Global and user-scoped models pass through untouched, and platform scopes
 * deliberately skip scoping.
 */
export function scopeForActiveTenant(model: string, operation: string, args: unknown): unknown {
  const context = currentTenantContext();
  if (!context) throw new MissingTenantScopeError(model, operation);
  if (context.kind === 'platform') return args;
  return scopeOperation(model, operation, args, context.workspaceId);
}

/**
 * Query extension attached to the tenant client. Every model operation runs
 * through scopeForActiveTenant, so a query written later without a workspace
 * filter is still confined to the caller's workspace.
 */
export const tenantIsolationExtension = Prisma.defineExtension({
  name: 'gmms-tenant-isolation',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const scoped = scopeForActiveTenant(model, operation, args);
        return query(scoped as typeof args);
      }
    }
  }
});

import type { Prisma } from 'gmms-prisma-sqlite';
import { requireWorkspaceAccess } from '../auth/access';
import { SubscriptionAccessError } from '../errors';
import { withTenant } from '../prisma';
import type { EntitlementFeature } from '../subscriptions/entitlements';
import {
  computeStorageQuota,
  formatBytes,
  type StorageQuotaView
} from './materials-calc';

type Tx = Prisma.TransactionClient;

export type StorageUsageSnapshot = {
  workspaceId: string;
  storageBytes: number;
  documentCount: number;
  documentVersionCount: number;
  counter: {
    storageBytes: number;
    documentCount: number;
    documentVersionCount: number;
    updatedAt: Date | null;
  };
  reconciled: boolean;
  quota: StorageQuotaView;
};

export function storageLimitBytes(features: Record<string, EntitlementFeature>): number | null {
  const feature = features['storage.gb.max'];
  if (!feature || !feature.enabled) return null;
  if (feature.limitValue === null || feature.limitValue === undefined) return null;
  const gb = Number(feature.limitValue);
  if (!Number.isFinite(gb) || gb < 0) return null;
  return Math.round(gb * 1024 * 1024 * 1024);
}

export function assertStorageAccess(features: Record<string, EntitlementFeature>): void {
  const feature = features['storage.gb.max'];
  if (!feature || !feature.enabled) {
    throw new SubscriptionAccessError(
      'Document storage is not enabled on this workspace plan.',
      'FEATURE_NOT_ENABLED'
    );
  }
}

export async function computeActualStorageUsage(
  tx: Tx,
  workspaceId: string
): Promise<{ storageBytes: number; documentCount: number; documentVersionCount: number }> {
  const [versionAggregate, documentCount] = await Promise.all([
    tx.documentVersion.aggregate({
      where: { workspaceId },
      _sum: { sizeBytes: true },
      _count: { id: true }
    }),
    tx.document.count({ where: { workspaceId } })
  ]);
  const rawBytes = versionAggregate._sum.sizeBytes;
  const storageBytes = rawBytes === null || rawBytes === undefined ? 0 : Number(rawBytes);
  return {
    storageBytes: Math.max(0, storageBytes),
    documentCount,
    documentVersionCount: versionAggregate._count.id
  };
}

export async function syncStorageUsage(
  tx: Tx,
  workspaceId: string
): Promise<StorageUsageSnapshot['counter']> {
  const actual = await computeActualStorageUsage(tx, workspaceId);
  const row = await tx.workspaceStorageUsage.upsert({
    where: { workspaceId },
    create: {
      workspaceId,
      storageBytes: BigInt(actual.storageBytes),
      documentCount: actual.documentCount,
      documentVersionCount: actual.documentVersionCount
    },
    update: {
      storageBytes: BigInt(actual.storageBytes),
      documentCount: actual.documentCount,
      documentVersionCount: actual.documentVersionCount
    }
  });
  return {
    storageBytes: Number(row.storageBytes),
    documentCount: row.documentCount,
    documentVersionCount: row.documentVersionCount,
    updatedAt: row.updatedAt
  };
}

export async function enforceStorageLimit(
  tx: Tx,
  workspaceId: string,
  features: Record<string, EntitlementFeature>,
  incomingBytes: number
): Promise<{ quota: StorageQuotaView; actual: StorageUsageSnapshot['counter'] }> {
  assertStorageAccess(features);
  const limitBytes = storageLimitBytes(features);
  const actual = await computeActualStorageUsage(tx, workspaceId);
  const quota = computeStorageQuota(limitBytes, actual.storageBytes, incomingBytes);
  if (quota.exhausted) {
    throw new SubscriptionAccessError(quota.message, 'STORAGE_LIMIT_REACHED');
  }
  return {
    quota,
    actual: {
      storageBytes: actual.storageBytes,
      documentCount: actual.documentCount,
      documentVersionCount: actual.documentVersionCount,
      updatedAt: null
    }
  };
}

export async function getStorageUsage(userId: string, workspaceId: string): Promise<StorageUsageSnapshot> {
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'document.read',
    mode: 'read'
  });
  const limitBytes = storageLimitBytes(access.entitlement.features);
  return withTenant(workspaceId, userId, async (tx) => {
    const actual = await computeActualStorageUsage(tx, workspaceId);
    const counter = await syncStorageUsage(tx, workspaceId);
    return {
      workspaceId,
      storageBytes: actual.storageBytes,
      documentCount: actual.documentCount,
      documentVersionCount: actual.documentVersionCount,
      counter,
      reconciled:
        counter.storageBytes === actual.storageBytes &&
        counter.documentCount === actual.documentCount &&
        counter.documentVersionCount === actual.documentVersionCount,
      quota: computeStorageQuota(limitBytes, actual.storageBytes)
    };
  });
}

export async function reconcileStorageUsage(userId: string, workspaceId: string) {
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'document.update',
    mode: 'write'
  });
  const limitBytes = storageLimitBytes(access.entitlement.features);
  return withTenant(workspaceId, userId, async (tx) => {
    const actual = await computeActualStorageUsage(tx, workspaceId);
    const counter = await syncStorageUsage(tx, workspaceId);
    return {
      workspaceId,
      ...actual,
      counter,
      reconciled: true,
      quota: computeStorageQuota(limitBytes, actual.storageBytes)
    };
  });
}

export function describeStorageLimit(limitBytes: number | null): string {
  return limitBytes === null ? 'Unlimited' : formatBytes(limitBytes);
}

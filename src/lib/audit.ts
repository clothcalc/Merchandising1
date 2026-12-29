import { Prisma } from 'gmms-prisma-sqlite';
import type { DbClient } from './prisma';

export type AuditActorType = 'USER' | 'PLATFORM_ADMIN' | 'SUPPORT' | 'SYSTEM';

export type AuditInput = {
  workspaceId?: string | null;
  actorUserId?: string | null;
  actorType?: AuditActorType;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

export async function writeAudit(db: DbClient, input: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      workspaceId: input.workspaceId ?? null,
      actorUserId: input.actorUserId ?? null,
      actorType: input.actorType ?? 'USER',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      beforeData:
        input.beforeData === undefined
          ? undefined
          : input.beforeData === null
            ? Prisma.JsonNull
            : (input.beforeData as Prisma.InputJsonValue),
      afterData:
        input.afterData === undefined
          ? undefined
          : input.afterData === null
            ? Prisma.JsonNull
            : (input.afterData as Prisma.InputJsonValue),
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      requestId: input.requestId ?? null
    }
  });
}

import type { AuditActorType, Prisma } from '@prisma/client';
import { getSystemPrisma, withTenant } from './prisma';
import { requireWorkspaceAccess } from './auth/access';
import { requireUuid } from './team/shared';

export type AuditLogListInput = {
  search?: string | null;
  entityType?: string | null;
  page?: number | string | null;
  pageSize?: number | string | null;
};

export type AuditLogView = {
  id: string;
  workspaceId: string | null;
  actorUserId: string | null;
  actorName: string;
  actorType: AuditActorType;
  action: string;
  entityType: string;
  entityId: string | null;
  beforeData: unknown;
  afterData: unknown;
  ipAddress: string | null;
  createdAt: Date;
};

export type AuditLogListResult = {
  items: AuditLogView[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  entityType: string;
};

function normalizeAuditListInput(input?: AuditLogListInput) {
  const search = (input?.search ?? '').trim().slice(0, 120);
  const entityType = (input?.entityType ?? '').trim().toUpperCase().slice(0, 80);
  const rawPage = Number(input?.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(input?.pageSize ?? 50);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.floor(rawPageSize), 1), 200) : 50;
  return { search, entityType, page, pageSize };
}

export async function listAuditLogs(
  userId: string,
  workspaceId: string,
  input?: AuditLogListInput
): Promise<AuditLogListResult> {
  requireUuid(workspaceId);
  await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'audit.read',
    mode: 'read'
  });
  const filters = normalizeAuditListInput(input);
  const matchingActorIds = filters.search
    ? (
        await getSystemPrisma().user.findMany({
          where: {
            OR: [
              { name: { contains: filters.search, mode: 'insensitive' } },
              { email: { contains: filters.search, mode: 'insensitive' } }
            ]
          },
          select: { id: true },
          take: 100
        })
      ).map((actor) => actor.id)
    : [];
  const result = await withTenant(workspaceId, userId, async (tx) => {
    const where: Prisma.AuditLogWhereInput = {
      workspaceId,
      ...(filters.entityType ? { entityType: filters.entityType } : {}),
      ...(filters.search
        ? {
            OR: [
              { action: { contains: filters.search, mode: 'insensitive' } },
              { entityType: { contains: filters.search, mode: 'insensitive' } },
              ...(matchingActorIds.length > 0 ? [{ actorUserId: { in: matchingActorIds } }] : [])
            ]
          }
        : {})
    };
    const total = await tx.auditLog.count({ where });
    const maxPage = Math.max(1, Math.ceil(total / filters.pageSize));
    const page = Math.min(filters.page, maxPage);
    const logs = await tx.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * filters.pageSize,
      take: filters.pageSize
    });
    return { total, page, logs };
  });
  const actorIds = Array.from(new Set(result.logs.map((log) => log.actorUserId).filter((id): id is string => Boolean(id))));
  const actors = actorIds.length
    ? await getSystemPrisma().user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
    : [];
  const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));
  const fallbackNames: Record<string, string> = {
    SYSTEM: 'System',
    PLATFORM_ADMIN: 'Platform administrator',
    SUPPORT: 'Support',
    USER: 'Former user'
  };
  return {
    items: result.logs.map((log) => ({
      id: log.id,
      workspaceId: log.workspaceId,
      actorUserId: log.actorUserId,
      actorName:
        (log.actorUserId ? actorNames.get(log.actorUserId) : null) ??
        fallbackNames[log.actorType] ??
        'Unknown actor',
      actorType: log.actorType,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      beforeData: log.beforeData as unknown,
      afterData: log.afterData as unknown,
      ipAddress: log.ipAddress,
      createdAt: log.createdAt
    })),
    total: result.total,
    page: result.page,
    pageSize: filters.pageSize,
    search: filters.search,
    entityType: filters.entityType
  };
}

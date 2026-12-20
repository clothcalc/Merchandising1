import type { WorkspaceAccess } from '../auth/access';
import { assertAccess } from '../auth/access';
import { withTenant } from '../prisma';
import { addDays } from '../dates';

export type DashboardSummary = {
  counts: {
    buyers: number | null;
    factories: number | null;
    suppliers: number | null;
    communications: number | null;
    activeMembers: number | null;
    pendingInvitations: number | null;
  };
  followUps: {
    overdue: number;
    upcoming: number;
  } | null;
  pendingFollowUpItems: Array<{
    id: string;
    subject: string | null;
    type: string;
    direction: string | null;
    nextFollowUpAt: Date;
  }>;
  recentCommunications: Array<{
    id: string;
    subject: string | null;
    type: string;
    direction: string | null;
    occurredAt: Date;
  }>;
};

export async function getDashboardSummary(access: WorkspaceAccess): Promise<DashboardSummary> {
  assertAccess(access, { mode: 'read' });
  const features = access.entitlement.features;
  const can = (permission: string) => access.permissions.has(permission);
  const crm = features['module.crm']?.enabled === true;
  const team = features['module.team']?.enabled === true && access.workspace.type === 'COMPANY';
  const now = new Date();
  const weekAhead = addDays(now, 7);

  return withTenant(access.workspace.id, access.userId, async (tx) => {
    const [buyers, factories, suppliers, communications, activeMembers, pendingInvitations, followUps, pendingItems, recent] = await Promise.all([
      crm && can('buyer.read') ? tx.buyer.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } }) : Promise.resolve(null),
      crm && can('factory.read') ? tx.factory.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } }) : Promise.resolve(null),
      crm && can('supplier.read') ? tx.supplier.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } }) : Promise.resolve(null),
      crm && can('communication.read')
        ? tx.communication.count({ where: { workspaceId: access.workspace.id, archivedAt: null } })
        : Promise.resolve(null),
      team && can('team.read')
        ? tx.workspaceMembership.count({ where: { workspaceId: access.workspace.id, status: 'ACTIVE' } })
        : Promise.resolve(null),
      team && can('team.read')
        ? tx.workspaceInvitation.count({
            where: { workspaceId: access.workspace.id, status: 'PENDING', expiresAt: { gt: now } }
          })
        : Promise.resolve(null),
      crm && can('communication.read')
        ? Promise.all([
            tx.communication.count({
              where: { workspaceId: access.workspace.id, archivedAt: null, nextFollowUpAt: { lt: now } }
            }),
            tx.communication.count({
              where: {
                workspaceId: access.workspace.id,
                archivedAt: null,
                nextFollowUpAt: { gte: now, lte: weekAhead }
              }
            })
          ]).then(([overdue, upcoming]) => ({ overdue, upcoming }))
        : Promise.resolve(null),
      crm && can('communication.read')
        ? tx.communication.findMany({
            where: { workspaceId: access.workspace.id, archivedAt: null, nextFollowUpAt: { not: null } },
            orderBy: { nextFollowUpAt: 'asc' },
            take: 5,
            select: { id: true, subject: true, type: true, direction: true, nextFollowUpAt: true }
          })
        : Promise.resolve([]),
      crm && can('communication.read')
        ? tx.communication.findMany({
            where: { workspaceId: access.workspace.id, archivedAt: null },
            orderBy: { occurredAt: 'desc' },
            take: 4,
            select: { id: true, subject: true, type: true, direction: true, occurredAt: true }
          })
        : Promise.resolve([])
    ]);
    return {
      counts: { buyers, factories, suppliers, communications, activeMembers, pendingInvitations },
      followUps,
      pendingFollowUpItems: pendingItems
        .filter((item) => item.nextFollowUpAt !== null)
        .map((item) => ({ ...item, nextFollowUpAt: item.nextFollowUpAt as Date })),
      recentCommunications: recent
    };
  });
}
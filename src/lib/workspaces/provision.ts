import { randomBytes } from 'node:crypto';
import type { Prisma } from 'gmms-prisma-sqlite';
import { addDays } from '../dates';
import { AppError } from '../errors';
import { writeAudit } from '../audit';
import { seedWorkspaceWorkflowDefaults } from '../workflow/defaults';
import { roleSeeds } from '../../../prisma/seed-data';

type Tx = Prisma.TransactionClient;

export type ProvisionWorkspaceInput = {
  type: 'PERSONAL' | 'COMPANY';
  mode: 'FACTORY' | 'BUYING_HOUSE';
  name: string;
  legalName?: string | null;
  ownerUserId: string;
  ownerEmail: string;
  countryCode?: string | null;
  baseCurrency?: string;
  timezone?: string;
};

export type ProvisionedWorkspace = {
  workspaceId: string;
  workspaceName: string;
  workspaceType: 'PERSONAL' | 'COMPANY';
  membershipId: string;
  subscriptionId: string;
  subscriptionStatus: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'GRACE' | 'EXPIRED' | 'SUSPENDED' | 'CANCELLED';
  seatQuantity: number;
  trialEnd: Date | null;
  planCode: string;
  planVersionId: string;
  ownerRoleId: string;
};

function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function buildWorkspaceSlug(name: string): string {
  const base = slugify(name) || 'workspace';
  return base + '-' + randomBytes(4).toString('hex');
}

function choosePlanPrice<T extends { billingInterval: string; currency: string }>(
  prices: T[],
  baseCurrency: string
): T | undefined {
  return (
    prices.find((price) => price.billingInterval === 'MONTHLY' && price.currency === baseCurrency) ??
    prices.find((price) => price.billingInterval === 'MONTHLY') ??
    prices.find((price) => price.billingInterval === 'YEARLY' && price.currency === baseCurrency) ??
    prices.find((price) => price.billingInterval === 'YEARLY') ??
    prices[0]
  );
}

/**
 * Runs only inside a trusted system transaction (registration onboarding or
 * invitation acceptance). Tenant business transactions must not call this
 * function directly.
 */
export async function provisionWorkspace(
  tx: Tx,
  input: ProvisionWorkspaceInput
): Promise<ProvisionedWorkspace> {
  const now = new Date();
  const audience = input.type === 'PERSONAL' ? 'INDIVIDUAL' : 'COMPANY';
  const baseCurrency = (input.baseCurrency ?? 'USD').toUpperCase();
  const timezone = input.timezone ?? 'UTC';
  const countryCode = input.countryCode ? input.countryCode.toUpperCase() : null;

  const plan = await tx.plan.findFirst({
    where: { audience, isDefaultForSignup: true, isActive: true },
    include: {
      versions: {
        where: { status: 'PUBLISHED' },
        orderBy: { versionNo: 'desc' },
        take: 1,
        include: { prices: { where: { isActive: true } } }
      }
    }
  });
  const planVersion = plan?.versions[0];
  if (!plan || !planVersion) {
    throw new AppError(
      'NO_SIGNUP_PLAN',
      'Self-service signup is not configured for ' + audience.toLowerCase() + ' accounts. Ask a platform administrator to publish a default signup plan.',
      { httpStatus: 503 }
    );
  }
  const price = choosePlanPrice(planVersion.prices, baseCurrency);
  const seatQuantity = Math.max(planVersion.includedSeats, planVersion.minSeats, 1);
  const trialDays = planVersion.trialDays;
  const hasTrial = trialDays > 0;
  const subscriptionStatus = hasTrial ? 'TRIALING' : 'EXPIRED';

  const workspace = await tx.workspace.create({
    data: {
      type: input.type,
      mode: input.mode,
      name: input.name,
      legalName: input.legalName ?? (input.type === 'COMPANY' ? input.name : null),
      slug: buildWorkspaceSlug(input.name),
      countryCode,
      baseCurrency,
      timezone,
      billingEmail: input.ownerEmail,
      ownerUserId: input.type === 'PERSONAL' ? input.ownerUserId : null,
      createdBy: input.ownerUserId
    }
  });

  const relevantRoles = roleSeeds.filter((role) =>
    input.type === 'PERSONAL' ? role.key === 'individual_owner' : role.key !== 'individual_owner'
  );
  const rolesByKey = new Map<string, { id: string; key: string }>();
  for (const roleSeed of relevantRoles) {
    const role = await tx.role.create({
      data: {
        workspaceId: workspace.id,
        key: roleSeed.key,
        name: roleSeed.name,
        description: roleSeed.description,
        isSystem: true,
        isEditable: roleSeed.isEditable,
        createdBy: input.ownerUserId
      }
    });
    if (roleSeed.permissionKeys.length > 0) {
      await tx.rolePermission.createMany({
        data: roleSeed.permissionKeys.map((permissionKey) => ({
          workspaceId: workspace.id,
          roleId: role.id,
          permissionKey
        }))
      });
    }
    rolesByKey.set(roleSeed.key, { id: role.id, key: roleSeed.key });
  }

  const ownerRoleKey = input.type === 'PERSONAL' ? 'individual_owner' : 'owner';
  const ownerRole = rolesByKey.get(ownerRoleKey);
  if (!ownerRole) {
    throw new AppError('ROLE_SEED_MISSING', 'The default owner role could not be seeded for this workspace.', {
      httpStatus: 500
    });
  }

  const membership = await tx.workspaceMembership.create({
    data: {
      workspaceId: workspace.id,
      userId: input.ownerUserId,
      status: 'ACTIVE',
      invitedBy: input.ownerUserId,
      joinedAt: now
    }
  });
  await tx.membershipRole.create({
    data: {
      workspaceId: workspace.id,
      membershipId: membership.id,
      roleId: ownerRole.id,
      createdBy: input.ownerUserId
    }
  });

  const subscription = await tx.subscription.create({
    data: {
      workspaceId: workspace.id,
      planVersionId: planVersion.id,
      currentPlanPriceId: price?.id ?? null,
      status: subscriptionStatus,
      billingInterval: price?.billingInterval ?? 'MONTHLY',
      currency: price?.currency ?? baseCurrency,
      seatQuantity,
      autoRenew: false,
      currentPeriodStart: now,
      currentPeriodEnd: null,
      trialStart: hasTrial ? now : null,
      trialEnd: hasTrial ? addDays(now, trialDays) : null,
      cancelAtPeriodEnd: false
    }
  });

  const seatData: Prisma.LicenseSeatCreateManyInput[] = Array.from({ length: seatQuantity }, (_, index) => ({
    subscriptionId: subscription.id,
    workspaceId: workspace.id,
    status: 'AVAILABLE' as const,
    source: index < planVersion.includedSeats ? ('PLAN' as const) : ('EXTRA' as const)
  }));
  await tx.licenseSeat.createMany({ data: seatData });
  const ownerSeat = await tx.licenseSeat.findFirst({
    where: { workspaceId: workspace.id, subscriptionId: subscription.id, status: 'AVAILABLE' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  });
  if (!ownerSeat) {
    throw new AppError('SEAT_CONFIGURATION_INVALID', 'The signup plan does not provide a seat for the workspace owner.', {
      httpStatus: 500
    });
  }
  await tx.licenseSeat.update({
    where: { id: ownerSeat.id },
    data: {
      status: 'ASSIGNED',
      assignedMembershipId: membership.id,
      assignedAt: now,
      assignedBy: input.ownerUserId
    }
  });

  await tx.billingAccount.create({
    data: {
      workspaceId: workspace.id,
      legalName: input.legalName ?? input.name,
      billingEmail: input.ownerEmail,
      countryCode,
      currency: baseCurrency
    }
  });

  await seedWorkspaceWorkflowDefaults(tx, workspace.id, input.ownerUserId);

  await tx.subscriptionEvent.create({
    data: {
      subscriptionId: subscription.id,
      workspaceId: workspace.id,
      eventType: hasTrial ? 'TRIAL_STARTED' : 'SUBSCRIPTION_CREATED',
      toStatus: subscriptionStatus,
      effectiveAt: now,
      actorUserId: input.ownerUserId,
      reason: 'Workspace created from the default signup plan',
      metadata: {
        planCode: plan.code,
        planVersionId: planVersion.id,
        seatQuantity,
        trialDays
      }
    }
  });
  await tx.subscriptionEvent.create({
    data: {
      subscriptionId: subscription.id,
      workspaceId: workspace.id,
      eventType: 'SEAT_ASSIGNED',
      effectiveAt: now,
      actorUserId: input.ownerUserId,
      reason: 'Owner seat assigned during workspace provisioning',
      metadata: { seatId: ownerSeat.id, membershipId: membership.id }
    }
  });
  await writeAudit(tx, {
    workspaceId: workspace.id,
    actorUserId: input.ownerUserId,
    actorType: 'USER',
    action: 'workspace.created',
    entityType: 'WORKSPACE',
    entityId: workspace.id,
    afterData: {
      type: input.type,
      mode: input.mode,
      planCode: plan.code,
      subscriptionStatus,
      seatQuantity
    }
  });

  return {
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    workspaceType: input.type,
    membershipId: membership.id,
    subscriptionId: subscription.id,
    subscriptionStatus,
    seatQuantity,
    trialEnd: subscription.trialEnd,
    planCode: plan.code,
    planVersionId: planVersion.id,
    ownerRoleId: ownerRole.id
  };
}

export async function findPersonalWorkspace(
  tx: Tx,
  userId: string
): Promise<{ id: string; name: string } | null> {
  return tx.workspace.findFirst({
    where: { type: 'PERSONAL', ownerUserId: userId },
    select: { id: true, name: true }
  });
}

export async function ensurePersonalWorkspace(
  tx: Tx,
  input: {
    userId: string;
    userName: string;
    ownerEmail: string;
    mode: 'FACTORY' | 'BUYING_HOUSE';
    countryCode?: string | null;
    baseCurrency?: string;
    timezone?: string;
  }
): Promise<ProvisionedWorkspace | null> {
  const existing = await findPersonalWorkspace(tx, input.userId);
  if (existing) return null;
  const name = (input.userName.trim() + ' Personal').slice(0, 200);
  return provisionWorkspace(tx, {
    type: 'PERSONAL',
    mode: input.mode,
    name,
    ownerUserId: input.userId,
    ownerEmail: input.ownerEmail,
    countryCode: input.countryCode ?? null,
    baseCurrency: input.baseCurrency,
    timezone: input.timezone
  });
}

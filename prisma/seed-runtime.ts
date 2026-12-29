import type { PrismaClient } from 'gmms-prisma-sqlite';
import { serializeStringList } from '../src/lib/db/json-fields';
import { hashPassword } from '../src/lib/passwords';
import {
  accessPolicySeeds,
  featureSeeds,
  paymentGatewaySeeds,
  permissionSeeds,
  planFeatureState,
  planSeeds
} from './seed-data';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export { hashPassword };

export async function seedCatalog(prisma: PrismaClient): Promise<void> {
  for (const permission of permissionSeeds) {
    await prisma.permission.upsert({
      where: { key: permission.key },
      create: {
        key: permission.key,
        name: permission.name,
        description: permission.description,
        resource: permission.resource,
        action: permission.action
      },
      update: {
        name: permission.name,
        description: permission.description,
        resource: permission.resource,
        action: permission.action
      }
    });
  }

  for (const feature of featureSeeds) {
    await prisma.feature.upsert({
      where: { key: feature.key },
      create: {
        key: feature.key,
        name: feature.name,
        category: feature.category,
        valueType: feature.valueType,
        unit: feature.unit,
        quotaPeriod: feature.quotaPeriod
      },
      update: {
        name: feature.name,
        category: feature.category,
        valueType: feature.valueType,
        unit: feature.unit,
        quotaPeriod: feature.quotaPeriod
      }
    });
  }

  for (const policy of accessPolicySeeds) {
    await prisma.subscriptionAccessPolicy.upsert({
      where: { status: policy.status },
      create: {
        status: policy.status,
        label: policy.label,
        description: policy.description,
        allowRead: policy.allowRead,
        allowWrites: policy.allowWrites,
        allowInvites: policy.allowInvites,
        allowNewOrders: policy.allowNewOrders,
        allowAutomation: policy.allowAutomation
      },
      update: {
        label: policy.label,
        description: policy.description,
        allowRead: policy.allowRead,
        allowWrites: policy.allowWrites,
        allowInvites: policy.allowInvites,
        allowNewOrders: policy.allowNewOrders,
        allowAutomation: policy.allowAutomation
      }
    });
  }

  // Insert/refresh all plans with the default flag cleared first. This keeps the
  // partial unique index (one default signup plan per audience) satisfied when
  // the default plan changes between seed runs.
  for (const plan of planSeeds) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      create: {
        code: plan.code,
        name: plan.name,
        audience: plan.audience,
        description: plan.description,
        isActive: true,
        isPublic: true,
        isDefaultForSignup: false,
        sortOrder: plan.sortOrder
      },
      update: {
        name: plan.name,
        audience: plan.audience,
        description: plan.description,
        isActive: true,
        isPublic: true,
        isDefaultForSignup: false,
        sortOrder: plan.sortOrder
      }
    });
  }
  const defaultCodes = new Set(planSeeds.filter((plan) => plan.isDefaultForSignup).map((plan) => plan.code));
  for (const planSeed of planSeeds) {
    const plan = await prisma.plan.findUniqueOrThrow({ where: { code: planSeed.code } });
    if (defaultCodes.has(planSeed.code)) {
      await prisma.plan.update({ where: { id: plan.id }, data: { isDefaultForSignup: true } });
    }
    // Only fixture version 1 is published. Retire any other published version to
    // preserve the partial unique index before marking version 1 published.
    await prisma.planVersion.updateMany({
      where: { planId: plan.id, versionNo: { not: 1 }, status: 'PUBLISHED' },
      data: { status: 'RETIRED' }
    });
    const version = await prisma.planVersion.upsert({
      where: { planId_versionNo: { planId: plan.id, versionNo: 1 } },
      create: {
        planId: plan.id,
        versionNo: 1,
        label: planSeed.name + ' - local fixture v1',
        status: 'PUBLISHED',
        trialDays: planSeed.trialDays,
        includedSeats: planSeed.includedSeats,
        minSeats: planSeed.minSeats,
        maxSeats: planSeed.maxSeats,
        publishedAt: new Date()
      },
      update: {
        label: planSeed.name + ' - local fixture v1',
        status: 'PUBLISHED',
        trialDays: planSeed.trialDays,
        includedSeats: planSeed.includedSeats,
        minSeats: planSeed.minSeats,
        maxSeats: planSeed.maxSeats,
        publishedAt: new Date()
      }
    });
    const featureState = planFeatureState(planSeed.audience);
    for (const [featureKey, state] of Object.entries(featureState)) {
      await prisma.planFeature.upsert({
        where: { planVersionId_featureKey: { planVersionId: version.id, featureKey } },
        create: {
          planVersionId: version.id,
          featureKey,
          enabled: state.enabled,
          limitValue: state.limitValue
        },
        update: {
          enabled: state.enabled,
          limitValue: state.limitValue
        }
      });
    }
    for (const price of planSeed.prices) {
      await prisma.planPrice.upsert({
        where: {
          planVersionId_billingInterval_currency: {
            planVersionId: version.id,
            billingInterval: price.billingInterval,
            currency: price.currency
          }
        },
        create: {
          planVersionId: version.id,
          billingInterval: price.billingInterval,
          currency: price.currency,
          amount: price.amount,
          isActive: true,
          effectiveFrom: new Date()
        },
        update: { amount: price.amount, isActive: true }
      });
    }
  }

  // Payment gateway availability is platform data seeded with local/UAT
  // sandbox fixtures. Provider secrets are never stored in these rows.
  for (const gateway of paymentGatewaySeeds) {
    await prisma.paymentGatewayConfig.upsert({
      where: { provider: gateway.provider },
      create: {
        provider: gateway.provider,
        label: gateway.label,
        enabled: gateway.enabled,
        mode: gateway.mode,
        countries: serializeStringList(gateway.countries),
        currencies: serializeStringList(gateway.currencies),
        priority: gateway.priority,
        instructions: gateway.instructions
      },
      update: {
        label: gateway.label,
        countries: serializeStringList(gateway.countries),
        currencies: serializeStringList(gateway.currencies),
        priority: gateway.priority,
        instructions: gateway.instructions
      }
    });
  }
}

export type SeedPlatformAdminInput = {
  email: string;
  password: string;
  name?: string;
};

export async function seedPlatformAdmin(prisma: PrismaClient, input: SeedPlatformAdminInput): Promise<void> {
  const email = normalizeEmail(input.email);
  const existing = await prisma.user.findUnique({ where: { email } });
  let user = existing;
  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        name: input.name ?? 'Platform Admin',
        passwordHash: await hashPassword(input.password, prisma),
        emailVerifiedAt: new Date(),
        isActive: true
      }
    });
  } else if (!user.emailVerifiedAt || !user.isActive) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: user.emailVerifiedAt ?? new Date(), isActive: true }
    });
  }
  await prisma.platformRoleAssignment.upsert({
    where: { userId_role: { userId: user.id, role: 'SUPER_ADMIN' } },
    create: { userId: user.id, role: 'SUPER_ADMIN', isActive: true },
    update: { isActive: true, revokedAt: null }
  });
}

export async function seedAll(prisma: PrismaClient): Promise<void> {
  await seedCatalog(prisma);
  const email = process.env.SEED_PLATFORM_ADMIN_EMAIL;
  const password = process.env.SEED_PLATFORM_ADMIN_PASSWORD;
  if (email && password) {
    await seedPlatformAdmin(prisma, { email, password, name: 'Platform Admin' });
  }
}

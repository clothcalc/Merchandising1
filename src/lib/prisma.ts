import { PrismaClient, type Prisma } from '@prisma/client';
import { env } from './env';

type GlobalPrisma = typeof globalThis & {
  gmmsSystemPrisma?: PrismaClient;
  gmmsAppPrisma?: PrismaClient;
};

const globalForPrisma = globalThis as GlobalPrisma;

const baseOptions = {
  log: (process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']) as ('warn' | 'error')[]
};

export const systemPrisma =
  globalForPrisma.gmmsSystemPrisma ??
  new PrismaClient({
    ...baseOptions,
    datasourceUrl: env.DIRECT_URL
  });

export const appPrisma =
  globalForPrisma.gmmsAppPrisma ??
  new PrismaClient({
    ...baseOptions,
    datasourceUrl: env.DATABASE_URL
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.gmmsSystemPrisma = systemPrisma;
  globalForPrisma.gmmsAppPrisma = appPrisma;
}

export type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * Runs a business-data operation through the least-privilege gmms_app database
 * role inside a transaction with the tenant context set using SET LOCAL.
 * The caller must have already authenticated the user and verified an ACTIVE
 * membership in the workspace using the system client.
 */
export async function withTenant<T>(
  workspaceId: string,
  userId: string,
  callback: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return appPrisma.$transaction(
    async (tx) => {
      await tx.$queryRawUnsafe(
        "SELECT set_config('app.workspace_id', $1, true) AS workspace_id, set_config('app.user_id', $2, true) AS user_id",
        workspaceId,
        userId
      );
      return callback(tx);
    },
    { maxWait: 10000, timeout: 30000 }
  );
}

export async function disconnectPrisma(): Promise<void> {
  await Promise.all([systemPrisma.$disconnect(), appPrisma.$disconnect()]);
}

import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { env } from './env';

type PrismaClients = {
  systemPrisma: PrismaClient;
  appPrisma: PrismaClient;
};

type GlobalPrisma = typeof globalThis & {
  gmmsNodeClients?: PrismaClients;
};

type HyperdriveBinding = { connectionString?: string };

const globalForPrisma = globalThis as GlobalPrisma;

const baseOptions = {
  log: (process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']) as ('warn' | 'error')[]
};

// Cloudflare Workers tie TCP sockets to the request that opened them, so a
// client cannot be shared across requests. On Workers we create a small pair of
// Prisma clients per request and key them by the request-scoped Cloudflare
// context (an AsyncLocalStorage store created by OpenNext for every request).
// Queries inside one request reuse the same pool, and everything is released
// when the request ends. Node.js (dev server, tests, scripts) keeps one pair of
// module-level clients for the process lifetime.
const isWorkersRuntime = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';

const requestClients = new WeakMap<object, PrismaClients>();

/**
 * Worker requests connect through Cloudflare Hyperdrive bindings by default.
 * Hyperdrive pools real PostgreSQL connections at the edge and uses the direct
 * Supabase endpoint; the system client uses the owner role binding and the
 * tenant client uses the least-privilege gmms_app binding. Setting
 * DATABASE_DRIVER=direct (local workerd preview) or running on Node.js uses the
 * DATABASE_URL / DIRECT_URL connection strings instead.
 */
function getConnectionStrings(): { system: string; app: string } {
  if (isWorkersRuntime && (process.env.DATABASE_DRIVER ?? 'hyperdrive') === 'hyperdrive') {
    try {
      const cfEnv = getCloudflareContext().env as unknown as {
        HYPERDRIVE_SYSTEM?: HyperdriveBinding;
        HYPERDRIVE_APP?: HyperdriveBinding;
      };
      const system = cfEnv.HYPERDRIVE_SYSTEM?.connectionString;
      const app = cfEnv.HYPERDRIVE_APP?.connectionString;
      if (system && app) return { system, app };
    } catch {
      // No Cloudflare request context (for example an offline script): fall back.
    }
  }
  return { system: env.DIRECT_URL, app: env.DATABASE_URL };
}

function createPrismaClients(): PrismaClients {
  // Prisma runs through the pg driver adapter instead of the native query
  // engine binary, which is what makes the same PrismaClient work on Workers.
  const connections = getConnectionStrings();
  const systemAdapter = new PrismaPg({ connectionString: connections.system, max: 5 });
  const appAdapter = new PrismaPg({ connectionString: connections.app, max: 5 });
  return {
    systemPrisma: new PrismaClient({ ...baseOptions, adapter: systemAdapter }),
    appPrisma: new PrismaClient({ ...baseOptions, adapter: appAdapter })
  };
}

function getClients(): PrismaClients {
  if (isWorkersRuntime) {
    const context = getCloudflareContext();
    let clients = requestClients.get(context);
    if (!clients) {
      clients = createPrismaClients();
      requestClients.set(context, clients);
    }
    return clients;
  }
  if (!globalForPrisma.gmmsNodeClients) {
    globalForPrisma.gmmsNodeClients = createPrismaClients();
  }
  return globalForPrisma.gmmsNodeClients;
}

/** Trusted system client (database owner role): auth, sessions, mail, platform. */
export function getSystemPrisma(): PrismaClient {
  return getClients().systemPrisma;
}

/** Least-privilege tenant client (gmms_app role, subject to PostgreSQL RLS). */
export function getAppPrisma(): PrismaClient {
  return getClients().appPrisma;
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
  return getAppPrisma().$transaction(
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
  const clients = globalForPrisma.gmmsNodeClients;
  if (clients) {
    delete globalForPrisma.gmmsNodeClients;
    await Promise.all([clients.systemPrisma.$disconnect(), clients.appPrisma.$disconnect()]);
  }
}

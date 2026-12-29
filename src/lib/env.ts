import { z } from 'zod';

const booleanFromEnv = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  // Local SQLite file used by the Cloudflare-only port on Node (tests, scripts,
  // `next dev`). On Workers the same code path uses the D1 binding instead.
  SQLITE_DATABASE_URL: z.string().min(1).optional(),
  APP_URL: z.string().url().transform((value) => value.replace(/\/+$/, '')),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  INVITATION_TTL_HOURS: z.coerce.number().int().min(1).default(168),
  EMAIL_TOKEN_TTL_HOURS: z.coerce.number().int().min(1).default(24),
  LOGIN_MAX_FAILURES_EMAIL_IP: z.coerce.number().int().min(1).default(10),
  LOGIN_MAX_FAILURES_EMAIL: z.coerce.number().int().min(1).default(25),
  LOGIN_WINDOW_MINUTES: z.coerce.number().int().min(1).default(15),
  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).default(10),
  PASSWORD_MAX_LENGTH: z.coerce.number().int().min(32).default(200),
  ENABLE_DEV_MAILBOX: booleanFromEnv.default('false')
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration. Compare .env with .env.example.');
}

export const env = parsed.data;

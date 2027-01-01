import { randomUUID } from 'node:crypto';
import { Prisma } from 'gmms-prisma-sqlite';
import { z } from 'zod';
import { env } from '../env';
import { getSystemPrisma, withSystemTransaction } from '../prisma';
import { addDays, addHours } from '../dates';
import { generateOpaqueToken, hashOpaqueToken } from '../crypto';
import { dummyPasswordHash, hashPassword, passwordNeedsRehash, verifyPassword } from '../passwords';
import { AppError, ConflictError, ValidationError } from '../errors';
import { isValidTimeZone, zodFieldErrors } from '../validation';
import { normalizeIpAddress, type RequestContext } from './context';
import {
  createSessionRecord,
  revokeAllSessionsForUser,
  type CreatedSession
} from './session';
import { provisionWorkspace } from '../workspaces/provision';
import { sendPasswordResetEmail, sendVerificationEmail } from '../mail/outbox';
import { writeAudit } from '../audit';

const emailField = z
  .string()
  .trim()
  .email('Enter a valid email address.')
  .max(320, 'Email address is too long.')
  .transform((value) => value.toLowerCase());

const passwordField = z
  .string()
  .min(env.PASSWORD_MIN_LENGTH, 'Use at least ' + env.PASSWORD_MIN_LENGTH + ' characters.')
  .max(env.PASSWORD_MAX_LENGTH, 'Use at most ' + env.PASSWORD_MAX_LENGTH + ' characters.');

const registrationSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your full name.').max(160, 'Name is too long.'),
    email: emailField,
    password: passwordField,
    accountType: z.enum(['INDIVIDUAL', 'COMPANY']),
    mode: z.enum(['FACTORY', 'BUYING_HOUSE']),
    companyName: z.string().trim().max(200, 'Company name is too long.').optional(),
    countryCode: z
      .union([z.literal(''), z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use a 2-letter country code.')])
      .optional(),
    baseCurrency: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/, 'Use a 3-letter currency code.')
      .default('USD'),
    timezone: z
      .string()
      .trim()
      .min(1, 'Enter a time zone.')
      .max(64)
      .refine(isValidTimeZone, 'Enter a valid IANA time zone, for example Asia/Dhaka.')
  })
  .superRefine((data, ctx) => {
    if (data.accountType === 'COMPANY') {
      if (!data.companyName) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['companyName'], message: 'Enter your company name.' });
      } else if (data.companyName.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['companyName'],
          message: 'Company name must be at least 2 characters.'
        });
      }
    }
  });

const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, 'Enter your password.').max(env.PASSWORD_MAX_LENGTH)
});

const newPasswordSchema = z.object({
  newPassword: passwordField
});

const emailOnlySchema = z.object({ email: emailField });

export type RegisterAccountInput = {
  name: string;
  email: string;
  password: string;
  accountType: 'INDIVIDUAL' | 'COMPANY';
  mode: 'FACTORY' | 'BUYING_HOUSE';
  companyName?: string;
  countryCode?: string;
  baseCurrency?: string;
  timezone?: string;
};

export type RegistrationResult = {
  userId: string;
  email: string;
  personalWorkspaceId: string;
  companyWorkspaceId: string | null;
  verificationToken: string;
  verificationExpiresAt: Date;
};

function isUniqueViolation(error: unknown, targetFragment: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== 'P2002') return false;
  const target = error.meta?.target;
  const targetText = Array.isArray(target) ? target.join(',') : String(target ?? '');
  return targetText.toLowerCase().includes(targetFragment.toLowerCase());
}

export async function registerAccount(input: RegisterAccountInput): Promise<RegistrationResult> {
  const parsed = registrationSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  const existing = await getSystemPrisma().user.findUnique({ where: { email: data.email }, select: { id: true } });
  if (existing) {
    throw new ConflictError('An account with this email already exists. Sign in or reset your password.', 'EMAIL_TAKEN', {
      email: 'This email is already registered.'
    });
  }

  // bcrypt runs in PostgreSQL and takes a few hundred milliseconds; hashing
  // before the transaction keeps the interactive transaction short.
  const passwordHash = await hashPassword(data.password);
  const now = new Date();
  const verificationToken = generateOpaqueToken();
  const verificationTokenHash = hashOpaqueToken(verificationToken);
  const verificationExpiresAt = addHours(now, env.EMAIL_TOKEN_TTL_HOURS);
  const baseCurrency = data.baseCurrency.toUpperCase();
  const countryCode = data.countryCode ? data.countryCode.toUpperCase() : null;
  const companyName = (data.companyName ?? '').trim();

  try {
    const created = await withSystemTransaction(
      async (tx) => {
        const user = await tx.user.create({
          data: {
            email: data.email,
            name: data.name,
            passwordHash,
            timezone: data.timezone,
            emailVerifiedAt: null
          }
        });
        const personal = await provisionWorkspace(tx, {
          type: 'PERSONAL',
          mode: data.mode,
          name: user.name + ' Personal',
          ownerUserId: user.id,
          ownerEmail: user.email,
          countryCode,
          baseCurrency,
          timezone: data.timezone
        });
        let company: Awaited<ReturnType<typeof provisionWorkspace>> | null = null;
        if (data.accountType === 'COMPANY') {
          company = await provisionWorkspace(tx, {
            type: 'COMPANY',
            mode: data.mode,
            name: companyName,
            legalName: companyName,
            ownerUserId: user.id,
            ownerEmail: user.email,
            countryCode,
            baseCurrency,
            timezone: data.timezone
          });
        }
        await tx.authToken.create({
          data: {
            userId: user.id,
            identifier: user.email,
            purpose: 'EMAIL_VERIFICATION',
            tokenHash: verificationTokenHash,
            expiresAt: verificationExpiresAt
          }
        });
        await sendVerificationEmail({ to: user.email, name: user.name, token: verificationToken }, tx);
        await writeAudit(tx, {
          actorUserId: user.id,
          actorType: 'USER',
          action: 'auth.account_registered',
          entityType: 'USER',
          entityId: user.id,
          afterData: {
            accountType: data.accountType,
            mode: data.mode,
            personalWorkspaceId: personal.workspaceId,
            companyWorkspaceId: company?.workspaceId ?? null
          }
        });
        return { user, personal, company };
      },
      { maxWait: 10000, timeout: 60000 }
    );

    return {
      userId: created.user.id,
      email: created.user.email,
      personalWorkspaceId: created.personal.workspaceId,
      companyWorkspaceId: created.company?.workspaceId ?? null,
      verificationToken,
      verificationExpiresAt
    };
  } catch (error) {
    if (isUniqueViolation(error, 'email')) {
      throw new ConflictError('An account with this email already exists. Sign in or reset your password.', 'EMAIL_TAKEN', {
        email: 'This email is already registered.'
      });
    }
    throw error;
  }
}

export type LoginResult = {
  userId: string;
  email: string;
  name: string;
  token: string;
  expiresAt: Date;
  sessionId: string;
  /** First active workspace, used to land the user straight on the dashboard. */
  firstWorkspaceId: string | null;
};

function retryAfterFor(
  attempts: Array<{ createdAt: Date }>,
  threshold: number,
  windowMs: number,
  now: Date
): Date | null {
  if (attempts.length < threshold) return null;
  const oldestRelevant = attempts[threshold - 1];
  const releaseAt = new Date(oldestRelevant.createdAt.getTime() + windowMs);
  return releaseAt.getTime() > now.getTime() ? releaseAt : null;
}

async function recordLoginFailure(
  emailNormalized: string,
  ipAddress: string,
  userId: string | null,
  context: RequestContext | undefined
): Promise<void> {
  await withSystemTransaction(async (tx) => {
    const attempt = await tx.loginAttempt.create({
      data: { emailNormalized, ipAddress, succeeded: false },
      select: { id: true }
    });
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        actorType: 'SYSTEM',
        action: 'auth.login_failed',
        entityType: 'USER',
        entityId: userId,
        ipAddress,
        userAgent: context?.userAgent ?? null,
        afterData: { email: emailNormalized, reason: 'INVALID_CREDENTIALS', loginAttemptId: attempt.id }
      }
    });
  });
}

export async function login(
  input: { email: string; password: string },
  context?: RequestContext
): Promise<LoginResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const { email, password } = parsed.data;
  const now = new Date();
  const ipAddress = normalizeIpAddress(context?.ipAddress);
  const windowMs = env.LOGIN_WINDOW_MINUTES * 60 * 1000;
  const windowStart = new Date(now.getTime() - windowMs);
  const failureBase = {
    emailNormalized: email,
    succeeded: false,
    createdAt: { gte: windowStart }
  };
  // The throttle checks and the user lookup are independent, so they travel in
  // one parallel wave instead of two sequential round trips.
  const [emailIpAttempts, emailAttempts, user] = await Promise.all([
    getSystemPrisma().loginAttempt.findMany({
      where: { ...failureBase, ipAddress },
      orderBy: { createdAt: 'desc' },
      take: env.LOGIN_MAX_FAILURES_EMAIL_IP,
      select: { createdAt: true }
    }),
    getSystemPrisma().loginAttempt.findMany({
      where: failureBase,
      orderBy: { createdAt: 'desc' },
      take: env.LOGIN_MAX_FAILURES_EMAIL,
      select: { createdAt: true }
    }),
    getSystemPrisma().user.findUnique({ where: { email } })
  ]);
  const retryCandidates = [
    retryAfterFor(emailIpAttempts, env.LOGIN_MAX_FAILURES_EMAIL_IP, windowMs, now),
    retryAfterFor(emailAttempts, env.LOGIN_MAX_FAILURES_EMAIL, windowMs, now)
  ].filter((date): date is Date => date !== null);
  if (retryCandidates.length > 0) {
    const retryAt = new Date(Math.max(...retryCandidates.map((date) => date.getTime())));
    const minutes = Math.max(1, Math.ceil((retryAt.getTime() - now.getTime()) / 60000));
    throw new AppError(
      'LOGIN_THROTTLED',
      'Too many failed sign-in attempts. Try again in ' + minutes + ' minute' + (minutes === 1 ? '' : 's') + '.',
      { httpStatus: 429 }
    );
  }

  const hashForVerification = user?.passwordHash ?? dummyPasswordHash();
  const passwordValid = await verifyPassword(hashForVerification, password);
  if (!user || !passwordValid || !user.isActive) {
    await recordLoginFailure(email, ipAddress, user?.id ?? null, context);
    throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password.', { httpStatus: 401 });
  }
  if (!user.emailVerifiedAt) {
    throw new AppError('EMAIL_NOT_VERIFIED', 'Verify your email address before signing in.', { httpStatus: 403 });
  }

  // Rehash when a stored PBKDF2 hash was written with an older iteration count
  // so every sign-in keeps the account at the current strength.
  const rehashed = passwordNeedsRehash(user.passwordHash)
    ? await hashPassword(password).catch(() => null)
    : null;

  // Sign-in issues the session, records the successful attempt, updates the
  // user's sign-in stamps and appends the audit entry. IDs are generated up
  // front so all five writes, including the landing workspace lookup, run in
  // one parallel wave instead of three sequential steps.
  const token = generateOpaqueToken();
  const expiresAt = addDays(now, env.SESSION_TTL_DAYS);
  const ipAddressForSession = normalizeIpAddress(context?.ipAddress);
  const userAgentForSession = context?.userAgent ? context.userAgent.slice(0, 1000) : null;
  const attemptId = randomUUID();
  const sessionId = randomUUID();

  const created = await withSystemTransaction(async (tx) => {
    const [, , firstWorkspace] = await Promise.all([
      tx.loginAttempt.create({
        data: { id: attemptId, emailNormalized: email, ipAddress, succeeded: true },
        select: { id: true }
      }),
      tx.session.create({
        data: {
          id: sessionId,
          userId: user.id,
          tokenHash: hashOpaqueToken(token),
          expiresAt,
          ipAddress: ipAddressForSession,
          userAgent: userAgentForSession,
          lastSeenAt: now
        },
        select: { id: true, expiresAt: true }
      }),
      tx.workspaceMembership.findFirst({
        where: { userId: user.id, status: 'ACTIVE', workspace: { status: { not: 'CLOSED' } } },
        orderBy: { createdAt: 'asc' },
        select: { workspaceId: true }
      }),
      tx.user.update({
        where: { id: user.id },
        data: {
          emailVerifiedAt: user.emailVerifiedAt ?? now,
          lastLoginAt: now,
          ...(rehashed ? { passwordHash: rehashed } : {})
        }
      }),
      tx.auditLog.create({
        data: {
          id: randomUUID(),
          actorUserId: user.id,
          actorType: 'USER',
          action: 'auth.login_succeeded',
          entityType: 'USER',
          entityId: user.id,
          ipAddress,
          userAgent: context?.userAgent ?? null,
          afterData: {
            sessionId,
            loginAttemptId: attemptId,
            passwordRehashed: Boolean(rehashed)
          }
        }
      })
    ]);
    return { firstWorkspaceId: firstWorkspace?.workspaceId ?? null };
  });

  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    token,
    expiresAt,
    sessionId,
    firstWorkspaceId: created.firstWorkspaceId
  };
}

export async function verifyEmail(
  rawToken: string,
  context?: RequestContext
): Promise<{ userId: string; email: string; name: string; session: CreatedSession }> {
  if (!rawToken || rawToken.length < 20) {
    throw new AppError('INVALID_VERIFICATION_TOKEN', 'This verification link is invalid or has expired. Request a new email.', {
      httpStatus: 400
    });
  }
  const tokenHash = hashOpaqueToken(rawToken);
  const now = new Date();
  return withSystemTransaction(
    async (tx) => {
      const token = await tx.authToken.findUnique({ where: { tokenHash }, include: { user: true } });
      if (
        !token ||
        token.purpose !== 'EMAIL_VERIFICATION' ||
        token.consumedAt ||
        token.expiresAt.getTime() <= now.getTime() ||
        !token.user.isActive
      ) {
        throw new AppError('INVALID_VERIFICATION_TOKEN', 'This verification link is invalid or has expired. Request a new email.', {
          httpStatus: 400
        });
      }
      const consumed = await tx.authToken.updateMany({
        where: { id: token.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now }
      });
      if (consumed.count !== 1) {
        throw new AppError('INVALID_VERIFICATION_TOKEN', 'This verification link has already been used. Request a new email.', {
          httpStatus: 400
        });
      }
      await tx.authToken.updateMany({
        where: { userId: token.userId, purpose: 'EMAIL_VERIFICATION', consumedAt: null },
        data: { consumedAt: now }
      });
      const user = await tx.user.update({
        where: { id: token.userId },
        data: { emailVerifiedAt: token.user.emailVerifiedAt ?? now, lastLoginAt: now }
      });
      const session = await createSessionRecord(tx, user.id, context);
      await writeAudit(tx, {
        actorUserId: user.id,
        actorType: 'USER',
        action: 'auth.email_verified',
        entityType: 'USER',
        entityId: user.id,
        ipAddress: normalizeIpAddress(context?.ipAddress),
        userAgent: context?.userAgent ?? null,
        afterData: { sessionId: session.sessionId }
      });
      return { userId: user.id, email: user.email, name: user.name, session };
    },
    { maxWait: 10000, timeout: 30000 }
  );
}

export async function resendVerificationEmail(
  emailInput: string,
  context?: RequestContext
): Promise<void> {
  const parsed = emailOnlySchema.safeParse({ email: emailInput });
  if (!parsed.success) {
    throw new ValidationError('Enter a valid email address.', zodFieldErrors(parsed.error));
  }
  const email = parsed.data.email;
  const user = await getSystemPrisma().user.findUnique({ where: { email } });
  if (!user || !user.isActive || user.emailVerifiedAt) return;

  const token = generateOpaqueToken();
  const now = new Date();
  const expiresAt = addHours(now, env.EMAIL_TOKEN_TTL_HOURS);
  await withSystemTransaction(
    async (tx) => {
      await tx.authToken.updateMany({
        where: { userId: user.id, purpose: 'EMAIL_VERIFICATION', consumedAt: null },
        data: { consumedAt: now }
      });
      await tx.authToken.create({
        data: {
          userId: user.id,
          identifier: user.email,
          purpose: 'EMAIL_VERIFICATION',
          tokenHash: hashOpaqueToken(token),
          expiresAt
        }
      });
      await sendVerificationEmail({ to: user.email, name: user.name, token }, tx);
      await writeAudit(tx, {
        actorUserId: user.id,
        actorType: 'SYSTEM',
        action: 'auth.verification_resent',
        entityType: 'USER',
        entityId: user.id,
        ipAddress: normalizeIpAddress(context?.ipAddress),
        userAgent: context?.userAgent ?? null
      });
    },
    { maxWait: 10000, timeout: 30000 }
  );
}

export async function requestPasswordReset(
  emailInput: string,
  context?: RequestContext
): Promise<void> {
  const parsed = emailOnlySchema.safeParse({ email: emailInput });
  if (!parsed.success) {
    throw new ValidationError('Enter a valid email address.', zodFieldErrors(parsed.error));
  }
  const email = parsed.data.email;
  const user = await getSystemPrisma().user.findUnique({ where: { email } });
  if (!user || !user.isActive) return;

  const token = generateOpaqueToken();
  const now = new Date();
  const expiresAt = addHours(now, env.EMAIL_TOKEN_TTL_HOURS);
  await withSystemTransaction(
    async (tx) => {
      await tx.authToken.updateMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET', consumedAt: null },
        data: { consumedAt: now }
      });
      await tx.authToken.create({
        data: {
          userId: user.id,
          identifier: user.email,
          purpose: 'PASSWORD_RESET',
          tokenHash: hashOpaqueToken(token),
          expiresAt
        }
      });
      await sendPasswordResetEmail({ to: user.email, name: user.name, token }, tx);
      await writeAudit(tx, {
        actorUserId: user.id,
        actorType: 'SYSTEM',
        action: 'auth.password_reset_requested',
        entityType: 'USER',
        entityId: user.id,
        ipAddress: normalizeIpAddress(context?.ipAddress),
        userAgent: context?.userAgent ?? null
      });
    },
    { maxWait: 10000, timeout: 30000 }
  );
}

export async function resetPassword(
  rawToken: string,
  newPassword: string,
  context?: RequestContext
): Promise<void> {
  const parsed = newPasswordSchema.safeParse({ newPassword });
  if (!parsed.success) {
    throw new ValidationError('Please choose a valid password.', zodFieldErrors(parsed.error));
  }
  if (!rawToken || rawToken.length < 20) {
    throw new AppError('INVALID_RESET_TOKEN', 'This password reset link is invalid or has expired. Request a new one.', {
      httpStatus: 400
    });
  }
  const tokenHash = hashOpaqueToken(rawToken);
  const passwordHash = await hashPassword(parsed.data.newPassword);
  const now = new Date();
  await withSystemTransaction(
    async (tx) => {
      const token = await tx.authToken.findUnique({ where: { tokenHash }, include: { user: true } });
      if (
        !token ||
        token.purpose !== 'PASSWORD_RESET' ||
        token.consumedAt ||
        token.expiresAt.getTime() <= now.getTime() ||
        !token.user.isActive
      ) {
        throw new AppError('INVALID_RESET_TOKEN', 'This password reset link is invalid or has expired. Request a new one.', {
          httpStatus: 400
        });
      }
      const consumed = await tx.authToken.updateMany({
        where: { id: token.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now }
      });
      if (consumed.count !== 1) {
        throw new AppError('INVALID_RESET_TOKEN', 'This password reset link has already been used. Request a new one.', {
          httpStatus: 400
        });
      }
      await tx.authToken.updateMany({
        where: { userId: token.userId, purpose: 'PASSWORD_RESET', consumedAt: null },
        data: { consumedAt: now }
      });
      await tx.user.update({
        where: { id: token.userId },
        data: {
          passwordHash,
          emailVerifiedAt: token.user.emailVerifiedAt ?? now
        }
      });
      await revokeAllSessionsForUser(tx, token.userId);
      await writeAudit(tx, {
        actorUserId: token.userId,
        actorType: 'USER',
        action: 'auth.password_reset',
        entityType: 'USER',
        entityId: token.userId,
        ipAddress: normalizeIpAddress(context?.ipAddress),
        userAgent: context?.userAgent ?? null
      });
    },
    { maxWait: 10000, timeout: 30000 }
  );
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  currentSessionId?: string | null
): Promise<{ revokedSessions: number }> {
  const parsed = newPasswordSchema.safeParse({ newPassword });
  if (!parsed.success) {
    const errors = zodFieldErrors(parsed.error);
    const renamed: Record<string, string> = {};
    for (const [key, value] of Object.entries(errors)) renamed[key === 'newPassword' ? 'newPassword' : key] = value;
    throw new ValidationError('Please choose a valid password.', renamed);
  }
  if (!currentPassword) {
    throw new ValidationError('Enter your current password.', { currentPassword: 'Enter your current password.' });
  }
  const user = await getSystemPrisma().user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) {
    throw new AppError('ACCOUNT_UNAVAILABLE', 'Your account is not available.', { httpStatus: 403 });
  }
  const currentValid = await verifyPassword(user.passwordHash, currentPassword);
  if (!currentValid) {
    throw new ValidationError('Your current password is incorrect.', {
      currentPassword: 'Your current password is incorrect.'
    });
  }
  if (await verifyPassword(user.passwordHash, parsed.data.newPassword)) {
    throw new ValidationError('Choose a password you have not used for this account.', {
      newPassword: 'Choose a password that is different from your current password.'
    });
  }

  const passwordHash = await hashPassword(parsed.data.newPassword);
  return withSystemTransaction(
    async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      const revokedSessions = await revokeAllSessionsForUser(tx, userId, currentSessionId);
      await writeAudit(tx, {
        actorUserId: userId,
        actorType: 'USER',
        action: 'auth.password_changed',
        entityType: 'USER',
        entityId: userId,
        afterData: { revokedSessions, keptCurrentSession: Boolean(currentSessionId) }
      });
      return { revokedSessions };
    },
    { maxWait: 10000, timeout: 30000 }
  );
}

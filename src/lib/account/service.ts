import { z } from 'zod';
import { getSystemPrisma, withSystemTransaction } from '../prisma';
import { writeAudit } from '../audit';
import { AppError, ValidationError } from '../errors';
import { isValidTimeZone, zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';

export type AccountProfileInput = {
  name: string;
  phone?: string | null;
  timezone?: string;
};

export type AccountProfileView = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  timezone: string;
  locale: string;
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
};

const profileSchema = z.object({
  name: requiredText(160, 'Name'),
  phone: optionalText(40, 'Phone'),
  timezone: z
    .string()
    .trim()
    .max(64, 'The time zone is too long.')
    .refine(isValidTimeZone, 'Enter a valid IANA time zone, for example Asia/Dhaka.')
    .optional()
});

function mapUser(user: {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  timezone: string;
  locale: string;
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}): AccountProfileView {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    timezone: user.timezone,
    locale: user.locale,
    emailVerifiedAt: user.emailVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt
  };
}

export async function getAccountProfile(userId: string): Promise<AccountProfileView> {
  const user = await getSystemPrisma().user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      phone: true,
      timezone: true,
      locale: true,
      emailVerifiedAt: true,
      lastLoginAt: true,
      createdAt: true,
      isActive: true
    }
  });
  if (!user || !user.isActive) {
    throw new AppError('ACCOUNT_UNAVAILABLE', 'Your account is not available.', { httpStatus: 403 });
  }
  return mapUser(user);
}

export async function updateAccountProfile(userId: string, input: AccountProfileInput): Promise<void> {
  const parsed = profileSchema.safeParse({
    name: input.name,
    phone: input.phone ?? '',
    timezone: input.timezone
  });
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  await withSystemTransaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw new AppError('ACCOUNT_UNAVAILABLE', 'Your account is not available.', { httpStatus: 403 });
    }
    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        name: data.name,
        phone: data.phone,
        timezone: data.timezone ?? user.timezone
      }
    });
    await writeAudit(tx, {
      actorUserId: userId,
      actorType: 'USER',
      action: 'auth.profile_updated',
      entityType: 'USER',
      entityId: userId,
      beforeData: { name: user.name, phone: user.phone, timezone: user.timezone },
      afterData: { name: updated.name, phone: updated.phone, timezone: updated.timezone }
    });
  });
}

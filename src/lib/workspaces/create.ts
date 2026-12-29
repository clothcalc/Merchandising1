import { z } from 'zod';
import { getSystemPrisma, withSystemTransaction } from '../prisma';
import { writeAudit } from '../audit';
import { AppError, ValidationError } from '../errors';
import { isValidTimeZone, zodFieldErrors } from '../validation';
import { optionalCountryCode, optionalText } from '../crm/shared';
import { provisionWorkspace } from './provision';

export type CreateCompanyWorkspaceInput = {
  name: string;
  legalName?: string | null;
  mode: 'FACTORY' | 'BUYING_HOUSE';
  countryCode?: string | null;
  baseCurrency: string;
  timezone: string;
};

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters for the company name.').max(200, 'Company name is too long.'),
  legalName: optionalText(200, 'Legal name'),
  mode: z.enum(['FACTORY', 'BUYING_HOUSE']),
  countryCode: optionalCountryCode,
  baseCurrency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Use a three-letter currency code, for example USD.')
    .transform((value) => value.toUpperCase()),
  timezone: z
    .string()
    .trim()
    .min(1, 'Enter a time zone.')
    .max(64, 'The time zone is too long.')
    .refine(isValidTimeZone, 'Enter a valid IANA time zone, for example Asia/Dhaka.')
});

export async function createCompanyWorkspace(
  userId: string,
  input: CreateCompanyWorkspaceInput
): Promise<{ workspaceId: string; workspaceName: string }> {
  const parsed = createWorkspaceSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  const user = await getSystemPrisma().user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, isActive: true, emailVerifiedAt: true }
  });
  if (!user || !user.isActive) {
    throw new AppError('ACCOUNT_UNAVAILABLE', 'Your account is not available.', { httpStatus: 403 });
  }
  if (!user.emailVerifiedAt) {
    throw new AppError('EMAIL_NOT_VERIFIED', 'Verify your email address before creating a company workspace.', {
      httpStatus: 403
    });
  }
  return withSystemTransaction(
    async (tx) => {
      const provisioned = await provisionWorkspace(tx, {
        type: 'COMPANY',
        mode: data.mode,
        name: data.name,
        legalName: data.legalName ?? data.name,
        ownerUserId: user.id,
        ownerEmail: user.email,
        countryCode: data.countryCode,
        baseCurrency: data.baseCurrency,
        timezone: data.timezone
      });
      await writeAudit(tx, {
        actorUserId: user.id,
        actorType: 'USER',
        action: 'auth.company_workspace_created',
        entityType: 'USER',
        entityId: user.id,
        afterData: { workspaceId: provisioned.workspaceId, mode: data.mode, planCode: provisioned.planCode }
      });
      return { workspaceId: provisioned.workspaceId, workspaceName: provisioned.workspaceName };
    },
    { maxWait: 10000, timeout: 60000 }
  );
}

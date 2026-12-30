import { z } from 'zod';
import type { Workspace } from 'gmms-prisma-sqlite';
import { withTenant } from '../prisma';
import { requireWorkspaceAccess } from '../auth/access';
import { writeAudit } from '../audit';
import { NotFoundError, ValidationError } from '../errors';
import { isValidTimeZone, zodFieldErrors } from '../validation';
import { requireUuid } from '../team/shared';
import { optionalCountryCode, optionalText } from '../crm/shared';
import { SUPPORTED_CURRENCIES } from '../merchandising/currencies';

export type WorkspaceSettingsInput = {
  name: string;
  legalName?: string | null;
  countryCode?: string | null;
  baseCurrency: string;
  timezone: string;
  billingEmail?: string | null;
};

export type WorkspaceSettingsView = {
  id: string;
  type: 'PERSONAL' | 'COMPANY';
  mode: 'FACTORY' | 'BUYING_HOUSE';
  status: string;
  slug: string;
  name: string;
  legalName: string | null;
  countryCode: string | null;
  baseCurrency: string;
  timezone: string;
  billingEmail: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const optionalBillingEmail = z.preprocess(
  (value) => {
    if (value === '' || value === null || value === undefined) return null;
    if (typeof value === 'string') return value.trim().toLowerCase();
    return value;
  },
  z.string().email('Enter a valid billing email address.').max(320, 'The billing email is too long.').nullable()
);

const settingsSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters for the workspace name.').max(200, 'Workspace name is too long.'),
  legalName: optionalText(200, 'Legal name'),
  countryCode: optionalCountryCode,
  baseCurrency: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine(
      (value) => (SUPPORTED_CURRENCIES as readonly string[]).includes(value),
      { message: 'Choose one of the supported currencies: ' + SUPPORTED_CURRENCIES.join(', ') + '.' }
    ),
  timezone: z
    .string()
    .trim()
    .min(1, 'Enter a time zone.')
    .max(64, 'The time zone is too long.')
    .refine(isValidTimeZone, 'Enter a valid IANA time zone, for example Asia/Dhaka.'),
  billingEmail: optionalBillingEmail
});

function parseSettings(input: WorkspaceSettingsInput): z.infer<typeof settingsSchema> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

function mapWorkspace(workspace: Workspace): WorkspaceSettingsView {
  return {
    id: workspace.id,
    type: workspace.type,
    mode: workspace.mode,
    status: workspace.status,
    slug: workspace.slug,
    name: workspace.name,
    legalName: workspace.legalName,
    countryCode: workspace.countryCode,
    baseCurrency: workspace.baseCurrency,
    timezone: workspace.timezone,
    billingEmail: workspace.billingEmail,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt
  };
}

function auditData(workspace: Workspace) {
  return {
    name: workspace.name,
    legalName: workspace.legalName,
    countryCode: workspace.countryCode,
    baseCurrency: workspace.baseCurrency,
    timezone: workspace.timezone,
    billingEmail: workspace.billingEmail,
    type: workspace.type,
    mode: workspace.mode,
    status: workspace.status
  };
}

export async function getWorkspaceSettings(userId: string, workspaceId: string): Promise<WorkspaceSettingsView> {
  requireUuid(workspaceId);
  await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'settings.read',
    mode: 'read'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const workspace = await tx.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new NotFoundError('The workspace could not be found.');
    return mapWorkspace(workspace);
  });
}

export async function updateWorkspaceSettings(
  userId: string,
  workspaceId: string,
  input: WorkspaceSettingsInput
): Promise<void> {
  requireUuid(workspaceId);
  await requireWorkspaceAccess(userId, workspaceId, {
    permission: 'settings.manage',
    mode: 'write'
  });
  const data = parseSettings(input);
  await withTenant(workspaceId, userId, async (tx) => {
    const workspace = await tx.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new NotFoundError('The workspace could not be found.');
    const updated = await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        name: data.name,
        legalName: data.legalName,
        countryCode: data.countryCode,
        baseCurrency: data.baseCurrency,
        timezone: data.timezone,
        billingEmail: data.billingEmail
      }
    });
    await writeAudit(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workspace.settings_updated',
      entityType: 'WORKSPACE',
      entityId: workspaceId,
      beforeData: auditData(workspace),
      afterData: auditData(updated)
    });
  });
}

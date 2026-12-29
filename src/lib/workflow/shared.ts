import { Prisma } from 'gmms-prisma-sqlite';
import { z } from 'zod';
import type { WorkspaceAccess } from '../auth/access';
import { requireWorkspaceAccess } from '../auth/access';
import { AppError, ConflictError, NotFoundError, PermissionError, SubscriptionAccessError } from '../errors';
import { getSystemPrisma } from '../prisma';
import { writeAudit } from '../audit';
import { isUuid } from '../validation';
import { requireUuid } from '../team/shared';

export type WorkspaceMode = 'FACTORY' | 'BUYING_HOUSE';
export type WorkflowAccessMode = 'read' | 'write' | 'newOrder';

export type WorkflowRequirement = {
  permission: string;
  feature: string;
  mode?: WorkflowAccessMode;
  workspaceMode?: WorkspaceMode;
  extraPermissions?: string[];
};

export function modeFeatureKey(mode: WorkspaceMode): string {
  return mode === 'FACTORY' ? 'mode.factory' : 'mode.buying_house';
}

export function assertModeFeatureEnabled(access: WorkspaceAccess): void {
  const key = modeFeatureKey(access.workspace.mode);
  if (!access.entitlement.features[key]?.enabled) {
    throw new SubscriptionAccessError(
      'The ' + access.workspace.mode.toLowerCase().replace('_', '-') + ' mode feature is not enabled on this workspace plan.',
      'FEATURE_NOT_ENABLED'
    );
  }
}

export async function requireWorkflowAccess(
  userId: string,
  workspaceId: string,
  requirement: WorkflowRequirement
): Promise<WorkspaceAccess> {
  requireUuid(workspaceId, 'The workspace could not be found.');
  const access = await requireWorkspaceAccess(userId, workspaceId, {
    permission: requirement.permission,
    feature: requirement.feature,
    mode: requirement.mode ?? 'read'
  });
  assertModeFeatureEnabled(access);
  for (const permission of requirement.extraPermissions ?? []) {
    if (!access.permissions.has(permission)) {
      throw new PermissionError('You do not have permission to perform this action.');
    }
  }
  if (requirement.workspaceMode && access.workspace.mode !== requirement.workspaceMode) {
    throw new AppError(
      'MODE_NOT_ALLOWED',
      requirement.workspaceMode === 'BUYING_HOUSE'
        ? 'This action is only available in buying-house workspaces.'
        : 'This action is only available in factory workspaces.',
      { httpStatus: 403 }
    );
  }
  return access;
}

export function hasPermission(access: WorkspaceAccess, permission: string): boolean {
  return access.permissions.has(permission);
}

export function toDecimal(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

export function formatAmount(value: Prisma.Decimal | string | number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const decimal = value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
  return decimal.toFixed(4).replace(/\.?0+$/, '') || '0';
}

export function round4(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

function preprocessNumber(value: unknown): unknown {
  if (value === '' || value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    return Number(trimmed);
  }
  return value;
}

function preprocessOptionalNumber(value: unknown): unknown {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    return Number(trimmed);
  }
  return value;
}

export function requiredNumber(
  label: string,
  options: { min?: number; max?: number; positive?: boolean } = {}
) {
  let schema = z.number({
    required_error: label + ' is required.',
    invalid_type_error: label + ' must be a number.'
  });
  if (options.positive) schema = schema.positive(label + ' must be greater than zero.');
  if (options.min !== undefined) schema = schema.min(options.min, label + ' must be at least ' + options.min + '.');
  if (options.max !== undefined) schema = schema.max(options.max, label + ' must not exceed ' + options.max + '.');
  return z.preprocess(preprocessNumber, schema);
}

export function optionalNumber(
  label: string,
  options: { min?: number; max?: number; positive?: boolean } = {}
) {
  let schema = z.number({ invalid_type_error: label + ' must be a number.' });
  if (options.positive) schema = schema.positive(label + ' must be greater than zero.');
  if (options.min !== undefined) schema = schema.min(options.min, label + ' must be at least ' + options.min + '.');
  if (options.max !== undefined) schema = schema.max(options.max, label + ' must not exceed ' + options.max + '.');
  return z.preprocess(preprocessOptionalNumber, schema.nullable());
}

export const requiredDate = (label: string) =>
  z.preprocess(
    (value) => {
      if (value === '' || value === null || value === undefined) return undefined;
      if (value instanceof Date) return value;
      if (typeof value === 'string') {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? value : parsed;
      }
      return value;
    },
    z.date({
      required_error: label + ' is required.',
      invalid_type_error: label + ' must be a valid date.'
    })
  );

export const optionalDateField = z.preprocess(
  (value) => {
    if (value === undefined) return undefined;
    if (value === '' || value === null) return null;
    if (value instanceof Date) return value;
    if (typeof value === 'string') {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? value : parsed;
    }
    return value;
  },
  z.date({ invalid_type_error: 'Enter a valid date.' }).nullable().optional()
);

export const currencyField = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'Use a three-letter currency code, for example USD.')
  .transform((value) => value.toUpperCase());

export const optionalCurrencyField = z.preprocess(
  (value) => (value === undefined ? undefined : value === '' || value === null ? null : value),
  z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Use a three-letter currency code, for example USD.')
    .transform((value) => value.toUpperCase())
    .nullable()
    .optional()
);

export function assertTransition(
  from: string,
  to: string,
  allowed: Record<string, readonly string[]>,
  entityLabel: string
): void {
  const nextStatuses = allowed[from] ?? [];
  if (!nextStatuses.includes(to)) {
    throw new ConflictError(
      entityLabel + ' cannot move from ' + from + ' to ' + to + '.',
      'INVALID_STATUS_TRANSITION'
    );
  }
}

export async function nextReference(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  kind: string,
  prefix: string,
  now: Date = new Date()
): Promise<string> {
  const year = now.getUTCFullYear();
  const key = kind + ':' + year;
  const sequence = await tx.numberSequence.upsert({
    where: { workspaceId_key: { workspaceId, key } },
    create: { workspaceId, key, nextValue: 1 },
    update: { nextValue: { increment: 1 } }
  });
  return prefix + '-' + year + '-' + String(sequence.nextValue).padStart(4, '0');
}

export type TimelineEventInput = {
  workspaceId: string;
  actorUserId?: string | null;
  inquiryId?: string | null;
  orderId?: string | null;
  productionOrderId?: string | null;
  eventType: string;
  title: string;
  summary?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  occurredAt?: Date;
  metadata?: Record<string, unknown> | null;
};

export async function writeTimelineEvent(tx: Prisma.TransactionClient, input: TimelineEventInput): Promise<void> {
  await tx.timelineEvent.create({
    data: {
      workspaceId: input.workspaceId,
      inquiryId: input.inquiryId ?? null,
      orderId: input.orderId ?? null,
      productionOrderId: input.productionOrderId ?? null,
      eventType: input.eventType,
      title: input.title,
      summary: input.summary ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      occurredAt: input.occurredAt ?? new Date(),
      actorUserId: input.actorUserId ?? null,
      metadata:
        input.metadata === undefined || input.metadata === null
          ? undefined
          : (input.metadata as Prisma.InputJsonValue)
    }
  });
}

export type WorkflowEventInput = TimelineEventInput & {
  action: string;
  beforeData?: unknown;
  afterData?: unknown;
};

export async function logWorkflowEvent(tx: Prisma.TransactionClient, input: WorkflowEventInput): Promise<void> {
  await writeAudit(tx, {
    workspaceId: input.workspaceId,
    actorUserId: input.actorUserId ?? null,
    action: input.action,
    entityType: input.entityType ?? 'WORKFLOW',
    entityId: input.entityId ?? null,
    beforeData: input.beforeData,
    afterData: input.afterData
  });
  await writeTimelineEvent(tx, input);
}

export function requireId(value: string, message = 'The requested record could not be found.'): string {
  requireUuid(value, message);
  return value;
}

export function normalizeOptionalText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export function parseStringArray(value: unknown): string[] | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    const items = value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
    return items.length > 0 ? Array.from(new Set(items)) : null;
  }
  if (typeof value === 'string') {
    const items = value
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    return items.length > 0 ? Array.from(new Set(items)) : null;
  }
  return null;
}

export function toIsoDate(value: Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function assertUuidList(value: string): string {
  if (!isUuid(value)) throw new NotFoundError('The requested record could not be found.');
  return value;
}

export type WorkspaceMemberOption = {
  id: string;
  name: string;
  email: string;
};

export async function listWorkspaceMemberOptions(workspaceId: string): Promise<WorkspaceMemberOption[]> {
  requireUuid(workspaceId, 'The workspace could not be found.');
  const memberships = await getSystemPrisma().workspaceMembership.findMany({
    where: { workspaceId, status: 'ACTIVE' },
    include: {
      user: { select: { id: true, name: true, email: true, isActive: true } }
    },
    orderBy: { createdAt: 'asc' }
  });
  return memberships
    .filter((membership) => membership.user.isActive)
    .map((membership) => ({
      id: membership.user.id,
      name: membership.user.name,
      email: membership.user.email
    }));
}

export async function getWorkspaceMemberNameMap(workspaceId: string): Promise<Map<string, string>> {
  const options = await listWorkspaceMemberOptions(workspaceId);
  return new Map(options.map((member) => [member.id, member.name]));
}

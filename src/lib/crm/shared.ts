import { z } from 'zod';
import type { WorkspaceAccess } from '../auth/access';
import { requireWorkspaceAccess } from '../auth/access';
import { PermissionError } from '../errors';

export type CrmStatusFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL';
export type CrmTargetType = 'BUYER' | 'FACTORY' | 'SUPPLIER';
export type CrmResource = 'buyer' | 'factory' | 'supplier' | 'contact' | 'communication';
export type CrmAccessMode = 'read' | 'write';

export type CrmListInput = {
  search?: string | null;
  status?: string | null;
  page?: number | string | null;
  pageSize?: number | string | null;
};

export type CrmListResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: CrmStatusFilter;
};

export const CRM_TARGET_RESOURCE: Record<CrmTargetType, 'buyer' | 'factory' | 'supplier'> = {
  BUYER: 'buyer',
  FACTORY: 'factory',
  SUPPLIER: 'supplier'
};

export function crmPermission(resource: CrmResource, action: string): string {
  return resource + '.' + action;
}

export function hasCrmPermission(access: WorkspaceAccess, resource: CrmResource, action: string): boolean {
  return access.permissions.has(crmPermission(resource, action));
}

export async function requireCrmAccess(
  userId: string,
  workspaceId: string,
  resource: CrmResource,
  action: string,
  mode: CrmAccessMode = 'read'
): Promise<WorkspaceAccess> {
  return requireWorkspaceAccess(userId, workspaceId, {
    permission: crmPermission(resource, action),
    feature: 'module.crm',
    mode
  });
}

export function normalizeCrmListInput(input?: CrmListInput): {
  search: string;
  status: CrmStatusFilter;
  page: number;
  pageSize: number;
} {
  const search = (input?.search ?? '').trim().slice(0, 100);
  const statusValue = (input?.status ?? 'ACTIVE').toUpperCase();
  const status: CrmStatusFilter =
    statusValue === 'ARCHIVED' || statusValue === 'ALL' ? statusValue : 'ACTIVE';
  const rawPage = Number(input?.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(input?.pageSize ?? 25);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.floor(rawPageSize), 1), 100) : 25;
  return { search, status, page, pageSize };
}

export function crmStatusWhere(status: CrmStatusFilter): { status?: 'ACTIVE' | 'ARCHIVED' } {
  if (status === 'ALL') return {};
  return { status };
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

export function isUniqueViolationOn(error: unknown, field: string): boolean {
  if (!isUniqueViolation(error)) return false;
  const meta = (error as { meta?: { target?: unknown } }).meta;
  const target = meta?.target;
  if (typeof target === 'string') return target.toLowerCase().includes(field.toLowerCase());
  if (Array.isArray(target)) return target.some((item) => String(item).toLowerCase().includes(field.toLowerCase()));
  // Prisma may not expose the target for manually-created partial unique indexes.
  const object = error as { meta?: { database_error?: unknown }; message?: unknown };
  const databaseError = object.meta?.database_error;
  if (typeof databaseError === 'string' && databaseError.toLowerCase().includes(field.toLowerCase())) return true;
  return typeof object.message === 'string' && object.message.toLowerCase().includes(field.toLowerCase());
}

export const requiredText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .min(1, label + ' is required.')
    .max(max, label + ' is too long.');

export const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, label + ' is too long.')
    .optional()
    .nullable()
    .transform((value) => (value === undefined ? undefined : value ? value : null));

export const optionalEmail = z
  .string()
  .trim()
  .email('Enter a valid email address.')
  .max(320, 'The email address is too long.')
  .optional()
  .nullable()
  .or(z.literal(''))
  .transform((value) => (value ? value.toLowerCase() : null));

export const optionalCountryCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code (for example, US or BD).')
  .optional()
  .nullable()
  .or(z.literal(''))
  .transform((value) => (value ? value.toUpperCase() : null));

export const optionalDate = z
  .preprocess((value) => {
    if (value === '' || value === null || value === undefined) return null;
    if (value instanceof Date) return value;
    if (typeof value === 'string') {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? value : parsed;
    }
    return value;
  }, z.date().nullable());

export const optionalCode = (max: number) =>
  z
    .string()
    .trim()
    .min(1, 'Code is required.')
    .max(max, 'Code is too long.')
    .transform((value) => value.toUpperCase());

export function clampPageAfterCount(total: number, page: number, pageSize: number): number {
  const maxPage = Math.max(1, Math.ceil(total / pageSize));
  return Math.min(page, maxPage);
}

export function targetReadPermission(targetType: CrmTargetType): string {
  return CRM_TARGET_RESOURCE[targetType] + '.read';
}

export function canReadTarget(access: WorkspaceAccess, targetType: CrmTargetType): boolean {
  return access.permissions.has(targetReadPermission(targetType));
}

export function assertCanReadTargets(access: WorkspaceAccess, targetTypes: CrmTargetType[]): void {
  for (const targetType of targetTypes) {
    if (!access.permissions.has(targetReadPermission(targetType))) {
      throw new PermissionError('You do not have permission to view the linked ' + targetType.toLowerCase() + ' records.');
    }
  }
}

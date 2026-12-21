import { canAccess, type WorkspaceAccess } from '../auth/access';

export function canWorkflowPage(
  access: WorkspaceAccess,
  permission: string,
  feature: string,
  mode: 'read' | 'write' | 'newOrder' = 'read',
  extraPermission?: string
): boolean {
  const modeFeature = access.workspace.mode === 'FACTORY' ? 'mode.factory' : 'mode.buying_house';
  if (!access.entitlement.features[modeFeature]?.enabled) return false;
  if (!canAccess(access, { permission, feature, mode })) return false;
  if (extraPermission && !access.permissions.has(extraPermission)) return false;
  return true;
}

export function canBuyingHouse(access: WorkspaceAccess): boolean {
  return access.workspace.mode === 'BUYING_HOUSE';
}

export function canFactory(access: WorkspaceAccess): boolean {
  return access.workspace.mode === 'FACTORY';
}

export function statusLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function isoDateInput(value: Date | string | null | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

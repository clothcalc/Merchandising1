import type { PlatformActivityEntry } from './workspaces';

export const PLATFORM_ACTIVITY_CSV_HEADERS = [
  'When (UTC)',
  'Actor type',
  'Actor name',
  'Actor email',
  'Action',
  'Entity type',
  'Entity ID',
  'Workspace',
  'Workspace ID',
  'Before',
  'After'
] as const;

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return '"' + value.replace(/"/g, '""') + '"';
  }
  return value;
}

function jsonCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  try {
    return typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Builds the CSV export for the global activity log. Values with commas,
 * quotes or line breaks are quoted per RFC 4180; a UTF-8 BOM helps Excel open
 * the file with the right encoding.
 */
export function buildPlatformActivityCsv(entries: PlatformActivityEntry[]): string {
  const lines = [PLATFORM_ACTIVITY_CSV_HEADERS.join(',')];
  for (const entry of entries) {
    lines.push(
      [
        entry.createdAt.toISOString(),
        entry.actorType,
        entry.actorName ?? '',
        entry.actorEmail ?? '',
        entry.action,
        entry.entityType,
        entry.entityId ?? '',
        entry.workspaceName ?? '',
        entry.workspaceId ?? '',
        jsonCell(entry.beforeData),
        jsonCell(entry.afterData)
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

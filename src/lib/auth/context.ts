export type RequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
};

export function normalizeIpAddress(value: string | null | undefined): string {
  const raw = (value ?? '').split(',')[0]?.trim() ?? '';
  if (!raw) return 'unknown';
  return raw.slice(0, 64);
}

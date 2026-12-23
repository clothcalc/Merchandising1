import { isUuid } from '../validation';

export type ReportPeriod = 'ALL' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
export type ReportGrouping = 'DAY' | 'WEEK' | 'MONTH';

export type ReportFilters = {
  from: string;
  to: string;
  buyerId: string;
  factoryId: string;
  merchandiserId: string;
  orderId: string;
  department: string;
  status: string;
  search: string;
};

export const REPORT_FILTER_KEYS = [
  'from',
  'to',
  'buyerId',
  'factoryId',
  'merchandiserId',
  'orderId',
  'department',
  'status',
  'search'
] as const;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function firstValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function normaliseDate(value: string): string {
  if (!DATE_PATTERN.test(value)) return '';
  const parsed = new Date(value + 'T00:00:00.000Z');
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10) === value ? value : '';
}

function normaliseUuid(value: string): string {
  return isUuid(value) ? value : '';
}

export type ReportFilterSource = Record<string, string | string[] | undefined>;

/**
 * Parses report filters from page search params or export query strings. Every
 * field is optional; unknown or malformed values are discarded so an invalid
 * filter can never widen a query accidentally.
 */
export function parseReportFilters(source: ReportFilterSource, defaults?: { from?: string; to?: string }): ReportFilters {
  const from = normaliseDate(firstValue(source.from)) || defaults?.from || '';
  const to = normaliseDate(firstValue(source.to)) || defaults?.to || '';
  return {
    from: from && to && from > to ? to : from,
    to: from && to && from > to ? from : to,
    buyerId: normaliseUuid(firstValue(source.buyerId)),
    factoryId: normaliseUuid(firstValue(source.factoryId)),
    merchandiserId: normaliseUuid(firstValue(source.merchandiserId)),
    orderId: normaliseUuid(firstValue(source.orderId)),
    department: firstValue(source.department).trim().slice(0, 80),
    status: firstValue(source.status).trim().slice(0, 60),
    search: firstValue(source.search).trim().slice(0, 120)
  };
}

/** Converts the parsed filters back into a query string for links and exports. */
export function reportFilterQuery(filters: ReportFilters, extra?: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const key of REPORT_FILTER_KEYS) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value) params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? '?' + query : '';
}

/** Inclusive UTC start of the range, or null when unbounded. */
export function rangeStart(filters: ReportFilters): Date | null {
  return filters.from ? new Date(filters.from + 'T00:00:00.000Z') : null;
}

/** Inclusive UTC end-of-day of the range, or null when unbounded. */
export function rangeEnd(filters: ReportFilters): Date | null {
  return filters.to ? new Date(filters.to + 'T23:59:59.999Z') : null;
}

export function hasDateRange(filters: ReportFilters): boolean {
  return Boolean(filters.from || filters.to);
}

export function hasAnyFilter(filters: ReportFilters): boolean {
  return REPORT_FILTER_KEYS.some((key) => Boolean(filters[key]));
}

/** Human-readable filter summary used in export headers and PDFs. */
export function describeFilters(filters: ReportFilters, labels: Record<string, string>): string[] {
  const parts: string[] = [];
  if (filters.from || filters.to) {
    parts.push('Period: ' + (filters.from || 'start') + ' to ' + (filters.to || 'today'));
  }
  const named: Array<[keyof ReportFilters, string]> = [
    ['buyerId', 'Buyer'],
    ['factoryId', 'Factory'],
    ['merchandiserId', 'Merchandiser'],
    ['orderId', 'Order'],
    ['department', 'Department'],
    ['status', 'Status'],
    ['search', 'Search']
  ];
  for (const [key, label] of named) {
    const value = filters[key];
    if (!value) continue;
    const resolved = labels[value] ?? value;
    parts.push(label + ': ' + resolved);
  }
  return parts.length > 0 ? parts : ['All records (no filters applied)'];
}

export function periodLabel(period: ReportPeriod): string {
  switch (period) {
    case 'DAY':
      return 'Today';
    case 'WEEK':
      return 'Last 7 days';
    case 'MONTH':
      return 'This month';
    case 'YEAR':
      return 'This year';
    default:
      return 'All time';
  }
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Preset ranges resolved against a workspace-local "today" string. */
export function presetRange(period: ReportPeriod, today: string): { from: string; to: string } {
  const base = new Date(today + 'T00:00:00.000Z');
  switch (period) {
    case 'DAY':
      return { from: today, to: today };
    case 'WEEK': {
      const start = new Date(base.getTime());
      start.setUTCDate(start.getUTCDate() - 6);
      return { from: isoDate(start), to: today };
    }
    case 'MONTH': {
      const start = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1));
      return { from: isoDate(start), to: today };
    }
    case 'YEAR': {
      const start = new Date(Date.UTC(base.getUTCFullYear(), 0, 1));
      return { from: isoDate(start), to: today };
    }
    default:
      return { from: '', to: '' };
  }
}

export function parseReportPeriod(value: string | string[] | undefined): ReportPeriod {
  const raw = firstValue(value).toUpperCase();
  if (raw === 'DAY' || raw === 'WEEK' || raw === 'MONTH' || raw === 'YEAR') return raw;
  return 'ALL';
}

export function parseReportGrouping(value: string | string[] | undefined, fallback: ReportGrouping): ReportGrouping {
  const raw = firstValue(value).toUpperCase();
  if (raw === 'DAY' || raw === 'WEEK' || raw === 'MONTH') return raw;
  return fallback;
}

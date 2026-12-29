/**
 * Helpers for reading dashboard data in one database round trip.
 *
 * Each dashboard group used to be a handful of Prisma queries. On the live
 * database one round trip costs about 150 ms and Prisma runs the statements of
 * a group in sequence, so the page spent seconds waiting on the wire. Batching
 * them inside a transaction does not help (Prisma still sends them one at a
 * time), so each group is now a single statement that returns jsonb built in
 * the shape the mappers already expect.
 *
 * Postgres renders jsonb timestamps as ISO strings, so the helpers below
 * restore Date objects before any mapper sees the rows.
 */
type JsonObject = Record<string, unknown>;

const DATE_KEY =
  /(At|Date|Dates|Deadline)$/;

/**
 * Postgres renders `timestamp` columns in jsonb as `2026-12-28T10:15:00.000Z`
 * and `date` columns as `2026-12-28`. Both have to come back as Date objects,
 * because the mappers call `toISOString()` on either kind.
 */
const TIMESTAMP_VALUE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DATE_ONLY_VALUE = /^\d{4}-\d{2}-\d{2}$/;

function reviveValue(key: string, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map((entry) => reviveValue('', entry));
  if (typeof value === 'object') return reviveObject(value as JsonObject);
  if (typeof value === 'string' && DATE_KEY.test(key)) {
    if (TIMESTAMP_VALUE.test(value)) return new Date(value);
    // A bare date has no time zone; pin it to UTC midnight so the value does
    // not shift by a day when the process runs west of Greenwich.
    if (DATE_ONLY_VALUE.test(value)) return new Date(`${value}T00:00:00.000Z`);
  }
  return value;
}

function reviveObject(row: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(row)) out[key] = reviveValue(key, value);
  return out;
}

/** jsonb array to typed rows, reviving Date objects for timestamp columns. */
export function asDatedRows<T>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => reviveObject(row as JsonObject)) as T[];
}

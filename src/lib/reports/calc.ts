import { daysBetweenDateStrings } from '../workflow/tna-calc';

export type CurrencyTotals = {
  currency: string;
  orderValue: number;
  orderQuantity: number;
  orderCount: number;
  invoicedValue: number;
  confirmedReceived: number;
  outstanding: number;
};

export type MoneyBucket = Map<string, number>;

const EPSILON = 1e-6;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object' && value !== null && 'toString' in value) {
    const parsed = Number(value.toString());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function emptyCurrencyTotals(currency: string): CurrencyTotals {
  return {
    currency,
    orderValue: 0,
    orderQuantity: 0,
    orderCount: 0,
    invoicedValue: 0,
    confirmedReceived: 0,
    outstanding: 0
  };
}

export function addCurrencyTotals(target: CurrencyTotals, delta: Partial<Omit<CurrencyTotals, 'currency'>>): void {
  target.orderValue = round2(target.orderValue + (delta.orderValue ?? 0));
  target.orderQuantity = round4(target.orderQuantity + (delta.orderQuantity ?? 0));
  target.orderCount += delta.orderCount ?? 0;
  target.invoicedValue = round2(target.invoicedValue + (delta.invoicedValue ?? 0));
  target.confirmedReceived = round2(target.confirmedReceived + (delta.confirmedReceived ?? 0));
  target.outstanding = round2(target.outstanding + (delta.outstanding ?? 0));
}

/**
 * Groups monetary totals by currency. Cross-currency totals are never summed;
 * this is the single place every report and export funnels money through.
 */
export class CurrencyAccumulator {
  private readonly buckets = new Map<string, CurrencyTotals>();

  add(currency: string | null | undefined, delta: Partial<Omit<CurrencyTotals, 'currency'>>): void {
    const key = (currency ?? '').trim().toUpperCase() || 'UNSPECIFIED';
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = emptyCurrencyTotals(key);
      this.buckets.set(key, bucket);
    }
    addCurrencyTotals(bucket, delta);
  }

  totals(): CurrencyTotals[] {
    return [...this.buckets.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  }

  isEmpty(): boolean {
    return this.buckets.size === 0;
  }
}

// ---------------------------------------------------------------------------
// Time bucketing for daily / weekly / monthly activity reports
// ---------------------------------------------------------------------------

export type ActivityGrouping = 'DAY' | 'WEEK' | 'MONTH';

/** ISO-ish week key: the Monday starting the week. */
export function weekStart(isoDate: string): string {
  const date = new Date(isoDate + 'T00:00:00.000Z');
  if (Number.isNaN(date.getTime())) return isoDate;
  const day = date.getUTCDay();
  const delta = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function bucketKey(isoDate: string, grouping: ActivityGrouping): string {
  if (!isoDate) return '';
  if (grouping === 'DAY') return isoDate;
  if (grouping === 'WEEK') return weekStart(isoDate);
  return isoDate.slice(0, 7);
}

export function bucketLabel(key: string, grouping: ActivityGrouping): string {
  if (!key) return 'Not dated';
  if (grouping === 'MONTH') {
    const date = new Date(key + '-01T00:00:00.000Z');
    if (Number.isNaN(date.getTime())) return key;
    return new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
  }
  if (grouping === 'WEEK') return 'Week of ' + key;
  return key;
}

export type BucketSeries = Array<{ key: string; label: string; count: number; quantity: number }>;

/**
 * Builds a continuous bucket series between two dates so gaps show as zero
 * instead of disappearing. Without a bounded range only observed keys appear.
 */
export function buildBucketSeries(
  entries: Array<{ date: string; count?: number; quantity?: number }>,
  grouping: ActivityGrouping,
  range?: { from: string; to: string }
): BucketSeries {
  const map = new Map<string, { count: number; quantity: number }>();
  for (const entry of entries) {
    const key = bucketKey(entry.date, grouping);
    if (!key) continue;
    const current = map.get(key) ?? { count: 0, quantity: 0 };
    current.count += entry.count ?? 1;
    current.quantity = round4(current.quantity + (entry.quantity ?? 0));
    map.set(key, current);
  }
  const keys = new Set(map.keys());
  if (range && range.from && range.to && range.from <= range.to) {
    const cursor = new Date(range.from + 'T00:00:00.000Z');
    const end = new Date(range.to + 'T00:00:00.000Z');
    let guard = 0;
    while (cursor.getTime() <= end.getTime() && guard < 4000) {
      keys.add(bucketKey(cursor.toISOString().slice(0, 10), grouping));
      if (grouping === 'DAY') cursor.setUTCDate(cursor.getUTCDate() + 1);
      else if (grouping === 'WEEK') cursor.setUTCDate(cursor.getUTCDate() + 7);
      else cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      guard += 1;
    }
  }
  return [...keys]
    .filter(Boolean)
    .sort()
    .map((key) => {
      const entry = map.get(key) ?? { count: 0, quantity: 0 };
      return { key, label: bucketLabel(key, grouping), count: entry.count, quantity: entry.quantity };
    });
}

// ---------------------------------------------------------------------------
// Delivery performance
// ---------------------------------------------------------------------------

export type DeliveryRecord = {
  orderId: string;
  orderNo: string;
  buyerName: string;
  factoryName: string | null;
  merchandiserName: string | null;
  dueDate: string | null;
  actualDate: string | null;
  shippedQuantity: number;
  orderedQuantity: number;
};

export type DeliveryPerformance = {
  totalOrders: number;
  shippedOrders: number;
  onTimeCount: number;
  lateCount: number;
  unknownCount: number;
  onTimePercent: number;
  averageDelayDays: number;
  worstDelayDays: number;
  totalShippedQuantity: number;
  totalOrderedQuantity: number;
  shipPercent: number;
};

/**
 * Compares each order's contractual date against its first confirmed shipment
 * date. Orders without a due date or without a shipment are counted separately
 * so the on-time percentage is never inflated by missing data.
 */
export function computeDeliveryPerformance(records: DeliveryRecord[]): DeliveryPerformance {
  let shippedOrders = 0;
  let onTime = 0;
  let late = 0;
  let unknown = 0;
  let delaySum = 0;
  let worst = 0;
  let shippedQuantity = 0;
  let orderedQuantity = 0;
  for (const record of records) {
    shippedQuantity += record.shippedQuantity;
    orderedQuantity += record.orderedQuantity;
    if (!record.actualDate || record.shippedQuantity <= EPSILON) continue;
    shippedOrders += 1;
    if (!record.dueDate) {
      unknown += 1;
      continue;
    }
    const delay = daysBetweenDateStrings(record.dueDate, record.actualDate);
    if (delay <= 0) {
      onTime += 1;
    } else {
      late += 1;
      delaySum += delay;
      if (delay > worst) worst = delay;
    }
  }
  const measured = onTime + late;
  return {
    totalOrders: records.length,
    shippedOrders,
    onTimeCount: onTime,
    lateCount: late,
    unknownCount: unknown,
    onTimePercent: measured > 0 ? round2((onTime / measured) * 100) : 0,
    averageDelayDays: late > 0 ? round2(delaySum / late) : 0,
    worstDelayDays: worst,
    totalShippedQuantity: round4(shippedQuantity),
    totalOrderedQuantity: round4(orderedQuantity),
    shipPercent: orderedQuantity > EPSILON ? round2((shippedQuantity / orderedQuantity) * 100) : 0
  };
}

/** Groups records by a key and returns sorted rows with quantity rollups. */
export function groupBy<T, K extends string>(
  items: T[],
  keyOf: (item: T) => K
): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

/** Safe percentage used by all rate-style report columns. */
export function percent(numerator: number, denominator: number): number {
  if (denominator <= EPSILON) return 0;
  return round2((numerator / denominator) * 100);
}

export function sumNumbers(values: number[]): number {
  return round4(values.reduce((total, value) => total + value, 0));
}

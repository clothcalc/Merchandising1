import { requireWorkspaceAccess } from '../auth/access';
import { withTenant } from '../prisma';
import { todayInTimeZone, daysBetweenDateStrings } from '../workflow/tna-calc';
import {
  CurrencyAccumulator,
  buildBucketSeries,
  computeDeliveryPerformance,
  percent,
  round2,
  round4,
  type ActivityGrouping,
  type DeliveryRecord
} from './calc';
import { getReportDefinition, isReportKey, REPORT_CATALOG, type ReportFamily } from './catalog';
import { rangeEnd, rangeStart, type ReportFilters, type ReportGrouping } from './filters';
import { loadReportContext, type OrderLite, type ReportContext } from './context';
import type { ReportBundle, ReportColumn, ReportRow, ReportTable } from './types';

const REPORT_FEATURE = 'module.reports';

export async function requireReportAccess(
  userId: string,
  workspaceId: string,
  permission = 'report.read',
  mode: 'read' | 'write' = 'read'
) {
  return requireWorkspaceAccess(userId, workspaceId, {
    permission,
    feature: REPORT_FEATURE,
    mode
  });
}

// ---------------------------------------------------------------------------
// Small formatting helpers shared by every report
// ---------------------------------------------------------------------------

function money(value: number): string {
  const fixed = round2(value).toFixed(2);
  const [whole, cents] = fixed.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + cents;
}

function moneyWithCurrency(currency: string, value: number): string {
  return currency + ' ' + money(value);
}

function quantity(value: number): string {
  const rounded = round4(value);
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

function rate(value: number): string {
  return round2(value).toFixed(2) + '%';
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

const OPEN_ORDER_STATUSES = ['CONFIRMED', 'ON_HOLD', 'IN_PRODUCTION', 'READY_TO_SHIP', 'PARTIALLY_SHIPPED'];
const CLOSED_APPROVAL_STATUSES = ['APPROVED', 'REJECTED', 'CANCELLED', 'WITHDRAWN'];
const CLOSED_SAMPLE_STATUSES = ['APPROVED', 'REJECTED', 'CANCELLED'];
const CLOSED_ACTIVITY_STATUSES = ['COMPLETED', 'SKIPPED'];

type DateRange = { from: string | null; to: string | null };

function dateRange(filters: ReportFilters): DateRange {
  return { from: filters.from || null, to: filters.to || null };
}

/**
 * Undated records are only kept when the caller has not narrowed the range:
 * once a period is applied a record with no date cannot be proven to belong to
 * it. The activity report deliberately bypasses this so its totals still
 * reconcile through the explicit "Not dated" bucket.
 */
function inRange(date: string | null, range: DateRange): boolean {
  if (!range.from && !range.to) return true;
  if (!date) return false;
  if (range.from && date < range.from) return false;
  if (range.to && date > range.to) return false;
  return true;
}

function formatDate(value: string | null): string {
  return value ?? '';
}

/** Effective date used by order-scoped reports: contractual delivery date. */
function orderDate(order: OrderLite): string | null {
  return order.deliveryDate ?? order.shipmentDate ?? order.createdAt;
}

function toDeliveryRecords(orders: OrderLite[]): DeliveryRecord[] {
  return orders.map((order) => ({
    orderId: order.id,
    orderNo: order.orderNo,
    buyerName: order.buyerName,
    factoryName: order.factoryName,
    merchandiserName: order.merchandiserName,
    dueDate: order.deliveryDate,
    actualDate: order.firstShipmentDate,
    shippedQuantity: order.shippedQuantity,
    orderedQuantity: order.quantity
  }));
}

function deliverySummaryItems(records: DeliveryRecord[], label = 'On-time shipment'): ReportTable['summary'] {
  const performance = computeDeliveryPerformance(records);
  return [
    { label: 'Orders measured', value: quantity(performance.totalOrders) },
    { label: 'Shipped orders', value: quantity(performance.shippedOrders) },
    { label: label, value: rate(performance.onTimePercent), tone: performance.onTimePercent >= 90 ? 'good' : performance.onTimePercent >= 70 ? 'warn' : 'bad' },
    { label: 'Late orders', value: quantity(performance.lateCount), tone: performance.lateCount === 0 ? 'good' : 'warn' },
    { label: 'Average delay (days)', value: String(performance.averageDelayDays) },
    { label: 'Worst delay (days)', value: String(performance.worstDelayDays), tone: performance.worstDelayDays > 14 ? 'bad' : 'default' },
    { label: 'Shipped quantity', value: quantity(performance.totalShippedQuantity) },
    { label: 'Shipment completion', value: rate(performance.shipPercent) }
  ];
}

function currencySummary(accumulator: CurrencyAccumulator): ReportTable['summary'] {
  return accumulator.totals().map((totals) => ({
    label: totals.currency + ' order value',
    value: money(totals.orderValue)
  }));
}

function buildTable(input: {
  key: string;
  title: string;
  dateBasis: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  summary: ReportTable['summary'];
  currencyTotals: ReportTable['currencyTotals'];
  emptyMessage: string;
}): ReportTable {
  return {
    key: input.key,
    title: input.title,
    dateBasis: input.dateBasis,
    columns: input.columns,
    rows: input.rows,
    summary: input.summary,
    currencyTotals: input.currencyTotals,
    emptyMessage: input.emptyMessage
  };
}

// ---------------------------------------------------------------------------
// Management reports
// ---------------------------------------------------------------------------

function buyerWiseReport(context: ReportContext, range: DateRange): ReportTable {
  const orders = context.orders.filter((order) => inRange(orderDate(order), range));
  const groups = new Map<string, OrderLite[]>();
  for (const order of orders) {
    const key = order.buyerId + '|' + order.currency;
    const list = groups.get(key);
    if (list) list.push(order);
    else groups.set(key, [order]);
  }
  const lines = new CurrencyAccumulator();
  const rows: ReportRow[] = [];
  for (const groupOrders of groups.values()) {
    const first = groupOrders[0];
    const performance = computeDeliveryPerformance(toDeliveryRecords(groupOrders));
    const orderValue = round2(groupOrders.reduce((total, order) => total + order.orderValue, 0));
    const orderedQuantity = round4(groupOrders.reduce((total, order) => total + order.quantity, 0));
    lines.add(first.currency, {
      orderValue,
      orderQuantity: orderedQuantity,
      orderCount: groupOrders.length
    });
    rows.push({
      buyer: first.buyerName,
      country: first.buyerCountry ?? '',
      currency: first.currency,
      orders: groupOrders.length,
      orderedQuantity,
      orderValue,
      shippedQuantity: performance.totalShippedQuantity,
      onTimePercent: performance.onTimePercent,
      lateOrders: performance.lateCount,
      openOrders: groupOrders.filter((order) => OPEN_ORDER_STATUSES.includes(order.status)).length
    });
  }
  rows.sort((a, b) => Number(b.orderValue) - Number(a.orderValue));
  const totals = lines.totals();
  return buildTable({
    key: 'buyer-wise',
    title: 'Buyer-wise performance',
    dateBasis: 'Order delivery date',
    columns: [
      { key: 'buyer', label: 'Buyer', width: 3.2 },
      { key: 'country', label: 'Country', width: 1 },
      { key: 'currency', label: 'Currency', width: 1 },
      { key: 'orders', label: 'Orders', width: 1, align: 'right', kind: 'number' },
      { key: 'orderedQuantity', label: 'Ordered qty', width: 1.6, align: 'right', kind: 'quantity' },
      { key: 'orderValue', label: 'Order value', width: 1.8, align: 'right', kind: 'money' },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.6, align: 'right', kind: 'quantity' },
      { key: 'onTimePercent', label: 'On-time %', width: 1.2, align: 'right', kind: 'percent' },
      { key: 'lateOrders', label: 'Late orders', width: 1.1, align: 'right', kind: 'number' },
      { key: 'openOrders', label: 'Open orders', width: 1.1, align: 'right', kind: 'number' }
    ],
    rows,
    summary: [
      { label: 'Buyers', value: quantity(groups.size) },
      { label: 'Orders', value: quantity(orders.length) },
      ...currencySummary(lines)
    ],
    currencyTotals: totals,
    emptyMessage: 'No orders match the selected filters.'
  });
}

function factoryWiseReport(context: ReportContext, range: DateRange): ReportTable {
  const productionOrders = context.productionOrders.filter((row) =>
    inRange(row.deliveryDate ?? row.shipmentDate, range)
  );
  const groups = new Map<string, typeof productionOrders>();
  for (const row of productionOrders) {
    const key = row.factoryId + '|' + row.currency;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const lines = new CurrencyAccumulator();
  const rows: ReportRow[] = [];
  for (const groupRows of groups.values()) {
    const first = groupRows[0];
    const orderQuantity = round4(groupRows.reduce((total, row) => total + row.quantity, 0));
    const value = round2(groupRows.reduce((total, row) => total + row.quantity * row.unitPrice, 0));
    const shipped = round4(groupRows.reduce((total, row) => total + row.shippedQuantity, 0));
    const produced = round4(groupRows.reduce((total, row) => total + row.producedQuantity, 0));
    const late = groupRows.filter((row) => row.late).length;
    lines.add(first.currency, {
      orderValue: value,
      orderQuantity,
      orderCount: groupRows.length
    });
    rows.push({
      factory: first.factoryName,
      productionOrders: groupRows.length,
      currency: first.currency,
      quantity: orderQuantity,
      value,
      shippedQuantity: shipped,
      producedQuantity: produced,
      lateOrders: late,
      progressPercent: orderQuantity > 0 ? percent(produced, orderQuantity) : 0
    });
  }
  rows.sort((a, b) => Number(b.value) - Number(a.value));
  return buildTable({
    key: 'factory-wise',
    title: 'Factory-wise performance',
    dateBasis: 'Production order delivery date',
    columns: [
      { key: 'factory', label: 'Factory', width: 3.2 },
      { key: 'productionOrders', label: 'Production orders', width: 1.4, align: 'right', kind: 'number' },
      { key: 'currency', label: 'Currency', width: 1 },
      { key: 'quantity', label: 'Quantity', width: 1.6, align: 'right', kind: 'quantity' },
      { key: 'value', label: 'Value', width: 1.8, align: 'right', kind: 'money' },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.6, align: 'right', kind: 'quantity' },
      { key: 'producedQuantity', label: 'Produced qty', width: 1.6, align: 'right', kind: 'quantity' },
      { key: 'progressPercent', label: 'Progress %', width: 1.2, align: 'right', kind: 'percent' },
      { key: 'lateOrders', label: 'Late POs', width: 1.1, align: 'right', kind: 'number' }
    ],
    rows,
    summary: [
      { label: 'Factories', value: quantity(groups.size) },
      { label: 'Production orders', value: quantity(productionOrders.length) },
      { label: 'Late production orders', value: quantity(productionOrders.filter((row) => row.late).length) },
      ...currencySummary(lines)
    ],
    currencyTotals: lines.totals(),
    emptyMessage: 'No production orders match the selected filters.'
  });
}

function merchandiserPerformanceReport(context: ReportContext, range: DateRange): ReportTable {
  const orders = context.orders.filter((order) => inRange(orderDate(order), range));
  const overdueByOrder = new Map<string, number>();
  for (const activity of context.activities) {
    if (activity.derivedStatus !== 'OVERDUE') continue;
    overdueByOrder.set(activity.orderId, (overdueByOrder.get(activity.orderId) ?? 0) + 1);
  }
  const groups = new Map<string, OrderLite[]>();
  for (const order of orders) {
    const list = groups.get(order.merchandiserId);
    if (list) list.push(order);
    else groups.set(order.merchandiserId, [order]);
  }
  const rows: ReportRow[] = [];
  for (const groupOrders of groups.values()) {
    const performance = computeDeliveryPerformance(toDeliveryRecords(groupOrders));
    const openOrders = groupOrders.filter((order) => OPEN_ORDER_STATUSES.includes(order.status)).length;
    const delayedOrders = groupOrders.filter((order) => order.overdue).length;
    const overdueActivities = groupOrders.reduce(
      (total, order) => total + (overdueByOrder.get(order.id) ?? 0),
      0
    );
    rows.push({
      merchandiser: groupOrders[0].merchandiserName,
      orders: groupOrders.length,
      openOrders,
      delayedOrders,
      overdueActivities,
      onTimePercent: performance.onTimePercent,
      averageDelayDays: performance.averageDelayDays
    });
  }
  rows.sort((a, b) => Number(b.orders) - Number(a.orders));
  return buildTable({
    key: 'merchandiser-performance',
    title: 'Merchandiser performance',
    dateBasis: 'Order delivery date',
    columns: [
      { key: 'merchandiser', label: 'Merchandiser', width: 3 },
      { key: 'orders', label: 'Orders', width: 1, align: 'right', kind: 'number' },
      { key: 'openOrders', label: 'Open orders', width: 1.2, align: 'right', kind: 'number' },
      { key: 'delayedOrders', label: 'Delayed orders', width: 1.4, align: 'right', kind: 'number' },
      { key: 'overdueActivities', label: 'Overdue T&A', width: 1.3, align: 'right', kind: 'number' },
      { key: 'onTimePercent', label: 'On-time %', width: 1.2, align: 'right', kind: 'percent' },
      { key: 'averageDelayDays', label: 'Avg delay (days)', width: 1.5, align: 'right', kind: 'number' }
    ],
    rows,
    summary: [
      { label: 'Merchandisers', value: quantity(groups.size) },
      { label: 'Orders', value: quantity(orders.length) },
      { label: 'Delayed orders', value: quantity(orders.filter((order) => order.overdue).length), tone: 'warn' },
      {
        label: 'Overdue T&A',
        value: quantity(context.activities.filter((activity) => activity.derivedStatus === 'OVERDUE').length),
        tone: 'bad'
      }
    ],
    currencyTotals: [],
    emptyMessage: 'No orders match the selected filters.'
  });
}

function deliveryPerformanceReport(context: ReportContext, range: DateRange): ReportTable {
  const orders = context.orders.filter((order) => inRange(orderDate(order), range));
  const records = toDeliveryRecords(orders);
  const rows: ReportRow[] = orders.map((order) => {
    const delay =
      order.deliveryDate && order.firstShipmentDate
        ? daysBetweenDateStrings(order.deliveryDate, order.firstShipmentDate)
        : null;
    return {
      orderNo: order.orderNo,
      buyer: order.buyerName,
      factory: order.factoryName ?? '',
      merchandiser: order.merchandiserName,
      dueDate: formatDate(order.deliveryDate),
      shippedDate: formatDate(order.firstShipmentDate),
      delayDays: delay === null ? '' : delay,
      shippedQuantity: order.shippedQuantity,
      orderedQuantity: order.quantity,
      status: titleCase(order.status)
    };
  });
  rows.sort((a, b) => Number(b.delayDays || 0) - Number(a.delayDays || 0));
  return buildTable({
    key: 'delivery-performance',
    title: 'Delivery performance',
    dateBasis: 'Order delivery date',
    columns: [
      { key: 'orderNo', label: 'Order', width: 1.9 },
      { key: 'buyer', label: 'Buyer', width: 2.4 },
      { key: 'factory', label: 'Factory', width: 2.2 },
      { key: 'merchandiser', label: 'Merchandiser', width: 2 },
      { key: 'dueDate', label: 'Due date', width: 1.3, kind: 'date' },
      { key: 'shippedDate', label: 'Shipped date', width: 1.3, kind: 'date' },
      { key: 'delayDays', label: 'Delay (days)', width: 1.2, align: 'right', kind: 'number' },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.4, align: 'right', kind: 'quantity' },
      { key: 'orderedQuantity', label: 'Ordered qty', width: 1.4, align: 'right', kind: 'quantity' },
      { key: 'status', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: deliverySummaryItems(records),
    currencyTotals: [],
    emptyMessage: 'No orders match the selected filters.'
  });
}

function distressedOrdersReport(context: ReportContext, range: DateRange): ReportTable {
  const orders = context.orders.filter((order) => inRange(orderDate(order), range));
  const distressed = orders
    .filter((order) => order.status !== 'CANCELLED')
    .filter((order) => order.overdue || (order.open && order.overdueActivities > 0))
    .map((order) => {
      const overdueDays = order.deliveryDate ? daysBetweenDateStrings(order.deliveryDate, context.today) : 0;
      return { order, overdueDays };
    })
    .sort((a, b) => b.overdueDays - a.overdueDays);
  const rows: ReportRow[] = distressed.map(({ order, overdueDays }) => ({
    orderNo: order.orderNo,
    buyer: order.buyerName,
    factory: order.factoryName ?? '',
    dueDate: formatDate(order.deliveryDate),
    shippedDate: formatDate(order.firstShipmentDate),
    overdueDays,
    blockingActivities: order.overdueActivities,
    shippedQuantity: order.shippedQuantity,
    orderedQuantity: order.quantity,
    status: titleCase(order.status)
  }));
  const missed = distressed.filter((item) => item.overdueDays > 0).length;
  return buildTable({
    key: 'distressed-orders',
    title: 'Delayed and at-risk orders',
    dateBasis: 'Order delivery date',
    columns: [
      { key: 'orderNo', label: 'Order', width: 1.9 },
      { key: 'buyer', label: 'Buyer', width: 2.4 },
      { key: 'factory', label: 'Factory', width: 2.2 },
      { key: 'dueDate', label: 'Due date', width: 1.3, kind: 'date' },
      { key: 'shippedDate', label: 'Shipped date', width: 1.3, kind: 'date' },
      { key: 'overdueDays', label: 'Overdue days', width: 1.3, align: 'right', kind: 'number' },
      { key: 'blockingActivities', label: 'Blocking T&A', width: 1.4, align: 'right', kind: 'number' },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.3, align: 'right', kind: 'quantity' },
      { key: 'status', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'At-risk orders', value: quantity(distressed.length), tone: 'warn' },
      { label: 'Past contract date', value: quantity(missed), tone: 'bad' },
      {
        label: 'Blocking T&A',
        value: quantity(distressed.reduce((total, item) => total + item.order.overdueActivities, 0)),
        tone: 'bad'
      },
      {
        label: 'Worst overdue',
        value: distressed.length > 0 ? String(distressed[0].overdueDays) + ' days' : '0 days'
      }
    ],
    currencyTotals: [],
    emptyMessage: 'No delayed or at-risk orders in this period.'
  });
}

function pendingTnaReport(context: ReportContext, range: DateRange): ReportTable {
  const activities = context.activities
    .filter((activity) => !CLOSED_ACTIVITY_STATUSES.includes(activity.status))
    .filter((activity) => inRange(activity.effectiveDate, range))
    .sort((a, b) => {
      if (a.derivedStatus === 'OVERDUE' && b.derivedStatus !== 'OVERDUE') return -1;
      if (b.derivedStatus === 'OVERDUE' && a.derivedStatus !== 'OVERDUE') return 1;
      return (a.effectiveDate ?? '9999').localeCompare(b.effectiveDate ?? '9999');
    });
  const rows: ReportRow[] = activities.map((activity) => ({
    orderNo: activity.orderNo,
    code: activity.code,
    activity: activity.name,
    department: activity.department,
    section: activity.section,
    effectiveDate: formatDate(activity.effectiveDate),
    overdueDays: activity.overdueDays,
    priority: titleCase(activity.priority),
    responsible: activity.responsibleName ?? '',
    derivedStatus: titleCase(activity.derivedStatus),
    status: titleCase(activity.status)
  }));
  const overdue = activities.filter((activity) => activity.derivedStatus === 'OVERDUE');
  return buildTable({
    key: 'pending-tna',
    title: 'Pending T&A activities',
    dateBasis: 'Effective planned date',
    columns: [
      { key: 'orderNo', label: 'Order', width: 1.8 },
      { key: 'code', label: 'Code', width: 1.2 },
      { key: 'activity', label: 'Activity', width: 3 },
      { key: 'department', label: 'Department', width: 1.5 },
      { key: 'effectiveDate', label: 'Effective', width: 1.3, kind: 'date' },
      { key: 'overdueDays', label: 'Overdue days', width: 1.3, align: 'right', kind: 'number' },
      { key: 'priority', label: 'Priority', width: 1.2 },
      { key: 'responsible', label: 'Responsible', width: 1.8 },
      { key: 'derivedStatus', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Open activities', value: quantity(activities.length) },
      { label: 'Overdue', value: quantity(overdue.length), tone: overdue.length > 0 ? 'bad' : 'good' },
      {
        label: 'Due today',
        value: quantity(activities.filter((activity) => activity.derivedStatus === 'DUE_TODAY').length),
        tone: 'warn'
      },
      {
        label: 'Critical overdue',
        value: quantity(
          overdue.filter((activity) => activity.priority === 'CRITICAL' || activity.priority === 'HIGH').length
        )
      }
    ],
    currencyTotals: [],
    emptyMessage: 'No pending T&A activities in this period.'
  });
}

// ---------------------------------------------------------------------------
// Merchandising reports
// ---------------------------------------------------------------------------

function activityReport(context: ReportContext, range: DateRange): ReportTable {
  const grouping: ActivityGrouping = context.grouping as ActivityGrouping;
  type Series = 'samples' | 'fabric' | 'trim' | 'reports' | 'shipments';
  const seriesDates: Record<Series, Array<{ date: string; count: number; quantity: number }>> = {
    samples: context.samples.map((sample) => ({ date: sample.requestDate ?? '', count: 1, quantity: 0 })),
    fabric: context.materials
      .filter((material) => material.type === 'FABRIC')
      .map((material) => ({ date: material.requiredInHouseDate ?? '', count: 1, quantity: 0 })),
    trim: context.materials
      .filter((material) => material.type === 'TRIM')
      .map((material) => ({ date: material.requiredInHouseDate ?? '', count: 1, quantity: 0 })),
    reports: context.dailyReports.map((report) => ({
      date: report.reportDate,
      count: 1,
      quantity: report.actualQuantity
    })),
    shipments: context.shipments
      .filter((shipment) => !shipment.cancelled)
      .map((shipment) => ({ date: shipment.actualDate ?? shipment.etd ?? '', count: 1, quantity: shipment.shippedQuantity }))
  };
  const series = {} as Record<Series, ReturnType<typeof buildBucketSeries>>;
  for (const key of Object.keys(seriesDates) as Series[]) {
    series[key] = buildBucketSeries(
      seriesDates[key],
      grouping,
      range.from && range.to ? { from: range.from, to: range.to } : undefined
    );
  }
  const bucketKeys = new Set<string>();
  for (const key of Object.keys(series) as Series[]) {
    for (const entry of series[key]) bucketKeys.add(entry.key);
  }
  const ordered = [...bucketKeys].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  const labelFor = (key: string): string => {
    for (const seriesKey of Object.keys(series) as Series[]) {
      const match = series[seriesKey].find((entry) => entry.key === key);
      if (match) return match.label;
    }
    return key;
  };
  const valueAt = (seriesKey: Series, key: string): ReturnType<typeof round4> => {
    const match = series[seriesKey].find((entry) => entry.key === key);
    return match ? match.quantity || match.count : 0;
  };
  const rows: ReportRow[] = ordered.map((key) => ({
    period: labelFor(key),
    samples: valueAt('samples', key),
    fabricBookings: valueAt('fabric', key),
    trimBookings: valueAt('trim', key),
    productionReports: series.reports.find((entry) => entry.key === key)?.count ?? 0,
    producedQuantity: round4(series.reports.find((entry) => entry.key === key)?.quantity ?? 0),
    shipments: series.shipments.find((entry) => entry.key === key)?.count ?? 0,
    shippedQuantity: round4(series.shipments.find((entry) => entry.key === key)?.quantity ?? 0)
  }));
  return buildTable({
    key: 'activity',
    title: 'Merchandising activity',
    dateBasis: 'Natural date of each record (' + titleCase(grouping) + ' grouping)',
    columns: [
      { key: 'period', label: 'Period', width: 2 },
      { key: 'samples', label: 'Samples', width: 1, align: 'right', kind: 'number' },
      { key: 'fabricBookings', label: 'Fabric bookings', width: 1.5, align: 'right', kind: 'number' },
      { key: 'trimBookings', label: 'Trim bookings', width: 1.4, align: 'right', kind: 'number' },
      { key: 'productionReports', label: 'Production reports', width: 1.6, align: 'right', kind: 'number' },
      { key: 'producedQuantity', label: 'Produced qty', width: 1.5, align: 'right', kind: 'quantity' },
      { key: 'shipments', label: 'Shipments', width: 1.2, align: 'right', kind: 'number' },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.4, align: 'right', kind: 'quantity' }
    ],
    rows,
    summary: [
      { label: 'Samples', value: quantity(context.samples.length) },
      { label: 'Fabric bookings', value: quantity(context.materials.filter((m) => m.type === 'FABRIC').length) },
      { label: 'Trim bookings', value: quantity(context.materials.filter((m) => m.type === 'TRIM').length) },
      { label: 'Production reports', value: quantity(context.dailyReports.length) },
      {
        label: 'Produced quantity',
        value: quantity(round4(context.dailyReports.reduce((total, report) => total + report.actualQuantity, 0)))
      },
      {
        label: 'Shipments',
        value: quantity(context.shipments.filter((shipment) => !shipment.cancelled).length)
      }
    ],
    currencyTotals: [],
    emptyMessage: 'No activity recorded in this period.'
  });
}

function pendingApprovalsReport(context: ReportContext, range: DateRange): ReportTable {
  const approvals = context.approvals
    .filter((approval) => !CLOSED_APPROVAL_STATUSES.includes(approval.status))
    .filter((approval) => inRange(approval.deadline, range))
    .sort((a, b) => b.overdueDays - a.overdueDays || b.ageDays - a.ageDays);
  const rows: ReportRow[] = approvals.map((approval) => ({
    approvalNo: approval.approvalNo,
    type: titleCase(approval.type),
    title: approval.title,
    orderNo: approval.orderNo,
    deadline: formatDate(approval.deadline),
    ageDays: approval.ageDays,
    overdue: approval.isOverdue ? 'Yes' : 'No',
    status: titleCase(approval.status)
  }));
  const overdue = approvals.filter((approval) => approval.isOverdue);
  return buildTable({
    key: 'pending-approvals',
    title: 'Pending buyer approvals',
    dateBasis: 'Approval deadline',
    columns: [
      { key: 'approvalNo', label: 'Approval', width: 1.8 },
      { key: 'type', label: 'Type', width: 1.3 },
      { key: 'title', label: 'Title', width: 3.4 },
      { key: 'orderNo', label: 'Order', width: 1.8 },
      { key: 'deadline', label: 'Deadline', width: 1.3, kind: 'date' },
      { key: 'ageDays', label: 'Age (days)', width: 1.2, align: 'right', kind: 'number' },
      { key: 'overdue', label: 'Overdue', width: 1 },
      { key: 'status', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Awaiting decision', value: quantity(approvals.length) },
      { label: 'Overdue', value: quantity(overdue.length), tone: overdue.length > 0 ? 'bad' : 'good' },
      {
        label: 'Oldest (days)',
        value: approvals.length > 0 ? String(Math.max(...approvals.map((approval) => approval.ageDays))) : '0'
      },
      {
        label: 'Average age (days)',
        value:
          approvals.length > 0
            ? String(round2(approvals.reduce((total, approval) => total + approval.ageDays, 0) / approvals.length))
            : '0'
      }
    ],
    currencyTotals: [],
    emptyMessage: 'No approvals are awaiting a buyer decision.'
  });
}

function sampleStatusReport(context: ReportContext, range: DateRange): ReportTable {
  const samples = context.samples
    .filter((sample) => inRange(sample.requestDate, range))
    .sort((a, b) => b.ageDays - a.ageDays);
  const rows: ReportRow[] = samples.map((sample) => ({
    sampleNo: sample.sampleNo,
    title: sample.title,
    orderNo: sample.orderNo,
    category: titleCase(sample.category),
    revision: sample.revisionNo,
    requestDate: formatDate(sample.requestDate),
    dueDate: formatDate(sample.dueDate),
    ageDays: sample.ageDays,
    overdueDays: sample.overdueDays,
    status: titleCase(sample.status)
  }));
  const open = samples.filter((sample) => !CLOSED_SAMPLE_STATUSES.includes(sample.status));
  const overdue = samples.filter((sample) => sample.isOverdue);
  return buildTable({
    key: 'sample-status',
    title: 'Sample status',
    dateBasis: 'Sample request date',
    columns: [
      { key: 'sampleNo', label: 'Sample', width: 1.8 },
      { key: 'title', label: 'Title', width: 3.4 },
      { key: 'orderNo', label: 'Order', width: 1.8 },
      { key: 'category', label: 'Category', width: 1.4 },
      { key: 'revision', label: 'Revision', width: 1, align: 'right', kind: 'number' },
      { key: 'requestDate', label: 'Requested', width: 1.3, kind: 'date' },
      { key: 'dueDate', label: 'Due', width: 1.3, kind: 'date' },
      { key: 'ageDays', label: 'Age (days)', width: 1.2, align: 'right', kind: 'number' },
      { key: 'status', label: 'Status', width: 1.4, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Samples', value: quantity(samples.length) },
      { label: 'Open', value: quantity(open.length) },
      { label: 'Overdue', value: quantity(overdue.length), tone: overdue.length > 0 ? 'bad' : 'good' },
      { label: 'Approved', value: quantity(samples.filter((sample) => sample.status === 'APPROVED').length), tone: 'good' }
    ],
    currencyTotals: [],
    emptyMessage: 'No samples in this period.'
  });
}

function materialStatusReport(context: ReportContext, range: DateRange): ReportTable {
  const materials = context.materials
    .filter((material) => inRange(material.requiredInHouseDate, range))
    .sort((a, b) => (a.requiredInHouseDate ?? '9999').localeCompare(b.requiredInHouseDate ?? '9999'));
  const rows: ReportRow[] = materials.map((material) => ({
    reference: material.reference,
    type: material.typeLabel,
    itemName: material.itemName,
    orderNo: material.orderNo,
    requiredQuantity: material.requiredQuantity,
    acceptedQuantity: material.acceptedQuantity,
    shortageQuantity: material.shortageQuantity,
    unit: material.unit,
    requiredInHouseDate: formatDate(material.requiredInHouseDate),
    overdue: material.isOverdue ? 'Yes' : 'No',
    status: titleCase(material.status)
  }));
  const overdue = materials.filter((material) => material.isOverdue);
  const shortage = round4(materials.reduce((total, material) => total + material.shortageQuantity, 0));
  return buildTable({
    key: 'material-status',
    title: 'Fabric and trims status',
    dateBasis: 'Required in-house date',
    columns: [
      { key: 'reference', label: 'Booking', width: 1.9 },
      { key: 'type', label: 'Type', width: 1.1 },
      { key: 'itemName', label: 'Item', width: 3 },
      { key: 'orderNo', label: 'Order', width: 1.7 },
      { key: 'requiredQuantity', label: 'Required', width: 1.3, align: 'right', kind: 'quantity' },
      { key: 'acceptedQuantity', label: 'In house', width: 1.3, align: 'right', kind: 'quantity' },
      { key: 'shortageQuantity', label: 'Shortage', width: 1.3, align: 'right', kind: 'quantity' },
      { key: 'requiredInHouseDate', label: 'Required date', width: 1.4, kind: 'date' },
      { key: 'status', label: 'Status', width: 1.4, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Bookings', value: quantity(materials.length) },
      { label: 'Overdue', value: quantity(overdue.length), tone: overdue.length > 0 ? 'bad' : 'good' },
      { label: 'Total shortage', value: quantity(shortage), tone: shortage > 0 ? 'warn' : 'good' },
      {
        label: 'Fully delivered',
        value: quantity(materials.filter((material) => material.status === 'DELIVERED').length)
      }
    ],
    currencyTotals: [],
    emptyMessage: 'No material bookings in this period.'
  });
}

function productionStatusReport(context: ReportContext, range: DateRange): ReportTable {
  const productionOrders = context.productionOrders
    .filter((row) => inRange(row.deliveryDate ?? row.shipmentDate, range))
    .sort((a, b) => a.progressPercent - b.progressPercent);
  const rows: ReportRow[] = productionOrders.map((row) => ({
    productionOrderNo: row.productionOrderNo,
    orderNo: row.orderNo,
    factory: row.factoryName,
    merchandiser: row.merchandiserName,
    quantity: row.quantity,
    producedQuantity: row.producedQuantity,
    shippedQuantity: row.shippedQuantity,
    progressPercent: row.progressPercent,
    reportCount: row.reportCount,
    shipDate: formatDate(row.shipmentDate ?? row.deliveryDate),
    status: titleCase(row.status)
  }));
  const totalQuantity = round4(productionOrders.reduce((total, row) => total + row.quantity, 0));
  const totalProduced = round4(productionOrders.reduce((total, row) => total + row.producedQuantity, 0));
  return buildTable({
    key: 'production-status',
    title: 'Production progress',
    dateBasis: 'Production order delivery date',
    columns: [
      { key: 'productionOrderNo', label: 'Production order', width: 1.9 },
      { key: 'orderNo', label: 'Order', width: 1.7 },
      { key: 'factory', label: 'Factory', width: 2.2 },
      { key: 'quantity', label: 'Ordered qty', width: 1.4, align: 'right', kind: 'quantity' },
      { key: 'producedQuantity', label: 'Produced qty', width: 1.4, align: 'right', kind: 'quantity' },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.4, align: 'right', kind: 'quantity' },
      { key: 'progressPercent', label: 'Progress %', width: 1.2, align: 'right', kind: 'percent' },
      { key: 'reportCount', label: 'Reports', width: 1, align: 'right', kind: 'number' },
      { key: 'status', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Production orders', value: quantity(productionOrders.length) },
      { label: 'Ordered quantity', value: quantity(totalQuantity) },
      { label: 'Produced quantity', value: quantity(totalProduced) },
      { label: 'Overall progress', value: rate(percent(totalProduced, totalQuantity)) },
      {
        label: 'Late production orders',
        value: quantity(productionOrders.filter((row) => row.late).length),
        tone: productionOrders.some((row) => row.late) ? 'bad' : 'good'
      }
    ],
    currencyTotals: [],
    emptyMessage: 'No production orders in this period.'
  });
}

function shipmentStatusReport(context: ReportContext, range: DateRange): ReportTable {
  const shipments = context.shipments
    .filter((shipment) => inRange(shipment.actualDate ?? shipment.etd, range))
    .sort((a, b) => (b.actualDate ?? b.etd ?? '').localeCompare(a.actualDate ?? a.etd ?? ''));
  const rows: ReportRow[] = shipments.map((shipment) => ({
    shipmentNo: shipment.shipmentNo,
    orderNo: shipment.orderNo,
    buyer: shipment.buyerName,
    mode: titleCase(shipment.mode),
    shippedQuantity: shipment.shippedQuantity,
    cartons: shipment.cartons,
    etd: formatDate(shipment.etd),
    actualDate: formatDate(shipment.actualDate),
    buyerConfirmation: titleCase(shipment.buyerConfirmationStatus),
    status: shipment.cancelled ? 'Cancelled' : titleCase(shipment.status)
  }));
  const active = shipments.filter((shipment) => !shipment.cancelled);
  return buildTable({
    key: 'shipment-status',
    title: 'Shipment status',
    dateBasis: 'Actual shipment date, falling back to ETD',
    columns: [
      { key: 'shipmentNo', label: 'Shipment', width: 1.8 },
      { key: 'orderNo', label: 'Order', width: 1.7 },
      { key: 'buyer', label: 'Buyer', width: 2.2 },
      { key: 'mode', label: 'Mode', width: 1 },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.4, align: 'right', kind: 'quantity' },
      { key: 'cartons', label: 'Cartons', width: 1, align: 'right', kind: 'number' },
      { key: 'etd', label: 'ETD', width: 1.2, kind: 'date' },
      { key: 'actualDate', label: 'Actual', width: 1.2, kind: 'date' },
      { key: 'buyerConfirmation', label: 'Buyer OK', width: 1.1 },
      { key: 'status', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Shipments', value: quantity(active.length) },
      { label: 'Shipped quantity', value: quantity(round4(active.reduce((total, s) => total + s.shippedQuantity, 0))) },
      { label: 'Cartons', value: quantity(active.reduce((total, s) => total + s.cartons, 0)) },
      {
        label: 'Awaiting buyer confirmation',
        value: quantity(active.filter((shipment) => shipment.buyerConfirmationStatus === 'PENDING').length),
        tone: 'warn'
      },
      { label: 'Cancelled', value: quantity(shipments.length - active.length) }
    ],
    currencyTotals: [],
    emptyMessage: 'No shipments in this period.'
  });
}

// ---------------------------------------------------------------------------
// Commercial reports
// ---------------------------------------------------------------------------

function orderValueReport(context: ReportContext, range: DateRange): ReportTable {
  const orders = context.orders
    .filter((order) => inRange(orderDate(order), range))
    .sort((a, b) => b.orderValue - a.orderValue);
  const lines = new CurrencyAccumulator();
  for (const order of orders) {
    lines.add(order.currency, {
      orderValue: order.orderValue,
      orderQuantity: order.quantity,
      orderCount: 1,
      invoicedValue: order.invoicedAmount,
      confirmedReceived: order.collectedAmount,
      outstanding: order.outstandingAmount
    });
  }
  const rows: ReportRow[] = orders.map((order) => ({
    orderNo: order.orderNo,
    buyer: order.buyerName,
    merchandiser: order.merchandiserName,
    currency: order.currency,
    quantity: order.quantity,
    orderValue: order.orderValue,
    invoiced: order.invoicedAmount,
    collected: order.collectedAmount,
    outstanding: order.outstandingAmount,
    deliveryDate: formatDate(order.deliveryDate),
    status: titleCase(order.status)
  }));
  return buildTable({
    key: 'order-value',
    title: 'Order value',
    dateBasis: 'Order delivery date',
    columns: [
      { key: 'orderNo', label: 'Order', width: 1.8 },
      { key: 'buyer', label: 'Buyer', width: 2.4 },
      { key: 'merchandiser', label: 'Merchandiser', width: 2 },
      { key: 'currency', label: 'Currency', width: 0.9 },
      { key: 'quantity', label: 'Quantity', width: 1.4, align: 'right', kind: 'quantity' },
      { key: 'orderValue', label: 'Order value', width: 1.7, align: 'right', kind: 'money' },
      { key: 'invoiced', label: 'Invoiced', width: 1.5, align: 'right', kind: 'money' },
      { key: 'collected', label: 'Collected', width: 1.5, align: 'right', kind: 'money' },
      { key: 'outstanding', label: 'Outstanding', width: 1.6, align: 'right', kind: 'money' },
      { key: 'deliveryDate', label: 'Delivery', width: 1.3, kind: 'date' },
      { key: 'status', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Orders', value: quantity(orders.length) },
      ...lines.totals().flatMap((totals) => [
        { label: totals.currency + ' order value', value: money(totals.orderValue) },
        {
          label: totals.currency + ' outstanding',
          value: money(totals.outstanding),
          tone: totals.outstanding > 0 ? ('warn' as const) : ('good' as const)
        }
      ])
    ],
    currencyTotals: lines.totals(),
    emptyMessage: 'No orders match the selected filters.'
  });
}

function buyerSalesReport(context: ReportContext, range: DateRange): ReportTable {
  const orders = context.orders.filter((order) => inRange(orderDate(order), range));
  const groups = new Map<string, OrderLite[]>();
  for (const order of orders) {
    const key = order.buyerId + '|' + order.currency;
    const list = groups.get(key);
    if (list) list.push(order);
    else groups.set(key, [order]);
  }
  const lines = new CurrencyAccumulator();
  const rows: ReportRow[] = [];
  for (const groupOrders of groups.values()) {
    const first = groupOrders[0];
    const orderValue = round2(groupOrders.reduce((total, order) => total + order.orderValue, 0));
    const invoiced = round2(groupOrders.reduce((total, order) => total + order.invoicedAmount, 0));
    const collected = round2(groupOrders.reduce((total, order) => total + order.collectedAmount, 0));
    const outstanding = round2(groupOrders.reduce((total, order) => total + order.outstandingAmount, 0));
    lines.add(first.currency, {
      orderValue,
      orderQuantity: round4(groupOrders.reduce((total, order) => total + order.quantity, 0)),
      orderCount: groupOrders.length,
      invoicedValue: invoiced,
      confirmedReceived: collected,
      outstanding
    });
    rows.push({
      buyer: first.buyerName,
      country: first.buyerCountry ?? '',
      currency: first.currency,
      orders: groupOrders.length,
      orderValue,
      invoiced,
      collected,
      outstanding,
      collectionPercent: percent(collected, invoiced)
    });
  }
  rows.sort((a, b) => Number(b.orderValue) - Number(a.orderValue));
  return buildTable({
    key: 'buyer-sales',
    title: 'Buyer-wise sales',
    dateBasis: 'Order delivery date',
    columns: [
      { key: 'buyer', label: 'Buyer', width: 3.2 },
      { key: 'country', label: 'Country', width: 1 },
      { key: 'currency', label: 'Currency', width: 1 },
      { key: 'orders', label: 'Orders', width: 1, align: 'right', kind: 'number' },
      { key: 'orderValue', label: 'Order value', width: 1.8, align: 'right', kind: 'money' },
      { key: 'invoiced', label: 'Invoiced', width: 1.6, align: 'right', kind: 'money' },
      { key: 'collected', label: 'Collected', width: 1.6, align: 'right', kind: 'money' },
      { key: 'outstanding', label: 'Outstanding', width: 1.7, align: 'right', kind: 'money' },
      { key: 'collectionPercent', label: 'Collection %', width: 1.3, align: 'right', kind: 'percent' }
    ],
    rows,
    summary: [
      { label: 'Buyers', value: quantity(groups.size) },
      ...lines.totals().flatMap((totals) => [
        { label: totals.currency + ' sales', value: money(totals.orderValue) },
        { label: totals.currency + ' collected', value: money(totals.confirmedReceived) }
      ])
    ],
    currencyTotals: lines.totals(),
    emptyMessage: 'No sales match the selected filters.'
  });
}

function outstandingPaymentsReport(context: ReportContext, range: DateRange): ReportTable {
  const invoices = context.invoices
    .filter((invoice) => !['DRAFT', 'CANCELLED', 'SUPERSEDED'].includes(invoice.status))
    .filter((invoice) => inRange(invoice.issueDate ?? invoice.dueDate, range))
    .filter((invoice) => invoice.outstanding > 0)
    .sort((a, b) => b.overdueDays - a.overdueDays);
  const lines = new CurrencyAccumulator();
  for (const invoice of invoices) {
    lines.add(invoice.currency, {
      invoicedValue: invoice.totalAmount,
      confirmedReceived: invoice.confirmedPaid,
      outstanding: invoice.outstanding
    });
  }
  const rows: ReportRow[] = invoices.map((invoice) => ({
    invoiceNo: invoice.invoiceNo,
    orderNo: invoice.orderNo,
    buyer: invoice.buyerName,
    currency: invoice.currency,
    total: invoice.totalAmount,
    paid: invoice.confirmedPaid,
    outstanding: invoice.outstanding,
    issueDate: formatDate(invoice.issueDate),
    dueDate: formatDate(invoice.dueDate),
    overdueDays: invoice.overdueDays,
    bucket: invoice.agingLabel,
    status: titleCase(invoice.status)
  }));
  const overdue = invoices.filter((invoice) => invoice.isOverdue);
  return buildTable({
    key: 'outstanding-payments',
    title: 'Outstanding payments',
    dateBasis: 'Invoice issue date',
    columns: [
      { key: 'invoiceNo', label: 'Invoice', width: 1.8 },
      { key: 'orderNo', label: 'Order', width: 1.6 },
      { key: 'buyer', label: 'Buyer', width: 2.4 },
      { key: 'currency', label: 'Currency', width: 0.9 },
      { key: 'total', label: 'Total', width: 1.4, align: 'right', kind: 'money' },
      { key: 'paid', label: 'Paid', width: 1.4, align: 'right', kind: 'money' },
      { key: 'outstanding', label: 'Outstanding', width: 1.5, align: 'right', kind: 'money' },
      { key: 'dueDate', label: 'Due date', width: 1.3, kind: 'date' },
      { key: 'overdueDays', label: 'Overdue days', width: 1.2, align: 'right', kind: 'number' },
      { key: 'bucket', label: 'Bucket', width: 1.1 }
    ],
    rows,
    summary: [
      { label: 'Open invoices', value: quantity(invoices.length) },
      { label: 'Overdue invoices', value: quantity(overdue.length), tone: overdue.length > 0 ? 'bad' : 'good' },
      ...lines.totals().flatMap((totals) => [
        { label: totals.currency + ' outstanding', value: money(totals.outstanding), tone: 'warn' as const }
      ])
    ],
    currencyTotals: lines.totals(),
    emptyMessage: 'No outstanding payments in this period.'
  });
}

function shipmentValueReport(context: ReportContext, range: DateRange): ReportTable {
  const shipments = context.shipments
    .filter((shipment) => !shipment.cancelled)
    .filter((shipment) => inRange(shipment.actualDate ?? shipment.etd, range))
    .sort((a, b) => (b.actualDate ?? b.etd ?? '').localeCompare(a.actualDate ?? a.etd ?? ''));
  const orderById = new Map(context.orders.map((order) => [order.id, order]));
  const productionOrderById = new Map(context.productionOrders.map((row) => [row.id, row]));
  const lines = new CurrencyAccumulator();
  const rows: ReportRow[] = [];
  for (const shipment of shipments) {
    const order = orderById.get(shipment.orderId);
    const currency = order?.currency ?? '';
    const unitPrice = order?.unitPrice ?? 0;
    const value = round2(shipment.shippedQuantity * unitPrice);
    lines.add(currency, {
      invoicedValue: value,
      orderQuantity: shipment.shippedQuantity
    });
    rows.push({
      shipmentNo: shipment.shipmentNo,
      orderNo: shipment.orderNo,
      buyer: shipment.buyerName,
      currency,
      shippedQuantity: shipment.shippedQuantity,
      shippedValue: value,
      cartons: shipment.cartons,
      productionOrders: shipment.productionOrderCount,
      actualDate: formatDate(shipment.actualDate),
      status: titleCase(shipment.status)
    });
    void productionOrderById;
  }
  const totalQuantity = round4(shipments.reduce((total, shipment) => total + shipment.shippedQuantity, 0));
  return buildTable({
    key: 'shipment-value',
    title: 'Shipment value',
    dateBasis: 'Actual shipment date, falling back to ETD',
    columns: [
      { key: 'shipmentNo', label: 'Shipment', width: 1.8 },
      { key: 'orderNo', label: 'Order', width: 1.6 },
      { key: 'buyer', label: 'Buyer', width: 2.3 },
      { key: 'currency', label: 'Currency', width: 0.9 },
      { key: 'shippedQuantity', label: 'Shipped qty', width: 1.5, align: 'right', kind: 'quantity' },
      { key: 'shippedValue', label: 'Shipped value', width: 1.7, align: 'right', kind: 'money' },
      { key: 'cartons', label: 'Cartons', width: 1, align: 'right', kind: 'number' },
      { key: 'actualDate', label: 'Actual date', width: 1.3, kind: 'date' },
      { key: 'status', label: 'Status', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Shipments', value: quantity(shipments.length) },
      { label: 'Shipped quantity', value: quantity(totalQuantity) },
      ...lines.totals().map((totals) => ({
        label: totals.currency + ' shipped value',
        value: money(totals.invoicedValue)
      }))
    ],
    currencyTotals: lines.totals(),
    emptyMessage: 'No shipped value in this period.'
  });
}

function collectionStatusReport(context: ReportContext, range: DateRange): ReportTable {
  const invoices = context.invoices
    .filter((invoice) => !['DRAFT', 'CANCELLED', 'SUPERSEDED'].includes(invoice.status))
    .filter((invoice) => inRange(invoice.dueDate ?? invoice.issueDate, range))
    .sort((a, b) => b.overdueDays - a.overdueDays);
  const lines = new CurrencyAccumulator();
  for (const invoice of invoices) {
    lines.add(invoice.currency, {
      invoicedValue: invoice.totalAmount,
      confirmedReceived: invoice.confirmedPaid,
      outstanding: invoice.outstanding
    });
  }
  const rows: ReportRow[] = invoices.map((invoice) => ({
    invoiceNo: invoice.invoiceNo,
    orderNo: invoice.orderNo,
    buyer: invoice.buyerName,
    currency: invoice.currency,
    dueDate: formatDate(invoice.dueDate),
    total: invoice.totalAmount,
    received: invoice.confirmedPaid,
    outstanding: invoice.outstanding,
    collectionPercent: percent(invoice.confirmedPaid, invoice.totalAmount),
    state: invoice.outstanding <= 0 ? 'Fully collected' : invoice.isOverdue ? 'Overdue' : 'Open',
    status: titleCase(invoice.status)
  }));
  const fullyCollected = invoices.filter((invoice) => invoice.outstanding <= 0).length;
  const overdue = invoices.filter((invoice) => invoice.isOverdue).length;
  return buildTable({
    key: 'collection-status',
    title: 'Collection status',
    dateBasis: 'Invoice due date',
    columns: [
      { key: 'invoiceNo', label: 'Invoice', width: 1.8 },
      { key: 'orderNo', label: 'Order', width: 1.6 },
      { key: 'buyer', label: 'Buyer', width: 2.5 },
      { key: 'currency', label: 'Currency', width: 0.9 },
      { key: 'dueDate', label: 'Due date', width: 1.3, kind: 'date' },
      { key: 'total', label: 'Invoiced', width: 1.5, align: 'right', kind: 'money' },
      { key: 'received', label: 'Received', width: 1.5, align: 'right', kind: 'money' },
      { key: 'outstanding', label: 'Outstanding', width: 1.5, align: 'right', kind: 'money' },
      { key: 'collectionPercent', label: 'Collection %', width: 1.3, align: 'right', kind: 'percent' },
      { key: 'state', label: 'State', width: 1.3, kind: 'status' }
    ],
    rows,
    summary: [
      { label: 'Invoices', value: quantity(invoices.length) },
      { label: 'Fully collected', value: quantity(fullyCollected), tone: 'good' },
      { label: 'Overdue', value: quantity(overdue), tone: overdue > 0 ? 'warn' : 'good' },
      ...lines.totals().map((totals) => ({
        label: totals.currency + ' collected',
        value: money(totals.confirmedReceived) + ' of ' + money(totals.invoicedValue)
      }))
    ],
    currencyTotals: lines.totals(),
    emptyMessage: 'No collections in this period.'
  });
}

// ---------------------------------------------------------------------------
// Registry and entry points
// ---------------------------------------------------------------------------

const REPORT_BUILDERS: Record<string, (context: ReportContext, range: DateRange) => ReportTable> = {
  'buyer-wise': buyerWiseReport,
  'factory-wise': factoryWiseReport,
  'merchandiser-performance': merchandiserPerformanceReport,
  'delivery-performance': deliveryPerformanceReport,
  'distressed-orders': distressedOrdersReport,
  'pending-tna': pendingTnaReport,
  activity: activityReport,
  'pending-approvals': pendingApprovalsReport,
  'sample-status': sampleStatusReport,
  'material-status': materialStatusReport,
  'production-status': productionStatusReport,
  'shipment-status': shipmentStatusReport,
  'order-value': orderValueReport,
  'buyer-sales': buyerSalesReport,
  'outstanding-payments': outstandingPaymentsReport,
  'shipment-value': shipmentValueReport,
  'collection-status': collectionStatusReport
};

/**
 * Builds report tables from an already-loaded context. Pure so the dashboard
 * and the export routes derive the exact same figures the screen shows.
 */
export function buildReportTables(
  context: ReportContext,
  keys?: string[]
): ReportTable[] {
  const range = dateRange(context.filters);
  const requested = keys && keys.length > 0 ? keys.filter(isReportKey) : REPORT_CATALOG.map((report) => report.key);
  return requested.map((key) => {
    const builder = REPORT_BUILDERS[key];
    const table = builder(context, range);
    return table;
  });
}

export type BuildReportOptions = {
  userId: string;
  workspaceId: string;
  filters: ReportFilters;
  grouping?: ReportGrouping;
  /** Restrict the bundle to specific report keys; defaults to all reports. */
  keys?: string[];
  /** Permission checked before any data is read. */
  permission?: string;
  now?: Date;
};

/**
 * Single entry point for every report consumer. One tenant transaction loads
 * the filtered source rows once, then every requested report derives from that
 * same context, so the screen, the dashboard and the exports always reconcile.
 */
export async function buildReport(options: BuildReportOptions): Promise<ReportBundle> {
  const access = await requireReportAccess(
    options.userId,
    options.workspaceId,
    options.permission ?? 'report.read'
  );
  const today = todayInTimeZone(access.workspace.timezone, options.now);
  const grouping: ReportGrouping = options.grouping ?? 'WEEK';
  const filters = options.filters;
  const { context, tables } = await withTenant(options.workspaceId, options.userId, async (tx) => {
    const loaded = await loadReportContext(tx, options.workspaceId, filters, today, grouping);
    return { context: loaded, tables: buildReportTables(loaded, options.keys) };
  });
  return {
    tables,
    generatedAt: options.now ?? new Date(),
    today,
    labels: context.labels
  };
}

export function reportTable(bundle: ReportBundle, key: string): ReportTable | null {
  return bundle.tables.find((table) => table.key === key) ?? null;
}

// ---------------------------------------------------------------------------
// Filter option lists for the report screens
// ---------------------------------------------------------------------------

export type ReportFilterOptions = {
  buyers: Array<{ id: string; name: string }>;
  factories: Array<{ id: string; name: string }>;
  merchandisers: Array<{ id: string; name: string }>;
  orders: Array<{ id: string; label: string }>;
  departments: string[];
  statuses: string[];
  families: Array<{ key: ReportFamily; label: string; reports: Array<{ key: string; label: string }> }>;
};

const FAMILY_LABEL: Record<ReportFamily, string> = {
  MANAGEMENT: 'Management',
  MERCHANDISING: 'Merchandising',
  COMMERCIAL: 'Commercial'
};

const ORDER_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'ON_HOLD',
  'IN_PRODUCTION',
  'READY_TO_SHIP',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'COMPLETED',
  'CANCELLED'
];

export async function loadReportFilterOptions(
  userId: string,
  workspaceId: string
): Promise<ReportFilterOptions> {
  await requireReportAccess(userId, workspaceId);
  return withTenant(workspaceId, userId, async (tx) => {
    const [buyers, factories, members, orders, departments] = await Promise.all([
      tx.buyer.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 500 }),
      tx.factory.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 500 }),
      tx.workspaceMembership.findMany({
        where: { workspaceId, status: 'ACTIVE' },
        select: { user: { select: { id: true, name: true } } },
        take: 500
      }),
      tx.order.findMany({
        where: { workspaceId },
        select: { id: true, orderNo: true, buyer: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 400
      }),
      tx.tnaActivity.findMany({
        where: { workspaceId },
        select: { department: true },
        distinct: ['department'],
        take: 200
      })
    ]);
    const families: ReportFilterOptions['families'] = (['MANAGEMENT', 'MERCHANDISING', 'COMMERCIAL'] as ReportFamily[]).map(
      (family) => ({
        key: family,
        label: FAMILY_LABEL[family],
        reports: REPORT_CATALOG.filter((report) => report.family === family).map((report) => ({
          key: report.key,
          label: report.label
        }))
      })
    );
    return {
      buyers,
      factories,
      merchandisers: members
        .map((member) => member.user)
        .filter((user): user is { id: string; name: string } => Boolean(user))
        .sort((a, b) => a.name.localeCompare(b.name)),
      orders: orders.map((order) => ({ id: order.id, label: order.orderNo + ' — ' + order.buyer.name })),
      departments: departments
        .map((row) => row.department)
        .filter(Boolean)
        .sort(),
      statuses: ORDER_STATUSES,
      families
    };
  });
}

export function reportDefinitionOrThrow(key: string) {
  const definition = getReportDefinition(key);
  if (!definition) throw new Error('Unknown report: ' + key);
  return definition;
}

// ---------------------------------------------------------------------------
// Export helpers
// ---------------------------------------------------------------------------

export type ReportExportOptions = {
  userId: string;
  workspaceId: string;
  key: string;
  filters: ReportFilters;
  grouping?: ReportGrouping;
  now?: Date;
};

export async function buildReportExport(options: ReportExportOptions) {
  const bundle = await buildReport({
    ...options,
    keys: [options.key],
    permission: 'report.export'
  });
  const table = reportTable(bundle, options.key);
  return { bundle, table };
}

/** Header, data and footer rows for the CSV and XLSX exporters. */
export function reportExportRows(table: ReportTable): { header: string[]; rows: string[][]; footer: string[][] } {
  const header = table.columns.map((column) => column.label);
  const rows = table.rows.map((row) =>
    table.columns.map((column) => {
      const value = row[column.key];
      if (value === null || value === undefined) return '';
      if (column.kind === 'money') return money(Number(value));
      if (column.kind === 'quantity') return quantity(Number(value));
      if (column.kind === 'percent') return rate(Number(value));
      return String(value);
    })
  );
  const footer: string[][] = [];
  for (const totals of table.currencyTotals) {
    footer.push([
      totals.currency + ' totals',
      '',
      'Orders: ' + totals.orderCount,
      'Value: ' + moneyWithCurrency(totals.currency, totals.orderValue),
      'Received: ' + moneyWithCurrency(totals.currency, totals.confirmedReceived),
      'Outstanding: ' + moneyWithCurrency(totals.currency, totals.outstanding)
    ]);
  }
  return { header, rows, footer };
}

export const reportExportFormatting = { money, quantity, rate, titleCase };

export type ReportFamily = 'MANAGEMENT' | 'MERCHANDISING' | 'COMMERCIAL';

export type ReportDefinition = {
  key: string;
  label: string;
  family: ReportFamily;
  description: string;
  /** Column layout for the PDF export, which only renders the lead table. */
  pdfColumns: Array<{ header: string; width: number; align?: 'left' | 'right' }>;
  /** Report-level defaults for the activity grouping control. */
  grouping?: 'DAY' | 'WEEK' | 'MONTH';
};

/**
 * Single source of truth for every report the workspace can open and export.
 * Route handlers validate the `report` query value against this list, so an
 * unknown key can never reach the database layer.
 */
export const REPORT_CATALOG: ReportDefinition[] = [
  {
    key: 'buyer-wise',
    label: 'Buyer-wise performance',
    family: 'MANAGEMENT',
    description: 'Order value, quantity and delivery reliability rolled up per buyer.',
    pdfColumns: [
      { header: 'Buyer', width: 3.2 },
      { header: 'Country', width: 1 },
      { header: 'Currency', width: 1 },
      { header: 'Orders', width: 1, align: 'right' },
      { header: 'Ordered qty', width: 1.6, align: 'right' },
      { header: 'Order value', width: 1.8, align: 'right' },
      { header: 'Shipped qty', width: 1.6, align: 'right' },
      { header: 'On-time %', width: 1.2, align: 'right' }
    ]
  },
  {
    key: 'factory-wise',
    label: 'Factory-wise performance',
    family: 'MANAGEMENT',
    description: 'Production order load, value and delivery performance per factory.',
    pdfColumns: [
      { header: 'Factory', width: 3.2 },
      { header: 'Production orders', width: 1.4, align: 'right' },
      { header: 'Currency', width: 1 },
      { header: 'Quantity', width: 1.6, align: 'right' },
      { header: 'Value', width: 1.8, align: 'right' },
      { header: 'Shipped qty', width: 1.6, align: 'right' },
      { header: 'Late POs', width: 1.1, align: 'right' }
    ]
  },
  {
    key: 'merchandiser-performance',
    label: 'Merchandiser performance',
    family: 'MANAGEMENT',
    description: 'Order portfolio, open risk and delivery reliability per merchandiser.',
    pdfColumns: [
      { header: 'Merchandiser', width: 3 },
      { header: 'Orders', width: 1, align: 'right' },
      { header: 'Open orders', width: 1.2, align: 'right' },
      { header: 'Delayed orders', width: 1.4, align: 'right' },
      { header: 'Overdue T&A', width: 1.3, align: 'right' },
      { header: 'On-time %', width: 1.2, align: 'right' },
      { header: 'Avg delay (days)', width: 1.5, align: 'right' }
    ]
  },
  {
    key: 'delivery-performance',
    label: 'Delivery performance',
    family: 'MANAGEMENT',
    description: 'On-time shipment percentage, delays and shipped quantity for the period.',
    pdfColumns: [
      { header: 'Order', width: 1.9 },
      { header: 'Buyer', width: 2.4 },
      { header: 'Factory', width: 2.2 },
      { header: 'Merchandiser', width: 2 },
      { header: 'Due date', width: 1.3 },
      { header: 'Shipped date', width: 1.3 },
      { header: 'Delay (days)', width: 1.2, align: 'right' },
      { header: 'Status', width: 1.3 }
    ]
  },
  {
    key: 'distressed-orders',
    label: 'Delayed and at-risk orders',
    family: 'MANAGEMENT',
    description: 'Orders that missed their contractual date or still have no confirmed shipment.',
    pdfColumns: [
      { header: 'Order', width: 1.9 },
      { header: 'Buyer', width: 2.4 },
      { header: 'Factory', width: 2.2 },
      { header: 'Due date', width: 1.3 },
      { header: 'Shipped date', width: 1.3 },
      { header: 'Overdue days', width: 1.3, align: 'right' },
      { header: 'Blocking T&A', width: 1.4, align: 'right' },
      { header: 'Status', width: 1.3 }
    ]
  },
  {
    key: 'pending-tna',
    label: 'Pending T&A activities',
    family: 'MANAGEMENT',
    description: 'Open, overdue and upcoming time-and-action activities by department.',
    pdfColumns: [
      { header: 'Order', width: 1.8 },
      { header: 'Activity', width: 3 },
      { header: 'Department', width: 1.5 },
      { header: 'Planned', width: 1.3 },
      { header: 'Effective', width: 1.3 },
      { header: 'Overdue days', width: 1.3, align: 'right' },
      { header: 'Priority', width: 1.2 },
      { header: 'Status', width: 1.3 }
    ]
  },
  {
    key: 'activity',
    label: 'Merchandising activity',
    family: 'MERCHANDISING',
    description: 'Daily, weekly or monthly throughput of samples, bookings, production and shipments.',
    pdfColumns: [
      { header: 'Period', width: 2 },
      { header: 'Samples', width: 1, align: 'right' },
      { header: 'Fabric bookings', width: 1.5, align: 'right' },
      { header: 'Trim bookings', width: 1.4, align: 'right' },
      { header: 'Production reports', width: 1.6, align: 'right' },
      { header: 'Produced qty', width: 1.5, align: 'right' },
      { header: 'Shipments', width: 1.2, align: 'right' }
    ],
    grouping: 'WEEK'
  },
  {
    key: 'pending-approvals',
    label: 'Pending buyer approvals',
    family: 'MERCHANDISING',
    description: 'Approval requests still awaiting a buyer decision, with overdue age.',
    pdfColumns: [
      { header: 'Approval', width: 1.8 },
      { header: 'Type', width: 1.3 },
      { header: 'Title', width: 3.4 },
      { header: 'Order', width: 1.8 },
      { header: 'Deadline', width: 1.3 },
      { header: 'Age (days)', width: 1.2, align: 'right' },
      { header: 'Overdue', width: 1, align: 'right' }
    ]
  },
  {
    key: 'sample-status',
    label: 'Sample status',
    family: 'MERCHANDISING',
    description: 'Sample requests by status and age, including revision counts.',
    pdfColumns: [
      { header: 'Sample', width: 1.8 },
      { header: 'Title', width: 3.4 },
      { header: 'Order', width: 1.8 },
      { header: 'Category', width: 1.4 },
      { header: 'Revision', width: 1, align: 'right' },
      { header: 'Status', width: 1.4 },
      { header: 'Age (days)', width: 1.2, align: 'right' }
    ]
  },
  {
    key: 'material-status',
    label: 'Fabric and trims status',
    family: 'MERCHANDISING',
    description: 'Material bookings by status with in-house readiness and delays.',
    pdfColumns: [
      { header: 'Booking', width: 1.9 },
      { header: 'Type', width: 1.1 },
      { header: 'Item', width: 3 },
      { header: 'Order', width: 1.7 },
      { header: 'Required', width: 1.3 },
      { header: 'In house', width: 1.3 },
      { header: 'Status', width: 1.4 },
      { header: 'Overdue', width: 1, align: 'right' }
    ]
  },
  {
    key: 'production-status',
    label: 'Production progress',
    family: 'MERCHANDISING',
    description: 'Production order progress with produced quantity and plan variance.',
    pdfColumns: [
      { header: 'Production order', width: 1.9 },
      { header: 'Order', width: 1.7 },
      { header: 'Factory', width: 2.2 },
      { header: 'Ordered qty', width: 1.4, align: 'right' },
      { header: 'Produced qty', width: 1.4, align: 'right' },
      { header: 'Progress %', width: 1.2, align: 'right' },
      { header: 'Ship date', width: 1.3 },
      { header: 'Status', width: 1.3 }
    ]
  },
  {
    key: 'shipment-status',
    label: 'Shipment status',
    family: 'MERCHANDISING',
    description: 'Shipments with shipped quantity, ETD and confirmation state.',
    pdfColumns: [
      { header: 'Shipment', width: 1.8 },
      { header: 'Order', width: 1.7 },
      { header: 'Mode', width: 1 },
      { header: 'Shipped qty', width: 1.4, align: 'right' },
      { header: 'ETD', width: 1.2 },
      { header: 'Actual', width: 1.2 },
      { header: 'Status', width: 1.3 },
      { header: 'Buyer OK', width: 1.1 }
    ]
  },
  {
    key: 'order-value',
    label: 'Order value',
    family: 'COMMERCIAL',
    description: 'Order ledger with value, invoiced amount and outstanding balance per currency.',
    pdfColumns: [
      { header: 'Order', width: 1.8 },
      { header: 'Buyer', width: 2.4 },
      { header: 'Merchandiser', width: 2 },
      { header: 'Currency', width: 0.9 },
      { header: 'Quantity', width: 1.4, align: 'right' },
      { header: 'Order value', width: 1.7, align: 'right' },
      { header: 'Invoiced', width: 1.5, align: 'right' },
      { header: 'Outstanding', width: 1.6, align: 'right' }
    ]
  },
  {
    key: 'buyer-sales',
    label: 'Buyer-wise sales',
    family: 'COMMERCIAL',
    description: 'Sales, invoiced and collected value per buyer, grouped by currency.',
    pdfColumns: [
      { header: 'Buyer', width: 3.2 },
      { header: 'Currency', width: 1 },
      { header: 'Orders', width: 1, align: 'right' },
      { header: 'Order value', width: 1.8, align: 'right' },
      { header: 'Invoiced', width: 1.6, align: 'right' },
      { header: 'Collected', width: 1.6, align: 'right' },
      { header: 'Outstanding', width: 1.7, align: 'right' },
      { header: 'Collection %', width: 1.3, align: 'right' }
    ]
  },
  {
    key: 'outstanding-payments',
    label: 'Outstanding payments',
    family: 'COMMERCIAL',
    description: 'Issued invoices with unpaid balance and ageing buckets.',
    pdfColumns: [
      { header: 'Invoice', width: 1.8 },
      { header: 'Order', width: 1.6 },
      { header: 'Buyer', width: 2.4 },
      { header: 'Currency', width: 0.9 },
      { header: 'Total', width: 1.4, align: 'right' },
      { header: 'Paid', width: 1.4, align: 'right' },
      { header: 'Outstanding', width: 1.5, align: 'right' },
      { header: 'Bucket', width: 1.1 }
    ]
  },
  {
    key: 'shipment-value',
    label: 'Shipment value',
    family: 'COMMERCIAL',
    description: 'Shipped quantity and derived value by shipment, grouped by currency.',
    pdfColumns: [
      { header: 'Shipment', width: 1.8 },
      { header: 'Order', width: 1.6 },
      { header: 'Buyer', width: 2.3 },
      { header: 'Currency', width: 0.9 },
      { header: 'Shipped qty', width: 1.5, align: 'right' },
      { header: 'Shipped value', width: 1.7, align: 'right' },
      { header: 'Actual date', width: 1.3 },
      { header: 'Status', width: 1.3 }
    ]
  },
  {
    key: 'collection-status',
    label: 'Collection status',
    family: 'COMMERCIAL',
    description: 'Confirmed receipts against issued invoices, with collection percentage.',
    pdfColumns: [
      { header: 'Invoice', width: 1.8 },
      { header: 'Buyer', width: 2.5 },
      { header: 'Currency', width: 0.9 },
      { header: 'Due date', width: 1.3 },
      { header: 'Invoiced', width: 1.5, align: 'right' },
      { header: 'Received', width: 1.5, align: 'right' },
      { header: 'Collection %', width: 1.3, align: 'right' },
      { header: 'State', width: 1.3 }
    ]
  }
];

export type ReportKey = (typeof REPORT_CATALOG)[number]['key'];

const REPORT_INDEX = new Map(REPORT_CATALOG.map((report) => [report.key, report]));

export function getReportDefinition(key: string): ReportDefinition | null {
  return REPORT_INDEX.get(key) ?? null;
}

export function isReportKey(key: string): boolean {
  return REPORT_INDEX.has(key);
}

export function reportsByFamily(family: ReportFamily): ReportDefinition[] {
  return REPORT_CATALOG.filter((report) => report.family === family);
}

export const REPORT_FAMILY_LABEL: Record<ReportFamily, string> = {
  MANAGEMENT: 'Management',
  MERCHANDISING: 'Merchandising',
  COMMERCIAL: 'Commercial'
};

export const DEFAULT_REPORT_KEY = 'buyer-wise';

import type { CurrencyTotals } from './calc';

export type ReportCellAlign = 'left' | 'right';
export type ReportCellKind = 'text' | 'number' | 'quantity' | 'money' | 'percent' | 'date' | 'status';

export type ReportColumn = {
  key: string;
  label: string;
  align?: ReportCellAlign;
  kind?: ReportCellKind;
  /** Relative width used by the PDF table renderer. */
  width?: number;
  /** Hidden columns still participate in exports but are omitted from the on-screen table. */
  hideOnScreen?: boolean;
};

export type ReportRow = Record<string, string | number | null>;

/**
 * The single rendering contract every report implements. The page, the CSV,
 * XLSX and PDF exporters all consume this shape, so a report can never render
 * one set of numbers on screen and export a different set.
 */
export type ReportTable = {
  key: string;
  title: string;
  /** Which date column narrowed the result set, shown on screen and in exports. */
  dateBasis: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Headline figures, already formatted. Money is always per currency. */
  summary: Array<{ label: string; value: string; tone?: 'default' | 'good' | 'warn' | 'bad' }>;
  /** Per-currency monetary rollups; never summed across currencies. */
  currencyTotals: CurrencyTotals[];
  emptyMessage: string;
};

export type ReportBundle = {
  tables: ReportTable[];
  generatedAt: Date;
  today: string;
  /** Resolved filter labels (id to display name) used by export filter summaries. */
  labels: Record<string, string>;
};

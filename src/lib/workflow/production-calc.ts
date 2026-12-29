import type { ProductionPlanStatus } from 'gmms-prisma-sqlite';
import { dateOnly, roundQuantity, toQuantityNumber, type QuantityLike } from './materials-calc';

export type ProductionReportLike = {
  id: string;
  reportDate: Date | string;
  createdAt?: Date | string;
  section?: string;
  lineName?: string | null;
  planQuantity: QuantityLike;
  actualQuantity: QuantityLike;
  status?: string;
};

export type ProductionReportMetric<T extends ProductionReportLike = ProductionReportLike> = T & {
  reportDateString: string;
  planQuantityNumber: number;
  actualQuantityNumber: number;
  efficiencyPercent: number;
  varianceQuantity: number;
  shortfallQuantity: number;
  dailyWipQuantity: number;
  cumulativePlanQuantity: number;
  cumulativeActualQuantity: number;
  cumulativeVarianceQuantity: number;
  cumulativeWipQuantity: number;
  cumulativeEfficiencyPercent: number;
  isShortfall: boolean;
};

export type ProductionSummary = {
  totalPlanQuantity: number;
  totalActualQuantity: number;
  totalVarianceQuantity: number;
  totalShortfallQuantity: number;
  totalWipQuantity: number;
  overallEfficiencyPercent: number;
  reportCount: number;
  shortfallReportCount: number;
  lastReportDate: string | null;
};

export function computeEfficiencyPercent(actualQuantity: QuantityLike, planQuantity: QuantityLike): number {
  const plan = toQuantityNumber(planQuantity);
  const actual = toQuantityNumber(actualQuantity);
  if (plan <= 0) return 0;
  return Math.round((actual / plan) * 10000) / 100;
}

export function sortReportsByDate<T extends ProductionReportLike>(reports: T[]): T[] {
  return reports.slice().sort((a, b) => {
    const dateA = dateOnly(a.reportDate) ?? '';
    const dateB = dateOnly(b.reportDate) ?? '';
    if (dateA !== dateB) return dateA < dateB ? -1 : 1;
    const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (createdA !== createdB) return createdA - createdB;
    return a.id.localeCompare(b.id);
  });
}

export function summarizeProductionReports<T extends ProductionReportLike>(
  reports: T[]
): { items: Array<ProductionReportMetric<T>>; summary: ProductionSummary } {
  const sorted = sortReportsByDate(reports);
  let cumulativePlan = 0;
  let cumulativeActual = 0;
  const items: Array<ProductionReportMetric<T>> = [];
  for (const report of sorted) {
    const plan = toQuantityNumber(report.planQuantity);
    const actual = toQuantityNumber(report.actualQuantity);
    cumulativePlan = roundQuantity(cumulativePlan + plan);
    cumulativeActual = roundQuantity(cumulativeActual + actual);
    const efficiency = computeEfficiencyPercent(actual, plan);
    items.push({
      ...report,
      reportDateString: dateOnly(report.reportDate) ?? '',
      planQuantityNumber: plan,
      actualQuantityNumber: actual,
      efficiencyPercent: efficiency,
      varianceQuantity: roundQuantity(actual - plan),
      shortfallQuantity: roundQuantity(Math.max(plan - actual, 0)),
      dailyWipQuantity: roundQuantity(Math.max(plan - actual, 0)),
      cumulativePlanQuantity: cumulativePlan,
      cumulativeActualQuantity: cumulativeActual,
      cumulativeVarianceQuantity: roundQuantity(cumulativeActual - cumulativePlan),
      cumulativeWipQuantity: roundQuantity(Math.max(cumulativePlan - cumulativeActual, 0)),
      cumulativeEfficiencyPercent: computeEfficiencyPercent(cumulativeActual, cumulativePlan),
      isShortfall: actual < plan
    });
  }
  const totalPlanQuantity = roundQuantity(cumulativePlan);
  const totalActualQuantity = roundQuantity(cumulativeActual);
  const summary: ProductionSummary = {
    totalPlanQuantity,
    totalActualQuantity,
    totalVarianceQuantity: roundQuantity(totalActualQuantity - totalPlanQuantity),
    totalShortfallQuantity: roundQuantity(Math.max(totalPlanQuantity - totalActualQuantity, 0)),
    totalWipQuantity: roundQuantity(Math.max(totalPlanQuantity - totalActualQuantity, 0)),
    overallEfficiencyPercent: computeEfficiencyPercent(totalActualQuantity, totalPlanQuantity),
    reportCount: items.length,
    shortfallReportCount: items.filter((item) => item.isShortfall).length,
    lastReportDate: items.length > 0 ? items[items.length - 1].reportDateString : null
  };
  return { items, summary };
}

export type ProductionRiskEvaluation = {
  severity: 'NONE' | 'WARNING' | 'CRITICAL';
  message: string;
  hasShortfall: boolean;
  overduePlan: boolean;
  lowEfficiency: boolean;
};

export function evaluateProductionRisk(
  summary: ProductionSummary,
  options: {
    status: ProductionPlanStatus;
    plannedShipDate?: Date | string | null;
    today: string;
    targetEfficiencyPercent?: number | null;
  }
): ProductionRiskEvaluation {
  if (options.status === 'CANCELLED' || options.status === 'COMPLETED') {
    return { severity: 'NONE', message: 'Plan closed.', hasShortfall: false, overduePlan: false, lowEfficiency: false };
  }
  const shipDate = dateOnly(options.plannedShipDate);
  const overduePlan = !!shipDate && shipDate < options.today;
  const hasShortfall = summary.totalShortfallQuantity > 0.00005;
  const target =
    options.targetEfficiencyPercent !== undefined && options.targetEfficiencyPercent !== null
      ? options.targetEfficiencyPercent
      : 100;
  const lowEfficiency =
    summary.reportCount > 0 && summary.overallEfficiencyPercent < target;
  if (overduePlan && (hasShortfall || summary.reportCount === 0)) {
    return {
      severity: 'CRITICAL',
      message:
        'Production plan ' + (shipDate ? '(ship date ' + shipDate + ') ' : '') +
        (summary.reportCount === 0
          ? 'has no daily reports yet'
          : 'is short by ' + summary.totalShortfallQuantity + ' units (' + summary.overallEfficiencyPercent + '% efficiency)'),
      hasShortfall,
      overduePlan,
      lowEfficiency
    };
  }
  if (hasShortfall || lowEfficiency) {
    return {
      severity: 'WARNING',
      message:
        'Production is short by ' + summary.totalShortfallQuantity + ' units (' +
        summary.overallEfficiencyPercent + '% overall efficiency)',
      hasShortfall,
      overduePlan,
      lowEfficiency
    };
  }
  return { severity: 'NONE', message: 'Production is on track.', hasShortfall, overduePlan, lowEfficiency };
}

export function computeInspectionPassRate(inspections: Array<{ status: string }>): {
  total: number;
  passed: number;
  failed: number;
  passRatePercent: number;
} {
  const total = inspections.length;
  const passed = inspections.filter((item) => item.status === 'PASS').length;
  const failed = inspections.filter((item) => item.status === 'FAIL' || item.status === 'PENDING_REINSPECTION').length;
  const decided = inspections.filter((item) => item.status === 'PASS' || item.status === 'FAIL' || item.status === 'PENDING_REINSPECTION').length;
  return {
    total,
    passed,
    failed,
    passRatePercent: decided > 0 ? Math.round((passed / decided) * 1000) / 10 : 0
  };
}

export function computeDefectOverdueState(
  dueDate: Date | string | null | undefined,
  status: string,
  today: string
): { isOverdue: boolean; overdueDays: number } {
  if (status === 'CLOSED' || status === 'CANCELLED' || status === 'RESOLVED') {
    return { isOverdue: false, overdueDays: 0 };
  }
  const due = dateOnly(dueDate);
  if (!due || due >= today) return { isOverdue: false, overdueDays: 0 };
  const diff = Math.round((Date.parse(today + 'T00:00:00.000Z') - Date.parse(due + 'T00:00:00.000Z')) / 86400000);
  return { isOverdue: true, overdueDays: Math.max(diff, 0) };
}

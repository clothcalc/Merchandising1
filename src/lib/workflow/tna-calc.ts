/**
 * Pure T&A date, status and critical-path calculations shared by services,
 * views, notifications and tests. All calendar comparisons use ISO date-only
 * strings (YYYY-MM-DD) so that a workspace time zone determines "today"
 * without drifting with server time.
 */

export type TnaDerivedStatus =
  | 'OVERDUE'
  | 'DUE_TODAY'
  | 'UPCOMING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'SKIPPED'
  | 'NOT_SCHEDULED';

export type TnaActivityCalcInput = {
  id: string;
  code: string;
  name: string;
  section: string;
  department: string;
  sortOrder: number;
  plannedDate: Date | string | null;
  revisedDate: Date | string | null;
  actualDate: Date | string | null;
  status: string;
  priority: string;
  isCritical: boolean;
  delayReason: string | null;
  remarks: string | null;
  buyerApprovalState: string;
  dependsOnCodes: string[];
  durationDays: number;
  responsibleUserId: string | null;
  attachmentDocumentId: string | null;
};

export type TnaActivityView = TnaActivityCalcInput & {
  plannedDateString: string | null;
  revisedDateString: string | null;
  actualDateString: string | null;
  effectiveDate: string | null;
  derivedStatus: TnaDerivedStatus;
  overdueDays: number;
  lateCompletionDays: number;
  delayDays: number;
  isOverdue: boolean;
  isDueToday: boolean;
  isCompletedLate: boolean;
};

export type TnaBlockingActivity = {
  id: string;
  code: string;
  name: string;
  reason: 'OVERDUE' | 'PROJECTED_AFTER_SHIPMENT';
  overdueDays: number;
  projectedFinishDate: string | null;
};

export type TnaRiskResult = {
  atRisk: boolean;
  severity: 'NONE' | 'WARNING' | 'CRITICAL';
  blockingActivities: TnaBlockingActivity[];
  projectedFinishDate: string | null;
  riskByCode: Record<
    string,
    { overdue: boolean; threatensShipment: boolean; projectedFinishDate: string | null; criticalAtRisk: boolean }
  >;
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function dateOnlyString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    if (DATE_ONLY.test(value.slice(0, 10))) return value.slice(0, 10);
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  }
  if (Number.isNaN(value.getTime())) return null;
  return value.toISOString().slice(0, 10);
}

export function parseDateOnly(value: string | Date | null | undefined): Date | null {
  const stringValue = dateOnlyString(value);
  if (!stringValue) return null;
  const parsed = new Date(stringValue + 'T00:00:00.000Z');
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function addDaysToDateString(dateString: string, days: number): string {
  const date = new Date(dateString + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addDaysToDate(value: Date, days: number): Date {
  return new Date(value.getTime() + days * 24 * 60 * 60 * 1000);
}

export function daysBetweenDateStrings(from: string, to: string): number {
  const fromMs = Date.parse(from + 'T00:00:00.000Z');
  const toMs = Date.parse(to + 'T00:00:00.000Z');
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
}

export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(now);
    const values: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') values[part.type] = part.value;
    }
    if (values.year && values.month && values.day) {
      return values.year + '-' + values.month + '-' + values.day;
    }
  } catch {
    // Fall back to UTC for an invalid time zone.
  }
  return now.toISOString().slice(0, 10);
}

export function computeActivityView(
  activity: TnaActivityCalcInput,
  today: string
): TnaActivityView {
  const planned = dateOnlyString(activity.plannedDate);
  const revised = dateOnlyString(activity.revisedDate);
  const actual = dateOnlyString(activity.actualDate);
  const effectiveDate = revised ?? planned;
  const completed = activity.status === 'COMPLETED' || activity.status === 'SKIPPED';

  let derivedStatus: TnaDerivedStatus;
  let overdueDays = 0;
  let lateCompletionDays = 0;

  if (activity.status === 'COMPLETED') {
    derivedStatus = 'COMPLETED';
    if (actual && effectiveDate && dateOnlyString(actual) && dateOnlyString(actual)! > effectiveDate) {
      lateCompletionDays = daysBetweenDateStrings(effectiveDate, actual);
    }
  } else if (activity.status === 'SKIPPED') {
    derivedStatus = 'SKIPPED';
  } else if (!effectiveDate) {
    derivedStatus = 'NOT_SCHEDULED';
  } else if (effectiveDate < today) {
    derivedStatus = 'OVERDUE';
    overdueDays = daysBetweenDateStrings(effectiveDate, today);
  } else if (effectiveDate === today) {
    derivedStatus = 'DUE_TODAY';
  } else if (activity.status === 'IN_PROGRESS') {
    derivedStatus = 'IN_PROGRESS';
  } else {
    derivedStatus = 'UPCOMING';
  }

  void completed;
  const delayDays = lateCompletionDays > 0 ? lateCompletionDays : overdueDays;

  return {
    ...activity,
    plannedDateString: planned,
    revisedDateString: revised,
    actualDateString: actual,
    effectiveDate,
    derivedStatus,
    overdueDays,
    lateCompletionDays,
    delayDays,
    isOverdue: derivedStatus === 'OVERDUE',
    isDueToday: derivedStatus === 'DUE_TODAY',
    isCompletedLate: lateCompletionDays > 0
  };
}

export function computeTnaRisk(
  activities: TnaActivityCalcInput[],
  options: { today: string; shipmentDate?: Date | string | null }
): TnaRiskResult {
  const today = options.today;
  const shipment = dateOnlyString(options.shipmentDate);
  const views = activities.map((activity) => computeActivityView(activity, today));
  const byCode = new Map(views.map((view) => [view.code, view]));
  const projectedCache = new Map<string, string>();

  const projectedFinish = (code: string, stack: Set<string>): string => {
    const cached = projectedCache.get(code);
    if (cached) return cached;
    const view = byCode.get(code);
    if (!view) return today;
    if (stack.has(code)) return view.effectiveDate ?? today;
    stack.add(code);

    const completed = view.status === 'COMPLETED' || view.status === 'SKIPPED';
    let finish: string;
    if (completed) {
      finish = view.actualDateString ?? view.effectiveDate ?? today;
    } else {
      const planned = view.effectiveDate ?? today;
      let start = planned < today ? today : planned;
      for (const dependencyCode of view.dependsOnCodes ?? []) {
        const dependency = byCode.get(dependencyCode);
        if (!dependency) continue;
        const dependencyFinish = projectedFinish(dependencyCode, stack);
        const dependencyPlanned = dependency.effectiveDate ?? today;
        // Only a dependency slipping beyond its own planned date pushes this
        // activity; normal schedule gaps between planned dates are respected.
        if (dependencyFinish > dependencyPlanned && dependencyFinish > start) {
          start = dependencyFinish;
        }
      }
      finish = addDaysToDateString(start, Math.max(view.durationDays ?? 0, 0));
    }

    stack.delete(code);
    projectedCache.set(code, finish);
    return finish;
  };

  const blocking: TnaBlockingActivity[] = [];
  const riskByCode: TnaRiskResult['riskByCode'] = {};
  let shipProjected: string | null = null;

  for (const view of views) {
    const finish = projectedFinish(view.code, new Set());
    if (view.code === 'SHIPMENT') shipProjected = finish;
    const incomplete = view.status !== 'COMPLETED' && view.status !== 'SKIPPED';
    const threatensShipment = !!(shipment && incomplete && finish > shipment);
    const overdue = view.isOverdue;
    if (view.isCritical && incomplete && (overdue || threatensShipment)) {
      blocking.push({
        id: view.id,
        code: view.code,
        name: view.name,
        reason: overdue ? 'OVERDUE' : 'PROJECTED_AFTER_SHIPMENT',
        overdueDays: view.overdueDays,
        projectedFinishDate: finish
      });
    }
    riskByCode[view.code] = {
      overdue,
      threatensShipment,
      projectedFinishDate: finish,
      criticalAtRisk: view.isCritical && incomplete && (overdue || threatensShipment)
    };
  }

  const anyOverdue = views.some((view) => view.isOverdue);
  const severity: TnaRiskResult['severity'] = blocking.length > 0 ? 'CRITICAL' : anyOverdue ? 'WARNING' : 'NONE';
  return {
    atRisk: blocking.length > 0,
    severity,
    blockingActivities: blocking,
    projectedFinishDate: shipProjected,
    riskByCode
  };
}

export function applyRiskToViews(
  views: TnaActivityView[],
  risk: TnaRiskResult
): Array<TnaActivityView & { projectedFinishDate: string | null; criticalAtRisk: boolean; threatensShipment: boolean }> {
  return views.map((view) => {
    const entry = risk.riskByCode[view.code];
    return {
      ...view,
      projectedFinishDate: entry?.projectedFinishDate ?? null,
      criticalAtRisk: entry?.criticalAtRisk ?? false,
      threatensShipment: entry?.threatensShipment ?? false
    };
  });
}

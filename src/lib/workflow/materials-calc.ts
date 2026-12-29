import type {
  ApprovalType,
  MaterialBookingStatus,
  MaterialProcessStatus,
  SampleCategory,
  SampleStatus
} from 'gmms-prisma-sqlite';

export type QuantityLike = number | string | { toString(): string };

export type DeliveryLike = {
  receivedQuantity: QuantityLike;
  acceptedQuantity: QuantityLike;
  rejectedQuantity: QuantityLike;
  deliveryDate?: Date | string | null;
};

export type DeliveryReconciliation = {
  requiredQuantity: number;
  totalReceived: number;
  totalAccepted: number;
  totalRejected: number;
  shortageQuantity: number;
  deliveryCount: number;
  progressPercent: number;
  isFullyDelivered: boolean;
  hasShortage: boolean;
  latestDeliveryDate: string | null;
};

export function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function toQuantityNumber(value: QuantityLike | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const numeric = typeof value === 'number' ? value : Number(value.toString());
  return Number.isFinite(numeric) ? roundQuantity(numeric) : 0;
}

export function dateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  }
  return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const fromMs = Date.parse(from + 'T00:00:00.000Z');
  const toMs = Date.parse(to + 'T00:00:00.000Z');
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
}

export function addDays(dateString: string, days: number): string {
  const date = new Date(dateString + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function computeDeliveryReconciliation(
  requiredQuantity: QuantityLike,
  deliveries: DeliveryLike[]
): DeliveryReconciliation {
  const required = toQuantityNumber(requiredQuantity);
  let totalReceived = 0;
  let totalAccepted = 0;
  let totalRejected = 0;
  let latestDeliveryDate: string | null = null;
  for (const delivery of deliveries) {
    totalReceived += toQuantityNumber(delivery.receivedQuantity);
    totalAccepted += toQuantityNumber(delivery.acceptedQuantity);
    totalRejected += toQuantityNumber(delivery.rejectedQuantity);
    const date = dateOnly(delivery.deliveryDate);
    if (date && (!latestDeliveryDate || date > latestDeliveryDate)) latestDeliveryDate = date;
  }
  totalReceived = roundQuantity(totalReceived);
  totalAccepted = roundQuantity(totalAccepted);
  totalRejected = roundQuantity(totalRejected);
  const shortage = roundQuantity(Math.max(required - totalAccepted, 0));
  const progressPercent = required > 0 ? Math.min(100, Math.round((totalAccepted / required) * 100)) : totalAccepted > 0 ? 100 : 0;
  return {
    requiredQuantity: required,
    totalReceived,
    totalAccepted,
    totalRejected,
    shortageQuantity: shortage,
    deliveryCount: deliveries.length,
    progressPercent,
    isFullyDelivered: required > 0 ? totalAccepted >= required : totalAccepted > 0,
    hasShortage: shortage > 0.00005,
    latestDeliveryDate
  };
}

export function computeMaterialBookingStatus(
  baseStatus: MaterialBookingStatus,
  requiredQuantity: QuantityLike,
  deliveries: DeliveryLike[],
  options: { today?: string; requiredInHouseDate?: Date | string | null } = {}
): MaterialBookingStatus {
  if (baseStatus === 'CANCELLED') return 'CANCELLED';
  const reconciliation = computeDeliveryReconciliation(requiredQuantity, deliveries);
  if (reconciliation.isFullyDelivered) return 'DELIVERED';
  if (reconciliation.deliveryCount > 0) {
    const due = dateOnly(options.requiredInHouseDate);
    if (options.today && due && due < options.today && reconciliation.hasShortage) return 'SHORT';
    return 'PARTIAL_DELIVERED';
  }
  if (options.today) {
    const due = dateOnly(options.requiredInHouseDate);
    if (due && due < options.today) return 'SHORT';
  }
  return baseStatus;
}

export type SampleTimelineState = {
  derivedStatus: 'OVERDUE' | 'DUE_TODAY' | 'UPCOMING' | 'NO_DUE_DATE' | 'CLOSED';
  overdueDays: number;
  daysUntilDue: number | null;
};

export function computeSampleTimelineState(
  status: SampleStatus,
  dueDate: Date | string | null | undefined,
  today: string
): SampleTimelineState {
  if (status === 'APPROVED' || status === 'REJECTED' || status === 'CANCELLED') {
    return { derivedStatus: 'CLOSED', overdueDays: 0, daysUntilDue: null };
  }
  const due = dateOnly(dueDate);
  if (!due) return { derivedStatus: 'NO_DUE_DATE', overdueDays: 0, daysUntilDue: null };
  const daysUntilDue = daysBetween(today, due);
  if (due < today) {
    return { derivedStatus: 'OVERDUE', overdueDays: Math.abs(daysUntilDue), daysUntilDue };
  }
  if (due === today) return { derivedStatus: 'DUE_TODAY', overdueDays: 0, daysUntilDue: 0 };
  return { derivedStatus: 'UPCOMING', overdueDays: 0, daysUntilDue };
}

export type ApprovalTimelineState = {
  isOverdue: boolean;
  overdueDays: number;
  daysUntilDue: number | null;
};

export function computeApprovalTimelineState(
  status: string,
  deadline: Date | string | null | undefined,
  today: string
): ApprovalTimelineState {
  if (status !== 'PENDING' && status !== 'DRAFT_REQUEST') {
    return { isOverdue: false, overdueDays: 0, daysUntilDue: null };
  }
  const due = dateOnly(deadline);
  if (!due) return { isOverdue: false, overdueDays: 0, daysUntilDue: null };
  const daysUntilDue = daysBetween(today, due);
  const isOverdue = due < today;
  return {
    isOverdue,
    overdueDays: isOverdue ? Math.abs(daysUntilDue) : 0,
    daysUntilDue
  };
}

export type StorageQuotaView = {
  limitBytes: number | null;
  usedBytes: number;
  pendingBytes: number;
  remainingBytes: number | null;
  percentUsed: number;
  unlimited: boolean;
  exhausted: boolean;
  message: string;
};

export function computeStorageQuota(
  limitBytes: number | null,
  usedBytes: number,
  pendingBytes = 0
): StorageQuotaView {
  const pending = Math.max(0, Math.round(pendingBytes));
  const used = Math.max(0, Math.round(usedBytes));
  if (limitBytes === null) {
    return {
      limitBytes: null,
      usedBytes: used,
      pendingBytes: pending,
      remainingBytes: null,
      percentUsed: 0,
      unlimited: true,
      exhausted: false,
      message: 'Document storage is not capped on this plan (' + formatBytes(used) + ' used).'
    };
  }
  const remaining = Math.max(limitBytes - used, 0);
  const exhausted = used + pending > limitBytes;
  const percentUsed = limitBytes > 0 ? Math.min(100, Math.round((used / limitBytes) * 100)) : used > 0 ? 100 : 0;
  return {
    limitBytes,
    usedBytes: used,
    pendingBytes: pending,
    remainingBytes: remaining,
    percentUsed,
    unlimited: false,
    exhausted,
    message: exhausted
      ? 'Storage limit reached (' + formatBytes(used) + ' of ' + formatBytes(limitBytes) +
        ' used, ' + formatBytes(remaining) + ' remaining). Upgrade your plan or remove old versions.'
      : formatBytes(remaining) + ' of ' + formatBytes(limitBytes) + ' remaining.'
  };
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return bytes + ' B';
}

export function sampleCategoryToApprovalType(category: SampleCategory): ApprovalType {
  switch (category) {
    case 'FIT':
      return 'FIT_SAMPLE';
    case 'SIZE_SET':
      return 'SIZE_SET';
    case 'PP':
      return 'PP_SAMPLE';
    case 'SHIPMENT':
      return 'SHIPMENT_SAMPLE';
    default:
      return 'OTHER';
  }
}

export function sampleCategoryToTnaCode(category: SampleCategory): string | null {
  switch (category) {
    case 'FIT':
      return 'FIT_SAMPLE_APPROVAL';
    case 'SIZE_SET':
      return 'SIZE_SET_APPROVAL';
    case 'PP':
      return 'PP_SAMPLE_APPROVAL';
    default:
      return null;
  }
}

export function approvalTypeToTnaCode(type: ApprovalType): string | null {
  switch (type) {
    case 'FIT_SAMPLE':
      return 'FIT_SAMPLE_APPROVAL';
    case 'SIZE_SET':
      return 'SIZE_SET_APPROVAL';
    case 'PP_SAMPLE':
      return 'PP_SAMPLE_APPROVAL';
    case 'LAB_DIP':
      return 'LAB_DIP_APPROVAL';
    case 'FABRIC':
      return 'BULK_FABRIC_IN_HOUSE';
    case 'TRIM':
      return 'BULK_TRIMS_IN_HOUSE';
    default:
      return null;
  }
}

export function approvalFeatureForType(type: ApprovalType): 'module.samples' | 'module.materials' | 'module.orders' {
  if (type === 'FABRIC' || type === 'TRIM' || type === 'LAB_DIP') return 'module.materials';
  if (type === 'PRICE') return 'module.orders';
  return 'module.samples';
}

type MaterialProcessState = {
  status: MaterialProcessStatus;
  label: string;
};

export function approvalDeadlineHint(
  status: string,
  deadline: Date | string | null | undefined,
  today: string
): { overdueDays: number; dueDate: string | null; daysUntilDue: number | null } {
  const state = computeApprovalTimelineState(status, deadline, today);
  return { overdueDays: state.overdueDays, dueDate: dateOnly(deadline), daysUntilDue: state.daysUntilDue };
}

export function describeMaterialProcess(status: MaterialProcessStatus): MaterialProcessState {
  const labels: Record<MaterialProcessStatus, string> = {
    NOT_STARTED: 'Not started',
    IN_PROGRESS: 'In progress',
    PASSED: 'Passed',
    FAILED: 'Failed',
    WAIVED: 'Waived'
  };
  return { status, label: labels[status] };
}

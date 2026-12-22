'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState, ValidationError } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import {
  closeProductionDailyReport,
  createProductionDailyReport,
  createProductionPlan,
  updateProductionDailyReport,
  updateProductionPlan,
  type ProductionPlanLineInput,
  type ProductionReportInput
} from '@/lib/workflow/production';
import {
  cancelInspection,
  closeDefect,
  createDefect,
  createInspection,
  createReinspection,
  recordInspectionResult,
  updateDefect,
  updateInspection,
  type DefectInput,
  type InspectionResultInput
} from '@/lib/workflow/quality';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function optionalTextValue(formData: FormData, key: string): string | null {
  const value = text(formData, key).trim();
  return value ? value : null;
}

function optionalTextUndefined(formData: FormData, key: string): string | undefined {
  const value = text(formData, key).trim();
  return value ? value : undefined;
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

function revalidateWorkspace(workspaceId: string): void {
  revalidatePath('/app/' + workspaceId, 'layout');
}

function parsePlanLinesJson(formData: FormData, key = 'linesJson'): ProductionPlanLineInput[] | undefined {
  const raw = text(formData, key).trim();
  if (!raw) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError('Please check the highlighted fields.', {
      [key]: 'Plan lines must be a valid JSON array.'
    });
  }
  if (!Array.isArray(parsed)) {
    throw new ValidationError('Please check the highlighted fields.', {
      [key]: 'Plan lines must be a valid JSON array.'
    });
  }
  return parsed as ProductionPlanLineInput[];
}

function parsePlanLines(formData: FormData): ProductionPlanLineInput[] {
  const sections = ['CUTTING', 'SEWING', 'FINISHING', 'PACKING'] as const;
  const lines: ProductionPlanLineInput[] = [];
  for (const section of sections) {
    const lineName = text(formData, 'line_' + section + '_name').trim();
    const plannedQuantity = text(formData, 'line_' + section + '_qty').trim();
    if (!lineName && !plannedQuantity) continue;
    lines.push({
      section,
      lineName: lineName || section.charAt(0) + section.slice(1).toLowerCase(),
      plannedQuantity,
      targetEfficiencyPercent: optionalTextValue(formData, 'line_' + section + '_target') ?? undefined,
      plannedStartDate: optionalTextValue(formData, 'line_' + section + '_start'),
      plannedEndDate: optionalTextValue(formData, 'line_' + section + '_end'),
      remarks: optionalTextValue(formData, 'line_' + section + '_remarks')
    });
  }
  return lines;
}

function parseDefectsJson(formData: FormData, key = 'defects'): DefectInput[] | undefined {
  const raw = text(formData, key).trim();
  if (!raw) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError('Please check the highlighted fields.', {
      [key]: 'Defect rows must be a valid JSON array.'
    });
  }
  if (!Array.isArray(parsed)) {
    throw new ValidationError('Please check the highlighted fields.', {
      [key]: 'Defect rows must be a valid JSON array.'
    });
  }
  return parsed as DefectInput[];
}

// ---------------------------------------------------------------------------
// Production plans and daily reports
// ---------------------------------------------------------------------------

export async function createProductionPlanAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createProductionPlan(session.userId, workspaceId, {
      productionOrderId: text(formData, 'productionOrderId'),
      plannedStartDate: optionalTextValue(formData, 'plannedStartDate'),
      plannedShipDate: optionalTextValue(formData, 'plannedShipDate'),
      status: (optionalTextUndefined(formData, 'status') as 'DRAFT' | 'ACTIVE' | 'ON_HOLD' | undefined) ?? 'DRAFT',
      notes: optionalTextValue(formData, 'notes'),
      lines: parsePlanLinesJson(formData) ?? parsePlanLines(formData)
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Production plan ' + result.planNo + ' created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateProductionPlanAction(
  workspaceId: string,
  planId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateProductionPlan(session.userId, workspaceId, planId, {
      plannedStartDate: optionalTextValue(formData, 'plannedStartDate'),
      plannedShipDate: optionalTextValue(formData, 'plannedShipDate'),
      status: optionalTextUndefined(formData, 'status') as
        | 'DRAFT'
        | 'ACTIVE'
        | 'ON_HOLD'
        | 'COMPLETED'
        | 'CANCELLED'
        | undefined,
      notes: optionalTextValue(formData, 'notes'),
      lines: parsePlanLinesJson(formData)
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Production plan updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createProductionReportAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: ProductionReportInput = {
      productionOrderId: text(formData, 'productionOrderId'),
      reportDate: optionalTextValue(formData, 'reportDate'),
      section: text(formData, 'section') as ProductionReportInput['section'],
      lineName: optionalTextValue(formData, 'lineName'),
      planQuantity: text(formData, 'planQuantity'),
      actualQuantity: text(formData, 'actualQuantity'),
      manpower: optionalTextValue(formData, 'manpower'),
      workingMinutes: optionalTextValue(formData, 'workingMinutes'),
      downtimeMinutes: optionalTextValue(formData, 'downtimeMinutes'),
      delayReason: optionalTextValue(formData, 'delayReason'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const report = await createProductionDailyReport(session.userId, workspaceId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Production report ' + report.reportNo + ' recorded.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateProductionReportAction(
  workspaceId: string,
  reportId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateProductionDailyReport(session.userId, workspaceId, reportId, {
      reportDate: optionalTextValue(formData, 'reportDate'),
      section: text(formData, 'section') as ProductionReportInput['section'],
      lineName: optionalTextValue(formData, 'lineName'),
      planQuantity: text(formData, 'planQuantity'),
      actualQuantity: text(formData, 'actualQuantity'),
      manpower: optionalTextValue(formData, 'manpower'),
      workingMinutes: optionalTextValue(formData, 'workingMinutes'),
      downtimeMinutes: optionalTextValue(formData, 'downtimeMinutes'),
      delayReason: optionalTextValue(formData, 'delayReason'),
      remarks: optionalTextValue(formData, 'remarks')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Production report updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function closeProductionReportAction(
  workspaceId: string,
  reportId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await closeProductionDailyReport(session.userId, workspaceId, reportId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Production report closed.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Quality inspections and corrective actions
// ---------------------------------------------------------------------------

export async function createInspectionAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createInspection(session.userId, workspaceId, {
      productionOrderId: text(formData, 'productionOrderId'),
      fabricBookingId: optionalTextValue(formData, 'fabricBookingId'),
      trimBookingId: optionalTextValue(formData, 'trimBookingId'),
      type: text(formData, 'type') as Parameters<typeof createInspection>[2]['type'],
      scheduledDate: optionalTextValue(formData, 'scheduledDate'),
      lotQuantity: optionalTextValue(formData, 'lotQuantity'),
      inspectionQuantity: optionalTextValue(formData, 'inspectionQuantity'),
      sampleSize: optionalTextValue(formData, 'sampleSize'),
      aqlStandard: optionalTextValue(formData, 'aqlStandard'),
      inspectorName: optionalTextValue(formData, 'inspectorName'),
      inspectionCompany: optionalTextValue(formData, 'inspectionCompany'),
      remarks: optionalTextValue(formData, 'remarks')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Quality inspection ' + result.inspectionNo + ' scheduled.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateInspectionAction(
  workspaceId: string,
  inspectionId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateInspection(session.userId, workspaceId, inspectionId, {
      type: text(formData, 'type') as Parameters<typeof updateInspection>[3]['type'],
      fabricBookingId: optionalTextValue(formData, 'fabricBookingId'),
      trimBookingId: optionalTextValue(formData, 'trimBookingId'),
      scheduledDate: optionalTextValue(formData, 'scheduledDate'),
      lotQuantity: optionalTextValue(formData, 'lotQuantity'),
      inspectionQuantity: optionalTextValue(formData, 'inspectionQuantity'),
      sampleSize: optionalTextValue(formData, 'sampleSize'),
      aqlStandard: optionalTextValue(formData, 'aqlStandard'),
      inspectorName: optionalTextValue(formData, 'inspectorName'),
      inspectionCompany: optionalTextValue(formData, 'inspectionCompany'),
      remarks: optionalTextValue(formData, 'remarks')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Quality inspection updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function recordInspectionResultAction(
  workspaceId: string,
  inspectionId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: InspectionResultInput = {
      status: text(formData, 'status') as 'PASS' | 'FAIL',
      inspectionDate: optionalTextValue(formData, 'inspectionDate'),
      lotQuantity: optionalTextValue(formData, 'lotQuantity'),
      inspectionQuantity: text(formData, 'inspectionQuantity'),
      sampleSize: text(formData, 'sampleSize'),
      aqlStandard: text(formData, 'aqlStandard'),
      inspectorName: text(formData, 'inspectorName'),
      inspectionCompany: optionalTextValue(formData, 'inspectionCompany'),
      result: optionalTextValue(formData, 'result'),
      remarks: optionalTextValue(formData, 'remarks'),
      defects: parseDefectsJson(formData),
      correctiveAction: optionalTextValue(formData, 'correctiveAction'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      responsibleParty: optionalTextValue(formData, 'responsibleParty'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      reInspectionDate: optionalTextValue(formData, 'reInspectionDate')
    };
    const result = await recordInspectionResult(session.userId, workspaceId, inspectionId, input);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message:
        'Quality result recorded: ' + result.status +
        (result.defectCount > 0 ? ' (' + result.defectCount + ' corrective action(s) created)' : '') + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createReinspectionAction(
  workspaceId: string,
  inspectionId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createReinspection(session.userId, workspaceId, inspectionId, {
      scheduledDate: optionalTextValue(formData, 'scheduledDate'),
      inspectorName: optionalTextValue(formData, 'inspectorName'),
      inspectionCompany: optionalTextValue(formData, 'inspectionCompany'),
      remarks: optionalTextValue(formData, 'remarks')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Re-inspection ' + result.inspectionNo + ' scheduled.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function cancelInspectionAction(
  workspaceId: string,
  inspectionId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await cancelInspection(session.userId, workspaceId, inspectionId, optionalTextValue(formData, 'reason'));
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Quality inspection cancelled.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createDefectAction(
  workspaceId: string,
  inspectionId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await createDefect(session.userId, workspaceId, {
      inspectionId,
      code: text(formData, 'code'),
      description: text(formData, 'description'),
      severity: (optionalTextUndefined(formData, 'severity') as DefectInput['severity']) ?? 'MAJOR',
      quantity: optionalTextValue(formData, 'quantity'),
      rootCause: optionalTextValue(formData, 'rootCause'),
      correctiveAction: text(formData, 'correctiveAction'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      responsibleParty: optionalTextValue(formData, 'responsibleParty'),
      dueDate: text(formData, 'dueDate'),
      reInspectionDate: optionalTextValue(formData, 'reInspectionDate')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Corrective action created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateDefectAction(
  workspaceId: string,
  defectId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateDefect(session.userId, workspaceId, defectId, {
      description: text(formData, 'description'),
      severity: text(formData, 'severity') as DefectInput['severity'],
      quantity: optionalTextValue(formData, 'quantity'),
      rootCause: optionalTextValue(formData, 'rootCause'),
      correctiveAction: text(formData, 'correctiveAction'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      responsibleParty: optionalTextValue(formData, 'responsibleParty'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      reInspectionDate: optionalTextValue(formData, 'reInspectionDate'),
      status: optionalTextUndefined(formData, 'status') as Parameters<typeof updateDefect>[3]['status']
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Corrective action updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function closeDefectAction(
  workspaceId: string,
  defectId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await closeDefect(session.userId, workspaceId, defectId, optionalTextValue(formData, 'note'));
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Corrective action closed.' };
  } catch (error) {
    return toActionState(error);
  }
}

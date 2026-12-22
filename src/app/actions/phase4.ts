'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import {
  cancelSample,
  createSample,
  reviseSample,
  submitSample,
  updateSample
} from '@/lib/workflow/samples';
import {
  cancelLabDip,
  createFabricBooking,
  createLabDip,
  createLabDipRound,
  createTrimBooking,
  recordFabricDelivery,
  recordTrimDelivery,
  updateFabricBooking,
  updateLabDip,
  updateTrimBooking
} from '@/lib/workflow/materials';
import {
  createApprovalRequest,
  decideApprovalRequest,
  requestApprovalChanges,
  submitApprovalRequest
} from '@/lib/workflow/approvals';
import type {
  ApprovalDecisionInput,
  ApprovalRequestInput,
  ApprovalSubmitInput
} from '@/lib/workflow/approvals';
import type { FabricBookingInput, FabricBookingUpdateInput, LabDipInput, LabDipUpdateInput, MaterialDeliveryInput, TrimBookingInput, TrimBookingUpdateInput } from '@/lib/workflow/materials';
import type { SampleInput, SampleRevisionInput, SampleSubmitInput, SampleUpdateInput } from '@/lib/workflow/samples';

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

// ---------------------------------------------------------------------------
// Samples
// ---------------------------------------------------------------------------

export async function createSampleAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: SampleInput = {
      orderId: text(formData, 'orderId'),
      productionOrderId: optionalTextValue(formData, 'productionOrderId'),
      category: text(formData, 'category') as SampleInput['category'],
      title: text(formData, 'title'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      requestDate: optionalTextValue(formData, 'requestDate'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      size: optionalTextValue(formData, 'size'),
      quantity: optionalTextValue(formData, 'quantity'),
      sampleRoom: optionalTextValue(formData, 'sampleRoom'),
      courier: optionalTextValue(formData, 'courier'),
      trackingNo: optionalTextValue(formData, 'trackingNo'),
      revisionReason: optionalTextValue(formData, 'revisionReason')
    };
    const sample = await createSample(session.userId, workspaceId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Sample ' + sample.sampleNo + ' requested.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateSampleAction(
  workspaceId: string,
  sampleId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const data: Record<string, unknown> = {
      title: text(formData, 'title'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      requestDate: optionalTextValue(formData, 'requestDate'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      completionDate: optionalTextValue(formData, 'completionDate'),
      size: optionalTextValue(formData, 'size'),
      quantity: optionalTextValue(formData, 'quantity'),
      sampleRoom: optionalTextValue(formData, 'sampleRoom'),
      courier: optionalTextValue(formData, 'courier'),
      trackingNo: optionalTextValue(formData, 'trackingNo')
    };
    const status = optionalTextUndefined(formData, 'status');
    if (status) data.status = status;
    const result = await updateSample(session.userId, workspaceId, sampleId, data as SampleUpdateInput);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message:
        'changedFields' in result && Array.isArray(result.changedFields) && result.changedFields.length > 0
          ? 'Sample updated (' + result.changedFields.join(', ') + ').'
          : 'No sample changes were needed.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function reviseSampleAction(
  workspaceId: string,
  sampleId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: SampleRevisionInput = {
      revisionReason: text(formData, 'revisionReason'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      size: optionalTextValue(formData, 'size'),
      quantity: optionalTextValue(formData, 'quantity'),
      sampleRoom: optionalTextValue(formData, 'sampleRoom'),
      courier: optionalTextValue(formData, 'courier'),
      trackingNo: optionalTextValue(formData, 'trackingNo')
    };
    const result = await reviseSample(session.userId, workspaceId, sampleId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Sample revision ' + result.revision.revisionNo + ' created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function submitSampleAction(
  workspaceId: string,
  sampleId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: SampleSubmitInput = { deadline: optionalTextValue(formData, 'deadline') };
    const result = await submitSample(session.userId, workspaceId, sampleId, input);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Sample submitted for buyer approval (' + result.approvalRequestId + ').'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function cancelSampleAction(
  workspaceId: string,
  sampleId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await cancelSample(session.userId, workspaceId, sampleId, optionalTextValue(formData, 'reason'));
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Sample cancelled.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------

export async function createApprovalRequestAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: ApprovalRequestInput = {
      orderId: text(formData, 'orderId'),
      productionOrderId: optionalTextValue(formData, 'productionOrderId'),
      sampleId: optionalTextValue(formData, 'sampleId'),
      labDipId: optionalTextValue(formData, 'labDipId'),
      fabricBookingId: optionalTextValue(formData, 'fabricBookingId'),
      trimBookingId: optionalTextValue(formData, 'trimBookingId'),
      type: text(formData, 'type') as ApprovalRequestInput['type'],
      title: text(formData, 'title'),
      description: optionalTextValue(formData, 'description'),
      deadline: optionalTextValue(formData, 'deadline'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      submitNow: formData.get('submitNow') === 'true'
    };
    const result = await createApprovalRequest(session.userId, workspaceId, input);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Approval request ' + result.approvalNo + ' created' + (input.submitNow ? ' and submitted.' : '.')
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function submitApprovalRequestAction(
  workspaceId: string,
  approvalRequestId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: ApprovalSubmitInput = {
      deadline: optionalTextValue(formData, 'deadline'),
      comments: optionalTextValue(formData, 'comments')
    };
    await submitApprovalRequest(session.userId, workspaceId, approvalRequestId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Approval request submitted to the buyer.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function decideApprovalRequestAction(
  workspaceId: string,
  approvalRequestId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: ApprovalDecisionInput = {
      status: text(formData, 'status') as ApprovalDecisionInput['status'],
      comments: optionalTextValue(formData, 'comments'),
      rejectionReason: optionalTextValue(formData, 'rejectionReason')
    };
    const result = await decideApprovalRequest(session.userId, workspaceId, approvalRequestId, input);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Buyer decision recorded: ' + result.status.toLowerCase().replace(/_/g, ' ') + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function requestApprovalChangesAction(
  workspaceId: string,
  approvalRequestId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await requestApprovalChanges(session.userId, workspaceId, approvalRequestId, {
      reason: text(formData, 'reason')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Changes requested and recorded on the approval history.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Fabric bookings
// ---------------------------------------------------------------------------

export async function createFabricBookingAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: FabricBookingInput = {
      productionOrderId: text(formData, 'productionOrderId'),
      supplierId: optionalTextValue(formData, 'supplierId'),
      fabricName: text(formData, 'fabricName'),
      composition: optionalTextValue(formData, 'composition'),
      construction: optionalTextValue(formData, 'construction'),
      gsm: optionalTextValue(formData, 'gsm'),
      color: optionalTextValue(formData, 'color'),
      consumptionPerPiece: optionalTextValue(formData, 'consumptionPerPiece'),
      requiredQuantity: text(formData, 'requiredQuantity'),
      unit: text(formData, 'unit') || 'kg',
      bookingDate: optionalTextValue(formData, 'bookingDate'),
      requiredInHouseDate: optionalTextValue(formData, 'requiredInHouseDate'),
      labDipRequired: formData.get('labDipRequired') === 'true',
      bulkDyeingStatus: (optionalTextUndefined(formData, 'bulkDyeingStatus') as FabricBookingInput['bulkDyeingStatus']) ?? undefined,
      testingStatus: (optionalTextUndefined(formData, 'testingStatus') as FabricBookingInput['testingStatus']) ?? undefined,
      inspectionStatus: (optionalTextUndefined(formData, 'inspectionStatus') as FabricBookingInput['inspectionStatus']) ?? undefined,
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const result = await createFabricBooking(session.userId, workspaceId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Fabric booking ' + result.fabricBookingNo + ' created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateFabricBookingAction(
  workspaceId: string,
  bookingId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: FabricBookingUpdateInput = {
      supplierId: optionalTextValue(formData, 'supplierId'),
      fabricName: text(formData, 'fabricName'),
      composition: optionalTextValue(formData, 'composition'),
      construction: optionalTextValue(formData, 'construction'),
      gsm: optionalTextValue(formData, 'gsm'),
      color: optionalTextValue(formData, 'color'),
      consumptionPerPiece: optionalTextValue(formData, 'consumptionPerPiece'),
      requiredQuantity: text(formData, 'requiredQuantity'),
      unit: text(formData, 'unit'),
      bookingDate: optionalTextValue(formData, 'bookingDate'),
      requiredInHouseDate: optionalTextValue(formData, 'requiredInHouseDate'),
      bulkDyeingStatus: (optionalTextUndefined(formData, 'bulkDyeingStatus') as FabricBookingUpdateInput['bulkDyeingStatus']) ?? undefined,
      testingStatus: (optionalTextUndefined(formData, 'testingStatus') as FabricBookingUpdateInput['testingStatus']) ?? undefined,
      testingDate: optionalTextValue(formData, 'testingDate'),
      inspectionStatus: (optionalTextUndefined(formData, 'inspectionStatus') as FabricBookingUpdateInput['inspectionStatus']) ?? undefined,
      inspectionDate: optionalTextValue(formData, 'inspectionDate'),
      inHouseDate: optionalTextValue(formData, 'inHouseDate'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const status = optionalTextUndefined(formData, 'status');
    if (status) input.status = status as FabricBookingUpdateInput['status'];
    await updateFabricBooking(session.userId, workspaceId, bookingId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Fabric booking updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function recordFabricDeliveryAction(
  workspaceId: string,
  bookingId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: MaterialDeliveryInput = {
      deliveryDate: optionalTextValue(formData, 'deliveryDate'),
      receivedQuantity: text(formData, 'receivedQuantity'),
      acceptedQuantity: text(formData, 'acceptedQuantity'),
      rejectedQuantity: text(formData, 'rejectedQuantity') || '0',
      referenceNo: optionalTextValue(formData, 'referenceNo'),
      rejectedReason: optionalTextValue(formData, 'rejectedReason'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const result = await recordFabricDelivery(session.userId, workspaceId, bookingId, input);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Fabric delivery recorded. Shortage: ' + result.reconciliation.shortageQuantity + ' (' + result.status + ').'
    };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Trim bookings
// ---------------------------------------------------------------------------

export async function createTrimBookingAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: TrimBookingInput = {
      productionOrderId: text(formData, 'productionOrderId'),
      supplierId: optionalTextValue(formData, 'supplierId'),
      trimCategory: text(formData, 'trimCategory') as TrimBookingInput['trimCategory'],
      itemName: text(formData, 'itemName'),
      description: optionalTextValue(formData, 'description'),
      requiredQuantity: text(formData, 'requiredQuantity'),
      unit: text(formData, 'unit') || 'pcs',
      bookingDate: optionalTextValue(formData, 'bookingDate'),
      requiredInHouseDate: optionalTextValue(formData, 'requiredInHouseDate'),
      productionStatus: (optionalTextUndefined(formData, 'productionStatus') as TrimBookingInput['productionStatus']) ?? undefined,
      inspectionStatus: (optionalTextUndefined(formData, 'inspectionStatus') as TrimBookingInput['inspectionStatus']) ?? undefined,
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const result = await createTrimBooking(session.userId, workspaceId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Trim booking ' + result.trimBookingNo + ' created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateTrimBookingAction(
  workspaceId: string,
  bookingId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: TrimBookingUpdateInput = {
      supplierId: optionalTextValue(formData, 'supplierId'),
      trimCategory: text(formData, 'trimCategory') as TrimBookingUpdateInput['trimCategory'],
      itemName: text(formData, 'itemName'),
      description: optionalTextValue(formData, 'description'),
      requiredQuantity: text(formData, 'requiredQuantity'),
      unit: text(formData, 'unit'),
      bookingDate: optionalTextValue(formData, 'bookingDate'),
      requiredInHouseDate: optionalTextValue(formData, 'requiredInHouseDate'),
      productionStatus: (optionalTextUndefined(formData, 'productionStatus') as TrimBookingUpdateInput['productionStatus']) ?? undefined,
      inspectionStatus: (optionalTextUndefined(formData, 'inspectionStatus') as TrimBookingUpdateInput['inspectionStatus']) ?? undefined,
      inspectionDate: optionalTextValue(formData, 'inspectionDate'),
      inHouseDate: optionalTextValue(formData, 'inHouseDate'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const status = optionalTextUndefined(formData, 'status');
    if (status) input.status = status as TrimBookingUpdateInput['status'];
    await updateTrimBooking(session.userId, workspaceId, bookingId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Trim booking updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function recordTrimDeliveryAction(
  workspaceId: string,
  bookingId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: MaterialDeliveryInput = {
      deliveryDate: optionalTextValue(formData, 'deliveryDate'),
      receivedQuantity: text(formData, 'receivedQuantity'),
      acceptedQuantity: text(formData, 'acceptedQuantity'),
      rejectedQuantity: text(formData, 'rejectedQuantity') || '0',
      referenceNo: optionalTextValue(formData, 'referenceNo'),
      rejectedReason: optionalTextValue(formData, 'rejectedReason'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const result = await recordTrimDelivery(session.userId, workspaceId, bookingId, input);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Trim delivery recorded. Shortage: ' + result.reconciliation.shortageQuantity + ' (' + result.status + ').'
    };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Lab dips
// ---------------------------------------------------------------------------

export async function createLabDipAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: LabDipInput = {
      productionOrderId: text(formData, 'productionOrderId'),
      fabricBookingId: optionalTextValue(formData, 'fabricBookingId'),
      supplierId: optionalTextValue(formData, 'supplierId'),
      colorName: text(formData, 'colorName'),
      colorCode: optionalTextValue(formData, 'colorCode'),
      targetDate: optionalTextValue(formData, 'targetDate'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    const result = await createLabDip(session.userId, workspaceId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Lab dip ' + result.labDipNo + ' created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateLabDipAction(
  workspaceId: string,
  labDipId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const input: LabDipUpdateInput = {
      fabricBookingId: optionalTextValue(formData, 'fabricBookingId'),
      supplierId: optionalTextValue(formData, 'supplierId'),
      colorName: text(formData, 'colorName'),
      colorCode: optionalTextValue(formData, 'colorCode'),
      targetDate: optionalTextValue(formData, 'targetDate'),
      responsibleUserId: optionalTextValue(formData, 'responsibleUserId'),
      remarks: optionalTextValue(formData, 'remarks')
    };
    await updateLabDip(session.userId, workspaceId, labDipId, input);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Lab dip updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createLabDipRoundAction(
  workspaceId: string,
  labDipId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createLabDipRound(session.userId, workspaceId, labDipId, {
      submittedDate: optionalTextValue(formData, 'submittedDate'),
      deadline: optionalTextValue(formData, 'deadline'),
      notes: optionalTextValue(formData, 'notes')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Lab dip round ' + result.roundNo + ' submitted for buyer approval.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function cancelLabDipAction(
  workspaceId: string,
  labDipId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await cancelLabDip(session.userId, workspaceId, labDipId, optionalTextValue(formData, 'reason'));
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Lab dip cancelled.' };
  } catch (error) {
    return toActionState(error);
  }
}

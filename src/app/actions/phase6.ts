'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import {
  changeShipmentStatus,
  createShipment,
  decideShipmentException,
  recordShipmentBuyerConfirmation,
  requestShipmentException,
  updateShipment,
  updateShipmentAllocations,
  type ShipmentAllocationInput
} from '@/lib/workflow/shipments';
import {
  cancelCommercialInvoice,
  createCommercialInvoice,
  issueCommercialInvoice,
  reviseCommercialInvoice,
  updateCommercialInvoice
} from '@/lib/workflow/commercial-documents';
import {
  cancelPaymentReceipt,
  confirmPaymentReceipt,
  createPaymentReceipt
} from '@/lib/workflow/payments';
import type { ShipmentStatus } from 'gmms-prisma-sqlite';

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

function shipmentFieldsFromForm(formData: FormData) {
  return {
    mode: optionalTextUndefined(formData, 'mode') as
      | 'SEA'
      | 'AIR'
      | 'ROAD'
      | 'RAIL'
      | 'COURIER'
      | 'MULTIMODAL'
      | undefined,
    shipmentType: optionalTextUndefined(formData, 'shipmentType') as
      | 'FULL'
      | 'PARTIAL'
      | 'CONSOLIDATED'
      | 'BALANCE'
      | undefined,
    forwarderName: optionalTextValue(formData, 'forwarderName'),
    carrierName: optionalTextValue(formData, 'carrierName'),
    vesselName: optionalTextValue(formData, 'vesselName'),
    voyageNo: optionalTextValue(formData, 'voyageNo'),
    containerNo: optionalTextValue(formData, 'containerNo'),
    sealNo: optionalTextValue(formData, 'sealNo'),
    blNo: optionalTextValue(formData, 'blNo'),
    blDate: optionalTextValue(formData, 'blDate'),
    portOfLoading: optionalTextValue(formData, 'portOfLoading'),
    portOfDischarge: optionalTextValue(formData, 'portOfDischarge'),
    destinationCountry: optionalTextValue(formData, 'destinationCountry'),
    incoterms: optionalTextValue(formData, 'incoterms'),
    etd: optionalTextValue(formData, 'etd'),
    eta: optionalTextValue(formData, 'eta'),
    exFactoryDate: optionalTextValue(formData, 'exFactoryDate'),
    cargoHandoverDate: optionalTextValue(formData, 'cargoHandoverDate'),
    actualShipmentDate: optionalTextValue(formData, 'actualShipmentDate'),
    cartons: optionalTextValue(formData, 'cartons'),
    grossWeightKg: optionalTextValue(formData, 'grossWeightKg'),
    netWeightKg: optionalTextValue(formData, 'netWeightKg'),
    cbm: optionalTextValue(formData, 'cbm'),
    notes: optionalTextValue(formData, 'notes')
  };
}

// ---------------------------------------------------------------------------
// Shipments
// ---------------------------------------------------------------------------

export async function createShipmentAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createShipment(session.userId, workspaceId, {
      orderId: text(formData, 'orderId'),
      ...shipmentFieldsFromForm(formData)
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Shipment ' + result.shipmentNo + ' created.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateShipmentAction(
  workspaceId: string,
  shipmentId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateShipment(session.userId, workspaceId, shipmentId, shipmentFieldsFromForm(formData));
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Shipment updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateShipmentAllocationsAction(
  workspaceId: string,
  shipmentId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const allocations: ShipmentAllocationInput[] = [];
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith('qty_') || typeof value !== 'string') continue;
      const productionOrderId = key.slice(4);
      const quantity = value.trim();
      if (!quantity) continue;
      const cartonsRaw = text(formData, 'cartons_' + productionOrderId).trim();
      allocations.push({
        productionOrderId,
        shippedQuantity: quantity,
        cartons: cartonsRaw ? cartonsRaw : null,
        remarks: optionalTextValue(formData, 'remarks_' + productionOrderId)
      });
    }
    const result = await updateShipmentAllocations(session.userId, workspaceId, shipmentId, { allocations });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message:
        'Allocations saved: ' + result.allocationCount + ' production order(s), ' +
        result.totalShippedQuantity + ' unit(s).'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function changeShipmentStatusAction(
  workspaceId: string,
  shipmentId: string,
  status: ShipmentStatus,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await changeShipmentStatus(session.userId, workspaceId, shipmentId, {
      status,
      cancelReason: optionalTextValue(formData, 'cancelReason')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Shipment ' + result.shipmentNo + ' is now ' + result.status.toLowerCase() + '.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function requestShipmentExceptionAction(
  workspaceId: string,
  shipmentId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const productionOrderId = optionalTextValue(formData, 'productionOrderId');
    const result = await requestShipmentException(session.userId, workspaceId, shipmentId, {
      productionOrderId: productionOrderId && productionOrderId !== 'ORDER' ? productionOrderId : null,
      excessQuantity: text(formData, 'excessQuantity'),
      reason: text(formData, 'reason')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Over-shipment exception requested.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function decideShipmentExceptionAction(
  workspaceId: string,
  exceptionId: string,
  decision: 'APPROVED' | 'REJECTED',
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await decideShipmentException(session.userId, workspaceId, exceptionId, {
      decision,
      decisionNote: optionalTextValue(formData, 'decisionNote')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Exception ' + decision.toLowerCase() + '.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function recordBuyerConfirmationAction(
  workspaceId: string,
  shipmentId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const status = text(formData, 'status');
    await recordShipmentBuyerConfirmation(session.userId, workspaceId, shipmentId, {
      status: status === 'DISPUTED' ? 'DISPUTED' : 'CONFIRMED',
      confirmedBy: optionalTextValue(formData, 'confirmedBy'),
      confirmedAt: optionalTextValue(formData, 'confirmedAt'),
      note: optionalTextValue(formData, 'note')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Buyer confirmation recorded.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Commercial invoices
// ---------------------------------------------------------------------------

export async function createInvoiceAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createCommercialInvoice(session.userId, workspaceId, {
      orderId: text(formData, 'orderId'),
      invoiceNo: optionalTextValue(formData, 'invoiceNo'),
      issueDate: optionalTextValue(formData, 'issueDate'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      paymentTerms: optionalTextValue(formData, 'paymentTerms'),
      buyerReference: optionalTextValue(formData, 'buyerReference'),
      notes: optionalTextValue(formData, 'notes'),
      lines: [
        {
          description: text(formData, 'description'),
          styleNo: optionalTextValue(formData, 'styleNo'),
          quantity: text(formData, 'quantity'),
          unit: optionalTextValue(formData, 'unit'),
          unitPrice: text(formData, 'unitPrice')
        }
      ]
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Commercial invoice ' + result.invoiceNo + ' created for ' + result.totalAmount + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateInvoiceAction(
  workspaceId: string,
  invoiceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const lineCountRaw = text(formData, 'lineCount').trim();
    let lines:
      | Array<{ description: string; styleNo: string | null; quantity: string; unit: string | null; unitPrice: string }>
      | undefined;
    if (lineCountRaw) {
      const lineCount = Math.min(Math.max(Number.parseInt(lineCountRaw, 10) || 0, 0), 100);
      lines = [];
      for (let index = 0; index < lineCount; index += 1) {
        const description = text(formData, 'line_description_' + index).trim();
        const quantity = text(formData, 'line_quantity_' + index).trim();
        const unitPrice = text(formData, 'line_unitPrice_' + index).trim();
        const styleNo = optionalTextValue(formData, 'line_styleNo_' + index);
        const unit = optionalTextValue(formData, 'line_unit_' + index);
        if (!description && !quantity && !unitPrice) continue;
        lines.push({ description, styleNo, quantity, unit, unitPrice });
      }
    }
    await updateCommercialInvoice(session.userId, workspaceId, invoiceId, {
      issueDate: optionalTextValue(formData, 'issueDate'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      paymentTerms: optionalTextValue(formData, 'paymentTerms'),
      buyerReference: optionalTextValue(formData, 'buyerReference'),
      notes: optionalTextValue(formData, 'notes'),
      ...(lines !== undefined ? { lines } : {})
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Commercial invoice updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function issueInvoiceAction(
  workspaceId: string,
  invoiceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await issueCommercialInvoice(session.userId, workspaceId, invoiceId, {
      issueDate: optionalTextValue(formData, 'issueDate'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      paymentTerms: optionalTextValue(formData, 'paymentTerms'),
      buyerReference: optionalTextValue(formData, 'buyerReference'),
      notes: optionalTextValue(formData, 'notes')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Commercial invoice ' + result.invoiceNo + ' issued.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function cancelInvoiceAction(
  workspaceId: string,
  invoiceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await cancelCommercialInvoice(session.userId, workspaceId, invoiceId, {
      cancelReason: text(formData, 'cancelReason')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Commercial invoice ' + result.invoiceNo + ' cancelled.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function reviseInvoiceAction(
  workspaceId: string,
  invoiceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await reviseCommercialInvoice(session.userId, workspaceId, invoiceId, {
      invoiceNo: optionalTextValue(formData, 'invoiceNo'),
      issueDate: optionalTextValue(formData, 'issueDate'),
      dueDate: optionalTextValue(formData, 'dueDate'),
      paymentTerms: optionalTextValue(formData, 'paymentTerms'),
      buyerReference: optionalTextValue(formData, 'buyerReference'),
      notes: optionalTextValue(formData, 'notes'),
      reason: optionalTextValue(formData, 'reason')
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Revision ' + result.revisionNo + ' created as ' + result.invoiceNo + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Payment receipts
// ---------------------------------------------------------------------------

export async function createReceiptAction(
  workspaceId: string,
  invoiceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createPaymentReceipt(session.userId, workspaceId, {
      invoiceId,
      receiptNo: optionalTextValue(formData, 'receiptNo'),
      amount: text(formData, 'amount'),
      receivedDate: optionalTextValue(formData, 'receivedDate'),
      method: optionalTextUndefined(formData, 'method') as
        | 'BANK_TRANSFER'
        | 'LC'
        | 'TT'
        | 'CHEQUE'
        | 'CASH'
        | 'OTHER'
        | undefined,
      reference: optionalTextValue(formData, 'reference'),
      bankName: optionalTextValue(formData, 'bankName'),
      notes: optionalTextValue(formData, 'notes')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Payment receipt ' + result.receiptNo + ' recorded as draft.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function confirmReceiptAction(
  workspaceId: string,
  receiptId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await confirmPaymentReceipt(session.userId, workspaceId, receiptId);
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message:
        'Receipt ' + result.receiptNo + ' confirmed - invoice is ' + result.invoiceStatus.toLowerCase() +
        ', outstanding ' + result.outstandingAmount + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function cancelReceiptAction(
  workspaceId: string,
  receiptId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await cancelPaymentReceipt(session.userId, workspaceId, receiptId, {
      cancelReason: text(formData, 'cancelReason')
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Receipt ' + result.receiptNo + ' cancelled.' };
  } catch (error) {
    return toActionState(error);
  }
}

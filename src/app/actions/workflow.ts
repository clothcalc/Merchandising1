'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { ValidationError, toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import {
  approveCostingVersion,
  createCostingRevision,
  createCostingSheet,
  rejectCostingVersion,
  submitCostingVersion,
  updateCostingVersion,
  type CostingLineInput
} from '@/lib/workflow/costing';
import { createCostingTemplate, cloneCostingTemplate, createProductCategory } from '@/lib/workflow/catalog';
import { addDocumentVersion, uploadDocument, type DocumentTargetType } from '@/lib/workflow/documents';
import {
  cancelRfq,
  createInquiry,
  createRfq,
  transitionInquiry,
  updateInquiry,
  type InquiryInput
} from '@/lib/workflow/inquiries';
import {
  createFactoryQuotation,
  reviseFactoryQuotation
} from '@/lib/workflow/factory-quotations';
import {
  allocateProductionOrder,
  cancelOrder,
  changeOrderStatus,
  confirmOrder,
  setOrderBreakdowns,
  updateOrder,
  updateProductionOrder
} from '@/lib/workflow/orders';
import {
  acceptQuotation,
  approveQuotation,
  convertQuotationToOrder,
  createQuotation,
  recordQuotationNegotiation,
  rejectQuotation,
  reviseQuotation,
  submitQuotation,
  withdrawQuotation
} from '@/lib/workflow/quotations';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function checked(formData: FormData, key: string): boolean {
  return formData.get(key) === 'true';
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

function revalidateWorkspace(workspaceId: string): void {
  revalidatePath('/app/' + workspaceId, 'layout');
}

// ---------------------------------------------------------------------------
// Catalog: product categories and costing templates
// ---------------------------------------------------------------------------

export async function createProductCategoryAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await createProductCategory(session.userId, workspaceId, {
      code: text(formData, 'code'),
      name: text(formData, 'name'),
      description: text(formData, 'description') || null
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Product category created.' };
}

function parseTemplateLines(raw: string): Array<{ category: string; label: string; defaultUnit: string | null; isRequired: boolean }> {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('|').map((part) => part.trim());
      const category = (parts[0] ?? '').toUpperCase();
      const label = parts[1] ?? '';
      const unit = parts[2] ? parts[2] : null;
      const requiredFlag = (parts[3] ?? '').toLowerCase();
      return {
        category,
        label,
        defaultUnit: unit,
        isRequired: requiredFlag === 'required' || requiredFlag === 'yes' || requiredFlag === 'true'
      };
    });
  return lines;
}

export async function createCostingTemplateAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await createCostingTemplate(session.userId, workspaceId, {
      name: text(formData, 'name'),
      categoryId: text(formData, 'categoryId') || null,
      description: text(formData, 'description') || null,
      lines: parseTemplateLines(text(formData, 'lines'))
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Costing template created.' };
}

export async function cloneCostingTemplateAction(
  workspaceId: string,
  templateId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await cloneCostingTemplate(session.userId, workspaceId, templateId, {
      name: text(formData, 'name'),
      categoryId: text(formData, 'categoryId') || null,
      description: text(formData, 'description') || null
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Template cloned.' };
}

// ---------------------------------------------------------------------------
// Inquiries and RFQs
// ---------------------------------------------------------------------------

function inquiryInputFromForm(formData: FormData): InquiryInput {
  return {
    reference: text(formData, 'reference') || null,
    buyerId: text(formData, 'buyerId'),
    buyerContactId: text(formData, 'buyerContactId') || null,
    styleId: text(formData, 'styleId') || null,
    styleNo: text(formData, 'styleNo') || null,
    description: text(formData, 'description'),
    categoryId: text(formData, 'categoryId'),
    fabricComposition: text(formData, 'fabricComposition') || null,
    fabricConstruction: text(formData, 'fabricConstruction') || null,
    gsm: text(formData, 'gsm'),
    colors: text(formData, 'colors') || null,
    sizeRange: text(formData, 'sizeRange') || null,
    quantity: text(formData, 'quantity'),
    targetFob: text(formData, 'targetFob'),
    currency: text(formData, 'currency'),
    targetDeliveryDate: text(formData, 'targetDeliveryDate'),
    sampleRequirements: text(formData, 'sampleRequirements') || null,
    receivedAt: text(formData, 'receivedAt') || null,
    quotationDeadline: text(formData, 'quotationDeadline') || null,
    assignedMerchandiserId: text(formData, 'assignedMerchandiserId'),
    priority: text(formData, 'priority') as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT',
    buyerInstructions: text(formData, 'buyerInstructions') || null
  };
}

export async function createInquiryAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let inquiryId: string;
  try {
    const result = await createInquiry(session.userId, workspaceId, inquiryInputFromForm(formData));
    inquiryId = result.id;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/inquiries/' + inquiryId);
}

export async function updateInquiryAction(
  workspaceId: string,
  inquiryId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateInquiry(session.userId, workspaceId, inquiryId, inquiryInputFromForm(formData));
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/inquiries/' + inquiryId);
}

export async function transitionInquiryAction(
  workspaceId: string,
  inquiryId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await transitionInquiry(session.userId, workspaceId, inquiryId, {
      status: text(formData, 'status'),
      note: text(formData, 'note') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Inquiry moved to ' + result.status.replace(/_/g, ' ').toLowerCase() + '.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createRfqAction(
  workspaceId: string,
  inquiryId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createRfq(session.userId, workspaceId, inquiryId, {
      factoryId: text(formData, 'factoryId'),
      dueAt: text(formData, 'dueAt') || null,
      notes: text(formData, 'notes') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'RFQ ' + result.reference + ' sent to factory.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function cancelRfqAction(
  workspaceId: string,
  rfqId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await cancelRfq(session.userId, workspaceId, rfqId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'RFQ cancelled.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createFactoryQuotationAction(
  workspaceId: string,
  inquiryId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createFactoryQuotation(session.userId, workspaceId, {
      inquiryId,
      rfqId: text(formData, 'rfqId') || null,
      factoryId: text(formData, 'factoryId'),
      fobPrice: text(formData, 'fobPrice'),
      currency: text(formData, 'currency') || null,
      moq: text(formData, 'moq'),
      leadTimeDays: text(formData, 'leadTimeDays'),
      capacityNotes: text(formData, 'capacityNotes') || null,
      validUntil: text(formData, 'validUntil') || null,
      notes: text(formData, 'notes') || null,
      documentId: text(formData, 'documentId') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Factory quotation ' + result.reference + ' recorded.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function reviseFactoryQuotationAction(
  workspaceId: string,
  factoryQuotationId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await reviseFactoryQuotation(session.userId, workspaceId, factoryQuotationId, {
      fobPrice: text(formData, 'fobPrice'),
      currency: text(formData, 'currency') || null,
      moq: text(formData, 'moq'),
      leadTimeDays: text(formData, 'leadTimeDays'),
      capacityNotes: text(formData, 'capacityNotes') || null,
      validUntil: text(formData, 'validUntil') || null,
      notes: text(formData, 'notes') || null,
      documentId: text(formData, 'documentId') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Factory quotation revised to v' + result.versionNo + '.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

async function extractFile(formData: FormData): Promise<{ fileName: string; mimeType: string | null; bytes: Uint8Array }> {
  const value = formData.get('file');
  if (!value || typeof value === 'string') {
    throw new ValidationError('Choose a file to upload.', { file: 'Choose a file.' });
  }
  const file = value as File;
  if (file.size === 0) {
    throw new ValidationError('The uploaded file is empty.', { file: 'Choose a non-empty file.' });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { fileName: file.name, mimeType: file.type || null, bytes };
}

export async function uploadDocumentAction(
  workspaceId: string,
  targetType: DocumentTargetType,
  targetId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const file = await extractFile(formData);
    await uploadDocument(session.userId, workspaceId, {
      targetType,
      targetId,
      title: text(formData, 'title'),
      category: text(formData, 'category'),
      description: text(formData, 'description') || null,
      isConfidential: checked(formData, 'isConfidential'),
      fileName: file.fileName,
      mimeType: file.mimeType,
      content: file.bytes
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Document uploaded.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function addDocumentVersionAction(
  workspaceId: string,
  documentId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const file = await extractFile(formData);
    const result = await addDocumentVersion(session.userId, workspaceId, documentId, {
      fileName: file.fileName,
      mimeType: file.mimeType,
      content: file.bytes,
      changeNote: text(formData, 'changeNote') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Document version ' + result.versionNo + ' uploaded.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Costing
// ---------------------------------------------------------------------------

export async function createCostingSheetAction(
  workspaceId: string,
  inquiryId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let sheetId: string;
  try {
    const result = await createCostingSheet(session.userId, workspaceId, {
      inquiryId,
      templateId: text(formData, 'templateId') || null,
      title: text(formData, 'title') || null
    });
    sheetId = result.id;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/costing/' + sheetId);
}

export async function createCostingSheetInlineAction(
  workspaceId: string,
  inquiryId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createCostingSheet(session.userId, workspaceId, {
      inquiryId,
      templateId: text(formData, 'templateId') || null,
      title: text(formData, 'title') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Costing sheet created.' };
  } catch (error) {
    return toActionState(error);
  }
}

function parseCostingLines(formData: FormData): CostingLineInput[] {
  const rawCount = Number(text(formData, 'lineCount'));
  const count = Number.isFinite(rawCount) ? Math.min(Math.max(Math.floor(rawCount), 0), 100) : 0;
  const lines: CostingLineInput[] = [];
  for (let index = 0; index < count; index += 1) {
    const category = text(formData, 'lineCategory_' + index).trim();
    const label = text(formData, 'lineLabel_' + index).trim();
    if (!category && !label) continue;
    lines.push({
      category,
      label,
      consumption: text(formData, 'lineConsumption_' + index),
      unit: text(formData, 'lineUnit_' + index) || null,
      unitCost: text(formData, 'lineUnitCost_' + index),
      isIncluded: checked(formData, 'lineIncluded_' + index),
      sortOrder: index + 1,
      notes: text(formData, 'lineNotes_' + index) || null
    });
  }
  return lines;
}

export async function updateCostingDraftAction(
  workspaceId: string,
  sheetId: string,
  versionId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await updateCostingVersion(session.userId, workspaceId, versionId, {
      currency: text(formData, 'currency'),
      quantity: text(formData, 'quantity'),
      buyerTargetPrice: text(formData, 'buyerTargetPrice'),
      factoryTargetPrice: text(formData, 'factoryTargetPrice'),
      profitMarginPercent: text(formData, 'profitMarginPercent') || null,
      commissionPercent: text(formData, 'commissionPercent') || null,
      serviceCharge: text(formData, 'serviceCharge') || null,
      remarks: text(formData, 'remarks') || null,
      lines: parseCostingLines(formData)
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Draft saved. Subtotal ' + result.subtotal.toString() + ', final FOB ' + result.finalFob.toString() + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function createCostingRevisionAction(
  workspaceId: string,
  sheetId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await createCostingRevision(session.userId, workspaceId, sheetId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Costing revision v' + result.versionNo + ' created as draft.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function submitCostingVersionAction(
  workspaceId: string,
  versionId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await submitCostingVersion(session.userId, workspaceId, versionId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Costing submitted for internal review.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function approveCostingVersionAction(
  workspaceId: string,
  versionId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await approveCostingVersion(session.userId, workspaceId, versionId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Costing version approved.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function rejectCostingVersionAction(
  workspaceId: string,
  versionId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await rejectCostingVersion(session.userId, workspaceId, versionId, text(formData, 'reason'));
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Costing version rejected.' };
  } catch (error) {
    return toActionState(error);
  }
}

// ---------------------------------------------------------------------------
// Quotations
// ---------------------------------------------------------------------------

export async function createQuotationAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let quotationId: string;
  try {
    const result = await createQuotation(session.userId, workspaceId, {
      inquiryId: text(formData, 'inquiryId'),
      costingVersionId: text(formData, 'costingVersionId'),
      validityDate: text(formData, 'validityDate'),
      incoterms: text(formData, 'incoterms') || null,
      notes: text(formData, 'notes') || null
    });
    quotationId = result.id;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/quotations/' + quotationId);
}

export async function submitQuotationAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await submitQuotation(session.userId, workspaceId, quotationId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Quotation submitted to buyer.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function approveQuotationAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await approveQuotation(session.userId, workspaceId, quotationId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Quotation approved internally.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function acceptQuotationAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await acceptQuotation(session.userId, workspaceId, quotationId, {
      buyerResponse: text(formData, 'buyerResponse') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Buyer acceptance recorded. The inquiry is confirmed.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function rejectQuotationAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await rejectQuotation(session.userId, workspaceId, quotationId, { reason: text(formData, 'reason') });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Buyer rejection recorded.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function withdrawQuotationAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await withdrawQuotation(session.userId, workspaceId, quotationId);
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Quotation withdrawn.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function recordNegotiationAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await recordQuotationNegotiation(session.userId, workspaceId, quotationId, {
      buyerTargetPrice: text(formData, 'buyerTargetPrice') || null,
      quotedPrice: text(formData, 'quotedPrice') || null,
      proposedPrice: text(formData, 'proposedPrice') || null,
      stage: text(formData, 'stage') || null,
      outcome: text(formData, 'outcome') || null,
      notes: text(formData, 'notes') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Negotiation entry recorded.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function reviseQuotationAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await reviseQuotation(session.userId, workspaceId, quotationId, {
      unitPrice: text(formData, 'unitPrice'),
      quantity: text(formData, 'quantity') || null,
      validityDate: text(formData, 'validityDate') || null,
      incoterms: text(formData, 'incoterms') || null,
      notes: text(formData, 'notes') || null,
      buyerTargetPrice: text(formData, 'buyerTargetPrice') || null,
      outcome: text(formData, 'outcome') || null,
      negotiationNote: text(formData, 'negotiationNote') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Quotation revised as draft v' + result.versionNo + '.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function convertQuotationToOrderAction(
  workspaceId: string,
  quotationId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let orderId: string;
  let message: string;
  try {
    const result = await convertQuotationToOrder(session.userId, workspaceId, quotationId);
    orderId = result.id;
    message = result.created ? 'Order ' + result.orderNo + ' created.' : 'Existing order ' + result.orderNo + ' opened.';
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  const query = message ? '?notice=' + encodeURIComponent(message) : '';
  redirect('/app/' + workspaceId + '/orders/' + orderId + query);
}

// ---------------------------------------------------------------------------
// Orders and production orders
// ---------------------------------------------------------------------------

export async function updateOrderAction(
  workspaceId: string,
  orderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await updateOrder(session.userId, workspaceId, orderId, {
      buyerPoNo: text(formData, 'buyerPoNo') || null,
      styleNo: text(formData, 'styleNo') || null,
      styleName: text(formData, 'styleName') || null,
      description: text(formData, 'description') || null,
      categoryId: text(formData, 'categoryId') || null,
      deliveryDate: text(formData, 'deliveryDate') || null,
      shipmentDate: text(formData, 'shipmentDate') || null,
      paymentTerms: text(formData, 'paymentTerms') || null,
      incoterms: text(formData, 'incoterms') || null,
      assignedMerchandiserId: text(formData, 'assignedMerchandiserId') || undefined,
      quantity: text(formData, 'quantity') || undefined,
      unitPrice: text(formData, 'unitPrice') || undefined,
      currency: text(formData, 'currency') || undefined,
      reason: text(formData, 'reason') || null
    });
    revalidateWorkspace(workspaceId);
    if (result.changedFields.length === 0) return { status: 'success', message: 'No order fields changed.' };
    return {
      status: 'success',
      message: 'Order updated (' + result.changedFields.join(', ') + ', revision ' + result.revisionNo + ').'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function setOrderBreakdownsAction(
  workspaceId: string,
  orderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const rawCount = Number(text(formData, 'rowCount'));
    const count = Number.isFinite(rawCount) ? Math.min(Math.max(Math.floor(rawCount), 0), 500) : 0;
    const rows: Array<{ color: string; size: string; quantity: string }> = [];
    for (let index = 0; index < count; index += 1) {
      const color = text(formData, 'rowColor_' + index).trim();
      const size = text(formData, 'rowSize_' + index).trim();
      const quantity = text(formData, 'rowQuantity_' + index).trim();
      if (!color && !size && !quantity) continue;
      rows.push({ color, size, quantity });
    }
    const result = await setOrderBreakdowns(session.userId, workspaceId, orderId, { rows });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Breakdown saved: ' + result.rowCount + ' rows totalling ' + result.totalQuantity + '.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function confirmOrderAction(
  workspaceId: string,
  orderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await confirmOrder(session.userId, workspaceId, orderId, {
      orderConfirmationDate: text(formData, 'orderConfirmationDate') || null
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: result.productionOrderNo
        ? 'Order confirmed. Production order ' + result.productionOrderNo + ' created automatically.'
        : 'Order confirmed. Allocate production to one or more factories.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function changeOrderStatusAction(
  workspaceId: string,
  orderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await changeOrderStatus(session.userId, workspaceId, orderId, {
      status: text(formData, 'status'),
      note: text(formData, 'note') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Order status updated to ' + result.status.replace(/_/g, ' ').toLowerCase() + '.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function cancelOrderAction(
  workspaceId: string,
  orderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await cancelOrder(session.userId, workspaceId, orderId, { reason: text(formData, 'reason') });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Order cancelled.' };
  } catch (error) {
    return toActionState(error);
  }
}

export async function allocateProductionOrderAction(
  workspaceId: string,
  orderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const result = await allocateProductionOrder(session.userId, workspaceId, orderId, {
      factoryId: text(formData, 'factoryId'),
      quantity: text(formData, 'quantity'),
      factoryPoNo: text(formData, 'factoryPoNo') || null,
      factoryStyleNo: text(formData, 'factoryStyleNo') || null,
      unitPrice: text(formData, 'unitPrice'),
      currency: text(formData, 'currency') || null,
      deliveryDate: text(formData, 'deliveryDate') || null,
      shipmentDate: text(formData, 'shipmentDate') || null,
      sourceFactoryQuotationVersionId: text(formData, 'sourceFactoryQuotationVersionId') || null,
      assignedMerchandiserId: text(formData, 'assignedMerchandiserId') || null
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Allocated ' + result.productionOrderNo + ' (' + result.quantity.toString() + ' pcs).'
    };
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateProductionOrderAction(
  workspaceId: string,
  productionOrderId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateProductionOrder(session.userId, workspaceId, productionOrderId, {
      factoryPoNo: text(formData, 'factoryPoNo') || null,
      factoryStyleNo: text(formData, 'factoryStyleNo') || null,
      unitPrice: text(formData, 'unitPrice') || null,
      currency: text(formData, 'currency') || null,
      deliveryDate: text(formData, 'deliveryDate') || null,
      shipmentDate: text(formData, 'shipmentDate') || null,
      status: text(formData, 'status') || null
    });
    revalidateWorkspace(workspaceId);
    return { status: 'success', message: 'Production order updated.' };
  } catch (error) {
    return toActionState(error);
  }
}

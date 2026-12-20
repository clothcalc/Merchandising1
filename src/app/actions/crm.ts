'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { toActionState, ValidationError } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { zonedDateTimeInputToUtc } from '@/lib/dates';
import {
  archiveBuyer,
  createBuyer,
  restoreBuyer,
  updateBuyer
} from '@/lib/crm/buyers';
import {
  archiveFactory,
  createFactory,
  restoreFactory,
  updateFactory
} from '@/lib/crm/factories';
import {
  archiveSupplier,
  createSupplier,
  restoreSupplier,
  updateSupplier
} from '@/lib/crm/suppliers';
import {
  archiveContact,
  createContact,
  restoreContact,
  updateContact
} from '@/lib/crm/contacts';
import {
  archiveCommunication,
  createCommunication,
  restoreCommunication,
  updateCommunication,
  type CommunicationInput
} from '@/lib/crm/communications';
import { getCrmEntityConfig } from '@/lib/crm/entities';
import type { CrmTargetType } from '@/lib/crm/shared';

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

function buyerInputFromForm(formData: FormData) {
  return {
    code: text(formData, 'code'),
    name: text(formData, 'name'),
    countryCode: text(formData, 'countryCode') || null,
    address: text(formData, 'address') || null,
    website: text(formData, 'website') || null,
    paymentTerms: text(formData, 'paymentTerms') || null,
    incoterms: text(formData, 'incoterms') || null,
    instructions: text(formData, 'instructions') || null
  };
}

function factoryInputFromForm(formData: FormData) {
  return {
    code: text(formData, 'code'),
    name: text(formData, 'name'),
    countryCode: text(formData, 'countryCode') || null,
    address: text(formData, 'address') || null,
    capacityNotes: text(formData, 'capacityNotes') || null,
    monthlyCapacity: text(formData, 'monthlyCapacity') || null,
    specialization: text(formData, 'specialization') || null,
    auditStatus: text(formData, 'auditStatus') || null,
    complianceStatus: text(formData, 'complianceStatus') || null,
    paymentTerms: text(formData, 'paymentTerms') || null,
    notes: text(formData, 'notes') || null,
    isOwnFactory: checked(formData, 'isOwnFactory')
  };
}

function supplierInputFromForm(formData: FormData) {
  return {
    code: text(formData, 'code'),
    name: text(formData, 'name'),
    type: text(formData, 'type') as 'FABRIC' | 'TRIMS' | 'ACCESSORIES' | 'PACKAGING' | 'SERVICE' | 'OTHER',
    countryCode: text(formData, 'countryCode') || null,
    address: text(formData, 'address') || null,
    paymentTerms: text(formData, 'paymentTerms') || null,
    notes: text(formData, 'notes') || null
  };
}

export async function createBuyerAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let recordId: string;
  try {
    const result = await createBuyer(session.userId, workspaceId, buyerInputFromForm(formData));
    recordId = result.id;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/crm/buyers/' + recordId);
}

export async function updateBuyerAction(workspaceId: string, buyerId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateBuyer(session.userId, workspaceId, buyerId, buyerInputFromForm(formData));
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/crm/buyers/' + buyerId);
}

export async function createFactoryAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let recordId: string;
  try {
    const result = await createFactory(session.userId, workspaceId, factoryInputFromForm(formData));
    recordId = result.id;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/crm/factories/' + recordId);
}

export async function updateFactoryAction(workspaceId: string, factoryId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateFactory(session.userId, workspaceId, factoryId, factoryInputFromForm(formData));
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/crm/factories/' + factoryId);
}

export async function createSupplierAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let recordId: string;
  try {
    const result = await createSupplier(session.userId, workspaceId, supplierInputFromForm(formData));
    recordId = result.id;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/crm/suppliers/' + recordId);
}

export async function updateSupplierAction(workspaceId: string, supplierId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await updateSupplier(session.userId, workspaceId, supplierId, supplierInputFromForm(formData));
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/crm/suppliers/' + supplierId);
}

export async function archiveCrmEntityAction(
  workspaceId: string,
  entityKey: string,
  recordId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const config = getCrmEntityConfig(entityKey);
  if (!config) return { status: 'error', message: 'This record type is not available.' };
  try {
    if (config.targetType === 'BUYER') await archiveBuyer(session.userId, workspaceId, recordId);
    else if (config.targetType === 'FACTORY') await archiveFactory(session.userId, workspaceId, recordId);
    else await archiveSupplier(session.userId, workspaceId, recordId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: config.singular + ' archived.' };
}

export async function restoreCrmEntityAction(
  workspaceId: string,
  entityKey: string,
  recordId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const config = getCrmEntityConfig(entityKey);
  if (!config) return { status: 'error', message: 'This record type is not available.' };
  try {
    if (config.targetType === 'BUYER') await restoreBuyer(session.userId, workspaceId, recordId);
    else if (config.targetType === 'FACTORY') await restoreFactory(session.userId, workspaceId, recordId);
    else await restoreSupplier(session.userId, workspaceId, recordId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: config.singular + ' restored.' };
}

function contactInputFromForm(formData: FormData, targetType: CrmTargetType) {
  return {
    name: text(formData, 'name'),
    title: text(formData, 'title') || null,
    roleType: targetType === 'FACTORY' ? text(formData, 'roleType') || null : null,
    email: text(formData, 'email') || null,
    phone: text(formData, 'phone') || null,
    notes: text(formData, 'notes') || null,
    isPrimary: checked(formData, 'isPrimary'),
    isActive: checked(formData, 'isActive')
  };
}

export async function createContactAction(
  workspaceId: string,
  entityKey: string,
  parentId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const config = getCrmEntityConfig(entityKey);
  if (!config) return { status: 'error', message: 'This record type is not available.' };
  try {
    await createContact(session.userId, workspaceId, config.targetType, parentId, contactInputFromForm(formData, config.targetType));
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + config.basePath + '/' + parentId);
}

export async function updateContactAction(
  workspaceId: string,
  entityKey: string,
  parentId: string,
  contactId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const config = getCrmEntityConfig(entityKey);
  if (!config) return { status: 'error', message: 'This record type is not available.' };
  try {
    await updateContact(session.userId, workspaceId, config.targetType, contactId, contactInputFromForm(formData, config.targetType));
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + config.basePath + '/' + parentId);
}

export async function archiveContactAction(
  workspaceId: string,
  entityKey: string,
  contactId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const config = getCrmEntityConfig(entityKey);
  if (!config) return { status: 'error', message: 'This record type is not available.' };
  try {
    await archiveContact(session.userId, workspaceId, config.targetType, contactId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Contact archived.' };
}

export async function restoreContactAction(
  workspaceId: string,
  entityKey: string,
  contactId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  const config = getCrmEntityConfig(entityKey);
  if (!config) return { status: 'error', message: 'This record type is not available.' };
  try {
    await restoreContact(session.userId, workspaceId, config.targetType, contactId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Contact restored.' };
}

function parseCommunicationInput(formData: FormData, timeZone: string): CommunicationInput {
  const occurredRaw = text(formData, 'occurredAt');
  const occurredAt = occurredRaw ? zonedDateTimeInputToUtc(occurredRaw, timeZone) : null;
  if (!occurredAt) {
    throw new ValidationError('Enter a valid date and time.', { occurredAt: 'Enter a valid date and time.' });
  }
  const followUpRaw = text(formData, 'nextFollowUpAt');
  const nextFollowUpAt = followUpRaw ? zonedDateTimeInputToUtc(followUpRaw, timeZone) : null;
  if (followUpRaw && !nextFollowUpAt) {
    throw new ValidationError('Enter a valid follow-up date and time.', {
      nextFollowUpAt: 'Enter a valid date and time, or leave it empty.'
    });
  }
  const targetValues = formData.getAll('target').filter((value): value is string => typeof value === 'string');
  const links = targetValues.map((value) => {
    const separator = value.indexOf(':');
    return {
      targetType: (separator >= 0 ? value.slice(0, separator) : value) as CrmTargetType,
      targetId: separator >= 0 ? value.slice(separator + 1) : ''
    };
  });
  return {
    type: text(formData, 'type') as CommunicationInput['type'],
    direction: (text(formData, 'direction') || null) as CommunicationInput['direction'],
    occurredAt,
    subject: text(formData, 'subject') || null,
    summary: text(formData, 'summary') || null,
    decision: text(formData, 'decision') || null,
    pendingAction: text(formData, 'pendingAction') || null,
    nextFollowUpAt,
    links
  };
}

export async function createCommunicationAction(workspaceId: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let communicationId: string;
  try {
    const access = await requireWorkspaceAccess(session.userId, workspaceId, {
      permission: 'communication.create',
      feature: 'module.crm',
      mode: 'write'
    });
    const input = parseCommunicationInput(formData, access.workspace.timezone);
    const result = await createCommunication(session.userId, workspaceId, input);
    communicationId = result.id;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/communications/' + communicationId);
}

export async function updateCommunicationAction(
  workspaceId: string,
  communicationId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const access = await requireWorkspaceAccess(session.userId, workspaceId, {
      permission: 'communication.update',
      feature: 'module.crm',
      mode: 'write'
    });
    const input = parseCommunicationInput(formData, access.workspace.timezone);
    await updateCommunication(session.userId, workspaceId, communicationId, input);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  redirect('/app/' + workspaceId + '/communications/' + communicationId);
}

export async function archiveCommunicationAction(
  workspaceId: string,
  communicationId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await archiveCommunication(session.userId, workspaceId, communicationId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Communication archived.' };
}

export async function restoreCommunicationAction(
  workspaceId: string,
  communicationId: string,
  _previous: ActionState,
  _formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    await restoreCommunication(session.userId, workspaceId, communicationId);
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  return { status: 'success', message: 'Communication restored.' };
}
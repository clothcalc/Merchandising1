'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { getCurrentSession } from '@/lib/auth/next';
import {
  changeSubscriptionPlan,
  createCheckoutSession,
  submitManualTransfer
} from '@/lib/billing/service';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function authState(): ActionState {
  return { status: 'error', message: 'Your session has ended. Sign in again to continue.', code: 'AUTH_REQUIRED' };
}

function revalidateWorkspace(workspaceId: string): void {
  revalidatePath('/app/' + workspaceId, 'layout');
}

/**
 * Start a hosted checkout at the selected provider. The service decides
 * whether the provider is enabled, supports the invoice currency/country and
 * whether it is running in sandbox or live mode.
 */
export async function startCheckoutAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  let checkoutUrl: string | null = null;
  try {
    const checkout = await createCheckoutSession(session.userId, workspaceId, {
      invoiceId: text(formData, 'invoiceId'),
      provider: text(formData, 'provider')
    });
    checkoutUrl = checkout.checkoutUrl;
  } catch (error) {
    return toActionState(error);
  }
  revalidateWorkspace(workspaceId);
  if (checkoutUrl) {
    // Hosted gateways redirect away; the sandbox adapter returns a local link.
    redirect(checkoutUrl);
  }
  return { status: 'success', message: 'Checkout session created.' };
}

/**
 * Submit a manual bank transfer for platform verification. The amount and
 * currency are always taken from the invoice on the server, never the form.
 */
export async function submitManualTransferAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const transfer = await submitManualTransfer(session.userId, workspaceId, {
      invoiceId: text(formData, 'invoiceId'),
      reference: text(formData, 'reference'),
      bankReference: text(formData, 'bankReference') || null,
      senderName: text(formData, 'senderName') || null,
      paidAt: text(formData, 'paidAt') || null,
      proofNote: text(formData, 'proofNote') || null
    });
    revalidateWorkspace(workspaceId);
    return {
      status: 'success',
      message: 'Transfer ' + transfer.reference + ' submitted for verification.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

/**
 * Change plan. Upgrades take effect immediately; downgrades are scheduled and
 * applied by the billing job at the end of the current period.
 */
export async function changePlanAction(
  workspaceId: string,
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return authState();
  try {
    const interval = text(formData, 'billingInterval');
    const result = await changeSubscriptionPlan(session.userId, workspaceId, {
      planVersionId: text(formData, 'planVersionId'),
      billingInterval: interval === 'YEARLY' || interval === 'MONTHLY' ? interval : undefined
    });
    revalidateWorkspace(workspaceId);
    if (!result.changed) {
      return { status: 'success', message: 'The workspace is already on ' + result.planName + '.' };
    }
    return {
      status: 'success',
      message:
        result.scheduling === 'IMMEDIATE'
          ? 'Plan changed to ' + result.planName + ' and applied immediately.'
          : 'Downgrade to ' + result.planName + ' scheduled for the end of the current period.'
    };
  } catch (error) {
    return toActionState(error);
  }
}

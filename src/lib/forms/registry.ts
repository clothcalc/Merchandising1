import type { ActionState } from '@/lib/action-state';
import {
  acceptInvitationAction,
  loginAction,
  registerAction,
  requestPasswordResetAction,
  resendVerificationAction,
  resetPasswordAction,
  verifyEmailAction
} from '@/app/actions/auth';
import {
  createInquiryAction,
  transitionInquiryAction,
  updateInquiryAction
} from '@/app/actions/workflow';
import {
  extendWorkspaceTrialAction,
  grantPlatformStaffRoleAction,
  grantWorkspaceFreeAccessAction,
  revokePlatformStaffRoleAction,
  setPlatformUserActiveAction,
  setPlatformWorkspaceStatusAction,
  setWorkspaceTrialEndAction,
  deletePlatformWorkspaceAction,
  deletePlatformUserAction
} from '@/app/actions/platform';

// Whitelisted form entry points. The browser posts to /api/forms/<name> with the
// same fields the form would have sent to the React action channel, so the
// server-side action code and its validation messages stay unchanged.
export type FormHandler = (previous: ActionState, formData: FormData) => Promise<ActionState>;

function contextValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

// Workflow forms submit through the JSON endpoint because redirecting from a
// Flight action inside the Workers runtime leaves client navigation unusable.
const inquiryCreate: FormHandler = (previous, formData) =>
  createInquiryAction(contextValue(formData, 'workspaceId'), previous, formData);

const inquiryUpdate: FormHandler = (previous, formData) =>
  updateInquiryAction(
    contextValue(formData, 'workspaceId'),
    contextValue(formData, 'inquiryId'),
    previous,
    formData
  );

const inquiryTransition: FormHandler = (previous, formData) =>
  transitionInquiryAction(
    contextValue(formData, 'workspaceId'),
    contextValue(formData, 'inquiryId'),
    previous,
    formData
  );

export const formHandlers: Record<string, FormHandler> = {
  register: registerAction,
  login: loginAction,
  verifyEmail: verifyEmailAction,
  resendVerification: resendVerificationAction,
  requestPasswordReset: requestPasswordResetAction,
  resetPassword: resetPasswordAction,
  acceptInvitation: acceptInvitationAction,
  inquiryCreate,
  inquiryUpdate,
  inquiryTransition,
  platformTrialExtend: extendWorkspaceTrialAction,
  platformTrialEndDate: setWorkspaceTrialEndAction,
  platformGrantFreeAccess: grantWorkspaceFreeAccessAction,
  platformWorkspaceStatus: setPlatformWorkspaceStatusAction,
  platformUserActive: setPlatformUserActiveAction,
  platformStaffGrant: grantPlatformStaffRoleAction,
  platformStaffRevoke: revokePlatformStaffRoleAction,
  platformWorkspaceDelete: deletePlatformWorkspaceAction,
  platformUserDelete: deletePlatformUserAction
};

export function formHandlerFor(name: string): FormHandler | undefined {
  return Object.prototype.hasOwnProperty.call(formHandlers, name) ? formHandlers[name] : undefined;
}

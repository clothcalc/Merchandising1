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

// Whitelisted form entry points. The browser posts to /api/forms/<name> with the
// same fields the form would have sent to the React action channel, so the
// server-side action code and its validation messages stay unchanged.
export type FormHandler = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export const formHandlers: Record<string, FormHandler> = {
  register: registerAction,
  login: loginAction,
  verifyEmail: verifyEmailAction,
  resendVerification: resendVerificationAction,
  requestPasswordReset: requestPasswordResetAction,
  resetPassword: resetPasswordAction,
  acceptInvitation: acceptInvitationAction
};

export function formHandlerFor(name: string): FormHandler | undefined {
  return Object.prototype.hasOwnProperty.call(formHandlers, name) ? formHandlers[name] : undefined;
}

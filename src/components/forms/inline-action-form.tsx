'use client';

import { useActionState } from 'react';
import type { ActionState } from '@/lib/action-state';
import { initialActionState } from '@/lib/action-state';
import { SubmitButton } from './submit-button';

export function InlineActionForm({
  action,
  label,
  pendingText = 'Working…',
  className = 'gmms-button-secondary gmms-button-small',
  confirmMessage
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  label: string;
  pendingText?: string;
  className?: string;
  confirmMessage?: string;
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  return (
    <form
      action={formAction}
      className="inline"
      onSubmit={(event) => {
        if (confirmMessage && !window.confirm(confirmMessage)) {
          event.preventDefault();
        }
      }}
    >
      <SubmitButton className={className} pendingText={pendingText}>{label}</SubmitButton>
      {state.status === 'error' && state.message ? <span role="alert" className="ml-2 text-xs font-medium text-red-700">{state.message}</span> : null}
      {state.status === 'success' && state.message ? <span role="status" className="ml-2 text-xs font-medium text-green">{state.message}</span> : null}
    </form>
  );
}

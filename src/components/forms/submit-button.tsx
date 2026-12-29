'use client';

import { useContext } from 'react';
import { useFormStatus } from 'react-dom';
import { ActionFormContext } from './form-context';

export function SubmitButton({
  children,
  pendingText = 'Working…',
  className = 'gmms-button'
}: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
}) {
  // `useFormStatus` only reports React-managed submissions, so forms posted over
  // JSON fall back to the pending flag published by `ActionForm`.
  const formStatus = useFormStatus();
  const { pending: contextPending } = useContext(ActionFormContext);
  const pending = formStatus.pending || contextPending;
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className={className + (pending ? ' gmms-button-busy' : '')}
    >
      {pending ? (
        <>
          <span className="gmms-spinner" aria-hidden="true" />
          <span>{pendingText}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { describeFieldErrors } from '@/lib/field-labels';

export function UserActiveButton({
  userId,
  name,
  email,
  isActive,
  canDeactivate = true
}: {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  canDeactivate?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionState>({ status: 'idle' });

  async function toggle() {
    if (pending) return;
    const nextActive = !isActive;
    const prompt = nextActive
      ? 'Reactivate ' + name + ' (' + email + ')? They will be able to sign in again.'
      : 'Deactivate ' + name + ' (' + email + ')? They will be signed out everywhere and cannot sign in until reactivated.';
    if (!window.confirm(prompt)) return;
    setPending(true);
    setState({ status: 'idle' });
    try {
      const body = new FormData();
      body.set('userId', userId);
      body.set('active', nextActive ? 'true' : 'false');
      const response = await fetch('/api/forms/platformUserActive', {
        method: 'POST',
        body,
        headers: { Accept: 'application/json' }
      });
      const payload = (await response.json()) as ActionState;
      setState(payload ?? { status: 'error', message: 'Something went wrong. Please try again.' });
      if (payload?.status === 'success') router.refresh();
    } catch {
      setState({ status: 'error', message: 'We could not reach the server. Check your connection and try again.' });
    } finally {
      setPending(false);
    }
  }

  const errorText = state.status === 'error' ? describeFieldErrors(state.fieldErrors) ?? state.message : undefined;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="gmms-button-secondary gmms-button-small"
        disabled={pending || (!isActive && !canDeactivate)}
        aria-busy={pending || undefined}
        onClick={toggle}
      >
        {pending ? (
          <>
            <span className="gmms-spinner" aria-hidden="true" />
            <span>Updating…</span>
          </>
        ) : isActive ? (
          'Deactivate user'
        ) : (
          'Reactivate user'
        )}
      </button>
      {errorText ? (
        <span role="alert" className="text-xs font-medium text-red-700">
          {errorText}
        </span>
      ) : null}
      {state.status === 'success' && state.message ? (
        <span role="status" className="text-xs font-medium text-green">
          {state.message}
        </span>
      ) : null}
    </div>
  );
}

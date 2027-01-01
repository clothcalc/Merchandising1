'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { describeFieldErrors } from '@/lib/field-labels';

export function UserDeleteButton({
  userId,
  name,
  email,
  personalWorkspaceName
}: {
  userId: string;
  name: string;
  email: string;
  personalWorkspaceName?: string | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionState>({ status: 'idle' });

  async function remove() {
    if (pending) return;
    const prompt =
      'Permanently delete ' +
      name +
      ' (' +
      email +
      ')?' +
      (personalWorkspaceName ? ' Their empty personal workspace "' + personalWorkspaceName + '" is erased too.' : '') +
      ' This cannot be recovered.';
    if (!window.confirm(prompt)) return;
    setPending(true);
    setState({ status: 'idle' });
    try {
      const body = new FormData();
      body.set('userId', userId);
      const response = await fetch('/api/forms/platformUserDelete', {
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
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className="gmms-button-secondary gmms-button-small"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={remove}
      >
        {pending ? (
          <>
            <span className="gmms-spinner" aria-hidden="true" />
            <span>Deleting…</span>
          </>
        ) : (
          'Delete user permanently'
        )}
      </button>
      {errorText ? (
        <span role="alert" className="max-w-[280px] text-left text-[11px] font-medium text-red-700">
          {errorText}
        </span>
      ) : null}
      {state.status === 'success' && state.message ? (
        <span role="status" className="max-w-[280px] text-left text-[11px] font-medium text-green">
          {state.message}
        </span>
      ) : null}
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { describeFieldErrors } from '@/lib/field-labels';

export function WorkspaceDeleteButton({
  workspaceId,
  workspaceName,
  workspaceType
}: {
  workspaceId: string;
  workspaceName: string;
  workspaceType: 'COMPANY' | 'PERSONAL';
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const [typed, setTyped] = useState('');
  const expected = workspaceName.trim();
  const ready = typed.trim() === expected;

  async function remove() {
    if (pending || !ready) return;
    if (
      !window.confirm(
        'Permanently delete ' +
          workspaceName +
          '? Every row in this workspace is erased and cannot be recovered. Type the name to confirm.'
      )
    ) {
      return;
    }
    setPending(true);
    setState({ status: 'idle' });
    try {
      const body = new FormData();
      body.set('workspaceId', workspaceId);
      const response = await fetch('/api/forms/platformWorkspaceDelete', {
        method: 'POST',
        body,
        headers: { Accept: 'application/json' }
      });
      const payload = (await response.json()) as ActionState;
      setState(payload ?? { status: 'error', message: 'Something went wrong. Please try again.' });
      if (payload?.status === 'success') {
        setTyped('');
        router.refresh();
      }
    } catch {
      setState({ status: 'error', message: 'We could not reach the server. Check your connection and try again.' });
    } finally {
      setPending(false);
    }
  }

  const errorText = state.status === 'error' ? describeFieldErrors(state.fieldErrors) ?? state.message : undefined;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <div className="w-full max-w-[240px]">
          <label htmlFor={'delete-workspace-' + workspaceId} className="gmms-label">
            Type {expected} to permanently delete this {workspaceType === 'COMPANY' ? 'company' : 'personal'} workspace
          </label>
          <input
            id={'delete-workspace-' + workspaceId}
            name="confirmName"
            type="text"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={expected}
            className="gmms-input"
            autoComplete="off"
          />
        </div>
        <button
          type="button"
          className="gmms-button-danger"
          disabled={pending || !ready}
          aria-busy={pending || undefined}
          onClick={remove}
        >
          {pending ? (
            <>
              <span className="gmms-spinner" aria-hidden="true" />
              <span>Deleting…</span>
            </>
          ) : (
            'Delete workspace permanently'
          )}
        </button>
      </div>
      {errorText ? (
        <div role="alert" className="rounded-md border border-red-300 bg-redSoft px-3.5 py-3 text-sm text-red-900">
          {errorText}
        </div>
      ) : null}
      {state.status === 'success' && state.message ? (
        <div role="status" className="rounded-md border border-green/30 bg-greenSoft px-3.5 py-3 text-sm text-green">
          {state.message}
        </div>
      ) : null}
    </div>
  );
}

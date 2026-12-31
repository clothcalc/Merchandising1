'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { describeFieldErrors } from '@/lib/field-labels';

const PRESET_DAYS = [7, 14, 30] as const;

type PlatformEndpoint = 'platformTrialExtend' | 'platformTrialEndDate' | 'platformGrantFreeAccess';

export function WorkspaceAccessControls({
  workspaceId,
  workspaceName,
  today,
  isFreeAccess
}: {
  workspaceId: string;
  workspaceName: string;
  today: string;
  isFreeAccess: boolean;
}) {
  const router = useRouter();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const [trialEndDate, setTrialEndDate] = useState('');
  const inputId = 'trial-end-date-' + workspaceId;

  async function submit(endpoint: PlatformEndpoint, fields: Record<string, string>, key: string) {
    if (pendingKey) return;
    setPendingKey(key);
    setState({ status: 'idle' });
    try {
      const body = new FormData();
      body.set('workspaceId', workspaceId);
      for (const [field, value] of Object.entries(fields)) {
        body.set(field, value);
      }
      const response = await fetch('/api/forms/' + encodeURIComponent(endpoint), {
        method: 'POST',
        body,
        headers: { Accept: 'application/json' }
      });
      const payload = (await response.json()) as ActionState;
      setState(payload ?? { status: 'error', message: 'Something went wrong. Please try again.' });
      if (payload?.status === 'success') {
        setTrialEndDate('');
        router.refresh();
      }
    } catch {
      setState({ status: 'error', message: 'We could not reach the server. Check your connection and try again.' });
    } finally {
      setPendingKey(null);
    }
  }

  const errorText = state.status === 'error' ? describeFieldErrors(state.fieldErrors) ?? state.message : undefined;
  const dateError = state.fieldErrors?.trialEndDate;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="gmms-label">Extend trial</span>
        {PRESET_DAYS.map((days) => {
          const key = 'extend-' + days;
          const busy = pendingKey === key;
          return (
            <button
              key={days}
              type="button"
              className="gmms-button-secondary gmms-button-small"
              disabled={pendingKey !== null}
              aria-busy={busy || undefined}
              onClick={() => submit('platformTrialExtend', { days: String(days) }, key)}
            >
              {busy ? (
                <>
                  <span className="gmms-spinner" aria-hidden="true" />
                  <span>Extending…</span>
                </>
              ) : (
                '+' + days + ' days'
              )}
            </button>
          );
        })}
      </div>

      <form
        className="flex flex-wrap items-end gap-x-3 gap-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit('platformTrialEndDate', { trialEndDate }, 'custom');
        }}
      >
        <div className="w-full max-w-[220px]">
          <label htmlFor={inputId} className="gmms-label">
            Set trial end date
          </label>
          <input
            id={inputId}
            name="trialEndDate"
            type="date"
            min={today}
            value={trialEndDate}
            onChange={(event) => setTrialEndDate(event.target.value)}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={dateError ? inputId + '-error' : inputId + '-hint'}
            className="gmms-input"
            required
          />
          <p id={inputId + '-hint'} className="mt-1 text-[11px] text-faint">
            Ends 23:59 UTC on that date
          </p>
          {dateError ? (
            <p id={inputId + '-error'} className="mt-1 text-xs font-medium text-red-700">
              {dateError}
            </p>
          ) : null}
        </div>
        <button
          type="submit"
          className="gmms-button-secondary gmms-button-small"
          disabled={pendingKey !== null || trialEndDate.length === 0}
          aria-busy={pendingKey === 'custom' || undefined}
        >
          {pendingKey === 'custom' ? (
            <>
              <span className="gmms-spinner" aria-hidden="true" />
              <span>Setting…</span>
            </>
          ) : (
            'Set end date'
          )}
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="gmms-button gmms-button-small"
          disabled={pendingKey !== null || isFreeAccess}
          aria-busy={pendingKey === 'free' || undefined}
          onClick={() => {
            if (
              !window.confirm(
                'Grant free access to ' +
                  workspaceName +
                  '? The workspace will stay active with no trial or period end date.'
              )
            ) {
              return;
            }
            submit('platformGrantFreeAccess', {}, 'free');
          }}
        >
          {pendingKey === 'free' ? (
            <>
              <span className="gmms-spinner" aria-hidden="true" />
              <span>Granting…</span>
            </>
          ) : isFreeAccess ? (
            'Free access active'
          ) : (
            'Grant free access'
          )}
        </button>
        <span className="text-xs leading-5 text-faint">
          Free access sets the subscription active with no end date. Extending or dating the trial returns it to
          TRIALING.
        </span>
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

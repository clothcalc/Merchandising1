'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { describeFieldErrors } from '@/lib/field-labels';

const PRESET_DAYS = [7, 14, 30] as const;

type PlatformEndpoint =
  | 'platformTrialExtend'
  | 'platformTrialEndDate'
  | 'platformGrantFreeAccess'
  | 'platformWorkspaceStatus';

export function WorkspaceAccessControls({
  workspaceId,
  workspaceName,
  today,
  isFreeAccess,
  workspaceStatus = 'ACTIVE',
  canManageAccess = true,
  canGrantFreeAccess = true,
  canCloseWorkspace = true
}: {
  workspaceId: string;
  workspaceName: string;
  today: string;
  isFreeAccess: boolean;
  workspaceStatus?: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  canManageAccess?: boolean;
  canGrantFreeAccess?: boolean;
  canCloseWorkspace?: boolean;
}) {
  const router = useRouter();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const [trialEndDate, setTrialEndDate] = useState('');
  const [closeReason, setCloseReason] = useState('');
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
  const reasonError = state.fieldErrors?.reason;
  if (!canManageAccess) return null;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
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
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          submit('platformTrialEndDate', { trialEndDate }, 'custom');
        }}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label htmlFor={inputId} className="gmms-label mb-0">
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
            className="gmms-input w-full max-w-[190px]"
            required
          />
          <button
            type="submit"
            className="gmms-button-secondary"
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
        </div>
        <p id={inputId + '-hint'} className="text-[11px] text-faint">
          Ends 23:59 UTC on that date
        </p>
        {dateError ? (
          <p id={inputId + '-error'} className="text-xs font-medium text-red-700">
            {dateError}
          </p>
        ) : null}
      </form>

        <div className="flex flex-wrap items-center gap-3">
          {canGrantFreeAccess ? (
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
        ) : null}
        <span className="text-xs leading-5 text-faint">
          {canGrantFreeAccess
            ? 'Free access sets the subscription active with no end date. Extending or dating the trial returns it to TRIALING.'
            : 'Your role can extend trials and suspend or reactivate workspaces, but granting free access needs a Super Admin.'}
        </span>
      </div>
      </div>

      <div className="space-y-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="gmms-label mb-0">Workspace access</span>
          <span className="text-xs leading-5 text-faint">
            Suspend = temporary pause, easy to restore. Close = deliberate closure with a reason.
          </span>
        </div>
        {workspaceStatus === 'ACTIVE' ? (
          <>
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
              {canCloseWorkspace ? (
                <div className="w-full max-w-[420px]">
                  <label htmlFor={'close-reason-' + workspaceId} className="gmms-label">
                    Closure reason
                  </label>
                  <input
                    id={'close-reason-' + workspaceId}
                    name="reason"
                    type="text"
                    maxLength={500}
                    value={closeReason}
                    onChange={(event) => setCloseReason(event.target.value)}
                    placeholder="Required to close the workspace (e.g. customer requested closure)"
                    aria-invalid={reasonError ? true : undefined}
                    aria-describedby={reasonError ? 'close-reason-' + workspaceId + '-error' : undefined}
                    className="gmms-input"
                  />
                </div>
              ) : null}
              <button
                type="button"
                className="gmms-button-secondary"
                disabled={pendingKey !== null}
                onClick={() => {
                  if (
                    !window.confirm(
                      'Suspend ' +
                        workspaceName +
                        '? Every member is blocked and signed out until the workspace is reactivated. This is a temporary pause and data stays intact.'
                    )
                  ) {
                    return;
                  }
                  submit('platformWorkspaceStatus', { status: 'SUSPENDED' }, 'ws-suspend');
                }}
              >
                {pendingKey === 'ws-suspend' ? (
                  <>
                    <span className="gmms-spinner" aria-hidden="true" />
                    <span>Suspending…</span>
                  </>
                ) : (
                  'Suspend workspace'
                )}
              </button>
              {canCloseWorkspace ? (
                <button
                  type="button"
                  className="gmms-button-danger"
                  disabled={pendingKey !== null || closeReason.trim().length < 5}
                  onClick={() => {
                    if (
                      !window.confirm(
                        'Close ' +
                          workspaceName +
                          '? This is a deliberate closure. Every member is blocked and signed out. Data is kept, but a closure reason is required and recorded in the audit log.'
                      )
                    ) {
                      return;
                    }
                    submit('platformWorkspaceStatus', { status: 'CLOSED', reason: closeReason }, 'ws-close');
                  }}
                >
                  {pendingKey === 'ws-close' ? (
                    <>
                      <span className="gmms-spinner" aria-hidden="true" />
                      <span>Closing…</span>
                    </>
                  ) : (
                    'Close workspace'
                  )}
                </button>
              ) : null}
            </div>
            {reasonError ? (
              <p id={'close-reason-' + workspaceId + '-error'} className="text-xs font-medium text-red-700">
                {reasonError}
              </p>
            ) : null}
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="gmms-button-secondary gmms-button-small"
              disabled={pendingKey !== null}
              onClick={() => submit('platformWorkspaceStatus', { status: 'ACTIVE' }, 'ws-reactivate')}
            >
              {pendingKey === 'ws-reactivate' ? 'Reactivating…' : 'Reactivate workspace'}
            </button>
            <span className="text-xs leading-5 text-faint">
              {workspaceStatus === 'CLOSED'
                ? 'This workspace was closed. Reactivating restores access for all members.'
                : 'This workspace is suspended. Reactivating restores access for all members.'}
            </span>
          </div>
        )}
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

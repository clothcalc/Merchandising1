'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { describeFieldErrors } from '@/lib/field-labels';

type Endpoint = 'platformStaffGrant' | 'platformStaffRevoke';

async function postForm(endpoint: Endpoint, fields: Record<string, string>): Promise<ActionState> {
  const body = new FormData();
  for (const [field, value] of Object.entries(fields)) body.set(field, value);
  const response = await fetch('/api/forms/' + encodeURIComponent(endpoint), {
    method: 'POST',
    body,
    headers: { Accept: 'application/json' }
  });
  return (await response.json()) as ActionState;
}

export function StaffGrantForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('SUPPORT_ADMIN');
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionState>({ status: 'idle' });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setState({ status: 'idle' });
    try {
      const payload = await postForm('platformStaffGrant', { email, role });
      setState(payload ?? { status: 'error', message: 'Something went wrong. Please try again.' });
      if (payload?.status === 'success') {
        setEmail('');
        router.refresh();
      }
    } catch {
      setState({ status: 'error', message: 'We could not reach the server. Check your connection and try again.' });
    } finally {
      setPending(false);
    }
  }

  const errorText = state.status === 'error' ? describeFieldErrors(state.fieldErrors) ?? state.message : undefined;
  const emailError = state.fieldErrors?.email;

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
        <div>
          <label htmlFor="staff-grant-email" className="gmms-label">
            Email of a registered user
          </label>
          <input
            id="staff-grant-email"
            name="email"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={emailError ? true : undefined}
            placeholder="name@company.com"
            className="gmms-input"
          />
          {emailError ? <p className="mt-1 text-xs font-medium text-red-700">{emailError}</p> : null}
        </div>
        <div>
          <label htmlFor="staff-grant-role" className="gmms-label">
            Platform role
          </label>
          <select
            id="staff-grant-role"
            name="role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
            className="gmms-input"
          >
            <option value="SUPPORT_ADMIN">Support Admin · view only</option>
            <option value="MODERATOR">Moderator · trials and suspend</option>
            <option value="SUPER_ADMIN">Super Admin · full control</option>
          </select>
        </div>
      </div>
      <button type="submit" className="gmms-button" disabled={pending} aria-busy={pending || undefined}>
        {pending ? (
          <>
            <span className="gmms-spinner" aria-hidden="true" />
            <span>Granting…</span>
          </>
        ) : (
          'Grant platform role'
        )}
      </button>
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
    </form>
  );
}

export function StaffRevokeButton({
  userId,
  email,
  role
}: {
  userId: string;
  email: string;
  role: 'SUPER_ADMIN' | 'SUPPORT_ADMIN' | 'MODERATOR';
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const roleLabel = role === 'SUPER_ADMIN' ? 'Super Admin' : role === 'MODERATOR' ? 'Moderator' : 'Support Admin';

  async function revoke() {
    if (pending) return;
    if (!window.confirm('Revoke ' + roleLabel + ' from ' + email + '?')) return;
    setPending(true);
    setState({ status: 'idle' });
    try {
      const payload = await postForm('platformStaffRevoke', { userId, role });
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
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={revoke}
      >
        {pending ? (
          <>
            <span className="gmms-spinner" aria-hidden="true" />
            <span>Revoking…</span>
          </>
        ) : (
          'Revoke ' + roleLabel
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

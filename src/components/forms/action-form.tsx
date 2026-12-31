'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { initialActionState, type ActionState } from '@/lib/action-state';
import { describeFieldErrors } from '@/lib/field-labels';
import { ActionFormContext } from './form-context';
import { PendingProgress } from './pending-progress';

export type FormAction = (state: ActionState, formData: FormData) => Promise<ActionState>;

type JsonOutcome = ActionState & { redirect?: string };

/**
 * Submits the form to `/api/forms/<name>` and returns the action's state as JSON.
 *
 * The React action channel is not used for these forms because its Flight reply
 * stream is aborted inside the Cloudflare Workers runtime, which reached the
 * browser as "Connection closed." with a generic error banner. The endpoint runs
 * the very same server action, so validation messages are unchanged.
 */
export function ActionForm({
  action,
  name,
  className,
  children,
  encType
}: {
  action: FormAction;
  /** When set, the form posts to `/api/forms/<name>` instead of the action channel. */
  name?: string;
  className?: string;
  children: ReactNode;
  encType?: string;
}) {
  return name ? (
    <JsonActionForm action={action} name={name} className={className} children={children} encType={encType} />
  ) : (
    <FlightActionForm action={action} className={className} children={children} encType={encType} />
  );
}

function FlightActionForm({
  action,
  className,
  children,
  encType
}: {
  action: FormAction;
  className?: string;
  children: ReactNode;
  encType?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  return (
    <ActionFormContext.Provider value={{ state, pending }}>
      <PendingProgress />
      <form action={formAction} className={className} noValidate encType={encType}>
        {children}
        <FormMessages state={state} />
      </form>
    </ActionFormContext.Provider>
  );
}

function JsonActionForm({
  name,
  className,
  children,
  encType
}: {
  action: FormAction;
  name: string;
  className?: string;
  children: ReactNode;
  encType?: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ActionState>(initialActionState);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const element = formRef.current;
    if (!element) return;

    setPending(true);
    setState(initialActionState);
    try {
      const response = await fetch('/api/forms/' + encodeURIComponent(name), {
        method: 'POST',
        body: new FormData(element),
        headers: { Accept: 'application/json' },
        redirect: 'manual'
      });
      const payload = (await response.json()) as JsonOutcome;
      if (payload && typeof payload.redirect === 'string') {
        // A full navigation avoids serving a stale prefetched route from the
        // client router cache after the record has been created or updated.
        window.location.assign(payload.redirect);
        return;
      }
      if (payload?.status === 'success') {
        // Revalidate the current server components so records and timelines
        // reflect the change while the success message stays visible.
        router.refresh();
      }
      setState(payload ?? { status: 'error', message: 'Something went wrong. Please try again.' });
    } catch {
      setState({ status: 'error', message: 'We could not reach the server. Check your connection and try again.' });
    } finally {
      setPending(false);
    }
  }

  // Bring the failing control into view once the server response is rendered.
  useEffect(() => {
    focusFirstProblem(state, formRef.current);
  }, [state]);

  return (
    <ActionFormContext.Provider value={{ state, pending }}>
      <PendingProgress />
      <form ref={formRef} onSubmit={onSubmit} className={className} noValidate encType={encType} method="post">
        {children}
        <FormMessages state={state} />
      </form>
    </ActionFormContext.Provider>
  );
}

/**
 * A generic "check the highlighted fields" banner is unhelpful when the failing
 * field is off screen, so the summary names each field and repeats its message.
 */
function describeError(state: ActionState): string | undefined {
  if (state.status !== 'error') return state.message;
  return describeFieldErrors(state.fieldErrors) ?? state.message;
}

/** Scrolls the first invalid control into view so the red hint is visible. */
function focusFirstProblem(state: ActionState, container: HTMLFormElement | null): void {
  if (state.status !== 'error' || !container) return;
  const fields = Object.keys(state.fieldErrors ?? {});
  const target =
    (fields.length > 0 ? container.querySelector<HTMLElement>(`[name="${fields[0]}"]`) : null) ??
    container.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!target) return;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  target.focus({ preventScroll: true });
}

function FormMessages({ state }: { state: ActionState }) {
  const errorText = describeError(state);
  return (
    <>
      {state.status === 'error' && errorText ? (
        <div role="alert" className="mt-4 rounded-md border border-red-300 bg-redSoft px-3.5 py-3 text-sm text-red-900">
          {errorText}
        </div>
      ) : null}
      {state.status === 'success' && state.message ? (
        <div role="status" className="mt-4 rounded-md border border-green/30 bg-greenSoft px-3.5 py-3 text-sm text-green">
          {state.message}
        </div>
      ) : null}
    </>
  );
}

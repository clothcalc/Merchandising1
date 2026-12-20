'use client';

import { useActionState } from 'react';
import type { ReactNode } from 'react';
import { initialActionState, type ActionState } from '@/lib/action-state';
import { ActionFormContext } from './form-context';

export type FormAction = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function ActionForm({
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
      <form action={formAction} className={className} noValidate encType={encType}>
        {children}
        {state.status === 'error' && state.message ? (
          <div role="alert" className="mt-4 rounded-md border border-red-300 bg-redSoft px-3.5 py-3 text-sm text-red-900">
            {state.message}
          </div>
        ) : null}
        {state.status === 'success' && state.message ? (
          <div role="status" className="mt-4 rounded-md border border-green/30 bg-greenSoft px-3.5 py-3 text-sm text-green">
            {state.message}
          </div>
        ) : null}
      </form>
    </ActionFormContext.Provider>
  );
}

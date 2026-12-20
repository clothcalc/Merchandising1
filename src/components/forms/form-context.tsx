'use client';

import { createContext, useContext } from 'react';
import { initialActionState, type ActionState } from '@/lib/action-state';

export type ActionFormContextValue = {
  state: ActionState;
  pending: boolean;
};

export const ActionFormContext = createContext<ActionFormContextValue>({
  state: initialActionState,
  pending: false
});

export function useActionForm(): ActionFormContextValue {
  return useContext(ActionFormContext);
}

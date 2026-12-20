export type FieldErrors = Record<string, string>;

export type ActionState = {
  status: 'idle' | 'success' | 'error';
  message?: string;
  fieldErrors?: FieldErrors;
  code?: string;
};

export const initialActionState: ActionState = { status: 'idle' };

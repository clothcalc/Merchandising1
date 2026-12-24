import type { ActionState, FieldErrors } from './action-state';
import { describeFieldErrors } from './field-labels';

export class AppError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly fieldErrors?: FieldErrors;

  constructor(code: string, message: string, options?: { httpStatus?: number; fieldErrors?: FieldErrors }) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = options?.httpStatus ?? 400;
    this.fieldErrors = options?.fieldErrors;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Please check the highlighted fields.', fieldErrors?: FieldErrors) {
    super('VALIDATION_ERROR', message, { httpStatus: 422, fieldErrors });
  }
}

export class PermissionError extends AppError {
  constructor(message = 'You do not have permission to perform this action.') {
    super('FORBIDDEN', message, { httpStatus: 403 });
  }
}

export class SubscriptionAccessError extends AppError {
  constructor(message: string, code = 'SUBSCRIPTION_ACCESS') {
    super(code, message, { httpStatus: 402 });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'The requested record was not found.') {
    super('NOT_FOUND', message, { httpStatus: 404 });
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = 'CONFLICT', fieldErrors?: FieldErrors) {
    super(code, message, { httpStatus: 409, fieldErrors });
  }
}

export class SeatLimitError extends AppError {
  constructor(message = 'No licence seat is available. Increase the seat quantity or release a seat first.') {
    super('SEAT_LIMIT', message, { httpStatus: 409 });
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toActionState(error: unknown): ActionState {
  if (error instanceof AppError) {
    // A generic banner ("Please check the highlighted fields.") leaves the user
    // guessing. When the error carries field-level messages, name the fields and
    // repeat the reason so the fix is obvious without hunting for red text.
    const described = describeFieldErrors(error.fieldErrors);
    return {
      status: 'error',
      message: described ?? error.message,
      code: error.code,
      fieldErrors: error.fieldErrors
    };
  }
  console.error('Unhandled action error', error);
  return {
    status: 'error',
    message: 'Something went wrong. Please try again.'
  };
}

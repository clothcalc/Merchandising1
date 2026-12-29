'use client';

import { useActionForm } from './form-context';

/** Slim indeterminate bar shown at the top of the viewport while a form posts. */
export function PendingProgress() {
  const { pending } = useActionForm();
  if (!pending) return null;
  return <div className="gmms-progress-bar" role="progressbar" aria-label="Submitting" aria-busy="true" />;
}
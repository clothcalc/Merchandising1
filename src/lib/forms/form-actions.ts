import 'server-only';
import type { ActionState } from '@/lib/action-state';
import { toActionState } from '@/lib/errors';
import { formHandlerFor } from './registry';

type FormHandler = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export type FormOutcome =
  | { kind: 'state'; state: ActionState }
  | { kind: 'redirect'; url: string; status: number };

const REDIRECT_ERROR_CODE = 'NEXT_REDIRECT';
const NOT_FOUND_ERROR_CODE = 'NEXT_NOT_FOUND';

function redirectDigest(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === 'string' && digest.startsWith(REDIRECT_ERROR_CODE) ? digest : null;
}

// `redirect()` throws a control-flow error that Next.js normally converts into a
// 303 response. A plain route handler has to read the digest and emit it itself.
function redirectFrom(digest: string): { url: string; status: number } | null {
  const [, kind, target] = digest.split(';');
  if (!target) return null;
  const status = kind === 'replace' ? 303 : 307;
  if (target.startsWith('/')) return { url: target, status };
  try {
    return { url: new URL(target).toString(), status };
  } catch {
    return null;
  }
}

// Signup and sign-in screens post here instead of using the React Flight action
// channel. On the Cloudflare Workers runtime the Flight reply stream
// (`text/x-component`) is aborted before the browser can read it, which showed up
// as "Connection closed." on every JavaScript submission. A plain JSON response
// keeps the same server-side action code and messages without that encoder.
export async function runFormAction(name: string, formData: FormData): Promise<FormOutcome> {
  const handler: FormHandler | undefined = formHandlerFor(name);
  if (!handler) {
    return { kind: 'state', state: { status: 'error', message: 'This form is not available.' } };
  }

  try {
    const state = await handler({ status: 'idle' }, formData);
    return { kind: 'state', state: state ?? { status: 'idle' } };
  } catch (error) {
    const digest = redirectDigest(error);
    if (digest) {
      const target = redirectFrom(digest);
      if (target) return { kind: 'redirect', ...target };
      return { kind: 'state', state: toActionState(error) };
    }
    if (typeof error === 'object' && error !== null) {
      const code = (error as { digest?: unknown }).digest;
      if (typeof code === 'string' && code.startsWith(NOT_FOUND_ERROR_CODE)) {
        return { kind: 'state', state: { status: 'error', message: 'This page is no longer available.' } };
      }
    }
    return { kind: 'state', state: toActionState(error) };
  }
}

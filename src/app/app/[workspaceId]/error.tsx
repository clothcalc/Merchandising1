'use client';

import Link from 'next/link';
import { useEffect } from 'react';

export default function WorkspaceError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="min-h-screen bg-paper px-4 py-20">
      <div className="mx-auto max-w-xl">
        <div className="gmms-card p-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Something went wrong</p>
          <h1 className="mt-3 font-display text-[2rem] font-semibold leading-tight tracking-[-0.02em] text-ink">This workspace view could not be loaded</h1>
          <p className="mt-3 text-sm leading-6 text-muted">The action may not be available to your role, or the workspace access policy may have changed. Try again, or return to your workspace chooser.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <button type="button" onClick={() => reset()} className="gmms-button">Try again</button>
            <Link href="/workspaces" className="gmms-button-secondary">Workspace chooser</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

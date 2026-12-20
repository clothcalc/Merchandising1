import Link from 'next/link';

export function AccessDenied({ workspaceId, title, description }: { workspaceId: string; title?: string; description?: string }) {
  return (
    <div className="gmms-card mx-auto max-w-xl p-8">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Access</p>
      <h1 className="mt-3 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">{title ?? 'You do not have access to this area'}</h1>
      <p className="mt-3 text-sm leading-6 text-muted">{description ?? 'Your role does not include the permission needed for this page. Ask a workspace owner if you need access.'}</p>
      <div className="mt-6">
        <Link href={'/app/' + workspaceId + '/dashboard'} className="gmms-button">Back to dashboard</Link>
      </div>
    </div>
  );
}

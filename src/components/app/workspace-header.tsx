import Link from 'next/link';
import { logoutAction } from '@/app/actions/auth';
import { SubmitButton } from '@/components/forms/submit-button';

export function WorkspaceHeader({ user }: { user: { name: string; email: string } }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-8">
        <Link href="/workspaces" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[2px] bg-ink font-display text-[9px] font-bold tracking-[0.06em] text-paper">GM</span>
          <span className="font-display text-lg tracking-[0.04em] text-ink">GMMS</span>
        </Link>
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold leading-5 text-ink">{user.name}</p>
            <p className="text-xs leading-5 text-faint">{user.email}</p>
          </div>
          <form action={logoutAction}>
            <SubmitButton className="gmms-button-secondary gmms-button-small" pendingText="Signing out…">Sign out</SubmitButton>
          </form>
        </div>
      </div>
    </header>
  );
}

import Link from 'next/link';
import type { Metadata } from 'next';
import { getPlatformActor, platformRoleLabel } from '@/lib/platform/analytics';

export const metadata: Metadata = { title: 'Platform' };

/**
 * Minimal shell for platform-only screens. Deliberately separate from
 * /app/[workspaceId] so platform tooling never renders inside a tenant's
 * workspace chrome.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  let superAdmin = false;
  let roleLabel = 'Platform';
  try {
    const { requireCurrentSession } = await import('@/lib/auth/next');
    await requireCurrentSession('/platform');
    const actor = await getPlatformActor(['SUPER_ADMIN', 'MODERATOR', 'SUPPORT_ADMIN']);
    superAdmin = actor.role === 'SUPER_ADMIN';
    roleLabel = platformRoleLabel(actor.role);
  } catch {
    superAdmin = false;
  }
  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-line bg-paper/90">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/platform/analytics" className="font-display text-[15px] font-semibold tracking-[-0.01em] text-ink">
            GMMS platform
          </Link>
          <div className="flex items-center gap-4">
            <nav aria-label="Platform" className="flex items-center gap-4 text-xs font-medium text-muted">
              <Link href="/platform/analytics" className="hover:text-ink">
                Analytics
              </Link>
              <Link href="/platform/workspaces" className="hover:text-ink">
                Workspaces
              </Link>
              <Link href="/platform/activity" className="hover:text-ink">
                Activity
              </Link>
              {superAdmin ? (
                <Link href="/platform/staff" className="hover:text-ink">
                  Staff
                </Link>
              ) : null}
            </nav>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">{roleLabel}</span>
          </div>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}

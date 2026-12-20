import Link from 'next/link';
import { env } from '@/lib/env';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[minmax(380px,44%)_1fr]">
      <aside className="relative hidden overflow-hidden bg-dark text-[#F3EFE6] lg:flex lg:flex-col lg:justify-between lg:px-12 lg:py-11">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:repeating-linear-gradient(0deg,transparent_0_23px,rgba(255,255,255,0.35)_23px_24px)]" />
        <div className="relative flex items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-paper font-display text-[11px] font-bold tracking-[0.08em] text-ink shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25),0_2px_0_rgba(0,0,0,0.35)]">
            GM
          </span>
          <span className="font-display text-xl tracking-[0.04em]">GMMS</span>
        </div>
        <div className="relative max-w-[30rem]">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#B8AF9D]">Apparel merchandising operations</p>
          <h1 className="mt-5 font-display text-[2.6rem] font-semibold leading-[1.05] tracking-[-0.02em] xl:text-[3.2rem]">
            The merchandising office, in one place.
          </h1>
          <p className="mt-6 max-w-[25rem] text-[15px] leading-7 text-[#CFC7B7]">
            A workspace for factory and buying-house teams to keep buyers, suppliers, people and decisions connected as work moves from inquiry to shipment.
          </p>
          <div className="mt-10 grid gap-3 text-sm text-[#DED7C8]">
            <div className="flex items-center gap-3"><span className="h-px w-6 bg-accent" />Factory and buying-house operating modes</div>
            <div className="flex items-center gap-3"><span className="h-px w-6 bg-accent" />Roles, licence seats and subscription controls</div>
            <div className="flex items-center gap-3"><span className="h-px w-6 bg-accent" />Buyer, factory and supplier records</div>
          </div>
        </div>
        <div className="relative flex items-center justify-between gap-4 border-t border-white/10 pt-5 text-xs text-[#A9A191]">
          <span>Built in deliberate phases</span>
          <span className="rounded-full border border-white/15 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em]">Phase 1 · Workspace & CRM</span>
        </div>
      </aside>
      <main className="flex min-h-screen flex-col">
        <div className="flex items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
          <Link href="/" className="flex items-center gap-2.5 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-[2px] bg-ink font-display text-[9px] font-bold tracking-[0.06em] text-paper">GM</span>
            <span className="font-display text-lg tracking-[0.04em]">GMMS</span>
          </Link>
          {env.ENABLE_DEV_MAILBOX ? (
            <Link href="/dev/mailbox" className="ml-auto text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">
              Local development mailbox
            </Link>
          ) : null}
        </div>
        <div className="flex flex-1 items-center px-5 pb-12 pt-2 sm:px-8 lg:px-12">{children}</div>
        <div className="px-5 pb-5 text-[11px] text-faint sm:px-8 lg:px-12">GMMS · Apparel merchandising management</div>
      </main>
    </div>
  );
}

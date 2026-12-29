import Link from 'next/link';
import { env } from '@/lib/env';

const workflowSteps: Array<{ label: string; state: 'done' | 'active' | 'todo' }> = [
  { label: 'Inquiry', state: 'done' },
  { label: 'Costing', state: 'done' },
  { label: 'Order', state: 'done' },
  { label: 'Production', state: 'active' },
  { label: 'Shipment', state: 'todo' }
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[minmax(400px,46%)_1fr]">
      <aside className="relative hidden overflow-hidden bg-dark text-[#F3EFE6] lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="gmms-float-a absolute -left-24 top-[22%] h-[360px] w-[360px] rounded-full bg-accent/15 blur-[110px]" />
          <div className="gmms-float-b absolute -right-20 -top-16 h-[320px] w-[320px] rounded-full bg-[#7FA187]/15 blur-[110px]" />
          <div className="absolute inset-0 opacity-[0.045] [background-image:linear-gradient(rgba(255,255,255,0.5)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.5)_1px,transparent_1px)] [background-size:48px_48px]" />
        </div>

        <div className="gmms-side-nav relative flex h-full w-full flex-col overflow-y-auto px-11 py-10 xl:px-14">
          <div className="flex shrink-0 items-center gap-3.5">
            <span className="flex h-11 w-11 items-center justify-center rounded-[3px] bg-paper font-display text-[10px] font-bold tracking-[0.08em] text-ink shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25),0_2px_0_rgba(0,0,0,0.35)]">
              GM
            </span>
            <span className="min-w-0">
              <span className="block font-display text-lg font-semibold leading-5 tracking-[0.04em] text-[#FAF7EE]">GMMS</span>
              <span className="block text-[10px] uppercase tracking-[0.16em] text-[#B8AF9D]">Merchandising</span>
            </span>
          </div>

          <div className="gmms-rise my-auto max-w-[32rem] py-10">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#B8AF9D]">Apparel merchandising operations</p>
            <h1 className="mt-5 font-display text-[2.45rem] font-semibold leading-[1.06] tracking-[-0.025em] text-[#FAF7EE] xl:text-[3rem]">
              From first inquiry to final shipment.
            </h1>
            <p className="mt-5 max-w-[26rem] text-[15px] leading-7 text-[#CFC7B7]">
              One shared workspace for factory and buying-house teams to keep buyers, orders, production and delivery in step.
            </p>

            <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.055] p-4 shadow-[0_30px_70px_-36px_rgba(0,0,0,0.9)] backdrop-blur-sm xl:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#A9A191]">Order overview</p>
                  <p className="mt-1 truncate font-display text-[17px] font-semibold tracking-[-0.01em] text-[#FAF7EE]">Autumn knitwear · PO 2418</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#7FA187]/30 bg-[#7FA187]/10 px-2.5 py-1 text-[10px] font-semibold text-[#BFD5C5]">
                  <span className="gmms-breathe h-1.5 w-1.5 rounded-full bg-[#7FA187]" aria-hidden="true" />
                  On track
                </span>
              </div>

              <div className="relative mt-5">
                <div className="absolute left-[10%] right-[10%] top-[3.5px] h-px bg-white/10" aria-hidden="true" />
                <div className="absolute left-[10%] top-[3.5px] h-px w-[60%] overflow-hidden bg-[#7FA187]/70" aria-hidden="true">
                  <span className="gmms-sweep block h-full w-1/4 bg-gradient-to-r from-transparent via-[#D6E8DB] to-transparent" />
                </div>
                <ol className="relative grid grid-cols-5 gap-2">
                  {workflowSteps.map((step) => (
                    <li key={step.label} className="min-w-0">
                      <span className="relative block h-2 w-2">
                        {step.state === 'active' ? (
                          <span className="absolute inset-0 animate-ping rounded-full bg-accent/55" aria-hidden="true" />
                        ) : null}
                        <span
                          className={
                            'relative block h-2 w-2 rounded-full ' +
                            (step.state === 'done'
                              ? 'bg-[#7FA187] ring-4 ring-[#7FA187]/15'
                              : step.state === 'active'
                                ? 'bg-accent ring-4 ring-accent/20'
                                : 'bg-[#FAF7EE]/20')
                          }
                          aria-hidden="true"
                        />
                      </span>
                      <span
                        className={
                          'mt-2 block truncate text-[10px] font-medium ' +
                          (step.state === 'done'
                            ? 'text-[#DED7C8]'
                            : step.state === 'active'
                              ? 'text-[#FAF7EE]'
                              : 'text-[#FAF7EE]/35')
                        }
                      >
                        {step.label}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-white/10 bg-black/10 px-3 py-2.5">
                  <p className="text-[10px] text-[#A9A191]">Next milestone</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-[#F3EFE6]">PP sample approval</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-black/10 px-3 py-2.5">
                  <p className="text-[10px] text-[#A9A191]">Open follow-ups</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-[#F3EFE6]">4 due this week</p>
                </div>
              </div>
            </div>
          </div>

          <div className="relative flex shrink-0 items-center gap-3 border-t border-white/10 pt-5 text-xs text-[#A9A191]">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            <span>Inquiry to shipment, connected.</span>
          </div>
        </div>
      </aside>

      <main className="relative flex min-h-screen flex-col overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute -right-32 -top-40 h-[30rem] w-[30rem] rounded-full bg-white/55 blur-3xl" />
          <div className="absolute -bottom-24 left-1/4 h-72 w-72 rounded-full bg-accent/[0.045] blur-3xl" />
        </div>

        <div className="relative flex items-center justify-between px-5 py-5 sm:px-8 lg:px-12 lg:py-7">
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

        <div className="gmms-rise relative flex flex-1 items-center justify-center px-5 pb-14 pt-2 sm:px-8 lg:px-12">{children}</div>

        <div className="relative px-5 pb-5 text-[11px] text-faint sm:px-8 lg:px-12">GMMS · Apparel merchandising management</div>
      </main>
    </div>
  );
}

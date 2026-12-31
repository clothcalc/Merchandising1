import Link from 'next/link';
import { ArrowRight, Check, Play } from 'lucide-react';
import { LandingHeader } from '@/components/landing/landing-header';
import { WorkflowStory } from '@/components/landing/workflow-story';
import { TourVideo } from '@/components/landing/tour-video';

function WindowFrame({
  url,
  src,
  alt,
  width = 1800,
  height = 1125,
  priority = false,
  className = ''
}: {
  url: string;
  src: string;
  alt: string;
  width?: number;
  height?: number;
  priority?: boolean;
  className?: string;
}) {
  return (
    <div className={`ld-window ${className}`}>
      <div className="ld-window-bar">
        <span className="ld-window-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="ld-window-url">{url}</span>
      </div>
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : undefined}
      />
    </div>
  );
}

function PrimaryCta({
  signedIn,
  className = ''
}: {
  signedIn: boolean;
  className?: string;
}) {
  return (
    <Link href={signedIn ? '/workspaces' : '/register'} className={`ld-btn ld-btn--accent ${className}`}>
      {signedIn ? 'Open your workspace' : 'Start free trial'}
      <ArrowRight className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
    </Link>
  );
}

const TOOLKIT_LIST = [
  'Knit body-panel consumption (CAD)',
  'Fabric roll scoring & defect points',
  'AQL sampling plan & decision',
  'SMV / SAM & hourly output',
  'T&A lead-time planner',
  'CIF & landed cost ladder'
];

export function LandingPage({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="ld" id="top">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-[#131713] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#F3EFE6]"
      >
        Skip to content
      </a>

      <LandingHeader signedIn={signedIn} />

      <main id="main">
        {/* ================================================================
            Hero — dark ink panel + live workspace stage
            ================================================================ */}
        <section className="ld-hero">
          <div className="grid grid-cols-[minmax(0,1fr)] lg:min-h-[calc(100svh-72px)] lg:grid-cols-[minmax(0,46%)_minmax(0,54%)]">
            <div className="ld-hero-copy flex flex-col justify-center px-5 pb-14 pt-14 sm:px-8 sm:pb-16 sm:pt-16 lg:py-20 lg:pl-[max(2rem,calc((100vw-1360px)/2+2rem))] lg:pr-12">
              <span className="ld-overline ld-overline--light">Apparel merchandising operations</span>

              <h1 className="ld-hero-title mt-7">
                Every order.
                <br />
                One clear
                <br />
                <em>thread.</em>
              </h1>

              <p className="mt-7 max-w-[31rem] text-[17px] leading-[1.68] text-[#CFC8B8]">
                GMMS brings inquiries, costing, quotations, T&amp;A, production, quality and shipment into one shared
                workspace — so your team always knows what&apos;s next.
              </p>

              <div className="mt-9 flex flex-wrap items-center gap-3">
                <PrimaryCta signedIn={signedIn} />
                <a href="#tour" className="ld-btn ld-btn--ghost">
                  <Play className="h-4 w-4 fill-current" strokeWidth={0} aria-hidden="true" />
                  Watch the tour
                  <span className="ld-mono ml-1 text-[11px] font-normal tracking-[0.08em] text-[#B8AF9D]">1:36</span>
                </a>
              </div>

              <div className="mt-12 max-w-[32rem]">
                <div className="ld-stitch-rule" aria-hidden="true" />
                <p className="mt-5 text-[15px] font-semibold leading-snug text-[#E7E1D4]">
                  Built for RMG factories and buying houses.
                </p>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#A9A191]">
                  Roles, departments and approvals come with the workspace — from the first inquiry to the final
                  shipment.
                </p>
              </div>
            </div>

            <div className="ld-hero-stage flex items-center px-5 py-12 sm:px-8 lg:py-16 lg:pl-10 lg:pr-8 xl:pl-12 xl:pr-10">
              <div className="relative w-full">
                <WindowFrame
                  priority
                  url="gmms.clothcalc.workers.dev/app/northline-garments/inquiries/NL-2026-121"
                  src="/landing/inquiry-detail.webp"
                  width={1600}
                  height={1117}
                  alt="GMMS inquiry NL-2026-121 for Northline Apparel showing quantity 7,500 pcs, target FOB 8.95 USD, priority high and the timeline of edits and status changes"
                />
                <div className="ld-hero-note hidden md:block">
                  <div className="flex items-center justify-between gap-2">
                    <span className="ld-chip ld-chip--blue">Under Review</span>
                    <span className="ld-record-label">NL-2026-121</span>
                  </div>
                  <p className="mt-2.5 text-[13px] font-semibold leading-snug text-[#181C19]">
                    7,500 pcs · 8.95 USD target FOB
                  </p>
                  <p className="mt-1 text-[12px] leading-snug text-[#6f7368]">
                    Every edit is attributed and timestamped on the inquiry timeline.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <svg
            className="ld-hero-thread"
            viewBox="0 0 1440 26"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path className="ld-thread-path" d="M0 13 H1440" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        </section>

        {/* ================================================================
            Workflow — one order, one thread
            ================================================================ */}
        <section id="workflow" className="ld-grain ld-section-anchor py-20 sm:py-24 lg:py-32">
          <div className="mx-auto w-full max-w-[1360px] px-5 sm:px-8">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-end lg:gap-16">
              <div>
                <span className="ld-overline">The workflow</span>
                <h2 className="ld-h2 mt-4">One order, one thread.</h2>
              </div>
              <p className="ld-lede max-w-[36rem] lg:justify-self-end">
                Follow a single style from the buyer&apos;s first message to the final shipment. Each stage keeps the
                same reference, buyer and numbers — nothing gets re-keyed, and nothing gets lost between files.
              </p>
            </div>

            <WorkflowStory />
          </div>
        </section>

        {/* ================================================================
            Product — inquiry & costing (real workspace screenshots)
            ================================================================ */}
        <section
          id="product"
          className="ld-grain-deep ld-section-anchor border-y border-[#131713]/10 py-20 sm:py-24 lg:py-32"
        >
          <div className="mx-auto grid w-full max-w-[1360px] grid-cols-[minmax(0,1fr)] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-20">
            <div>
              <span className="ld-overline">Inquiry &amp; costing</span>
              <h2 className="ld-h2 mt-4 max-w-[13ch]">Know the inquiry. Know the FOB.</h2>
              <p className="ld-lede mt-6 max-w-[32rem]">
                Most margin leaks start in scattered spreadsheets. GMMS keeps the buyer&apos;s requirement and the
                cost build-up beside each other — with every edit on the record and every costing version kept.
              </p>

              <div className="mt-9 space-y-7">
                <div className="ld-point">
                  <h3 className="ld-point-title">Edits with a memory</h3>
                  <p className="mt-1 max-w-[31rem] text-[14.5px] leading-relaxed text-[#5b6157]">
                    Change quantity, target FOB, priority or dates while the inquiry is open. The timeline records
                    what changed, by whom, and when.
                  </p>
                </div>
                <div className="ld-point">
                  <h3 className="ld-point-title">Costing you can defend</h3>
                  <p className="mt-1 max-w-[31rem] text-[14.5px] leading-relaxed text-[#5b6157]">
                    Eighteen category templates for knit, woven and bags, live recalculation, and immutable versions
                    submitted for approval before anything reaches the buyer.
                  </p>
                </div>
                <div className="ld-point">
                  <h3 className="ld-point-title">Quotes without re-keying</h3>
                  <p className="mt-1 max-w-[31rem] text-[14.5px] leading-relaxed text-[#5b6157]">
                    Approved costs flow into quotations and orders carrying the same reference, quantity and price.
                  </p>
                </div>
              </div>

              <div className="mt-9">
                <a href="#tour" className="ld-text-link">
                  Watch the inquiry walkthrough
                  <ArrowRight className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                </a>
              </div>
            </div>

            <div>
              <div className="relative pb-14 sm:pb-16">
                <span className="ld-shot-tag mb-3">FOB costing sheet · live workspace</span>
                <WindowFrame
                  url="gmms.clothcalc.workers.dev/app/northline-garments/fob-costing"
                  src="/landing/fob-costing.webp"
                  alt="FOB costing sheet in GMMS with live totals of 80.11 USD per dozen and 6.676 USD per piece across 18 category templates"
                />
                <div className="absolute -bottom-1 -left-2 hidden w-[54%] max-w-[330px] rounded-xl bg-[#E8E2D5] p-2 shadow-[0_28px_50px_-28px_rgba(19,23,19,0.55)] sm:block lg:-left-8">
                  <WindowFrame
                    url="gmms.clothcalc.workers.dev/inquiries/new"
                    src="/landing/inquiry-new.webp"
                    alt="New inquiry form in GMMS with buyer, style number, quantity, target FOB and delivery date fields"
                  />
                </div>
              </div>
              <div className="mt-4 sm:hidden">
                <span className="ld-shot-tag mb-3">New inquiry · live workspace</span>
                <WindowFrame
                  url="gmms.clothcalc.workers.dev/inquiries/new"
                  src="/landing/inquiry-new.webp"
                  alt="New inquiry form in GMMS with buyer, style number, quantity, target FOB and delivery date fields"
                />
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            Critical path — T&A and follow-ups (dark band)
            ================================================================ */}
        <section id="critical-path" className="ld-dark-panel ld-section-anchor py-20 sm:py-24 lg:py-32">
          <div className="relative z-10 mx-auto grid w-full max-w-[1360px] grid-cols-[minmax(0,1fr)] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)] lg:gap-20">
            <div className="order-2 lg:order-1">
              <div className="ld-record">
                <div className="ld-record-head">
                  <div>
                    <div className="ld-record-label">T&amp;A &amp; daily follow-up · Northline Apparel</div>
                    <div className="ld-record-title mt-0.5">Critical path · week of 08 Feb 2027</div>
                  </div>
                  <span className="ld-chip ld-chip--amber">2 due</span>
                </div>
                <div className="ld-record-body">
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { label: 'Overdue', value: '1', tone: 'text-[#BC3A29]' },
                      { label: 'Due today', value: '1', tone: 'text-[#AB7E28]' },
                      { label: 'Next 7 days', value: '2', tone: 'text-[#39627F]' }
                    ].map((stat) => (
                      <div key={stat.label} className="rounded-md border border-[#DCD4C4] bg-[#F5F1E8] px-3 py-2.5">
                        <div className="ld-kv-label">{stat.label}</div>
                        <div className={`ld-display mt-1 text-[1.7rem] font-bold leading-none ${stat.tone}`}>
                          {stat.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4">
                    {[
                      {
                        task: 'Confirm bulk fabric in-house date',
                        meta: 'Fabric booking · due 06 Feb · R. Ahmed',
                        status: 'Overdue',
                        tone: 'red' as const
                      },
                      {
                        task: 'Fabric in-house check',
                        meta: 'Quality · due today · R. Ahmed',
                        status: 'Due today',
                        tone: 'amber' as const
                      },
                      {
                        task: 'PP sample submission',
                        meta: 'Samples · due 12 Feb · Sample room',
                        status: 'Due soon',
                        tone: 'amber' as const
                      },
                      {
                        task: 'PP sample approval',
                        meta: 'Buyer · due 12 Feb · Northline Apparel',
                        status: 'Upcoming',
                        tone: 'neutral' as const
                      },
                      {
                        task: 'Bulk cutting readiness',
                        meta: 'Cutting · planned 02 Mar · Cutting room',
                        status: 'Upcoming',
                        tone: 'neutral' as const
                      }
                    ].map((item) => (
                      <div key={item.task} className="ld-row-item">
                        <div className="min-w-0">
                          <div className="ld-row-strong">{item.task}</div>
                          <div className="ld-record-label mt-0.5">{item.meta}</div>
                        </div>
                        <span className={`ld-chip${item.tone === 'neutral' ? '' : ` ld-chip--${item.tone}`}`}>
                          {item.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <p className="ld-mono mt-3.5 text-[10px] uppercase tracking-[0.16em] text-[#B8AF9D]">
                Illustrative workspace view · T&amp;A board and follow-ups for NL-2026-121
              </p>
            </div>

            <div className="order-1 lg:order-2">
              <span className="ld-overline ld-overline--light">T&amp;A &amp; follow-ups</span>
              <h2 className="ld-h2 ld-h2--light mt-4 max-w-[12ch]">The critical path stays visible.</h2>
              <p className="ld-lede ld-lede--light mt-6 max-w-[31rem]">
                A confirmed order is a promise with dates attached. GMMS back-plans the milestones from ex-factory and
                keeps today&apos;s work, upcoming deadlines and overdue items on one board.
              </p>

              <div className="mt-9 space-y-7">
                <div className="ld-point">
                  <h3 className="ld-point-title ld-point-title--light">Back-plan from ex-factory</h3>
                  <p className="mt-1 max-w-[30rem] text-[14.5px] leading-relaxed text-[#BDB6A6]">
                    Templates and the lead-time planner lay out fabric, samples, cutting and inspection dates against
                    the ship date.
                  </p>
                </div>
                <div className="ld-point">
                  <h3 className="ld-point-title ld-point-title--light">Daily follow-up worklist</h3>
                  <p className="mt-1 max-w-[30rem] text-[14.5px] leading-relaxed text-[#BDB6A6]">
                    Every action has an owner and a due date. Overdue items rise to the top instead of hiding in
                    inboxes.
                  </p>
                </div>
                <div className="ld-point">
                  <h3 className="ld-point-title ld-point-title--light">Early warning, not late surprises</h3>
                  <p className="mt-1 max-w-[30rem] text-[14.5px] leading-relaxed text-[#BDB6A6]">
                    Dashboard signals flag overdue T&amp;A, delayed orders and pending approvals while there is still
                    time to act.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            Materials to shipment — two alternating rows
            ================================================================ */}
        <section className="ld-grain py-20 sm:py-24 lg:py-32">
          <div className="mx-auto w-full max-w-[1360px] px-5 sm:px-8">
            <div className="max-w-[46rem]">
              <span className="ld-overline">Materials to shipment</span>
              <h2 className="ld-h2 mt-4">From lab dip to loading bay.</h2>
              <p className="ld-lede mt-6">
                The order thread does not stop at costing. Samples, bookings, inspections and shipments stay attached
                to the same style — so approvals and documents never live in separate folders.
              </p>
            </div>

            <div className="mt-14 space-y-20 lg:mt-20 lg:space-y-28">
              {/* Row 1 — visual left, copy right */}
              <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 lg:grid-cols-2 lg:gap-20">
                <div className="space-y-4">
                  <div className="ld-record">
                    <div className="ld-record-head">
                      <div>
                        <div className="ld-record-label">Materials · Lab dip</div>
                        <div className="ld-record-title mt-0.5">Navy 19-4024 · Round 2</div>
                      </div>
                      <span className="ld-chip ld-chip--green">Approved</span>
                    </div>
                    <div className="ld-record-body">
                      <div className="ld-row-item">
                        <span className="ld-row-muted">Buyer decision</span>
                        <span className="ld-row-strong">Approved · 09 Feb 2027</span>
                      </div>
                      <div className="ld-row-item">
                        <span className="ld-row-muted">Attached to</span>
                        <span className="ld-row-strong">ST-1002 · 7,500 pcs</span>
                      </div>
                    </div>
                  </div>

                  <div className="ld-record sm:ml-8">
                    <div className="ld-record-head">
                      <div>
                        <div className="ld-record-label">Sample · PP sample</div>
                        <div className="ld-record-title mt-0.5">ST-1002 · Navy · 2 pcs</div>
                      </div>
                      <span className="ld-chip ld-chip--amber">Awaiting buyer</span>
                    </div>
                    <div className="ld-record-body">
                      <div className="ld-row-item">
                        <span className="ld-row-muted">Requested / due</span>
                        <span className="ld-row-strong">04 Feb → 12 Feb 2027</span>
                      </div>
                      <div className="ld-row-item">
                        <span className="ld-row-muted">Sample type</span>
                        <span className="ld-row-strong">Pre-production</span>
                      </div>
                    </div>
                  </div>

                  <div className="ld-record sm:mr-6">
                    <div className="ld-record-head">
                      <div>
                        <div className="ld-record-label">Materials · Fabric booking</div>
                        <div className="ld-record-title mt-0.5">Single jersey · 180 GSM</div>
                      </div>
                      <span className="ld-chip ld-chip--blue">Booked</span>
                    </div>
                    <div className="ld-record-body">
                      <div className="ld-row-item">
                        <span className="ld-row-muted">Booked quantity</span>
                        <span className="ld-row-strong">7,800 pcs · 4% buffer</span>
                      </div>
                      <div className="ld-row-item">
                        <span className="ld-row-muted">Shortage / delay</span>
                        <span className="ld-row-strong text-[#2F5A43]">0 · on track</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <span className="ld-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#8b8779]">
                    01 · Samples &amp; materials
                  </span>
                  <h3 className="ld-h3 mt-3 max-w-[14ch]">Samples, stock and approvals in one thread.</h3>
                  <p className="mt-5 max-w-[31rem] text-[15.5px] leading-relaxed text-[#5b6157]">
                    Fabric bookings, trims, lab dips and sample requests are tracked against the order with supplier,
                    quantity and decision dates. Buyer approvals are requested and recorded before production starts.
                  </p>
                  <ul className="mt-7 space-y-4">
                    <li className="ld-point text-[14.5px] leading-relaxed text-[#5b6157]">
                      <span className="font-semibold text-[#131713]">Fabric, trims and lab-dip registers</span> —
                      supplier, booked quantity, decision date and shortage at a glance.
                    </li>
                    <li className="ld-point text-[14.5px] leading-relaxed text-[#5b6157]">
                      <span className="font-semibold text-[#131713]">Sample requests with type and due date</span> —
                      development, fit, PP and shipment samples with their outcome.
                    </li>
                    <li className="ld-point text-[14.5px] leading-relaxed text-[#5b6157]">
                      <span className="font-semibold text-[#131713]">Buyer approvals on the record</span> — requested
                      against the style and order, with the decision and the date.
                    </li>
                  </ul>
                </div>
              </div>

              {/* Row 2 — copy left, visual right */}
              <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 lg:grid-cols-2 lg:gap-20">
                <div className="order-2 lg:order-1">
                  <span className="ld-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#8b8779]">
                    02 · Production, quality &amp; shipment
                  </span>
                  <h3 className="ld-h3 mt-3 max-w-[14ch]">Prove the quality. Ship on time.</h3>
                  <p className="mt-5 max-w-[31rem] text-[15.5px] leading-relaxed text-[#5b6157]">
                    Production plans turn the order into daily targets by line. Inspections follow AQL plans with
                    defects and corrective actions logged, and shipments close the loop with documents and payments.
                  </p>
                  <ul className="mt-7 space-y-4">
                    <li className="ld-point text-[14.5px] leading-relaxed text-[#5b6157]">
                      <span className="font-semibold text-[#131713]">Production plans and daily output</span> — targets,
                      efficiency and downtime by line and style.
                    </li>
                    <li className="ld-point text-[14.5px] leading-relaxed text-[#5b6157]">
                      <span className="font-semibold text-[#131713]">AQL inspections and corrective actions</span> —
                      sampling plans, defect counts, pass or fail, and what happens next.
                    </li>
                    <li className="ld-point text-[14.5px] leading-relaxed text-[#5b6157]">
                      <span className="font-semibold text-[#131713]">Shipments, invoices and payments</span> — cartons,
                      CBM, commercial invoices and payment receipts on the same order.
                    </li>
                  </ul>
                </div>

                <div className="order-1 space-y-4 lg:order-2">
                  <div className="ld-record">
                    <div className="ld-record-head">
                      <div>
                        <div className="ld-record-label">Quality · Final inspection</div>
                        <div className="ld-record-title mt-0.5">Lot 7,500 pcs · ST-1002</div>
                      </div>
                      <span className="ld-chip ld-chip--green">Pass</span>
                    </div>
                    <div className="ld-record-body">
                      <div className="ld-field-grid">
                        <div>
                          <div className="ld-kv-label">Plan</div>
                          <div className="ld-kv-value">ISO 2859-1 · Level II</div>
                        </div>
                        <div>
                          <div className="ld-kv-label">Sample size</div>
                          <div className="ld-kv-value">200 pcs · code L</div>
                        </div>
                        <div>
                          <div className="ld-kv-label">AQL 2.5 major</div>
                          <div className="ld-kv-value">Ac 10 / Re 11</div>
                        </div>
                        <div>
                          <div className="ld-kv-label">Defects found</div>
                          <div className="ld-kv-value">3 major · 2 minor</div>
                        </div>
                      </div>
                      <div className="mt-3.5 flex items-center justify-between gap-4 border-t border-[#DCD4C4] pt-3 text-[13px]">
                        <span className="ld-row-muted">Outcome</span>
                        <span className="font-semibold text-[#2F5A43]">Passed — released for shipment</span>
                      </div>
                    </div>
                  </div>

                  <div className="ld-record sm:ml-10">
                    <div className="ld-record-head">
                      <div>
                        <div className="ld-record-label">Shipment · NL-2026-121</div>
                        <div className="ld-record-title mt-0.5">SH-2026-07 · Chattogram</div>
                      </div>
                      <span className="ld-chip ld-chip--blue">Booked</span>
                    </div>
                    <div className="ld-record-body">
                      <div className="ld-field-grid ld-field-grid--three">
                        <div>
                          <div className="ld-kv-label">Cartons</div>
                          <div className="ld-kv-value">125</div>
                        </div>
                        <div>
                          <div className="ld-kv-label">Volume</div>
                          <div className="ld-kv-value">8.4 CBM</div>
                        </div>
                        <div>
                          <div className="ld-kv-label">ETD</div>
                          <div className="ld-kv-value">08 Apr 2027</div>
                        </div>
                      </div>
                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[#DCD4C4] pt-3 text-[13px]">
                        <span className="ld-row-muted">Commercial invoice</span>
                        <span className="font-semibold">67,125 USD</span>
                        <span className="ld-chip ld-chip--amber">B/L pending</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            Workspace modes — factory vs buying house
            ================================================================ */}
        <section className="ld-grain-deep border-y border-[#131713]/10 py-20 sm:py-24 lg:py-32">
          <div className="mx-auto w-full max-w-[1360px] px-5 sm:px-8">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-end lg:gap-16">
              <div>
                <span className="ld-overline">Two ways to work</span>
                <h2 className="ld-h2 mt-4 max-w-[14ch]">Built for both sides of the table.</h2>
              </div>
              <p className="ld-lede max-w-[36rem] lg:justify-self-end">
                A factory merchandiser and a buying-house merchandiser share the same order, but not the same desk.
                GMMS ships two workspace modes with the modules and permissions shaped around each.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-6 lg:mt-16 lg:grid-cols-2">
              <article className="flex flex-col rounded-xl border border-[#D5CDBC] bg-[#FBF9F4] p-7 shadow-[0_20px_44px_-36px_rgba(19,23,19,0.45)] sm:p-10">
                <div className="flex items-center justify-between gap-4">
                  <span className="ld-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#8b8779]">
                    Mode 01 · Factory
                  </span>
                  <span className="ld-chip ld-chip--ink">Factory workspace</span>
                </div>
                <h3 className="ld-display mt-6 text-[2.15rem] font-semibold leading-none tracking-[-0.018em] text-[#131713]">
                  Factory workspace
                </h3>
                <p className="mt-4 max-w-[29rem] text-[15px] leading-relaxed text-[#5b6157]">
                  For factories and subcontractors running production in-house — from the first inquiry to the
                  ex-factory date and the final payment.
                </p>
                <ul className="mt-7 flex-1">
                  {[
                    'T&A board, templates and daily follow-ups',
                    'Materials, samples and buyer approvals',
                    'Production plans, quality and corrective actions',
                    'Shipments, commercial invoices and payments'
                  ].map((item) => (
                    <li
                      key={item}
                      className="flex items-center gap-3 border-b border-[#131713]/10 py-3.5 text-[14.5px] font-medium text-[#2b302a] last:border-b-0"
                    >
                      <Check className="h-4 w-4 shrink-0 text-[#DC4B2B]" strokeWidth={2.4} aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="ld-mono mt-6 text-[10px] uppercase tracking-[0.14em] text-[#8b8779]">
                  Inquiries · Costing · Quotations · Orders · T&amp;A · Production · Quality · Shipments
                </p>
              </article>

              <article className="ld-dark-panel flex flex-col rounded-xl border border-[#F3EFE6]/10 p-7 sm:p-10">
                <div className="relative z-10 flex h-full flex-col">
                  <div className="flex items-center justify-between gap-4">
                    <span className="ld-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#B8AF9D]">
                      Mode 02 · Buying house
                    </span>
                    <span className="ld-chip border-[#F3EFE6]/25 bg-transparent text-[#E7E1D4]">Buying house</span>
                  </div>
                  <h3 className="ld-display mt-6 text-[2.15rem] font-semibold leading-none tracking-[-0.018em] text-[#F3EFE6]">
                    Buying house workspace
                  </h3>
                  <p className="mt-4 max-w-[29rem] text-[15px] leading-relaxed text-[#CBC4B4]">
                    For buying houses and sourcing teams coordinating several buyers, styles and factories from one
                    desk.
                  </p>
                  <ul className="mt-7 flex-1">
                    {[
                      'Buyers, factories and suppliers in one CRM',
                      'Inquiries, costing and quotations across styles',
                      'Follow-ups, communications and buyer approvals',
                      'Delivery, risk and performance reporting by buyer or factory'
                    ].map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-3 border-b border-[#F3EFE6]/10 py-3.5 text-[14.5px] font-medium text-[#E7E1D4] last:border-b-0"
                      >
                        <Check className="h-4 w-4 shrink-0 text-[#DC4B2B]" strokeWidth={2.4} aria-hidden="true" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <p className="ld-mono mt-6 text-[10px] uppercase tracking-[0.14em] text-[#A9A191]">
                    Buyers · Inquiries · Quotations · Follow-ups · Approvals · Reports
                  </p>
                </div>
              </article>
            </div>

            <p className="mt-8 text-[13.5px] text-[#5b6157]">
              Roles, departments and licence seats are configured per workspace — so each team sees only the work it
              owns.
            </p>
          </div>
        </section>

        {/* ================================================================
            Toolkit — 35 calculators
            ================================================================ */}
        <section id="toolkit" className="ld-grain ld-section-anchor py-20 sm:py-24 lg:py-32">
          <div className="mx-auto grid w-full max-w-[1360px] grid-cols-[minmax(0,1fr)] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-20">
            <div>
              <span className="ld-overline">Merchandising toolkit</span>
              <h2 className="ld-h2 mt-4 max-w-[13ch]">35 calculators. No spreadsheet archaeology.</h2>
              <p className="ld-lede mt-6 max-w-[32rem]">
                Daily formulas for costing, fabric, IE, quality and trade — with live results and the formula reference
                beside every answer. Everything runs in your browser; nothing is stored or sent.
              </p>

              <div className="mt-8 max-w-[34rem]">
                {TOOLKIT_LIST.map((tool, index) => (
                  <div key={tool} className="ld-tool-item">
                    <span className="ld-tool-num">{String(index + 1).padStart(2, '0')}</span>
                    <span>{tool}</span>
                  </div>
                ))}
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-5">
                <Link href={signedIn ? '/workspaces' : '/register'} className="ld-btn ld-btn--ink">
                  Open the toolkit
                  <ArrowRight className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
                </Link>
                <span className="ld-mono text-[10px] uppercase tracking-[0.14em] text-[#8b8779]">
                  Worked examples verified by tests
                </span>
              </div>
            </div>

            <div className="relative pb-6 pr-0 pt-6 sm:pr-4">
              <span className="ld-shot-tag mb-3">Merchandising tools · live workspace</span>
              <WindowFrame
                url="gmms.clothcalc.workers.dev/app/northline-garments/calculators"
                src="/landing/calculators.webp"
                alt="GMMS merchandising calculators showing the knit body-panel consumption calculator with live results and formula reference"
              />
              <div className="absolute -top-1 right-0 rounded-lg bg-[#131713] px-4 py-3 text-[#F3EFE6] shadow-[0_20px_40px_-22px_rgba(13,17,14,0.75)] sm:right-4">
                <div className="flex items-baseline gap-2">
                  <span className="ld-display text-[2rem] font-bold leading-none">35</span>
                  <span className="ld-mono text-[9.5px] uppercase tracking-[0.16em] text-[#B8AF9D]">tools</span>
                </div>
                <div className="ld-mono mt-1 text-[9px] uppercase tracking-[0.12em] text-[#B8AF9D]">
                  Live results · formula shown
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            Walkthrough video
            ================================================================ */}
        <section
          id="tour"
          className="ld-grain-deep ld-section-anchor border-t border-[#131713]/10 py-20 sm:py-24 lg:py-32"
        >
          <div className="mx-auto w-full max-w-[1180px] px-5 sm:px-8">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-end lg:gap-14">
              <div>
                <span className="ld-overline">Walkthrough · 1 min 36 s</span>
                <h2 className="ld-h2 mt-4">Watch an inquiry go from New to Under Review.</h2>
              </div>
              <p className="ld-lede max-w-[31rem] lg:justify-self-end">
                A complete run through the live app: add an inquiry for Northline Apparel, edit the quantity and target
                FOB, then move it to Under Review — with every change landing on the timeline.
              </p>
            </div>

            <div className="mt-10 lg:mt-14">
              <TourVideo />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#5b6157]">
              <span>Captions on screen · no audio · recorded in the live GMMS workspace</span>
              <a
                href="/videos/how-to-add-inquiry-gmms.mp4"
                className="font-semibold text-[#131713] underline decoration-[#DC4B2B] decoration-2 underline-offset-4 hover:text-[#C23F22]"
              >
                Open the video file
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* ================================================================
          Final CTA and footer
          ================================================================ */}
      <footer className="ld-dark-panel">
        <div className="relative z-10 mx-auto w-full max-w-[1360px] px-5 sm:px-8">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-10 border-b border-[#F3EFE6]/10 py-20 sm:py-24 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:items-end lg:gap-16 lg:py-28">
            <div>
              <span className="ld-overline ld-overline--light">Start with one inquiry</span>
              <h2 className="ld-display mt-5 text-[clamp(2.8rem,6vw,5.3rem)] font-bold leading-[0.9] tracking-[-0.024em] text-[#F3EFE6]">
                Put every order
                <br />
                on one <span className="text-[#DC4B2B]">thread.</span>
              </h2>
            </div>
            <div className="lg:justify-self-end">
              <p className="ld-lede ld-lede--light max-w-[28rem]">
                Start with a buyer inquiry. Carry it through costing, T&amp;A, production and shipment in one workspace
                built for apparel teams.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <PrimaryCta signedIn={signedIn} />
                {signedIn ? (
                  <a href="#workflow" className="ld-btn ld-btn--ghost">
                    Explore the workflow
                  </a>
                ) : (
                  <Link href="/login" className="ld-btn ld-btn--ghost">
                    Sign in
                  </Link>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.75fr)_minmax(0,0.75fr)]">
            <div>
              <div className="flex items-center gap-3">
                <span className="ld-brand-mark">GM</span>
                <span>
                  <span className="ld-display block text-[1.24rem] font-semibold leading-none tracking-[0.05em] text-[#F3EFE6]">
                    GMMS
                  </span>
                  <span className="ld-mono mt-1 block text-[9px] uppercase leading-none tracking-[0.22em] text-[#A9A191]">
                    Merchandising
                  </span>
                </span>
              </div>
              <p className="mt-5 max-w-[22rem] text-[14px] leading-relaxed text-[#BDB6A6]">
                Apparel merchandising operations for factory and buying-house teams — inquiry to shipment, connected.
              </p>
            </div>

            <div>
              <p className="ld-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#A9A191]">Product</p>
              <ul className="mt-3.5 space-y-1.5 text-[14.5px]">
                <li>
                  <a href="#workflow" className="ld-footer-link">
                    Workflow
                  </a>
                </li>
                <li>
                  <a href="#product" className="ld-footer-link">
                    Inquiry &amp; costing
                  </a>
                </li>
                <li>
                  <a href="#critical-path" className="ld-footer-link">
                    T&amp;A &amp; follow-ups
                  </a>
                </li>
                <li>
                  <a href="#toolkit" className="ld-footer-link">
                    Toolkit
                  </a>
                </li>
                <li>
                  <a href="#tour" className="ld-footer-link">
                    Walkthrough
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <p className="ld-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#A9A191]">Get started</p>
              <ul className="mt-3.5 space-y-1.5 text-[14.5px]">
                <li>
                  <Link href={signedIn ? '/workspaces' : '/register'} className="ld-footer-link">
                    {signedIn ? 'Open workspace' : 'Create account'}
                  </Link>
                </li>
                {!signedIn ? (
                  <li>
                    <Link href="/login" className="ld-footer-link">
                      Sign in
                    </Link>
                  </li>
                ) : null}
                <li>
                  <a href="/videos/how-to-add-inquiry-gmms.mp4" className="ld-footer-link">
                    Walkthrough video
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-[#F3EFE6]/10 py-6 text-[12.5px] text-[#A9A191] sm:flex-row sm:items-center sm:justify-between">
            <span>© 2026 GMMS · Apparel merchandising operations</span>
            <span className="ld-mono text-[10px] uppercase tracking-[0.16em]">Inquiry to shipment, connected.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

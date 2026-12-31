'use client';

import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';

type Stage = {
  id: string;
  num: string;
  name: string;
  title: string;
  body: string;
  points: string[];
  visual: ReactNode;
};

function Chip({
  children,
  tone = 'neutral'
}: {
  children: ReactNode;
  tone?: 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'ink';
}) {
  return <span className={`ld-chip${tone === 'neutral' ? '' : ` ld-chip--${tone}`}`}>{children}</span>;
}

function Record({
  label,
  title,
  chip,
  children
}: {
  label: string;
  title: string;
  chip: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="ld-record">
      <div className="ld-record-head">
        <div className="min-w-0">
          <div className="ld-record-label truncate">{label}</div>
          <div className="ld-record-title mt-0.5">{title}</div>
        </div>
        {chip}
      </div>
      <div className="ld-record-body">{children}</div>
    </div>
  );
}

const STAGES: Stage[] = [
  {
    id: 'inquiry',
    num: '01',
    name: 'Inquiry',
    title: 'Capture the requirement once.',
    body: 'Buyer, style, quantity, target FOB, delivery date and priority live in one record. Edit it while the inquiry is still open — every change is attributed and timestamped on the timeline.',
    points: [
      'Buyer, style, quantity, target FOB and delivery date in one form',
      'Status flow from New through Under Review and Costing In Progress',
      'Editing locks automatically once a quotation is submitted or confirmed'
    ],
    visual: (
      <Record
        label="Inquiry · Northline Apparel"
        title="NL-2026-121 · ST-1002"
        chip={<Chip tone="blue">Under Review</Chip>}
      >
        <div className="ld-field-grid">
          <div>
            <div className="ld-kv-label">Quantity</div>
            <div className="ld-kv-value">7,500 pcs</div>
          </div>
          <div>
            <div className="ld-kv-label">Target FOB</div>
            <div className="ld-kv-value">8.95 USD</div>
          </div>
          <div>
            <div className="ld-kv-label">Target delivery</div>
            <div className="ld-kv-value">20 Apr 2027</div>
          </div>
          <div>
            <div className="ld-kv-label">Priority</div>
            <div className="ld-kv-value">High</div>
          </div>
        </div>

        <div className="mt-4 border-t border-[#DCD4C4] pt-4">
          <div className="ld-record-label mb-3">Timeline &amp; audit</div>
          <div className="ld-timeline-item ld-timeline-item--accent">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-[13px] font-semibold">Inquiry updated: NL-2026-121</span>
              <span className="ld-record-label">12:58</span>
            </div>
            <div className="mt-0.5 text-[12.5px] text-[#6f7368]">
              Quantity 6,000 → 7,500 pcs · target FOB 8.50 → 8.95 USD
            </div>
          </div>
          <div className="ld-timeline-item">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-[13px] font-semibold">Inquiry NEW → UNDER_REVIEW</span>
              <span className="ld-record-label">12:58</span>
            </div>
            <div className="mt-0.5 text-[12.5px] text-[#6f7368]">Quantity and target price confirmed with buyer.</div>
          </div>
          <div className="ld-timeline-item">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-[13px] font-semibold">Inquiry created: NL-2026-121</span>
              <span className="ld-record-label">12:58</span>
            </div>
            <div className="mt-0.5 text-[12.5px] text-[#6f7368]">ST-1002 for Northline Apparel · recorded by R. Ahmed</div>
          </div>
        </div>
      </Record>
    )
  },
  {
    id: 'costing',
    num: '02',
    name: 'Costing',
    title: 'Build the FOB from real cost lines.',
    body: 'Start from 18 category templates for knit, woven and bags. Adjust consumption, wastage, rates and margin — every subtotal and the FOB per dozen or per piece recalculates live.',
    points: [
      '18 category templates across knit, woven and bags',
      'Immutable costing versions submitted for internal approval',
      'Export to Excel or PDF, or print the sheet for the buyer'
    ],
    visual: (
      <Record
        label="FOB costing sheet · Woven Long-Sleeve Shirt"
        title="Costing sheet · v3"
        chip={<Chip tone="amber">Submitted</Chip>}
      >
        <div className="ld-row-item">
          <span className="ld-row-muted">Material + CM</span>
          <span className="ld-row-strong">$69.78 / dozen</span>
        </div>
        <div className="ld-row-item">
          <span className="ld-row-muted">Commercial, testing &amp; margin</span>
          <span className="ld-row-strong">$10.33 / dozen</span>
        </div>

        <div className="mt-3 flex items-end justify-between gap-4 rounded-md bg-[#181C19] px-4 py-3.5 text-[#F3EFE6]">
          <div>
            <div className="ld-record-label text-[#B8AF9D]">Total FOB / dozen</div>
            <div className="ld-display mt-1 text-[2rem] font-bold leading-none text-[#FBF9F4]">$80.11</div>
          </div>
          <div className="text-right">
            <div className="ld-record-label text-[#B8AF9D]">Per piece</div>
            <div className="mt-1 text-[15px] font-semibold text-[#FBF9F4]">$6.676</div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-4 text-[13px]">
          <span className="ld-row-muted">Order value at 1,200 pcs</span>
          <span className="font-semibold">$8,010.90</span>
        </div>
        <div className="ld-record-label mt-4 border-t border-[#DCD4C4] pt-3">
          18 category templates · live recalculation · Excel &amp; PDF export
        </div>
      </Record>
    )
  },
  {
    id: 'quotation',
    num: '03',
    name: 'Quotation',
    title: 'Turn an approved costing into a quote.',
    body: 'Quotations are raised from the inquiry and its costing sheet, versioned as terms change, and submitted with a full record of who approved what.',
    points: [
      'Versioned quotations with buyer-facing terms',
      'Submitted and confirmed statuses drive the inquiry forward',
      'Every value ties back to the approved costing sheet'
    ],
    visual: (
      <Record
        label="Quotation · Northline Apparel"
        title="Q-2026-014 · ST-1002"
        chip={<Chip tone="blue">Submitted</Chip>}
      >
        <div className="ld-field-grid">
          <div>
            <div className="ld-kv-label">Quantity</div>
            <div className="ld-kv-value">7,500 pcs</div>
          </div>
          <div>
            <div className="ld-kv-label">Quoted FOB</div>
            <div className="ld-kv-value">8.95 USD / pc</div>
          </div>
          <div>
            <div className="ld-kv-label">Target delivery</div>
            <div className="ld-kv-value">20 Apr 2027</div>
          </div>
          <div>
            <div className="ld-kv-label">Costing basis</div>
            <div className="ld-kv-value">Costing sheet v3</div>
          </div>
        </div>

        <div className="mt-4 border-t border-[#DCD4C4] pt-4">
          <div className="ld-record-label mb-2.5">Version history</div>
          <div className="ld-row-item">
            <div>
              <div className="ld-row-strong">v1</div>
              <div className="text-[12px] text-[#6f7368]">Initial offer</div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-semibold">9.20 USD</span>
              <Chip>Superseded</Chip>
            </div>
          </div>
          <div className="ld-row-item">
            <div>
              <div className="ld-row-strong">v2</div>
              <div className="text-[12px] text-[#6f7368]">Revised after negotiation</div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-semibold">8.95 USD</span>
              <Chip tone="blue">Submitted</Chip>
            </div>
          </div>
        </div>
      </Record>
    )
  },
  {
    id: 'order',
    num: '04',
    name: 'Order',
    title: 'Confirm the order without re-keying it.',
    body: 'When the buyer confirms, the order inherits the buyer, style, quantity, price and dates. The commercial record and the working record are the same thing.',
    points: [
      'Order value, balance and delivery dates tracked in one place',
      'Commercial invoices and payments follow the same order',
      'Buyer and merchandiser performance stay reconciled'
    ],
    visual: (
      <Record
        label="Confirmed order · Northline Apparel"
        title="PO-NL-2601 · ST-1002"
        chip={<Chip tone="green">Confirmed</Chip>}
      >
        <div className="flex items-end justify-between gap-4 rounded-md bg-[#181C19] px-4 py-3.5 text-[#F3EFE6]">
          <div>
            <div className="ld-record-label text-[#B8AF9D]">Order value</div>
            <div className="ld-display mt-1 text-[2rem] font-bold leading-none text-[#FBF9F4]">67,125 USD</div>
          </div>
          <div className="text-right">
            <div className="ld-record-label text-[#B8AF9D]">7,500 pcs × 8.95</div>
            <div className="mt-1 text-[13px] font-semibold text-[#FBF9F4]">FOB Chattogram</div>
          </div>
        </div>

        <div className="ld-field-grid mt-4">
          <div>
            <div className="ld-kv-label">Quantity</div>
            <div className="ld-kv-value">7,500 pcs</div>
          </div>
          <div>
            <div className="ld-kv-label">Ex-factory</div>
            <div className="ld-kv-value">20 Apr 2027</div>
          </div>
          <div>
            <div className="ld-kv-label">Buyer</div>
            <div className="ld-kv-value">Northline Apparel</div>
          </div>
          <div>
            <div className="ld-kv-label">Merchandiser</div>
            <div className="ld-kv-value">R. Ahmed</div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 border-t border-[#DCD4C4] pt-3.5">
          {['Confirmed', 'In production', 'Shipped'].map((label, index) => (
            <div key={label} className="flex flex-1 items-center gap-2">
              <span
                className={`ld-mono text-[9px] uppercase tracking-[0.1em] ${
                  index === 0 ? 'font-medium text-[#181C19]' : 'text-[#9a9587]'
                }`}
              >
                {label}
              </span>
              {index < 2 ? <span className="h-px flex-1 bg-[#DCD4C4]" aria-hidden="true" /> : null}
            </div>
          ))}
        </div>
      </Record>
    )
  },
  {
    id: 'tna',
    num: '05',
    name: 'T&A',
    title: 'Back-plan from the ex-factory date.',
    body: 'The T&A board lays out fabric booking, samples, cutting, production and inspections against the ship date. Daily follow-ups surface what is overdue, due today or coming next.',
    points: [
      'T&A templates and lead-time planner back-plan milestones',
      'Assignable follow-ups with owner and due date',
      'Overdue and at-risk signals surfaced on the dashboard'
    ],
    visual: (
      <Record
        label="T&A board · NL-2026-121"
        title="Critical path"
        chip={<Chip tone="amber">2 due soon</Chip>}
      >
        {[
          { name: 'Buyer PO & order confirmation', date: '31 Dec 2026', status: 'Done', tone: 'green' as const },
          { name: 'Fabric & trims booking', date: '08 Jan 2027', status: 'Done', tone: 'green' as const },
          { name: 'PP sample approval', date: '12 Feb 2027', status: 'Due soon', tone: 'amber' as const },
          { name: 'Bulk cutting', date: '02 Mar 2027', status: 'Upcoming', tone: 'neutral' as const },
          { name: 'Final inspection', date: '06 Apr 2027', status: 'Upcoming', tone: 'neutral' as const },
          { name: 'Ex-factory', date: '20 Apr 2027', status: 'Milestone', tone: 'ink' as const }
        ].map((row) => (
          <div key={row.name} className="ld-row-item">
            <div>
              <div className="ld-row-strong">{row.name}</div>
              <div className="ld-record-label mt-0.5">{row.date}</div>
            </div>
            <Chip tone={row.tone}>{row.status}</Chip>
          </div>
        ))}
      </Record>
    )
  },
  {
    id: 'production',
    num: '06',
    name: 'Production',
    title: "See the line's day, not last month's report.",
    body: 'Production plans turn the order into daily targets by line and style. Record output, efficiency and downtime so the floor and the merchandiser work from the same numbers.',
    points: [
      'Production plans and daily output by line',
      'Efficiency, downtime and SMV-based capacity',
      'Risk flags when the plan drifts from the T&A'
    ],
    visual: (
      <Record
        label="Production plan · Line 2"
        title="ST-1002 · 7,500 pcs"
        chip={<Chip tone="green">On plan</Chip>}
      >
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { label: 'Daily target', value: '600', unit: 'pcs' },
            { label: 'Output today', value: '480', unit: 'pcs' },
            { label: 'Line efficiency', value: '80', unit: '%' }
          ].map((metric) => (
            <div key={metric.label} className="rounded-md border border-[#DCD4C4] bg-[#F5F1E8] px-3 py-2.5">
              <div className="ld-kv-label">{metric.label}</div>
              <div className="ld-display mt-1 text-[1.55rem] font-bold leading-none">
                {metric.value}
                <span className="ld-mono ml-1 text-[9px] font-normal uppercase tracking-[0.08em] text-[#8b8779]">
                  {metric.unit}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 border-t border-[#DCD4C4] pt-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="ld-record-label">Daily output · last 6 days</span>
            <span className="ld-record-label">Target 600</span>
          </div>
          <div className="flex h-[86px] items-end gap-2.5">
            {[
              { day: 'Mon', pct: 66 },
              { day: 'Tue', pct: 74 },
              { day: 'Wed', pct: 81 },
              { day: 'Thu', pct: 76 },
              { day: 'Fri', pct: 91 },
              { day: 'Sat', pct: 80, active: true }
            ].map((bar) => (
              <div key={bar.day} className="flex h-full flex-1 flex-col justify-end gap-1.5">
                <div
                  className={`w-full rounded-t-[3px] ${bar.active ? 'bg-[#DC4B2B]' : 'bg-[#C9C1AE]'}`}
                  style={{ height: `${bar.pct}%` }}
                />
                <span className="ld-mono text-center text-[8.5px] uppercase tracking-[0.08em] text-[#8b8779]">
                  {bar.day}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-4 text-[13px]">
          <span className="ld-row-muted">Produced to date</span>
          <span className="font-semibold">4,800 / 7,500 pcs</span>
        </div>
      </Record>
    )
  },
  {
    id: 'shipment',
    num: '07',
    name: 'Shipment',
    title: 'Close the order with complete documents.',
    body: 'Shipments, cartons, commercial invoices and payments share the same order record, so the export file and the finance file finally agree.',
    points: [
      'Partial and full shipments with carton and CBM details',
      'Commercial invoices and payment receipts on the same order',
      'Order status closes cleanly against the delivery date'
    ],
    visual: (
      <Record
        label="Shipment · NL-2026-121"
        title="SH-2026-07"
        chip={<Chip tone="blue">Booked</Chip>}
      >
        <div className="ld-field-grid">
          <div>
            <div className="ld-kv-label">Cartons</div>
            <div className="ld-kv-value">125</div>
          </div>
          <div>
            <div className="ld-kv-label">Volume</div>
            <div className="ld-kv-value">8.4 CBM</div>
          </div>
          <div>
            <div className="ld-kv-label">ETD Chattogram</div>
            <div className="ld-kv-value">08 Apr 2027</div>
          </div>
          <div>
            <div className="ld-kv-label">Invoice value</div>
            <div className="ld-kv-value">67,125 USD</div>
          </div>
        </div>

        <div className="mt-4 border-t border-[#DCD4C4] pt-4">
          <div className="ld-record-label mb-1">Document checklist</div>
          {[
            { name: 'Commercial invoice', done: true },
            { name: 'Packing list', done: true },
            { name: 'Bill of lading', done: false }
          ].map((doc) => (
            <div key={doc.name} className="ld-row-item">
              <span className="flex items-center gap-2">
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-[3px] border ${
                    doc.done ? 'border-[#3B6A51] bg-[#E2EDE2] text-[#2F5A43]' : 'border-[#CFC7B7] bg-transparent'
                  }`}
                  aria-hidden="true"
                >
                  {doc.done ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                </span>
                <span className={doc.done ? 'ld-row-strong' : 'ld-row-muted'}>{doc.name}</span>
              </span>
              {doc.done ? <Chip tone="green">Ready</Chip> : <Chip tone="amber">Pending</Chip>}
            </div>
          ))}
        </div>
      </Record>
    )
  }
];

export function WorkflowStory() {
  const [activeId, setActiveId] = useState(STAGES[0].id);
  const activeIndex = Math.max(
    0,
    STAGES.findIndex((stage) => stage.id === activeId)
  );
  const active = STAGES[activeIndex];

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    let next = activeIndex;
    if (event.key === 'ArrowRight') next = (activeIndex + 1) % STAGES.length;
    if (event.key === 'ArrowLeft') next = (activeIndex - 1 + STAGES.length) % STAGES.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = STAGES.length - 1;
    const id = STAGES[next].id;
    setActiveId(id);
    const container = event.currentTarget;
    window.requestAnimationFrame(() => {
      const button = container.querySelector<HTMLButtonElement>(`[data-stage="${id}"]`);
      button?.focus();
    });
  }

  return (
    <div className="mt-12 lg:mt-16">
      <div className="ld-steps-scroll -mx-5 px-5 sm:mx-0 sm:px-0">
        <div
          role="tablist"
          aria-label="Order workflow stages"
          onKeyDown={onTabKeyDown}
          className="grid min-w-[720px] grid-cols-7 gap-x-4 sm:min-w-0 md:gap-x-6"
        >
          {STAGES.map((stage) => {
            const selected = stage.id === activeId;
            return (
              <button
                key={stage.id}
                type="button"
                role="tab"
                id={`ld-tab-${stage.id}`}
                data-stage={stage.id}
                aria-selected={selected}
                aria-controls={`ld-panel-${stage.id}`}
                tabIndex={selected ? 0 : -1}
                className="ld-step"
                onClick={(event) => {
                  setActiveId(stage.id);
                  event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
              >
                <span className="ld-step-num">{stage.num}</span>
                <span className="ld-step-name">{stage.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        key={active.id}
        id={`ld-panel-${active.id}`}
        role="tabpanel"
        aria-labelledby={`ld-tab-${active.id}`}
        className="ld-panel-in mt-7 grid grid-cols-[minmax(0,1fr)] gap-8 rounded-xl border border-[#D5CDBC] bg-[#FBF9F4]/80 p-6 shadow-[0_18px_40px_-32px_rgba(19,23,19,0.35)] sm:p-8 lg:mt-9 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:gap-12 lg:p-10"
      >
        <div className="flex flex-col justify-center">
          <div className="ld-mono flex items-center gap-3 text-[10px] font-medium uppercase tracking-[0.18em] text-[#8b8779]">
            <span className="text-[#DC4B2B]">Stage {active.num}</span>
            <span className="h-px w-8 bg-[#D5CDBC]" aria-hidden="true" />
            <span>{active.name}</span>
          </div>
          <h3 className="ld-display mt-4 text-[clamp(1.9rem,3vw,2.6rem)] font-semibold leading-[0.98] tracking-[-0.018em] text-[#131713]">
            {active.title}
          </h3>
          <p className="mt-4 max-w-[34rem] text-[15.5px] leading-[1.65] text-[#5b6157]">{active.body}</p>
          <ul className="mt-6 space-y-3.5">
            {active.points.map((point) => (
              <li key={point} className="ld-point text-[14.5px] font-medium leading-[1.45] text-[#2b302a]">
                {point}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex items-center">
          <div className="w-full">{active.visual}</div>
        </div>
      </div>
    </div>
  );
}

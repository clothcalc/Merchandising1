'use client';

import { useState } from 'react';

const workflowSteps: Array<{ label: string; description: string }> = [
  { label: 'Inquiry', description: 'Capture buyer, style and quantity brief.' },
  { label: 'Costing', description: 'Build the cost sheet, margin and quotation.' },
  { label: 'Order', description: 'Confirm the PO and generate production orders.' },
  { label: 'Production', description: 'Track T&A, materials, samples and daily output.' },
  { label: 'Shipment', description: 'Plan handover, packing list and delivery.' }
];

const RESTING_STEP = 3;

export function WorkflowPreview() {
  const [highlighted, setHighlighted] = useState(RESTING_STEP);
  const step = workflowSteps[highlighted];

  return (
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
        <div className="absolute left-[10%] right-[10%] top-[5.5px] h-px bg-white/10" aria-hidden="true" />
        <div className="absolute left-[10%] right-[10%] top-[5.5px] h-px" aria-hidden="true">
          <div
            className="relative h-px overflow-hidden bg-[#7FA187]/70 transition-[width] duration-500 ease-out"
            style={{ width: highlighted * 25 + '%' }}
          >
            <span className="gmms-sweep block h-full w-1/4 bg-gradient-to-r from-transparent via-[#D6E8DB] to-transparent" />
          </div>
        </div>
        <ol
          className="relative grid grid-cols-5 gap-2"
          onMouseLeave={() => setHighlighted(RESTING_STEP)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHighlighted(RESTING_STEP);
          }}
        >
          {workflowSteps.map((item, index) => {
            const isHighlighted = index === highlighted;
            const isComplete = index < highlighted;
            return (
              <li key={item.label} className="min-w-0">
                <button
                  type="button"
                  onMouseEnter={() => setHighlighted(index)}
                  onFocus={() => setHighlighted(index)}
                  onClick={() => setHighlighted(index)}
                  aria-pressed={isHighlighted}
                  className="group block w-full cursor-pointer text-left focus:outline-none"
                >
                  <span className="relative block h-3 w-3">
                    {isHighlighted ? (
                      <span className="absolute inset-[2px] animate-ping rounded-full bg-accent/55" aria-hidden="true" />
                    ) : null}
                    <span
                      className={
                        'relative block h-3 w-3 rounded-full transition-all duration-200 group-hover:scale-110 ' +
                        (isHighlighted
                          ? 'bg-accent ring-4 ring-accent/20'
                          : isComplete
                            ? 'bg-[#7FA187] ring-4 ring-[#7FA187]/15'
                            : 'bg-[#FAF7EE]/20 group-hover:bg-[#FAF7EE]/40')
                      }
                      aria-hidden="true"
                    />
                  </span>
                  <span
                    className={
                      'mt-1.5 block truncate text-[10px] transition-colors duration-200 ' +
                      (isHighlighted
                        ? 'font-semibold text-[#FAF7EE]'
                        : isComplete
                          ? 'font-medium text-[#DED7C8]'
                          : 'font-medium text-[#FAF7EE]/35 group-hover:text-[#FAF7EE]/70')
                    }
                  >
                    {item.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <p key={step.label} className="gmms-fade-in mt-4 min-h-[2.5rem] text-xs leading-5 text-[#CFC7B7]" aria-live="polite">
        <span className="font-semibold text-[#FAF7EE]">{step.label}</span> · {step.description}
      </p>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-white/10 bg-black/10 px-3 py-2.5 transition-colors duration-200 hover:border-white/20 hover:bg-black/20">
          <p className="text-[10px] text-[#A9A191]">Next milestone</p>
          <p className="mt-0.5 truncate text-xs font-semibold text-[#F3EFE6]">PP sample approval</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-black/10 px-3 py-2.5 transition-colors duration-200 hover:border-white/20 hover:bg-black/20">
          <p className="text-[10px] text-[#A9A191]">Open follow-ups</p>
          <p className="mt-0.5 truncate text-xs font-semibold text-[#F3EFE6]">4 due this week</p>
        </div>
      </div>
    </div>
  );
}
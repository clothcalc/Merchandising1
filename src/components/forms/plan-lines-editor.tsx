'use client';

import { useState } from 'react';

export type PlanLineEditorValue = {
  section: string;
  lineName: string;
  plannedQuantity: string;
  targetEfficiencyPercent: string;
  plannedStartDate: string;
  plannedEndDate: string;
  remarks: string;
};

const SECTIONS = ['CUTTING', 'SEWING', 'FINISHING', 'PACKING'];

function blankLine(section = 'CUTTING'): PlanLineEditorValue {
  return {
    section,
    lineName: '',
    plannedQuantity: '',
    targetEfficiencyPercent: '',
    plannedStartDate: '',
    plannedEndDate: '',
    remarks: ''
  };
}

export function PlanLinesEditor({
  name = 'linesJson',
  defaultLines
}: {
  name?: string;
  defaultLines?: PlanLineEditorValue[];
}) {
  const [rows, setRows] = useState<PlanLineEditorValue[]>(() =>
    defaultLines && defaultLines.length > 0
      ? defaultLines
      : [blankLine('CUTTING'), blankLine('SEWING'), blankLine('FINISHING'), blankLine('PACKING')]
  );

  const setRow = (index: number, patch: Partial<PlanLineEditorValue>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  return (
    <div className="space-y-4">
      <input
        type="hidden"
        name={name}
        value={JSON.stringify(
          rows.filter((row) => row.lineName.trim() !== '' || row.plannedQuantity.trim() !== '')
        )}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink">Section lines</p>
        <button
          type="button"
          onClick={() => setRows((current) => [...current, blankLine()])}
          className="gmms-button-secondary gmms-button-small"
        >
          Add line
        </button>
      </div>
      {rows.map((row, index) => (
        <fieldset key={index} className="rounded-md border border-line bg-white/60 p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-faint">
            Line {index + 1}
          </legend>
          <div className="grid gap-3 md:grid-cols-4 xl:grid-cols-7">
            <div>
              <label htmlFor={'plan-line-section-' + index} className="gmms-label">Section</label>
              <select
                id={'plan-line-section-' + index}
                value={row.section}
                onChange={(event) => setRow(index, { section: event.target.value })}
                className="gmms-input"
              >
                {SECTIONS.map((section) => (
                  <option key={section} value={section}>{section.charAt(0) + section.slice(1).toLowerCase()}</option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2 xl:col-span-1">
              <label htmlFor={'plan-line-name-' + index} className="gmms-label">Line name</label>
              <input
                id={'plan-line-name-' + index}
                value={row.lineName}
                onChange={(event) => setRow(index, { lineName: event.target.value })}
                placeholder="Line 1 / Unit A"
                maxLength={120}
                className="gmms-input"
              />
            </div>
            <div>
              <label htmlFor={'plan-line-qty-' + index} className="gmms-label">Planned qty</label>
              <input
                id={'plan-line-qty-' + index}
                type="number"
                min="0"
                step="0.0001"
                value={row.plannedQuantity}
                onChange={(event) => setRow(index, { plannedQuantity: event.target.value })}
                className="gmms-input"
              />
            </div>
            <div>
              <label htmlFor={'plan-line-target-' + index} className="gmms-label">Target eff. %</label>
              <input
                id={'plan-line-target-' + index}
                type="number"
                min="0"
                max="500"
                step="0.01"
                value={row.targetEfficiencyPercent}
                onChange={(event) => setRow(index, { targetEfficiencyPercent: event.target.value })}
                className="gmms-input"
              />
            </div>
            <div>
              <label htmlFor={'plan-line-start-' + index} className="gmms-label">Start date</label>
              <input
                id={'plan-line-start-' + index}
                type="date"
                value={row.plannedStartDate}
                onChange={(event) => setRow(index, { plannedStartDate: event.target.value })}
                className="gmms-input"
              />
            </div>
            <div>
              <label htmlFor={'plan-line-end-' + index} className="gmms-label">End date</label>
              <input
                id={'plan-line-end-' + index}
                type="date"
                value={row.plannedEndDate}
                onChange={(event) => setRow(index, { plannedEndDate: event.target.value })}
                className="gmms-input"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label htmlFor={'plan-line-remarks-' + index} className="gmms-label">Line remarks</label>
              <input
                id={'plan-line-remarks-' + index}
                value={row.remarks}
                onChange={(event) => setRow(index, { remarks: event.target.value })}
                maxLength={1000}
                className="gmms-input"
              />
            </div>
            <button
              type="button"
              onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
              disabled={rows.length <= 1}
              className="gmms-button-secondary gmms-button-small disabled:opacity-50"
            >
              Remove
            </button>
          </div>
        </fieldset>
      ))}
      <p className="text-xs text-faint">
        Fill at least one line: line name and planned quantity are required for every line you keep. Blank rows are rejected by validation.
      </p>
    </div>
  );
}

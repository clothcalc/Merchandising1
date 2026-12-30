'use client';

import { Fragment, useEffect, useMemo, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import clsx from 'clsx';
import {
  Calculator,
  CheckCircle2,
  Copy,
  FileDown,
  FileSpreadsheet,
  Layers,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Trash2
} from 'lucide-react';
import {
  BASIS_OPTIONS_BY_SECTION,
  COSTING_SECTION_KEYS,
  COSTING_TEMPLATES,
  COSTING_TEMPLATE_GROUPS,
  createCostingLine,
  createCostingSheet,
  computeCostingSheet,
  currencySymbol,
  DEFAULT_COSTING_TEMPLATE_ID,
  formatCompact,
  formatFixed,
  formatMoney,
  getCostingTemplate,
  type CostingLine,
  type CostingLineBasis,
  type CostingMeta,
  type CostingSectionKey,
  type CostingSheetState,
  type CostingTemplate
} from '@/lib/merchandising/costing-sheet';

type TemplateGroup = CostingTemplate['group'];

const BASIS_LABELS: Record<CostingLineBasis, string> = {
  dozen: 'Per dozen',
  piece: 'Per piece',
  pcs: 'Per N pcs',
  percent_material_cm: '% of Material + CM',
  percent_cost_so_far: '% of cost so far',
  fob_percent: '% of FOB (commission)'
};

const PERCENT_BASES: CostingLineBasis[] = ['percent_material_cm', 'percent_cost_so_far', 'fob_percent'];

const ALL_BASES: CostingLineBasis[] = ['dozen', 'piece', 'pcs', ...PERCENT_BASES];

const SECTION_DEFAULT_BASIS: Record<CostingSectionKey, CostingLineBasis> = {
  fabric: 'dozen',
  trims: 'piece',
  process: 'piece',
  cm: 'piece',
  commercial: 'percent_material_cm'
};

const SECTION_DEFAULT_NAME: Record<CostingSectionKey, string> = {
  fabric: 'New fabric item',
  trims: 'New trim / accessory',
  process: 'New process',
  cm: 'New making charge',
  commercial: 'New commercial charge'
};

const PERCENT_DEFAULT: Record<string, number> = {
  percent_material_cm: 3.5,
  percent_cost_so_far: 10,
  fob_percent: 0
};

const cellInput =
  'h-8 rounded-md border border-line/80 bg-surface px-2 font-mono text-[12px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15 print:h-auto print:rounded-none print:border-0 print:bg-transparent print:p-0 print:text-[11px]';

function isPercentBasis(basis: CostingLineBasis): boolean {
  return PERCENT_BASES.includes(basis);
}

function NumberInput({
  value,
  onValueChange,
  className,
  onBlur,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number;
  onValueChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(() => (Number.isFinite(value) ? String(value) : ''));

  useEffect(() => {
    setDraft((previous) => {
      if (previous.trim() === '') return value === 0 ? previous : String(value);
      const parsed = Number(previous);
      return Number.isFinite(parsed) && parsed === value ? previous : String(value);
    });
  }, [value]);

  return (
    <input
      {...props}
      type="number"
      inputMode="decimal"
      value={draft}
      onChange={(event) => {
        const raw = event.target.value;
        setDraft(raw);
        if (raw.trim() === '') {
          onValueChange(0);
          return;
        }
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) onValueChange(parsed);
      }}
      onBlur={(event) => {
        const raw = event.target.value;
        const parsed = Number(raw);
        if (raw.trim() === '' || !Number.isFinite(parsed)) setDraft(String(value));
        onBlur?.(event);
      }}
      className={clsx(cellInput, className)}
    />
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{children}</span>;
}

function isStoredSheet(value: unknown): value is CostingSheetState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<CostingSheetState>;
  if (typeof candidate.templateId !== 'string' || !candidate.meta || typeof candidate.meta !== 'object') return false;
  if (!Array.isArray(candidate.sections)) return false;
  const keys = new Set(candidate.sections.map((section) => section?.key));
  return (
    COSTING_SECTION_KEYS.every((key) => keys.has(key)) &&
    candidate.sections.length === COSTING_SECTION_KEYS.length &&
    candidate.sections.every(
      (section) =>
        Boolean(section) &&
        typeof section.title === 'string' &&
        Array.isArray(section.lines) &&
        section.lines.every(
          (line) =>
            Boolean(line) &&
            typeof line.id === 'string' &&
            typeof line.name === 'string' &&
            typeof line.consumption === 'number' &&
            typeof line.unitPrice === 'number'
        )
    )
  );
}

function normalizeStoredSheet(value: CostingSheetState): CostingSheetState {
  const template = getCostingTemplate(value.templateId);
  const base = createCostingSheet(template.id);
  const meta: CostingMeta = { ...base.meta, ...value.meta };
  const sections = base.sections.map((fallback) => {
    const saved = value.sections.find((section) => section.key === fallback.key);
    if (!saved) return fallback;
    return {
      key: fallback.key,
      title: saved.title || fallback.title,
      lines: saved.lines.map((line, index) => ({
        id: line.id || fallback.key + '-line-' + index,
        name: line.name || 'Cost item',
        basis: ALL_BASES.includes(line.basis) ? line.basis : 'piece',
        consumption: Number.isFinite(line.consumption) ? Math.max(0, line.consumption) : 0,
        perPieces: Number.isFinite(line.perPieces) && line.perPieces > 0 ? line.perPieces : 1,
        wastagePct: Number.isFinite(line.wastagePct) ? Math.max(0, line.wastagePct) : 0,
        unitPrice: Number.isFinite(line.unitPrice) ? Math.max(0, line.unitPrice) : 0,
        unitLabel: line.unitLabel || 'pc'
      }))
    };
  });
  return { templateId: template.id, meta, sections };
}

export function FobCostingSheet({ workspaceId }: { workspaceId: string }) {
  const storageKey = 'gmms-fob-costing-sheet:v2:' + workspaceId;
  const [sheet, setSheet] = useState<CostingSheetState>(() => createCostingSheet(DEFAULT_COSTING_TEMPLATE_ID));
  const [group, setGroup] = useState<TemplateGroup>('Woven');
  const [loaded, setLoaded] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState('');
  const [copyLabel, setCopyLabel] = useState('Copy summary');

  const computation = useMemo(() => computeCostingSheet(sheet), [sheet]);
  const currency = computation.currency;
  const activeTemplate = getCostingTemplate(sheet.templateId);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isStoredSheet(parsed)) {
          const normalized = normalizeStoredSheet(parsed);
          setSheet(normalized);
          setGroup(getCostingTemplate(normalized.templateId).group);
        }
      }
    } catch {
      // Ignore unreadable local storage and keep the default template.
    }
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(sheet));
    } catch {
      // Storage can be unavailable (private mode); editing still works in memory.
    }
  }, [loaded, storageKey, sheet]);

  const templatesInGroup = COSTING_TEMPLATES.filter((template) => template.group === group);

  function loadTemplate(templateId: string) {
    const next = createCostingSheet(templateId);
    setSheet(next);
    setGroup(getCostingTemplate(templateId).group);
    setExportError('');
  }

  function updateMeta<K extends keyof CostingMeta>(key: K, value: CostingMeta[K]) {
    setSheet((previous) => ({ ...previous, meta: { ...previous.meta, [key]: value } }));
  }

  function updateLine(sectionKey: CostingSectionKey, lineId: string, patch: Partial<CostingLine>) {
    setSheet((previous) => ({
      ...previous,
      sections: previous.sections.map((section) =>
        section.key !== sectionKey
          ? section
          : {
              ...section,
              lines: section.lines.map((line) => (line.id === lineId ? { ...line, ...patch } : line))
            }
      )
    }));
  }

  function changeLineBasis(sectionKey: CostingSectionKey, line: CostingLine, nextBasis: CostingLineBasis) {
    if (nextBasis === line.basis) return;
    const nextIsPercent = isPercentBasis(nextBasis);
    const previousIsPercent = isPercentBasis(line.basis);
    if (nextIsPercent) {
      updateLine(sectionKey, line.id, {
        basis: nextBasis,
        consumption: PERCENT_DEFAULT[nextBasis] ?? 0,
        wastagePct: 0,
        unitPrice: 0,
        perPieces: 1,
        unitLabel: '%'
      });
      return;
    }
    if (previousIsPercent) {
      updateLine(sectionKey, line.id, {
        basis: nextBasis,
        consumption: 1,
        wastagePct: 0,
        unitPrice: 0,
        perPieces: 1,
        unitLabel: 'pc'
      });
      return;
    }
    updateLine(sectionKey, line.id, { basis: nextBasis, perPieces: Math.max(1, line.perPieces || 1) });
  }

  function addLine(sectionKey: CostingSectionKey) {
    const fresh = createCostingLine(SECTION_DEFAULT_BASIS[sectionKey], sectionKey);
    const line: CostingLine = { ...fresh, name: SECTION_DEFAULT_NAME[sectionKey] };
    setSheet((previous) => ({
      ...previous,
      sections: previous.sections.map((section) =>
        section.key === sectionKey ? { ...section, lines: [...section.lines, line] } : section
      )
    }));
  }

  function removeLine(sectionKey: CostingSectionKey, lineId: string) {
    setSheet((previous) => ({
      ...previous,
      sections: previous.sections.map((section) =>
        section.key === sectionKey
          ? { ...section, lines: section.lines.filter((line) => line.id !== lineId) }
          : section
      )
    }));
  }

  async function exportSheet(format: 'xlsx' | 'pdf') {
    setExporting(format);
    setExportError('');
    try {
      const response = await fetch('/api/workspaces/' + workspaceId + '/fob-costing/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, sheet })
      });
      if (!response.ok) {
        const message = (await response.text()).trim();
        throw new Error(message || 'Export failed.');
      }
      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? 'fob-costing.' + format;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  }

  async function copySummary() {
    const lines: string[] = [
      'FOB COSTING SHEET - ' + (sheet.meta.styleName.trim() || 'Untitled style'),
      [
        sheet.meta.styleNo.trim() ? 'Style no: ' + sheet.meta.styleNo.trim() : '',
        sheet.meta.buyerName.trim() ? 'Buyer: ' + sheet.meta.buyerName.trim() : '',
        'Order qty: ' + formatCompact(sheet.meta.orderQty) + ' pcs',
        'Currency: ' + currency,
        sheet.meta.date.trim() ? 'Date: ' + sheet.meta.date.trim() : ''
      ]
        .filter(Boolean)
        .join(' | '),
      ''
    ];
    for (const section of computation.sections) {
      lines.push(section.title);
      for (const line of section.lines) {
        lines.push(
          '- ' +
            line.name +
            ' | ' +
            line.consumptionText +
            ' | ' +
            line.wastageText +
            ' | ' +
            line.unitPriceText +
            ' | ' +
            formatMoney(line.costDozen, currency) +
            ' / dzn | ' +
            formatMoney(line.costPc, currency, 3) +
            ' / pc'
        );
      }
      lines.push('  Sub-total: ' + formatMoney(section.subtotalDozen, currency) + ' / dzn');
    }
    lines.push('');
    lines.push(
      'TOTAL FOB PRICE: ' +
        formatMoney(computation.totalFobDozen, currency) +
        ' / dozen  |  ' +
        formatMoney(computation.totalFobPc, currency, 3) +
        ' / piece'
    );
    if (computation.orderQty > 0) {
      lines.push('Order value: ' + formatMoney(computation.totalOrderValue, currency) + ' for ' + formatCompact(computation.orderQty) + ' pcs');
    }
    if (sheet.meta.notes.trim()) lines.push('Notes: ' + sheet.meta.notes.trim());
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopyLabel('Copied');
      window.setTimeout(() => setCopyLabel('Copy summary'), 1800);
    } catch {
      setCopyLabel('Copy failed');
      window.setTimeout(() => setCopyLabel('Copy summary'), 1800);
    }
  }

  const commercialShare =
    computation.totalFobDozen > 0 ? (computation.commercialDozen / computation.totalFobDozen) * 100 : 0;

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Merchandising toolkit</p>
          <h1 className="mt-2 font-display text-[2.35rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
            FOB costing sheet
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            Category-wise costing templates for knit, woven and bag programs. Adjust consumption, wastage, rates and
            margins; every subtotal and the FOB per dozen / per piece recalculate live, then export as Excel or PDF.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            <span className="gmms-chip">
              <Layers className="h-3.5 w-3.5 text-accent" strokeWidth={1.8} />
              {COSTING_TEMPLATES.length} category templates
            </span>
            <span className="gmms-chip">
              <Calculator className="h-3.5 w-3.5 text-green" strokeWidth={1.8} />
              Live calculations
            </span>
            <span className="gmms-chip">
              <CheckCircle2 className="h-3.5 w-3.5 text-green" strokeWidth={1.8} />
              Excel &amp; PDF export
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => exportSheet('xlsx')}
            disabled={exporting !== null}
            className="gmms-button gmms-button-small disabled:cursor-wait disabled:opacity-70"
          >
            {exporting === 'xlsx' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.8} />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.8} />
            )}
            {exporting === 'xlsx' ? 'Preparing…' : 'Export Excel'}
          </button>
          <button
            type="button"
            onClick={() => exportSheet('pdf')}
            disabled={exporting !== null}
            className="gmms-button-secondary gmms-button-small disabled:cursor-wait disabled:opacity-70"
          >
            {exporting === 'pdf' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.8} />
            ) : (
              <FileDown className="h-3.5 w-3.5" strokeWidth={1.8} />
            )}
            {exporting === 'pdf' ? 'Preparing…' : 'Export PDF'}
          </button>
          <button type="button" onClick={copySummary} className="gmms-button-secondary gmms-button-small">
            <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
            {copyLabel}
          </button>
          <button type="button" onClick={() => window.print()} className="gmms-button-secondary gmms-button-small">
            <Printer className="h-3.5 w-3.5" strokeWidth={1.8} />
            Print
          </button>
          <button
            type="button"
            onClick={() => loadTemplate(sheet.templateId)}
            className="gmms-button-secondary gmms-button-small"
            title="Reload the selected template defaults"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
            Reset
          </button>
        </div>
      </header>

      {exportError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red/25 bg-redSoft/70 px-4 py-3 text-sm text-red print:hidden"
        >
          <span>Export failed: {exportError}</span>
          <button type="button" onClick={() => setExportError('')} className="text-xs font-semibold underline underline-offset-4">
            Dismiss
          </button>
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 print:hidden" aria-label="Costing summary">
        <div className="gmms-card p-4 sm:p-5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">Material + CM</p>
          <p className="mt-2 font-display text-[1.7rem] font-semibold tracking-tight text-ink">
            {formatMoney(computation.materialCmDozen, currency)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted">
            per dozen · {formatMoney(computation.materialCmPc, currency, 3)} / pc
          </p>
        </div>
        <div className="gmms-card p-4 sm:p-5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
            Commercial, testing &amp; margin
          </p>
          <p className="mt-2 font-display text-[1.7rem] font-semibold tracking-tight text-ink">
            {formatMoney(computation.commercialDozen, currency)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted">
            per dozen · {formatFixed(commercialShare, 1)}% of FOB
          </p>
        </div>
        <div className="gmms-card border-accent/30 bg-ink p-4 text-surface sm:p-5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-surface/60">Total FOB / dozen</p>
          <p className="mt-2 font-display text-[1.9rem] font-semibold tracking-tight text-surface">
            {formatMoney(computation.totalFobDozen, currency)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-surface/70">
            {formatMoney(computation.totalFobPc, currency, 3)} / piece
          </p>
        </div>
        <div className="gmms-card p-4 sm:p-5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">Order value</p>
          <p className="mt-2 font-display text-[1.7rem] font-semibold tracking-tight text-ink">
            {formatMoney(computation.totalOrderValue, currency)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted">
            {formatCompact(computation.orderQty)} pcs at {formatMoney(computation.totalFobPc, currency, 3)} / pc
          </p>
        </div>
      </section>

      <section className="gmms-card p-4 sm:p-5 print:hidden" aria-label="Costing templates">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
              Category templates
            </p>
            <h2 className="mt-1 font-display text-xl tracking-tight text-ink">Choose a costing template</h2>
            <p className="mt-1 text-xs leading-5 text-muted">
              Pick a garment or bag category to load its standard cost structure, then fine-tune the lines.
            </p>
          </div>
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-surface2 p-1">
            {COSTING_TEMPLATE_GROUPS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setGroup(item)}
                className={clsx(
                  'rounded-md px-3 py-1.5 text-[11px] font-semibold transition',
                  group === item ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                )}
                aria-pressed={group === item}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {templatesInGroup.map((template) => {
            const active = sheet.templateId === template.id;
            const lineCount = template.sections.reduce((sum, section) => sum + section.lines.length, 0);
            return (
              <button
                key={template.id}
                type="button"
                onClick={() => loadTemplate(template.id)}
                className={clsx(
                  'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold leading-5 transition',
                  active
                    ? 'border-ink bg-ink text-surface shadow-[0_8px_20px_-16px_rgba(24,28,25,0.8)]'
                    : 'border-line bg-surface text-ink2 hover:border-accent/40 hover:text-accent'
                )}
                aria-pressed={active}
              >
                <span>{template.name}</span>
                <span className={clsx('font-mono text-[10px]', active ? 'text-surface/60' : 'text-faint')}>
                  {lineCount}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-start gap-2 rounded-lg border border-line bg-surface2/50 px-3 py-2.5">
          <span className="gmms-chip">{activeTemplate.group}</span>
          <p className="min-w-0 flex-1 text-xs leading-5 text-muted">
            <strong className="font-semibold text-ink">{activeTemplate.name}.</strong> {activeTemplate.description}
          </p>
        </div>
      </section>

      <div className="space-y-6">
        <section className="gmms-card p-5 sm:p-6 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">Sheet details</p>
                <h2 className="mt-1 font-display text-xl tracking-tight text-ink">Style &amp; order information</h2>
              </div>
              <span className="gmms-chip">Auto-saved in this browser</span>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block sm:col-span-2">
                <FieldLabel>Style name</FieldLabel>
                <input
                  type="text"
                  value={sheet.meta.styleName}
                  onChange={(event) => updateMeta('styleName', event.target.value)}
                  placeholder="e.g. Men's long-sleeve woven shirt"
                  className="gmms-input mt-1.5"
                />
              </label>
              <label className="block">
                <FieldLabel>Style no.</FieldLabel>
                <input
                  type="text"
                  value={sheet.meta.styleNo}
                  onChange={(event) => updateMeta('styleNo', event.target.value)}
                  placeholder="e.g. GMMS-2601"
                  className="gmms-input mt-1.5 font-mono text-[13px]"
                />
              </label>
              <label className="block">
                <FieldLabel>Buyer</FieldLabel>
                <input
                  type="text"
                  value={sheet.meta.buyerName}
                  onChange={(event) => updateMeta('buyerName', event.target.value)}
                  placeholder="Buyer / brand"
                  className="gmms-input mt-1.5"
                />
              </label>
              <label className="block">
                <FieldLabel>Merchandiser</FieldLabel>
                <input
                  type="text"
                  value={sheet.meta.merchandiser}
                  onChange={(event) => updateMeta('merchandiser', event.target.value)}
                  placeholder="Owner of this costing"
                  className="gmms-input mt-1.5"
                />
              </label>
              <label className="block">
                <FieldLabel>Order quantity</FieldLabel>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={sheet.meta.orderQty === 0 ? '' : sheet.meta.orderQty}
                  onChange={(event) => {
                    const parsed = Number(event.target.value);
                    updateMeta('orderQty', Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0);
                  }}
                  placeholder="0"
                  className="gmms-input mt-1.5 font-mono text-[13px]"
                />
              </label>
              <label className="block">
                <FieldLabel>Currency</FieldLabel>
                <select
                  value={sheet.meta.currency}
                  onChange={(event) => updateMeta('currency', event.target.value)}
                  className="gmms-input mt-1.5"
                >
                  {['USD', 'EUR', 'GBP', 'INR', 'BDT', 'AUD', 'CAD'].map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <FieldLabel>Costing date</FieldLabel>
                <input
                  type="date"
                  value={sheet.meta.date}
                  onChange={(event) => updateMeta('date', event.target.value)}
                  className="gmms-input mt-1.5 font-mono text-[13px]"
                />
              </label>
              <label className="block sm:col-span-2 lg:col-span-4">
                <FieldLabel>Notes</FieldLabel>
                <textarea
                  rows={2}
                  value={sheet.meta.notes}
                  onChange={(event) => updateMeta('notes', event.target.value)}
                  placeholder="Order remarks, fabric quality, testing requirement or terms to print on the sheet"
                  className="gmms-input mt-1.5 min-h-[64px] resize-y py-2"
                />
              </label>
            </div>
          </section>

          <section className="gmms-card print-sheet overflow-hidden" aria-label="FOB costing sheet">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line bg-surface2/70 px-5 py-5 sm:px-7">
              <div className="min-w-0">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
                  FOB Costing Sheet
                </p>
                <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-ink">
                  {sheet.meta.styleName.trim() || 'Untitled style'}
                </h2>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  <span>Template: {activeTemplate.name}</span>
                  {sheet.meta.styleNo.trim() ? <span>Style no: {sheet.meta.styleNo.trim()}</span> : null}
                  {sheet.meta.buyerName.trim() ? <span>Buyer: {sheet.meta.buyerName.trim()}</span> : null}
                  <span>
                    Qty: {formatCompact(computation.orderQty)} pcs
                  </span>
                  <span>Currency: {currency}</span>
                  {sheet.meta.date.trim() ? <span>Date: {sheet.meta.date.trim()}</span> : null}
                  {sheet.meta.merchandiser.trim() ? <span>Merchandiser: {sheet.meta.merchandiser.trim()}</span> : null}
                </div>
                {sheet.meta.notes.trim() ? (
                  <p className="mt-2 max-w-2xl text-xs leading-5 text-muted">Notes: {sheet.meta.notes.trim()}</p>
                ) : null}
              </div>
              <div className="shrink-0 sm:text-right">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
                  Total FOB / dozen
                </p>
                <p className="mt-1 font-mono text-[1.8rem] font-semibold leading-none tracking-tight text-accent">
                  {formatMoney(computation.totalFobDozen, currency)}
                </p>
                <p className="mt-1.5 font-mono text-xs text-muted">
                  {formatMoney(computation.totalFobPc, currency, 3)} per piece
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[940px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface text-[10px] uppercase tracking-[0.1em] text-muted">
                    <th className="px-3 py-2.5 font-semibold">Cost Component</th>
                    <th className="px-3 py-2.5 font-semibold">Consumption or Basis</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Wastage %</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Unit Price</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Cost per Dozen</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Cost per Piece</th>
                    <th className="w-[52px] px-2 py-2.5 print:hidden">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {computation.sections.map((section) => (
                    <Fragment key={section.key}>
                      <tr className="border-y border-line bg-surface2/80">
                        <td colSpan={6} className="px-3 py-2">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                            <span className="font-display text-[15px] font-semibold tracking-tight text-ink">
                              {section.title}
                            </span>
                            <span className="font-mono text-[10px] text-faint">
                              {section.lines.length} line{section.lines.length === 1 ? '' : 's'}
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right print:hidden">
                          <button
                            type="button"
                            onClick={() => addLine(section.key)}
                            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-semibold text-ink2 transition hover:border-accent/40 hover:text-accent"
                            title={'Add item to ' + section.title}
                          >
                            <Plus className="h-3 w-3" strokeWidth={2} />
                            Add
                          </button>
                        </td>
                      </tr>

                      {section.lines.length === 0 ? (
                        <tr className="border-b border-line/70">
                          <td colSpan={7} className="px-3 py-3 text-center text-xs text-faint">
                            No line items yet — use Add to insert a cost line.
                          </td>
                        </tr>
                      ) : null}

                      {section.lines.map((line) => {
                        const percent = isPercentBasis(line.basis);
                        const basisOptions = BASIS_OPTIONS_BY_SECTION[section.key];
                        return (
                          <tr
                            key={line.id}
                            className="border-b border-line/70 align-top transition hover:bg-surface2/25 print:break-inside-avoid"
                          >
                            <td className="px-2.5 py-2.5">
                              <input
                                type="text"
                                value={line.name}
                                onChange={(event) => updateLine(section.key, line.id, { name: event.target.value })}
                                aria-label="Cost component name"
                                className={clsx(cellInput, 'w-full min-w-[150px] font-sans font-semibold')}
                              />
                              <p className="mt-1 px-1 text-[10px] text-faint">
                                {formatMoney(line.costDozen, currency)} / dzn · {formatMoney(line.costPc, currency, 3)} / pc
                              </p>
                            </td>

                            <td className="px-2.5 py-2.5">
                              <div className="space-y-1.5">
                                {percent ? (
                                  <div className="flex items-center gap-1.5">
                                    <NumberInput
                                      value={line.consumption}
                                      onValueChange={(value) => updateLine(section.key, line.id, { consumption: value })}
                                      min={0}
                                      step={0.1}
                                      aria-label={line.name + ' percentage'}
                                      className="w-[72px]"
                                    />
                                    <span className="text-xs font-semibold text-muted">%</span>
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <NumberInput
                                      value={line.consumption}
                                      onValueChange={(value) => updateLine(section.key, line.id, { consumption: value })}
                                      min={0}
                                      step={0.01}
                                      aria-label={line.name + ' consumption'}
                                      className="w-[68px]"
                                    />
                                    <input
                                      type="text"
                                      value={line.unitLabel}
                                      onChange={(event) =>
                                        updateLine(section.key, line.id, { unitLabel: event.target.value.slice(0, 12) })
                                      }
                                      aria-label={line.name + ' unit'}
                                      className={clsx(cellInput, 'w-[44px] text-center')}
                                    />
                                    {line.basis === 'pcs' ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] text-faint">
                                        per
                                        <NumberInput
                                          value={line.perPieces}
                                          onValueChange={(value) =>
                                            updateLine(section.key, line.id, { perPieces: Math.max(1, value) })
                                          }
                                          min={1}
                                          step={1}
                                          aria-label={line.name + ' pieces per pack'}
                                          className="w-[48px]"
                                        />
                                        pcs
                                      </span>
                                    ) : null}
                                  </div>
                                )}
                                <select
                                  value={line.basis}
                                  onChange={(event) =>
                                    changeLineBasis(section.key, line, event.target.value as CostingLineBasis)
                                  }
                                  aria-label={line.name + ' calculation basis'}
                                  className="h-7 w-full rounded-md border border-line/80 bg-surface px-1.5 text-[11px] text-muted outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15 print:h-auto print:appearance-none print:border-0 print:bg-transparent print:p-0"
                                >
                                  {basisOptions.map((basis) => (
                                    <option key={basis} value={basis}>
                                      {BASIS_LABELS[basis]}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </td>

                            <td className="px-2.5 py-2.5">
                              {percent ? (
                                <span className="block pt-1.5 text-center text-xs text-faint">—</span>
                              ) : (
                                <div className="flex items-center justify-end gap-1">
                                  <NumberInput
                                    value={line.wastagePct}
                                    onValueChange={(value) => updateLine(section.key, line.id, { wastagePct: value })}
                                    min={0}
                                    max={100}
                                    step={1}
                                    aria-label={line.name + ' wastage percentage'}
                                    className="w-[56px] text-right"
                                  />
                                  <span className="text-[11px] text-faint">%</span>
                                </div>
                              )}
                            </td>

                            <td className="px-2.5 py-2.5">
                              {percent ? (
                                <span className="block pt-1.5 text-center text-xs text-faint">—</span>
                              ) : (
                                <div className="flex items-center justify-end gap-1">
                                  <span className="shrink-0 text-xs text-faint">{currencySymbol(currency)}</span>
                                  <NumberInput
                                    value={line.unitPrice}
                                    onValueChange={(value) => updateLine(section.key, line.id, { unitPrice: value })}
                                    min={0}
                                    step={line.unitPrice > 0 && line.unitPrice < 0.01 ? 0.0001 : 0.01}
                                    aria-label={line.name + ' unit price'}
                                    className="w-[86px] text-right"
                                  />
                                </div>
                              )}
                            </td>

                            <td className="px-3 py-3 text-right font-mono text-[12px] font-semibold tabular-nums text-ink">
                              {formatMoney(line.costDozen, currency)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-[12px] font-medium tabular-nums text-ink2">
                              {formatMoney(line.costPc, currency, 3)}
                            </td>
                            <td className="px-2 py-2 text-right print:hidden">
                              <button
                                type="button"
                                onClick={() => removeLine(section.key, line.id)}
                                aria-label={'Remove ' + line.name}
                                title="Remove line"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-faint transition hover:bg-redSoft hover:text-red"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}

                      <tr className="border-b border-line bg-surface2/35">
                        <td
                          colSpan={4}
                          className="px-3 py-1.5 text-right text-[10px] font-semibold uppercase tracking-[0.12em] text-muted"
                        >
                          Sub-total · {section.title.replace(/^[A-E]\.\s*/, '')}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums text-ink">
                          {formatMoney(section.subtotalDozen, currency)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums text-ink">
                          {formatMoney(section.subtotalPc, currency, 3)}
                        </td>
                        <td className="print:hidden" />
                      </tr>
                    </Fragment>
                  ))}

                  <tr className="border-t-2 border-ink/80 bg-accent/[0.06]">
                    <td
                      colSpan={4}
                      className="px-3 py-4 text-right font-display text-[16px] font-bold uppercase tracking-[0.04em] text-ink"
                    >
                      Total FOB Price
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-[15px] font-semibold tabular-nums text-accent">
                      {formatMoney(computation.totalFobDozen, currency)}
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-[15px] font-semibold tabular-nums text-accent">
                      {formatMoney(computation.totalFobPc, currency, 3)}
                    </td>
                    <td className="print:hidden" />
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface2/50 px-5 py-3 text-xs text-muted sm:px-7">
              <span>
                Order value:{' '}
                <strong className="font-mono font-semibold text-ink">
                  {formatMoney(computation.totalOrderValue, currency)}
                </strong>{' '}
                for {formatCompact(computation.orderQty)} pcs
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
                {activeTemplate.name} · Rates in {currency}
              </span>
            </div>
          </section>
        </div>
    </div>
  );
}

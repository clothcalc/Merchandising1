'use client';

import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Calculator, CheckCircle2, Copy, Printer, RotateCcw, Search, Star } from 'lucide-react';
import {
  CALCULATORS,
  CALCULATOR_CATEGORIES,
  calculatorById,
  defaultValues,
  resolveUnit,
  type CalculatorDefinition,
  type CalculatorMetric,
  type ToolValue
} from '@/lib/merchandising/formulas';
import { AqlReferenceChart } from './aql-reference-chart';

function formatMetric(metric: CalculatorMetric, currencyCode: string): string {
  if (typeof metric.value === 'string') return metric.value;
  if (!Number.isFinite(metric.value)) return '—';
  const abs = Math.abs(metric.value);
  const digits = abs >= 100 ? 2 : abs >= 1 ? 3 : 5;
  const formatted = metric.value.toLocaleString('en-US', { maximumFractionDigits: digits });
  const unit = resolveUnit(metric.unit, currencyCode);
  return unit ? formatted + ' ' + unit : formatted;
}

function metricTone(tone: CalculatorMetric['tone']): string {
  switch (tone) {
    case 'accent':
      return 'border-accent/30 bg-accent/[0.055]';
    case 'good':
      return 'border-green/25 bg-greenSoft/60';
    case 'bad':
      return 'border-red/25 bg-redSoft/60';
    case 'warn':
      return 'border-amber/25 bg-amberSoft/60';
    default:
      return 'border-line bg-surface2/60';
  }
}

function valueTone(tone: CalculatorMetric['tone']): string {
  switch (tone) {
    case 'good':
      return 'text-green';
    case 'bad':
      return 'text-red';
    case 'warn':
      return 'text-[#6E4E14]';
    default:
      return 'text-ink';
  }
}

export function MerchandisingToolkit({ workspaceId, currency }: { workspaceId: string; currency: string }) {
  const storageKey = 'gmms-merchandising-toolkit:' + workspaceId;
  const [activeId, setActiveId] = useState(CALCULATORS[0].id);
  const [query, setQuery] = useState('');
  const [overrides, setOverrides] = useState<Record<string, Record<string, ToolValue>>>({});
  const [favourites, setFavourites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [copyLabel, setCopyLabel] = useState('Copy summary');

  const active = calculatorById(activeId);
  const values = useMemo(
    () => ({ ...defaultValues(active), ...(overrides[active.id] ?? {}) }),
    [active, overrides]
  );
  const outcome = useMemo(() => active.compute(values), [active, values]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { favourites?: unknown; recent?: unknown };
        const known = new Set(CALCULATORS.map((calculator) => calculator.id));
        if (Array.isArray(parsed.favourites)) {
          setFavourites(parsed.favourites.filter((id): id is string => typeof id === 'string' && known.has(id)));
        }
        if (Array.isArray(parsed.recent)) {
          setRecent(parsed.recent.filter((id): id is string => typeof id === 'string' && known.has(id)).slice(0, 6));
        }
      }
    } catch {
      // Ignore unreadable local storage and start fresh.
    }
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ favourites, recent }));
    } catch {
      // Storage can be unavailable (private mode); favourites are optional.
    }
  }, [loaded, storageKey, favourites, recent]);

  useEffect(() => {
    setRecent((previous) => [activeId, ...previous.filter((id) => id !== activeId)].slice(0, 6));
  }, [activeId]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return CALCULATORS;
    return CALCULATORS.filter((calculator) =>
      [calculator.title, calculator.description, calculator.category, calculator.id]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    );
  }, [query]);

  const grouped = CALCULATOR_CATEGORIES.map((category) => ({
    category,
    items: filtered.filter((calculator) => calculator.category === category)
  })).filter((group) => group.items.length > 0);

  const favouriteItems = favourites
    .map((id) => CALCULATORS.find((calculator) => calculator.id === id))
    .filter((calculator): calculator is CalculatorDefinition => Boolean(calculator))
    .filter((calculator) => filtered.includes(calculator));
  const recentItems = recent
    .map((id) => CALCULATORS.find((calculator) => calculator.id === id))
    .filter((calculator): calculator is CalculatorDefinition => Boolean(calculator))
    .filter((calculator) => filtered.includes(calculator));

  function updateValue(key: string, value: ToolValue) {
    setOverrides((previous) => ({
      ...previous,
      [active.id]: { ...(previous[active.id] ?? {}), [key]: value }
    }));
  }

  function resetActive() {
    setOverrides((previous) => {
      const next = { ...previous };
      delete next[active.id];
      return next;
    });
  }

  function toggleFavourite() {
    setFavourites((previous) =>
      previous.includes(active.id) ? previous.filter((id) => id !== active.id) : [...previous, active.id]
    );
  }

  async function copySummary() {
    const lines: string[] = [active.title, active.category, ''];
    lines.push('Inputs:');
    for (const field of active.fields) {
      lines.push('- ' + field.label + ': ' + String(values[field.key] ?? '') + (field.unit ? ' ' + (resolveUnit(field.unit, currency) ?? '') : ''));
    }
    lines.push('', 'Results:');
    for (const metric of outcome.metrics) lines.push('- ' + metric.label + ': ' + formatMetric(metric, currency));
    if (outcome.verdict) lines.push('Verdict: ' + outcome.verdict.label);
    if (outcome.note) lines.push('Note: ' + outcome.note);
    lines.push('', 'Formula:');
    for (const line of active.formula) lines.push('- ' + line);
    lines.push('', 'Reference: ' + active.reference);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopyLabel('Copied');
      window.setTimeout(() => setCopyLabel('Copy summary'), 1800);
    } catch {
      setCopyLabel('Copy failed');
      window.setTimeout(() => setCopyLabel('Copy summary'), 1800);
    }
  }

  const isFavourite = favourites.includes(active.id);

  function renderToolButton(item: CalculatorDefinition) {
    return (
      <li key={item.id}>
        <button
          type="button"
          onClick={() => setActiveId(item.id)}
          className={clsx(
            'w-full rounded-md px-2.5 py-2 text-left text-[13px] font-medium leading-5 transition',
            item.id === active.id
              ? 'bg-ink text-surface shadow-[0_8px_20px_-16px_rgba(24,28,25,0.8)]'
              : 'text-ink2 hover:bg-surface2 hover:text-ink'
          )}
        >
          {item.title}
        </button>
      </li>
    );
  }

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Merchandising toolkit</p>
          <h1 className="mt-2 font-display text-[2.35rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
            Merchandising calculators
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            Daily merchandising, costing, IE and quality formulas with live results and the formula reference shown
            beside every answer. Calculations run in your browser — no data is stored or sent.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          <span className="gmms-chip">
            <Calculator className="h-3.5 w-3.5 text-accent" strokeWidth={1.8} />
            {CALCULATORS.length} tools
          </span>
          <span className="gmms-chip">
            <CheckCircle2 className="h-3.5 w-3.5 text-green" strokeWidth={1.8} />
            Worked examples verified by tests
          </span>
        </div>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[310px_minmax(0,1fr)]">
        <aside className="gmms-card p-4 print:hidden xl:sticky xl:top-6">
          <label className="relative block">
            <span className="sr-only">Search calculators</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" strokeWidth={1.8} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search calculators…"
              className="gmms-input pl-9"
            />
          </label>

          <div className="gmms-side-nav mt-4 max-h-[calc(100vh-13rem)] space-y-4 overflow-y-auto pr-1">
            {favouriteItems.length > 0 ? (
              <section>
                <p className="px-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
                  Favourites
                </p>
                <ul className="mt-2 space-y-1">{favouriteItems.map(renderToolButton)}</ul>
              </section>
            ) : null}
            {recentItems.length > 0 ? (
              <section>
                <p className="px-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
                  Recent
                </p>
                <ul className="mt-2 space-y-1">{recentItems.map(renderToolButton)}</ul>
              </section>
            ) : null}
            {grouped.length === 0 ? (
              <p className="px-1 py-6 text-sm text-muted">No calculators match “{query}”.</p>
            ) : (
              grouped.map((group) => (
                <section key={group.category}>
                  <p className="px-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
                    {group.category}
                  </p>
                  <ul className="mt-2 space-y-1">{group.items.map(renderToolButton)}</ul>
                </section>
              ))
            )}
          </div>
        </aside>

        <div className="min-w-0 space-y-6">
          <section className="gmms-card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
                  {active.category}
                </p>
                <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-ink">{active.title}</h2>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">{active.description}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={toggleFavourite}
                  className={clsx(
                    'gmms-button-secondary gmms-button-small shrink-0',
                    isFavourite && 'border-accent/40 text-accent'
                  )}
                  aria-pressed={isFavourite}
                >
                  <Star className="h-3.5 w-3.5" strokeWidth={1.8} fill={isFavourite ? 'currentColor' : 'none'} />
                  {isFavourite ? 'Favourited' : 'Favourite'}
                </button>
                <button
                  type="button"
                  onClick={copySummary}
                  className="gmms-button-secondary gmms-button-small shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
                  {copyLabel}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="gmms-button-secondary gmms-button-small shrink-0"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.8} />
                  Print
                </button>
                <button
                  type="button"
                  onClick={resetActive}
                  className="gmms-button-secondary gmms-button-small shrink-0"
                  title="Restore default inputs"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
                  Reset
                </button>
              </div>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {active.fields.map((field) => {
                const current = values[field.key];
                return (
                  <label key={field.key} className="block">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                        {field.label}
                      </span>
                      {field.unit ? (
                        <span className="shrink-0 font-mono text-[10px] text-faint">{resolveUnit(field.unit, currency)}</span>
                      ) : null}
                    </span>
                    {field.options ? (
                      <select
                        value={String(current ?? field.defaultValue)}
                        onChange={(event) => updateValue(field.key, event.target.value)}
                        className="gmms-input mt-1.5"
                      >
                        {field.options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    ) : field.inputType === 'date' ? (
                      <input
                        type="date"
                        value={String(current ?? '')}
                        onChange={(event) => updateValue(field.key, event.target.value)}
                        className="gmms-input mt-1.5 font-mono text-[13px]"
                      />
                    ) : (
                      <input
                        type="number"
                        inputMode="decimal"
                        value={String(current ?? '')}
                        min={field.min}
                        max={field.max}
                        step={field.step ?? 'any'}
                        onChange={(event) => updateValue(field.key, event.target.value)}
                        className="gmms-input mt-1.5 font-mono text-[13px]"
                      />
                    )}
                    {field.hint ? (
                      <span className="mt-1 block text-[11px] leading-4 text-faint">{field.hint}</span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </section>

          <section className="gmms-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">Results</p>
                <h2 className="mt-1 font-display text-xl tracking-tight text-ink">Live calculation</h2>
              </div>
              {outcome.verdict ? (
                <span
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-[0.08em]',
                    outcome.verdict.tone === 'good'
                      ? 'border-green/25 bg-greenSoft text-green'
                      : outcome.verdict.tone === 'warn'
                        ? 'border-amber/30 bg-amberSoft text-[#6E4E14]'
                        : 'border-red/25 bg-redSoft text-red'
                  )}
                >
                  {outcome.verdict.label}
                </span>
              ) : null}
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {outcome.metrics.map((metric, index) => (
                <div key={metric.label + '-' + index} className={clsx('rounded-lg border px-4 py-3', metricTone(metric.tone))}>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{metric.label}</p>
                  <p
                    className={clsx(
                      'mt-1.5 font-display text-xl font-semibold leading-tight tracking-[-0.01em] break-words',
                      metric.tone === 'accent' ? 'text-ink' : valueTone(metric.tone)
                    )}
                  >
                    {formatMetric(metric, currency)}
                  </p>
                </div>
              ))}
            </div>

            {outcome.note ? (
              <p className="mt-4 rounded-md border border-line bg-surface2/70 px-3.5 py-2.5 text-xs leading-5 text-muted">
                {outcome.note}
              </p>
            ) : null}
          </section>

          {active.id === 'aql-sampling' ? <AqlReferenceChart values={values} /> : null}

          <section className="gmms-card p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-surface2 text-accent">
                <Calculator className="h-3.5 w-3.5" strokeWidth={1.8} />
              </span>
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
                  Formula &amp; reference
                </p>
                <h2 className="font-display text-xl tracking-tight text-ink">How this is calculated</h2>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-lg border border-line bg-paper/60 px-4 py-3.5 font-mono text-[11.5px] leading-5 text-ink2">
              {active.formula.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-green/25 bg-greenSoft/50 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-green">Verified worked example</p>
                <p className="mt-1.5 text-xs leading-5 text-ink2">{active.verifiedWith}</p>
              </div>
              <div className="rounded-lg border border-line bg-surface2/60 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">Reference source</p>
                <p className="mt-1.5 text-xs leading-5 text-muted">{active.reference}</p>
              </div>
            </div>

            {active.notes && active.notes.length > 0 ? (
              <ul className="mt-4 space-y-1.5 border-t border-line pt-4 text-xs leading-5 text-muted">
                {active.notes.map((note) => (
                  <li key={note} className="flex gap-2">
                    <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

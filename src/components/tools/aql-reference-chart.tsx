import clsx from 'clsx';
import {
  AQL_REFERENCE_AQL_COLUMNS,
  AQL_REFERENCE_CODE_TABLE,
  AQL_REFERENCE_LEVELS,
  AQL_REFERENCE_PLANS,
  aqlCodeLetter,
  resolveAqlPlan,
  type AqlLevel,
  type AqlPlan,
  type ToolValue
} from '@/lib/merchandising/formulas';

function safePlan(letter: string, aql: string): AqlPlan | null {
  try {
    return resolveAqlPlan(letter, aql);
  } catch {
    return null;
  }
}

export function AqlReferenceChart({ values }: { values: Record<string, ToolValue> }) {
  const lotRaw = Number(values.lotQty);
  const lotQty = Number.isFinite(lotRaw) ? Math.max(2, lotRaw) : 1200;
  const levelRaw = String(values.level ?? 'II');
  const level = (AQL_REFERENCE_LEVELS as readonly string[]).includes(levelRaw)
    ? (levelRaw as AqlLevel)
    : 'II';
  const letter = aqlCodeLetter(lotQty, level);
  const activeRangeIndex = AQL_REFERENCE_CODE_TABLE.findIndex(
    (row) => lotQty >= row.min && lotQty <= row.max
  );
  const baseSampleSize = safePlan(letter, '0')?.sampleSize ?? 0;

  const criticalAql = String(values.criticalAql ?? '0');
  const majorAql = String(values.majorAql ?? '2.5');
  const minorAql = String(values.minorAql ?? '4.0');
  const selectedAqls = new Set(
    [criticalAql, majorAql, minorAql].filter((aql) => AQL_REFERENCE_AQL_COLUMNS.includes(aql))
  );

  const resolvedCells = new Set<string>();
  for (const aql of [criticalAql, majorAql, minorAql]) {
    const plan = safePlan(letter, aql);
    if (plan && AQL_REFERENCE_AQL_COLUMNS.includes(aql)) {
      resolvedCells.add(plan.letter + ':' + aql);
    }
  }

  return (
    <section className="gmms-card p-5 sm:p-6" aria-label="AQL reference chart">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
            AQL reference chart
          </p>
          <h2 className="mt-1 font-display text-xl tracking-tight text-ink">Sampling tables at a glance</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">
            The highlighted cells follow the lot quantity, inspection level and AQL values entered above.
            Verify contractual decisions against the buyer manual and the authorised standard.
          </p>
          <div className="mt-3 grid gap-2 text-xs leading-5 text-muted sm:grid-cols-2">
            <div className="rounded-md border border-line bg-surface2/70 px-3 py-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-accent">
                General inspection levels
              </span>
              <p className="mt-0.5">
                <span className="font-mono font-semibold text-ink2">I · II · III</span> — used for routine
                goods inspections. Level <span className="font-mono font-semibold text-ink2">II</span> is the
                normal default; level I gives a smaller sample, level III a tighter (larger) one.
              </p>
            </div>
            <div className="rounded-md border border-line bg-surface2/70 px-3 py-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-accent">
                Special inspection levels
              </span>
              <p className="mt-0.5">
                <span className="font-mono font-semibold text-ink2">S-1 · S-2 · S-3 · S-4</span> — much smaller
                samples, used when testing is destructive, costly or time-consuming. S-1 is the smallest
                sample, S-4 the largest of the special set.
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="gmms-chip">Current code {letter}</span>
          <span className="gmms-chip">Base sample {baseSampleSize} pcs</span>
        </div>
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold tracking-tight text-ink">
            Table I · Sample-size code letter
          </h3>
          <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-faint">
            Lot size × inspection level
          </span>
        </div>
        <div className="mt-2 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[500px] border-collapse text-center font-mono text-[11px]">
            <thead className="bg-surface2 text-[10px] uppercase tracking-[0.08em] text-muted">
              <tr>
                <th rowSpan={2} className="px-2 py-2 text-left font-semibold">
                  Lot size (pcs)
                </th>
                <th colSpan={4} className="border-l border-line px-2 py-1.5 font-semibold text-accent">
                  Special
                </th>
                <th colSpan={3} className="border-l border-line px-2 py-1.5 font-semibold text-accent">
                  General
                </th>
              </tr>
              <tr>
                {AQL_REFERENCE_LEVELS.map((item, index) => (
                  <th
                    key={item}
                    className={clsx(
                      'px-2 py-1.5 font-semibold',
                      index === 0 && 'border-l border-line',
                      index === 4 && 'border-l border-line',
                      item === level && 'bg-accent/10 text-accent'
                    )}
                  >
                    {item}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {AQL_REFERENCE_CODE_TABLE.map((row, rowIndex) => {
                const activeRow = rowIndex === activeRangeIndex;
                return (
                  <tr key={row.rangeLabel} className={clsx(activeRow && 'bg-accent/[0.045]')}>
                    <td className="px-2 py-1.5 text-left text-ink2">{row.rangeLabel}</td>
                    {AQL_REFERENCE_LEVELS.map((item) => {
                      const isCurrent = activeRow && item === level;
                      return (
                        <td key={item} className="px-2 py-1">
                          {isCurrent ? (
                            <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded bg-accent px-1.5 text-[11px] font-bold text-white">
                              {row.codes[item]}
                            </span>
                          ) : (
                            <span className="text-ink2">{row.codes[item]}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold tracking-tight text-ink">
            Table II-A · Single sampling, normal inspection (Ac / Re)
          </h3>
          <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-faint">
            Ac = accept number · Re = reject number
          </span>
        </div>
        <div className="mt-2 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[680px] border-collapse text-center font-mono text-[11px]">
            <thead className="bg-surface2 text-[10px] uppercase tracking-[0.08em] text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Code</th>
                <th className="px-2 py-2 font-semibold">Sample</th>
                {AQL_REFERENCE_AQL_COLUMNS.map((aql) => (
                  <th
                    key={aql}
                    className={clsx(
                      'px-2 py-2 font-semibold',
                      selectedAqls.has(aql) && 'bg-accent/10 text-accent'
                    )}
                  >
                    AQL {aql}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {AQL_REFERENCE_PLANS.map((row) => {
                const currentRow = row.letter === letter;
                return (
                  <tr key={row.letter} className={clsx(currentRow && 'bg-accent/[0.045]')}>
                    <td
                      className={clsx(
                        'px-3 py-1.5 text-left font-semibold',
                        currentRow ? 'text-accent' : 'text-ink2'
                      )}
                    >
                      {row.letter}
                    </td>
                    <td className={clsx('px-2 py-1.5', currentRow ? 'text-ink' : 'text-muted')}>
                      {row.sampleSize}
                    </td>
                    {row.cells.map((cell) => {
                      const resolved = resolvedCells.has(row.letter + ':' + cell.aql);
                      const currentColumn = selectedAqls.has(cell.aql);
                      return (
                        <td key={cell.aql} className="px-1.5 py-1">
                          <span
                            className={clsx(
                              'inline-flex min-w-[34px] items-center justify-center rounded px-1.5 py-0.5',
                              resolved
                                ? 'bg-accent text-[11px] font-bold text-white'
                                : cell.direction !== 'plan'
                                  ? 'text-faint'
                                  : currentRow && currentColumn
                                    ? 'bg-accent/15 font-bold text-accent'
                                    : currentRow
                                      ? 'text-ink'
                                      : currentColumn
                                        ? 'bg-surface2 text-ink2'
                                        : 'text-muted'
                            )}
                            title={
                              cell.direction === 'down'
                                ? 'Use first plan below'
                                : cell.direction === 'up'
                                  ? 'Use first plan above'
                                  : 'Ac ' + cell.ac + ' / Re ' + cell.re
                            }
                          >
                            {cell.display}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] leading-5 text-muted">
          <span>
            <span className="font-mono font-semibold text-accent">↓</span> use first plan below
          </span>
          <span>
            <span className="font-mono font-semibold text-accent">↑</span> use first plan above
          </span>
          <span>Critical AQL 0: use the code-letter sample size with Ac 0 / Re 1.</span>
        </div>
      </div>
    </section>
  );
}

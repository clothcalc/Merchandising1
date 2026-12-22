import type { ProductionDailyPoint } from '@/lib/workflow/production';

export function ProductionChart({ points, title = 'Daily plan vs actual' }: { points: ProductionDailyPoint[]; title?: string }) {
  if (points.length === 0) {
    return (
      <div className="rounded-md border border-line bg-surface2/40 p-5 text-sm text-muted">
        No daily production reports yet. Enter daily output to build plan-vs-actual and WIP charts.
      </div>
    );
  }
  const visible = points.slice(-21);
  const maxValue = Math.max(
    1,
    ...visible.map((point) => Math.max(point.planQuantity, point.actualQuantity, point.cumulativeActualQuantity))
  );
  const width = 720;
  const height = 220;
  const padLeft = 44;
  const padBottom = 28;
  const padTop = 12;
  const padRight = 12;
  const chartWidth = width - padLeft - padRight;
  const chartHeight = height - padTop - padBottom;
  const slot = chartWidth / visible.length;
  const barWidth = Math.max(4, Math.min(16, slot / 3));
  const y = (value: number) => padTop + chartHeight - (value / maxValue) * chartHeight;

  const cumulativePath = visible
    .map((point, index) => {
      const x = padLeft + slot * index + slot / 2;
      const cy = y(point.cumulativeActualQuantity);
      return (index === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + cy.toFixed(1);
    })
    .join(' ');

  return (
    <figure>
      <figcaption className="mb-2 text-xs font-semibold text-muted">{title}</figcaption>
      <div className="overflow-x-auto">
        <svg
          viewBox={'0 0 ' + width + ' ' + height}
          role="img"
          aria-label={title + ': bars show daily plan and actual, line shows cumulative actual output'}
          className="h-56 w-full min-w-[560px]"
        >
          {[0, 0.5, 1].map((ratio) => (
            <g key={ratio}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={padTop + chartHeight * (1 - ratio)}
                y2={padTop + chartHeight * (1 - ratio)}
                stroke="currentColor"
                className="text-line"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={padTop + chartHeight * (1 - ratio) + 4}
                textAnchor="end"
                className="fill-current text-[10px] text-faint"
              >
                {Math.round(maxValue * ratio)}
              </text>
            </g>
          ))}
          {visible.map((point, index) => {
            const centerX = padLeft + slot * index + slot / 2;
            const planHeight = (point.planQuantity / maxValue) * chartHeight;
            const actualHeight = (point.actualQuantity / maxValue) * chartHeight;
            return (
              <g key={point.date}>
                <rect
                  x={centerX - barWidth - 1}
                  y={padTop + chartHeight - planHeight}
                  width={barWidth}
                  height={Math.max(planHeight, 0)}
                  className="fill-current text-lineStrong"
                />
                <rect
                  x={centerX + 1}
                  y={padTop + chartHeight - actualHeight}
                  width={barWidth}
                  height={Math.max(actualHeight, 0)}
                  className={point.actualQuantity < point.planQuantity ? 'fill-current text-amber' : 'fill-current text-accent'}
                />
                <text
                  x={centerX}
                  y={height - 10}
                  textAnchor="middle"
                  className="fill-current text-[9px] text-faint"
                >
                  {point.date.slice(5)}
                </text>
              </g>
            );
          })}
          <path d={cumulativePath} fill="none" stroke="currentColor" strokeWidth="2" className="text-ink" />
        </svg>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-faint">
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-3 rounded-sm bg-lineStrong" /> Daily plan</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-3 rounded-sm bg-accent" /> Daily actual</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 bg-ink" /> Cumulative actual</span>
      </div>
    </figure>
  );
}

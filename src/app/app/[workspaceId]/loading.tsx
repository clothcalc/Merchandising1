/**
 * Instant feedback while a workspace page renders.
 *
 * Dashboard reads take several database round trips on the live D1 database,
 * so without a loading state the previous page appears frozen after clicking.
 * This skeleton paints immediately inside the workspace shell and is replaced
 * by the real page once its data resolves.
 */
export default function WorkspacePageLoading() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Loading workspace page">
      <header>
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Loading</p>
        <div className="mt-3 h-9 w-2/3 max-w-md animate-pulse rounded-md bg-surface2" />
        <div className="mt-3 h-4 w-1/2 max-w-sm animate-pulse rounded-md bg-surface2" />
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="gmms-card animate-pulse p-5">
            <div className="h-3 w-20 rounded bg-surface2" />
            <div className="mt-3 h-8 w-14 rounded bg-surface2" />
            <div className="mt-3 h-3 w-full rounded bg-surface2" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="gmms-card animate-pulse overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <div className="h-4 w-32 rounded bg-surface2" />
            </div>
            <div className="space-y-3 px-5 py-4">
              {Array.from({ length: 4 }, (_, row) => (
                <div key={row} className="flex items-center justify-between gap-3">
                  <div className="h-3.5 w-2/3 rounded bg-surface2" />
                  <div className="h-3.5 w-16 rounded bg-surface2" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
import { formatDateTime } from '@/lib/dates';

type TimelineRow = {
  id: string;
  eventType: string;
  title: string;
  summary?: string | null;
  occurredAt: Date;
  actorUserId?: string | null;
};

export function TimelineList({
  events,
  timezone = 'UTC',
  memberNames,
  emptyText = 'No timeline events recorded yet.'
}: {
  events: TimelineRow[];
  timezone?: string;
  memberNames?: Map<string, string>;
  emptyText?: string;
}) {
  if (events.length === 0) return <p className="text-sm text-muted">{emptyText}</p>;
  return (
    <ol className="divide-y divide-line/70">
      {events.map((event) => (
        <li key={event.id} className="px-5 py-3 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-ink">{event.title}</p>
            <span className="text-xs text-faint">{formatDateTime(event.occurredAt, timezone)}</span>
          </div>
          {event.summary ? <p className="mt-1 whitespace-pre-line text-xs leading-5 text-muted">{event.summary}</p> : null}
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
            {event.eventType}
            {event.actorUserId ? ' · ' + (memberNames?.get(event.actorUserId) ?? event.actorUserId.slice(0, 8)) : ''}
          </p>
        </li>
      ))}
    </ol>
  );
}

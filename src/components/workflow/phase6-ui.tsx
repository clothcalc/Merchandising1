import { statusLabel } from '@/lib/workflow/page-access';

type NumericLike = number | string | { toString(): string } | null | undefined;

export function toNumber(value: NumericLike): number {
  if (value === null || value === undefined) return 0;
  const numeric = typeof value === 'number' ? value : Number(value.toString());
  return Number.isFinite(numeric) ? numeric : 0;
}

export function money(value: NumericLike, digits = 2): string {
  return toNumber(value).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

export function quantity(value: NumericLike): string {
  const numeric = toNumber(value);
  return Number.isInteger(numeric) ? numeric.toLocaleString('en-US') : numeric.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function badgeClass(tone: 'neutral' | 'amber' | 'blue' | 'green' | 'red'): string {
  if (tone === 'green') return 'border-green/20 bg-greenSoft text-green';
  if (tone === 'red') return 'border-red/20 bg-redSoft text-red';
  if (tone === 'amber') return 'border-amber/30 bg-amberSoft text-[#6E4E14]';
  if (tone === 'blue') return 'border-blue/20 bg-blueSoft text-blue';
  return 'border-line bg-surface2 text-muted';
}

export function StatusBadge({
  status,
  tone,
  label
}: {
  status: string;
  tone?: 'neutral' | 'amber' | 'blue' | 'green' | 'red';
  label?: string;
}) {
  const resolved = tone ?? defaultTone(status);
  return (
    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + badgeClass(resolved)}>
      {label ?? statusLabel(status)}
    </span>
  );
}

function defaultTone(status: string): 'neutral' | 'amber' | 'blue' | 'green' | 'red' {
  if (['DELIVERED', 'PAID', 'CONFIRMED', 'APPROVED', 'APPROVED_EXCEPTION'].includes(status)) return 'green';
  if (['BOOKED', 'PARTIALLY_PAID', 'PENDING', 'DRAFT', 'REQUESTED'].includes(status)) return 'amber';
  if (['IN_TRANSIT', 'ISSUED', 'PARTIALLY_SHIPPED'].includes(status)) return 'blue';
  if (['DISPUTED', 'REJECTED', 'OVERDUE'].includes(status)) return 'red';
  return 'neutral';
}

export function invoiceStatusTone(status: string): 'neutral' | 'amber' | 'blue' | 'green' | 'red' {
  if (status === 'PAID') return 'green';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'ISSUED') return 'blue';
  if (status === 'CANCELLED') return 'red';
  return 'neutral';
}

export function shipmentStatusTone(status: string, overdue = false): 'neutral' | 'amber' | 'blue' | 'green' | 'red' {
  if (overdue) return 'red';
  if (status === 'DELIVERED') return 'green';
  if (status === 'IN_TRANSIT') return 'blue';
  if (status === 'BOOKED') return 'amber';
  if (status === 'CANCELLED') return 'red';
  return 'neutral';
}

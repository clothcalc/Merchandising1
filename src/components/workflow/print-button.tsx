'use client';

export function PrintButton({ label = 'Print / save as PDF' }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="gmms-button">
      {label}
    </button>
  );
}

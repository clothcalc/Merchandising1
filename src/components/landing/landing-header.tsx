'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Menu, X } from 'lucide-react';

const NAV_LINKS = [
  { href: '#product', label: 'Product' },
  { href: '#workflow', label: 'Workflow' },
  { href: '#toolkit', label: 'Toolkit' },
  { href: '#tour', label: 'Tour' }
];

export function LandingHeader({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="ld-header">
      <div className="mx-auto flex h-[72px] max-w-[1360px] items-center justify-between gap-6 px-5 sm:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-3" aria-label="GMMS home">
          <span className="ld-brand-mark" aria-hidden="true">
            GM
          </span>
          <span className="min-w-0">
            <span className="ld-display block text-[1.24rem] font-semibold leading-none tracking-[0.05em] text-[#131713]">
              GMMS
            </span>
            <span className="ld-mono mt-1 block text-[9px] uppercase leading-none tracking-[0.22em] text-[#6f7268]">
              Merchandising
            </span>
          </span>
        </Link>

        <nav className="hidden items-center gap-9 lg:flex" aria-label="Primary">
          {NAV_LINKS.map((item) => (
            <a key={item.href} href={item.href} className="ld-nav-link">
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-5 lg:flex">
          {signedIn ? (
            <Link href="/workspaces" className="ld-btn ld-btn--ink ld-btn--sm">
              Open workspace
              <ArrowRight className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-sm font-semibold text-[#131713]/75 transition hover:text-[#131713]">
                Sign in
              </Link>
              <Link href="/register" className="ld-btn ld-btn--accent ld-btn--sm">
                Start free trial
                <ArrowRight className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#131713]/15 bg-[#FBF9F4] text-[#131713] lg:hidden"
          aria-expanded={open}
          aria-controls="landing-mobile-menu"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>

      {open ? (
        <div
          id="landing-mobile-menu"
          className="absolute left-4 right-4 top-[78px] rounded-xl border border-[#D5CDBC] bg-[#FBF9F4] p-2 shadow-[0_24px_48px_-24px_rgba(19,23,19,0.45)] lg:hidden"
        >
          <nav aria-label="Mobile" className="flex flex-col">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="ld-display rounded-lg px-3 py-3 text-[1.25rem] font-semibold text-[#131713] transition hover:bg-[#F0ECE3]"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="mt-2 flex flex-col gap-2 border-t border-[#D5CDBC] p-3 pt-4">
            {signedIn ? (
              <Link href="/workspaces" className="ld-btn ld-btn--ink w-full" onClick={() => setOpen(false)}>
                Open workspace
                <ArrowRight className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link href="/register" className="ld-btn ld-btn--accent w-full" onClick={() => setOpen(false)}>
                  Start free trial
                  <ArrowRight className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex h-11 items-center justify-center text-sm font-semibold text-[#131713]/80"
                  onClick={() => setOpen(false)}
                >
                  Sign in
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}

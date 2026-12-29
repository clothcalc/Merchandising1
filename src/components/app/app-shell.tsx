'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  Building2,
  CalendarClock,
  Calculator,
  ChartColumn,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Factory,
  FileText,
  FlaskConical,
  Gauge,
  LayoutDashboard,
  LayoutTemplate,
  Library,
  ListChecks,
  LogOut,
  MailPlus,
  MessageSquare,
  Network,
  Package,
  ScrollText,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Truck,
  UserCog,
  Users
} from 'lucide-react';
import clsx from 'clsx';
import type { NavGroup, NavIcon } from './nav';
import { logoutAction } from '@/app/actions/auth';
import { SubmitButton } from '@/components/forms/submit-button';

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  inquiries: FileText,
  costing: Calculator,
  quotations: Send,
  orders: ClipboardList,
  production: Factory,
  tna: CalendarClock,
  followups: ListChecks,
  samples: FlaskConical,
  materials: Package,
  approvals: ShieldCheck,
  production_monitor: Gauge,
  quality: ClipboardCheck,
  shipment: Truck,
  invoices: FileText,
  payments: CreditCard,
  risk: ShieldAlert,
  templates: LayoutTemplate,
  catalog: Library,
  buyers: Building2,
  factories: Factory,
  suppliers: Truck,
  communications: MessageSquare,
  members: Users,
  invitations: MailPlus,
  roles: ShieldCheck,
  departments: Network,
  billing: CreditCard,
  audit: ScrollText,
  settings: Settings,
  notifications: Bell
};

const MODE_LABEL: Record<string, string> = {
  FACTORY: 'Factory merchandising',
  BUYING_HOUSE: 'Buying house merchandising'
};

const STATUS_TONE: Record<string, string> = {
  ACTIVE: 'border-green/20 bg-greenSoft text-green',
  TRIALING: 'border-amber/25 bg-amberSoft text-[#6E4E14]',
  GRACE: 'border-amber/25 bg-amberSoft text-[#6E4E14]',
  EXPIRED: 'border-red/20 bg-redSoft text-red',
  CANCELLED: 'border-line bg-surface2 text-muted',
  PAUSED: 'border-line bg-surface2 text-muted',
  NONE: 'border-line bg-surface2 text-muted'
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export type ShellWorkspace = {
  workspaceId: string;
  workspaceName: string;
  type: string;
  mode: string;
  status: string;
};

export function AppShell({
  workspaceId,
  workspaceName,
  workspaceType,
  workspaceMode,
  userName,
  userEmail,
  roleNames,
  planLabel,
  subscriptionStatus,
  restrictionBanner,
  navGroups,
  workspaces,
  children
}: {
  workspaceId: string;
  workspaceName: string;
  workspaceType: string;
  workspaceMode: string;
  userName: string;
  userEmail: string;
  roleNames: string[];
  planLabel: string | null;
  subscriptionStatus: string;
  restrictionBanner: string | null;
  navGroups: NavGroup[];
  workspaces: ShellWorkspace[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const base = '/app/' + workspaceId;
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');
  const statusTone = STATUS_TONE[subscriptionStatus] ?? STATUS_TONE.NONE;
  const flattened = navGroups.flatMap((group) => group.items);
  const [tooltip, setTooltip] = useState<{ label: string; top: number; left: number } | null>(null);

  useEffect(() => {
    setTooltip(null);
  }, [pathname]);

  const showTooltip = (label: string, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    setTooltip({
      label,
      top: Math.min(Math.max(rect.top + rect.height / 2, 24), window.innerHeight - 24),
      left: Math.max(rect.right + 10, 86)
    });
  };

  const hideTooltip = () => setTooltip(null);

  return (
    <div className="min-h-screen bg-paper">
      <aside data-app-chrome className="fixed inset-y-0 left-0 z-30 hidden w-[76px] flex-col items-center bg-dark text-[#EDE9DF] md:flex">
        <Link href={base + '/dashboard'} className="mt-4 flex h-11 w-11 shrink-0 items-center justify-center rounded-[2px] bg-paper font-display text-[10px] font-bold tracking-[0.07em] text-ink shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22),0_2px_0_rgba(0,0,0,0.35)]" aria-label="GMMS dashboard">
          GM
        </Link>
        <nav
          className="gmms-side-nav mt-6 flex w-full min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto overscroll-contain px-2 py-2"
          aria-label="Primary navigation"
          onScroll={hideTooltip}
        >
          {navGroups.map((group, groupIndex) => (
            <div key={group.label} className="flex shrink-0 flex-col items-center gap-1.5">
              {groupIndex > 0 ? <span className="my-1.5 h-px w-6 bg-white/10" aria-hidden="true" /> : null}
              {group.items.map((item) => {
                const Icon = ICONS[item.icon];
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    onMouseEnter={(event) => showTooltip(item.label, event.currentTarget)}
                    onMouseLeave={hideTooltip}
                    onFocus={(event) => showTooltip(item.label, event.currentTarget)}
                    onBlur={hideTooltip}
                    className={clsx(
                      'relative flex h-10 w-11 shrink-0 items-center justify-center rounded-[10px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
                      active
                        ? 'bg-white/10 text-[#FAF7EE] before:content-[""] before:absolute before:-left-4 before:bottom-2.5 before:top-2.5 before:w-[3px] before:rounded-r before:bg-accent'
                        : 'text-[#FAF7EE]/50 hover:bg-white/5 hover:text-[#FAF7EE]'
                    )}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.7} />
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="mb-4 flex shrink-0 flex-col items-center gap-3">
          <span className="h-2 w-2 rounded-full bg-[#7FA187] shadow-[0_0_0_4px_rgba(127,161,135,0.12)]" aria-hidden="true" />
          <Link
            href="/account"
            aria-label="Account"
            onMouseEnter={(event) => showTooltip('Account', event.currentTarget)}
            onMouseLeave={hideTooltip}
            onFocus={(event) => showTooltip('Account', event.currentTarget)}
            onBlur={hideTooltip}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EEE9DE] text-[10px] font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            {initials(userName)}
          </Link>
        </div>
      </aside>

      {tooltip ? (
        <span
          role="tooltip"
          className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs font-semibold text-paper shadow-lift"
          style={{ top: tooltip.top, left: tooltip.left }}
        >
          {tooltip.label}
        </span>
      ) : null}

      <div className="app-frame flex min-h-screen flex-col md:pl-[76px]">
        <header data-app-chrome className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            <details className="group relative min-w-0">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md border border-transparent px-2 py-1.5 hover:border-line hover:bg-surface2/70 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="block truncate font-display text-[17px] font-semibold leading-5 tracking-[-0.01em] text-ink">{workspaceName}</span>
                  <span className="block truncate text-[11px] leading-4 text-faint">{workspaceType === 'COMPANY' ? 'Company workspace' : 'Personal workspace'} · {MODE_LABEL[workspaceMode] ?? workspaceMode}</span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted transition group-open:rotate-180" />
              </summary>
              <div className="gmms-card absolute left-0 z-40 mt-2 w-[330px] max-w-[calc(100vw-2rem)] p-2 shadow-lift">
                <p className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">Switch workspace</p>
                <div className="max-h-72 overflow-y-auto">
                  {workspaces.map((workspace) => (
                    <Link
                      key={workspace.workspaceId}
                      href={'/app/' + workspace.workspaceId + '/dashboard'}
                      className={clsx(
                        'block rounded-md px-2.5 py-2 transition hover:bg-surface2',
                        workspace.workspaceId === workspaceId && 'bg-surface2'
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-ink">{workspace.workspaceName}</span>
                        {workspace.workspaceId === workspaceId ? <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-accent">Current</span> : null}
                      </span>
                      <span className="block text-[11px] text-faint">{workspace.type === 'COMPANY' ? 'Company' : 'Personal'} · {MODE_LABEL[workspace.mode] ?? workspace.mode}</span>
                    </Link>
                  ))}
                </div>
                <div className="mt-1 border-t border-line pt-1">
                  <Link href="/workspaces" className="block rounded-md px-2.5 py-2 text-sm font-semibold text-ink hover:bg-surface2">All workspaces</Link>
                  <Link href="/workspaces/new" className="block rounded-md px-2.5 py-2 text-sm text-muted hover:bg-surface2 hover:text-ink">Create company workspace</Link>
                </div>
              </div>
            </details>

            {planLabel ? (
              <span className="hidden rounded-full border border-line bg-surface2 px-2.5 py-1 text-[11px] font-medium text-muted lg:inline-flex">{planLabel}</span>
            ) : null}
            <span className={clsx('hidden rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] sm:inline-flex', statusTone)}>
              {subscriptionStatus === 'TRIALING' ? 'Trial' : subscriptionStatus === 'ACTIVE' ? 'Active' : subscriptionStatus === 'NONE' ? 'No plan' : subscriptionStatus.charAt(0) + subscriptionStatus.slice(1).toLowerCase()}
            </span>

            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <Link href="/account" className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-surface2/70">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-paper">{initials(userName)}</span>
                <span className="hidden text-left sm:block">
                  <span className="block max-w-[150px] truncate text-xs font-semibold leading-4 text-ink">{userName}</span>
                  <span className="block max-w-[150px] truncate text-[11px] leading-4 text-faint">{roleNames[0] ?? userEmail}</span>
                </span>
              </Link>
              <form action={logoutAction}>
                <SubmitButton className="gmms-button-secondary gmms-button-small" pendingText="Signing out…">
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </SubmitButton>
              </form>
            </div>
          </div>
          {restrictionBanner ? (
            <div className="border-t border-amber/20 bg-amberSoft px-4 py-2 text-xs leading-5 text-[#6E4E14] sm:px-6">{restrictionBanner}</div>
          ) : null}
        </header>

        <nav data-app-chrome className="flex items-center gap-1 overflow-x-auto border-b border-line bg-surface/75 px-3 py-2 backdrop-blur md:hidden" aria-label="Section navigation">
          {flattened.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  'flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition',
                  active ? 'bg-ink text-paper' : 'text-muted hover:bg-surface2 hover:text-ink'
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <main className="app-main mx-auto w-full max-w-[1440px] flex-1 px-4 pb-14 pt-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

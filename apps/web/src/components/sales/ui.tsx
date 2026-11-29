'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { X, type LucideIcon } from 'lucide-react';
import { SALES_ORDER_STATUS_LABELS, type SalesOrderStatusCode } from '@erp/shared';
import { Breadcrumbs } from '@/components/page-header';

/** Building blocks of the Sales screens (accent: mod-sales, blue). */

export const salesField =
  'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-mod-sales focus:ring-2 focus:ring-mod-sales/20 disabled:bg-slate-50 disabled:text-slate-500';
export const salesInput = `w-full ${salesField}`;

export const salesBtnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-md bg-gradient-to-b from-blue-500 to-blue-600 px-3 py-2 text-sm font-medium text-white shadow-sm shadow-blue-600/20 ring-1 ring-blue-700/30 transition hover:from-blue-500 hover:to-blue-700 hover:shadow-md active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100';
export const salesBtnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';
export const salesBtnDanger =
  'inline-flex items-center justify-center gap-2 rounded-md bg-gradient-to-b from-red-500 to-red-600 px-3 py-2 text-sm font-medium text-white shadow-sm ring-1 ring-red-700/30 transition hover:to-red-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';
export const salesBtnSuccess =
  'inline-flex items-center justify-center gap-2 rounded-md bg-gradient-to-b from-emerald-500 to-emerald-600 px-3 py-2 text-sm font-medium text-white shadow-sm shadow-emerald-600/20 ring-1 ring-emerald-700/30 transition hover:to-emerald-700 hover:shadow-md active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';

export const card = 'rounded-xl border border-slate-200 bg-white shadow-sm';

export function SalesPageHeader({
  icon: Icon,
  title,
  description,
  trail,
  actions,
  badge,
}: {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  trail: { label: string; href?: string }[];
  actions?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="animate-fade-up">
      <Breadcrumbs items={[{ label: 'Home', href: '/dashboard' }, { label: 'Sales' }, ...trail]} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-700 shadow-md shadow-blue-600/20 ring-1 ring-white/20">
            <Icon className="size-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold text-slate-900">{title}</h1>
              {badge}
            </div>
            {description && <div className="text-sm text-slate-500">{description}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

const STATUS_TONES: Record<SalesOrderStatusCode, string> = {
  QUOTATION: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  CONFIRMED: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  PARTIALLY_DELIVERED: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  DELIVERED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  CANCELLED: 'bg-slate-100 text-slate-500 ring-slate-400/30 line-through decoration-slate-400/60',
};
const STATUS_DOTS: Record<SalesOrderStatusCode, string> = {
  QUOTATION: 'bg-amber-500',
  CONFIRMED: 'bg-blue-500',
  PARTIALLY_DELIVERED: 'bg-violet-500',
  DELIVERED: 'bg-emerald-500',
  CANCELLED: 'bg-slate-400',
};

export function OrderStatusBadge({ status }: { status: SalesOrderStatusCode }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1',
        STATUS_TONES[status],
      )}
    >
      <span className={clsx('size-1.5 rounded-full', STATUS_DOTS[status])} />
      {SALES_ORDER_STATUS_LABELS[status]}
    </span>
  );
}

/** "1234.5" → "1,234.50 TND" (2 decimals: amounts are stored with 2). */
export function money(value: string | number | null | undefined, currency?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const s = n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${s} ${currency}` : s;
}

export function qty(value: string | number): string {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 4 });
}

/** yyyy-mm-dd → the user's short date format. */
export function day(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function todayIso(addDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + addDays);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Centered dialog with a blurred backdrop; Escape closes it. */
export function Modal({
  open,
  onClose,
  title,
  icon: Icon,
  tone = 'blue',
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: LucideIcon;
  tone?: 'blue' | 'red' | 'emerald';
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const tones = {
    blue: 'from-sky-400 to-blue-600',
    red: 'from-rose-400 to-red-600',
    emerald: 'from-emerald-400 to-teal-600',
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal>
      <div
        className="animate-fade-up absolute inset-0 bg-slate-900/40 backdrop-blur-sm [animation-duration:200ms]"
        onClick={onClose}
      />
      <div
        className={clsx(
          'animate-pop relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10 [animation-duration:250ms]',
          wide ? 'max-w-3xl' : 'max-w-lg',
        )}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          {Icon && (
            <div
              className={clsx(
                'grid size-9 place-items-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                tones[tone],
              )}
            >
              <Icon className="size-4.5" />
            </div>
          )}
          <h2 className="flex-1 text-lg font-semibold text-slate-900">{title}</h2>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/** Credit usage bar: green → amber → red as the limit is approached. */
export function CreditMeter({
  limit,
  used,
  currency,
  compact,
}: {
  limit: string | null;
  used: number;
  currency: string;
  compact?: boolean;
}) {
  if (limit === null) {
    return <span className="text-xs text-slate-400">No limit</span>;
  }
  const l = Number(limit);
  const pct = l > 0 ? (used / l) * 100 : used > 0 ? 100 : 0;
  const color =
    pct > 100
      ? 'from-red-500 to-rose-600'
      : pct > 80
        ? 'from-amber-400 to-orange-500'
        : 'from-emerald-400 to-teal-500';
  return (
    <div className={clsx(compact ? 'w-28' : 'w-full')}>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={clsx(
            'h-full rounded-full bg-gradient-to-r transition-[width] duration-700',
            color,
          )}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500 tabular-nums">
        <span className={clsx(pct > 100 && 'font-medium text-red-600')}>
          {Math.round(pct)}% used
        </span>
        {!compact && <span>of {money(limit, currency)}</span>}
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: { label: string; href: string };
}) {
  return (
    <div className="animate-fade-up flex flex-col items-center px-6 py-16 text-center">
      <div className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-sky-50 to-blue-100 shadow-inner">
        <Icon className="size-6 text-blue-500" />
      </div>
      <h2 className="mt-4 font-semibold text-slate-900">{title}</h2>
      {children && <p className="mt-1 max-w-md text-sm text-slate-500">{children}</p>}
      {action && (
        <Link href={action.href} className={clsx(salesBtnPrimary, 'mt-4')}>
          {action.label}
        </Link>
      )}
    </div>
  );
}

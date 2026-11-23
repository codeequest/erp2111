'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import type { ErpModuleKey } from '@erp/shared';
import { useT } from '@/i18n/provider';
import { MODULE_COLORS } from '@/components/icons';
import { focusRing } from './utils';

export interface KpiCardProps {
  module: ErpModuleKey;
  label: React.ReactNode;
  value: React.ReactNode;
  icon: LucideIcon;
  /** Variation vs last month, in percent (e.g. 12.5 or -3). */
  delta?: number;
  /** Small text under the value (replaces the delta line when no delta). */
  hint?: React.ReactNode;
  /** Makes the whole card a link (e.g. to the filtered list). */
  href?: string;
  loading?: boolean;
  /** Draws attention (e.g. low stock > 0): value in the warning colour. */
  alert?: boolean;
  /** Placeholder style when the value is not available yet. */
  muted?: boolean;
}

export function KpiCard({
  module,
  label,
  value,
  icon: Icon,
  delta,
  hint,
  href,
  loading,
  alert,
  muted,
}: KpiCardProps) {
  const tc = useT('common');
  const color = MODULE_COLORS[module];
  const body = (
    <>
      <div aria-hidden className={clsx('absolute inset-x-0 top-0 h-1', color.bg)} />
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <div className={clsx('grid size-10 shrink-0 place-items-center rounded-lg', color.soft, color.strong)}>
          <Icon aria-hidden className="size-5" />
        </div>
      </div>
      {loading ? (
        <div className="mt-3 space-y-2" aria-busy="true">
          <div className="h-7 w-24 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
          <div className="h-3 w-32 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
        </div>
      ) : (
        <>
          <p
            className={clsx(
              'mt-3 text-2xl font-semibold tabular-nums',
              muted ? 'text-slate-300' : alert ? 'text-amber-800' : 'text-slate-900',
            )}
          >
            {value}
          </p>
          {delta != null ? (
            <p
              className={clsx(
                'mt-1 flex items-center gap-1 text-xs font-medium',
                delta >= 0 ? 'text-emerald-700' : 'text-red-700',
              )}
            >
              {delta >= 0 ? (
                <TrendingUp aria-hidden className="size-3.5" />
              ) : (
                <TrendingDown aria-hidden className="size-3.5" />
              )}
              <span className="sr-only">{tc(delta >= 0 ? 'kpi.increase' : 'kpi.decrease')} </span>
              <span dir="ltr" className="tabular-nums">
                {delta >= 0 ? '+' : ''}
                {delta}%
              </span>
              <span className="font-normal text-slate-500">{tc('kpi.vsLastMonth')}</span>
            </p>
          ) : (
            hint && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{hint}</p>
          )}
        </>
      )}
    </>
  );
  const classes = clsx(
    'relative block overflow-hidden rounded-xl border bg-white p-5 shadow-xs',
    alert ? 'border-amber-200' : 'border-slate-200',
  );
  if (href) {
    return (
      <Link
        href={href}
        className={clsx(classes, 'transition duration-150 hover:shadow-md hover:ring-1 hover:ring-slate-300', focusRing)}
      >
        {body}
      </Link>
    );
  }
  return <div className={classes}>{body}</div>;
}

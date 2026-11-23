'use client';

import clsx from 'clsx';
import { useT } from '@/i18n/provider';

export type BadgeTone =
  | 'neutral'
  | 'info'
  | 'warning'
  | 'success'
  | 'validated'
  | 'paid'
  | 'danger';

const TONES: Record<BadgeTone, { badge: string; dot: string }> = {
  neutral: { badge: 'bg-slate-100 text-slate-700 ring-slate-200', dot: 'bg-slate-400' },
  info: { badge: 'bg-blue-50 text-blue-700 ring-blue-200', dot: 'bg-blue-500' },
  warning: { badge: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500' },
  success: { badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' },
  validated: { badge: 'bg-violet-50 text-violet-700 ring-violet-200', dot: 'bg-violet-500' },
  paid: { badge: 'bg-emerald-700 font-semibold text-white ring-emerald-700', dot: 'bg-white' },
  danger: { badge: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-500' },
};

/** Default tone per status code (lower-case, as in common.status). */
export const STATUS_TONES: Record<string, BadgeTone> = {
  draft: 'neutral',
  inactive: 'neutral',
  closed: 'neutral',
  confirmed: 'info',
  sent: 'info',
  open: 'info',
  partial: 'warning',
  partially_paid: 'warning',
  partially_received: 'warning',
  partially_delivered: 'warning',
  pending: 'warning',
  unpaid: 'warning',
  received: 'success',
  delivered: 'success',
  active: 'success',
  accepted: 'success',
  validated: 'validated',
  posted: 'validated',
  paid: 'paid',
  cancelled: 'danger',
  overdue: 'danger',
  rejected: 'danger',
  expired: 'danger',
};

/**
 * <StatusBadge status="partially_paid" /> → translated label from common.status.
 * Accepts API enums too (PARTIALLY_PAID). Override with `tone` / `label`.
 */
export function StatusBadge({
  status,
  tone,
  label,
  className,
}: {
  status: string;
  tone?: BadgeTone;
  label?: React.ReactNode;
  className?: string;
}) {
  const tc = useT('common');
  const code = status.toLowerCase();
  const t = TONES[tone ?? STATUS_TONES[code] ?? 'neutral'];
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        t.badge,
        className,
      )}
    >
      <span aria-hidden className={clsx('size-1.5 rounded-full', t.dot)} />
      {label ?? tc.raw(`status.${code}`, undefined, status)}
    </span>
  );
}

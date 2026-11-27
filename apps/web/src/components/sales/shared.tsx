'use client';

import { useCallback } from 'react';
import type { SalesOrderStatus } from '@erp/shared';
import { StatusBadge, type BadgeTone } from '@/components/ui';
import { useT } from '@/i18n';
import { ApiRequestError } from '@/lib/api';
import { useApiText } from '@/lib/api-text';

const TONE: Record<SalesOrderStatus, BadgeTone> = {
  QUOTATION: 'neutral',
  CONFIRMED: 'info',
  PARTIALLY_DELIVERED: 'warning',
  DELIVERED: 'success',
  CANCELLED: 'danger',
};

export function SalesStatusBadge({ status }: { status: SalesOrderStatus }) {
  const t = useT('sales');
  return <StatusBadge status={status} tone={TONE[status]} label={t(`status.${status}`)} />;
}

/**
 * API error → sentence in the current language. 400 details from the server
 * (they name the line / field) stay as sent.
 */
export function useSalesError() {
  const tc = useT('common');
  const apiText = useApiText();
  return useCallback(
    (e: unknown, conflict?: string): string => {
      if (e instanceof ApiRequestError) {
        if (e.status === 401) return tc('errors.unauthorized');
        if (e.status === 403) return tc('errors.forbidden');
        if (e.status === 404) return tc('errors.notFound');
        if (e.status === 409) return conflict ?? apiText(e, tc('errors.conflict'));
        if (e.status >= 500) return tc('errors.generic');
        return apiText(e, tc('errors.validation'));
      }
      if (e instanceof TypeError) return tc('errors.network');
      return tc('errors.generic');
    },
    [tc, apiText],
  );
}

/** "12,5" → "12.5" */
export function normaliseDecimal(value: string): string {
  return value.trim().replace(',', '.');
}

export const isDecimal = (v: string, allowZero = true) =>
  /^\d{1,14}(\.\d{1,4})?$/.test(v) && (allowZero || Number(v) > 0);

export function marginClass(margin: string | null | undefined): string {
  if (margin == null) return 'text-slate-500';
  const n = Number(margin);
  if (n < 0) return 'text-red-700';
  if (n < 10) return 'text-amber-800';
  return 'text-emerald-700';
}

/** Row of a definition list (label / value) used in the side cards. */
export function InfoRow({
  label,
  children,
  strong,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className={strong ? 'text-end text-base font-semibold text-slate-900 tabular-nums' : 'text-end text-slate-900 tabular-nums'}>
        {children}
      </dd>
    </div>
  );
}

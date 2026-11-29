'use client';

import { useCallback } from 'react';
import type { PoStatus } from '@erp/shared';
import { StatusBadge } from '@/components/ui';
import { useT } from '@/i18n';
import { ApiRequestError } from '@/lib/api';
import { useApiText } from '@/lib/api-text';

/** Building blocks shared by the purchasing screens. */

export function PoStatusBadge({ status }: { status: PoStatus }) {
  const t = useT('purchasing');
  return <StatusBadge status={status} label={t(`orders.statuses.${status}`)} />;
}

export function ActiveBadge({ active }: { active: boolean }) {
  return <StatusBadge status={active ? 'active' : 'inactive'} />;
}

/**
 * API error -> message in the current language. 400 messages come from the server
 * (they name the field or the product) and stay as sent.
 */
export function usePurchasingError() {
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

/** "12,5" -> "12.5" */
export function normaliseDecimal(value: string): string {
  return value.trim().replace(',', '.');
}

/** Today as YYYY-MM-DD in the browser's time zone. */
export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Same rounding as the server (half up, 2 decimals), for the on-screen estimate only. */
export function round2(n: number): number {
  // toPrecision absorbs binary noise: 9.405 * 100 = 940.4999999999999 -> 940.5 -> 941.
  return Math.round(Number((n * 100).toPrecision(12))) / 100;
}

export const linkClass =
  'rounded font-medium text-slate-900 hover:text-mod-purchasing-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

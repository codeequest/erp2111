'use client';

import { useCallback } from 'react';
import type { DeliveryError } from '@erp/shared';
import { useFormat, useT } from '@/i18n';
import { ApiRequestError } from '@/lib/api';
import { useSalesError } from '@/components/sales/shared';

/** Building blocks shared by the delivery note and customer return screens (T9). */

export { DECIMAL, subDecimal, toUnits } from '@/components/receiving/ui';
export { normaliseDecimal, todayIso } from '@/components/purchasing/ui';
export { SalesStatusBadge } from '@/components/sales/shared';

export const linkClass =
  'rounded font-medium text-slate-900 hover:text-mod-sales-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

/** API error → sentence in the current language, with the T9 error codes translated. */
export function useDeliveryError() {
  const t = useT('deliveries');
  const salesError = useSalesError();
  return useCallback(
    (e: unknown): string => {
      if (e instanceof ApiRequestError) {
        const code = (e.body as unknown as Partial<DeliveryError> | undefined)?.code;
        if (code === 'ORDER_NOT_DELIVERABLE') return t('errors.notDeliverable');
        if (code === 'QUANTITY_EXCEEDS_REMAINING') return t('errors.quantityExceedsRemaining');
        if (code === 'ORDER_NOT_RETURNABLE') return t('errors.notReturnable');
        if (code === 'QUANTITY_EXCEEDS_RETURNABLE') return t('errors.quantityExceedsReturnable');
      }
      // 422 stock shortage: the server message names the SKU, kept as sent.
      return salesError(e);
    },
    [t, salesError],
  );
}

/** "PCS" or "BOX of 12" */
export function useUnitLabel() {
  const t = useT('deliveries');
  const f = useFormat();
  return useCallback(
    (unit: { code: string }, factor: string) =>
      Number(factor) === 1 ? unit.code : t('packOf', { unit: unit.code, factor: f.qty(factor) }),
    [t, f],
  );
}

/** Reads one query-string parameter once on mount (pages are client-rendered). */
export function readQuery(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

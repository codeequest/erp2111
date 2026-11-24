'use client';

import type { BillStatus, ThreeWayStatus } from '@erp/shared';
import { StatusBadge, type BadgeTone } from '@/components/ui';
import { useFormat, useT } from '@/i18n';

export { linkClass, normaliseDecimal, round2, todayIso, usePurchasingError as useReceivingError } from '@/components/purchasing/ui';

export const DECIMAL = /^\d{1,14}(\.\d{1,4})?$/;

/** Exact decimal comparison on 4-decimal strings (no float drift): a - b in 1/10000 units. */
export function toUnits(v: string): bigint {
  const [i, d = ''] = v.trim().split('.');
  return BigInt(i || '0') * 10000n + BigInt((d + '0000').slice(0, 4));
}

/** a - b for 4-decimal strings, as a plain string ("6.5"). */
export function subDecimal(a: string, b: string): string {
  const n = toUnits(a) - toUnits(b);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const int = abs / 10000n;
  const frac = (abs % 10000n).toString().padStart(4, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${int}${frac ? `.${frac}` : ''}`;
}

const BILL_TONES: Record<BillStatus, BadgeTone> = {
  DRAFT: 'neutral',
  POSTED: 'validated',
  PARTIALLY_PAID: 'warning',
  PAID: 'paid',
  CANCELLED: 'danger',
};

export function BillStatusBadge({ status }: { status: BillStatus }) {
  const t = useT('receiving');
  return <StatusBadge status={status} tone={BILL_TONES[status]} label={t(`bills.statuses.${status}`)} />;
}

const THREE_WAY_TONES: Record<ThreeWayStatus, BadgeTone> = {
  OVER_BILLED: 'danger',
  PRICE_VARIANCE: 'danger',
  TO_RECEIVE: 'info',
  TO_BILL: 'warning',
  MATCHED: 'success',
};

export function ThreeWayBadge({ status }: { status: ThreeWayStatus }) {
  const t = useT('receiving');
  return <StatusBadge status={status} tone={THREE_WAY_TONES[status]} label={t(`threeWay.statuses.${status}`)} />;
}

/** "PCS" or "BOX of 12" */
export function useUnitLabel() {
  const t = useT('receiving');
  const f = useFormat();
  return (unit: { code: string }, factor: string) =>
    Number(factor) === 1 ? unit.code : t('packOf', { unit: unit.code, factor: f.qty(factor) });
}

/** Bill number, or "Draft" while it has none. */
export function useBillNumber() {
  const t = useT('receiving');
  return (n: string | null) => n ?? t('bills.draftNumber');
}

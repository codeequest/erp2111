'use client';

import { useCallback } from 'react';
import type { InvoiceErrorCode, InvoiceStatus } from '@erp/shared';
import { StatusBadge, type BadgeTone } from '@/components/ui';
import { useT } from '@/i18n';
import { ApiRequestError } from '@/lib/api';
import { useApiText } from '@/lib/api-text';

export { InfoRow, isDecimal, normaliseDecimal } from '@/components/sales/shared';

const TONE: Record<InvoiceStatus, BadgeTone> = {
  DRAFT: 'neutral',
  POSTED: 'validated',
  PARTIALLY_PAID: 'warning',
  PAID: 'paid',
  CANCELLED: 'danger',
};

export function InvoiceStatusBadge({ status, overdue }: { status: InvoiceStatus; overdue?: boolean }) {
  const t = useT('invoicing');
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge status={status} tone={TONE[status]} label={t(`status.${status}`)} />
      {overdue && <StatusBadge status="overdue" tone="danger" label={t('status.overdue')} />}
    </span>
  );
}

const CODES: InvoiceErrorCode[] = [
  'NOTHING_TO_INVOICE',
  'QUANTITY_EXCEEDS_INVOICEABLE',
  'CREDIT_EXCEEDS_REMAINING',
  'NOT_DRAFT',
  'HAS_PAYMENTS',
  'HAS_CREDIT_NOTES',
];

/** API error → sentence in the current language (409 codes are translated, details kept in `detail`). */
export function useInvoiceError() {
  const tc = useT('common');
  const apiText = useApiText();
  const t = useT('invoicing');
  return useCallback(
    (e: unknown): string => {
      if (e instanceof ApiRequestError) {
        const code = (e.body as { code?: InvoiceErrorCode } | undefined)?.code;
        if (code && CODES.includes(code)) return t(`invoices.errors.${code}`);
        if (e.status === 401) return tc('errors.unauthorized');
        if (e.status === 403) return tc('errors.forbidden');
        if (e.status === 404) return tc('errors.notFound');
        if (e.status === 409) return apiText(e, tc('errors.conflict'));
        if (e.status >= 500) return tc('errors.generic');
        return apiText(e, tc('errors.validation'));
      }
      if (e instanceof TypeError) return tc('errors.network');
      return tc('errors.generic');
    },
    [tc, t, apiText],
  );
}

/** Server message of a 409 (names lines / quantities), shown under the translated sentence. */
export function errorDetail(e: unknown): string | undefined {
  return e instanceof ApiRequestError && e.status === 409 ? e.message : undefined;
}

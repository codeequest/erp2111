'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { PaymentErrorCode, PaymentPartnerOption, PaymentPartnerType } from '@erp/shared';
import { Field, Input, Select, Spinner, StatusBadge, type BadgeTone } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api, ApiRequestError } from '@/lib/api';
import { useApiText } from '@/lib/api-text';

const CODES: PaymentErrorCode[] = [
  'DOCUMENT_NOT_OPEN',
  'WRONG_PARTNER',
  'ALLOCATION_EXCEEDS_DUE',
  'ALLOCATIONS_EXCEED_AMOUNT',
  'DUPLICATE_DOCUMENT',
  'PARTNER_INACTIVE',
];

/** API error → sentence in the current language. */
export function usePaymentError() {
  const tc = useT('common');
  const apiText = useApiText();
  const t = useT('payments');
  return useCallback(
    (e: unknown): string => {
      if (e instanceof ApiRequestError) {
        const code = (e.body as { code?: PaymentErrorCode } | undefined)?.code;
        if (code && CODES.includes(code)) return t(`errors.${code}`);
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

const DOC_TONE: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  POSTED: 'validated',
  PARTIALLY_PAID: 'warning',
  PAID: 'paid',
  CANCELLED: 'danger',
};

export function DocStatusBadge({ status }: { status: string }) {
  const t = useT('payments');
  const known = status in DOC_TONE;
  return (
    <StatusBadge
      status={status.toLowerCase()}
      tone={DOC_TONE[status] ?? 'neutral'}
      label={known ? t(`docStatus.${status as 'PAID'}`) : status}
    />
  );
}

/** Link of an invoice / bill detail page. */
export function documentHref(type: string, id: string): string {
  return type === 'SUPPLIER_BILL' || type === 'SUPPLIER_CREDIT_NOTE' ? `/invoicing/bills/${id}` : `/invoicing/invoices/${id}`;
}

/** Amount string → cents (integer), null when not a valid amount with ≤ 2 decimals. */
export function toCents(v: string): number | null {
  const s = v.trim().replace(',', '.');
  if (!/^\d{1,14}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export const fromCents = (c: number) => (c / 100).toFixed(2);

export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Partner picker: a search box and a select of up to 20 active customers / suppliers
 * (with their open balance). Calls onChange with the chosen option (or null).
 */
export function PartnerPicker({
  partnerType,
  value,
  onChange,
  error,
  required,
  initial,
}: {
  partnerType: PaymentPartnerType;
  value: string;
  onChange: (p: PaymentPartnerOption | null) => void;
  error?: string;
  required?: boolean;
  /** Option to keep in the list (e.g. preselected from the URL). */
  initial?: PaymentPartnerOption | null;
}) {
  const t = useT('payments');
  const f = useFormat();
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<PaymentPartnerOption[]>([]);

  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(() => {
      const params = new URLSearchParams({ partnerType });
      if (search.trim()) params.set('search', search.trim());
      api<PaymentPartnerOption[]>(`/invoicing/payments/partner-options?${params}`)
        .then((res) => !cancelled && setOptions(res))
        .catch(() => !cancelled && setOptions([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [partnerType, search]);

  const list = initial && !options.some((o) => o.id === initial.id) ? [initial, ...options] : options;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t('form.partnerSearch')}>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('form.partnerSearchPlaceholder')}
            className="ps-9"
          />
        </div>
      </Field>
      <Field label={t(`partnerType.${partnerType}`)} required={required} error={error}>
        <Select
          value={value}
          onChange={(e) => onChange(list.find((o) => o.id === e.target.value) ?? null)}
        >
          <option value="">{list.length ? t('form.choosePartner') : t('form.noPartner')}</option>
          {list.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({o.code}){Number(o.openBalance) > 0 ? ` · ${t('form.openBalance', { amount: f.money(o.openBalance) })}` : ''}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

/** Suspense fallback with a translated label. */
export function PageSpinner() {
  const tc = useT('common');
  return <Spinner label={tc('labels.loading')} className="py-16" />;
}

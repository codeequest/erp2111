/**
 * Locale-aware formatting (Intl). Every function keeps its old signature and
 * takes an optional `locale` last; without it, the current UI language is used
 * (set by <I18nProvider>). Arabic keeps Latin digits (ar-u-nu-latn), like the PDFs.
 * In components, prefer `const f = useFormat()` (re-renders on language change).
 */
import { DEFAULT_LOCALE, intlLocale, type Locale } from '@/i18n/config';

let currentLocale: Locale = DEFAULT_LOCALE;

/** Called by the I18nProvider whenever the language changes. */
export function setFormatLocale(locale: Locale): void {
  currentLocale = locale;
}

export function getFormatLocale(): Locale {
  return currentLocale;
}

type Num = string | number | null | undefined;
type DateInput = string | number | Date | null | undefined;

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function numberFormat(locale: Locale, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const id = `n|${locale}|${JSON.stringify(options)}`;
  let f = cache.get(id) as Intl.NumberFormat | undefined;
  if (!f) {
    f = new Intl.NumberFormat(intlLocale(locale), options);
    cache.set(id, f);
  }
  return f;
}

function dateFormat(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const id = `d|${locale}|${JSON.stringify(options)}`;
  let f = cache.get(id) as Intl.DateTimeFormat | undefined;
  if (!f) {
    f = new Intl.DateTimeFormat(intlLocale(locale), options);
    cache.set(id, f);
  }
  return f;
}

function toNumber(value: Num): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Formats a decimal string from the API, e.g. "1234.5" → "1,234.50" (en) / "1 234,50" (fr). */
export function formatMoney(value: Num, locale: Locale = currentLocale): string {
  if (value == null) return '—';
  const n = toNumber(value);
  if (n == null) return String(value);
  return numberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
}

/** Amount with a currency code, e.g. formatCurrency("12.5", "EUR") → "12,50 €" (fr). */
export function formatCurrency(value: Num, currency: string, locale: Locale = currentLocale): string {
  if (value == null) return '—';
  const n = toNumber(value);
  if (n == null) return String(value);
  try {
    return numberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2 }).format(n);
  } catch {
    return `${formatMoney(n, locale)} ${currency}`;
  }
}

/** Formats a quantity: no forced decimals, up to 4. */
export function formatQty(value: Num, locale: Locale = currentLocale): string {
  if (value == null) return '—';
  const n = toNumber(value);
  if (n == null) return String(value);
  return numberFormat(locale, { maximumFractionDigits: 4 }).format(n);
}

/** Plain number with optional Intl options. */
export function formatNumber(
  value: Num,
  options: Intl.NumberFormatOptions = {},
  locale: Locale = currentLocale,
): string {
  const n = toNumber(value);
  if (n == null) return value == null ? '—' : String(value);
  return numberFormat(locale, options).format(n);
}

/** 0.2 → "20 %" (fr) / "20%" (en). Pass `fromPercent` when the value is already 20. */
export function formatPercent(
  value: Num,
  fromPercent = false,
  locale: Locale = currentLocale,
): string {
  const n = toNumber(value);
  if (n == null) return value == null ? '—' : String(value);
  return numberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(
    fromPercent ? n / 100 : n,
  );
}

/** Date only by default, e.g. "23 Nov 2026" / "23 nov. 2026". */
export function formatDate(
  value: DateInput,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
  locale: Locale = currentLocale,
): string {
  if (value == null || value === '') return '—';
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : dateFormat(locale, options).format(d);
}

export function formatDateTime(iso: DateInput, locale: Locale = currentLocale): string {
  return formatDate(iso, { dateStyle: 'medium', timeStyle: 'short' }, locale);
}

/** All formatters bound to one locale (see useFormat in @/i18n). */
export function createFormatters(locale: Locale) {
  return {
    locale,
    money: (v: Num) => formatMoney(v, locale),
    currency: (v: Num, currency: string) => formatCurrency(v, currency, locale),
    qty: (v: Num) => formatQty(v, locale),
    number: (v: Num, options?: Intl.NumberFormatOptions) => formatNumber(v, options, locale),
    percent: (v: Num, fromPercent?: boolean) => formatPercent(v, fromPercent, locale),
    date: (v: DateInput, options?: Intl.DateTimeFormatOptions) => formatDate(v, options, locale),
    dateTime: (v: DateInput) => formatDateTime(v, locale),
  };
}

export type Formatters = ReturnType<typeof createFormatters>;

/**
 * Locale settings shared by the server (app/layout.tsx) and the client.
 * No 'use client' here: this file must stay importable from server components.
 */
export const LOCALES = ['en', 'fr', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'fr';
export const LOCALE_COOKIE = 'erp_locale';
export const LOCALE_STORAGE_KEY = 'erp_locale';

export type Direction = 'ltr' | 'rtl';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function localeDir(locale: Locale): Direction {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

/**
 * BCP 47 tag used with Intl. Arabic keeps Latin digits (ar-u-nu-latn) so
 * figures on screen match the PDFs.
 */
export function intlLocale(locale: Locale): string {
  switch (locale) {
    case 'ar':
      return 'ar-u-nu-latn';
    case 'fr':
      return 'fr-FR';
    default:
      return 'en-GB';
  }
}

/** Picks the first supported language from a list like navigator.languages or Accept-Language. */
export function matchLocale(candidates: readonly (string | null | undefined)[]): Locale | null {
  for (const c of candidates) {
    if (!c) continue;
    const base = c.trim().toLowerCase().split(/[-_;]/)[0];
    if (isLocale(base)) return base;
  }
  return null;
}

/** Parses an Accept-Language header into tags ordered by preference. */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.find((p) => p.trim().startsWith('q='));
      return { tag: tag.trim(), q: q ? Number(q.trim().slice(2)) || 0 : 1 };
    })
    .filter((x) => x.tag && x.tag !== '*')
    .sort((a, b) => b.q - a.q)
    .map((x) => x.tag);
}

/** Native names, shown as-is in the language switcher (with a matching lang attribute). */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français', ar: 'عربي' };
export const LOCALE_SHORT: Record<Locale, string> = { en: 'EN', fr: 'FR', ar: 'ع' };

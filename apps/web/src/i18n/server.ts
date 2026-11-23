/** Server-only helpers (they read request cookies / headers). */
import { cookies, headers } from 'next/headers';
import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  matchLocale,
  parseAcceptLanguage,
  type Locale,
} from './config';
import type { Namespace } from './messages';
import { translate, type TranslateVars } from './translate';

/** Locale of the current request: cookie erp_locale, else Accept-Language, else fr. */
export async function getRequestLocale(): Promise<{ locale: Locale; fromCookie: boolean }> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(value)) return { locale: value, fromCookie: true };
  const fromHeader = matchLocale(parseAcceptLanguage((await headers()).get('accept-language')));
  return { locale: fromHeader ?? DEFAULT_LOCALE, fromCookie: false };
}

/** Server-side translation (e.g. generateMetadata): const t = await getServerT('auth'). */
export async function getServerT(ns: Namespace) {
  const { locale } = await getRequestLocale();
  return (key: string, vars?: TranslateVars) => translate(locale, ns, key, vars);
}

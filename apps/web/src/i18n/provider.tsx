'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createFormatters, setFormatLocale, type Formatters } from '@/lib/format';
import {
  isLocale,
  LOCALE_COOKIE,
  LOCALE_STORAGE_KEY,
  localeDir,
  matchLocale,
  type Direction,
  type Locale,
} from './config';
import type { MessageKey } from './define';
import type { Namespace, NamespaceTree } from './messages';
import { lookupMessage, type TranslateVars } from './translate';

interface I18nContextValue {
  locale: Locale;
  dir: Direction;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readStorage(): string | null {
  try {
    return window.localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function persist(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* private mode: the cookie is enough */
  }
}

function applyToDocument(locale: Locale) {
  const html = document.documentElement;
  html.lang = locale;
  html.dir = localeDir(locale);
}

/**
 * Holds the UI language. `initialLocale` comes from the server (cookie, else
 * Accept-Language, else fr) so <html lang dir> is right on the first paint.
 * Without a cookie, the browser choice (localStorage, then navigator.languages)
 * is applied after mount and saved.
 */
export function I18nProvider({
  initialLocale,
  fromCookie,
  children,
}: {
  initialLocale: Locale;
  fromCookie: boolean;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  // Formatting functions called outside hooks follow the current language.
  setFormatLocale(locale);

  const setLocale = useCallback((next: Locale) => {
    if (!isLocale(next)) return;
    setFormatLocale(next);
    setLocaleState(next);
    applyToDocument(next);
    persist(next);
  }, []);

  useEffect(() => {
    if (fromCookie) return;
    const stored = readStorage();
    const preferred = isLocale(stored)
      ? stored
      : (matchLocale(navigator.languages?.length ? navigator.languages : [navigator.language]) ??
        initialLocale);
    setLocale(preferred);
  }, [fromCookie, initialLocale, setLocale]);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, dir: localeDir(locale), setLocale }),
    [locale, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** { locale, dir, setLocale } */
export function useLocale(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useLocale must be used inside <I18nProvider>');
  return ctx;
}

type CommonKey = `common:${MessageKey<NamespaceTree<'common'>>}`;
export type TKey<N extends Namespace> =
  | MessageKey<NamespaceTree<N>>
  | (N extends 'common' ? never : CommonKey);

export interface TFunction<N extends Namespace> {
  /** Typed key of the namespace (or `common:<key>`), with `{var}` interpolation. */
  (key: TKey<N>, vars?: TranslateVars): string;
  /** Untyped lookup for keys built at runtime; returns `fallback` (or the key) when missing. */
  raw: (key: string, vars?: TranslateVars, fallback?: string) => string;
  /** True when the key exists (in the current language or in English). */
  has: (key: string) => boolean;
  locale: Locale;
}

/**
 * const t = useT('products');
 * t('list.title', { count: 3 });   // namespace key (+ plural form chosen by `count`)
 * t('common:actions.save');         // shared vocabulary
 */
export function useT<N extends Namespace>(ns: N): TFunction<N> {
  const { locale } = useLocale();
  return useMemo(() => {
    const raw = (key: string, vars?: TranslateVars, fallback?: string) =>
      lookupMessage(locale, ns, key, vars) ?? fallback ?? key;
    const t = ((key: string, vars?: TranslateVars) => raw(key, vars)) as unknown as TFunction<N>;
    t.raw = raw;
    t.has = (key: string) => lookupMessage(locale, ns, key) !== undefined;
    t.locale = locale;
    return t;
  }, [locale, ns]);
}

/** Formatters bound to the current language: const f = useFormat(); f.money('12.5') */
export function useFormat(): Formatters {
  const { locale } = useLocale();
  return useMemo(() => createFormatters(locale), [locale]);
}

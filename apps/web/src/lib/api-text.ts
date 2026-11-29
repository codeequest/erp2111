import { useCallback } from 'react';
import { useLocale } from '@/i18n/provider';
import { translateApiText } from '@/i18n/api-errors';
import type { ApiRequestError } from './api';

/**
 * Text of an API error in the UI language. Known API sentences are translated (see
 * i18n/api-errors.ts); an unknown one shows `fallback` with the server text as detail,
 * so French / Arabic users never get a bare English sentence.
 */
export function useApiText() {
  const { locale } = useLocale();
  return useCallback(
    (e: ApiRequestError, fallback: string): string => {
      const translated = translateApiText(e.body?.message as string | string[] | undefined, locale);
      if (translated) return translated;
      if (!e.message) return fallback;
      return locale === 'en' ? e.message : `${fallback} (${e.message})`;
    },
    [locale],
  );
}

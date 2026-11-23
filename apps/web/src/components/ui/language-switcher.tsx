'use client';

import clsx from 'clsx';
import { Languages } from 'lucide-react';
import { LOCALE_NAMES, LOCALE_SHORT, LOCALES } from '@/i18n/config';
import { useLocale, useT } from '@/i18n/provider';
import { Menu, MenuItem } from './menu';

/**
 * Language menu (English / Français / عربي). Changes lang + dir without a reload;
 * the choice is saved in the erp_locale cookie and localStorage.
 * `compact`: icon only (login page).
 */
export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale } = useLocale();
  const tc = useT('common');
  return (
    <Menu
      label={`${tc('language.change')} (${LOCALE_NAMES[locale]})`}
      buttonClassName={clsx(
        'inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm text-slate-700 hover:bg-slate-100',
        compact && 'w-10 justify-center px-0',
      )}
      buttonContent={
        <>
          <Languages aria-hidden className="size-4" />
          {!compact && (
            <span className="hidden font-medium sm:inline" lang={locale}>
              {LOCALE_SHORT[locale]}
            </span>
          )}
        </>
      }
    >
      {LOCALES.map((l) => (
        <MenuItem key={l} lang={l} checked={l === locale} onSelect={() => setLocale(l)}>
          {LOCALE_NAMES[l]}
        </MenuItem>
      ))}
    </Menu>
  );
}

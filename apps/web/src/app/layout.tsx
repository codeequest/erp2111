import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { AuthProvider } from '@/lib/auth';
import { I18nProvider } from '@/i18n/provider';
import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  localeDir,
  matchLocale,
  parseAcceptLanguage,
} from '@/i18n/config';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'ERP', template: '%s · ERP' },
  description: 'Inventory, purchasing, sales and invoicing',
};

/**
 * The language is read on the server (cookie erp_locale, else Accept-Language,
 * else fr) so <html lang dir> is correct on the first paint — no RTL flash.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieValue = (await cookies()).get(LOCALE_COOKIE)?.value;
  const fromCookie = isLocale(cookieValue);
  const locale = fromCookie
    ? cookieValue
    : (matchLocale(parseAcceptLanguage((await headers()).get('accept-language'))) ??
      DEFAULT_LOCALE);

  return (
    <html lang={locale} dir={localeDir(locale)}>
      <body>
        <I18nProvider initialLocale={locale} fromCookie={fromCookie}>
          <AuthProvider>
            <ToastProvider>{children}</ToastProvider>
          </AuthProvider>
        </I18nProvider>
      </body>
    </html>
  );
}

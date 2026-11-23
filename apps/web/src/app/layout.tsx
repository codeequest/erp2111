import type { Metadata } from 'next';
import { AuthProvider } from '@/lib/auth';
import { I18nProvider } from '@/i18n/provider';
import { localeDir } from '@/i18n/config';
import { getRequestLocale } from '@/i18n/server';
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
  const { locale, fromCookie } = await getRequestLocale();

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

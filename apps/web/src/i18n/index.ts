/**
 * i18n — no dependency.
 *   const t = useT('products'); t('list.title', { count })
 *   const tc = useT('common');  tc('actions.save')   — or t('common:actions.save')
 *   const { locale, setLocale, dir } = useLocale();
 *   const f = useFormat(); f.money('1234.5'); f.date(iso)
 * Dictionaries: messages/<ns>.ts → defineMessages({ en, fr, ar }); English is the type reference.
 */
export {
  I18nProvider,
  useFormat,
  useLocale,
  useT,
  type TFunction,
  type TKey,
} from './provider';
export {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_NAMES,
  LOCALE_SHORT,
  LOCALES,
  intlLocale,
  isLocale,
  localeDir,
  type Direction,
  type Locale,
} from './config';
export type { Namespace } from './messages';

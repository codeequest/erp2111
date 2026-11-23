/**
 * Pure translation engine (no React), usable from server code and tests.
 * Lookup order: locale → English → the key itself.
 * Plurals: with a numeric `count`, `key_<rule>` (Intl.PluralRules) then `key_other` then `key`.
 * Interpolation: `{name}` is replaced by vars.name (numbers are formatted for the locale).
 */
import { intlLocale, type Locale } from './config';
import type { MessageTree } from './define';
import { MESSAGES, type Namespace } from './messages';

export type TranslateVars = Record<string, string | number | null | undefined>;

function getPath(tree: MessageTree | undefined, key: string): string | undefined {
  let node: string | MessageTree | undefined = tree;
  for (const part of key.split('.')) {
    if (node == null || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

const pluralRules = new Map<Locale, Intl.PluralRules>();
const numberFormats = new Map<Locale, Intl.NumberFormat>();

function pluralRule(locale: Locale, count: number): string {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(intlLocale(locale));
    pluralRules.set(locale, rules);
  }
  return rules.select(count);
}

function lookup(tree: MessageTree | undefined, key: string, locale: Locale, count: unknown) {
  if (typeof count === 'number') {
    // An explicit `_zero` form ("No items") wins when the dictionary provides it.
    const forms = count === 0 ? ['zero', pluralRule(locale, 0), 'other'] : [pluralRule(locale, count), 'other'];
    for (const form of forms) {
      const hit = getPath(tree, `${key}_${form}`);
      if (hit !== undefined) return hit;
    }
  }
  return getPath(tree, key);
}

function interpolate(template: string, locale: Locale, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name];
    if (value == null) return match;
    if (typeof value === 'number') {
      let nf = numberFormats.get(locale);
      if (!nf) {
        nf = new Intl.NumberFormat(intlLocale(locale));
        numberFormats.set(locale, nf);
      }
      return nf.format(value);
    }
    return value;
  });
}

/** Returns undefined when the key exists in no language (used by `t.has`). */
export function lookupMessage(
  locale: Locale,
  ns: Namespace,
  key: string,
  vars?: TranslateVars,
): string | undefined {
  let namespace: Namespace = ns;
  let path = key;
  const colon = key.indexOf(':');
  if (colon > 0) {
    namespace = key.slice(0, colon) as Namespace;
    path = key.slice(colon + 1);
  }
  const dict = MESSAGES[namespace] as unknown as Record<Locale, MessageTree> | undefined;
  if (!dict) return undefined;
  const count = vars?.count;
  const message =
    lookup(dict[locale], path, locale, count) ?? lookup(dict.en, path, 'en', count);
  return message === undefined ? undefined : interpolate(message, locale, vars);
}

export function translate(
  locale: Locale,
  ns: Namespace,
  key: string,
  vars?: TranslateVars,
): string {
  return lookupMessage(locale, ns, key, vars) ?? key;
}

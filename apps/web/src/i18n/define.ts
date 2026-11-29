/**
 * Typing helpers for the dictionaries. English is the reference: French and
 * Arabic must have exactly the same keys (the compiler reports missing ones).
 */
export interface MessageTree {
  [key: string]: string | MessageTree;
}

/**
 * Same shape as T, every leaf a string. Extra plural forms are allowed
 * (Arabic needs `_zero`, `_two`, `_few`, `_many` where English only has `_one`/`_other`).
 */
export type Translation<T> = {
  [K in keyof T]: T[K] extends string ? string : Translation<T[K]>;
} & { [plural: `${string}_${PluralSuffix}`]: string };

export interface NamespaceMessages<T extends MessageTree> {
  en: T;
  fr: Translation<T>;
  ar: Translation<T>;
}

/** Declares a namespace: `export default defineMessages({ en: {...}, fr: {...}, ar: {...} })`. */
export function defineMessages<T extends MessageTree>(messages: {
  en: T;
  fr: NoInfer<Translation<T>>;
  ar: NoInfer<Translation<T>>;
}): NamespaceMessages<T> {
  return messages;
}

const PLURAL_SUFFIXES = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
type PluralSuffix = (typeof PLURAL_SUFFIXES)[number];

/** Dot paths of every leaf: { a: { b: '' } } → 'a.b'. */
export type Paths<T> = T extends string
  ? never
  : {
      [K in keyof T & string]: T[K] extends string ? K : `${K}.${Paths<T[K]>}`;
    }[keyof T & string];

/** 'list.count_one' | 'list.count_other' also allows 'list.count' (plural lookup). */
type StripPlural<P> = P extends `${infer Base}_${PluralSuffix}` ? Base : never;

export type MessageKey<T> = Paths<T> | StripPlural<Paths<T>>;

export { PLURAL_SUFFIXES };

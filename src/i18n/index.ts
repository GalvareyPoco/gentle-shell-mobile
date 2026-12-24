import { useMemo, useSyncExternalStore } from 'react';

import { lookup, type TextKey } from './catalog';
import type { Language } from './locale';
import { getLanguage, subscribeLanguage } from './store';

export type { TextKey } from './catalog';

export type PluralKey = PluralBase<TextKey>;
type PluralBase<K> = K extends `${infer B}.one` ? (`${B}.other` extends TextKey ? B : never) : never;

export type Params = Readonly<Record<string, string | number>> | string | number;

function fillOnce(text: string, named: Readonly<Record<string, string | number>>, positional?: string | number): string {
  return text.replace(/\{([A-Za-z_][A-Za-z0-9_]*)?\}/g, (whole, name: string | undefined) => {
    const value = name === undefined ? positional : named[name];
    return value === undefined ? whole : String(value);
  });
}

function fill(text: string, params?: Params): string {
  if (params === undefined) return text;
  if (typeof params === 'string' || typeof params === 'number') return text.split('{}').join(String(params));
  return fillOnce(text, params);
}

export function translate(language: Language, key: TextKey, params?: Params): string {
  return fill(lookup(language, key) ?? key, params);
}

export function translatePlural(language: Language, key: PluralKey, count: number, params?: Readonly<Record<string, string | number>>): string {
  const form = `${key}.${count === 1 ? 'one' : 'other'}`;
  return fillOnce(lookup(language, form) ?? form, { n: count, ...params }, count);
}

export function textOr(key: string, fallback: string): string {
  return lookup(getLanguage(), key) ?? fallback;
}

export interface Translate {
  (key: TextKey, params?: Params): string;
  n(key: PluralKey, count: number, params?: Readonly<Record<string, string | number>>): string;
  readonly language: Language;
}

function bound(language: Language): Translate {
  const fn = ((key: TextKey, params?: Params) => translate(language, key, params)) as Translate & { language: Language };
  fn.n = (key, count, params) => translatePlural(language, key, count, params);
  fn.language = language;
  return fn;
}

const BOUND: Record<Language, Translate> = { en: bound('en'), es: bound('es'), zh: bound('zh') };

export const t: Translate = (() => {
  const fn = ((key: TextKey, params?: Params) => translate(getLanguage(), key, params)) as Translate;
  fn.n = (key, count, params) => translatePlural(getLanguage(), key, count, params);
  Object.defineProperty(fn, 'language', { get: getLanguage });
  return fn;
})();

export function useLanguage(): Language {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
}

/**
 * `t` for a component: bound to the active language and a new function when it changes, so memos
 * that list it in their dependencies recompute.
 */
export function useT(): Translate {
  const language = useLanguage();
  return useMemo(() => BOUND[language], [language]);
}

export { lookup } from './catalog';
export { formatClock, formatCount, formatDay, formatMonth, formatRelative, formatShortDate } from './format';
export { DEFAULT_LANGUAGE, LANGUAGES, normalizeLanguage, type Language, type LanguagePreference } from './locale';
export { chooseLanguage, getLanguage, getPreference, startWithLanguage, subscribeLanguage } from './store';

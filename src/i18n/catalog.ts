import en from './locales/en.json';
import es from './locales/es.json';
import { DEFAULT_LANGUAGE, type Language } from './locale';

export type TextKey = keyof typeof en;

export const CATALOGS: Record<Language, Readonly<Record<string, string>>> = { en, es };

export function lookup(language: Language, key: string): string | undefined {
  for (const code of [language, DEFAULT_LANGUAGE]) {
    const text = CATALOGS[code][key];
    if (typeof text === 'string' && text !== '') return text;
  }
  return undefined;
}

import type { KeyValueStorage } from '../machines/store';
import { DEFAULT_LANGUAGE, readPreference, resolveLanguage, systemLocale, type Language, type LanguagePreference } from './locale';

export const LANGUAGE_KEY = 'gentle-shell-mobile/language/v1';

let preference: LanguagePreference = 'system';
let language: Language = DEFAULT_LANGUAGE;
let readSystem: () => string = systemLocale;
const listeners = new Set<() => void>();

export function getLanguage(): Language {
  return language;
}

export function getPreference(): LanguagePreference {
  return preference;
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function apply(next: LanguagePreference) {
  preference = next;
  const resolved = resolveLanguage(next, readSystem);
  if (resolved === language) return;
  language = resolved;
  for (const l of [...listeners]) l();
}

export async function loadPreference(storage: KeyValueStorage): Promise<LanguagePreference> {
  try {
    return readPreference(await storage.getItem(LANGUAGE_KEY));
  } catch {
    return 'system';
  }
}

export async function startWithLanguage(storage: KeyValueStorage, system: () => string = systemLocale): Promise<Language> {
  readSystem = system;
  apply(await loadPreference(storage));
  return language;
}

export async function chooseLanguage(storage: KeyValueStorage, next: LanguagePreference): Promise<void> {
  apply(next);
  await storage.setItem(LANGUAGE_KEY, next);
}

export function setLanguageForTest(next: LanguagePreference, system: () => string = () => ''): void {
  readSystem = system;
  apply(next);
}

export function resetLanguageForTest(): void {
  readSystem = systemLocale;
  preference = 'system';
  if (language !== DEFAULT_LANGUAGE) {
    language = DEFAULT_LANGUAGE;
    for (const l of [...listeners]) l();
  }
}

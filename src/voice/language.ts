import { systemLocale, type Language } from '../i18n/locale';

const DEFAULT_TAG: Record<string, string> = { en: 'en-US', es: 'es-ES' };

export function recognitionLanguage(app: Language, system: string = systemLocale()): string {
  return inRegion(app, system);
}

function inRegion(language: string, system: string): string {
  const tag = system.trim().replace(/_/g, '-');
  const [primary, region] = tag.split('-');
  if (region && primary?.toLowerCase() === language) return tag;
  return DEFAULT_TAG[language] ?? language;
}

export function dictationLanguage(choice: string, app: Language, system: string = systemLocale()): string {
  if (choice === 'app' || !choice) return recognitionLanguage(app, system);
  const language = choice.split(/[-_]/)[0]!.toLowerCase();
  return inRegion(language, system);
}

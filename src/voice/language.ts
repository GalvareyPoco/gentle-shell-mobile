import type { Language } from '../i18n/locale';

export function dictationLanguage(choice: string, app: Language): string {
  return choice === 'app' ? app : choice;
}

import { parseTheme } from '../theme/palette';
import { DEFAULT_THEME, themeNamed } from '../theme/themes';

export function notificationColor(theme: string): string {
  const file = themeNamed(theme) ?? themeNamed(DEFAULT_THEME)!;
  return parseTheme(file).accent.toLowerCase();
}

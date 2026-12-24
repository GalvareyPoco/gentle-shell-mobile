import { parseBackdrop } from '../theme/backdrop';
import { contrast, parseTheme } from '../theme/palette';
import { DEFAULT_THEME, themeNamed } from '../theme/themes';

const PILL_TEXT = '#FFFFFF';
const PILL_CONTRAST = { least: 4, most: 9.5 };

const fileOf = (theme: string) => themeNamed(theme) ?? themeNamed(DEFAULT_THEME)!;

export function notificationColor(theme: string): string {
  return parseTheme(fileOf(theme)).accent.toLowerCase();
}

/** The scene's lightest colour that white text reads on and that still shows on a dark status bar; else the accent. */
export function pillColor(theme: string): string {
  const readable = (parseBackdrop(fileOf(theme))?.sky ?? [])
    .map((color) => ({ color, ratio: contrast(color, PILL_TEXT) }))
    .filter(({ ratio }) => ratio >= PILL_CONTRAST.least && ratio <= PILL_CONTRAST.most)
    .sort((a, b) => a.ratio - b.ratio);
  return readable[0]?.color.toLowerCase() ?? notificationColor(theme);
}

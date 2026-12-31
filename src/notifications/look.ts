import type { LiveColors } from '../../modules/gentle-unifiedpush';
import { parseBackdrop } from '../theme/backdrop';
import { contrast, parseTheme, readable } from '../theme/palette';
import { DEFAULT_THEME, themeNamed } from '../theme/themes';

const PILL_TEXT = '#FFFFFF';
const PILL_CONTRAST = { least: 4, most: 9.5 };

const fileOf = (theme: string) => themeNamed(theme) ?? themeNamed(DEFAULT_THEME)!;

export function notificationColor(theme: string): string {
  return parseTheme(fileOf(theme)).accent.toLowerCase();
}

export function pillColor(theme: string): string {
  const vivid = (parseBackdrop(fileOf(theme))?.sky ?? [])
    .map((color) => ({ color, ratio: contrast(color, PILL_TEXT) }))
    .filter(({ ratio }) => ratio >= PILL_CONTRAST.least && ratio <= PILL_CONTRAST.most)
    .sort((a, b) => a.ratio - b.ratio);
  return vivid[0]?.color.toLowerCase() ?? notificationColor(theme);
}

export function liveColors(theme: string): LiveColors {
  const { warning, danger, success } = parseTheme(fileOf(theme));
  return {
    colorNeeds: warning.toLowerCase(),
    colorFailed: danger.toLowerCase(),
    colorWorking: notificationColor(theme),
    colorDone: success.toLowerCase(),
    colorNeedsPill: readable(warning, [PILL_TEXT], PILL_CONTRAST.least).toLowerCase(),
  };
}

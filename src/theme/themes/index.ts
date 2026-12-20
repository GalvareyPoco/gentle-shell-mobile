import type { PiTheme } from '../gentlemanCute';
import clayLight from './Clay-Light.json';
import clay from './Clay.json';
import { EXAMPLE_THEMES } from './examples.generated';
import gentle from './Gentle.json';
import gentlemanCute from './Gentleman-Cute.json';
import gentlemanSexy from './Gentleman-Sexy.json';
import studioLight from './Studio-Light.json';
import studio from './Studio.json';

export const GENTLE_THEMES: readonly PiTheme[] = [gentlemanCute, gentlemanSexy, gentle, studio, studioLight, clay, clayLight] as PiTheme[];

/** Every theme the phone offers: the seven, then the animated examples. */
export const THEMES: readonly PiTheme[] = [...GENTLE_THEMES, ...EXAMPLE_THEMES];

export const DEFAULT_THEME = 'Gentleman-Cute';

export function themeNamed(name: string): PiTheme | undefined {
  return THEMES.find((t) => t.name === name);
}

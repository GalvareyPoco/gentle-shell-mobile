import { MemoryStorage } from '../../machines/store';
import {
  APPEARANCE_KEY,
  DEFAULT_APPEARANCE,
  applyAppearance,
  biggerSize,
  current,
  loadAppearance,
  readAppearance,
  saveAppearance,
  smallerSize,
  startWithTheme,
  statusBarStyle,
} from '../appearance';
import { colors } from '../colors';
import { contrast, derivePalette, palette, parseTheme } from '../palette';
import { GENTLE_THEMES, themeNamed } from '../themes';
import { type } from '../tokens';

type Json = { name: string; vars: Record<string, string>; colors: Record<string, string>; export?: Record<string, string> };

// eslint-disable-next-line @typescript-eslint/no-require-imports
const json = (file: string): Json => require(`../themes/${file}.json`) as Json;

/** A `colors` entry of the file, resolved through its `vars`, upper case. */
function role(file: Json, key: string): string {
  let value: string | undefined = file.colors[key];
  for (let i = 0; value && !value.startsWith('#') && i < 8; i++) value = file.vars[value];
  return (value ?? '').toUpperCase();
}

const FILES = ['Gentleman-Cute', 'Gentleman-Sexy', 'Gentle', 'Studio', 'Studio-Light', 'Clay', 'Clay-Light'];

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

describe('the bundled themes', () => {
  it('are the desktop’s seven, in its order, each named as its file says', () => {
    expect(GENTLE_THEMES.map((t) => t.name)).toEqual(FILES.map((f) => json(f).name));
    expect(GENTLE_THEMES.map((t) => t.name)).toEqual(['Gentleman-Cute', 'Gentleman-Sexy', 'Gentle', 'Studio', 'Studio Light', 'Clay', 'Clay Light']);
  });

  it.each(FILES)('%s: the key roles come from its JSON (bg, text, accent, border, user bubble)', (file) => {
    const theme = json(file);
    const roles = parseTheme(theme);
    const bg = (theme.vars[theme.export?.pageBg ?? 'bg'] ?? theme.vars.bg).toUpperCase();
    expect(roles.bg).toBe(bg);
    expect(roles.fg).toBe(role(theme, 'text'));
    expect(roles.accent).toBe(role(theme, 'accent'));
    expect(roles.border).toBe(role(theme, 'border'));
    expect(roles.raised).toBe(role(theme, 'userMessageBg'));
    expect(roles.light).toBe(file.endsWith('Light'));
    // The palette derives without throwing; the user bubble and the strong border are the file's.
    const derived = derivePalette(roles);
    expect(derived.raised).toBe(role(theme, 'userMessageBg'));
    expect(derived.borderStrong).toBe(role(theme, 'border'));
    // Contrast nudging: the text reads on every backing at AA.
    for (const backing of [derived.panel, derived.surface, derived.popover, derived.raised, derived.well]) {
      expect(contrast(derived.fg, backing)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(derived.muted, backing)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('finds a theme by its name and falls back to none for an unknown one', () => {
    expect(themeNamed('Studio Light')?.name).toBe('Studio Light');
    expect(themeNamed('Nope')).toBeUndefined();
  });
});

describe('the stored appearance', () => {
  it('reads what was saved and keeps unknown or broken values at their defaults', () => {
    expect(readAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(readAppearance('not json')).toEqual(DEFAULT_APPEARANCE);
    expect(readAppearance(JSON.stringify({ theme: 'Clay', interfaceSize: 120, panelBorders: 'theme' }))).toEqual({ ...DEFAULT_APPEARANCE, theme: 'Clay', interfaceSize: 120, panelBorders: 'theme' });
    expect(readAppearance(JSON.stringify({ theme: 'Nope', interfaceSize: 400, panelBorders: 'pink' }))).toEqual({ ...DEFAULT_APPEARANCE, interfaceSize: 150 });
  });

  it('steps the interface size as the desktop does (80–150, 10 at a time)', () => {
    expect(biggerSize(100)).toBe(110);
    expect(smallerSize(100)).toBe(90);
    expect(biggerSize(150)).toBe(150);
    expect(smallerSize(80)).toBe(80);
    expect(biggerSize(125)).toBe(130);
    expect(smallerSize(125)).toBe(120);
  });

  it('saves and loads it under its own key', async () => {
    const storage = new MemoryStorage();
    const chosen = { ...DEFAULT_APPEARANCE, theme: 'Studio Light', interfaceSize: 110, panelBorders: 'off' as const };
    await saveAppearance(storage, chosen);
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!)).toEqual({ version: 2, ...chosen });
    expect(await loadAppearance(storage)).toEqual(chosen);
  });

  it('loads the default when storage fails', async () => {
    const broken = { getItem: () => Promise.reject(new Error('no')), setItem: () => Promise.resolve() };
    expect(await loadAppearance(broken)).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('the initializer', () => {
  it('fills the exported colors and palette in place, keeping their shapes', () => {
    const colorsRef = colors;
    const paletteRef = palette;
    const keys = Object.keys(colors).sort();
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Studio Light' });
    expect(colors).toBe(colorsRef);
    expect(palette).toBe(paletteRef);
    expect(Object.keys(colors).sort()).toEqual(keys);
    expect(colors.bg).toBe('#F7F6F3');
    expect(colors.raised).toBe('#EBE9E4');
    expect(colors.borderStrong).toBe('#D6D3CC');
    expect(palette.raised).toBe('#EBE9E4');
    expect(current.theme).toBe('Studio Light');
    expect(current.light).toBe(true);
  });

  it('a light theme flips the status bar to dark text; a dark one keeps it light', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Clay Light' });
    expect(statusBarStyle()).toBe('dark');
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Gentleman-Sexy' });
    expect(statusBarStyle()).toBe('light');
  });

  it('scales the type tokens by the interface size', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, interfaceSize: 120 });
    expect(type.body).toBeCloseTo(16.8);
    expect(type.tab).toBeCloseTo(15);
    applyAppearance(DEFAULT_APPEARANCE);
    expect(type.body).toBe(14);
    expect(type.mono).toBe(13);
  });

  it('draws the panel edge as chosen: off, the theme’s strong border, or the neutral line', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, panelBorders: 'off' });
    expect(colors.panelEdge).toBe('transparent');
    applyAppearance({ ...DEFAULT_APPEARANCE, panelBorders: 'theme' });
    expect(colors.panelEdge).toBe(palette.borderStrong);
    applyAppearance({ ...DEFAULT_APPEARANCE, panelBorders: 'neutral' });
    expect(colors.panelEdge).toBe('rgba(255,255,255,0.14)');
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Studio Light', panelBorders: 'neutral' });
    expect(colors.panelEdge).toBe('rgba(0,0,0,0.14)');
  });

  it('applies the stored theme at start', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(APPEARANCE_KEY, JSON.stringify({ version: 2, theme: 'Clay', interfaceSize: 100, panelBorders: 'neutral' }));
    await startWithTheme(storage);
    const clay = parseTheme(json('Clay'));
    expect([colors.bg, palette.raised]).toEqual([clay.bg, clay.raised]);
  });
});

import { MemoryStorage } from '../../machines/store';
import { SCENE_NAMES } from '../../scenes';
import { APPEARANCE_KEY, DEFAULT_APPEARANCE, applyAppearance, current, loadAppearance, readAppearance, saveAppearance } from '../appearance';
import { parseBackdrop } from '../backdrop';
import { alpha, colors, mix } from '../colors';
import type { PiTheme } from '../gentlemanCute';
import { contrast, derivePalette, palette, parseTheme, withAlpha } from '../palette';
import { EXAMPLES_SOURCE_COMMIT, EXAMPLE_THEMES } from '../themes/examples.generated';
import { GENTLE_THEMES, THEMES, themeNamed } from '../themes';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { readdirSync } = require('fs') as { readdirSync(path: string): string[] };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

/** The `rgba` alpha of a role, 1 for a hex color. */
function alphaOf(color: string): number {
  const m = /^rgba\(\d+,\d+,\d+,([0-9.]+)\)$/.exec(color);
  return m ? Number(m[1]) : /^#[0-9A-Fa-f]{6}$/.test(color) ? 1 : NaN;
}

const EXAMPLES = [
  'Aurora',
  'Petals',
  'Moonlit',
  'Koi Pond',
  'Sakura Dusk',
  'Neon Rain',
  'Jellyfish',
  'Lantern Night',
  'Fireflies',
  'Snow Cabin',
  'Star Voyage',
  'Honu Lagoon',
  'Cloud Drift',
  'Rosefall',
  'Rosefall Pink',
  'Heavy Rain Forest',
  'Tube Amp',
  'Context Rain',
  'EGDEV Pulso',
  'Panda',
  'Gentle Panda',
];

describe('the animated themes', () => {
  it('are the desktop’s example themes with a built-in scene, in its order, after the seven, from the commit the app follows', () => {
    expect(EXAMPLE_THEMES.map((t) => t.name)).toEqual(EXAMPLES);
    expect(EXAMPLES_SOURCE_COMMIT).toBe('d67fc27307dcfb12e8bea329f18838e029b8e557');
    expect(GENTLE_THEMES.map((t) => t.name)).toEqual(['Gentleman-Cute', 'Gentleman-Sexy', 'Gentle', 'Studio', 'Studio Light', 'Clay', 'Clay Light']);
    expect(THEMES.map((t) => t.name)).toEqual([...GENTLE_THEMES.map((t) => t.name), ...EXAMPLES]);
    expect(themeNamed('Koi Pond')?.name).toBe('Koi Pond');
  });

  it('bundle no example that needs a picture or a video, and no picture', () => {
    const files = readdirSync(join(__dirname, '..', 'themes', 'examples'));
    expect(files.filter((f) => !f.endsWith('.json'))).toEqual([]);
    expect(files).not.toContain('gentle-panda-yozakura.json');
    for (const theme of EXAMPLE_THEMES) {
      const background = (theme as unknown as { background: Record<string, unknown> }).background;
      expect(background.image).toBeUndefined();
      expect(background.video).toBeUndefined();
    }
  });

  it.each(EXAMPLE_THEMES.map((t) => [t.name, t] as const))('%s: its scene is bundled and its colors come from bg, text and accent', (_, theme) => {
    const file = theme as unknown as { bg: string; text: string; accent: string; background: { scene: string; sky: string[]; speed: number; veil?: number } };
    const backdrop = parseBackdrop(theme)!;
    expect(SCENE_NAMES).toContain(backdrop.scene);
    expect(backdrop).toEqual({ scene: file.background.scene, sky: file.background.sky.map((c) => c.toLowerCase()), speed: file.background.speed, cell: 22, veil: file.background.veil ?? 0.5 });
    const roles = parseTheme(theme);
    expect(roles.bg).toBe(file.bg.toUpperCase());
    expect(roles.fg).toBe(file.text.toUpperCase());
    expect(roles.accent).toBe(file.accent.toUpperCase());
    expect(roles.solid).toBe(false);
  });

  it('Cloud Drift is light, the rest dark', () => {
    expect(EXAMPLE_THEMES.filter((t) => parseTheme(t).light).map((t) => t.name)).toEqual(['Cloud Drift']);
  });

  it('the seven have no backdrop', () => {
    for (const theme of GENTLE_THEMES) expect(parseBackdrop(theme)).toBeNull();
  });
});

describe('a theme’s background (model.rs parse)', () => {
  const theme = (background: unknown, rest: Record<string, unknown> = {}) => ({ name: 'T', ...rest, background }) as unknown as PiTheme;

  it('clamps speed to 0–16, cell to 10–40 and veil to 0–1, with the defaults 1, 22 and 0.5', () => {
    expect(parseBackdrop(theme({ scene: 'moonlit', speed: 99, cell: 2, veil: 5 }))).toEqual({ scene: 'moonlit', sky: [], speed: 16, cell: 10, veil: 1 });
    expect(parseBackdrop(theme({ scene: 'moonlit', speed: -1, cell: 99, veil: -1 }))).toEqual({ scene: 'moonlit', sky: [], speed: 0, cell: 40, veil: 0 });
    expect(parseBackdrop(theme({ scene: 'moonlit', speed: 'fast' }))).toEqual({ scene: 'moonlit', sky: [], speed: 1, cell: 22, veil: 0.5 });
    // speed and cell may sit beside `background` (claude-desktop-themes' shape).
    expect(parseBackdrop(theme({ scene: 'moonlit' }, { speed: 2, cell: 30 }))).toMatchObject({ speed: 2, cell: 30 });
  });

  it('reads a built-in scene by its name, with or without .js; any other scene runs nothing', () => {
    expect(parseBackdrop(theme({ scene: 'aurora.js' }))?.scene).toBe('aurora');
    expect(parseBackdrop(theme({ scene: 'mine.js', sky: ['#000000'] }))).toEqual({ scene: null, sky: ['#000000'], speed: 1, cell: 22, veil: 0.5 });
    expect(parseBackdrop(theme({ scene: '__proto__' }))).toBeNull();
    expect(parseBackdrop(theme({ sceneCode: "SCENES.x = { draw() {} };" }))).toBeNull();
    // claude-desktop-themes' `wallpaper`.
    expect(parseBackdrop({ name: 'Koi', wallpaper: 'koi-pond' } as unknown as PiTheme)?.scene).toBe('koi-pond');
  });

  it('reads the sky from a list (hex or a var name) or from a CSS gradient, and nothing else', () => {
    expect(parseBackdrop(theme({ sky: ['#102030', 'nope', 'deep', '#abc', {}] }, { vars: { deep: '#405060' } }))?.sky).toEqual(['#102030', '#405060', '#aabbcc']);
    expect(parseBackdrop(theme({ sky: 'linear-gradient(180deg, #1a2a5e 0%, #0d1530 60%, #090f24)' }))?.sky).toEqual(['#1a2a5e', '#0d1530', '#090f24']);
    expect(parseBackdrop({ name: 'W', vars: { 'wall-sky': 'linear-gradient(#112233, #445566)' } } as unknown as PiTheme)?.sky).toEqual(['#112233', '#445566']);
  });

  it('is none when there is nothing to draw (an image or a video alone draws nothing on the phone)', () => {
    expect(parseBackdrop(theme({}))).toBeNull();
    expect(parseBackdrop(theme({ image: 'a.jpg', video: 'b.mp4' }))).toBeNull();
    expect(parseBackdrop(theme('aurora'))).toBeNull();
  });
});

describe('glass (ui.rs Palette::new)', () => {
  const aurora = parseTheme(themeNamed('Aurora')!);
  const fade = (solid: number, floor: number, t: number) => solid - (solid - floor) * t;
  const lift = (faded: number, o: number) => faded + (1 - faded) * o;

  it('fades every glass role from its solid alpha toward its floor with transparency, and lifts the text areas with opacity', () => {
    for (const [t, o] of [
      [0.6, 0],
      [0, 0],
      [1, 0],
      [0.6, 0.5],
      [1, 1],
    ]) {
      const p = derivePalette(aurora, { transparency: t, opacity: o });
      expect(alphaOf(p.window)).toBeCloseTo(fade(0.9, 0.3, t), 3);
      expect(alphaOf(p.panel)).toBeCloseTo(lift(fade(0.93, 0.16, t), o), 3);
      expect(alphaOf(p.surface)).toBeCloseTo(lift(fade(0.94, 0.4, t), o), 3);
      expect(alphaOf(p.surfaceHover)).toBeCloseTo(lift(fade(0.96, 0.55, t), o), 3);
      expect(alphaOf(p.raised)).toBeCloseTo(lift(fade(0.96, 0.7, t), o), 3);
      expect(alphaOf(p.well)).toBeCloseTo(lift(fade(0.92, 0.45, t), o), 3);
      // Menus, sheets and screens float over the content: solid.
      expect(alphaOf(p.popover)).toBe(1);
      expect(alphaOf(p.screen)).toBe(1);
      expect(alphaOf(p.ground)).toBe(1);
    }
    // A light theme's window starts at 0.92.
    const light = derivePalette(parseTheme(themeNamed('Cloud Drift')!), { transparency: 0.6, opacity: 0 });
    expect(alphaOf(light.window)).toBeCloseTo(fade(0.92, 0.3, 0.6), 3);
  });

  it('keeps each role’s color: the opaque palette’s, at the glass alpha', () => {
    const opaque = derivePalette(aurora);
    const glass = derivePalette(aurora, { transparency: 0.6, opacity: 0 });
    expect(glass.panel).toBe(withAlpha(opaque.panel, 0.468));
    expect(glass.ground).toBe(opaque.panel);
    expect(opaque.ground).toBe(opaque.panel);
  });

  it('keeps text readable at AA on the glass over black and white (INK_COVERAGE 0.92)', () => {
    const p = derivePalette(aurora, { transparency: 1, opacity: 0 });
    const opaque = derivePalette(aurora);
    const hex = (c: string) => c.slice(0, 7);
    for (const role of [opaque.panel, opaque.surface, opaque.surfaceHover, opaque.raised, opaque.well]) {
      for (const under of ['#000000', '#FFFFFF']) {
        const backing = mixHex(under, hex(role), 0.92);
        expect(contrast(p.fg, backing)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.muted, backing)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.faint, backing)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('a solid theme stays opaque at any transparency, in its own colors', () => {
    const solid = parseTheme({ ...(themeNamed('Aurora') as object), name: 'Solid Aurora', solid: true } as unknown as PiTheme);
    expect(solid.solid).toBe(true);
    expect(derivePalette(solid, { transparency: 1, opacity: 0 })).toEqual(derivePalette(solid));
  });

  it('colors with glass still mix and fade: alpha() and mix() keep a role’s own alpha', () => {
    expect(alpha('rgba(10,20,30,0.5)', 0.5)).toBe('rgba(10,20,30,0.25)');
    expect(mix('#FFFFFF', 'rgba(0,0,0,0.5)', 0.5)).toBe('rgba(128,128,128,0.75)');
    expect(mix('#FFFFFF', '#000000', 0.5)).toBe('#808080');
    expect(withAlpha('rgba(10,20,30,0.5)', 0.4)).toBe('rgba(10,20,30,0.2)');
  });
});

/** `under` with `top` over it at `coverage`, as hex. */
function mixHex(under: string, top: string, coverage: number): string {
  const ch = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const a = ch(under);
  const b = ch(top);
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * coverage).toString(16).padStart(2, '0')).join('')}`;
}

describe('the glass settings (themes.rs Glass)', () => {
  it('default to transparency 0.6 and opacity 0, read clamped to 0–1, a broken one at its default', () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ transparency: 0.6, opacity: 0 });
    expect(readAppearance(JSON.stringify({ transparency: 7, opacity: -2 }))).toMatchObject({ transparency: 1, opacity: 0 });
    expect(readAppearance(JSON.stringify({ transparency: 0.25, opacity: 0.8 }))).toMatchObject({ transparency: 0.25, opacity: 0.8 });
    expect(readAppearance(JSON.stringify({ transparency: 'clear', opacity: null }))).toMatchObject({ transparency: 0.6, opacity: 0 });
  });

  it('are saved to two decimals, as write_glass rounds them', async () => {
    const storage = new MemoryStorage();
    await saveAppearance(storage, { ...DEFAULT_APPEARANCE, transparency: 0.4567, opacity: 0.8 });
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!)).toMatchObject({ transparency: 0.46, opacity: 0.8 });
    expect(await loadAppearance(storage)).toMatchObject({ transparency: 0.46, opacity: 0.8 });
  });

  it('make the panels glass only with an animated theme whose decorations are shown', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Aurora' });
    expect(current.backdrop?.scene).toBe('aurora');
    expect(current.glass).toBe(true);
    expect(alphaOf(colors.panel)).toBeCloseTo(0.468, 3);
    expect(alphaOf(palette.surface)).toBeCloseTo(0.94 - 0.54 * 0.6, 3);
    expect(alphaOf(colors.popover)).toBe(1);
    expect(alphaOf(colors.ground)).toBe(1);
    // Opacity firms the text areas.
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Aurora', opacity: 1 });
    expect(alphaOf(colors.panel)).toBe(1);
    expect(alphaOf(colors.window)).toBeCloseTo(0.54, 3);
    // Decorations hidden: nothing shows through, the panels are opaque.
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Aurora', decorations: 'hidden' });
    expect(current.glass).toBe(false);
    expect(alphaOf(colors.panel)).toBe(1);
  });

  it('leave the screens pushed over the app opaque, and the shell’s own screens glass', () => {
    jest.isolateModules(() => {
      /* eslint-disable @typescript-eslint/no-require-imports -- modules made after the theme is applied, as the app loads them */
      const fresh = require('../appearance') as typeof import('../appearance');
      fresh.applyAppearance({ ...fresh.DEFAULT_APPEARANCE, theme: 'Aurora' });
      const made = require('../colors') as typeof import('../colors');
      const common = (require('../../ui/common') as typeof import('../../ui/common')).styles;
      const shellScreens = require('../../screens/sessionSurface') as typeof import('../../screens/sessionSurface');
      /* eslint-enable @typescript-eslint/no-require-imports */
      expect(common.screen.backgroundColor).toBe(made.colors.ground);
      expect(alphaOf(String(common.screen.backgroundColor))).toBe(1);
      expect(shellScreens.sessionSurface.backgroundColor).toBe(made.colors.panel);
      expect(alphaOf(String(shellScreens.sessionSurface.backgroundColor))).toBeLessThan(1);
    });
  });

  it('change nothing without a backdrop', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, transparency: 1, opacity: 0 });
    expect(current.backdrop).toBeNull();
    expect(current.glass).toBe(false);
    expect(palette).toEqual(derivePalette(parseTheme(themeNamed('Gentleman-Cute')!)));
    expect(colors.ground).toBe(colors.panel);
  });
});

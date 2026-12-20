import { gentlemanCute, type PiTheme } from './gentlemanCute';

export interface ThemeRoles {
  light: boolean;
  bg: string;
  fg: string;
  muted: string;
  faint: string;
  accent: string;
  accentActive: string;
  raised: string;
  border: string;
  heading: string;
  info: string;
  success: string;
  danger: string;
  warning: string;
  selection: string;
  /** The file's `"solid": true`: opaque surfaces at any transparency. */
  solid: boolean;
  /** The syntax colors the theme names (`syntax*`), for code. */
  syntax: SyntaxColors;
}

/** The parts a phone has: how much shows through (0–1) and how solid the text areas are (0–1). */
export interface Glass {
  transparency: number;
  opacity: number;
}

export interface SyntaxColors {
  comment: string;
  keyword: string;
  function: string;
  variable: string;
  string: string;
  number: string;
  type: string;
  operator: string;
  punctuation: string;
}

export interface Palette {
  window: string;
  panel: string;
  surface: string;
  surfaceHover: string;
  raised: string;
  well: string;
  border: string;
  borderStrong: string;
  /** Borders of text fields. */
  input: string;
  fg: string;
  muted: string;
  faint: string;
  accent: string;
  accentActive: string;
  accentDeep: string;
  onAccent: string;
  champagne: string;
  info: string;
  success: string;
  danger: string;
  warning: string;
  purple: string;
  teal: string;
  /** The agent's code spans' text. */
  codeTint: string;
  selection: string;
  /** Islands, menus and sheets: always solid. */
  popover: string;
  screen: string;
  /** The shadow and scrim color. */
  backdrop: string;
  codeBacking: string;
  /** The panel's color, opaque at any glass: the phone's screens pushed over the app (nothing shows through them). */
  ground: string;
  syntax: SyntaxColors;
}

const rgbOf = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** A role's channels and alpha: `#rrggbb` (alpha 1) or `rgba(r,g,b,a)` (a glass role). */
export function channelsOf(color: string): [number, number, number, number] {
  const m = /^rgba\((\d+),(\d+),(\d+),([0-9.]+)\)$/.exec(color);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  return [...rgbOf(color), 1];
}

/** An alpha as written into `rgba`: four decimals, so 0.468 reads 0.468. */
export const alphaText = (a: number): number => Math.round(Math.min(1, Math.max(0, a)) * 10_000) / 10_000;

const hexOf = ([r, g, b]: number[]): string =>
  `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

export function blend(a: string, b: string, t: number): string {
  const ca = rgbOf(a);
  const cb = rgbOf(b);
  return hexOf(ca.map((x, i) => x + (cb[i] - x) * t));
}

/** `color` at `alpha` times its own (a glass role keeps its own), as an `rgba` string. */
export function withAlpha(color: string, alpha: number): string {
  const [r, g, b, a] = channelsOf(color);
  return `rgba(${r},${g},${b},${alphaText(a * alpha)})`;
}

function luminance(hex: string): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgbOf(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const AA_TEXT = 4.5;
const AA_UI = 3;

/** `text` nudged toward white or black by the least that reads on every backing. */
export function readable(text: string, backings: readonly string[], target: number): string {
  const worst = (c: string) => Math.min(...backings.map((b) => contrast(c, b)));
  if (worst(text) >= target) return text;
  const toward = (end: string): [number, string] | null => {
    for (let i = 1; i <= 100; i++) {
      const c = blend(text, end, i / 100);
      if (worst(c) >= target) return [i, c];
    }
    return null;
  };
  const up = toward('#FFFFFF');
  const down = toward('#000000');
  if (up && down) return up[0] <= down[0] ? up[1] : down[1];
  if (up) return up[1];
  if (down) return down[1];
  return worst('#FFFFFF') >= worst('#000000') ? '#FFFFFF' : '#000000';
}

type Hsl = [number, number, number];

function toHsl(hex: string): Hsl {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h < 0 ? h + 1 : h, s, l];
}

function fromHsl([h, s, l]: Hsl): string {
  if (s === 0) return hexOf([l * 255, l * 255, l * 255]);
  const hue = (p: number, q: number, t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return hexOf([hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255]);
}

/** `hex` turned to `degrees` of hue, its saturation and lightness kept. */
export function withHue(hex: string, degrees: number): string {
  const [, s, l] = toHsl(hex);
  return fromHsl([degrees / 360, s, l]);
}

export function parseTheme(file: PiTheme): ThemeRoles {
  const vars = file.vars ?? {};
  const colors = file.colors ?? {};
  const resolve = (value: string | undefined, depth = 0): string | null => {
    if (!value || depth >= 8) return null;
    if (value.startsWith('#')) return value.toUpperCase();
    return resolve(vars[value], depth + 1);
  };
  const color = (key: string) => resolve(colors[key]);
  const variable = (key: string) => resolve(vars[key]);
  // An app theme may name its colors at the top, as claude-desktop-themes do.
  const top = (key: 'bg' | 'text' | 'accent') => (typeof file[key] === 'string' ? resolve(file[key]) : null);
  const fgGuess = color('text') ?? top('text');
  const bgGuess = resolve(file.export?.pageBg) ?? variable('bg') ?? top('bg');
  const light = bgGuess ? luminance(bgGuess) > 0.5 : fgGuess ? luminance(fgGuess) < 0.5 : false;
  const bg = bgGuess ?? (light ? '#FFFFFF' : '#0E0E11');
  const fg = fgGuess ?? (light ? '#1F2328' : '#E6E6E6');
  const muted = color('muted') ?? blend(fg, bg, 0.35);
  const accent = color('accent') ?? top('accent') ?? fg;
  const accentActive = color('borderAccent') && color('borderAccent') !== accent ? color('borderAccent')! : blend(accent, fg, 0.3);
  const warning = color('warning') ?? '#E5C07B';
  return {
    light,
    bg,
    fg,
    muted,
    faint: color('dim') ?? blend(fg, bg, 0.55),
    accent,
    accentActive,
    raised: color('userMessageBg') ?? blend(bg, accent, 0.14),
    border: color('border') ?? blend(bg, fg, 0.25),
    heading: color('toolTitle') ?? color('mdHeading') ?? warning,
    info: variable('blue') ?? color('syntaxFunction') ?? accent,
    success: color('success') ?? '#8CCF7E',
    danger: color('error') ?? '#E06C75',
    warning,
    selection: color('selectedBg') ?? blend(bg, accent, 0.25),
    solid: file.solid === true,
    syntax: {
      comment: color('syntaxComment') ?? muted,
      keyword: color('syntaxKeyword') ?? accent,
      function: color('syntaxFunction') ?? accent,
      variable: color('syntaxVariable') ?? fg,
      string: color('syntaxString') ?? color('success') ?? fg,
      number: color('syntaxNumber') ?? warning,
      type: color('syntaxType') ?? warning,
      operator: color('syntaxOperator') ?? muted,
      punctuation: color('syntaxPunctuation') ?? muted,
    },
  };
}

/**
 * How much of a glass text area the ink is made to read over, the worst backdrop showing through
 * the rest.
 */
export const INK_COVERAGE = 0.92;
const WORST_BACKDROPS = ['#000000', '#FFFFFF'];

/** The roles of `t`, opaque without `glass` (or for a solid theme), else under the glass. */
export function derivePalette(t: ThemeRoles, glass: Glass | null = null): Palette {
  const opaque = !glass || t.solid;
  const clear = opaque ? 0 : Math.min(1, Math.max(0, glass.transparency));
  const firm = opaque ? 0 : Math.min(1, Math.max(0, glass.opacity));
  const fade = (solid: number, floor: number) => solid - (solid - floor) * clear;
  const textAlpha = (faded: number) => (opaque ? 1 : faded + (1 - faded) * firm);
  // Cards lean toward the text color with a hint of the accent.
  const tint = blend(t.fg, t.accent, 0.6);
  const tinted = (amount: number) => blend(t.bg, tint, amount);
  const accentDeep = blend(t.accent, t.bg, 0.2);
  const window = blend(t.bg, t.fg, 0.03);
  const panel = tinted(0.045);
  const surface = tinted(0.09);
  const surfaceHover = tinted(0.15);
  const well = t.light ? blend(t.bg, t.fg, 0.035) : tinted(0.02);
  const popover = tinted(0.065);
  const screen = tinted(0.055);
  // Opaque: every text backing at full coverage; glass: each text area at INK_COVERAGE over the worst backdrops.
  const areas = [panel, surface, surfaceHover, t.raised, well];
  const backings = opaque ? [popover, screen, ...areas] : [popover, screen, ...areas.flatMap((c) => WORST_BACKDROPS.map((under) => blend(under, c, INK_COVERAGE)))];
  const ink = (hex: string, target: number) => readable(hex, backings, target);
  const glassy = (color: string, alpha: number) => (opaque ? color : withAlpha(color, alpha));
  const accent = ink(t.accent, AA_TEXT);
  const info = ink(t.info, AA_UI);
  const onAccent = readable(t.light ? '#FFFFFF' : blend(t.bg, t.accent, 0.08), [accent], AA_TEXT);
  const teal = withHue(info, 172);
  // The code spans' teal, darker on a light popover.
  const [th, ts, tl] = toHsl(teal);
  const codeTint = toHsl(popover)[2] > 0.5 ? fromHsl([th, Math.min(1, ts * 1.2), tl * 0.55]) : teal;
  return {
    window: glassy(window, fade(t.light ? 0.92 : 0.9, 0.3)),
    panel: glassy(panel, textAlpha(fade(0.93, 0.16))),
    surface: glassy(surface, textAlpha(fade(0.94, 0.4))),
    surfaceHover: glassy(surfaceHover, textAlpha(fade(0.96, 0.55))),
    raised: glassy(t.raised, textAlpha(fade(0.96, 0.7))),
    well: glassy(well, textAlpha(fade(0.92, 0.45))),
    border: withAlpha(tinted(0.2), t.light ? 0.8 : 0.69),
    borderStrong: t.border,
    input: ink(t.border, AA_UI),
    fg: ink(t.fg, AA_TEXT),
    muted: ink(t.muted, AA_TEXT),
    faint: ink(t.faint, AA_UI),
    accent,
    accentActive: t.accentActive,
    accentDeep,
    onAccent,
    champagne: t.heading,
    info,
    success: ink(t.success, AA_UI),
    danger: ink(t.danger, AA_UI),
    warning: ink(t.warning, AA_UI),
    purple: withHue(info, 275),
    teal,
    codeTint,
    selection: withAlpha(blend(t.selection, accentDeep, 0.5), 0.6),
    popover,
    screen,
    backdrop: withAlpha('#000000', t.light ? 0.25 : 0.44),
    codeBacking: blend(popover, codeTint, 0.14),
    ground: panel,
    syntax: t.syntax,
  };
}

/** Gentleman-Cute, the default theme, as the desktop draws it. */
export const palette: Palette = derivePalette(parseTheme(gentlemanCute));

import type { PiTheme } from './gentlemanCute';
import { gentlemanCute } from './gentlemanCute';
import { alphaText, blend, channelsOf, palette, parseTheme, type Palette, type ThemeRoles } from './palette';

export type ColorName =
  | 'bg'
  | 'fg'
  | 'muted'
  | 'dim'
  | 'accent'
  | 'border'
  | 'borderSubtle'
  | 'raised'
  | 'selection'
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'champagne'
  | 'edge'
  | 'panelEdge'
  | 'tint'
  | 'window'
  | 'panel'
  | 'surface'
  | 'hover'
  | 'line'
  | 'well'
  | 'surfaceHover'
  | 'borderStrong'
  | 'input'
  | 'faint'
  | 'petal'
  | 'accentActive'
  | 'accentDeep'
  | 'onAccent'
  | 'danger'
  | 'teal'
  | 'purple'
  | 'popover'
  | 'screen'
  | 'backdrop'
  | 'codeTint'
  | 'codeBacking'
  | 'ground';

export type Colors = { readonly [K in ColorName]: string };

/** White over a dark theme, black over a light one. */
const NEUTRAL_EDGE = 0.14;

/** The panel edge each choice draws; Custom before a color is picked draws the neutral line. */
export function panelEdge(choice: 'off' | 'theme' | 'neutral' | 'custom', p: Palette, light: boolean, custom: string | null = null): string {
  if (choice === 'off') return 'transparent';
  if (choice === 'theme') return p.borderStrong;
  if (choice === 'custom' && custom) return custom;
  return light ? `rgba(0,0,0,${NEUTRAL_EDGE})` : `rgba(255,255,255,${NEUTRAL_EDGE})`;
}

export function buildColors(file: PiTheme, t: ThemeRoles, p: Palette, edge: string): Colors {
  const vars = file.vars ?? {};
  const resolve = (value: string | undefined, depth = 0): string | null => {
    if (!value || depth >= 8) return null;
    if (value.startsWith('#')) return value.toUpperCase();
    return resolve(vars[value], depth + 1);
  };
  return {
    bg: t.bg,
    fg: p.fg,
    muted: p.muted,
    /** The theme's `dim`, as written (the desktop's ink is `faint`). */
    dim: t.faint,
    /** The theme's accent, the desktop's petal. */
    accent: p.accent,
    border: p.border,
    borderSubtle: resolve(file.colors?.borderMuted) ?? blend(t.bg, t.border, 0.5),
    raised: p.raised,
    selection: t.selection,
    success: p.success,
    warning: p.warning,
    error: p.danger,
    info: p.info,
    champagne: p.champagne,
    /** `--edge`: the hairline of cards (white over dark themes, black over light ones, at 0.14). */
    edge: panelEdge('neutral', p, t.light),
    /** The window's panels' 1 px edge as chosen in Appearance. */
    panelEdge: edge,
    // The web client's color-mix surfaces; window, panel, surface, hover and well equal the
    // desktop's roles of the same names.
    tint: blend(t.fg, t.accent, 0.6),
    window: p.window,
    panel: p.panel,
    surface: p.surface,
    hover: p.surfaceHover,
    line: blend(t.bg, t.fg, 0.45),
    well: p.well,

    // Pressed and hovered rows.
    surfaceHover: p.surfaceHover,
    /** Island outlines and the strong border (the theme's `border`). */
    borderStrong: p.borderStrong,
    /** Text field borders. */
    input: p.input,
    /** Secondary metadata (AA for UI on every backing). */
    faint: p.faint,
    petal: p.accent,
    accentActive: p.accentActive,
    accentDeep: p.accentDeep,
    onAccent: p.onAccent,
    danger: p.danger,
    teal: p.teal,
    purple: p.purple,
    /** Islands, menus and sheets: solid. */
    popover: p.popover,
    screen: p.screen,
    backdrop: p.backdrop,
    /** Inline code: its text and backing. */
    codeTint: p.codeTint,
    codeBacking: p.codeBacking,
    /** Screens pushed over the app: the panel, opaque even over a backdrop. */
    ground: p.ground,
  };
}

/** The chosen theme's colors (Gentleman-Cute until `appearance.ts` applies another). */
export const colors: Colors = buildColors(gentlemanCute, parseTheme(gentlemanCute), palette, panelEdge('neutral', palette, false));

/** `color` at alpha 1 (a glass role as the solid color it fades from), as `#RRGGBB`. */
export function opaque(color: string): string {
  const [r, g, b] = channelsOf(color);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** `color-mix(in srgb, color pct, transparent)`; a glass role keeps its own alpha under it. */
export function alpha(color: string, amount: number): string {
  const [r, g, b, a] = channelsOf(color);
  return `rgba(${r},${g},${b},${alphaText(a * amount)})`;
}

/** `color-mix(in srgb, a pct, b)`: hex for two opaque colors; with a glass role, its alpha mixes too. */
export function mix(a: string, b: string, amount: number): string {
  const ca = channelsOf(a);
  const cb = channelsOf(b);
  const [r, g, bl] = [0, 1, 2].map((i) => Math.round(ca[i] * amount + cb[i] * (1 - amount)));
  const al = ca[3] * amount + cb[3] * (1 - amount);
  if (ca[3] === 1 && cb[3] === 1) return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  return `rgba(${r},${g},${bl},${alphaText(al)})`;
}

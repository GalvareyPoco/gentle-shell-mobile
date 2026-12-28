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

const NEUTRAL_EDGE = 0.14;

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
    dim: t.faint,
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
    edge: panelEdge('neutral', p, t.light),
    panelEdge: edge,
    tint: blend(t.fg, t.accent, 0.6),
    window: p.window,
    panel: p.panel,
    surface: p.surface,
    hover: p.surfaceHover,
    line: blend(t.bg, t.fg, 0.45),
    well: p.well,

    surfaceHover: p.surfaceHover,
    borderStrong: p.borderStrong,
    input: p.input,
    faint: p.faint,
    petal: p.accent,
    accentActive: p.accentActive,
    accentDeep: p.accentDeep,
    onAccent: p.onAccent,
    danger: p.danger,
    teal: p.teal,
    purple: p.purple,
    popover: p.popover,
    screen: p.screen,
    backdrop: p.backdrop,
    codeTint: p.codeTint,
    codeBacking: p.codeBacking,
    ground: p.ground,
  };
}

export const colors: Colors = buildColors(gentlemanCute, parseTheme(gentlemanCute), palette, panelEdge('neutral', palette, false));

export function opaque(color: string): string {
  const [r, g, b] = channelsOf(color);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function alpha(color: string, amount: number): string {
  const [r, g, b, a] = channelsOf(color);
  return `rgba(${r},${g},${b},${alphaText(a * amount)})`;
}

export function mix(a: string, b: string, amount: number): string {
  const ca = channelsOf(a);
  const cb = channelsOf(b);
  const [r, g, bl] = [0, 1, 2].map((i) => Math.round(ca[i] * amount + cb[i] * (1 - amount)));
  const al = ca[3] * amount + cb[3] * (1 - amount);
  if (ca[3] === 1 && cb[3] === 1) return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  return `rgba(${r},${g},${bl},${alphaText(al)})`;
}

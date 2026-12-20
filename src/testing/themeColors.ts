import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { colors } from '../theme/colors';
import { palette } from '../theme/palette';

export const rgbOf = (value: string): string | null => {
  const v = value.trim();
  if (v === 'transparent') return 'transparent';
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  const rgba = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
  return rgba ? `${rgba[1]},${rgba[2]},${rgba[3]}` : null;
};

/** Every color the applied theme's tokens have, plus black, white and clear. */
function allowed(): Set<string> {
  const set = new Set(['0,0,0', '255,255,255', 'transparent']);
  const add = (v: unknown) => {
    if (typeof v === 'string') {
      const rgb = rgbOf(v);
      if (rgb) set.add(rgb);
    } else if (v && typeof v === 'object') for (const x of Object.values(v)) add(x);
  };
  add(colors);
  add(palette);
  return set;
}

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** The colors drawn on screen: style colors and svg strokes and fills (a theme's own preview aside). */
export function drawnColors(): { where: string; value: string }[] {
  const out: { where: string; value: string }[] = [];
  const walk = (node: Node | Node[] | string | null) => {
    if (!node || typeof node === 'string') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.props.testID === 'theme-preview') return;
    const style = StyleSheet.flatten(node.props.style as object) as Record<string, unknown> | undefined;
    for (const [key, value] of Object.entries(style ?? {})) if (/color$/i.test(key) && typeof value === 'string') out.push({ where: `${node.type}.${key}`, value });
    for (const key of ['stroke', 'fill', 'color', 'placeholderTextColor', 'selectionColor']) {
      const value = node.props[key];
      if (typeof value === 'string' && value !== 'none' && value !== 'currentColor') out.push({ where: `${node.type}.${key}`, value });
    }
    (node.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as unknown as Node);
  return out;
}

/** The drawn colors that are not the applied theme's. */
export function foreignColors(): { where: string; value: string }[] {
  const ok = allowed();
  return drawnColors().filter((c) => !ok.has(rgbOf(c.value) ?? c.value));
}

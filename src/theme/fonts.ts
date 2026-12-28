import { Platform, StyleSheet } from 'react-native';

export type FontSlot = 'interface' | 'code' | 'terminal';

const FAMILIES: Record<'android' | 'ios', Record<'interface' | 'mono', readonly string[]>> = {
  android: {
    interface: ['sans-serif', 'sans-serif-condensed', 'sans-serif-light', 'serif', 'casual'],
    mono: ['monospace', 'serif-monospace'],
  },
  ios: {
    interface: ['Helvetica Neue', 'Avenir Next', 'Georgia', 'Palatino', 'Futura'],
    mono: ['Menlo', 'Courier New', 'Courier'],
  },
};

const platform = () => (Platform.OS === 'ios' ? 'ios' : 'android');

export function fontChoices(slot: FontSlot): readonly string[] {
  return FAMILIES[platform()][slot === 'interface' ? 'interface' : 'mono'];
}

export function readFamily(slot: FontSlot, value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const wanted = value.trim().toLowerCase();
  return fontChoices(slot).find((name) => name.toLowerCase() === wanted) ?? null;
}

export function cssFamily(family: string): string {
  return family === 'monospace' ? 'monospace' : `"${family.replace(/["\\]/g, '')}", monospace`;
}

let interfaceFamily: string | null = null;
let wrapped = false;

type Styles = Record<string, unknown>;

export function withInterfaceFamily<T extends Styles>(styles: T): T {
  const family = interfaceFamily;
  if (!family) return styles;
  const out: Styles = {};
  for (const [name, style] of Object.entries(styles)) {
    const text = !!style && typeof style === 'object' && 'fontSize' in style && !('fontFamily' in style);
    out[name] = text ? { ...(style as object), fontFamily: family } : style;
  }
  return out as T;
}

export function setInterfaceFamily(family: string | null): void {
  interfaceFamily = family;
  if (!family || wrapped) return;
  wrapped = true;
  const create = StyleSheet.create.bind(StyleSheet);
  (StyleSheet as { create: typeof StyleSheet.create }).create = ((styles: Styles) => create(withInterfaceFamily(styles) as never)) as typeof StyleSheet.create;
}

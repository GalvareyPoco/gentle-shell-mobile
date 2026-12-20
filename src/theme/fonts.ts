import { Platform, StyleSheet } from 'react-native';

export type FontSlot = 'interface' | 'code' | 'terminal';

/** System families a slot offers, per platform: the names the platform resolves itself. */
const FAMILIES: Record<'android' | 'ios', Record<'interface' | 'mono', readonly string[]>> = {
  // Android's fonts.xml families and aliases.
  android: {
    interface: ['sans-serif', 'sans-serif-condensed', 'sans-serif-light', 'serif', 'casual'],
    mono: ['monospace', 'serif-monospace'],
  },
  // iOS system families.
  ios: {
    interface: ['Helvetica Neue', 'Avenir Next', 'Georgia', 'Palatino', 'Futura'],
    mono: ['Menlo', 'Courier New', 'Courier'],
  },
};

const platform = () => (Platform.OS === 'ios' ? 'ios' : 'android');

/** The families `slot` offers on this phone, in order. */
export function fontChoices(slot: FontSlot): readonly string[] {
  return FAMILIES[platform()][slot === 'interface' ? 'interface' : 'mono'];
}

/**
 * A stored family, trimmed, as this phone spells it (names compare case-insensitively); null (the
 * default) when it is blank, not text, or not one this phone offers.
 */
export function readFamily(slot: FontSlot, value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const wanted = value.trim().toLowerCase();
  return fontChoices(slot).find((name) => name.toLowerCase() === wanted) ?? null;
}

/** A family for the terminal page's CSS, with the generic monospace after it. */
export function cssFamily(family: string): string {
  return family === 'monospace' ? 'monospace' : `"${family.replace(/["\\]/g, '')}", monospace`;
}

/** The interface family text styles take as they are made; null: the system's. */
let interfaceFamily: string | null = null;
let wrapped = false;

type Styles = Record<string, unknown>;

/** `styles` with the interface family on each text style (a size, no family of its own). */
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

/** Use `family` for the interface from now on (null: the system's font). */
export function setInterfaceFamily(family: string | null): void {
  interfaceFamily = family;
  if (!family || wrapped) return;
  wrapped = true;
  const create = StyleSheet.create.bind(StyleSheet);
  (StyleSheet as { create: typeof StyleSheet.create }).create = ((styles: Styles) => create(withInterfaceFamily(styles) as never)) as typeof StyleSheet.create;
}

import { useSyncExternalStore } from 'react';

/** What a theme change tells the components drawing with it. */
export interface ThemeNow {
  /** One more at every change: a new theme, size, font, border or glass. */
  version: number;
  theme: string;
  /** Whether it is light (dark status bar text). */
  light: boolean;
  /** Whether the panels are glass over a backdrop. */
  glass: boolean;
}

let now: ThemeNow = { version: 0, theme: '', light: false, glass: false };
const listeners = new Set<() => void>();
const remakes: (() => void)[] = [];

export function themeNow(): ThemeNow {
  return now;
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The theme now, redrawing the component when it changes. */
export function useTheme(): ThemeNow {
  return useSyncExternalStore(subscribeTheme, themeNow, themeNow);
}

/**
 * `make`, kept up to date: an object (or an array) made now and made again in place at every theme
 * change, so what holds it sees the new values.
 */
export function themed<T extends object>(make: () => T): T {
  const first = make();
  const target = (Array.isArray(first) ? [...first] : { ...first }) as T;
  remakes.push(() => {
    const next = make();
    if (Array.isArray(target)) (target as unknown[]).splice(0, (target as unknown[]).length, ...(next as unknown[]));
    else {
      for (const key of Object.keys(target)) if (!(key in next)) delete (target as Record<string, unknown>)[key];
      Object.assign(target, next);
    }
  });
  return target;
}

/** A theme change: every `themed` object is made again, then the components drawing with them redraw. */
export function themeChanged(next: Omit<ThemeNow, 'version'>): void {
  for (const remake of remakes) remake();
  now = { ...next, version: now.version + 1 };
  for (const listener of [...listeners]) listener();
}

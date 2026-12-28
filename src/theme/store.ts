import { useSyncExternalStore } from 'react';

export interface ThemeNow {
  version: number;
  theme: string;
  light: boolean;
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

export function useTheme(): ThemeNow {
  return useSyncExternalStore(subscribeTheme, themeNow, themeNow);
}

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

export function themeChanged(next: Omit<ThemeNow, 'version'>): void {
  for (const remake of remakes) remake();
  now = { ...next, version: now.version + 1 };
  for (const listener of [...listeners]) listener();
}

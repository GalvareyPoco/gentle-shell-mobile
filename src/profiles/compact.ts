import { useSyncExternalStore } from 'react';

import { MemoryStorage, type KeyValueStorage } from '../machines/store';

export const COMPACT_KEY = 'gentle-shell-mobile.profiles-compact.v1';

export class CompactList {
  private compact = false;
  private chosen = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: KeyValueStorage) {}

  async load(): Promise<void> {
    const raw = await this.storage.getItem(COMPACT_KEY).catch(() => null);
    if (!this.chosen) this.show(raw === 'true');
  }

  snapshot = (): boolean => this.compact;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(compact: boolean): void {
    this.chosen = true;
    this.show(compact);
    this.storage.setItem(COMPACT_KEY, String(compact)).catch(() => undefined);
  }

  private show(compact: boolean): void {
    if (compact === this.compact) return;
    this.compact = compact;
    for (const listener of [...this.listeners]) listener();
  }
}

let app: CompactList | null = null;

export function appCompactList(): CompactList {
  if (app) return app;
  let storage: KeyValueStorage;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    storage = (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    storage = new MemoryStorage();
  }
  app = new CompactList(storage);
  void app.load();
  return app;
}

export function useCompactList(): [compact: boolean, set: (compact: boolean) => void] {
  const list = appCompactList();
  return [useSyncExternalStore(list.subscribe, list.snapshot), (compact) => list.set(compact)];
}

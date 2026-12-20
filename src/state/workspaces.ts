import { createContext, useContext, useSyncExternalStore } from 'react';

import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { normalizeFolder as folderOf } from '../shell/sidebar';

export const WORKSPACES_KEY = 'gentle-shell-mobile/workspaces/v1';

/** How many folders are remembered per machine (the desktop keeps 10 for its one machine). */
export const RECENT_FOLDERS = 30;

/** By machine id, its folders, most recent first. */
export type Remembered = Readonly<Record<string, readonly string[]>>;

const NONE: Remembered = Object.freeze({});

function same(a: readonly string[] | undefined, b: readonly string[]): boolean {
  return !!a && a.length === b.length && a.every((f, i) => f === b[i]);
}

function withMachine(state: Remembered, machineId: string, folders: readonly string[]): Remembered {
  if (same(state[machineId], folders) || (!folders.length && !state[machineId])) return state;
  const next: Record<string, readonly string[]> = { ...state };
  if (folders.length) next[machineId] = folders;
  else delete next[machineId];
  return Object.keys(next).length ? next : NONE;
}

/** Each of `folders` goes first, in their order, once each; the oldest beyond the cap go. */
export function rememberFolders(state: Remembered, machineId: string, folders: readonly string[]): Remembered {
  const fresh: string[] = [];
  for (const f of folders) {
    const folder = folderOf(f);
    if (folder && !fresh.includes(folder)) fresh.push(folder);
  }
  if (!fresh.length) return state;
  const known = state[machineId] ?? [];
  return withMachine(state, machineId, [...fresh, ...known.filter((f) => !fresh.includes(f))].slice(0, RECENT_FOLDERS));
}

export function forgetFolder(state: Remembered, machineId: string, folder: string): Remembered {
  const known = state[machineId];
  const gone = folderOf(folder);
  if (!known || !known.includes(gone)) return state;
  return withMachine(state, machineId, known.filter((f) => f !== gone));
}

/** Drop the folders of machines no longer on this phone. */
export function pruneRemembered(state: Remembered, machineIds: readonly string[]): Remembered {
  const keep = new Set(machineIds);
  let next = state;
  for (const id of Object.keys(state)) if (!keep.has(id)) next = withMachine(next, id, []);
  return next;
}

export function readRemembered(raw: string | null): Remembered {
  if (!raw) return NONE;
  try {
    const value = JSON.parse(raw) as { machines?: unknown };
    if (!value.machines || typeof value.machines !== 'object') return NONE;
    let state = NONE;
    for (const [id, folders] of Object.entries(value.machines as Record<string, unknown>)) {
      if (!Array.isArray(folders)) continue;
      // Saved most recent first: remembered from the oldest up.
      const listed = folders.filter((f): f is string => typeof f === 'string');
      for (let i = listed.length - 1; i >= 0; i--) state = rememberFolders(state, id, [listed[i]]);
    }
    return state;
  } catch {
    return NONE;
  }
}

/** The remembered folders, saved after every change, one write after another. */
export class WorkspaceStore {
  private current: Remembered = NONE;
  /** Whether anything changed before the saved folders loaded (they go after it then). */
  private changed = false;
  private readonly listeners = new Set<() => void>();
  private saving: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: KeyValueStorage) {}

  static async load(storage: KeyValueStorage): Promise<WorkspaceStore> {
    const store = new WorkspaceStore(storage);
    await store.load();
    return store;
  }

  /** Reads the saved folders; what was seen meanwhile stays the most recent. */
  async load(): Promise<void> {
    let raw: string | null = null;
    try {
      raw = await this.storage.getItem(WORKSPACES_KEY);
    } catch {
      return;
    }
    const saved = readRemembered(raw);
    if (!this.changed) return this.set(saved, false);
    let merged = saved;
    for (const [id, folders] of Object.entries(this.current)) merged = rememberFolders(merged, id, folders);
    this.set(merged, true);
  }

  /** The folders by machine; a new object after each change (for `useSyncExternalStore`). */
  snapshot = (): Remembered => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Folders seen on `machineId` (its sessions', its tabs'), the first the most recent. */
  remember(machineId: string, folders: readonly string[]): void {
    this.change(rememberFolders(this.current, machineId, folders));
  }

  forget(machineId: string, folder: string): void {
    this.change(forgetFolder(this.current, machineId, folder));
  }

  prune(machineIds: readonly string[]): void {
    this.change(pruneRemembered(this.current, machineIds));
  }

  private change(next: Remembered): void {
    if (next === this.current) return;
    this.changed = true;
    this.set(next, true);
  }

  private set(next: Remembered, save: boolean): void {
    if (next === this.current) return;
    this.current = next;
    if (save) {
      const text = JSON.stringify({ version: 1, machines: next });
      // A storage that rejects, or throws at once, keeps them on memory.
      this.saving = this.saving.then(() => this.storage.setItem(WORKSPACES_KEY, text)).catch(() => undefined);
    }
    for (const listener of [...this.listeners]) listener();
  }
}

export function useRemembered(store: WorkspaceStore): Remembered {
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}

/** The remembered folders, for the lists that build workspaces (the shell provides its store's). */
export const RememberedContext = createContext<Remembered>(NONE);

export function useRememberedHere(): Remembered {
  return useContext(RememberedContext);
}

let app: WorkspaceStore | null = null;

/** The app's one store, on AsyncStorage (loaded when first used; memory without its native module). */
export function appWorkspaces(): WorkspaceStore {
  if (app) return app;
  let storage: KeyValueStorage;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    storage = (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    storage = new MemoryStorage();
  }
  app = new WorkspaceStore(storage);
  void app.load();
  return app;
}

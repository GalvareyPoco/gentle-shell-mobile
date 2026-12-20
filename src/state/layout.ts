import { useSyncExternalStore } from 'react';

import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { savedSidebarWidth, SIDEBAR_DEFAULT_WIDTH, type SidebarPrefs, type TabLayout } from '../shell/layout';

export const LAYOUT_KEY = 'gentle-shell-mobile.layout.v1';

const DEFAULTS: SidebarPrefs = { left: true, right: true, rightWidth: SIDEBAR_DEFAULT_WIDTH, leftWidth: SIDEBAR_DEFAULT_WIDTH, tabs: 'vertical' };

const same = (a: SidebarPrefs, b: SidebarPrefs) => a.left === b.left && a.right === b.right && a.rightWidth === b.rightWidth && a.leftWidth === b.leftWidth && a.tabs === b.tabs;

/** The longest workspace name kept (characters). */
const NAME_MAX = 200;

const NO_NAMES: Readonly<Record<string, string>> = Object.freeze({});

function parseNames(raw: string | null): Readonly<Record<string, string>> {
  if (!raw) return NO_NAMES;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    const names = v && typeof v === 'object' && v.version === 1 ? v.names : null;
    if (!names || typeof names !== 'object' || Array.isArray(names)) return NO_NAMES;
    const kept = Object.entries(names as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim().length > 0);
    return kept.length ? Object.fromEntries(kept.map(([k, n]) => [k, n.trim().slice(0, NAME_MAX)])) : NO_NAMES;
  } catch {
    return NO_NAMES;
  }
}

function parse(raw: string | null): SidebarPrefs {
  if (!raw) return DEFAULTS;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== 'object' || v.version !== 1) return DEFAULTS;
    return {
      left: typeof v.left === 'boolean' ? v.left : DEFAULTS.left,
      right: typeof v.right === 'boolean' ? v.right : DEFAULTS.right,
      rightWidth: typeof v.rightWidth === 'number' ? savedSidebarWidth(v.rightWidth) : DEFAULTS.rightWidth,
      leftWidth: typeof v.leftWidth === 'number' ? savedSidebarWidth(v.leftWidth) : DEFAULTS.leftWidth,
      tabs: v.tabs === 'horizontal' || v.tabs === 'vertical' ? v.tabs : DEFAULTS.tabs,
    };
  } catch {
    return DEFAULTS;
  }
}

export class LayoutStore {
  private prefs: SidebarPrefs = DEFAULTS;
  private names: Readonly<Record<string, string>> = NO_NAMES;
  private changed = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: KeyValueStorage) {}

  static async load(storage: KeyValueStorage): Promise<LayoutStore> {
    const store = new LayoutStore(storage);
    await store.load();
    return store;
  }

  /** Reads the saved choices; a change made meanwhile wins. */
  async load(): Promise<void> {
    let raw: string | null = null;
    try {
      raw = await this.storage.getItem(LAYOUT_KEY);
    } catch {
      return;
    }
    if (this.changed) return;
    const prefs = parse(raw);
    const names = parseNames(raw);
    if (same(prefs, this.prefs) && names === NO_NAMES && this.names === NO_NAMES) return;
    this.prefs = prefs;
    this.names = names;
    this.emit();
  }

  snapshot = (): SidebarPrefs => this.prefs;

  /** The workspaces' names given in the palette, by workspace key. */
  workspaceNames = (): Readonly<Record<string, string>> => this.names;

  /** A workspace's name (trimmed); empty, the folder's name comes back. */
  renameWorkspace(key: string, name: string): void {
    const trimmed = name.trim().slice(0, NAME_MAX);
    if ((this.names[key] ?? '') === trimmed) return;
    const next = { ...this.names };
    if (trimmed) next[key] = trimmed;
    else delete next[key];
    this.names = Object.keys(next).length ? next : NO_NAMES;
    this.changed = true;
    this.emit();
    this.save();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The left sidebar expanded (true) or its compact rail (false), as stored. */
  setLeft(left: boolean): void {
    this.set({ ...this.prefs, left });
  }

  /** The compact rail, only with vertical tabs. */
  setCompact(compact: boolean): void {
    if (this.prefs.tabs !== 'vertical') return;
    this.setLeft(!compact);
  }

  /** Back to vertical tabs from horizontal ones, the sidebar shows expanded. */
  setTabs(tabs: TabLayout): void {
    if (tabs === this.prefs.tabs) return;
    this.set({ ...this.prefs, tabs, left: tabs === 'vertical' ? true : this.prefs.left });
  }

  setLeftWidth(width: number): void {
    this.set({ ...this.prefs, leftWidth: savedSidebarWidth(width) });
  }

  setRight(right: boolean): void {
    this.set({ ...this.prefs, right });
  }

  setRightWidth(width: number): void {
    this.set({ ...this.prefs, rightWidth: savedSidebarWidth(width) });
  }

  private set(next: SidebarPrefs): void {
    if (same(next, this.prefs)) return;
    this.prefs = next;
    this.changed = true;
    this.emit();
    this.save();
  }

  private save(): void {
    const names = this.names === NO_NAMES ? {} : { names: this.names };
    // A storage that rejects, or throws at once, leaves the choice on memory.
    try {
      Promise.resolve(this.storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, ...this.prefs, ...names }))).catch(() => undefined);
    } catch {
    }
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

export function useLayoutPrefs(store: LayoutStore): SidebarPrefs {
  return useSyncExternalStore(store.subscribe, store.snapshot);
}

export function useWorkspaceNames(store: LayoutStore): Readonly<Record<string, string>> {
  return useSyncExternalStore(store.subscribe, store.workspaceNames);
}

let app: LayoutStore | null = null;

/** The app's one layout store, on AsyncStorage (loaded when first used; memory without its native module). */
export function appLayout(): LayoutStore {
  if (app) return app;
  let storage: KeyValueStorage;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    storage = (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    storage = new MemoryStorage();
  }
  app = new LayoutStore(storage);
  void app.load();
  return app;
}

import { useSyncExternalStore } from 'react';

import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { savedSidebarWidth, SIDEBAR_DEFAULT_WIDTH, type SidebarPrefs, type TabLayout } from '../shell/layout';

export const LAYOUT_KEY = 'gentle-shell-mobile.layout.v1';

const DEFAULTS: SidebarPrefs = { left: true, right: true, rightWidth: SIDEBAR_DEFAULT_WIDTH, leftWidth: SIDEBAR_DEFAULT_WIDTH, tabs: 'vertical' };

const same = (a: SidebarPrefs, b: SidebarPrefs) => a.left === b.left && a.right === b.right && a.rightWidth === b.rightWidth && a.leftWidth === b.leftWidth && a.tabs === b.tabs;

const NAME_MAX = 200;

export interface Folds {
  workspaces: readonly string[];
  machines: readonly string[];
}

const NO_FOLDS: Folds = Object.freeze({ workspaces: [], machines: [] });

function parseFolds(raw: string | null): Folds {
  if (!raw) return NO_FOLDS;
  try {
    const v = JSON.parse(raw) as { version?: unknown; folds?: { workspaces?: unknown; machines?: unknown } } | null;
    if (v?.version !== 1 || !v.folds) return NO_FOLDS;
    const keys = (list: unknown) => (Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
    return folded(keys(v.folds.workspaces), keys(v.folds.machines));
  } catch {
    return NO_FOLDS;
  }
}

const folded = (workspaces: readonly string[], machines: readonly string[]): Folds => (workspaces.length || machines.length ? { workspaces, machines } : NO_FOLDS);

function withKeys(list: readonly string[], keys: readonly string[], present: boolean): readonly string[] {
  const next = present ? [...list, ...keys.filter((key) => !list.includes(key))] : list.filter((key) => !keys.includes(key));
  return next.length === list.length ? list : next;
}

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
  private folding: Folds = NO_FOLDS;
  private changed = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: KeyValueStorage) {}

  static async load(storage: KeyValueStorage): Promise<LayoutStore> {
    const store = new LayoutStore(storage);
    await store.load();
    return store;
  }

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
    const folds = parseFolds(raw);
    if (same(prefs, this.prefs) && names === NO_NAMES && this.names === NO_NAMES && folds === NO_FOLDS && this.folding === NO_FOLDS) return;
    this.prefs = prefs;
    this.names = names;
    this.folding = folds;
    this.emit();
  }

  snapshot = (): SidebarPrefs => this.prefs;

  workspaceNames = (): Readonly<Record<string, string>> => this.names;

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

  folds = (): Folds => this.folding;

  foldWorkspace(key: string, fold: boolean): void {
    this.setFolds(withKeys(this.folding.workspaces, [key], fold), this.folding.machines);
  }

  openMachines(ids: readonly string[], open: boolean): void {
    this.setFolds(this.folding.workspaces, withKeys(this.folding.machines, ids, open));
  }

  pruneFolds(machineIds: readonly string[]): void {
    const { workspaces, machines } = this.folding;
    const goneSpaces = workspaces.filter((key) => !machineIds.some((id) => key.startsWith(`${id}:`)));
    const goneMachines = machines.filter((id) => !machineIds.includes(id));
    this.setFolds(withKeys(workspaces, goneSpaces, false), withKeys(machines, goneMachines, false));
  }

  private setFolds(workspaces: readonly string[], machines: readonly string[]): void {
    if (workspaces === this.folding.workspaces && machines === this.folding.machines) return;
    this.folding = folded(workspaces, machines);
    this.changed = true;
    this.emit();
    this.save();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  setLeft(left: boolean): void {
    this.set({ ...this.prefs, left });
  }

  setCompact(compact: boolean): void {
    if (this.prefs.tabs !== 'vertical') return;
    this.setLeft(!compact);
  }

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
    const folds = this.folding === NO_FOLDS ? {} : { folds: this.folding };
    try {
      Promise.resolve(this.storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, ...this.prefs, ...names, ...folds }))).catch(() => undefined);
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

export function useFolds(store: LayoutStore): Folds {
  return useSyncExternalStore(store.subscribe, store.folds);
}

let app: LayoutStore | null = null;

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

import type { KeyValueStorage } from '../machines/store';

export const TABS_KEY = 'gentle-shell-mobile/tabs/v1';

/** One open tab: the session it shows and what it was called when last seen. */
export interface TabRef {
  machineId: string;
  sessionId: string;
  /** The title last seen, shown while its machine doesn't list it. */
  title: string;
  /** The session's folder, when known (where it lists in the drawer). */
  cwd?: string;
}

export interface TabsState {
  tabs: TabRef[];
  /** The shown tab's key; `null` is the new tab (the welcome screen). */
  active: string | null;
}

export const EMPTY_TABS: TabsState = { tabs: [], active: null };

export const tabKey = (machineId: string, sessionId: string): string => `${machineId}/${sessionId}`;

export const keyOf = (tab: TabRef): string => tabKey(tab.machineId, tab.sessionId);

/** Open `ref` and show it; a session already open keeps its tab and place. */
export function openTab(state: TabsState, ref: TabRef): TabsState {
  const key = keyOf(ref);
  const at = state.tabs.findIndex((t) => keyOf(t) === key);
  if (at < 0) return { tabs: [...state.tabs, ref], active: key };
  const known = state.tabs[at];
  const merged: TabRef = { ...known, title: ref.title || known.title, cwd: ref.cwd ?? known.cwd };
  const tabs = merged.title === known.title && merged.cwd === known.cwd ? state.tabs : state.tabs.map((t, i) => (i === at ? merged : t));
  return tabs === state.tabs && state.active === key ? state : { tabs, active: key };
}

export function closeTab(state: TabsState, key: string): TabsState {
  const at = state.tabs.findIndex((t) => keyOf(t) === key);
  if (at < 0) return state;
  const tabs = state.tabs.filter((_, i) => i !== at);
  if (state.active !== key) return { tabs, active: state.active };
  const next = tabs[at] ?? tabs[at - 1];
  return { tabs, active: next ? keyOf(next) : null };
}

export function closeOthers(state: TabsState, key: string): TabsState {
  const kept = state.tabs.filter((t) => keyOf(t) === key);
  if (!kept.length) return state;
  return { tabs: kept, active: key };
}

export function activate(state: TabsState, key: string | null): TabsState {
  if (key !== null && !state.tabs.some((t) => keyOf(t) === key)) return state;
  return state.active === key ? state : { tabs: state.tabs, active: key };
}

/** Keep an open tab's title and folder as its machine last listed them, without showing it. */
export function updateTab(state: TabsState, ref: TabRef): TabsState {
  const key = keyOf(ref);
  const at = state.tabs.findIndex((t) => keyOf(t) === key);
  if (at < 0) return state;
  const known = state.tabs[at];
  const title = ref.title || known.title;
  const cwd = ref.cwd ?? known.cwd;
  if (title === known.title && cwd === known.cwd) return state;
  return { tabs: state.tabs.map((t, i) => (i === at ? { ...known, title, cwd } : t)), active: state.active };
}

/** Drop the tabs of machines no longer on this phone. */
export function pruneMachines(state: TabsState, machineIds: readonly string[]): TabsState {
  const known = new Set(machineIds);
  const tabs = state.tabs.filter((t) => known.has(t.machineId));
  if (tabs.length === state.tabs.length) return state;
  const active = state.active && tabs.some((t) => keyOf(t) === state.active) ? state.active : (tabs[0] ? keyOf(tabs[0]) : null);
  return { tabs, active };
}

export function readTabs(raw: string | null): TabsState {
  if (!raw) return EMPTY_TABS;
  try {
    const value = JSON.parse(raw) as { tabs?: unknown; active?: unknown };
    const tabs: TabRef[] = [];
    const seen = new Set<string>();
    for (const t of Array.isArray(value.tabs) ? value.tabs : []) {
      if (!t || typeof t !== 'object') continue;
      const { machineId, sessionId, title, cwd } = t as Record<string, unknown>;
      if (typeof machineId !== 'string' || typeof sessionId !== 'string') continue;
      const ref: TabRef = { machineId, sessionId, title: typeof title === 'string' ? title : '' };
      if (typeof cwd === 'string') ref.cwd = cwd;
      if (seen.has(keyOf(ref))) continue;
      seen.add(keyOf(ref));
      tabs.push(ref);
    }
    const active = typeof value.active === 'string' && seen.has(value.active) ? value.active : null;
    return { tabs, active };
  } catch {
    return EMPTY_TABS;
  }
}

/** The tabs, saved after every change, one write after another. */
export class TabStore {
  private current: TabsState;
  private readonly listeners = new Set<() => void>();
  private saving: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly storage: KeyValueStorage,
    initial: TabsState,
  ) {
    this.current = initial;
  }

  static async load(storage: KeyValueStorage): Promise<TabStore> {
    return new TabStore(storage, readTabs(await storage.getItem(TABS_KEY)));
  }

  /** The current tabs; a new object after each change (for `useSyncExternalStore`). */
  snapshot = (): TabsState => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  open(ref: TabRef): void {
    this.set(openTab(this.current, ref));
  }

  close(key: string): void {
    this.set(closeTab(this.current, key));
  }

  closeOthers(key: string): void {
    this.set(closeOthers(this.current, key));
  }

  activate(key: string | null): void {
    this.set(activate(this.current, key));
  }

  update(ref: TabRef): void {
    this.set(updateTab(this.current, ref));
  }

  prune(machineIds: readonly string[]): void {
    this.set(pruneMachines(this.current, machineIds));
  }

  /** Resolves once every change so far is saved. */
  flush(): Promise<unknown> {
    return this.saving;
  }

  private set(next: TabsState): void {
    if (next === this.current) return;
    this.current = next;
    const text = JSON.stringify(next);
    this.saving = this.saving.then(() => this.storage.setItem(TABS_KEY, text)).catch(() => undefined);
    for (const listener of [...this.listeners]) listener();
  }
}

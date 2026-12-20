import { useSyncExternalStore } from 'react';

import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { samePage, type CanvasNotice } from './url';

export const BROWSER_KEY = 'gentle-shell-mobile.browser.v1';

export const MAX_AGENT_PAGES = 50;
export const MAX_AGENT_URL = 4096;

const tooLong = (url: string): boolean => typeof url !== 'string' || url.length > MAX_AGENT_URL;

export interface BrowserPage {
  id: number;
  url: string;
  /** Gentle Design's canvas (titled by its design), not a web page (titled by its host). */
  design: boolean;
  agent: boolean;
  machineId: string | null;
  source: string;
  shown: boolean;
  reloads: number;
}

export interface BrowserState {
  pages: readonly BrowserPage[];
  shown: number | null;
  docked: boolean;
}

type PageInit = Omit<BrowserPage, 'id' | 'shown' | 'reloads'>;

export class BrowserStore {
  private state: BrowserState = { pages: [], shown: null, docked: false };
  private next = 1;
  private dockChanged = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: KeyValueStorage) {}

  static async load(storage: KeyValueStorage): Promise<BrowserStore> {
    const store = new BrowserStore(storage);
    await store.load();
    return store;
  }

  /** Reads the dock choice; a change made meanwhile wins. */
  async load(): Promise<void> {
    let raw: string | null = null;
    try {
      raw = await this.storage.getItem(BROWSER_KEY);
    } catch {
      return;
    }
    if (this.dockChanged) return;
    let docked = false;
    try {
      const v = raw ? (JSON.parse(raw) as Record<string, unknown> | null) : null;
      docked = !!v && v.version === 1 && v.docked === true;
    } catch {
      docked = false;
    }
    if (docked !== this.state.docked) this.set({ ...this.state, docked });
  }

  snapshot = (): BrowserState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  newPage(): number {
    const blank = this.state.pages.find((p) => p.url === '');
    if (blank) return this.show(blank.id);
    return this.add({ url: '', design: false, agent: false, machineId: null, source: '' }, true);
  }

  /** A blank card's (or a header's) address: the card that already has it shows instead (a blank one gives way). */
  address(id: number, url: string): void {
    const page = this.page(id);
    if (!page) return;
    const other = this.state.pages.find((p) => p.id !== id && !p.agent && samePage(p.url, url));
    if (other) {
      if (page.url === '') this.remove(id);
      this.show(other.id);
      return;
    }
    this.update(id, { url, design: false, reloads: page.reloads + (samePage(page.url, url) ? 1 : 0) });
    this.show(id);
  }

  openUser(url: string): number {
    const existing = this.state.pages.find((p) => !p.agent && samePage(p.url, url));
    if (existing) {
      this.update(existing.id, { reloads: existing.reloads + 1 });
      return this.show(existing.id);
    }
    return this.add({ url, design: false, agent: false, machineId: null, source: '' }, true);
  }

  /**
   * A page an agent opened waits in the tray; one already open reloads; -1 for a URL past
   * `MAX_AGENT_URL`.
   */
  agentWeb(url: string, machineId: string, source: string): number {
    if (tooLong(url)) return -1;
    const existing = this.agentPage(url, machineId);
    if (existing) {
      if (!existing.design) this.update(existing.id, { url, reloads: existing.reloads + 1 });
      return existing.id;
    }
    return this.add({ url, design: false, agent: true, machineId, source }, false);
  }

  /** Kept in the tray when it opens, reloaded in place, removed when it stops. */
  canvas(notice: CanvasNotice, machineId: string, source: string): void {
    if (notice.kind === 'stopped') {
      const gone = this.state.pages.filter((p) => p.design && p.machineId === machineId).map((p) => p.id);
      if (gone.length) this.set({ ...this.state, pages: this.state.pages.filter((p) => !gone.includes(p.id)), shown: gone.includes(this.state.shown ?? -1) ? null : this.state.shown });
      return;
    }
    if (tooLong(notice.url)) return;
    const card = this.state.pages.find((p) => p.design && p.machineId === machineId) ?? this.agentPage(notice.url, machineId);
    if (card) {
      this.update(card.id, { url: notice.url, design: true, reloads: card.reloads + 1 });
      return;
    }
    this.add({ url: notice.url, design: true, agent: true, machineId, source }, false);
  }

  show(id: number): number {
    if (!this.page(id)) return id;
    this.set({ ...this.state, shown: id, pages: this.state.pages.map((p) => (p.shown === (p.id === id) ? p : { ...p, shown: p.id === id })) });
    return id;
  }

  hide(id: number): void {
    if (this.state.shown !== id) return;
    this.set({ ...this.state, shown: null, pages: this.state.pages.map((p) => (p.id === id ? { ...p, shown: false } : p)) });
  }

  hideAll(): void {
    if (this.state.shown === null) return;
    this.hide(this.state.shown);
  }

  close(id: number): void {
    this.remove(id);
  }

  setDocked(docked: boolean): void {
    this.dockChanged = true;
    if (docked === this.state.docked) return;
    this.set({ ...this.state, docked });
    this.storage.setItem(BROWSER_KEY, JSON.stringify({ version: 1, docked })).catch(() => undefined);
  }

  private page(id: number): BrowserPage | undefined {
    return this.state.pages.find((p) => p.id === id);
  }

  private agentPage(url: string, machineId: string): BrowserPage | undefined {
    return this.state.pages.find((p) => p.agent && p.machineId === machineId && samePage(p.url, url));
  }

  private add(init: PageInit, shown: boolean): number {
    const id = this.next++;
    const page: BrowserPage = { ...init, id, shown, reloads: 0 };
    let pages = [...(shown ? this.state.pages.map((p) => (p.shown ? { ...p, shown: false } : p)) : this.state.pages), page];
    if (init.agent) pages = capAgents(pages);
    this.set({ ...this.state, pages, shown: shown ? id : this.state.shown });
    return id;
  }

  private update(id: number, change: Partial<BrowserPage>): void {
    this.set({ ...this.state, pages: this.state.pages.map((p) => (p.id === id ? { ...p, ...change } : p)) });
  }

  private remove(id: number): void {
    if (!this.page(id)) return;
    this.set({ ...this.state, pages: this.state.pages.filter((p) => p.id !== id), shown: this.state.shown === id ? null : this.state.shown });
  }

  private set(next: BrowserState): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}

function capAgents(pages: BrowserPage[]): BrowserPage[] {
  let extra = pages.filter((p) => p.agent).length - MAX_AGENT_PAGES;
  if (extra <= 0) return pages;
  return pages.filter((p) => {
    if (extra > 0 && p.agent && !p.shown) {
      extra--;
      return false;
    }
    return true;
  });
}

export function useBrowser(store: BrowserStore): BrowserState {
  return useSyncExternalStore(store.subscribe, store.snapshot);
}

let app: BrowserStore | null = null;

export function appBrowser(): BrowserStore {
  if (app) return app;
  let storage: KeyValueStorage;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    storage = (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    storage = new MemoryStorage();
  }
  app = new BrowserStore(storage);
  void app.load();
  return app;
}

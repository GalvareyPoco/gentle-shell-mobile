import { MemoryStorage } from '../../machines/store';
import { BROWSER_KEY, BrowserStore, MAX_AGENT_PAGES, MAX_AGENT_URL } from '../store';

const shown = (store: BrowserStore) => store.snapshot().pages.filter((p) => p.shown).map((p) => p.url);
const urls = (store: BrowserStore) => store.snapshot().pages.map((p) => p.url);

describe('BrowserStore', () => {
  it('shows what the user opens at once, one card at a time, and reuses the card of the same page', () => {
    const store = new BrowserStore(new MemoryStorage());
    const a = store.openUser('https://example.com/');
    expect(shown(store)).toEqual(['https://example.com/']);
    store.openUser('https://docs.rs');
    expect(shown(store)).toEqual(['https://docs.rs']);
    expect(store.openUser('https://EXAMPLE.com')).toBe(a);
    expect(urls(store)).toEqual(['https://example.com/', 'https://docs.rs']);
    expect(shown(store)).toEqual(['https://example.com/']);
  });

  it('opens a blank card for a new page, and its address becomes the page (or shows the card that has it)', () => {
    const store = new BrowserStore(new MemoryStorage());
    const blank = store.newPage();
    expect(store.snapshot().pages).toMatchObject([{ id: blank, url: '', shown: true }]);
    // A second "new page" shows the same blank card.
    expect(store.newPage()).toBe(blank);
    store.address(blank, 'https://example.com/');
    expect(store.snapshot().pages).toMatchObject([{ id: blank, url: 'https://example.com/', shown: true }]);
    const other = store.newPage();
    store.address(other, 'https://example.com');
    expect(store.snapshot().pages.map((p) => [p.id, p.shown])).toEqual([[blank, true]]);
  });

  it('keeps an agent’s page in the tray, hidden, once per machine and page (the same page again takes its address)', () => {
    const store = new BrowserStore(new MemoryStorage());
    store.agentWeb('http://localhost:5173/', 'm1', 'Fix the login form');
    store.agentWeb('http://localhost:5173', 'm1', 'Fix the login form');
    store.agentWeb('http://localhost:5173/', 'm2', 'Other');
    expect(store.snapshot().pages.map((p) => [p.url, p.machineId, p.agent, p.shown, p.source])).toEqual([
      ['http://localhost:5173', 'm1', true, false, 'Fix the login form'],
      ['http://localhost:5173/', 'm2', true, false, 'Other'],
    ]);
  });

  it('reloads an agent’s page that is open already instead of adding it', () => {
    const store = new BrowserStore(new MemoryStorage());
    const id = store.agentWeb('http://localhost:5173/', 'm1', 'S');
    store.show(id);
    store.agentWeb('http://localhost:5173/', 'm1', 'S');
    expect(store.snapshot().pages).toMatchObject([{ id, shown: true, reloads: 1 }]);
  });

  it('follows the design canvas: kept in the tray, reloaded on a refresh, removed when it stops', () => {
    const store = new BrowserStore(new MemoryStorage());
    store.agentWeb('http://localhost:3000/', 'm1', 'S');
    store.canvas({ kind: 'open', url: 'http://127.0.0.1:4100/tok/d/login/', refreshed: false }, 'm1', 'S');
    const design = store.snapshot().pages.find((p) => p.design)!;
    expect(design).toMatchObject({ url: 'http://127.0.0.1:4100/tok/d/login/', shown: false, agent: true, machineId: 'm1' });
    // Another design on the same canvas: the design card follows it.
    store.canvas({ kind: 'open', url: 'http://127.0.0.1:4100/tok/d/home/', refreshed: true }, 'm1', 'S');
    expect(store.snapshot().pages.filter((p) => p.design)).toMatchObject([{ id: design.id, url: 'http://127.0.0.1:4100/tok/d/home/', reloads: 1 }]);
    // A stop on another machine leaves it; its own machine's stop removes it.
    store.canvas({ kind: 'stopped' }, 'm2', 'S');
    expect(store.snapshot().pages.some((p) => p.design)).toBe(true);
    store.canvas({ kind: 'stopped' }, 'm1', 'S');
    expect(urls(store)).toEqual(['http://localhost:3000/']);
  });

  it('keeps at most MAX_AGENT_PAGES agent pages: the oldest hidden ones go first, never a shown one or the user’s own', () => {
    expect(MAX_AGENT_PAGES).toBe(50);
    const store = new BrowserStore(new MemoryStorage());
    const mine = store.openUser('https://example.com/');
    const first = store.agentWeb('http://localhost:1000/', 'm1', 'S');
    store.show(first);
    const blank = store.newPage();
    store.canvas({ kind: 'open', url: 'http://127.0.0.1:4100/tok/d/login/', refreshed: false }, 'm1', 'S');
    const N = MAX_AGENT_PAGES + 30;
    for (let i = 1; i <= N; i++) store.agentWeb(`http://localhost:${1000 + i}/`, 'm1', 'S');
    const pages = store.snapshot().pages;
    const agents = pages.filter((p) => p.agent);
    expect(agents).toHaveLength(MAX_AGENT_PAGES);
    // The user's pages stay; the newest agent pages stay; the oldest hidden ones went.
    expect(pages.some((p) => p.id === mine)).toBe(true);
    expect(pages.some((p) => p.id === blank)).toBe(true);
    expect(agents.at(-1)!.url).toBe(`http://localhost:${1000 + N}/`);
    expect(agents.some((p) => p.url === 'http://localhost:1001/')).toBe(false);
    expect(agents.some((p) => p.design)).toBe(false);
    // The blank card is shown now; show an agent page and keep adding: it stays.
    store.show(first);
    expect(pages.some((p) => p.id === first)).toBe(false);
    const kept = store.snapshot().pages.find((p) => p.agent)!;
    store.show(kept.id);
    for (let i = 1; i <= MAX_AGENT_PAGES + 5; i++) store.agentWeb(`http://localhost:${5000 + i}/`, 'm2', 'S');
    const after = store.snapshot();
    expect(after.pages.filter((p) => p.agent)).toHaveLength(MAX_AGENT_PAGES);
    expect(after.pages.find((p) => p.id === kept.id)).toMatchObject({ shown: true });
    expect(after.shown).toBe(kept.id);
    expect(after.pages.some((p) => p.id === mine)).toBe(true);
  });

  it('ignores an agent URL longer than MAX_AGENT_URL (page or canvas)', () => {
    expect(MAX_AGENT_URL).toBe(4096);
    const store = new BrowserStore(new MemoryStorage());
    const huge = `http://localhost:3000/${'a'.repeat(2 * 1024 * 1024)}`;
    const heard = jest.fn();
    store.subscribe(heard);
    store.agentWeb(huge, 'm1', 'S');
    store.canvas({ kind: 'open', url: `http://127.0.0.1:4100/tok/d/${'b'.repeat(5000)}/`, refreshed: false }, 'm1', 'S');
    expect(store.snapshot().pages).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
    // Right at the bound it is a page; an open canvas is not moved to a URL past it.
    const atBound = `http://localhost:3000/${'a'.repeat(MAX_AGENT_URL - 'http://localhost:3000/'.length)}`;
    expect(atBound).toHaveLength(MAX_AGENT_URL);
    store.agentWeb(atBound, 'm1', 'S');
    store.canvas({ kind: 'open', url: 'http://127.0.0.1:4100/tok/d/login/', refreshed: false }, 'm1', 'S');
    store.canvas({ kind: 'open', url: `http://127.0.0.1:4100/tok/d/${'b'.repeat(5000)}/`, refreshed: true }, 'm1', 'S');
    expect(store.snapshot().pages.map((p) => [p.url, p.reloads])).toEqual([
      [atBound, 0],
      ['http://127.0.0.1:4100/tok/d/login/', 0],
    ]);
  });

  it('hides, hides all, shows and closes from the tray', () => {
    const store = new BrowserStore(new MemoryStorage());
    const a = store.openUser('https://example.com/');
    const b = store.agentWeb('http://localhost:5173/', 'm1', 'S');
    store.show(b);
    expect(shown(store)).toEqual(['http://localhost:5173/']);
    store.hide(b);
    expect(shown(store)).toEqual([]);
    store.show(a);
    store.hideAll();
    expect(shown(store)).toEqual([]);
    store.close(a);
    expect(urls(store)).toEqual(['http://localhost:5173/']);
    expect(store.snapshot().shown).toBeNull();
  });

  it('keeps the card docked or floating on the phone, as the user last left it', async () => {
    const storage = new MemoryStorage();
    const store = await BrowserStore.load(storage);
    expect(store.snapshot().docked).toBe(false);
    store.setDocked(true);
    await Promise.resolve();
    expect(JSON.parse((await storage.getItem(BROWSER_KEY))!)).toEqual({ version: 1, docked: true });
    expect((await BrowserStore.load(storage)).snapshot().docked).toBe(true);
    await storage.setItem(BROWSER_KEY, '{"version":9,"docked":true}');
    expect((await BrowserStore.load(storage)).snapshot().docked).toBe(false);
  });

  it('tells its listeners, and keeps the same snapshot while nothing changes', () => {
    const store = new BrowserStore(new MemoryStorage());
    const heard = jest.fn();
    const stop = store.subscribe(heard);
    const before = store.snapshot();
    expect(store.snapshot()).toBe(before);
    store.openUser('https://example.com/');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(store.snapshot()).not.toBe(before);
    stop();
    store.hideAll();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

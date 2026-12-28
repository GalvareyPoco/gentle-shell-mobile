import { MemoryStorage } from '../../machines/store';
import { LAYOUT_KEY, LayoutStore } from '../layout';

const DEFAULTS = { left: true, right: true, rightWidth: 260, leftWidth: 260, tabs: 'vertical' };

describe('the layout store', () => {
  it('starts with both sidebars shown at the desktop’s default width and vertical tabs (a first launch shows them)', async () => {
    const store = await LayoutStore.load(new MemoryStorage());
    expect(store.snapshot()).toEqual(DEFAULTS);
  });

  it('reads back what was saved', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: false, right: false, rightWidth: 333, leftWidth: 321, tabs: 'horizontal' }));
    const store = await LayoutStore.load(storage);
    expect(store.snapshot()).toEqual({ left: false, right: false, rightWidth: 333, leftWidth: 321, tabs: 'horizontal' });
  });

  it('reads what an earlier version saved (no left width, no tab layout) with their defaults', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: false, right: true, rightWidth: 300 }));
    expect((await LayoutStore.load(storage)).snapshot()).toEqual({ left: false, right: true, rightWidth: 300, leftWidth: 260, tabs: 'vertical' });
  });

  it('reads a broken or foreign value as the defaults, and an out-of-range width held to the bounds', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, '{nope');
    expect((await LayoutStore.load(storage)).snapshot()).toEqual(DEFAULTS);
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 9, left: false }));
    expect((await LayoutStore.load(storage)).snapshot()).toEqual(DEFAULTS);
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: 'yes', right: false, rightWidth: 9000, leftWidth: 12, tabs: 'diagonal' }));
    expect((await LayoutStore.load(storage)).snapshot()).toEqual({ left: true, right: false, rightWidth: 480, leftWidth: 200, tabs: 'vertical' });
  });

  it('saves each change and tells its listeners', async () => {
    const storage = new MemoryStorage();
    const store = await LayoutStore.load(storage);
    const seen: unknown[] = [];
    const off = store.subscribe(() => seen.push(store.snapshot()));
    store.setLeft(false);
    store.setRight(false);
    store.setRightWidth(120);
    store.setLeftWidth(9000);
    await Promise.resolve();
    expect(seen).toEqual([
      { ...DEFAULTS, left: false },
      { ...DEFAULTS, left: false, right: false },
      { ...DEFAULTS, left: false, right: false, rightWidth: 200 },
      { ...DEFAULTS, left: false, right: false, rightWidth: 200, leftWidth: 480 },
    ]);
    expect(JSON.parse((await storage.getItem(LAYOUT_KEY))!)).toEqual({ version: 1, left: false, right: false, rightWidth: 200, leftWidth: 480, tabs: 'vertical' });
    off();
    store.setLeft(true);
    expect(seen).toHaveLength(4);
  });

  it('switches the tab layout; back to vertical tabs it shows the sidebar expanded (tab_panel.rs `set_tab_layout`)', async () => {
    const storage = new MemoryStorage();
    const store = await LayoutStore.load(storage);
    store.setLeft(false);
    store.setTabs('horizontal');
    expect(store.snapshot()).toMatchObject({ tabs: 'horizontal', left: false });
    expect(JSON.parse((await storage.getItem(LAYOUT_KEY))!)).toMatchObject({ tabs: 'horizontal' });
    store.setTabs('vertical');
    expect(store.snapshot()).toMatchObject({ tabs: 'vertical', left: true });
    expect(JSON.parse((await storage.getItem(LAYOUT_KEY))!)).toMatchObject({ tabs: 'vertical', left: true });
  });

  it('does not compact the sidebar with horizontal tabs (tab_panel.rs `set_sidebar_compact`)', async () => {
    const store = await LayoutStore.load(new MemoryStorage());
    store.setTabs('horizontal');
    const listener = jest.fn();
    store.subscribe(listener);
    store.setCompact(true);
    expect(store.snapshot().left).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    store.setTabs('vertical');
    store.setCompact(true);
    expect(store.snapshot().left).toBe(false);
    store.setCompact(false);
    expect(store.snapshot().left).toBe(true);
  });

  it('does not save or tell anyone when nothing changes', async () => {
    const storage = new MemoryStorage();
    const store = await LayoutStore.load(storage);
    const listener = jest.fn();
    store.subscribe(listener);
    store.setLeft(true);
    store.setRightWidth(260);
    store.setLeftWidth(260);
    store.setTabs('vertical');
    expect(listener).not.toHaveBeenCalled();
    expect(await storage.getItem(LAYOUT_KEY)).toBeNull();
  });

  it('keeps a change made before the saved choice was read', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: true, right: false, rightWidth: 300 }));
    const store = new LayoutStore(storage);
    const loading = store.load();
    store.setLeft(false);
    await loading;
    expect(store.snapshot().left).toBe(false);
  });

  it('keeps the workspaces’ names given in the palette (the desktop renames a workspace: palette/keyboard.rs `finish_rename`)', async () => {
    const storage = new MemoryStorage();
    const store = await LayoutStore.load(storage);
    expect(store.workspaceNames()).toEqual({});
    const listener = jest.fn();
    store.subscribe(listener);
    store.renameWorkspace('m1:/home/me/shop', '  Shop front ');
    expect(store.workspaceNames()).toEqual({ 'm1:/home/me/shop': 'Shop front' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.snapshot()).toEqual(DEFAULTS);
    expect(JSON.parse((await storage.getItem(LAYOUT_KEY))!)).toEqual({ version: 1, ...DEFAULTS, names: { 'm1:/home/me/shop': 'Shop front' } });
    expect((await LayoutStore.load(storage)).workspaceNames()).toEqual({ 'm1:/home/me/shop': 'Shop front' });
    store.renameWorkspace('m1:/home/me/shop', 'Shop front');
    expect(listener).toHaveBeenCalledTimes(1);
    store.renameWorkspace('m1:/home/me/shop', '   ');
    expect(store.workspaceNames()).toEqual({});
    expect(JSON.parse((await storage.getItem(LAYOUT_KEY))!)).toEqual({ version: 1, ...DEFAULTS });
  });

  it('reads names that are not text as none', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, names: { a: 'Kept', b: 3, c: '', d: null } }));
    expect((await LayoutStore.load(storage)).workspaceNames()).toEqual({ a: 'Kept' });
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, names: ['x'] }));
    expect((await LayoutStore.load(storage)).workspaceNames()).toEqual({});
  });

  it('remembers what is folded in the sidebar: the workspaces folded and the machines open', async () => {
    const storage = new MemoryStorage();
    const store = await LayoutStore.load(storage);
    expect(store.folds()).toEqual({ workspaces: [], machines: [] });
    const listener = jest.fn();
    store.subscribe(listener);
    store.foldWorkspace('m1:/home/me/shop', true);
    store.openMachines(['m1', 'm2'], true);
    store.openMachines(['m1'], false);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(store.snapshot()).toEqual(DEFAULTS);
    expect((await LayoutStore.load(storage)).folds()).toEqual({ workspaces: ['m1:/home/me/shop'], machines: ['m2'] });
    store.foldWorkspace('m1:/home/me/shop', true);
    store.openMachines(['m2'], true);
    expect(listener).toHaveBeenCalledTimes(3);
    store.foldWorkspace('m1:/home/me/shop', false);
    store.openMachines(['m2'], false);
    expect(JSON.parse((await storage.getItem(LAYOUT_KEY))!)).toEqual({ version: 1, ...DEFAULTS });
  });

  it('forgets the folds of a machine that is gone, and reads a broken fold as none', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, folds: { workspaces: ['m1:/a', 'm10:/b', 3], machines: ['m1', 'm10', null] } }));
    const store = await LayoutStore.load(storage);
    expect(store.folds()).toEqual({ workspaces: ['m1:/a', 'm10:/b'], machines: ['m1', 'm10'] });
    store.pruneFolds(['m10']);
    expect(store.folds()).toEqual({ workspaces: ['m10:/b'], machines: ['m10'] });
    for (const folds of [null, [], 'x', { workspaces: 'm1:/a', machines: {} }]) {
      await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, folds }));
      expect((await LayoutStore.load(storage)).folds()).toEqual({ workspaces: [], machines: [] });
    }
  });

  it('keeps working on memory when the storage fails', async () => {
    const storage = { getItem: async () => Promise.reject(new Error('no module')), setItem: async () => Promise.reject(new Error('no module')) };
    const store = await LayoutStore.load(storage);
    expect(store.snapshot()).toEqual(DEFAULTS);
    store.setRight(false);
    await Promise.resolve();
    expect(store.snapshot().right).toBe(false);
  });
});

describe('the layout store on corrupted saved values', () => {
  it('reads corrupted saved values as the defaults, widths held to the bounds', async () => {
    const cases: [string, number][] = [
      ['{"version":1,"rightWidth":1e999}', 260],
      ['{"version":1,"rightWidth":"300"}', 260],
      ['{"version":1,"rightWidth":-5}', 200],
      ['{"version":1,"rightWidth":9999}', 480],
      ['{"version":2,"rightWidth":400}', 260],
      ['[1]', 260],
      ['null', 260],
      ['garbage', 260],
      ['{"version":1,"rightWidth":0}', 200],
      ['{"version":1,"rightWidth":null,"left":"no","right":1}', 260],
    ];
    for (const [raw, width] of cases) {
      const s = new MemoryStorage();
      await s.setItem(LAYOUT_KEY, raw);
      const l = await LayoutStore.load(s);
      expect([raw, l.snapshot().rightWidth]).toEqual([raw, width]);
      expect(typeof l.snapshot().left).toBe('boolean');
    }
  });

  it('reads anything else as a usable layout: one of the two tab layouts, both widths within 200–480, the left sidebar on or off', async () => {
    for (const raw of ['null', '[]', '"x"', '7', '{', '', '{"version":1,"left":"yes","right":1,"rightWidth":"a","leftWidth":null,"tabs":"diag"}', '{"version":1,"leftWidth":1e9,"rightWidth":-5}', '{"version":1,"leftWidth":null,"rightWidth":1e400}']) {
      const storage = new MemoryStorage();
      await storage.setItem(LAYOUT_KEY, raw);
      const p = (await LayoutStore.load(storage)).snapshot();
      expect(['vertical', 'horizontal']).toContain(p.tabs);
      expect(p.leftWidth).toBeGreaterThanOrEqual(200);
      expect(p.leftWidth).toBeLessThanOrEqual(480);
      expect(p.rightWidth).toBeGreaterThanOrEqual(200);
      expect(p.rightWidth).toBeLessThanOrEqual(480);
      expect(typeof p.left).toBe('boolean');
    }
  });
});

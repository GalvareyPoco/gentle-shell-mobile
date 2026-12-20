import { MemoryStorage } from '../../machines/store';
import { RECENT_FOLDERS, WORKSPACES_KEY, WorkspaceStore } from '../workspaces';
import { flush } from '../../testing/relayHarness';

describe('the remembered workspace folders', () => {
  it('remembers a machine’s folders, newest first, once each, without trailing separators', async () => {
    const store = await WorkspaceStore.load(new MemoryStorage());
    store.remember('m1', ['/home/x/webapp/', '/']);
    store.remember('m1', ['/srv/api', '/home/x/webapp']);
    expect(store.snapshot()).toEqual({ m1: ['/srv/api', '/home/x/webapp', '/'] });
    // Other machines keep their own.
    store.remember('m2', ['/d']);
    expect(store.snapshot().m1).toEqual(['/srv/api', '/home/x/webapp', '/']);
    expect(store.snapshot().m2).toEqual(['/d']);
  });

  it('ignores empty folders and keeps the same snapshot when nothing changes', async () => {
    const store = await WorkspaceStore.load(new MemoryStorage());
    store.remember('m1', ['/a', '/b']);
    const before = store.snapshot();
    let calls = 0;
    store.subscribe(() => calls++);
    store.remember('m1', ['/a', '', '  ']);
    expect(store.snapshot()).toBe(before);
    expect(calls).toBe(0);
  });

  it(`keeps the ${RECENT_FOLDERS} most recent per machine`, async () => {
    expect(RECENT_FOLDERS).toBe(30);
    const store = await WorkspaceStore.load(new MemoryStorage());
    for (let i = 0; i < RECENT_FOLDERS + 5; i++) store.remember('m1', [`/f${i}`]);
    const kept = store.snapshot().m1;
    expect(kept).toHaveLength(RECENT_FOLDERS);
    expect(kept[0]).toBe(`/f${RECENT_FOLDERS + 4}`);
    expect(kept).not.toContain('/f0');
    expect(kept).not.toContain('/f4');
    expect(kept).toContain('/f5');
  });

  it('forgets one folder, only that one, and a machine with none left lists nothing', async () => {
    const store = await WorkspaceStore.load(new MemoryStorage());
    store.remember('m1', ['/home/x/webapp', '/']);
    store.forget('m1', '/home/x/webapp/');
    expect(store.snapshot()).toEqual({ m1: ['/'] });
    store.forget('m1', '/');
    expect(store.snapshot()).toEqual({});
    // Forgetting what isn't there changes nothing.
    const before = store.snapshot();
    store.forget('m9', '/x');
    expect(store.snapshot()).toBe(before);
  });

  it('drops the folders of machines no longer on the phone', async () => {
    const store = await WorkspaceStore.load(new MemoryStorage());
    store.remember('m1', ['/a']);
    store.remember('m2', ['/b']);
    store.prune(['m2']);
    expect(store.snapshot()).toEqual({ m2: ['/b'] });
  });

  it('comes back after a reload, forgotten ones too', async () => {
    const storage = new MemoryStorage();
    const store = await WorkspaceStore.load(storage);
    store.remember('m1', ['/home/x/webapp', '/', '/tmp']);
    store.forget('m1', '/tmp');
    await flush();
    const again = await WorkspaceStore.load(storage);
    expect(again.snapshot()).toEqual({ m1: ['/home/x/webapp', '/'] });
  });

  it('reads a broken or foreign saved value as nothing remembered', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(WORKSPACES_KEY, '{nope');
    expect((await WorkspaceStore.load(storage)).snapshot()).toEqual({});
    await storage.setItem(WORKSPACES_KEY, JSON.stringify({ machines: { m1: ['/a', 3, '', '/a'], m2: 'x' } }));
    expect((await WorkspaceStore.load(storage)).snapshot()).toEqual({ m1: ['/a'] });
  });

  it('keeps what was seen before the saved folders finished loading, ahead of them', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(WORKSPACES_KEY, JSON.stringify({ machines: { m1: ['/old', '/both'] } }));
    const store = new WorkspaceStore(storage);
    store.remember('m1', ['/new', '/both']);
    await store.load();
    expect(store.snapshot()).toEqual({ m1: ['/new', '/both', '/old'] });
  });
});

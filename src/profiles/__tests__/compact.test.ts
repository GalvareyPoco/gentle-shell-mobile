import { MemoryStorage } from '../../machines/store';
import { COMPACT_KEY, CompactList } from '../compact';

describe('the compact list, remembered on the phone', () => {
  it('starts off, and a choice comes back on the next start', async () => {
    const storage = new MemoryStorage();
    const first = new CompactList(storage);
    await first.load();
    expect(first.snapshot()).toBe(false);
    first.set(true);
    expect(first.snapshot()).toBe(true);
    const next = new CompactList(storage);
    await next.load();
    expect(next.snapshot()).toBe(true);
    next.set(false);
    const last = new CompactList(storage);
    await last.load();
    expect(last.snapshot()).toBe(false);
  });

  it('a saved value it can’t read is off', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(COMPACT_KEY, '"no"');
    const list = new CompactList(storage);
    await list.load();
    expect(list.snapshot()).toBe(false);
  });

  it('a choice made before the saved one was read wins, and its listeners hear it', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(COMPACT_KEY, 'false');
    const list = new CompactList(storage);
    const heard = jest.fn();
    list.subscribe(heard);
    const loading = list.load();
    list.set(true);
    await loading;
    expect(list.snapshot()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('a storage that fails keeps the choice while the app runs', async () => {
    const list = new CompactList({ getItem: () => Promise.reject(new Error('no')), setItem: () => Promise.reject(new Error('full')) });
    await list.load();
    list.set(true);
    await Promise.resolve();
    expect(list.snapshot()).toBe(true);
  });
});

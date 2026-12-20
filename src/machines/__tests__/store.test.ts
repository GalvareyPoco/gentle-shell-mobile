import { MachineStore, MemoryStorage, STORAGE_KEY } from '../store';

function ids() {
  let n = 0;
  return () => `m${++n}`;
}

describe('MachineStore', () => {
  it('persists add, rename and remove across loads', async () => {
    const storage = new MemoryStorage();
    const store = await MachineStore.load(storage, ids());
    expect(store.machines).toEqual([]);

    const work = await store.add({ name: 'Workstation', address: 'ts://workstation' });
    const lap = await store.add({ name: '  ', address: 'laptop:5000' });
    expect(work).toEqual({ id: 'm1', name: 'Workstation', host: 'workstation', port: 47471 });
    expect(lap).toEqual({ id: 'm2', name: 'laptop', host: 'laptop', port: 5000 });
    expect((await MachineStore.load(storage)).machines).toEqual([work, lap]);

    await store.rename('m1', ' Desk ');
    expect((await MachineStore.load(storage)).machines).toEqual([{ ...work, name: 'Desk' }, lap]);

    await store.remove('m2');
    expect((await MachineStore.load(storage)).machines).toEqual([{ ...work, name: 'Desk' }]);
    expect(store.machines).toEqual([{ ...work, name: 'Desk' }]);
  });

  it('rejects a bad or duplicate address and leaves the stored list unchanged', async () => {
    const storage = new MemoryStorage();
    const store = await MachineStore.load(storage, ids());
    await store.add({ name: 'Workstation', address: 'workstation' });
    const saved = await storage.getItem(STORAGE_KEY);

    await expect(store.add({ name: 'Bad', address: 'http://x' })).rejects.toThrow('Not a machine address: http://x');
    await expect(store.add({ name: 'Again', address: 'tailscale://workstation:47471' })).rejects.toThrow(
      'Workstation already uses workstation:47471',
    );
    await expect(store.rename('m1', '   ')).rejects.toThrow('A machine needs a name');
    expect(await storage.getItem(STORAGE_KEY)).toBe(saved);
    expect(store.machines).toHaveLength(1);
  });

  it('notifies subscribers of each change', async () => {
    const store = await MachineStore.load(new MemoryStorage(), ids());
    const seen: number[] = [];
    store.subscribe(() => seen.push(store.machines.length));
    await store.add({ name: 'A', address: 'a' });
    await store.rename('m1', 'B');
    await store.remove('m1');
    expect(seen).toEqual([1, 1, 0]);
  });
});

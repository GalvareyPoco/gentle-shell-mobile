import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import { AttentionStore, ATTENTION_KEY } from '../attention';

const box = (state: string, since = 1): MachineView[] => [
  {
    machine: { id: 'box', name: 'Workstation', host: 'box', port: 47471 } as unknown as MachineView['machine'],
    state: 'connected',
    sessions: [{ id: 'a', title: 'A', state, since }],
    listed: true,
    reason: null,
    capabilities: NO_CAPABILITIES,
    via: null,
    unreachable: [],
  },
];
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Later and the finished ones, kept on this phone', () => {
  it('tells who listens, only when something changes', () => {
    const store = new AttentionStore(new MemoryStorage());
    const heard = jest.fn();
    store.subscribe(heard);
    store.follow(box('idle'), null);
    expect(heard).not.toHaveBeenCalled();
    store.follow(box('working'), null);
    store.follow(box('idle'), null);
    expect(store.snapshot().finished).toEqual(['box/a']);
    expect(heard).toHaveBeenCalledTimes(2);
    store.follow(box('idle'), 'box/a');
    expect(store.snapshot().finished).toEqual([]);
  });

  it('are there the next time the app starts, and what ended meanwhile is finished', async () => {
    const storage = new MemoryStorage();
    const before = new AttentionStore(storage);
    before.follow(box('working'), null);
    await settled();
    const after = new AttentionStore(storage);
    after.follow(box('idle'), null);
    expect(after.snapshot().finished).toEqual([]);
    await after.load();
    expect(after.snapshot().finished).toEqual(['box/a']);
  });

  it('a chat on screen that ended after the app closed is finished unseen at the next start; seen on screen, it is not', async () => {
    const storage = new MemoryStorage();
    const before = new AttentionStore(storage);
    before.follow(box('working'), 'box/a');
    expect(before.snapshot().finished).toEqual([]);
    await settled();
    const after = new AttentionStore(storage);
    await after.load();
    after.follow(box('idle'), null);
    expect(after.snapshot().finished).toEqual(['box/a']);
    after.follow(box('idle'), 'box/a');
    after.follow(box('idle'), null);
    expect(after.snapshot().finished).toEqual([]);
    before.follow(box('idle'), 'box/a');
    before.follow(box('idle'), null);
    expect(before.snapshot().finished).toEqual([]);
  });

  it('puts one off and undoes it, saved both times', async () => {
    const storage = new MemoryStorage();
    const store = new AttentionStore(storage);
    store.follow(box('waiting', 7), null);
    store.putOff({ key: 'box/a', since: 7 });
    expect(store.snapshot().later).toEqual([{ key: 'box/a', since: 7 }]);
    await settled();
    const again = new AttentionStore(storage);
    await again.load();
    expect(again.snapshot().later).toEqual([{ key: 'box/a', since: 7 }]);
    store.undoPutOff('box/a');
    expect(store.snapshot().later).toEqual([]);
    await settled();
    expect(JSON.parse((await storage.getItem(ATTENTION_KEY))!).later).toEqual([]);
  });

  it.each(['not json', '[]', '{"later":[{"key":3}],"finished":"x","working":[null]}', 'null'])('starts empty from %s', async (saved) => {
    const storage = new MemoryStorage();
    await storage.setItem(ATTENTION_KEY, saved);
    const store = new AttentionStore(storage);
    await store.load();
    expect(store.snapshot()).toEqual({ working: [], finished: [], later: [] });
  });

  it('goes on in memory when the storage fails', async () => {
    const store = new AttentionStore({ getItem: () => Promise.reject(new Error('no')), setItem: () => Promise.reject(new Error('no')) });
    await store.load();
    store.follow(box('working'), null);
    store.follow(box('idle'), null);
    await settled();
    expect(store.snapshot().finished).toEqual(['box/a']);
  });
});

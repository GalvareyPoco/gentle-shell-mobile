import { waitFor } from '@testing-library/react-native';

import { MemoryStorage } from '../machines/store';
import { FakeClock } from '../testing/fakeClock';
import { flush } from '../testing/relayHarness';
import { DRAFT_SAVE_DELAY_MS, DRAFTS_KEY, DraftStore, type DraftStoreOptions, draftKey, MAX_DRAFTS } from './drafts';

/** A storage that counts its writes. */
class CountingStorage extends MemoryStorage {
  writes = 0;
  async setItem(key: string, value: string): Promise<void> {
    this.writes++;
    await super.setItem(key, value);
  }
}

let clock: FakeClock;
/** A store on the test's clock. */
const draftStore = <I = unknown>(options: DraftStoreOptions) => new DraftStore<I>({ clock, ...options });

/** Run the pending save and let its write land. */
async function settle() {
  clock.advance(DRAFT_SAVE_DELAY_MS);
  await flush();
}

async function stored(storage: MemoryStorage): Promise<{ key: string; text: string }[]> {
  const raw = await storage.getItem(DRAFTS_KEY);
  return raw ? (JSON.parse(raw) as { key: string; text: string }[]).map(({ key, text }) => ({ key, text })) : [];
}

beforeEach(() => {
  clock = new FakeClock();
});

describe('DraftStore', () => {
  const A = draftKey('m-1', 's-1');
  const B = draftKey('m-1', 's-2');

  it('keeps a draft per session (machine id + session id)', async () => {
    const store = draftStore({ storage: new MemoryStorage() });
    await store.load();
    store.set(A, 'first');
    store.set(B, 'second');
    store.set(draftKey('m-2', 's-1'), 'other machine');
    expect(store.get(A)?.text).toBe('first');
    expect(store.get(B)?.text).toBe('second');
    expect(store.get(draftKey('m-2', 's-1'))?.text).toBe('other machine');
    expect(store.get(draftKey('m-2', 's-2'))).toBeNull();
  });

  it('debounces writes: many edits, one write after the delay', async () => {
    const storage = new CountingStorage();
    const store = draftStore({ storage });
    await store.load();
    for (const text of ['h', 'he', 'hel', 'hell', 'hello']) {
      store.set(A, text);
      clock.advance(DRAFT_SAVE_DELAY_MS / 2);
    }
    await flush();
    expect(storage.writes).toBe(0);
    await settle();
    expect(storage.writes).toBe(1);
    expect(await stored(storage)).toEqual([{ key: A, text: 'hello' }]);
  });

  it('restores the text after a restart (a new store over the same storage)', async () => {
    const storage = new MemoryStorage();
    const before = draftStore({ storage });
    await before.load();
    before.set(A, 'half a thought', [{ uri: 'file:///tmp/picked.jpg' }]);
    await settle();

    const after = draftStore<{ uri: string }>({ storage });
    expect(after.get(A)).toBeNull(); // not loaded yet
    await after.load();
    // Text only: picked images are not persisted (their temporary files may be gone).
    expect(after.get(A)).toEqual(expect.objectContaining({ text: 'half a thought', images: [] }));
  });

  it('keeps pending images in memory for the app run', async () => {
    const store = draftStore<{ uri: string }>({ storage: new MemoryStorage() });
    await store.load();
    const image = { uri: 'file:///tmp/picked.jpg' };
    store.set(A, '', [image]);
    expect(store.get(A)?.images).toEqual([image]);
  });

  it('clearing the text (and no images) removes the stored draft', async () => {
    const storage = new MemoryStorage();
    const store = draftStore({ storage });
    await store.load();
    store.set(A, 'something');
    store.set(B, 'keep me');
    await settle();
    store.set(A, '');
    expect(store.get(A)).toBeNull();
    await settle();
    expect(await stored(storage)).toEqual([{ key: B, text: 'keep me' }]);
  });

  it('sent() clears a draft that still holds what was sent, and keeps one edited since', async () => {
    const storage = new MemoryStorage();
    const store = draftStore({ storage });
    await store.load();
    store.set(A, '  ship it  ');
    store.sent(A, 'ship it');
    expect(store.get(A)).toBeNull();
    store.set(B, 'newer text');
    store.sent(B, 'older text');
    expect(store.get(B)?.text).toBe('newer text');
    await settle();
    expect(await stored(storage)).toEqual([{ key: B, text: 'newer text' }]);
  });

  it(`keeps only the ${MAX_DRAFTS} most recently edited drafts`, async () => {
    let now = 1000;
    const storage = new MemoryStorage();
    const store = draftStore({ storage, now: () => now++ });
    await store.load();
    for (let i = 0; i < MAX_DRAFTS + 5; i++) store.set(draftKey('m', `s-${i}`), `draft ${i}`);
    // Editing an old one makes it recent again.
    store.set(draftKey('m', 's-0'), 'draft 0 again');
    store.set(draftKey('m', 's-99'), 'newest');
    await settle();
    const kept = await stored(storage);
    expect(kept).toHaveLength(MAX_DRAFTS);
    expect(kept.map((d) => d.key)).toContain(draftKey('m', 's-0'));
    expect(kept.map((d) => d.key)).toContain(draftKey('m', 's-99'));
    // s-0 … s-54, then s-0 again and s-99: the six oldest edits went.
    for (const gone of [1, 2, 3, 4, 5, 6]) expect(store.get(draftKey('m', `s-${gone}`))).toBeNull();
    expect(store.get(draftKey('m', 's-7'))?.text).toBe('draft 7');

    const restarted = draftStore({ storage });
    await restarted.load();
    expect(restarted.get(draftKey('m', 's-1'))).toBeNull();
    expect(restarted.get(draftKey('m', 's-99'))?.text).toBe('newest');
  });

  it('flush() writes at once; an edit before load is not overwritten by the stored one', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(DRAFTS_KEY, JSON.stringify([{ key: A, text: 'stored', editedAt: 1 }, { key: B, text: 'other', editedAt: 1 }]));
    const store = draftStore({ storage });
    store.set(A, 'typed before load');
    await store.flush();
    expect(store.get(A)?.text).toBe('typed before load');
    expect(store.get(B)?.text).toBe('other');
    expect(await stored(storage)).toEqual(expect.arrayContaining([{ key: A, text: 'typed before load' }, { key: B, text: 'other' }]));
  });

  it('without a clock, saves on the real timers', async () => {
    const storage = new MemoryStorage();
    const store = new DraftStore({ storage, delayMs: 1 });
    await store.load();
    store.set(A, 'on real time');
    await waitFor(async () => expect(await stored(storage)).toEqual([{ key: A, text: 'on real time' }]));
  });

  it('ignores a broken stored value and a failing storage', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(DRAFTS_KEY, '{not json');
    const store = draftStore({ storage });
    await store.load();
    expect(store.get(A)).toBeNull();

    const failing = draftStore({
      storage: { getItem: () => Promise.reject(new Error('disk')), setItem: () => Promise.reject(new Error('disk')) },
    });
    await failing.load();
    failing.set(A, 'still here');
    await expect(failing.flush()).resolves.toBeUndefined();
    expect(failing.get(A)?.text).toBe('still here');
  });
});

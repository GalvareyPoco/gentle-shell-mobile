import { waitFor } from '@testing-library/react-native';

import { MemoryStorage } from '../machines/store';
import { FakeClock } from '../testing/fakeClock';
import { flush } from '../testing/relayHarness';
import { DRAFT_SAVE_DELAY_MS, DRAFTS_KEY, DraftStore, type DraftStoreOptions, draftKey, MAX_DRAFTS } from './drafts';

class CountingStorage extends MemoryStorage {
  writes = 0;
  async setItem(key: string, value: string): Promise<void> {
    this.writes++;
    await super.setItem(key, value);
  }
}

let clock: FakeClock;
const draftStore = <I = unknown>(options: DraftStoreOptions) => new DraftStore<I>({ clock, ...options });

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
    expect(after.get(A)).toBeNull();
    await after.load();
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

  it('sent() takes out what went, and keeps the words dictated after it, in any order two messages arrive', async () => {
    const store = new DraftStore({ storage: new MemoryStorage() });
    await store.load();
    const both = () => {
      store.set(A, 'hello');
      const first = store.sending(A, 'hello');
      store.dictated(A);
      store.amend(A, (text) => `${text} more`);
      return { first, second: store.sending(A, 'hello more') };
    };
    const inOrder = both();
    store.sent(A, 'hello', [], [], inOrder.first);
    expect(store.get(A)?.text).toBe('hello more');
    store.sent(A, 'hello more', [], [], inOrder.second);
    expect(store.get(A)).toBeNull();
    const crossed = both();
    store.sent(A, 'hello more', [], [], crossed.second);
    store.sent(A, 'hello', [], [], crossed.first);
    expect(store.get(A)).toBeNull();
    const refused = both();
    store.notSent(A, refused.second);
    store.sent(A, 'hello', [], [], refused.first);
    expect(store.get(A)?.text).toBe('more');
  });

  describe('three messages in a row, each including the one before', () => {
    const three = async () => {
      const store = new DraftStore<string>({ storage: new MemoryStorage() });
      await store.load();
      const file = { name: 'a.log' } as never;
      store.set(A, 'one', ['photo'], [file]);
      const texts = ['one', 'one two', 'one two three'];
      const going = [store.sending(A, texts[0]!)];
      for (const [i, words] of [' two', ' three'].entries()) {
        store.dictated(A);
        store.amend(A, (text) => text + words);
        going.push(store.sending(A, texts[i + 1]!));
      }
      const answer = (i: number, taken: boolean) => (taken ? store.sent(A, texts[i]!, i ? [] : ['photo'], i ? [] : [file], going[i]) : store.notSent(A, going[i]!));
      return { store, answer };
    };

    it.each([
      ['first taken', [[0, true], [1, false], [2, false]], 'two three'],
      ['first two taken', [[0, true], [1, true], [2, false]], 'three'],
      ['first two taken, the second before', [[1, true], [0, true], [2, false]], 'three'],
      ['only the second taken', [[0, false], [1, true], [2, false]], 'three'],
      ['the last refused at first', [[2, false], [0, true], [1, false]], 'two three'],
      ['the last refused, then the second and the first taken', [[2, false], [1, true], [0, true]], 'three'],
      ['the last taken', [[0, true], [1, false], [2, true]], ''],
      ['all refused', [[0, false], [1, false], [2, false]], 'one two three'],
    ] as [string, [number, boolean][], string][])('%s', async (_what, answers, left) => {
      const { store, answer } = await three();
      for (const [i, taken] of answers) answer(i, taken);
      expect(store.get(A)?.text ?? '').toBe(left);
      const firstTaken = answers.some(([i, taken]) => i === 0 && taken);
      expect(store.get(A)?.images ?? []).toEqual(firstTaken ? [] : store.get(A) ? ['photo'] : []);
      expect(store.get(A)?.files?.length ?? 0).toBe(firstTaken || !store.get(A) ? 0 : 1);
    });

    it('a text the person wrote again meanwhile stays whole', async () => {
      const { store, answer } = await three();
      answer(0, true);
      store.set(A, 'on', [], []);
      store.set(A, 'one two three', [], []);
      answer(1, false);
      answer(2, false);
      expect(store.get(A)?.text).toBe('one two three');
    });
  });

  it('sent() keeps whole a text the person went on typing, or wrote again', async () => {
    const store = new DraftStore({ storage: new MemoryStorage() });
    await store.load();
    store.set(A, 'hello');
    const first = store.sending(A, 'hello');
    store.set(A, 'hello there');
    store.sent(A, 'hello', [], [], first);
    expect(store.get(A)?.text).toBe('hello there');
    store.set(A, 'hello');
    const second = store.sending(A, 'hello');
    store.set(A, '');
    store.set(A, 'hello');
    store.sent(A, 'hello', [], [], second);
    expect(store.get(A)?.text).toBe('hello');
  });

  it('amend() rewrites the text alone: its images, files and what the person has to know stay, and whoever shows it reads it again', async () => {
    const store = new DraftStore<string>({ storage: new MemoryStorage() });
    await store.load();
    const file = { name: 'a.log' } as never;
    store.set(A, 'before', ['one'], [file]);
    store.giveBack(A, { text: '', images: [], notes: ['It was not sent'] });
    const seen: (string | undefined)[] = [];
    store.onReturned(A, () => seen.push(store.get(A)?.text));
    store.amend(A, (text) => `${text} after`);
    expect(store.get(A)).toMatchObject({ text: 'before after', images: ['one'], files: [file], notes: ['It was not sent'] });
    expect(seen).toEqual(['before after']);
    store.amend(B, (text) => `${text}new`);
    expect(store.get(B)).toMatchObject({ text: 'new', images: [] });
  });

  it('a reason given back to an empty draft waits to be said, once', async () => {
    const store = new DraftStore<string>({ storage: new MemoryStorage() });
    await store.load();
    store.giveBack(A, { text: '', images: [], notes: ['Could not reload'] });
    store.sent(A, 'hello', [], [], store.sending(A, 'hello'));
    expect(store.get(A)).toMatchObject({ text: '', images: [], notes: ['Could not reload'] });
    store.told(A);
    expect(store.get(A)).toBeNull();
    store.giveBack(B, { text: 'kept', images: [], notes: ['Not sent'] });
    store.told(B);
    expect(store.get(B)).toMatchObject({ text: 'kept', notes: ['Not sent'] });
    store.giveBack(A, { text: '', images: [], notes: [] });
    expect(store.get(A)).toBeNull();
  });

  it(`keeps only the ${MAX_DRAFTS} most recently edited drafts`, async () => {
    let now = 1000;
    const storage = new MemoryStorage();
    const store = draftStore({ storage, now: () => now++ });
    await store.load();
    for (let i = 0; i < MAX_DRAFTS + 5; i++) store.set(draftKey('m', `s-${i}`), `draft ${i}`);
    store.set(draftKey('m', 's-0'), 'draft 0 again');
    store.set(draftKey('m', 's-99'), 'newest');
    await settle();
    const kept = await stored(storage);
    expect(kept).toHaveLength(MAX_DRAFTS);
    expect(kept.map((d) => d.key)).toContain(draftKey('m', 's-0'));
    expect(kept.map((d) => d.key)).toContain(draftKey('m', 's-99'));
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

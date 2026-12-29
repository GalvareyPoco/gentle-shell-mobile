import { waitFor } from '@testing-library/react-native';

import { MemoryStorage } from '../machines/store';
import { put } from '../testing/chatWork';
import { FakeClock } from '../testing/fakeClock';
import { flush } from '../testing/relayHarness';
import { chatKey, ChatWorks, NEW_CHAT, placeOf, type ChatWork } from './chatWork';
import { DRAFT_SAVE_DELAY_MS, DRAFTS_KEY, type DraftStoreOptions, MAX_DRAFTS } from './drafts';
import { AttachedFile } from './files';
import type { Picked } from './picks';

class CountingStorage extends MemoryStorage {
  writes = 0;
  async setItem(key: string, value: string): Promise<void> {
    this.writes++;
    await super.setItem(key, value);
  }
}

const A = chatKey('m-1', 's-1');
const B = chatKey('m-1', 's-2');
const OUT = JSON.stringify(['center', 'out']);
const MAYBE_SENT = /the app closed.*Check the conversation before sending it again/;

let clock: FakeClock;
beforeEach(() => {
  clock = new FakeClock();
});

const works = (options: Partial<DraftStoreOptions> = {}) => new ChatWorks<string>({ clock, storage: new MemoryStorage(), ...options });
async function ready(options: Partial<DraftStoreOptions> = {}) {
  const chats = works(options);
  await chats.load();
  return chats;
}
async function settle() {
  clock.advance(DRAFT_SAVE_DELAY_MS);
  await flush();
}
async function stored(storage: MemoryStorage): Promise<{ key: string; text: string }[]> {
  const raw = await storage.getItem(DRAFTS_KEY);
  return raw ? (JSON.parse(raw) as { key: string; text: string }[]).map(({ key, text }) => ({ key, text })) : [];
}
function file(name = 'a.log') {
  const release = jest.fn();
  return { release, file: new AttachedFile({ name, size: 3, read: async () => 'QUJD', release }) };
}
function reading(work: ChatWork<string>) {
  let end!: (picked: Partial<Picked<string>>) => void;
  const done = work.attach(() => new Promise((resolve) => (end = (picked) => resolve({ images: [], files: [], errors: [], ...picked }))));
  return async (picked: Partial<Picked<string>>) => {
    end(picked);
    await done;
  };
}
function sending(work: ChatWork<string>) {
  let take!: () => void;
  let refuse!: (error: Error) => void;
  const sent = work.send(() => new Promise<void>((resolve, reject) => ([take, refuse] = [resolve, reject])));
  const end = sent.catch(() => undefined);
  return {
    taken: async () => (take(), end),
    refused: async (why = 'busy') => (refuse(new Error(why)), end),
  };
}
function opened(work: ChatWork<string>) {
  const said: [string, boolean][] = [];
  const visit = work.enter();
  const off = work.hear((why, after) => said.push([why, after]));
  return {
    said,
    leave: () => {
      off();
      visit.leave();
    },
  };
}
const textOf = (work: ChatWork<string>) => work.draft?.text ?? '';

describe('a chat’s key', () => {
  it('is its machine’s address and its session, and a subagent has its own', () => {
    const own = chatKey({ host: 'box', port: 47471 }, 's-1');
    expect(own).toBe('["box:47471","s-1"]');
    expect(chatKey('box:47471', 's-1')).toBe(own);
    expect(chatKey({ host: 'box', port: 47471 }, 's-1', 'helper')).toBe(JSON.stringify([own, 'helper']));
    expect(placeOf(own)).toBe('box:47471');
  });
});

describe('what is written', () => {
  it('is kept per machine and session', async () => {
    const chats = await ready();
    chats.chat(A).write('first');
    chats.chat(B).write('second');
    chats.chat(chatKey('m-2', 's-1')).write('other machine');
    expect(chats.chat(A).draft?.text).toBe('first');
    expect(chats.chat(B).draft?.text).toBe('second');
    expect(chats.chat(chatKey('m-2', 's-1')).draft?.text).toBe('other machine');
    expect(chats.chat(chatKey('m-2', 's-2')).draft).toBeNull();
  });

  it('debounces writes: many edits, one write after the delay', async () => {
    const storage = new CountingStorage();
    const chats = await ready({ storage });
    for (const text of ['h', 'he', 'hel', 'hell', 'hello']) {
      chats.chat(A).write(text);
      clock.advance(DRAFT_SAVE_DELAY_MS / 2);
    }
    await flush();
    expect(storage.writes).toBe(0);
    await settle();
    expect(storage.writes).toBe(1);
    expect(await stored(storage)).toEqual([{ key: A, text: 'hello' }]);
  });

  it('is there after a restart; its images are not', async () => {
    const storage = new MemoryStorage();
    const before = await ready({ storage });
    await put(before.chat(A), 'half a thought', ['photo']);
    await settle();
    const after = works({ storage });
    expect(after.chat(A).draft).toBeNull();
    await after.load();
    expect(after.chat(A).draft).toEqual(expect.objectContaining({ text: 'half a thought', images: [] }));
  });

  it('images alone are kept for the app run', async () => {
    const chats = await ready();
    await put(chats.chat(A), '', ['photo']);
    expect(chats.chat(A).draft?.images).toEqual(['photo']);
  });

  it('emptied, is removed from what is stored', async () => {
    const storage = new MemoryStorage();
    const chats = await ready({ storage });
    chats.chat(A).write('something');
    chats.chat(B).write('keep me');
    await settle();
    chats.chat(A).write('');
    expect(chats.chat(A).draft).toBeNull();
    await settle();
    expect(await stored(storage)).toEqual([{ key: B, text: 'keep me' }]);
  });

  it(`stays for the ${MAX_DRAFTS} most recently edited chats`, async () => {
    let now = 1000;
    const storage = new MemoryStorage();
    const chats = await ready({ storage, now: () => now++ });
    const write = (id: string, text: string) => chats.chat(chatKey('m', id)).write(text);
    for (let i = 0; i < MAX_DRAFTS + 5; i++) write(`s-${i}`, `draft ${i}`);
    write('s-0', 'draft 0 again');
    write('s-99', 'newest');
    await settle();
    const kept = await stored(storage);
    expect(kept).toHaveLength(MAX_DRAFTS);
    expect(kept.map((d) => d.key)).toContain(chatKey('m', 's-0'));
    expect(kept.map((d) => d.key)).toContain(chatKey('m', 's-99'));
    for (const gone of [1, 2, 3, 4, 5, 6]) expect(chats.chat(chatKey('m', `s-${gone}`)).draft).toBeNull();
    expect(chats.chat(chatKey('m', 's-7')).draft?.text).toBe('draft 7');
    const restarted = await ready({ storage });
    expect(restarted.chat(chatKey('m', 's-1')).draft).toBeNull();
    expect(restarted.chat(chatKey('m', 's-99')).draft?.text).toBe('newest');
  });

  it('is never dropped from the chat on screen to make room', async () => {
    let now = 1000;
    const chats = await ready({ now: () => now++ });
    chats.chat(A).write('on screen, the oldest');
    const off = chats.chat(A).subscribe(() => undefined);
    for (let i = 0; i < MAX_DRAFTS + 5; i++) chats.chat(chatKey('m', `s-${i}`)).write(`draft ${i}`);
    expect(chats.chat(A).draft?.text).toBe('on screen, the oldest');
    off();
  });

  it('flush() writes at once; an edit before load is not overwritten by the stored one', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(DRAFTS_KEY, JSON.stringify([{ key: A, text: 'stored', editedAt: 1 }, { key: B, text: 'other', editedAt: 1 }]));
    const chats = works({ storage });
    chats.chat(A).write('typed before load');
    await chats.flush();
    expect(chats.chat(A).draft?.text).toBe('typed before load');
    expect(chats.chat(B).draft?.text).toBe('other');
    expect(await stored(storage)).toEqual(expect.arrayContaining([{ key: A, text: 'typed before load' }, { key: B, text: 'other' }]));
  });

  it('without a clock, is saved on the real timers', async () => {
    const storage = new MemoryStorage();
    const chats = new ChatWorks({ storage, delayMs: 1 });
    await chats.load();
    chats.chat(A).write('on real time');
    await waitFor(async () => expect(await stored(storage)).toEqual([{ key: A, text: 'on real time' }]));
  });

  it('survives a broken stored value and a failing storage', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(DRAFTS_KEY, '{not json');
    expect((await ready({ storage })).chat(A).draft).toBeNull();
    const failing = await ready({ storage: { getItem: () => Promise.reject(new Error('disk')), setItem: () => Promise.reject(new Error('disk')) } });
    failing.chat(A).write('still here');
    await expect(failing.flush()).resolves.toBeUndefined();
    expect(failing.chat(A).draft?.text).toBe('still here');
  });

  it('tells who shows that chat, and nobody else', async () => {
    const chats = await ready();
    const [here, elsewhere] = [jest.fn(), jest.fn()];
    const off = chats.chat(A).subscribe(here);
    chats.chat(B).subscribe(elsewhere);
    chats.chat(A).write('x');
    expect([here.mock.calls.length > 0, elsewhere.mock.calls.length]).toEqual([true, 0]);
    off();
    here.mockClear();
    chats.chat(A).write('y');
    expect(here).not.toHaveBeenCalled();
  });
});

describe('a message on its way', () => {
  it('taken: what went leaves the draft, its files let go; what was written instead stays', async () => {
    const storage = new MemoryStorage();
    const chats = await ready({ storage });
    const attached = file();
    await put(chats.chat(A), '  ship it  ', ['photo'], [attached.file]);
    const seen: unknown[] = [];
    await chats.chat(A).send(async (message) => void seen.push(message));
    expect(seen).toEqual([{ text: 'ship it', images: ['photo'], files: [attached.file] }]);
    expect(chats.chat(A).draft).toBeNull();
    expect(attached.release).toHaveBeenCalledTimes(1);
    chats.chat(B).write('older text');
    const out = sending(chats.chat(B));
    chats.chat(B).write('newer text');
    await out.taken();
    expect(textOf(chats.chat(B))).toBe('newer text');
    await settle();
    expect(await stored(storage)).toEqual([{ key: B, text: 'newer text' }]);
  });

  it.each([
    ['open', false],
    ['left', true],
  ])('refused, its chat %s: text, photo and file stay once, and why is said once', async (_where, leaves) => {
    const chats = await ready();
    const work = chats.chat(A);
    const attached = file();
    await put(work, 'ship it', ['photo'], [attached.file]);
    const first = opened(work);
    let thrown: unknown;
    let refuse!: (error: Error) => void;
    const sent = work.send(() => new Promise<void>((_, reject) => (refuse = reject))).catch((error: unknown) => void (thrown = error));
    if (leaves) first.leave();
    refuse(new Error('busy'));
    await sent;
    expect(work.draft).toMatchObject({ text: 'ship it', images: ['photo'], files: [attached.file] });
    expect(attached.release).not.toHaveBeenCalled();
    expect(thrown).toEqual(new Error('busy'));
    expect(first.said).toEqual([]);
    expect(opened(work).said).toEqual(leaves ? [['busy', false]] : []);
  });

  it('taken after its chat was left, or open again: nothing of it stays', async () => {
    const chats = await ready();
    for (const returns of [false, true]) {
      const work = chats.chat(A);
      work.write('ship it');
      const first = opened(work);
      const out = sending(work);
      first.leave();
      const again = returns ? opened(work) : null;
      await out.taken();
      expect(work.draft).toBeNull();
      expect(again?.said ?? []).toEqual([]);
      again?.leave();
    }
  });

  it('a ! command refused once its chat is open again is not said there: its card says why', async () => {
    const work = (await ready()).chat(A);
    for (const [text, said] of [['!ls', []], ['ls', [['busy', false]]]] as const) {
      work.write(text);
      const first = opened(work);
      const out = sending(work);
      first.leave();
      const again = opened(work);
      await out.refused();
      expect([textOf(work), again.said]).toEqual([text, said]);
      again.leave();
    }
  });

  it('takes out what went, and keeps the words dictated after it, in any order two messages arrive', async () => {
    const work = (await ready()).chat(A);
    const both = () => {
      work.write('hello');
      const first = sending(work);
      work.dictate('more');
      return { first, second: sending(work) };
    };
    const inOrder = both();
    await inOrder.first.taken();
    expect(textOf(work)).toBe('hello more');
    await inOrder.second.taken();
    expect(work.draft).toBeNull();
    const crossed = both();
    await crossed.second.taken();
    await crossed.first.taken();
    expect(work.draft).toBeNull();
    const refused = both();
    await refused.second.refused();
    await refused.first.taken();
    expect(textOf(work)).toBe('more');
  });

  describe('three messages in a row, each including the one before', () => {
    const three = async () => {
      const work = (await ready()).chat(A);
      await put(work, 'one', ['photo'], [file().file]);
      const out = [sending(work)];
      for (const words of ['two', 'three']) {
        work.dictate(words);
        out.push(sending(work));
      }
      return { work, answer: (i: number, taken: boolean) => (taken ? out[i]!.taken() : out[i]!.refused()) };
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
      const { work, answer } = await three();
      for (const [i, taken] of answers) await answer(i, taken);
      expect(textOf(work)).toBe(left);
      const anyTaken = answers.some(([, taken]) => taken);
      expect(work.draft?.images ?? []).toEqual(anyTaken ? [] : ['photo']);
      expect(work.draft?.files?.length ?? 0).toBe(anyTaken ? 0 : 1);
    });

    it('a text the person wrote again meanwhile stays whole', async () => {
      const { work, answer } = await three();
      await answer(0, true);
      work.write('on');
      work.write('one two three');
      await answer(1, false);
      await answer(2, false);
      expect(textOf(work)).toBe('one two three');
    });
  });

  it('keeps whole a text the person went on typing, or wrote again', async () => {
    const work = (await ready()).chat(A);
    work.write('hello');
    const first = sending(work);
    work.write('hello there');
    await first.taken();
    expect(textOf(work)).toBe('hello there');
    work.write('hello');
    const second = sending(work);
    work.write('');
    work.write('hello');
    await second.taken();
    expect(textOf(work)).toBe('hello');
  });

  it('is known to be on its way until it ends, for whoever shows that text; another text is not', async () => {
    const work = (await ready()).chat(A);
    const shown: boolean[] = [];
    work.subscribe(() => shown.push(work.onItsWay));
    work.write('hello');
    const out = sending(work);
    expect([work.onItsWay, shown.at(-1), work.hold()]).toEqual([true, true, null]);
    work.dictate('more');
    expect(work.onItsWay).toBe(false);
    await out.refused();
    const again = sending(work);
    expect(work.onItsWay).toBe(true);
    await again.refused();
    expect([work.onItsWay, shown.at(-1)]).toEqual([false, false]);
    expect(work.hold()?.text).toBe('hello more');
  });

  it('two chats at once, and the same session on two machines: each answer reaches its own', async () => {
    const chats = await ready();
    const other = chatKey('m-2', 's-1');
    const out = [A, B, other].map((key) => {
      chats.chat(key).write('same words');
      return sending(chats.chat(key));
    });
    await out[1]!.refused();
    await out[0]!.taken();
    expect([A, B, other].map((key) => textOf(chats.chat(key)))).toEqual(['', 'same words', 'same words']);
    await out[2]!.taken();
    expect(textOf(chats.chat(other))).toBe('');
  });
});

describe('a message taken out of the draft until it is known', () => {
  it('taken: nothing stays, here or after a restart', async () => {
    const storage = new MemoryStorage();
    const work = (await ready({ storage })).chat(A);
    work.write(' go on ');
    const held = work.hold()!;
    expect([held.text, work.draft, work.hold()]).toEqual(['go on', null, null]);
    await flush();
    expect(await stored(storage)).toEqual([{ key: OUT, text: JSON.stringify([{ text: 'go on', draft: A }]) }]);
    held.arrived();
    await flush();
    expect(await stored(storage)).toEqual([]);
  });

  it('comes back ahead of what was written since, with why, to its chat or the one it went to', async () => {
    const chats = await ready();
    chats.chat(A).write('go on');
    const first = chats.chat(A).hold()!;
    chats.chat(A).write('since');
    expect(first.comesBack('busy')).toBe(A);
    expect(chats.chat(A).draft).toMatchObject({ text: 'go on\n\nsince', notes: ['busy'] });
    chats.chat(NEW_CHAT).write('begin');
    const second = chats.chat(NEW_CHAT).hold()!;
    second.goesTo(B);
    expect(second.comesBack('no')).toBe(B);
    expect([textOf(chats.chat(NEW_CHAT)), chats.chat(B).draft]).toMatchObject(['', { text: 'begin', notes: ['no'] }]);
    const third = chats.chat(B).hold()!;
    expect(third.comesBack('gone', NEW_CHAT)).toBe(NEW_CHAT);
    expect([textOf(chats.chat(B)), textOf(chats.chat(NEW_CHAT))]).toEqual(['', 'begin']);
  });

  it('once back, is not brought back again by a restart', async () => {
    const storage = new MemoryStorage();
    const work = (await ready({ storage })).chat(A);
    work.write('go on');
    work.hold()!.comesBack('busy');
    await flush();
    expect(await stored(storage)).toEqual([{ key: A, text: 'go on' }]);
    expect((await ready({ storage })).chat(A).draft).toMatchObject({ text: 'go on' });
  });

  it('the app closed meanwhile: it is back once where it went, saying it may have been sent', async () => {
    const storage = new MemoryStorage();
    const before = await ready({ storage });
    before.chat(NEW_CHAT).write('begin');
    before.chat(NEW_CHAT).hold()!.goesTo(A);
    await flush();
    const after = await ready({ storage });
    expect([textOf(after.chat(NEW_CHAT)), textOf(after.chat(A))]).toEqual(['', 'begin']);
    expect(after.chat(A).why).toMatch(MAYBE_SENT);
    await settle();
    const later = await ready({ storage });
    expect([textOf(later.chat(A)), await stored(storage)]).toEqual(['begin', [{ key: A, text: 'begin' }]]);
  });
});

describe('photos and files taken out of the draft with their message', () => {
  const out = async (options: Partial<DraftStoreOptions> = {}, text = 'look') => {
    const chats = await ready(options);
    const attached = file();
    await put(chats.chat(A), text, ['photo'], [attached.file]);
    return { chats, attached, held: chats.chat(A).hold()! };
  };

  it('taken: nothing stays and the files’ copies are let go, also with no text', async () => {
    const { chats, attached, held } = await out({}, '');
    expect([held.text, held.images, held.files, chats.chat(A).draft, chats.chat(A).attached]).toEqual(['', ['photo'], [attached.file], null, false]);
    expect(attached.release).not.toHaveBeenCalled();
    held.arrived();
    expect([attached.release.mock.calls.length, chats.chat(A).draft]).toEqual([1, null]);
  });

  it('refused: they are back before what was attached since, in its chat or the one it went to', async () => {
    const { chats, attached, held } = await out();
    const since = file('b.log');
    await put(chats.chat(B), 'since', ['later'], [since.file]);
    held.goesTo(B);
    expect(held.comesBack('busy')).toBe(B);
    expect(chats.chat(B).draft).toMatchObject({ text: 'look\n\nsince', images: ['photo', 'later'], files: [attached.file, since.file], notes: ['busy'] });
    expect(attached.file.removed).toBe(false);
  });

  it('refused once its session closed: only its text goes to the other chat, and that is said', async () => {
    const { chats, attached, held } = await out();
    held.comesBack('busy', NEW_CHAT);
    expect(chats.chat(NEW_CHAT).draft).toMatchObject({ text: 'look', images: [] });
    expect([chats.chat(NEW_CHAT).why, attached.file.removed]).toEqual(['busy Its images and files weren’t kept.', true]);
  });

  it('the app closed meanwhile: it says which files were not kept', async () => {
    const storage = new MemoryStorage();
    await out({ storage });
    await flush();
    const work = (await ready({ storage })).chat(A);
    expect(textOf(work)).toBe('look');
    expect(work.why).toMatch(MAYBE_SENT);
    expect(work.why).toContain('a.log');
    expect(work.why).toContain('Its images and files weren’t kept.');
  });

  it('go to the chat of the session that was started for them', async () => {
    const { chats, attached, held } = await out();
    held.comesBack('busy');
    chats.chat(A).passAttached(B);
    expect([chats.chat(A).attached, textOf(chats.chat(A))]).toEqual([false, 'look']);
    expect(chats.chat(B).draft).toMatchObject({ text: '', images: ['photo'], files: [attached.file] });
  });
});

describe('what comes back', () => {
  it('to a chat left: ahead of its text, its photos first, and why is said on return', async () => {
    const work = (await ready()).chat(A);
    await put(work, 'since', ['mine']);
    work.giveBack({ text: 'queued', images: ['its photo'], notes: ['why'] });
    expect(work.draft).toMatchObject({ text: 'queued\n\nsince', images: ['its photo', 'mine'] });
    expect(opened(work).said).toEqual([['why', false]]);
  });

  it('to a chat open: the same, said at once and not again', async () => {
    const work = (await ready()).chat(A);
    await put(work, 'since', ['mine']);
    const first = opened(work);
    work.giveBack({ text: 'queued', images: ['its photo'], notes: ['why', 'and why'] });
    expect(work.draft).toMatchObject({ text: 'queued\n\nsince', images: ['its photo', 'mine'] });
    expect(first.said).toEqual([['why and why', false]]);
    first.leave();
    expect(opened(work).said).toEqual([]);
  });

  it('a reason with no text waits to be said, once', async () => {
    const chats = await ready();
    const work = chats.chat(A);
    work.giveBack({ text: '', images: [], notes: ['Could not reload'] });
    await work.send(async () => undefined);
    expect(work.draft).toMatchObject({ text: '', images: [], notes: ['Could not reload'] });
    opened(work).leave();
    expect(work.draft).toBeNull();
    chats.chat(B).giveBack({ text: 'kept', images: [], notes: ['Not sent'] });
    opened(chats.chat(B)).leave();
    expect(chats.chat(B).draft).toEqual(expect.objectContaining({ text: 'kept' }));
    expect(opened(chats.chat(B)).said).toEqual([]);
    work.giveBack({ text: '', images: [], notes: [] });
    expect(work.draft).toBeNull();
  });
});

describe('what was picked and is still being read', () => {
  it.each([
    ['open', false],
    ['left', true],
  ])('ends once in its own chat, %s, and what it couldn’t read is said', async (_where, leaves) => {
    const chats = await ready();
    const work = chats.chat(A);
    work.write('look');
    const first = opened(work);
    const end = reading(work);
    expect([work.attaching, work.attached]).toEqual([true, true]);
    if (leaves) first.leave();
    chats.chat(B).write('elsewhere');
    await end({ images: ['photo'], errors: ['one is broken'] });
    expect(work.draft).toMatchObject({ text: 'look', images: ['photo'] });
    expect(chats.chat(B).draft).toMatchObject({ text: 'elsewhere', images: [] });
    expect(work.attaching).toBe(false);
    if (leaves) expect(opened(work).said).toEqual([['one is broken', false]]);
    else expect(first.said).toEqual([['one is broken', true]]);
  });

  it.each([
    ['is told at once to who has the chat open, and not again', true],
    ['waits for who opens the chat next, also after a restart, and is said once', false],
  ])('nothing, because the pick failed: why %s', async (_how, isOpen) => {
    const storage = new MemoryStorage();
    const work = (await ready({ storage })).chat(A);
    work.write('look');
    const visit = isOpen ? opened(work) : null;
    work.notAttached('No gallery');
    await flush();
    expect(work.draft).toMatchObject({ text: 'look', images: [] });
    expect(visit?.said).toEqual(isOpen ? [['No gallery', true]] : undefined);
    expect(work.why).toBe(isOpen ? '' : 'No gallery');
    visit?.leave();
    const again = (await ready({ storage })).chat(A);
    expect(opened(again).said).toEqual(isOpen ? [] : [['No gallery', false]]);
    expect(opened(again).said).toEqual([]);
    expect(textOf(again)).toBe('look');
  });

  it('cancelled, is thrown away when it comes', async () => {
    const work = (await ready()).chat(A);
    const late = file();
    const end = reading(work);
    work.stopAttaching();
    expect(work.attaching).toBe(false);
    await end({ files: [late.file] });
    expect(work.draft).toBeNull();
    expect(late.release).toHaveBeenCalledTimes(1);
  });

  it('a photo or a file taken away: only it goes, a file’s copy with it', async () => {
    const work = (await ready()).chat(A);
    const [one, two] = [file('one'), file('two')];
    await put(work, 'look', ['p1', 'p2'], [one.file, two.file]);
    work.removeImage('p1');
    work.removeFile(one.file);
    expect(work.draft).toMatchObject({ text: 'look', images: ['p2'], files: [two.file] });
    expect([one.release.mock.calls.length, two.release.mock.calls.length]).toEqual([1, 0]);
  });
});

describe('a dictation', () => {
  it('that ends after its chat was left goes at the end and rewrites the text alone: its photos, files and what the person has to know stay', async () => {
    const chats = await ready();
    const work = chats.chat(A);
    const attached = file();
    await put(work, 'before', ['one'], [attached.file]);
    work.giveBack({ text: '', images: [], notes: ['It was not sent'] });
    const seen: string[] = [];
    work.subscribe(() => seen.push(textOf(work)));
    work.dictate('after');
    expect(work.draft).toMatchObject({ text: 'before after', images: ['one'], files: [attached.file], notes: ['It was not sent'] });
    expect(seen.at(-1)).toBe('before after');
    chats.chat(B).dictate('new');
    expect(chats.chat(B).draft).toMatchObject({ text: 'new', images: [] });
  });

  it('leaves standing which files a restart lost', async () => {
    const storage = new MemoryStorage();
    const before = await ready({ storage });
    await put(before.chat(A), 'See', [], [file('report.pdf').file]);
    await before.flush();
    const work = (await ready({ storage })).chat(A);
    work.dictate('the report');
    expect([textOf(work), work.filesLost, work.why]).toEqual(['See the report', true, expect.stringContaining('report.pdf')]);
    work.told();
    expect([work.filesLost, work.why]).toEqual([false, '']);
  });

  it('goes where the cursor is, or after a text still on its way', async () => {
    const work = (await ready()).chat(A);
    opened(work);
    work.write('Fix now');
    expect(work.dictate('the form', { start: 3, end: 3 })).toBe(12);
    expect(textOf(work)).toBe('Fix the form now');
    const out = sending(work);
    work.dictate('please', { start: 3, end: 3 });
    expect(textOf(work)).toBe('Fix the form now please');
    await out.taken();
    expect(textOf(work)).toBe('please');
  });
});

describe('a session that closes', () => {
  it('hands its text over, once, and says whether something attached went with it', async () => {
    const chats = await ready();
    const attached = file();
    chats.chat(NEW_CHAT).write('here');
    await put(chats.chat(A), 'mine', [], [attached.file]);
    expect(chats.chat(A).close(NEW_CHAT)).toEqual({ lost: true });
    expect([chats.chat(A).draft, textOf(chats.chat(NEW_CHAT))]).toEqual([null, 'mine\n\nhere']);
    expect(attached.release).toHaveBeenCalledTimes(1);
    expect(chats.chat(A).close(NEW_CHAT)).toEqual({ lost: false });
    expect(textOf(chats.chat(NEW_CHAT))).toBe('mine\n\nhere');
  });
});

it('reads an unanswered text whose files are no list of names as one without files', async () => {
  for (const files of ['a.log', [3, ''], null]) {
    const storage = new MemoryStorage();
    await storage.setItem(DRAFTS_KEY, JSON.stringify([{ key: OUT, text: JSON.stringify([{ text: 'on its way', draft: A, files }]), editedAt: 1 }]));
    const work = (await ready({ storage })).chat(A);
    expect([textOf(work), work.filesLost, work.why]).toEqual(['on its way', false, expect.stringMatching(MAYBE_SENT)]);
  }
});

it('reads what 0.1.5 stored', async () => {
  const storage = new MemoryStorage();
  const helper = JSON.stringify([A, 'helper']);
  await storage.setItem(
    DRAFTS_KEY,
    JSON.stringify([
      { key: A, text: 'a text', editedAt: 1 },
      { key: B, text: '', editedAt: 2, files: ['report.pdf'] },
      { key: helper, text: 'for the helper', editedAt: 3 },
      { key: OUT, text: JSON.stringify([{ text: 'on its way', draft: A }]), editedAt: 4 },
    ]),
  );
  const chats = await ready({ storage });
  expect(textOf(chats.chat(A))).toBe('on its way\n\na text');
  expect(opened(chats.chat(A)).said).toEqual([[expect.stringMatching(MAYBE_SENT), false]]);
  expect(textOf(chats.chat(chatKey('m-1', 's-1', 'helper')))).toBe('for the helper');
  expect(chats.chat(B).why).toContain('report.pdf');
});

describe('a warning about what may have been sent, or was not kept', () => {
  const restart = async (storage: MemoryStorage) => (await ready({ storage })).chat(A);
  const inFlight = async (storage: MemoryStorage) => {
    const work = await restart(storage);
    work.write('ship it');
    sending(work);
    await flush();
  };

  it('a message of the composer the app closed on comes back saying that it may have been sent', async () => {
    const storage = new MemoryStorage();
    await inFlight(storage);
    const work = await restart(storage);
    expect(textOf(work)).toBe('ship it');
    expect(opened(work).said).toEqual([[expect.stringMatching(MAYBE_SENT), false]]);
  });

  it.each([
    ['taken', true],
    ['refused', false],
  ])('one that was %s before the app closed says nothing', async (_how, taken) => {
    const storage = new MemoryStorage();
    const work = await restart(storage);
    work.write('ship it');
    const out = sending(work);
    await flush();
    await (taken ? out.taken() : out.refused());
    await flush();
    const after = await restart(storage);
    expect([textOf(after), opened(after).said]).toEqual([taken ? '' : 'ship it', []]);
  });

  it('another text written since, with nothing of what went, says nothing', async () => {
    const storage = new MemoryStorage();
    const work = await restart(storage);
    work.write('ship it');
    sending(work);
    work.write('something else');
    await settle();
    expect(opened(await restart(storage)).said).toEqual([]);
  });

  it('stays through a second restart until it is said, and then is not said again: not on the next visit nor after a restart', async () => {
    const storage = new MemoryStorage();
    const before = await ready({ storage });
    before.chat(A).write('go on');
    before.chat(A).hold();
    await put(before.chat(B), 'see', [], [file('report.pdf').file]);
    await flush();
    await before.flush();
    for (let i = 0; i < 2; i++) {
      await ready({ storage });
      await settle();
    }
    const chats = await ready({ storage });
    const said = (key: string) => {
      const visit = opened(chats.chat(key));
      visit.leave();
      return visit.said;
    };
    expect(said(A)).toEqual([[expect.stringMatching(MAYBE_SENT), false]]);
    expect(said(B)).toEqual([[expect.stringContaining('report.pdf'), false]]);
    expect([said(A), said(B)]).toEqual([[], []]);
    await settle();
    const later = await ready({ storage });
    expect([A, B].map((key) => [textOf(later.chat(key)), opened(later.chat(key)).said])).toEqual([['go on', []], ['see', []]]);
  });

  it('is said in a chat that was already open when what is stored was read', async () => {
    const storage = new MemoryStorage();
    await inFlight(storage);
    const chats = works({ storage });
    const open = opened(chats.chat(A));
    await chats.load();
    expect(open.said).toEqual([[expect.stringMatching(MAYBE_SENT), false]]);
  });

  it('is not lost to somebody who writes on where nobody says it', async () => {
    const storage = new MemoryStorage();
    await inFlight(storage);
    const work = await restart(storage);
    work.write('ship it now');
    expect(opened(work).said).toEqual([[expect.stringMatching(MAYBE_SENT), false]]);
  });
});

describe('several texts that come back to one chat', () => {
  it('recovered after a restart, are in the order they were written, ahead of its draft', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(
      DRAFTS_KEY,
      JSON.stringify([
        { key: A, text: 'third', editedAt: 1 },
        { key: OUT, text: JSON.stringify([{ text: 'first', draft: A }, { text: 'second', draft: A }]), editedAt: 2 },
      ]),
    );
    expect(textOf((await ready({ storage })).chat(A))).toBe('first\n\nsecond\n\nthird');
  });

  it('given back one after another, are too, with their photos', async () => {
    const work = (await ready()).chat(A);
    await put(work, 'since', ['mine']);
    work.giveBack({ text: 'first', images: ['p1'], notes: [] });
    work.giveBack({ text: 'second', images: ['p2'], notes: [] });
    expect(work.draft).toMatchObject({ text: 'first\n\nsecond\n\nsince', images: ['p1', 'p2', 'mine'] });
  });

  it('sent from the Command center and refused the other way round, are in the order they were sent', async () => {
    const chats = await ready();
    chats.chat(NEW_CHAT).write('first');
    const first = chats.chat(NEW_CHAT).hold()!;
    first.goesTo(A);
    chats.chat(A).write('second');
    const second = chats.chat(A).hold()!;
    second.comesBack('no');
    first.comesBack('no');
    expect(textOf(chats.chat(A))).toBe('first\n\nsecond');
  });

  it('a text that was edited since it came back is never cut in two', async () => {
    const work = (await ready()).chat(A);
    work.giveBack({ text: 'first', images: [], notes: [] });
    work.write('firstly');
    work.giveBack({ text: 'second', images: [], notes: [] });
    expect(textOf(work)).toBe('second\n\nfirstly');
  });
});

describe('a session that closes with its message on its way', () => {
  const closing = async (storage = new MemoryStorage()) => {
    const chats = await ready({ storage });
    const attached = file();
    chats.chat(NEW_CHAT).write('here');
    await put(chats.chat(A), 'ship it', [], [attached.file]);
    const out = sending(chats.chat(A));
    chats.chat(A).close(NEW_CHAT);
    return { chats, out, attached };
  };

  it('taken: nothing of it is in the other draft, and its files were not taken from it meanwhile', async () => {
    const { chats, out, attached } = await closing();
    expect([textOf(chats.chat(NEW_CHAT)), attached.file.removed]).toEqual(['here', false]);
    await out.taken();
    expect([textOf(chats.chat(NEW_CHAT)), chats.chat(A).draft]).toEqual(['here', null]);
    expect(attached.release).toHaveBeenCalledTimes(1);
  });

  it('refused: it is there once, with why and that its files were not kept', async () => {
    const { chats, out } = await closing();
    await out.refused();
    expect([textOf(chats.chat(NEW_CHAT)), chats.chat(A).draft]).toEqual(['ship it\n\nhere', null]);
    expect(opened(chats.chat(NEW_CHAT)).said).toEqual([['busy Its images and files weren’t kept.', false]]);
  });

  it('a photo alone, refused: that it was not kept is said there', async () => {
    const chats = await ready();
    await put(chats.chat(A), '', ['photo']);
    const out = sending(chats.chat(A));
    chats.chat(A).close(NEW_CHAT);
    await out.refused();
    expect(opened(chats.chat(NEW_CHAT)).said).toEqual([['busy Its images and files weren’t kept.', false]]);
  });

  it('what was dictated behind it goes there alone once it is taken', async () => {
    const { chats, out } = await closing();
    chats.chat(A).dictate('and test it');
    await out.taken();
    expect(textOf(chats.chat(NEW_CHAT))).toBe('and test it\n\nhere');
  });

  it('the app closed before the answer: it is there after a restart, saying it may have been sent', async () => {
    const storage = new MemoryStorage();
    await closing(storage);
    await settle();
    const chats = await ready({ storage });
    expect([textOf(chats.chat(NEW_CHAT)), chats.chat(A).draft]).toEqual(['ship it\n\nhere', null]);
    expect(opened(chats.chat(NEW_CHAT)).said).toEqual([[expect.stringMatching(MAYBE_SENT), false]]);
  });

  it('refused, and the app closed before the other chat opened: the text comes with why, said once through two restarts', async () => {
    const storage = new MemoryStorage();
    const { out } = await closing(storage);
    await out.refused();
    await settle();
    await ready({ storage });
    await settle();
    const work = (await ready({ storage })).chat(NEW_CHAT);
    expect(textOf(work)).toBe('ship it\n\nhere');
    expect(opened(work).said).toEqual([['busy Its images and files weren’t kept.', false]]);
    await settle();
    expect(opened((await ready({ storage })).chat(NEW_CHAT)).said).toEqual([]);
  });

  it.each([
    ['alone', '', ''],
    ['with a text', 'look', 'look'],
  ])('with a photo %s, the app closed before the answer: it says that it may have been sent and that the photo was not kept', async (_what, text, left) => {
    const storage = new MemoryStorage();
    const chats = await ready({ storage });
    await put(chats.chat(A), text, ['photo']);
    sending(chats.chat(A));
    chats.chat(A).close(NEW_CHAT);
    await settle();
    const work = (await ready({ storage })).chat(NEW_CHAT);
    expect(textOf(work)).toBe(left);
    expect(work.why).toMatch(MAYBE_SENT);
    expect(work.why).toContain('Its images and files weren’t kept.');
  });

  describe('and files, the app closed before the answer', () => {
    const FILES_LOST = /they were not kept: a\.log, b\.log\. Attach them again/;
    const closedWith = async (text: string, there = '') => {
      const storage = new MemoryStorage();
      const chats = await ready({ storage });
      chats.chat(NEW_CHAT).write(there);
      await put(chats.chat(A), text, [], [file('a.log').file, file('b.log').file]);
      const out = sending(chats.chat(A));
      chats.chat(A).close(NEW_CHAT);
      await settle();
      return { storage, out };
    };

    it.each([
      ['with a text', 'ship it', 'ship it\n\nhere'],
      ['of files only', '', 'here'],
    ])('%s: says once that it may have been sent and which files were not kept, through two restarts', async (_what, text, left) => {
      const { storage } = await closedWith(text, 'here');
      await ready({ storage });
      await settle();
      const chats = await ready({ storage });
      const work = chats.chat(NEW_CHAT);
      expect([textOf(work), work.filesLost, chats.chat(A).draft]).toEqual([left, true, null]);
      const { said } = opened(work);
      expect(said).toEqual([[expect.stringMatching(MAYBE_SENT), false]]);
      expect(said[0]![0]).toMatch(FILES_LOST);
      await settle();
      const later = (await ready({ storage })).chat(NEW_CHAT);
      expect([textOf(later), opened(later).said]).toEqual([left, []]);
    });

    it('of files only, where nothing was written: that is said there too', async () => {
      const { storage } = await closedWith('');
      const work = (await ready({ storage })).chat(NEW_CHAT);
      expect([textOf(work), work.why]).toEqual(['', expect.stringMatching(FILES_LOST)]);
    });

    it('goes with the files that other draft had lost', async () => {
      const { storage } = await closedWith('ship it');
      const saved = JSON.parse((await storage.getItem(DRAFTS_KEY))!) as object[];
      await storage.setItem(DRAFTS_KEY, JSON.stringify([...saved, { key: NEW_CHAT, text: 'here', editedAt: 1, files: ['mine.txt'] }]));
      const work = (await ready({ storage })).chat(NEW_CHAT);
      expect(textOf(work)).toBe('ship it\n\nhere');
      for (const name of ['mine.txt', 'a.log', 'b.log']) expect(work.why).toContain(name);
    });

    it('taken before the app closed: nothing of it is there after a restart', async () => {
      const { storage, out } = await closedWith('ship it');
      await out.taken();
      await settle();
      const work = (await ready({ storage })).chat(NEW_CHAT);
      expect([work.draft, work.why]).toEqual([null, '']);
    });
  });
});

it('the machine of a subagent’s key is that of its session, also with an address in brackets', () => {
  expect(placeOf(chatKey('box:47471', 's-1', 'helper'))).toBe('box:47471');
  expect(placeOf(chatKey('[fd7a::1]:47471', 's-1', 'helper'))).toBe('[fd7a::1]:47471');
});

it('says that something is being sent while any chat waits for its answer, also from the Command center', async () => {
  const chats = works();
  await chats.load();
  chats.chat(A).write('hello');
  expect(chats.sending).toBe(false);
  let refuse!: (error: Error) => void;
  const going = chats.chat(A).send(() => new Promise((_resolve, reject) => (refuse = reject)));
  chats.chat(A).write('something else');
  expect(chats.sending).toBe(true);
  refuse(new Error('offline'));
  await expect(going).rejects.toThrow('offline');
  expect(chats.sending).toBe(false);
  chats.chat(NEW_CHAT).write('ship it');
  const held = chats.chat(NEW_CHAT).hold()!;
  expect(chats.sending).toBe(true);
  held.arrived();
  expect(chats.sending).toBe(false);
});

it('save says when the drafts couldn’t be written, and writes them the next time', async () => {
  const storage = new MemoryStorage();
  const write = storage.setItem.bind(storage);
  const chats = works({ storage });
  await chats.load();
  chats.chat(A).write('hello');
  storage.setItem = async () => {
    throw new Error('disk full');
  };
  await expect(chats.save()).rejects.toThrow('disk full');
  await expect(chats.flush()).resolves.toBeUndefined();
  await expect(chats.save()).rejects.toThrow('disk full');
  storage.setItem = write;
  await expect(chats.save()).resolves.toBeUndefined();
  expect(await storage.getItem(DRAFTS_KEY)).toContain('hello');
  await expect(chats.save()).resolves.toBeUndefined();
});

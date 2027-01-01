import { MemoryStorage } from '../machines/store';
import { put } from '../testing/chatWork';
import { FakeClock } from '../testing/fakeClock';
import { chatKey, ChatWorks, closedKey, NEW_CHAT } from './chatWork';
import { DRAFTS_KEY, MAX_CLOSED, MAX_DRAFTS } from './drafts';

const BOX = { host: 'box', port: 1 };
const A = chatKey(BOX, 'a');
const LOST = 'Its images and files weren’t kept.';

async function ready(storage = new MemoryStorage()) {
  let now = 1000;
  const chats = new ChatWorks<string>({ clock: new FakeClock(), storage, now: () => now++ });
  await chats.load();
  return chats;
}
const closes = (chats: ChatWorks<string>, key: string, text: string) => {
  chats.chat(key).write(text);
  chats.chat(key).close(closedKey(key));
};
const textIn = (chats: ChatWorks<string>, key: string) => chats.chat(key).draft?.text ?? '';

describe('a closed session’s draft with no text', () => {
  it('offers no empty draft: a photo that came back is said where the person writes', async () => {
    const chats = await ready();
    await put(chats.chat(A), '', ['photo']);
    const back = chats.chat(A).hold()!.comesBack('no', closedKey(A));
    expect([back, chats.firstClosed(), chats.chat(NEW_CHAT).why]).toEqual([NEW_CHAT, null, `no ${LOST}`]);
  });

  it('with its text, is offered with why', async () => {
    const chats = await ready();
    await put(chats.chat(A), 'look', ['photo']);
    const back = chats.chat(A).hold()!.comesBack('no', closedKey(A));
    expect([back, chats.firstClosed(), chats.chat(back).why, chats.chat(NEW_CHAT).why]).toEqual([closedKey(A), closedKey(A), `no ${LOST}`, '']);
  });

  it.each([
    ['as 3c2d68d kept it', { key: closedKey(A), text: '', editedAt: 1, files: ['a.pdf'] }],
    ['on its way as the app closed', { key: JSON.stringify(['center', 'out']), text: JSON.stringify([{ text: '', draft: closedKey(A), files: ['a.pdf'] }]), editedAt: 1 }],
  ])('stored %s, is not offered, and its files are said once', async (_, saved) => {
    const storage = new MemoryStorage();
    await storage.setItem(DRAFTS_KEY, JSON.stringify([saved]));
    const chats = await ready(storage);
    expect([chats.firstClosed(), chats.chat(closedKey(A)).draft]).toEqual([null, null]);
    expect(chats.chat(NEW_CHAT).why).toContain('they were not kept: a.pdf.');
    chats.chat(NEW_CHAT).told();
    await chats.flush();
    expect((await ready(storage)).chat(NEW_CHAT).why).toBe('');
  });
});

describe('Restore', () => {
  const sending = async () => {
    const chats = await ready();
    closes(chats, A, 'orphan');
    chats.chat(NEW_CHAT).write('sent');
    const held = chats.chat(NEW_CHAT).hold()!;
    chats.restore(chats.firstClosed()!);
    return { chats, held };
  };

  it('does nothing while the new-session message is on its way, which comes back alone', async () => {
    const { chats, held } = await sending();
    expect([textIn(chats, NEW_CHAT), chats.chat(NEW_CHAT).free]).toEqual(['', false]);
    held.comesBack('failed');
    expect([textIn(chats, NEW_CHAT), textIn(chats, closedKey(A))]).toEqual(['sent', 'orphan']);
  });

  it('is there again, and told, once that message arrived', async () => {
    const { chats, held } = await sending();
    const told = jest.fn();
    chats.chat(NEW_CHAT).subscribe(told);
    held.arrived();
    expect(told).toHaveBeenCalled();
    chats.restore(chats.firstClosed()!);
    expect([textIn(chats, NEW_CHAT), chats.firstClosed()]).toEqual(['orphan', null]);
  });
});

describe('a session that comes back', () => {
  it('has its draft and its subagent’s in their own fields, offered no more', async () => {
    const chats = await ready();
    const helper = chatKey(BOX, 'a', 'helper');
    const other = chatKey(BOX, 'b');
    for (const key of [A, helper, other]) closes(chats, key, `for ${key}`);
    chats.cameBack(BOX, new Set(['a']));
    expect([A, helper, other].map((key) => textIn(chats, key))).toEqual([`for ${A}`, `for ${helper}`, '']);
    expect(chats.firstClosed()).toBe(closedKey(other));
  });

  it('is never joined to what was written there since, nor to what is on its way', async () => {
    const chats = await ready();
    closes(chats, A, 'before');
    chats.chat(A).write('since');
    chats.cameBack(BOX, new Set(['a']));
    const held = chats.chat(A).hold()!;
    chats.cameBack(BOX, new Set(['a']));
    held.comesBack('busy');
    expect([textIn(chats, A), textIn(chats, closedKey(A))]).toEqual(['since', 'before']);
  });
});

describe('room for drafts', () => {
  const key = (i: number) => chatKey(BOX, `s-${i}`);

  it('closed ones never push out a live one’s', async () => {
    const storage = new MemoryStorage();
    const chats = await ready(storage);
    for (let i = 0; i < MAX_DRAFTS; i++) chats.chat(key(i)).write(`live ${i}`);
    for (let i = 0; i < MAX_CLOSED; i++) closes(chats, chatKey(BOX, `gone-${i}`), `gone ${i}`);
    chats.chat(key(0)).write('live 0 again');
    await chats.flush();
    const again = await ready(storage);
    expect(textIn(again, key(0))).toBe('live 0 again');
    for (let i = 1; i < MAX_DRAFTS; i++) expect(textIn(again, key(i))).toBe(`live ${i}`);
  });

  it('over their own limit the oldest closed one goes, also the one being offered', async () => {
    const chats = await ready();
    closes(chats, key(0), 'gone 0');
    const offered: (string | null)[] = [];
    chats.onClosed(() => offered.push(chats.firstClosed()));
    chats.chat(closedKey(key(0))).subscribe(() => undefined);
    for (let i = 1; i <= MAX_CLOSED; i++) closes(chats, key(i), `gone ${i}`);
    expect([offered.at(-1), textIn(chats, closedKey(key(0))), textIn(chats, closedKey(key(MAX_CLOSED)))]).toEqual([closedKey(key(1)), '', `gone ${MAX_CLOSED}`]);
  });
});

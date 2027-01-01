import { chatKey, closedKey, ChatWorks, NEW_CHAT } from '../../conversation/chatWork';
import { DRAFTS_KEY } from '../../conversation/drafts';
import { AttachedFile } from '../../conversation/files';
import type { PickedImage } from '../../conversation/ui/images';
import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { RelayClient } from '../../relay/client';
import { put } from '../../testing/chatWork';
import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';
import { Talk } from '../talk';

const CLOSED = 'The session “a” closed.';
const key = (id: string, subagent?: string) => chatKey('box:47471', id, subagent);

const machine = (ids: string[], over: Partial<MachineView> = {}): MachineView => ({
  machine: { id: 'm1', name: 'Workstation', host: 'box', port: 47471 } as unknown as MachineView['machine'],
  state: 'connected',
  sessions: ids.map((id) => ({ id, title: id })),
  listed: true,
  reason: null,
  capabilities: NO_CAPABILITIES,
  via: null,
  unreachable: [],
  ...over,
});

async function run(storage: MemoryStorage) {
  const clock = new FakeClock();
  const chats = new ChatWorks<PickedImage>({ storage, clock });
  const talk = new Talk({ chats, clock });
  const client = { host: 'box', port: 47471, state: 'connected', sessions: [] } as unknown as RelayClient;
  talk.reach({ client: () => client });
  await chats.load();
  await flush();
  const lists = (ids: string[], over?: Partial<MachineView>) => talk.follow([machine(ids, over)]);
  const open = (id: string) => talk.choose({ machineId: 'm1', sessionId: id, title: id });
  const field = () => ({ text: talk.text(NEW_CHAT), note: talk.snapshot().note?.text ?? null });
  const apart = (id: string, subagent?: string) => talk.text(closedKey(key(id, subagent)));
  return { chats, talk, lists, open, field, apart };
}

async function left(...ids: string[]) {
  const storage = new MemoryStorage();
  const { chats, talk, lists, open } = await run(storage);
  lists(ids);
  for (const id of ids) {
    open(id);
    talk.write(key(id), `for ${id}`);
  }
  talk.choose(null);
  await chats.flush();
  return storage;
}

describe('a draft left for a session before the app restarted', () => {
  it('is kept apart from the new session’s field, with why, once its machine says that it closed, and only once', async () => {
    const storage = await left('a', 'b');
    const again = await run(storage);
    again.lists(['b']);
    expect(again.field()).toEqual({ text: '', note: CLOSED });
    expect(again.apart('a')).toBe('for a');
    expect(again.chats.chat(key('a')).draft).toBeNull();
    again.talk.write(NEW_CHAT, 'Mine now');
    again.lists(['b']);
    expect(again.field()).toEqual({ text: 'Mine now', note: null });
    await again.chats.flush();
    const third = await run(storage);
    third.lists(['b']);
    expect(third.field()).toEqual({ text: 'Mine now', note: null });
    third.lists([]);
    expect(third.field()).toEqual({ text: 'Mine now', note: 'The session “b” closed.' });
    expect([third.apart('a'), third.apart('b')]).toEqual(['for a', 'for b']);
  });

  it('is so also when the list came before what was stored was read', async () => {
    const storage = await left('a');
    const clock = new FakeClock();
    const talk = new Talk({ chats: new ChatWorks<PickedImage>({ storage, clock }), clock });
    talk.follow([machine([])]);
    expect(talk.text(closedKey(key('a')))).toBe('');
    await flush();
    expect([talk.text(NEW_CHAT), talk.text(closedKey(key('a')))]).toEqual(['', 'for a']);
    expect(talk.snapshot().note?.text).toBe(CLOSED);
  });

  it.each([
    ['is connecting', [machine([], { state: 'connecting' })]],
    ['is out of reach', [machine([], { state: 'unreachable' })]],
    ['has no list yet', [machine([], { listed: false })]],
    ['is not among the machines', []],
    ['has another address', [machine([], { machine: { id: 'm1', name: 'Workstation', host: 'box', port: 1 } as unknown as MachineView['machine'] })]],
  ])('stays while its machine %s', async (_what, machines) => {
    const again = await run(await left('a'));
    again.talk.follow(machines);
    expect(again.field()).toEqual({ text: '', note: null });
    expect(again.talk.text(key('a'))).toBe('for a');
    again.lists([]);
    expect(again.field()).toEqual({ text: '', note: CLOSED });
    expect(again.apart('a')).toBe('for a');
  });

  it.each([false, true])('stays while its machine is missing from the list for a moment (chosen: %s)', async (chosen) => {
    const { talk, lists, open, apart } = await run(new MemoryStorage());
    lists(['a']);
    open('a');
    talk.write(key('a'), 'for a');
    if (!chosen) talk.choose(null);
    talk.follow([]);
    expect([talk.text(key('a')), apart('a'), talk.text(NEW_CHAT), talk.snapshot().chosen]).toEqual(['for a', '', '', null]);
    lists(['a']);
    expect(talk.text(key('a'))).toBe('for a');
    lists([]);
    expect([talk.text(key('a')), apart('a')]).toEqual(['', 'for a']);
  });

  it('goes back to its session, closed in an earlier start, once that one is listed', async () => {
    const storage = await left('a');
    const before = await run(storage);
    before.lists([]);
    await before.chats.flush();
    const again = await run(storage);
    again.lists([], { listed: false });
    again.lists(['a'], { state: 'connecting' });
    expect(again.apart('a')).toBe('for a');
    again.lists(['a']);
    expect([again.apart('a'), again.talk.text(key('a'))]).toEqual(['', 'for a']);
  });

  it('waits apart while the field is someone else’s', async () => {
    const again = await run(await left('a', 'b'));
    again.open('b');
    again.lists(['b']);
    expect(again.talk.snapshot()).toMatchObject({ chosen: { sessionId: 'b' }, note: null });
    expect([again.talk.text(NEW_CHAT), again.talk.why(NEW_CHAT), again.apart('a')]).toEqual(['', '', 'for a']);
  });

  it('is apart from those of another session and of a subagent, each its own', async () => {
    const storage = await left('a', 'b');
    const before = await run(storage);
    before.chats.chat(key('a', 'helper')).write('for the helper');
    await before.chats.flush();
    const again = await run(storage);
    again.lists([]);
    expect([again.apart('a'), again.apart('b'), again.apart('a', 'helper')]).toEqual(['for a', 'for b', 'for the helper']);
    expect(again.field()).toEqual({ text: '', note: 'These sessions closed: “a”, “b”.' });
  });

  it('says that its files were not kept, also with no text', async () => {
    const storage = new MemoryStorage();
    const before = await run(storage);
    await put(before.chats.chat(key('a')), '', [], [new AttachedFile({ name: 'report.pdf', size: 3, read: async () => 'QUJD', release: () => undefined })]);
    await before.chats.flush();
    const again = await run(storage);
    again.lists([]);
    expect(again.field()).toEqual({ text: '', note: 'This session closed. Its images and files weren’t kept.' });
    expect(again.chats.chat(key('a')).draft).toBeNull();
  });

  it('is read as 0.1.5 and 0.1.6 stored it, a message on its way included', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(
      DRAFTS_KEY,
      JSON.stringify([
        { key: 'no key of ours', text: 'x', editedAt: 1 },
        { key: NEW_CHAT, text: 'Already here', editedAt: 1 },
        { key: key('a'), text: 'for a', editedAt: 2 },
        { key: JSON.stringify(['center', 'out']), text: JSON.stringify([{ text: 'on its way', draft: key('a') }]), editedAt: 4 },
      ]),
    );
    const again = await run(storage);
    again.lists([]);
    expect(again.field()).toEqual({ text: 'Already here', note: 'This session closed.' });
    expect(again.apart('a')).toBe('on its way\n\nfor a');
    expect(again.talk.why(closedKey(key('a')))).toMatch(/the app closed.*Check the conversation before sending it again/);
  });
});

describe('what a conversation’s own composer wrote before the app restarted', () => {
  it('stays while the session is alive on its machine, with no tab open or with one', async () => {
    const again = await run(await left('a'));
    again.lists(['a']);
    const visit = again.chats.chat(key('a')).enter();
    again.lists(['a']);
    visit.leave();
    again.lists(['a']);
    expect(again.field()).toEqual({ text: '', note: null });
    expect(again.talk.text(key('a'))).toBe('for a');
  });

  it('is not taken from the conversation that shows it, and goes once that one is left', async () => {
    const again = await run(await left('a'));
    const visit = again.chats.chat(key('a')).enter();
    again.lists([]);
    expect(again.talk.text(key('a'))).toBe('for a');
    expect(again.field()).toEqual({ text: '', note: null });
    visit.leave();
    again.lists([]);
    expect(again.field()).toEqual({ text: '', note: CLOSED });
    expect(again.apart('a')).toBe('for a');
  });
});

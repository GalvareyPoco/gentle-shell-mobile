import { chatKey, closedKey, ChatWorks, NEW_CHAT } from '../../conversation/chatWork';
import type { PickedImage } from '../../conversation/ui/images';
import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { put } from '../../testing/chatWork';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import { RETRY_MS } from '../../relay/client';
import type { FakeAsk } from '../../relay/fakeConversation';
import type { RelayMessage } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, flush } from '../../testing/relayHarness';
import { centerSessions, forYou } from '../rules';
import { Talk } from '../talk';

const COLOR: FakeAsk = { id: 'q1', method: 'select', title: 'Which color?', options: ['Red', 'Blue', 'Type something.'], own: 'Type something.', asked: 10 };
const PLAIN: FakeAsk = { id: 'q1', method: 'select', title: 'Which color?', options: ['Red', 'Blue'], asked: 10 };
const LINE: FakeAsk = { id: 'q1', method: 'input', title: 'What name?', asked: 10 };
const SURE: FakeAsk = { id: 'q1', method: 'confirm', title: 'Run it?', message: 'rm -rf dist', asked: 10 };

beforeEach(() => void jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate', 'clearImmediate', 'performance'] }));
afterEach(() => void jest.useRealTimers());

const pass = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await flush();
};

type MachineId = 'm1' | 'm2';
type At = `${MachineId}/${string}`;
const split = (at: string) => at.split('/') as [MachineId, string];

async function setup(asks: Partial<Record<At, FakeAsk[]>> = { 'm1/a': [COLOR] }) {
  const clock = new FakeClock();
  const listed = () => ['a', 'b', 'c'].map((id) => ({ id, title: `Session ${id}`, cwd: '/home/me/shop', state: 'idle' as const, since: 1 }));
  const relays = { m1: await connectedRelay({ sessions: listed(), extras: true }, { clock }), m2: await connectedRelay({ sessions: listed(), extras: true }, { clock }) };
  const drafts = new ChatWorks<PickedImage>({ storage: new MemoryStorage(), clock });
  const talk = new Talk({ chats: drafts, clock });
  const hosts = { client: (id: string) => relays[id as MachineId]?.client };
  talk.reach(hosts);
  const machines = (): MachineView[] =>
    (['m1', 'm2'] as const).map((id) => ({
      machine: { id, name: id, host: id, port: 47471 } as unknown as MachineView['machine'],
      state: relays[id].client.state,
      sessions: relays[id].client.sessions ?? [],
      listed: true,
      reason: null,
      capabilities: NO_CAPABILITIES,
      via: null,
      unreachable: [],
    }));
  const sessions = () => centerSessions(machines(), []);
  const asking = () => forYou(sessions(), []);
  const settle = async () => {
    await flush();
    await flush();
    talk.follow(machines());
    talk.advance(sessions(), asking());
  };
  const conversation = (at: string) => {
    const [machine, id] = split(at);
    return relays[machine].host.conversation(id);
  };
  for (const { client } of Object.values(relays)) await client.list();
  for (const [at, list] of Object.entries(asks)) conversation(at).ask(...list!);
  await settle();
  const choose = (at: At) => {
    const [machineId, sessionId] = split(at);
    talk.choose(sessions().find((session) => session.machineId === machineId && session.sessionId === sessionId)!);
  };
  const reading = () => talk.snapshot().reading!;
  const onScreen = (more = false) => ({ to: talk.snapshot().chosen!, question: reading(), asking: asking(), more });
  const answers = (at: At) => conversation(at).answers;
  const sent = (machine: MachineId = 'm1') => relays[machine].sent('answer');
  const hold = (type: string) => {
    const conn = relays.m1.conn();
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (message) => (message.type === type ? void held.push(message) : handle(message));
    return async () => {
      conn.onSend = handle;
      held.splice(0).forEach(handle);
      await flush();
    };
  };
  const refuse = (reason: string) => {
    const conn = relays.m1.conn();
    const handle = conn.onSend!;
    conn.onSend = (message) => (message.type === 'answer' ? conn.deliver({ type: 'error', session: message.session, id: message.id, message: reason }) : handle(message));
  };
  const drop = async () => {
    relays.m1.host.dropAll();
    clock.advance(RETRY_MS);
    await flush();
    await pass(15000);
  };
  const lose = async () => {
    relays.m1.host.reachable = false;
    relays.m1.host.dropAll();
    await pass(15_000);
    clock.advance(30_000);
    await flush();
  };
  const comeBack = async () => {
    relays.m1.host.reachable = true;
    clock.advance(RETRY_MS);
    await flush();
    await relays.m1.client.list();
    await settle();
  };
  const slowLists = (id: string) => {
    const conn = relays.m1.conn();
    const deliver = conn.deliver.bind(conn);
    const held: RelayMessage[] = [];
    let holding = false;
    conn.deliver = (message) => {
      if (message.type !== 'sessions') return deliver(message);
      if (holding) return void held.push(message);
      deliver(message);
      holding = (message.sessions as { state: string; question?: { id: string } }[]).some(({ state, question }) => state === 'waiting' && question?.id === id);
    };
    return async () => {
      const message = held.shift();
      if (message) deliver(message);
      await settle();
    };
  };
  const holdSecond = () => {
    const conn = relays.m1.conn();
    const handle = conn.onSend!;
    let answers = 0;
    conn.onSend = (message) => (message.type === 'answer' && ++answers > 1 ? undefined : handle(message));
    return () => void (conn.onSend = handle);
  };
  const loseReplies = () => {
    const conn = relays.m1.conn();
    const deliver = conn.deliver.bind(conn);
    conn.deliver = (message) => (message.type === 'resolved' ? undefined : deliver(message));
  };
  const chosen = () => talk.snapshot().chosen?.key ?? null;
  const text = () => talk.text(talk.snapshot().chosen?.draft ?? NEW_CHAT);
  const write = (typed: string) => talk.write(talk.snapshot().chosen!.draft, typed);
  const pick = (value: string, more = false) => talk.answer(onScreen(more), { value });
  const answerWritten = () => talk.answerWith(onScreen());
  const words = (typed: string) => {
    write(typed);
    return answerWritten();
  };
  const note = () => talk.snapshot().note;
  return { clock, relays, drafts, talk, settle, choose, reading, onScreen, conversation, answers, sent, hold, refuse, drop, lose, comeBack, slowLists, holdSecond, loseReplies, chosen, text, write, pick, answerWritten, words, asking, sessions, note };
}

describe('answering by an option', () => {
  it('sends that question’s id and value, and follows the session no longer', async () => {
    const env = await setup();
    env.choose('m1/a');
    expect(env.reading()).toMatchObject({ id: 'q1', title: 'Which color?' });
    await env.pick('Blue');
    expect(env.sent()).toEqual([{ type: 'answer', session: 'a', id: 'q1', value: 'Blue' }]);
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Blue' } }]);
    expect(env.note()).toMatchObject({ kind: 'sent', text: 'Sent to “Session a”: Blue' });
    await flush();
    expect(env.relays.m1.sent('detach').map((m) => m.session)).toEqual(['a']);
  });

  it('confirms or denies', async () => {
    const env = await setup({ 'm1/a': [SURE] });
    env.choose('m1/a');
    await env.talk.answer(env.onScreen(), { confirmed: false });
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { confirmed: false } }]);
  });

  it('goes once however many times it is tapped', async () => {
    const env = await setup({ 'm1/a': [PLAIN, { ...PLAIN, id: 'q2' }] });
    env.choose('m1/a');
    const onScreen = env.onScreen();
    const tap = (value: string) => env.talk.answer(onScreen, { value });
    await Promise.all([tap('Red'), tap('Blue')]);
    await tap('Blue');
    await env.settle();
    await tap('Blue');
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Red' } }]);
    expect(env.note()?.kind).toBe('sent');
  });

  it('goes only to its machine when two have the same session and question ids', async () => {
    const env = await setup({ 'm1/a': [PLAIN], 'm2/a': [{ ...PLAIN, asked: 20 }] });
    env.choose('m2/a');
    await env.pick('Red');
    expect([env.sent('m1').length, env.sent('m2').length]).toEqual([0, 1]);
    await env.settle();
    expect(env.chosen()).toBe('m1/a');
    await env.pick('Blue');
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Blue' } }]);
  });
});

describe('an answer in words on its way', () => {
  it.each([
    ['a list with one’s own words', COLOR, ['Type something.', 'Dark green']],
    ['a line', LINE, ['Dark green']],
  ] as [string, FakeAsk, string[]][])('is the only one its question gets: %s', async (_, ask, values) => {
    const env = await setup({ 'm1/a': [ask] });
    env.choose('m1/a');
    const drawn = env.onScreen();
    const release = env.hold('answer');
    const going = env.words('Dark green');
    await env.settle();
    const second = env.talk.answer(drawn, { value: 'Red' });
    await env.settle();
    expect(env.note()).toBeNull();
    await release();
    await Promise.all([going, second]);
    expect(env.sent().map((m) => m.value)).toEqual(values);
    expect(env.talk.snapshot().replying).toEqual([]);
    expect(env.note()).toMatchObject({ kind: 'sent', text: 'Sent to “Session a”: Dark green' });
  });

  it('is still the only one while its machine comes back and it is not known whether it arrived', async () => {
    const env = await setup();
    env.choose('m1/a');
    const drawn = env.onScreen();
    env.hold('answer');
    const going = env.words('Dark green');
    await env.settle();
    const { client, host } = env.relays.m1;
    host.dropAll();
    await pass(15_000);
    env.clock.advance(RETRY_MS);
    for (let turns = 0; turns < 200 && client.state !== 'connected'; turns++) await Promise.resolve();
    expect(client.state).toBe('connected');
    const second = env.talk.answer(drawn, { value: 'Red' });
    await env.settle();
    await Promise.all([going, second]);
    expect(env.sent().map((m) => m.value)).toEqual(['Type something.']);
    expect(env.text()).toBe('Dark green');
    await env.pick('Red');
    expect(env.sent().map((m) => m.value)).toEqual(['Type something.', 'Red']);
  });

  it('leaves the question to be answered again when it is refused', async () => {
    const env = await setup();
    env.choose('m1/a');
    env.refuse('busy');
    await env.words('Dark green');
    expect(env.talk.snapshot().replying).toEqual([]);
    expect(env.text()).toBe('Dark green');
    await env.pick('Red');
    expect(env.sent().map((m) => m.value)).toEqual(['Type something.', 'Red']);
  });
});

describe('a question that is no longer the one on screen', () => {
  it.each([
    ['answered elsewhere', [PLAIN]],
    ['followed by another', [PLAIN, { ...PLAIN, id: 'q2', title: 'Which size?' }]],
  ])('%s gets nothing, and it says so', async (_, asks) => {
    const env = await setup({ 'm1/a': asks });
    env.choose('m1/a');
    env.conversation('m1/a').settleAsk();
    await flush();
    await env.pick('Red');
    expect(env.sent()).toEqual([]);
    expect(env.note()).toMatchObject({ kind: 'refused', text: 'That question is gone or changed. Nothing was sent.' });
  });

  it('gets nothing either when it changes while the session is being reached', async () => {
    const env = await setup({ 'm1/a': [PLAIN, { ...PLAIN, id: 'q2' }] });
    env.choose('m1/a');
    const release = env.hold('attach');
    const going = env.pick('Red');
    await flush();
    env.conversation('m1/a').settleAsk();
    await release();
    await going;
    expect(env.sent()).toEqual([]);
    expect(env.note()?.text).toBe('That question is gone or changed. Nothing was sent.');
  });

  it('stays on screen until the person goes on, and the words written stay', async () => {
    const env = await setup({ 'm1/a': [LINE, { ...LINE, id: 'q2', title: 'What size?' }] });
    env.choose('m1/a');
    env.write('Half an answer');
    env.conversation('m1/a').settleAsk();
    await env.settle();
    expect(env.reading().id).toBe('q1');
    await env.answerWritten();
    expect(env.sent()).toEqual([]);
    expect(env.text()).toBe('Half an answer');
    env.talk.readOn(env.sessions());
    expect(env.reading().id).toBe('q2');
    expect(env.text()).toBe('Half an answer');
  });
});

describe('an answer that fails', () => {
  it('can be tried again', async () => {
    const env = await setup({ 'm1/a': [PLAIN] });
    env.choose('m1/a');
    env.refuse('that answer does not fit the question');
    await env.pick('Red');
    expect(env.note()).toMatchObject({ kind: 'refused', text: "Your answer wasn't recorded (that answer does not fit the question). You can try again." });
    expect(env.talk.snapshot().replying).toEqual([]);
    await env.pick('Red');
    expect(env.sent()).toHaveLength(2);
  });

  it('keeps the words, says why, and they can be sent again', async () => {
    const env = await setup({ 'm1/a': [LINE] });
    env.choose('m1/a');
    const conn = env.relays.m1.conn();
    const handle = conn.onSend;
    env.hold('answer');
    const going = env.words('  Rosa ');
    await flush();
    expect(env.talk.snapshot().sending).toHaveLength(1);
    await pass(15000);
    await going;
    expect(env.text()).toBe('Rosa');
    expect(env.note()?.text).toMatch(/^Your answer wasn't recorded .*You can try again\.$/);
    conn.onSend = handle;
    await env.answerWritten();
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Rosa' } }]);
    expect(env.text()).toBe('');
  });

  it('doesn’t go without what is attached to the words: they stay with it, and it says where to send them', async () => {
    const env = await setup({ 'm1/a': [LINE] });
    const photo = { key: 'p1' } as unknown as PickedImage;
    env.choose('m1/a');
    await put(env.drafts.chat(chatKey('box:47471', 'a')), 'Like this one', [photo]);
    await env.answerWritten();
    expect(env.sent()).toEqual([]);
    expect(env.text()).toBe('Like this one');
    expect(env.note()).toMatchObject({ kind: 'refused', text: 'This message has images or files attached. Open its session and send it there.', open: { sessionId: 'a' } });
    await put(env.drafts.chat(chatKey('box:47471', 'a')), 'Like this one', []);
    await env.answerWritten();
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Like this one' } }]);
  });

  it('sends nothing to a machine out of reach', async () => {
    const env = await setup({ 'm1/a': [LINE] });
    env.choose('m1/a');
    env.relays.m1.client.close();
    await env.words('Rosa');
    expect(env.sent()).toEqual([]);
    expect(env.text()).toBe('Rosa');
    expect(env.note()?.text).toBe('Its machine is out of reach.');
  });
});

describe('an answer whose reply is lost', () => {
  it('and that arrived is never sent again nor taken for refused: it says to look', async () => {
    const env = await setup({ 'm1/a': [PLAIN] });
    env.choose('m1/a');
    env.loseReplies();
    const going = env.pick('Red');
    await flush();
    await env.drop();
    await going;
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Red' } }]);
    expect(env.note()).toMatchObject({ kind: 'refused', open: { sessionId: 'a' } });
    expect(env.note()?.text).toMatch(/no longer waits, so yours may have arrived/);
    await env.settle();
    expect(env.sent()).toHaveLength(1);
  });

  it('and that never arrived can be tried again once the machine is back', async () => {
    const env = await setup({ 'm1/a': [LINE] });
    env.choose('m1/a');
    env.hold('answer');
    const going = env.words('Rosa');
    await flush();
    await env.drop();
    await going;
    await env.settle();
    expect(env.text()).toBe('Rosa');
    expect(env.reading().id).toBe('q1');
    await env.answerWritten();
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Rosa' } }]);
  });
});

describe('an answer whose machine was lost before it confirmed', () => {
  const UNCONFIRMED = 'Its machine was lost before it said whether the answer arrived. If the question is still there, answer it again.';

  it('says so, and the question that still waits is answered again', async () => {
    const env = await setup({ 'm1/a': [PLAIN] });
    env.choose('m1/a');
    env.hold('answer');
    const going = env.pick('Red');
    await flush();
    await env.lose();
    await going;
    expect(env.note()).toMatchObject({ kind: 'refused', text: UNCONFIRMED });
    expect(env.talk.snapshot().replying).toEqual([]);
    await env.comeBack();
    expect(env.reading().id).toBe('q1');
    await env.pick('Red');
    expect(env.answers('m1/a')).toEqual([{ id: 'q1', payload: { value: 'Red' } }]);
    expect(env.note()?.kind).toBe('sent');
  });

  it.each([
    ['for a line', LINE, [{ value: 'Rosa' }]],
    ['for a list', COLOR, [{ value: 'Type something.' }, { value: 'Rosa' }]],
  ])('gives the words back %s, to send them again', async (_, ask, expected) => {
    const env = await setup({ 'm1/a': [ask] });
    env.choose('m1/a');
    env.hold('answer');
    const going = env.words('Rosa');
    await flush();
    await env.lose();
    await going;
    expect(env.text()).toBe('Rosa');
    expect(env.note()?.text).toBe(UNCONFIRMED);
    expect(env.talk.snapshot().passing).toEqual([]);
    await env.comeBack();
    await env.answerWritten();
    expect(env.answers('m1/a').map(({ payload }) => payload)).toEqual(expected);
    expect(env.text()).toBe('');
  });
});

describe('one’s own words for a list', () => {
  const NEVER_ASKS: FakeAsk = { ...COLOR, own: undefined };

  it('choose its option for them, then answer the line it asks', async () => {
    const env = await setup();
    env.choose('m1/a');
    await env.words('Dark green');
    expect(env.sent()).toEqual([
      { type: 'answer', session: 'a', id: 'q1', value: 'Type something.' },
      { type: 'answer', session: 'a', id: 'q1-own', value: 'Dark green' },
    ]);
    expect(env.text()).toBe('');
    expect(env.note()).toMatchObject({ kind: 'sent', text: 'Sent to “Session a”: Dark green' });
  });

  it('go on when only the reply to that choice was lost', async () => {
    const env = await setup();
    env.choose('m1/a');
    env.loseReplies();
    const going = env.words('Dark green');
    await flush();
    await env.drop();
    await going;
    expect(env.answers('m1/a').map((a) => a.payload)).toEqual([{ value: 'Type something.' }, { value: 'Dark green' }]);
  });

  it('never answer another question: they come back', async () => {
    const env = await setup({ 'm1/a': [NEVER_ASKS, { ...LINE, id: 'q2' }] });
    env.choose('m1/a');
    await env.words('Dark green');
    expect(env.sent()).toHaveLength(1);
    expect(env.text()).toBe('Dark green');
    expect(env.note()?.text).toBe("It didn't ask for your words, so they weren't sent. They are still here.");
  });

  it('come back when its run ends without asking for them', async () => {
    const env = await setup({ 'm1/a': [NEVER_ASKS] });
    env.choose('m1/a');
    const going = env.words('Dark green');
    await env.settle();
    expect(env.talk.snapshot().passing).toEqual(['m1/a']);
    expect(env.reading().id).toBe('q1');
    env.conversation('m1/a').playAll();
    await going;
    expect(env.text()).toBe('Dark green');
    expect(env.talk.snapshot().passing).toEqual([]);
  });

  it('can be taken back while they wait', async () => {
    const env = await setup({ 'm1/a': [NEVER_ASKS] });
    env.choose('m1/a');
    const going = env.words('Dark green');
    await env.settle();
    env.talk.keepWords('m1/a');
    await going;
    expect(env.text()).toBe('Dark green');
    expect(env.note()?.text).toBe("Your words weren't sent. They are here to edit.");
  });

  it('are kept apart from the field when that session closes', async () => {
    const env = await setup({ 'm1/a': [NEVER_ASKS] });
    env.choose('m1/a');
    const going = env.words('Dark green');
    await env.settle();
    env.relays.m1.host.setSessions(env.relays.m1.host.sessions.filter((session) => session.id !== 'a'));
    await env.settle();
    await going;
    expect(env.chosen()).toBeNull();
    expect([env.talk.text(NEW_CHAT), env.talk.text(closedKey(chatKey('box:47471', 'a')))]).toEqual(['', 'Dark green']);
  });
});

describe('the line one’s own words answered, which the list says for a moment more', () => {
  const LISTS: [string, FakeAsk][] = [
    ['a list', COLOR],
    ['a list that takes several', { ...COLOR, options: ['[x] Red', '[ ] Blue', 'Done', 'Type something.'] }],
  ];

  it.each(LISTS)('of %s is no next question, and then the panel goes on as after an option', async (_, ask) => {
    const env = await setup({ 'm1/a': [ask], 'm1/b': [{ ...PLAIN, asked: 20 }] });
    env.choose('m1/a');
    const next = env.slowLists('q1-own');
    await env.words('Dark green');
    await env.settle();
    expect(env.sessions().find(({ sessionId }) => sessionId === 'a')?.question?.id).toBe('q1-own');
    expect(env.reading().id).toBe('q1');
    expect(env.talk.snapshot().answered).not.toBeNull();
    expect(env.note()).toMatchObject({ kind: 'sent' });
    await next();
    expect(env.chosen()).toBe('m1/b');
    expect(env.note()).toMatchObject({ kind: 'sent' });
  });

  it('lets the next question of the same go open by itself, though it is worded the same', async () => {
    const env = await setup({ 'm1/a': [COLOR, { ...PLAIN, id: 'q2' }] });
    env.choose('m1/a');
    const next = env.slowLists('q1-own');
    env.write('Dark green');
    await env.talk.answerWith(env.onScreen(true));
    await env.settle();
    await next();
    expect(env.reading().id).toBe('q1');
    await next();
    expect(env.reading().id).toBe('q2');
    await env.pick('Blue');
    expect(env.answers('m1/a').at(-1)).toEqual({ id: 'q2', payload: { value: 'Blue' } });
  });

  it('gives way to a question that comes in its place, with nothing between them', async () => {
    const env = await setup({ 'm1/a': [COLOR, { ...LINE, id: 'q2' }] });
    env.choose('m1/a');
    const conn = env.relays.m1.conn();
    const deliver = conn.deliver.bind(conn);
    conn.deliver = (message) => (message.type === 'sessions' && (message.sessions as { state: string }[]).some(({ state }) => state === 'working') ? undefined : deliver(message));
    await env.words('Dark green');
    await env.settle();
    expect(env.reading().id).toBe('q2');
    expect(env.talk.snapshot().answered).toBeNull();
  });

  it('is not asked again of who chose another session meanwhile and comes back, but a new one is', async () => {
    const env = await setup({ 'm1/a': [COLOR, { ...PLAIN, id: 'q2' }], 'm1/b': [{ ...PLAIN, asked: 20 }] });
    env.choose('m1/a');
    const next = env.slowLists('q1-own');
    const going = env.words('Dark green');
    env.choose('m1/b');
    await going;
    await env.settle();
    expect(env.chosen()).toBe('m1/b');
    env.choose('m1/a');
    expect(env.talk.snapshot().reading).toBeNull();
    await env.settle();
    expect(env.talk.snapshot().reading).toBeNull();
    await next();
    await next();
    expect(env.reading().id).toBe('q2');
  });

  it('whose reply is lost says so, and is not taken for a new question', async () => {
    const env = await setup();
    env.choose('m1/a');
    env.slowLists('q1-own');
    const conn = env.relays.m1.conn();
    const deliver = conn.deliver;
    conn.deliver = (message) => (message.type === 'resolved' && message.id === 'q1-own' ? undefined : deliver(message));
    const going = env.words('Dark green');
    await flush();
    await env.drop();
    await going;
    expect(env.answers('m1/a')).toHaveLength(2);
    expect(env.text()).toBe('Dark green');
    expect(env.note()?.text).toMatch(/no longer waits, so yours may have arrived/);
  });

  it.each(['lost with its machine', 'refused'])('that didn’t get the words (%s) stays on screen to be given them again', async (how) => {
    const env = await setup();
    env.choose('m1/a');
    const free = env.holdSecond();
    const going = env.words('Dark green');
    await flush();
    if (how === 'refused') {
      env.relays.m1.conn().deliver({ type: 'error', session: 'a', id: 'q1-own', message: 'try again' });
      await going;
      free();
      await env.settle();
    } else {
      await env.lose();
      await going;
      expect(env.note()?.text).toMatch(/^Its machine was lost before it said/);
      await env.comeBack();
    }
    expect(env.text()).toBe('Dark green');
    expect(env.reading()).toMatchObject({ id: 'q1-own', method: 'input' });
    await env.answerWritten();
    expect(env.answers('m1/a').map(({ id, payload }) => [id, payload.value])).toEqual([['q1', 'Type something.'], ['q1-own', 'Dark green']]);
    expect(env.text()).toBe('');
  });
});

describe('after an answer', () => {
  const THREE = { 'm1/a': [PLAIN], 'm1/b': [{ ...PLAIN, asked: 20 }], 'm2/a': [{ ...PLAIN, asked: 30 }] };

  it('the next question opens, from the one answered on, and the last leaves nobody', async () => {
    const env = await setup(THREE);
    env.choose('m1/b');
    for (const next of ['m2/a', 'm1/a', null]) {
      await env.pick('Red');
      await env.settle();
      expect(env.chosen()).toBe(next);
      expect(env.note()?.kind).toBe('sent');
    }
  });

  it('stays while the person writes', async () => {
    const env = await setup(THREE);
    env.choose('m1/a');
    await env.pick('Red');
    env.write('And also');
    await env.settle();
    expect(env.chosen()).toBe('m1/a');
    expect(env.text()).toBe('And also');
    expect(env.talk.snapshot().reading).toBeNull();
  });

  it('the same session’s next question comes first', async () => {
    const env = await setup({ ...THREE, 'm1/a': [PLAIN, { ...PLAIN, id: 'q2', title: 'Which size?' }] });
    env.choose('m1/a');
    await env.pick('Red');
    await env.settle();
    expect(env.chosen()).toBe('m1/a');
    expect(env.reading().title).toBe('Which size?');
  });

  it('waits for the rest of the same questions when it knows of more', async () => {
    const env = await setup(THREE);
    env.choose('m1/a');
    await env.pick('Red', true);
    await env.settle();
    expect(env.chosen()).toBe('m1/a');
    env.conversation('m1/a').ask({ ...PLAIN, id: 'q2' });
    await env.settle();
    expect(env.reading().id).toBe('q2');
    await env.pick('Red', true);
    env.conversation('m1/a').playAll();
    await env.settle();
    expect(env.chosen()).toBe('m1/b');
  });

  it('nothing moves when the person is on another session by then', async () => {
    const env = await setup(THREE);
    env.choose('m1/a');
    const release = env.hold('answer');
    const going = env.pick('Red');
    await flush();
    env.choose('m2/a');
    await release();
    await going;
    await env.settle();
    expect(env.chosen()).toBe('m2/a');
    expect(env.note()?.text).toBe('Sent to “Session a”: Red');
  });
});

describe('a question that comes to the chosen session', () => {
  it('shows by itself, but not over what is being written', async () => {
    const env = await setup({});
    env.choose('m1/a');
    env.conversation('m1/a').ask(LINE);
    await env.settle();
    expect(env.reading().id).toBe('q1');
    env.choose('m1/b');
    env.write('Do this');
    env.conversation('m1/b').ask(LINE);
    await env.settle();
    expect(env.talk.snapshot().reading).toBeNull();
    env.talk.readOn(env.sessions());
    expect(env.reading().id).toBe('q1');
    expect(env.text()).toBe('Do this');
  });
});

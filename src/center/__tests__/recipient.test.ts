import { chatKey, closedKey, ChatWorks, NEW_CHAT } from '../../conversation/chatWork';
import type { PickedImage } from '../../conversation/ui/images';
import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { RelayClient } from '../../relay/client';
import type { FakeAsk } from '../../relay/fakeConversation';
import type { SessionQuestion, SessionSubagent } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, flush } from '../../testing/relayHarness';
import { centerSessions, forYou, type Place } from '../rules';
import { askedOf, askKey, fieldsOf, laidOut, Talk, type Recipient } from '../talk';

const NAME: FakeAsk = { id: 'q1', method: 'input', title: 'What name?', asked: 10 };
const PLACE: Place = { machineId: 'm1', machineName: 'Workstation', root: '/home/me/shop', name: 'shop' };
const HELPER = { id: '1', name: 'Worker 1', agent: 'worker', state: 'running', task: 'Task 1' } as SessionSubagent;

async function setup({ asks = [], wide = false }: { asks?: string[]; wide?: boolean } = {}) {
  const clock = new FakeClock();
  const listed = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: `Session ${id}`, cwd: '/home/me/shop', state: 'idle' as const, since: 1 }));
  const relay = await connectedRelay({ sessions: listed, extras: true }, { clock });
  const chats = new ChatWorks<PickedImage>({ storage: new MemoryStorage(), clock });
  const talk = new Talk({ chats, clock });
  let client: RelayClient = relay.client;
  let hasList = true;
  const hosts = { client: (id: string) => (id === 'm1' ? client : undefined) };
  talk.reach(hosts);
  const machines = (): MachineView[] => [
    {
      machine: { id: 'm1', name: 'Workstation', host: 'box', port: 47471 } as unknown as MachineView['machine'],
      state: client.state,
      sessions: hasList ? (client.sessions ?? []) : [],
      listed: hasList,
      reason: null,
      capabilities: NO_CAPABILITIES,
      via: null,
      unreachable: [],
    },
  ];
  const sessions = () => centerSessions(machines(), []);
  const asking = () => forYou(sessions(), []);
  const settle = async () => {
    await flush();
    await flush();
    talk.advance(sessions(), asking());
    talk.follow(machines());
  };
  await relay.client.list();
  for (const id of asks) relay.host.conversation(id).ask({ ...NAME, title: `Name of ${id}?` });
  let id = {};
  const draws = (as: 'phone' | 'wide') => talk.drawnOn({ id, wide: as === 'wide' });
  const drawnAgain = (as: 'phone' | 'wide') => {
    id = {};
    draws(as);
  };
  draws(wide ? 'wide' : 'phone');
  await settle();
  const session = (of: string) => sessions().find(({ sessionId }) => sessionId === of)!;
  const named = (to: Recipient | null) => (to ? `${to.subagent ? `${to.subagent.name} of ` : ''}${to.sessionId}` : 'new');
  const fields = () => fieldsOf(talk.snapshot(), sessions());
  const front = () => fields().over ?? fields().dock;
  const write = (text: string) => talk.write(front()?.draft ?? NEW_CHAT, text);
  const wire = () => [
    ...relay.sent('open').map(() => 'new'),
    ...relay.sent('request').flatMap((m) => ((m.command as { type: string }).type === 'prompt' ? [`${String(m.session)}: ${String((m.command as { message: string }).message)}`] : [])),
    ...relay.sent('answer').map((m) => `${String(m.session)} = ${String(m.value)}`),
  ];
  const goes = async (act: () => Promise<void>) => {
    const before = wire();
    await act();
    return wire().filter((line) => !before.includes(line));
  };
  const send = () => goes(() => talk.send(front() ?? PLACE));
  const answer = () =>
    goes(async () => {
      const drawn = askedOf(talk.snapshot(), sessions());
      if (!drawn || drawn === 'unopened' || !drawn.inWords) throw new Error('the field answers nothing');
      await talk.answerWith({ ...drawn, asking: asking() });
    });
  const holds = (type: string) => {
    const conn = relay.conn();
    const handle = conn.onSend!;
    const held: Parameters<typeof handle>[0][] = [];
    conn.onSend = (message) => (message.type === type ? void held.push(message) : handle(message));
    const each = async (end: (message: (typeof held)[number]) => void) => {
      conn.onSend = handle;
      held.splice(0).forEach(end);
      await settle();
    };
    return {
      goOn: () => each(handle),
      taken: () => each(({ id, session: of }) => conn.deliver({ type: 'response', session: of, id, record: { type: 'response', command: 'prompt', success: true } })),
      refused: () => each(({ id, session: of }) => conn.deliver({ type: 'error', session: of, id, message: 'gone' })),
    };
  };
  const shows = () => ({ sheet: fields().over !== null, names: named(front()), draft: talk.text(front()?.draft ?? NEW_CHAT) });
  const apart = (id: string, subagent?: string) => talk.text(closedKey(chatKey('box:47471', id, subagent)));
  const closes = async (gone: string) => {
    relay.host.setSessions(relay.host.sessions.filter((entry) => entry.id !== gone));
    await settle();
  };
  const list = (there: boolean) => {
    hasList = there;
    talk.follow(machines());
  };
  const moves = () => {
    client = Object.create(relay.client, { port: { value: 9 } }) as RelayClient;
  };
  const draftsOf = (...ids: string[]) => {
    for (const of of ids) {
      talk.choose(session(of));
      write(`for ${of}`);
    }
  };
  return { talk, apart, relay, session, sessions, fields, named, write, send, answer, holds, shows, settle, closes, list, moves, draws, drawnAgain, draftsOf, machines, asking, wire };
}

type Env = Awaited<ReturnType<typeof setup>>;

async function dockOnA(options?: Parameters<typeof setup>[0]): Promise<Env> {
  const env = await setup(options);
  env.draftsOf('a', 'b', 'c');
  env.talk.choose(env.session('a'));
  return env;
}

async function sheetOnB(options?: Parameters<typeof setup>[0]): Promise<Env> {
  const env = await dockOnA(options);
  env.talk.open(env.session('b'));
  return env;
}

const ON_A = { sheet: false, names: 'a', draft: 'for a' };
const NOBODY = { sheet: false, names: 'new', draft: '' };
const ON_B = { sheet: true, names: 'b', draft: 'for b' };

describe('who is named, which draft it is and where it goes', () => {
  it('are nobody’s at first: a new session', async () => {
    const env = await setup();
    env.write('Start');
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'Start' });
    expect(await env.send()).toEqual(['new', 'fake-1: Start']);
  });

  it('are the opened one’s in its sheet, and the field under it keeps its own', async () => {
    const env = await sheetOnB();
    expect(env.shows()).toEqual(ON_B);
    expect(env.named(env.fields().dock)).toBe('a');
    expect(await env.send()).toEqual(['b: for b']);
    expect(env.talk.text(env.fields().dock!.draft)).toBe('for a');
  });

  it('are the subagent’s, by way of its session', async () => {
    const env = await dockOnA();
    env.talk.open(env.session('b'), HELPER);
    env.write('Skip it');
    expect(env.shows()).toEqual({ sheet: true, names: 'Worker 1 of b', draft: 'Skip it' });
    expect(await env.send()).toEqual(['b: About your subagent worker (Task 1): Skip it']);
  });

  it('move inside the sheet to another one, and closing still gives back the first', async () => {
    const env = await sheetOnB();
    env.talk.choose(env.session('c'));
    expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'for c' });
    env.talk.choose(null);
    expect(env.shows()).toEqual(ON_A);
  });

  it('go back as the sheet closes', async () => {
    const env = await sheetOnB();
    env.talk.choose(null);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('go back to a new session when that is what the field had', async () => {
    const env = await setup();
    env.write('A new thing');
    env.talk.open(env.session('b'));
    env.talk.choose(null);
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'A new thing' });
    expect(await env.send()).toEqual(['new', 'fake-1: A new thing']);
  });

  it('go back to a subagent', async () => {
    const env = await setup();
    env.talk.choose(env.session('a'), HELPER);
    env.write('Skip it');
    env.talk.open(env.session('b'));
    env.talk.choose(null);
    expect(env.shows()).toEqual({ sheet: false, names: 'Worker 1 of a', draft: 'Skip it' });
    expect(await env.send()).toEqual(['a: About your subagent worker (Task 1): Skip it']);
  });

  it('stay when what was opened has no machine', async () => {
    const env = await dockOnA();
    env.talk.open({ ...env.session('b'), machineId: 'm9' });
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('are the place’s once one is chosen, with no sheet left', async () => {
    const env = await sheetOnB();
    env.talk.pick(PLACE);
    env.write('Start');
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'Start' });
    expect(await env.send()).toEqual(['new', 'fake-1: Start']);
  });

  it('keep the draft that is named when its machine has another address', async () => {
    const env = await dockOnA();
    env.moves();
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
    expect(env.shows()).toEqual({ ...ON_A, draft: '' });
  });
});

describe('what is said as a sheet closes', () => {
  it('stays when something was sent, and goes otherwise', async () => {
    const env = await sheetOnB();
    await env.send();
    env.talk.choose(null);
    expect(env.talk.snapshot().note).toMatchObject({ kind: 'sent', text: 'Sent to “Session b”' });
    env.talk.open(env.session('c'));
    env.talk.say({ kind: 'refused', text: 'No' });
    env.talk.choose(null);
    expect(env.talk.snapshot().note).toBeNull();
    expect(env.shows()).toEqual(ON_A);
  });
});

describe('an answer', () => {
  const answering = async (asks: string[], options: { wide?: boolean } = {}) => {
    const env = await setup({ asks, ...options });
    env.talk.choose(env.session('a'));
    env.write('for a');
    env.talk[options.wide ? 'choose' : 'open'](env.session(asks[0]));
    return env;
  };

  it('goes to the one in the sheet, which goes on to the next, and closes on who the field had', async () => {
    const env = await answering(['b', 'c']);
    env.write('Rosa');
    expect(env.shows()).toEqual({ sheet: true, names: 'b', draft: 'Rosa' });
    expect(await env.answer()).toEqual(['b = Rosa']);
    await env.settle();
    env.write('Lila');
    expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'Lila' });
    expect(await env.answer()).toEqual(['c = Lila']);
    await env.settle();
    expect(env.talk.snapshot().note).toMatchObject({ kind: 'sent', text: 'Sent to “Session c”: Lila' });
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('leaves the panel of a wide window with a new session once none is left', async () => {
    const env = await answering(['b'], { wide: true });
    env.write('Rosa');
    expect(await env.answer()).toEqual(['b = Rosa']);
    await env.settle();
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
  });

  it('is what the field that comes back would give when it asks too, once its panel is shown', async () => {
    const env = await setup({ asks: ['a'] });
    env.talk.choose(env.session('a'));
    env.talk.open(env.session('b'));
    env.talk.choose(null);
    env.write('Rosa');
    env.draws('wide');
    expect(env.shows()).toEqual({ sheet: false, names: 'a', draft: 'Rosa' });
    expect(await env.answer()).toEqual(['a = Rosa']);
  });
});

describe('when a session is closed', () => {
  const says = (env: Env) => env.talk.snapshot().note?.text;

  it('the one in the sheet: the field has who it had, and says so', async () => {
    const env = await sheetOnB();
    await env.closes('b');
    expect(env.shows()).toEqual(ON_A);
    expect(says(env)).toMatch(/^The session “Session b” closed/);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('the one under the sheet: the sheet stays, and closing it leaves the field empty, with what was written kept apart', async () => {
    const env = await sheetOnB();
    await env.closes('a');
    expect(env.shows()).toEqual(ON_B);
    env.talk.choose(null);
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('a')).toBe('for a');
    expect(says(env)).toMatch(/^The session “Session a” closed/);
    expect(await env.send()).toEqual([]);
  });

  it('the one in the sheet, opened over itself: nobody names it any more', async () => {
    const env = await dockOnA();
    env.talk.open(env.session('a'));
    await env.closes('a');
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('a')).toBe('for a');
  });
});

describe('a machine with no list yet', () => {
  it('hides the sheet, whose session the field names and writes to, and shows it again with the list', async () => {
    const env = await sheetOnB();
    env.list(false);
    expect(env.shows()).toEqual({ ...ON_B, sheet: false });
    expect(env.named(env.fields().dock)).toBe('b');
    env.list(true);
    expect(env.shows()).toEqual(ON_B);
    env.talk.choose(null);
    expect(env.shows()).toEqual(ON_A);
  });

  it('sends to the one it names', async () => {
    const env = await sheetOnB();
    env.list(false);
    expect(await env.send()).toEqual(['b: for b']);
  });
});

describe('the window', () => {
  it('made wide shows the sheet’s in the panel, made narrow puts it back in its sheet, over who the field had', async () => {
    const env = await sheetOnB();
    env.draws('wide');
    expect(env.shows()).toEqual({ ...ON_B, sheet: false });
    env.draws('phone');
    expect(env.shows()).toEqual(ON_B);
    expect(env.named(env.fields().dock)).toBe('a');
    expect(await env.send()).toEqual(['b: for b']);
    env.talk.choose(null);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('made narrow puts the one chosen while it was wide in a sheet over a new session', async () => {
    const env = await setup({ wide: true });
    env.write('A new thing');
    env.talk.choose(env.session('b'));
    env.draws('phone');
    expect(env.shows()).toEqual({ sheet: true, names: 'b', draft: '' });
    env.talk.choose(null);
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'A new thing' });
  });

  describe('made wide over a sheet keeps who the field had', () => {
    const widened = async (options?: Parameters<typeof setup>[0]) => {
      const env = await sheetOnB(options);
      env.draws('wide');
      return env;
    };

    it('while others are chosen in the panel, and once made narrow', async () => {
      const env = await widened();
      env.talk.choose(env.session('c'));
      env.draws('phone');
      expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'for c' });
      env.talk.choose(null);
      expect(env.shows()).toEqual(ON_A);
    });

    it('for when the panel is left: the field has it again, and then nobody', async () => {
      const env = await widened();
      env.talk.choose(null);
      expect(env.shows()).toEqual(ON_A);
      expect(await env.send()).toEqual(['a: for a']);
      env.talk.choose(null);
      expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
    });

    it('for when the session of the panel closes', async () => {
      const env = await widened();
      await env.closes('b');
      expect(env.shows()).toEqual(ON_A);
    });

    it('for when its question was the last one', async () => {
      const env = await widened({ asks: ['b'] });
      expect(await env.answer()).toEqual(['b = for b']);
      await env.settle();
      expect(env.shows()).toEqual(ON_A);
    });

    it('in a screen made again too, and through a visit to another tab', async () => {
      const env = await widened();
      env.talk.follow(env.machines(), false);
      env.drawnAgain('wide');
      env.talk.follow(env.machines(), true);
      expect(env.shows()).toEqual({ ...ON_B, sheet: false });
      env.drawnAgain('phone');
      expect(env.shows()).toEqual(ON_B);
      env.talk.choose(null);
      expect(env.shows()).toEqual(ON_A);
    });

    it('until a place is chosen for the field', async () => {
      const env = await widened();
      env.talk.pick(PLACE);
      env.talk.choose(env.session('c'));
      env.talk.choose(null);
      expect(env.shows()).toMatchObject({ sheet: false, names: 'new' });
    });
  });

  it('made narrow with nobody chosen has no sheet', async () => {
    const env = await setup({ wide: true });
    env.draws('phone');
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
  });

  it('is known before the new layout is told: what is drawn first is already right', async () => {
    const env = await dockOnA({ wide: true });
    const { screen } = env.talk.snapshot();
    const drawn = laidOut(env.talk.snapshot(), { id: screen!.id, wide: false });
    expect(env.named(fieldsOf(drawn, env.sessions()).over)).toBe('a');
    expect(env.talk.snapshot().sheet).toBeNull();
  });

  it('while wide never has a sheet', async () => {
    const env = await setup({ wide: true });
    env.talk.open(env.session('b'));
    env.write('for b');
    expect(env.shows()).toEqual({ ...ON_B, sheet: false });
    expect(await env.send()).toEqual(['b: for b']);
  });
});

describe('a screen made again', () => {
  it('has the sheet and who was under it', async () => {
    const env = await sheetOnB();
    env.drawnAgain('phone');
    expect(env.shows()).toEqual(ON_B);
    env.talk.choose(null);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('has no sheet once it was closed', async () => {
    const env = await sheetOnB();
    env.talk.choose(null);
    env.drawnAgain('phone');
    expect(env.shows()).toEqual(ON_A);
  });

  it.each(['phone', 'wide'] as const)('from a wide one opens no sheet, and goes on with the same session (%s)', async (as) => {
    const env = await dockOnA({ wide: true });
    env.drawnAgain(as);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('wide has the sheet’s session in its panel', async () => {
    const env = await sheetOnB();
    env.drawnAgain('wide');
    expect(env.shows()).toEqual({ ...ON_B, sheet: false });
    expect(await env.send()).toEqual(['b: for b']);
  });
});

describe('leaving the Center', () => {
  it('closes the sheet and gives the field back to who it had, also if the screen is made again meanwhile', async () => {
    const env = await sheetOnB();
    env.talk.follow(env.machines(), false);
    env.drawnAgain('phone');
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
    env.talk.open(env.session('b'));
    expect(env.shows()).toEqual(ON_B);
  });

  it('gives back what was written for a new session', async () => {
    const env = await setup();
    env.write('A new thing');
    env.talk.open(env.session('b'));
    env.talk.follow(env.machines(), false);
    env.talk.follow(env.machines(), true);
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'A new thing' });
  });

  it('stays with who the field has when that session closes later', async () => {
    const env = await sheetOnB();
    env.talk.follow(env.machines(), false);
    await env.closes('b');
    expect(env.shows()).toEqual(ON_A);
  });

  it('says so when the one it gives the field back to had closed under the sheet', async () => {
    const env = await sheetOnB();
    await env.closes('a');
    env.talk.follow(env.machines(), false);
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('a')).toBe('for a');
    expect(env.talk.snapshot().note?.text).toMatch(/^The session “Session a” closed/);
  });

  it('with no sheet changes nothing', async () => {
    const env = await dockOnA();
    env.talk.follow(env.machines(), false);
    env.talk.follow(env.machines(), true);
    expect(env.shows()).toEqual(ON_A);
  });
});

describe('while the Center is hidden', () => {
  it('a panel over who the field had goes back to them on a narrow screen, with no sheet waiting', async () => {
    const env = await sheetOnB();
    env.draws('wide');
    env.talk.follow(env.machines(), false);
    env.drawnAgain('phone');
    expect(env.shows()).toEqual(ON_A);
    env.talk.follow(env.machines(), true);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('is so in the first thing drawn, before the layout is told', async () => {
    const env = await sheetOnB();
    env.draws('wide');
    env.talk.follow(env.machines(), false);
    const drawn = laidOut(env.talk.snapshot(), { id: {}, wide: false });
    expect(env.named(fieldsOf(drawn, env.sessions()).dock)).toBe('a');
    expect(fieldsOf(drawn, env.sessions()).over).toBeNull();
  });

  it.each([1, 2])('a window made narrow makes no sheet: the field stays with who it had (told %s times)', async (times) => {
    const env = await dockOnA({ wide: true });
    env.talk.follow(env.machines(), false);
    env.draws('phone');
    for (let told = 1; told < times; told++) env.talk.follow(env.machines(), false);
    env.talk.follow(env.machines(), true);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('and who the field goes back to had closed: it is nobody’s, and that is said', async () => {
    const env = await sheetOnB();
    env.draws('wide');
    await env.closes('a');
    env.talk.follow(env.machines(), false);
    env.drawnAgain('phone');
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('a')).toBe('for a');
    expect(env.talk.snapshot().note?.text).toBe('The session “Session a” closed.');
  });
});

describe('who the field had closes while the window is wide over them', () => {
  it.each([
    ['choosing nobody', async (env: Env) => env.talk.choose(null), /^The session “Session a” closed/],
    ['pressing the same card', async (env: Env) => env.talk.open(env.session('b')), /^The session “Session a” closed/],
    ['the panel’s session closing too', async (env: Env) => env.closes('b'), /^These sessions closed: “Session b”, “Session a”\./],
  ])('and the panel is left by %s: the field is nobody’s, and that is said', async (_, leaves, says) => {
    const env = await sheetOnB();
    env.draws('wide');
    await env.closes('a');
    expect(env.shows()).toEqual({ ...ON_B, sheet: false });
    await leaves(env);
    expect(env.shows()).toMatchObject({ sheet: false, names: 'new' });
    expect([env.talk.text(NEW_CHAT), env.apart('a')]).toEqual(['', 'for a']);
    expect(env.talk.snapshot().note?.text).toMatch(says);
  });
});

describe('a draft whose session closes while someone else, or nobody, is chosen', () => {
  const left = async () => {
    const env = await setup();
    env.talk.open(env.session('b'));
    env.write('for b');
    return env;
  };
  const CLOSED = 'The session “Session b” closed.';
  const PHOTO = { uri: 'file:///p.png' } as PickedImage;

  it.each([
    ['closed by hand', (env: Env) => env.talk.close()],
    ['closed by leaving the Center', (env: Env) => env.talk.follow(env.machines(), false)],
  ])('is kept apart from the new session’s field, with why, once (its sheet %s)', async (_, leaves) => {
    const env = await left();
    leaves(env);
    await env.closes('b');
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('b')).toBe('for b');
    expect(env.talk.snapshot().note).toEqual({ kind: 'info', text: CLOSED });
    env.write('Mine now');
    await env.settle();
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'Mine now' });
    expect(env.talk.snapshot().note).toBeNull();
    expect(await env.send()).toEqual(['new', 'fake-1: Mine now']);
  });

  it('waits apart while the field is someone else’s, who is not taken for closed', async () => {
    const env = await left();
    env.talk.close();
    env.talk.pick(env.session('a'));
    await env.closes('b');
    expect(env.shows()).toEqual({ sheet: false, names: 'a', draft: '' });
    expect(env.talk.snapshot().note).toBeNull();
    env.talk.pick(env.session('a'));
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('b')).toBe('for b');
    expect(env.talk.why(NEW_CHAT)).toBe('');
  });

  it('says that what was attached was not kept', async () => {
    const env = await left();
    await env.talk.chat(env.talk.snapshot().chosen!.draft).attach(async () => ({ images: [PHOTO], files: [], errors: [] }));
    env.talk.close();
    await env.closes('b');
    expect([env.talk.text(NEW_CHAT), env.apart('b')]).toEqual(['', 'for b']);
    expect(env.talk.images(NEW_CHAT)).toEqual([]);
    expect(env.talk.snapshot().note?.text).toBe(`${CLOSED} Its images and files weren’t kept.`);
  });

  it('is a subagent’s too', async () => {
    const env = await setup();
    env.talk.open(env.session('b'), HELPER);
    env.write('Skip it');
    env.talk.close();
    await env.closes('b');
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('b', HELPER.id)).toBe('Skip it');
  });

  it('waits for the list of a machine that comes back', async () => {
    const env = await left();
    env.talk.close();
    env.list(false);
    await env.closes('b');
    expect(env.apart('b')).toBe('');
    env.list(true);
    expect([env.talk.text(NEW_CHAT), env.apart('b')]).toEqual(['', 'for b']);
  });

  it('says nothing when it had been sent, or was erased', async () => {
    const env = await left();
    await env.send();
    env.talk.close();
    env.talk.open(env.session('c'));
    env.write('for c');
    env.talk.close();
    env.talk.open(env.session('c'));
    env.write('');
    env.talk.close();
    await env.closes('b');
    await env.closes('c');
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
    expect([env.talk.snapshot().note, env.talk.why(NEW_CHAT)]).toEqual([null, '']);
  });

  it('comes once when it was on its way and did not arrive', async () => {
    const env = await left();
    const conn = env.relay.conn();
    const handle = conn.onSend!;
    const held: Parameters<typeof handle>[0][] = [];
    conn.onSend = (message) => (message.type === 'request' ? void held.push(message) : handle(message));
    const going = env.talk.send(env.talk.snapshot().chosen!);
    await env.settle();
    env.talk.close();
    await env.closes('b');
    expect(env.apart('b')).toBe('');
    for (const { id } of held) conn.deliver({ type: 'error', session: 'b', id, message: 'gone' });
    await going;
    await env.settle();
    expect([env.talk.text(NEW_CHAT), env.apart('b')]).toEqual(['', 'for b']);
  });

  const reading = () => {
    let done: (picked: { images: PickedImage[]; files: []; errors: string[] }) => void = () => undefined;
    const read = new Promise<Parameters<typeof done>[0]>((resolve) => (done = resolve));
    return { read: () => read, done: () => done({ images: [PHOTO], files: [], errors: [] }) };
  };

  describe('and gets more while its message is on its way', () => {
    const sending = async () => {
      const env = await left();
      const b = env.talk.snapshot().chosen!;
      const wire = env.holds('request');
      const going = env.talk.send(b);
      await env.settle();
      env.talk.close();
      return { env, wire, going, work: env.talk.chat(b.draft) };
    };

    it.each(['before', 'after'])('gives back what was dictated %s it closed, once the message arrived', async (when) => {
      const { env, wire, going, work } = await sending();
      if (when === 'before') work.dictate('and this');
      await env.closes('b');
      if (when === 'after') work.dictate('and this');
      await wire.taken();
      await going;
      expect([env.talk.text(NEW_CHAT), env.apart('b'), work.draft]).toEqual(['', 'and this', null]);
      expect(env.talk.snapshot().note).toMatchObject({ kind: 'sent' });
      await env.settle();
      expect(env.apart('b')).toBe('and this');
    });

    it('gives it back after the message when that one did not arrive, with the reason', async () => {
      const { env, wire, going, work } = await sending();
      await env.closes('b');
      work.dictate('and this');
      await wire.refused();
      await going;
      expect([env.talk.text(NEW_CHAT), env.apart('b'), work.draft]).toEqual(['', 'for b\n\nand this', null]);
      expect(env.talk.snapshot().note).toMatchObject({ kind: 'refused', text: expect.stringContaining('gone') });
    });

    it('says that a photo that came meanwhile was not kept', async () => {
      const { env, wire, going, work } = await sending();
      await env.closes('b');
      await work.attach(async () => ({ images: [PHOTO], files: [], errors: [] }));
      await wire.taken();
      await going;
      expect(work.draft).toBeNull();
      expect(env.talk.why(NEW_CHAT)).toBe(`${CLOSED} Its images and files weren’t kept.`);
    });

    it('was the one shown when it closed: the same', async () => {
      const env = await left();
      const b = env.talk.snapshot().chosen!;
      const wire = env.holds('request');
      const going = env.talk.send(b);
      await env.settle();
      await env.closes('b');
      env.talk.chat(b.draft).dictate('and this');
      await wire.taken();
      await going;
      expect([env.talk.text(NEW_CHAT), env.apart('b'), env.talk.chat(b.draft).draft]).toEqual(['', 'and this', null]);
    });

    it('stays its own while the session is there', async () => {
      const { env, wire, going, work } = await sending();
      work.dictate('and this');
      await wire.taken();
      await going;
      expect([env.talk.text(NEW_CHAT), work.draft?.text]).toEqual(['', 'and this']);
      await env.closes('b');
      expect([env.talk.text(NEW_CHAT), env.apart('b'), work.draft]).toEqual(['', 'and this', null]);
    });
  });

  it.each([
    ['starts', 'goOn', ''],
    ['does not start', 'refused', 'Plan'],
  ] as const)('is kept apart while a new session’s message is on its way, and after that one %s', async (_, ends, text) => {
    const env = await left();
    env.talk.close();
    env.write('Plan');
    const wire = env.holds('open');
    const going = env.talk.send(PLACE);
    await env.settle();
    await env.closes('b');
    expect(env.talk.text(NEW_CHAT)).toBe('Plan');
    await wire[ends]();
    await going;
    expect(env.shows()).toEqual({ ...NOBODY, draft: text });
    expect(env.apart('b')).toBe('for b');
    expect(env.wire().filter((line) => line.includes('for b'))).toEqual([]);
  });

  it('with a photo still being read says that it was not kept, and the photo comes nowhere', async () => {
    const env = await left();
    const work = env.talk.chat(env.talk.snapshot().chosen!.draft);
    const photo = reading();
    const attached = work.attach(photo.read);
    env.talk.close();
    await env.closes('b');
    expect([env.talk.text(NEW_CHAT), env.apart('b')]).toEqual(['', 'for b']);
    expect(env.talk.snapshot().note?.text).toBe(`${CLOSED} Its images and files weren’t kept.`);
    photo.done();
    await attached;
    expect([work.draft, work.attaching, env.talk.images(NEW_CHAT)]).toEqual([null, false, []]);
  });

  it('with only a photo still being read says so too', async () => {
    const env = await left();
    env.write('');
    const work = env.talk.chat(env.talk.snapshot().chosen!.draft);
    const photo = reading();
    const attached = work.attach(photo.read);
    env.talk.close();
    await env.closes('b');
    expect(env.talk.snapshot().note?.text).toBe(`${CLOSED} Its images and files weren’t kept.`);
    photo.done();
    await attached;
    expect(work.draft).toBeNull();
  });

  it('is in its own field again when the session is listed again', async () => {
    const env = await left();
    const entry = env.relay.host.sessions.find(({ id }) => id === 'b')!;
    env.talk.close();
    await env.closes('b');
    expect(env.apart('b')).toBe('for b');
    env.relay.host.setSessions([...env.relay.host.sessions, entry]);
    await env.settle();
    expect(env.shows()).toEqual(NOBODY);
    expect(env.apart('b')).toBe('');
    env.talk.open(env.session('b'));
    expect(env.shows()).toEqual(ON_B);
    env.talk.close();
    await env.closes('b');
    expect(env.apart('b')).toBe('for b');
  });

  it.each([null, 'a'])('only a photo on its way that did not arrive is said once, with nothing to offer (chosen: %s)', async (chosen) => {
    const env = await left();
    env.write('');
    const b = env.talk.snapshot().chosen!;
    await env.talk.chat(b.draft).attach(async () => ({ images: [PHOTO], files: [], errors: [] }));
    const wire = env.holds('request');
    const going = env.talk.send(b);
    await env.settle();
    env.talk.close();
    if (chosen) env.talk.choose(env.session(chosen));
    await env.closes('b');
    await wire.refused();
    await going;
    expect(env.talk.chats.firstClosed()).toBeNull();
    expect(env.talk.snapshot().note?.text).toMatch(/gone.* Its images and files weren’t kept\.$/);
    if (chosen) expect(env.talk.why(NEW_CHAT)).toBe('');
  });
});

describe('what a touch does', () => {
  it('a card on a wide window goes to its panel, and leaves it when it is the one shown', async () => {
    const env = await dockOnA({ wide: true });
    env.talk.open(env.session('b'));
    expect(env.shows()).toEqual({ ...ON_B, sheet: false });
    env.talk.open(env.session('b'), HELPER);
    expect(env.shows()).toMatchObject({ names: 'Worker 1 of b' });
    env.write('Skip it');
    expect(await env.send()).toEqual(['b: About your subagent worker (Task 1): Skip it']);
    env.talk.open(env.session('b'), HELPER);
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
  });

  it('a session or a subagent pressed in a sheet is shown in it, or in one of its own if it closed meanwhile', async () => {
    const env = await sheetOnB();
    env.talk.open(env.session('b'), HELPER, true);
    expect(env.shows()).toMatchObject({ sheet: true, names: 'Worker 1 of b' });
    expect(env.named(env.fields().dock)).toBe('a');
    env.talk.close();
    env.talk.open(env.session('b'), undefined, true);
    expect(env.shows()).toEqual(ON_B);
    expect(env.named(env.fields().dock)).toBe('a');
  });

  it('closing with no sheet leaves the field with who it has', async () => {
    const env = await dockOnA();
    env.talk.close();
    expect(env.shows()).toEqual(ON_A);
  });

  it('the one already shown stays as it is, with what was said', async () => {
    const env = await dockOnA({ wide: true });
    env.talk.say({ kind: 'info', text: 'x' });
    env.talk.choose(env.session('a'));
    expect(env.shows()).toEqual(ON_A);
    expect(env.talk.snapshot().note?.text).toBe('x');
  });

  it('a recipient picked on the phone gets the field, picked again leaves it, and opens when it asks', async () => {
    const env = await setup({ asks: ['b'] });
    env.talk.pick(env.session('a'));
    env.write('for a');
    expect(env.shows()).toEqual(ON_A);
    env.talk.pick(env.session('b'));
    expect(env.shows()).toEqual({ sheet: true, names: 'b', draft: '' });
    expect(env.named(env.fields().dock)).toBe('a');
    env.write('Rosa');
    expect(await env.answer()).toEqual(['b = Rosa']);
    await env.settle();
    expect(env.shows()).toEqual(ON_A);
    env.talk.pick(env.session('a'));
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
  });

  it('a recipient picked with the sheet hidden by a machine with no list closes it', async () => {
    const env = await sheetOnB();
    const c = env.session('c');
    env.list(false);
    env.talk.pick(c);
    env.list(true);
    expect(env.shows()).toEqual({ sheet: false, names: 'c', draft: 'for c' });
    expect(await env.send()).toEqual(['c: for c']);
  });

  it.each([
    ['phone', 'a'],
    ['wide', 'new'],
  ] as const)('Later leaves who is shown and can be undone (%s)', async (as, names) => {
    const env = await dockOnA({ asks: ['b'], wide: as === 'wide' });
    const b = env.session('b');
    env.talk.open(b);
    env.talk.later(b);
    expect(env.shows()).toMatchObject({ sheet: false, names });
    expect(env.talk.snapshot().note).toMatchObject({ kind: 'info', undo: 'm1/b' });
  });
});

describe('what was drawn is no longer who is chosen', () => {
  const asked = (env: Env) => {
    const drawn = askedOf(env.talk.snapshot(), env.sessions());
    if (!drawn || drawn === 'unopened') throw new Error('nothing is asked');
    return { ...drawn, asking: env.asking() };
  };
  const answering = async () => {
    const env = await setup({ asks: ['b', 'c'] });
    env.talk.open(env.session('b'));
    env.write('for b');
    const drawn = asked(env);
    env.talk.open(env.session('c'), undefined, true);
    env.write('for c');
    return { env, drawn };
  };

  it('an option goes to nobody, and it says so', async () => {
    const { env, drawn } = await answering();
    await env.talk.answer(drawn, { value: 'Rosa' });
    expect(env.relay.sent('answer')).toEqual([]);
    expect(env.talk.snapshot().note).toMatchObject({ kind: 'refused', text: 'That question is gone or changed. Nothing was sent.' });
    expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'for c' });
  });

  it('an answer in words goes to nobody, and both texts stay', async () => {
    const { env, drawn } = await answering();
    await env.talk.answerWith(drawn);
    expect(env.relay.sent('answer')).toEqual([]);
    expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'for c' });
    expect(env.talk.text(drawn.to.draft)).toBe('for b');
  });

  it('an answer in words says so too', async () => {
    const { env, drawn } = await answering();
    await env.talk.answerWith(drawn);
    expect(env.talk.snapshot().note).toEqual({ kind: 'refused', text: 'That question is gone or changed. Nothing was sent.' });
  });

  it('the same question id in another session is not taken for it', async () => {
    const { env, drawn } = await answering();
    expect(drawn.question.id).toBe(env.talk.snapshot().reading?.id);
    await env.talk.answerWith(asked(env));
    expect(env.relay.sent('answer').map((m) => [m.session, m.value])).toEqual([['c', 'for c']]);
    expect(env.talk.text(drawn.to.draft)).toBe('for b');
  });

  it('a message goes to nobody, from a session’s field or a new one’s', async () => {
    const env = await dockOnA();
    const drawn = env.fields().dock!;
    env.talk.open(env.session('b'));
    await env.talk.send(drawn);
    await env.talk.send(PLACE);
    env.talk.close();
    env.talk.pick(PLACE);
    env.write('Start');
    await env.talk.send(drawn);
    expect([env.relay.sent('open'), env.relay.sent('request')]).toEqual([[], []]);
    expect([env.talk.text(drawn.draft), env.talk.text(NEW_CHAT)]).toEqual(['for a', 'Start']);
  });
});

describe('the standing of the question on screen', () => {
  const Q1 = askKey('m1/b', 'q1');
  const opened = async (as: 'phone' | 'wide' = 'phone') => {
    const env = await setup({ asks: ['b'], wide: as === 'wide' });
    env.talk.open(env.session('b'));
    return env;
  };
  const stands = (env: Env, over: Partial<ReturnType<Env['talk']['snapshot']>> = {}, whole: SessionQuestion | null = null) => {
    const drawn = askedOf({ ...env.talk.snapshot(), ...over }, env.sessions(), whole);
    return drawn && drawn !== 'unopened' ? [drawn.to.sessionId, drawn.standing, drawn.inWords] : drawn;
  };

  it.each(['phone', 'wide'] as const)('is current, and the field that shows it answers it (%s)', async (as) => {
    expect(stands(await opened(as))).toEqual(['b', 'current', true]);
  });

  it('is not answered by the field at the bottom', async () => {
    const env = await setup({ asks: ['b'] });
    env.talk.choose(env.session('b'));
    expect(stands(env)).toEqual(['b', 'current', false]);
  });

  it('is going while its answer is on its way, and answered after', async () => {
    const env = await opened();
    env.write('Rosa');
    expect(stands(env, { replying: [Q1] })).toEqual(['b', 'going', true]);
    await env.answer();
    expect(stands(env)).toEqual(['b', 'answered', false]);
  });

  it('is next when more is known to come, or the whole one is already another', async () => {
    const env = await opened();
    const { reading } = env.talk.snapshot();
    expect(stands(env, { answered: { more: true, behind: [] } })).toEqual(['b', 'next', false]);
    expect(stands(env, {}, { ...reading!, id: 'q2' })).toEqual(['b', 'next', false]);
  });

  it('is passing while one’s own words wait', async () => {
    expect(stands(await opened(), { passing: ['m1/b'] })).toEqual(['b', 'passing', false]);
  });

  it('is changed or gone when the session no longer asks it', async () => {
    const env = await opened();
    env.write('Rosa');
    env.relay.host.conversation('b').ask({ ...NAME, id: 'q2' });
    env.relay.host.conversation('b').settleAsk();
    await env.settle();
    expect(stands(env)).toEqual(['b', 'changed', true]);
    env.relay.host.conversation('b').settleAsk();
    await env.settle();
    expect(stands(env)).toEqual(['b', 'gone', true]);
  });

  it('is away with its machine', async () => {
    const env = await opened();
    env.list(false);
    expect(stands(env)).toEqual(['b', 'away', false]);
  });

  it('is unopened when one came over what is being written, and nothing for one already answered', async () => {
    const env = await setup();
    env.talk.open(env.session('b'));
    env.write('Do this');
    env.relay.host.conversation('b').ask(NAME);
    await env.settle();
    expect(stands(env)).toBe('unopened');
    expect(stands(env, { done: [Q1] })).toBeNull();
    expect(stands(env, { chosen: null })).toBeNull();
  });
});

import { ChatWorks, NEW_CHAT } from '../../conversation/chatWork';
import type { PickedImage } from '../../conversation/ui/images';
import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { RelayClient } from '../../relay/client';
import type { FakeAsk } from '../../relay/fakeConversation';
import type { SessionSubagent } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, flush } from '../../testing/relayHarness';
import { centerSessions, forYou, type Place } from '../rules';
import { fieldsOf, laidOut, Talk, type Recipient } from '../talk';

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
    talk.advance(sessions(), asking(), hosts);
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
  const send = async () => {
    const before = wire();
    const to = front();
    const { reading } = talk.snapshot();
    if (reading && (fields().over || talk.snapshot().screen?.wide)) await talk.answerWith(reading, hosts, asking());
    else await talk.send(to ?? PLACE, hosts);
    return wire().filter((line) => !before.includes(line));
  };
  const shows = () => ({ sheet: fields().over !== null, names: named(front()), draft: talk.text(front()?.draft ?? NEW_CHAT) });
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
      talk.choose(session(of), hosts);
      write(`for ${of}`);
    }
  };
  return { talk, hosts, relay, session, sessions, fields, named, write, send, shows, settle, closes, list, moves, draws, drawnAgain, draftsOf, machines, asking };
}

type Env = Awaited<ReturnType<typeof setup>>;

async function dockOnA(options?: Parameters<typeof setup>[0]): Promise<Env> {
  const env = await setup(options);
  env.draftsOf('a', 'b', 'c');
  env.talk.choose(env.session('a'), env.hosts);
  return env;
}

async function sheetOnB(options?: Parameters<typeof setup>[0]): Promise<Env> {
  const env = await dockOnA(options);
  env.talk.open(env.session('b'), env.hosts);
  return env;
}

const ON_A = { sheet: false, names: 'a', draft: 'for a' };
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
    env.talk.open(env.session('b'), env.hosts, HELPER);
    env.write('Skip it');
    expect(env.shows()).toEqual({ sheet: true, names: 'Worker 1 of b', draft: 'Skip it' });
    expect(await env.send()).toEqual(['b: About your subagent worker (Task 1): Skip it']);
  });

  it('move inside the sheet to another one, and closing still gives back the first', async () => {
    const env = await sheetOnB();
    env.talk.choose(env.session('c'), env.hosts);
    expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'for c' });
    env.talk.choose(null, env.hosts);
    expect(env.shows()).toEqual(ON_A);
  });

  it('go back as the sheet closes', async () => {
    const env = await sheetOnB();
    env.talk.choose(null, env.hosts);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('go back to a new session when that is what the field had', async () => {
    const env = await setup();
    env.write('A new thing');
    env.talk.open(env.session('b'), env.hosts);
    env.talk.choose(null, env.hosts);
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'A new thing' });
    expect(await env.send()).toEqual(['new', 'fake-1: A new thing']);
  });

  it('go back to a subagent', async () => {
    const env = await setup();
    env.talk.choose(env.session('a'), env.hosts, HELPER);
    env.write('Skip it');
    env.talk.open(env.session('b'), env.hosts);
    env.talk.choose(null, env.hosts);
    expect(env.shows()).toEqual({ sheet: false, names: 'Worker 1 of a', draft: 'Skip it' });
    expect(await env.send()).toEqual(['a: About your subagent worker (Task 1): Skip it']);
  });

  it('stay when what was opened has no machine', async () => {
    const env = await dockOnA();
    env.talk.open({ ...env.session('b'), machineId: 'm9' }, env.hosts);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('are the place’s once one is chosen, with no sheet left', async () => {
    const env = await sheetOnB();
    env.talk.setPlace(PLACE);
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
    env.talk.choose(null, env.hosts);
    expect(env.talk.snapshot().note).toMatchObject({ kind: 'sent', text: 'Sent to “Session b”' });
    env.talk.open(env.session('c'), env.hosts);
    env.talk.say({ kind: 'refused', text: 'No' });
    env.talk.choose(null, env.hosts);
    expect(env.talk.snapshot().note).toBeNull();
    expect(env.shows()).toEqual(ON_A);
  });
});

describe('an answer', () => {
  const answering = async (asks: string[], options: { wide?: boolean } = {}) => {
    const env = await setup({ asks, ...options });
    env.talk.choose(env.session('a'), env.hosts);
    env.write('for a');
    env.talk[options.wide ? 'choose' : 'open'](env.session(asks[0]), env.hosts);
    return env;
  };

  it('goes to the one in the sheet, which goes on to the next, and closes on who the field had', async () => {
    const env = await answering(['b', 'c']);
    env.write('Rosa');
    expect(env.shows()).toEqual({ sheet: true, names: 'b', draft: 'Rosa' });
    expect(await env.send()).toEqual(['b = Rosa']);
    await env.settle();
    env.write('Lila');
    expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'Lila' });
    expect(await env.send()).toEqual(['c = Lila']);
    await env.settle();
    expect(env.talk.snapshot().note).toMatchObject({ kind: 'sent', text: 'Sent to “Session c”: Lila' });
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('leaves the panel of a wide window with a new session once none is left', async () => {
    const env = await answering(['b'], { wide: true });
    env.write('Rosa');
    expect(await env.send()).toEqual(['b = Rosa']);
    await env.settle();
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
  });

  it('is what the field that comes back would give when it asks too, once its panel is shown', async () => {
    const env = await setup({ asks: ['a'] });
    env.talk.choose(env.session('a'), env.hosts);
    env.talk.open(env.session('b'), env.hosts);
    env.talk.choose(null, env.hosts);
    env.write('Rosa');
    env.draws('wide');
    expect(env.shows()).toEqual({ sheet: false, names: 'a', draft: 'Rosa' });
    expect(await env.send()).toEqual(['a = Rosa']);
  });
});

describe('when a session is closed', () => {
  const says = (env: Env) => env.talk.snapshot().note?.text;

  it('the one in the sheet: the field has who it had, and says so', async () => {
    const env = await sheetOnB();
    await env.closes('b');
    expect(env.shows()).toEqual(ON_A);
    expect(says(env)).toMatch(/^This session closed/);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('the one under the sheet: the sheet stays, and closing it leaves what was written in a new session', async () => {
    const env = await sheetOnB();
    await env.closes('a');
    expect(env.shows()).toEqual(ON_B);
    env.talk.choose(null, env.hosts);
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'for a' });
    expect(says(env)).toMatch(/^This session closed/);
    expect(await env.send()).toEqual(['new', 'fake-1: for a']);
  });

  it('the one in the sheet, opened over itself: nobody names it any more', async () => {
    const env = await dockOnA();
    env.talk.open(env.session('a'), env.hosts);
    await env.closes('a');
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'for a' });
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
    env.talk.choose(null, env.hosts);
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
    env.talk.choose(null, env.hosts);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('made narrow puts the one chosen while it was wide in a sheet over a new session', async () => {
    const env = await setup({ wide: true });
    env.write('A new thing');
    env.talk.choose(env.session('b'), env.hosts);
    env.draws('phone');
    expect(env.shows()).toEqual({ sheet: true, names: 'b', draft: '' });
    env.talk.choose(null, env.hosts);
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
      env.talk.choose(env.session('c'), env.hosts);
      env.draws('phone');
      expect(env.shows()).toEqual({ sheet: true, names: 'c', draft: 'for c' });
      env.talk.choose(null, env.hosts);
      expect(env.shows()).toEqual(ON_A);
    });

    it('for when the panel is left: the field has it again, and then nobody', async () => {
      const env = await widened();
      env.talk.choose(null, env.hosts);
      expect(env.shows()).toEqual(ON_A);
      expect(await env.send()).toEqual(['a: for a']);
      env.talk.choose(null, env.hosts);
      expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: '' });
    });

    it('for when the session of the panel closes', async () => {
      const env = await widened();
      await env.closes('b');
      expect(env.shows()).toEqual(ON_A);
    });

    it('for when its question was the last one', async () => {
      const env = await widened({ asks: ['b'] });
      expect(await env.send()).toEqual(['b = for b']);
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
      env.talk.choose(null, env.hosts);
      expect(env.shows()).toEqual(ON_A);
    });

    it('until a place is chosen for the field', async () => {
      const env = await widened();
      env.talk.setPlace(PLACE);
      env.talk.choose(env.session('c'), env.hosts);
      env.talk.choose(null, env.hosts);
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
    env.talk.open(env.session('b'), env.hosts);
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
    env.talk.choose(null, env.hosts);
    expect(env.shows()).toEqual(ON_A);
    expect(await env.send()).toEqual(['a: for a']);
  });

  it('has no sheet once it was closed', async () => {
    const env = await sheetOnB();
    env.talk.choose(null, env.hosts);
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
    env.talk.open(env.session('b'), env.hosts);
    expect(env.shows()).toEqual(ON_B);
  });

  it('gives back what was written for a new session', async () => {
    const env = await setup();
    env.write('A new thing');
    env.talk.open(env.session('b'), env.hosts);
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
    expect(env.shows()).toEqual({ sheet: false, names: 'new', draft: 'for a' });
    expect(env.talk.snapshot().note?.text).toMatch(/^This session closed/);
  });

  it('with no sheet changes nothing', async () => {
    const env = await dockOnA();
    env.talk.follow(env.machines(), false);
    env.talk.follow(env.machines(), true);
    expect(env.shows()).toEqual(ON_A);
  });
});

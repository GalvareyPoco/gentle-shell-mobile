import type { FleetSnapshot, MachineView } from '../../machines/fleet';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { SessionEntry } from '../../relay/protocol';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import type { GentleLiveActivityModule, LiveAttributes, LiveContent, LiveRecord } from '../../../modules/gentle-live-activity';
import type { TapTarget } from '../../notifications/notifier';
import type { OpenAsk } from '../../notifications/live/model';
import { FINAL_MS, LiveActivities, MAX_LIVE, STALE_AFTER_SECONDS, liveLink } from '../driver';

type Call =
  | { op: 'start'; attributes: LiveAttributes; content: LiveContent; stale: number }
  | { op: 'update'; id: string; content: LiveContent; stale: number }
  | { op: 'end'; id: string; content: LiveContent | null; dismiss: number }
  | { op: 'list' }
  | { op: 'endStale'; keep: string[] };

class FakeNative implements GentleLiveActivityModule {
  readonly calls: Call[] = [];
  records: LiveRecord[] = [];
  refuse = false;
  private next = 1;
  isSupported() {
    return true;
  }
  async start(attributes: LiveAttributes, content: LiveContent, stale: number) {
    this.calls.push({ op: 'start', attributes, content, stale });
    if (this.refuse) throw new Error('Live Activities are turned off');
    return `act-${this.next++}`;
  }
  async update(id: string, content: LiveContent, stale: number) {
    this.calls.push({ op: 'update', id, content, stale });
  }
  async end(id: string, content: LiveContent | null, dismiss: number) {
    this.calls.push({ op: 'end', id, content, dismiss });
  }
  async list() {
    this.calls.push({ op: 'list' });
    return this.records;
  }
  async endStale(keep: string[]) {
    this.calls.push({ op: 'endStale', keep: [...keep].sort() });
    return 0;
  }
  ops(): string[] {
    return this.calls.map((c) => (c.op === 'start' ? `start ${c.attributes.key} ${c.content.state}` : c.op === 'update' ? `update ${c.id} ${c.content.state}` : c.op === 'end' ? `end ${c.id} ${c.content?.state ?? '-'} ${c.dismiss}` : c.op === 'endStale' ? `endStale [${c.keep.join(',')}]` : c.op));
  }
}

function view(id: string, name: string, sessions: SessionEntry[], state: MachineView['state'] = 'connected', listed = state === 'connected'): MachineView {
  return { machine: { id, name, host: `${id}.ts.net`, port: 47471 }, state, sessions, listed, reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [] };
}

function setup(first: SessionEntry[] = [{ id: 'a', title: 'Fix login', state: 'idle' }]) {
  let now = 1_000_000;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let timerId = 0;
  let snapshot: FleetSnapshot = { machines: [view('m1', 'mac', first)] };
  const listeners = new Set<() => void>();
  const fleet = {
    snapshot: () => snapshot,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  // The live module's open questions (`notifications/live/asks.ts`), as the question dialog sets them.
  let asks = new Map<string, OpenAsk>();
  const askListeners = new Set<() => void>();
  const foregroundListeners = new Set<() => void>();
  const linkListeners = new Set<(url: string) => void>();
  let initialUrl: string | null = null;
  const taps: TapTarget[] = [];
  const native = new FakeNative();
  const driver = new LiveActivities({
    native,
    fleet,
    asks: {
      snapshot: () => asks,
      subscribe: (l: () => void) => {
        askListeners.add(l);
        return () => askListeners.delete(l);
      },
    },
    now: () => now,
    timers: {
      setTimeout: (fn, ms) => {
        const id = ++timerId;
        timers.push({ at: now + ms, fn, id });
        return id;
      },
      clearTimeout: (id) => {
        timers = timers.filter((t) => t.id !== id);
      },
    },
    foreground: (l) => {
      foregroundListeners.add(l);
      return () => foregroundListeners.delete(l);
    },
    links: {
      initial: async () => initialUrl,
      subscribe: (l) => {
        linkListeners.add(l);
        return () => linkListeners.delete(l);
      },
    },
    onTap: (target) => taps.push(target),
    tint: () => '#f095c8',
  });
  const set = (sessions: SessionEntry[], state: MachineView['state'] = 'connected', listed = state === 'connected') => {
    snapshot = { machines: [view('m1', 'mac', sessions, state, listed)] };
    for (const l of [...listeners]) l();
  };
  const ask = (key: string, open: OpenAsk | null) => {
    asks = new Map(asks);
    if (open) asks.set(key, open);
    else asks.delete(key);
    for (const l of [...askListeners]) l();
  };
  return {
    native,
    driver,
    taps,
    set,
    ask,
    setInitialUrl: (url: string) => (initialUrl = url),
    tick: (ms: number) => {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.fn();
    },
    foreground: () => {
      for (const l of [...foregroundListeners]) l();
    },
    openLink: (url: string) => {
      for (const l of [...linkListeners]) l(url);
    },
    listening: () => listeners.size,
    listeningAsks: () => askListeners.size,
  };
}

const working = (title = 'Fix login'): SessionEntry[] => [{ id: 'a', title, state: 'working' }];

afterEach(() => resetLanguageForTest());

describe('LiveActivities', () => {
  it('starts a card when a turn starts, with the session, its machine, its link and the accent', async () => {
    const s = setup();
    await s.driver.start();
    await s.driver.settled();
    expect(s.native.ops()).toEqual(['list', 'endStale []']);

    s.set(working());
    await s.driver.settled();
    const start = s.native.calls.find((c) => c.op === 'start');
    expect(start).toEqual({
      op: 'start',
      attributes: {
        machine: 'mac',
        sessionTitle: 'Fix login',
        key: 'm1/a',
        url: 'gentlemobile://push?via=m1&machine=this&session=a&title=Fix%20login',
        tint: '#f095c8',
        labels: expect.objectContaining({ working: 'Working', needsApproval: 'Needs approval', tasks: '{done}/{total} tasks' }),
      },
      content: { state: 'working', detail: 'The agent is working', done: 0, total: 0, updatedAt: 1_000_000 },
      stale: STALE_AFTER_SECONDS,
    });
  });

  it('starts a card for a session already working when first seen, never for an idle one', async () => {
    const s = setup([
      { id: 'a', title: 'Fix login', state: 'working' },
      { id: 'b', title: 'Docs', state: 'idle' },
    ]);
    await s.driver.start();
    await s.driver.settled();
    expect(s.native.ops()).toEqual(['list', 'endStale []', 'start m1/a working']);
  });

  it('updates the card as the session needs an answer or an approval, and with the plan’s progress', async () => {
    const s = setup(working());
    await s.driver.start();
    s.set([{ id: 'a', title: 'Fix login', state: 'waiting' }]);
    await s.driver.settled();
    s.ask('m1/a', { questionId: 'q1', kind: 'confirm' });
    await s.driver.settled();
    s.driver.reportTasks('m1/a', { done: 2, total: 5 });
    await s.driver.settled();
    const updates = s.native.calls.filter((c): c is Extract<Call, { op: 'update' }> => c.op === 'update');
    expect(updates.map((u) => [u.id, u.content.state, u.content.detail, u.content.done, u.content.total])).toEqual([
      ['act-1', 'needsInput', 'Open the session to answer', 0, 0],
      ['act-1', 'needsApproval', 'Open the session to approve or deny', 0, 0],
      ['act-1', 'needsApproval', 'Open the session to approve or deny', 2, 5],
    ]);
    expect(updates.every((u) => u.stale === STALE_AFTER_SECONDS)).toBe(true);
  });

  it('does not update a card when nothing it shows changed', async () => {
    const s = setup(working());
    await s.driver.start();
    s.set(working());
    s.driver.reportTasks('m1/a', null);
    s.ask('m1/a', null);
    await s.driver.settled();
    expect(s.native.ops()).toEqual(['list', 'endStale []', 'start m1/a working']);
  });

  // The iOS card reads the live module's question kinds, as Android's actions do (approve/deny, reply, answer).
  it('a shown question makes a working session need you, an approval for a confirm and an answer otherwise', async () => {
    const s = setup(working());
    await s.driver.start();
    s.ask('m1/a', { questionId: 'q1', kind: 'confirm' });
    await s.driver.settled();
    s.ask('m1/a', { questionId: 'q2', kind: 'text' });
    await s.driver.settled();
    s.ask('m1/a', { questionId: 'q3', kind: 'choice' });
    await s.driver.settled();
    s.ask('m1/a', { questionId: 'q4', kind: 'confirm' });
    await s.driver.settled();
    const updates = s.native.calls.filter((c): c is Extract<Call, { op: 'update' }> => c.op === 'update');
    expect(updates.map((u) => [u.content.state, u.content.detail])).toEqual([
      ['needsApproval', 'Open the session to approve or deny'],
      ['needsInput', 'Open the session to answer'],
      ['needsApproval', 'Open the session to approve or deny'],
    ]);
  });

  it('the question closed while the session works again: the card says working', async () => {
    const s = setup(working());
    await s.driver.start();
    s.ask('m1/a', { questionId: 'q1', kind: 'confirm' });
    await s.driver.settled();
    s.ask('m1/a', null);
    await s.driver.settled();
    expect(s.native.ops()).toEqual(['list', 'endStale []', 'start m1/a working', 'update act-1 needsApproval', 'update act-1 working']);
  });

  it('ends the card on done with the final state shown for 15 minutes', async () => {
    const s = setup(working());
    await s.driver.start();
    s.driver.reportTasks('m1/a', { done: 5, total: 5 });
    s.set([{ id: 'a', title: 'Fix login', state: 'idle' }]);
    await s.driver.settled();
    const end = s.native.calls.at(-1);
    expect(end).toEqual({ op: 'end', id: 'act-1', content: { state: 'done', detail: 'The agent finished', done: 5, total: 5, updatedAt: 1_000_000 }, dismiss: FINAL_MS / 1000 });
    expect(FINAL_MS).toBe(15 * 60 * 1000);
  });

  it('ends the card on failure with the final state shown for 15 minutes', async () => {
    const s = setup(working());
    await s.driver.start();
    s.set([{ id: 'a', title: 'Fix login', state: 'error', error: 'boom' }]);
    await s.driver.settled();
    expect(s.native.ops().at(-1)).toBe('end act-1 failed 900');
    const end = s.native.calls.at(-1) as Extract<Call, { op: 'end' }>;
    // Nothing of the conversation (the error's text) on the Lock Screen.
    expect(end.content?.detail).toBe('The agent stopped with an error');
  });

  it('a new turn within 15 minutes replaces the finished card; after 15 minutes the finished card is left to iOS', async () => {
    const s = setup(working());
    await s.driver.start();
    s.set([{ id: 'a', title: 'Fix login', state: 'idle' }]);
    await s.driver.settled();
    s.tick(FINAL_MS - 1);
    s.set(working());
    await s.driver.settled();
    expect(s.native.ops().slice(-3)).toEqual(['end act-1 done 900', 'end act-1 - 0', 'start m1/a working']);

    s.set([{ id: 'a', title: 'Fix login', state: 'idle' }]);
    await s.driver.settled();
    s.tick(FINAL_MS);
    s.set(working());
    await s.driver.settled();
    expect(s.native.ops().slice(-2)).toEqual(['end act-2 done 900', 'start m1/a working']);
  });

  it('a finished session first seen idle or failed gets no card', async () => {
    const s = setup([{ id: 'a', title: 'Fix login', state: 'error' }]);
    await s.driver.start();
    s.set([{ id: 'a', title: 'Fix login', state: 'idle' }]);
    await s.driver.settled();
    expect(s.native.ops()).toEqual(['list', 'endStale []']);
  });

  it('on start, ends the cards an earlier run left, keeping a final state younger than 15 minutes', async () => {
    const s = setup();
    const final = (state: 'done' | 'working', ago: number): LiveContent => ({ state, detail: '', done: 0, total: 0, updatedAt: 1_000_000 - ago });
    s.native.records = [
      { id: 'old-working', key: 'm1/a', status: 'active', content: final('working', 60_000) },
      { id: 'recent-done', key: 'm1/b', status: 'ended', content: final('done', 5 * 60_000) },
      { id: 'old-done', key: 'm1/c', status: 'ended', content: final('done', 20 * 60_000) },
      { id: 'frozen', key: 'm1/d', status: 'stale', content: null },
    ];
    await s.driver.start();
    expect(s.native.ops()).toEqual(['list', 'endStale [recent-done]']);
  });

  it('when the app comes back, ends every card but the ones it holds', async () => {
    const s = setup(working());
    await s.driver.start();
    await s.driver.settled();
    s.native.records = [
      { id: 'act-1', key: 'm1/a', status: 'active', content: null },
      { id: 'ghost', key: 'm1/z', status: 'active', content: null },
    ];
    s.foreground();
    await s.driver.settled();
    expect(s.native.ops().slice(-2)).toEqual(['list', 'endStale [act-1]']);
  });

  it('leaves the card when its machine is out of reach; ends it at once when the session is gone', async () => {
    const s = setup(working());
    await s.driver.start();
    s.set(working(), 'connecting');
    await s.driver.settled();
    expect(s.native.ops().at(-1)).toBe('start m1/a working');
    s.set(working());
    s.set([]);
    await s.driver.settled();
    expect(s.native.ops().at(-1)).toBe('end act-1 - 0');
  });

  it('leaves the card while its machine is connected and has not sent its list yet', async () => {
    const s = setup(working());
    await s.driver.start();
    s.set([], 'connected', false);
    await s.driver.settled();
    expect(s.native.ops().at(-1)).toBe('start m1/a working');
  });

  it('keeps going when iOS refuses a card (Live Activities turned off)', async () => {
    const s = setup(working());
    s.native.refuse = true;
    await s.driver.start();
    s.set([{ id: 'a', title: 'Fix login', state: 'waiting' }]);
    s.set([{ id: 'a', title: 'Fix login', state: 'idle' }]);
    await s.driver.settled();
    expect(s.native.ops()).toEqual(['list', 'endStale []', 'start m1/a working']);
  });

  it(`many sessions at once are one combined card with at most ${MAX_LIVE} rows, the rest counted`, async () => {
    const many = Array.from({ length: MAX_LIVE + 2 }, (_, i) => ({ id: `s${i}`, title: `T${i}`, state: 'working' }));
    const s = setup(many);
    await s.driver.start();
    await s.driver.settled();
    const starts = s.native.calls.filter((c): c is Extract<Call, { op: 'start' }> => c.op === 'start');
    expect(starts).toHaveLength(1);
    expect(starts[0].content.lines).toHaveLength(MAX_LIVE);
    expect(starts[0].content.more).toBe(2);
  });

  it('the card’s words follow the app’s language when it starts', async () => {
    setLanguageForTest('es');
    const s = setup(working());
    await s.driver.start();
    await s.driver.settled();
    const start = s.native.calls.find((c) => c.op === 'start') as Extract<Call, { op: 'start' }>;
    expect(start.attributes.labels.working).toBe('Trabajando');
    expect(start.attributes.labels.spoken).toBe('{title}: {state}. En {machine}.');
    expect(start.content.detail).toBe('El agente está trabajando');
  });

  it('a tapped card opens its session, also when it opened the app; other links are left alone', async () => {
    const s = setup();
    s.setInitialUrl(liveLink('m1', 'a', 'Fix login'));
    await s.driver.start();
    await s.driver.settled();
    s.openLink('gentlemobile://add?address=x');
    s.openLink(liveLink('m9', 'a', 'Gone machine'));
    s.openLink(liveLink('m1', 'b', 'Docs'));
    expect(s.taps).toEqual([
      { machineId: 'm1', sessionId: 'a', title: 'Fix login' },
      { machineId: 'm1', sessionId: 'b', title: 'Docs' },
    ]);
  });

  it('opens a session from a live link too, as Android writes it, also when it opened the app', async () => {
    const s = setup();
    s.setInitialUrl('gentlemobile://live?machine=m1&session=a&title=Fix%20login');
    await s.driver.start();
    await s.driver.settled();
    s.openLink('gentlemobile://live?machine=m9&session=a');
    s.openLink('gentlemobile://live?machine=m1&session=b&title=Docs');
    expect(s.taps).toEqual([
      { machineId: 'm1', sessionId: 'a', title: 'Fix login' },
      { machineId: 'm1', sessionId: 'b', title: 'Docs' },
    ]);
  });

  it('stop lets go of the fleet and leaves the cards to iOS', async () => {
    const s = setup(working());
    await s.driver.start();
    expect(s.listening()).toBe(1);
    s.driver.stop();
    expect(s.listening()).toBe(0);
    s.set([]);
    await s.driver.settled();
    expect(s.native.ops()).toEqual(['list', 'endStale []', 'start m1/a working']);
  });

  it('stop lets go of the open questions too', async () => {
    const s = setup(working());
    await s.driver.start();
    expect(s.listeningAsks()).toBe(1);
    s.driver.stop();
    expect(s.listeningAsks()).toBe(0);
  });
});

// Several sessions at work are one combined card, as on Android.
describe('the combined card', () => {
  const two = (a: string, b: string): SessionEntry[] => [
    { id: 'a', title: 'Fix login', state: a },
    { id: 'b', title: 'Docs', state: b },
  ];

  it('a second session at work ends the first one`s card and starts one combined card', async () => {
    const s = setup(working());
    await s.driver.start();
    s.set(two('working', 'working'));
    await s.driver.settled();
    expect(s.native.ops().slice(-2)).toEqual(['end act-1 - 0', 'start summary working']);
    const start = s.native.calls.at(-1) as Extract<Call, { op: 'start' }>;
    expect(start.attributes).toMatchObject({ key: 'summary', machine: '', sessionTitle: '', url: 'gentlemobile://live' });
    expect(start.content).toEqual({
      state: 'working',
      detail: '2 agents · 2 working',
      done: 0,
      total: 0,
      updatedAt: 1_000_000,
      title: '2 agents · 2 working',
      lines: [
        { title: 'Fix login', machine: 'mac', project: 'mac', state: 'working' },
        { title: 'Docs', machine: 'mac', project: 'mac', state: 'working' },
      ],
      more: 0,
      url: '',
    });
  });

  it('the one needing you leads it, names it in the title, takes its tap; the plan is the most relevant one`s', async () => {
    const s = setup(two('working', 'working'));
    await s.driver.start();
    s.driver.reportTasks('m1/a', { done: 1, total: 8 });
    s.set(two('working', 'waiting'));
    s.ask('m1/b', { questionId: 'q1', kind: 'confirm' });
    await s.driver.settled();
    const update = s.native.calls.at(-1) as Extract<Call, { op: 'update' }>;
    expect(update.id).toBe('act-1');
    expect(update.content).toMatchObject({
      state: 'needsApproval',
      title: '2 agents · 1 needs you · 1 working',
      lines: [
        { title: 'Docs', machine: 'mac', project: 'mac', state: 'needsApproval' },
        { title: 'Fix login', machine: 'mac', project: 'mac', state: 'working' },
      ],
      done: 1,
      total: 8,
      url: liveLink('m1', 'b', 'Docs'),
    });
  });

  it('in Spanish too', async () => {
    setLanguageForTest('es');
    const s = setup(two('waiting', 'waiting'));
    await s.driver.start();
    await s.driver.settled();
    const start = s.native.calls.at(-1) as Extract<Call, { op: 'start' }>;
    expect(start.content.title).toBe('2 agentes · 2 te necesitan');
  });

  it('back to one session: the combined card ends at once and that session gets its own card again', async () => {
    const s = setup(two('working', 'working'));
    await s.driver.start();
    s.set(two('working', 'idle'));
    await s.driver.settled();
    expect(s.native.ops().slice(-3)).toEqual(['start summary working', 'end act-1 - 0', 'start m1/a working']);
    // One card at a time: nothing left of the combined one.
    s.set(two('working', 'idle'));
    await s.driver.settled();
    expect(s.native.ops().filter((op) => op.startsWith('start'))).toHaveLength(2);
  });

  it('the last ones finishing together end the combined card with their final state for 15 minutes', async () => {
    const s = setup(two('working', 'working'));
    await s.driver.start();
    s.set(two('idle', 'error'));
    await s.driver.settled();
    expect(s.native.ops().at(-1)).toBe(`end act-1 failed ${FINAL_MS / 1000}`);
  });

  it('a session gone while combined leaves the other on its own card; nothing duplicates on the way', async () => {
    const s = setup(two('working', 'working'));
    await s.driver.start();
    s.set([{ id: 'a', title: 'Fix login', state: 'working' }]);
    s.set(two('working', 'working'));
    await s.driver.settled();
    expect(s.native.ops().slice(2)).toEqual(['start summary working', 'end act-1 - 0', 'start m1/a working', 'end act-2 - 0', 'start summary working']);
  });

  // Each row names its project (the workspace, as the Android summary groups them), rows project by project.
  it('each row names its project, the rows grouped project by project, at most five, the rest counted', async () => {
    const at = (id: string, cwd: string, state = 'working'): SessionEntry => ({ id, title: `T-${id}`, state, cwd });
    const s = setup([at('a', '/home/me/shop'), at('b', '/home/me/blog'), at('c', '/home/me/shop', 'waiting'), at('d', '/home/me/blog'), at('e', '/home/me/shop'), at('f', '/home/me/blog'), { id: 'g', title: 'T-g', state: 'working' }]);
    await s.driver.start();
    await s.driver.settled();
    const start = s.native.calls.find((c): c is Extract<Call, { op: 'start' }> => c.op === 'start')!;
    expect(start.content.lines).toHaveLength(MAX_LIVE);
    expect(start.content.lines!.map((l) => [l.title, l.project, l.machine, l.state])).toEqual([
      ['T-c', 'shop', 'mac', 'needsInput'],
      ['T-a', 'shop', 'mac', 'working'],
      ['T-b', 'blog', 'mac', 'working'],
      ['T-d', 'blog', 'mac', 'working'],
      // No folder known: its machine is its project.
      ['T-g', 'mac', 'mac', 'working'],
    ]);
    expect(start.content.more).toBe(2);
  });

  it('the app coming back keeps the combined card', async () => {
    const s = setup(two('working', 'working'));
    await s.driver.start();
    await s.driver.settled();
    s.foreground();
    await s.driver.settled();
    expect(s.native.ops().at(-1)).toBe('endStale [act-1]');
  });
});

describe('liveLink', () => {
  it('is the link a pushed notification opens, for this machine', () => {
    expect(liveLink('m 1', 'a/b', 'Tú & yo')).toBe('gentlemobile://push?via=m%201&machine=this&session=a%2Fb&title=T%C3%BA%20%26%20yo');
  });
});


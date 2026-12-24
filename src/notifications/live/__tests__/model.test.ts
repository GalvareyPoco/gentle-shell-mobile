import type { MachineView } from '../../../machines/fleet';
import { NO_CAPABILITIES } from '../../../relay/capabilities';
import type { SessionEntry } from '../../../relay/protocol';
import { actionsOf, aliasesOf, endsAt, KEEP_MS, noticeOf, stepLive, type LiveEntry, type LiveMap } from '../model';

function view(id: string, sessions: SessionEntry[], extra: Partial<MachineView> = {}): MachineView {
  return { machine: { id, name: `${id}-name`, host: `${id}.tail1.ts.net`, port: 47471 }, state: 'connected', sessions, listed: true, reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [], ...extra };
}

const NONE = new Map<string, { done: number; total: number }>();

function run(steps: { state: string; at: number }[], progress = NONE): LiveMap[] {
  let live: LiveMap = new Map();
  const out: LiveMap[] = [];
  for (const { state, at } of steps) {
    live = stepLive(live, [view('m1', [{ id: 's1', title: 'Fix login', state }])], progress, at);
    out.push(live);
  }
  return out;
}

describe('stepLive', () => {
  it('a working session gets one ongoing entry keyed by machine and session', () => {
    const [live] = run([{ state: 'working', at: 1000 }]);
    expect([...live.keys()]).toEqual(['m1/s1']);
    expect(live.get('m1/s1')).toMatchObject({ machineId: 'm1', sessionId: 's1', title: 'Fix login', machineName: 'm1-name', state: 'working', since: 1000, progress: null, question: null });
  });

  it('an idle session first seen, or one first seen in error, says nothing', () => {
    expect(run([{ state: 'idle', at: 1 }])[0].size).toBe(0);
    expect(run([{ state: 'error', at: 1 }])[0].size).toBe(0);
  });

  it('a session first seen waiting is active: needs-you at once', () => {
    expect(run([{ state: 'waiting', at: 5 }])[0].get('m1/s1')?.state).toBe('needs');
  });

  it('working → waiting → working → idle stays one entry, ending done', () => {
    const steps = run([
      { state: 'working', at: 1 },
      { state: 'waiting', at: 2 },
      { state: 'working', at: 3 },
      { state: 'idle', at: 4 },
    ]);
    expect(steps.map((l) => [...l.values()].map((e) => `${e.key}:${e.state}@${e.since}`))).toEqual([['m1/s1:working@1'], ['m1/s1:needs@2'], ['m1/s1:working@3'], ['m1/s1:done@4']]);
  });

  it('keeps `since` while the state holds', () => {
    const steps = run([
      { state: 'working', at: 1 },
      { state: 'working', at: 9 },
    ]);
    expect(steps[1].get('m1/s1')?.since).toBe(1);
  });

  it('an error after work is failed; a later idle keeps it failed', () => {
    const steps = run([
      { state: 'working', at: 1 },
      { state: 'error', at: 2 },
      { state: 'idle', at: 3 },
    ]);
    expect(steps[1].get('m1/s1')).toMatchObject({ state: 'failed', since: 2 });
    expect(steps[2].get('m1/s1')).toMatchObject({ state: 'failed', since: 2 });
  });

  it('done is kept 15 minutes after finishing, then removed', () => {
    const steps = run([
      { state: 'working', at: 0 },
      { state: 'idle', at: 1000 },
      { state: 'idle', at: 1000 + KEEP_MS - 1 },
      { state: 'idle', at: 1000 + KEEP_MS },
    ]);
    expect(KEEP_MS).toBe(15 * 60 * 1000);
    expect(steps[2].get('m1/s1')?.state).toBe('done');
    expect(steps[3].size).toBe(0);
  });

  it('a done session that works again is ongoing again', () => {
    const steps = run([
      { state: 'working', at: 0 },
      { state: 'idle', at: 10 },
      { state: 'working', at: 20 },
    ]);
    expect(steps[2].get('m1/s1')).toMatchObject({ state: 'working', since: 20 });
  });

  it('a machine out of reach keeps its entries as they were; a removed machine or a closed session drops them', () => {
    const working = stepLive(new Map(), [view('m1', [{ id: 's1', title: 'A', state: 'working' }])], NONE, 1);
    const away = stepLive(working, [view('m1', [{ id: 's1', title: 'A', state: 'working' }], { state: 'unreachable' })], NONE, 2);
    expect(away.get('m1/s1')).toEqual({ ...working.get('m1/s1'), awaySince: 2 });
    expect(stepLive(working, [], NONE, 3).size).toBe(0);
    expect(stepLive(working, [view('m1', [])], NONE, 3).size).toBe(0);
  });

  it('an ongoing entry goes once its machine has been out of reach for 15 minutes, and returns from the machine`s real state', () => {
    const session = (state: string) => [{ id: 's1', title: 'A', state }];
    const working = stepLive(new Map(), [view('m1', session('working'))], NONE, 1);
    const away = (at: number, prev: LiveMap) => stepLive(prev, [view('m1', session('working'), { state: 'unreachable', listed: false })], NONE, at);
    const first = away(100, working);
    expect(endsAt(first.get('m1/s1')!)).toBe(100 + KEEP_MS);
    const late = away(100 + KEEP_MS - 1, first);
    expect(late.get('m1/s1')).toMatchObject({ state: 'working', since: 1 });
    const gone = away(100 + KEEP_MS, late);
    expect(gone.size).toBe(0);
    expect(stepLive(gone, [view('m1', session('waiting'))], NONE, 9_000_000).get('m1/s1')).toMatchObject({ state: 'needs', since: 9_000_000 });
    expect(stepLive(gone, [view('m1', session('idle'))], NONE, 9_000_000).size).toBe(0);
  });

  it('a machine back within the 15 minutes starts the count over', () => {
    const on = [view('m1', [{ id: 's1', title: 'A', state: 'working' }])];
    const off = [view('m1', [], { state: 'connecting', listed: false })];
    let live: LiveMap = stepLive(new Map(), on, NONE, 0);
    live = stepLive(live, off, NONE, 10);
    live = stepLive(live, on, NONE, 20);
    expect(endsAt(live.get('m1/s1')!)).toBeNull();
    live = stepLive(live, off, NONE, 30);
    expect(endsAt(live.get('m1/s1')!)).toBe(30 + KEEP_MS);
  });

  it('a connected machine that has not sent its list yet says nothing about its sessions', () => {
    const working = stepLive(new Map(), [view('m1', [{ id: 's1', title: 'A', state: 'working' }])], NONE, 1);
    expect(stepLive(working, [view('m1', [], { listed: false })], NONE, 2).get('m1/s1')?.state).toBe('working');
    expect(stepLive(new Map(), [view('m1', [{ id: 's1', title: 'A', state: 'waiting' }], { listed: false })], NONE, 2).size).toBe(0);
  });

  it('a done entry outlives its session closing until it expires', () => {
    const done = run([
      { state: 'working', at: 0 },
      { state: 'idle', at: 10 },
    ])[1];
    const closed = stepLive(done, [view('m1', [])], NONE, 20);
    expect(closed.get('m1/s1')?.state).toBe('done');
    expect(stepLive(closed, [view('m1', [])], NONE, 10 + KEEP_MS).size).toBe(0);
  });

  it('takes the plan progress of its tab, and keeps the last one once done', () => {
    const progress = new Map([['m1/s1', { done: 3, total: 9 }]]);
    let live = stepLive(new Map(), [view('m1', [{ id: 's1', title: 'A', state: 'working' }])], progress, 1);
    expect(live.get('m1/s1')?.progress).toEqual({ done: 3, total: 9 });
    live = stepLive(live, [view('m1', [{ id: 's1', title: 'A', state: 'idle' }])], NONE, 2);
    expect(live.get('m1/s1')?.progress).toEqual({ done: 3, total: 9 });
  });

  it('an empty plan is no progress', () => {
    const progress = new Map([['m1/s1', { done: 0, total: 0 }]]);
    expect(stepLive(new Map(), [view('m1', [{ id: 's1', title: 'A', state: 'working' }])], progress, 1).get('m1/s1')?.progress).toBeNull();
  });
});

function entry(part: Partial<LiveEntry>): LiveEntry {
  return { key: 'm1/s1', machineId: 'm1', sessionId: 's1', title: 'Fix login', machineName: 'mac', state: 'working', since: 0, progress: null, question: null, ask: null, ...part };
}

describe('noticeOf', () => {
  it('working: ongoing, chip "Working", the state and machine', () => {
    expect(noticeOf(entry({}), 50, [])).toEqual({
      key: 'm1/s1',
      machineId: 'm1',
      sessionId: 's1',
      aliases: [],
      title: 'Fix login',
      text: 'Working · mac',
      state: 'working',
      chip: 'Working',
      ongoing: true,
      at: 50,
      since: 0,
      keepMs: 0,
      done: -1,
      total: -1,
      question: '',
      ask: '',
      actions: ['open'],
      links: ['gentlemobile://live?machine=m1&session=s1&title=Fix%20login'],
      line: 'Working · Fix login',
      // No folder known: its machine is its project.
      project: 'm1',
      projectName: 'mac',
      machineName: 'mac',
    });
  });

  it('needs you: ongoing, chip "Review"', () => {
    expect(noticeOf(entry({ state: 'needs' }), 1, [])).toMatchObject({ chip: 'Review', text: 'Needs you · mac', ongoing: true });
  });

  it('done and failed: not ongoing, kept what is left of 15 minutes', () => {
    expect(noticeOf(entry({ state: 'done', since: 100 }), 100 + 60_000, [])).toMatchObject({ chip: 'Done', text: 'Finished · mac', ongoing: false, keepMs: KEEP_MS - 60_000 });
    expect(noticeOf(entry({ state: 'failed', since: 0 }), KEEP_MS + 5, [])).toMatchObject({ chip: 'Failed', text: 'Stopped with an error · mac', ongoing: false, keepMs: 0 });
  });

  it('with a plan: "3/9" in its text and the bar', () => {
    expect(noticeOf(entry({ progress: { done: 3, total: 9 } }), 1, [])).toMatchObject({ text: 'Working · mac · 3/9', done: 3, total: 9 });
  });
});

describe('actionsOf', () => {
  it('Open always; Approve and Deny only while it needs you with a yes/no question named', () => {
    expect(actionsOf('working', 'q1', 'confirm')).toEqual(['open']);
    expect(actionsOf('needs', 'q1', 'confirm')).toEqual(['open', 'approve', 'deny']);
    expect(actionsOf('done', 'q1', 'confirm')).toEqual(['open']);
    expect(actionsOf('failed', 'q1', 'confirm')).toEqual(['open']);
  });
});

describe('aliasesOf', () => {
  it('names a machine as the host`s push does: `this` for the subscribed one, its tailnet address, its fingerprint', () => {
    const m = { id: 'm1', name: 'mac', host: 'Mac.tail1.ts.net.', port: 47471, fingerprint: 'ab:cd' };
    expect(aliasesOf(m, 'm1')).toEqual(['this', 'tailscale://mac.tail1.ts.net:47471', 'ab:cd']);
    expect(aliasesOf(m, 'other')).toEqual(['tailscale://mac.tail1.ts.net:47471', 'ab:cd']);
    expect(aliasesOf({ ...m, fingerprint: undefined }, null)).toEqual(['tailscale://mac.tail1.ts.net:47471']);
  });
});

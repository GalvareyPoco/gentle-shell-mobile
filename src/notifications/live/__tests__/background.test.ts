import type { MachineView } from '../../../machines/fleet';
import type { SessionEntry, SessionQuestion } from '../../../relay/protocol';
import { FakeClock } from '../../../testing/fakeClock';
import { FakeLive } from '../../../testing/notifications/live/fakes';
import { fakeFleet, machineView } from '../../../testing/notifications/push/fakes';
import { flush } from '../../../testing/relayHarness';
import { LiveUpdates } from '../controller';
import { KEEP_MS, type LiveProgress, type OpenAsk } from '../model';

const m1 = (sessions: SessionEntry[], extra: Partial<MachineView> = {}) => machineView('m1', 'box.tail1.ts.net', { sessions, ...extra });
const s1 = (state: string, extra: Partial<SessionEntry> = {}): SessionEntry => ({ id: 's1', title: 'Fix login', state, ...extra });

function still<T>(value: ReadonlyMap<string, T>) {
  return { snapshot: () => value, subscribe: () => () => undefined };
}

async function setup(options: { native?: FakeLive; sessions?: SessionEntry[]; view?: Partial<MachineView>; briefs?: ReadonlyMap<string, LiveProgress>; asks?: ReadonlyMap<string, OpenAsk> } = {}) {
  const native = options.native ?? FakeLive.withBackground();
  const fleet = fakeFleet([m1(options.sessions ?? [s1('working')], options.view)]);
  const clock = new FakeClock();
  clock.advance(1_000);
  let front = true;
  const watchers = new Set<(front: boolean) => void>();
  const wakers: (((ms: number) => void) | null)[] = [];
  const woken = jest.fn();
  const live = new LiveUpdates({
    native,
    fleet,
    clock,
    progress: still(options.briefs ?? new Map()),
    asks: still(options.asks ?? new Map()),
    permission: async () => true,
    background: {
      app: {
        front: () => front,
        subscribe: (l) => {
          watchers.add(l);
          return () => void watchers.delete(l);
        },
      },
      waking: { keep: (waker) => void wakers.push(waker), woken },
    },
  });
  await live.start();
  await flush();
  const go = async (to: boolean) => {
    front = to;
    for (const l of [...watchers]) l(to);
    await flush();
  };
  const list = async (...sessions: SessionEntry[]) => {
    fleet.set([m1(sessions)]);
    await flush();
  };
  return { native, fleet, clock, live, go, list, wakers, woken, watchers };
}

describe('the app kept awake while an agent works', () => {
  it('starts once, after the card it holds is posted, and wakes the timers by the native side', async () => {
    const t = await setup();
    expect(t.native.order).toEqual(['post m1/s1:working', 'hold true']);
    await t.list(s1('waiting'));
    expect(t.native.holds).toEqual([true]);
    t.wakers.at(-1)!(250);
    expect(t.native.wakes).toEqual([250]);
    t.native.emit('onLiveWake', {});
    expect(t.woken).toHaveBeenCalledTimes(1);
  });

  it('with the last one finished, leaves the end to the native side: still held, still woken, and followed when it works again in the background', async () => {
    const t = await setup();
    await t.go(false);
    await t.list(s1('idle'));
    expect(t.native.holds).toEqual([true]);
    expect(t.wakers.at(-1)).not.toBeNull();
    t.clock.advance(60_000);
    await t.list(s1('working'));
    expect(t.native.short()).toEqual(['m1/s1:working', 'm1/s1:done', 'm1/s1:working']);
    expect(t.native.holds).toEqual([true]);
    expect(t.wakers.at(-1)).not.toBeNull();
  });

  it('once the native side says it ended, asks for no more wakes, never starts again from the background, and does in front', async () => {
    const t = await setup();
    await t.go(false);
    await t.list(s1('idle'));
    t.native.emit('onLiveHold', { on: false });
    expect(t.wakers.at(-1)).toBeNull();
    await t.list(s1('working'));
    expect(t.native.holds).toEqual([true]);
    await t.go(true);
    expect(t.native.holds).toEqual([true, true]);
  });

  it('back in front with only finished ones, asks for nothing', async () => {
    const t = await setup();
    await t.go(false);
    await t.list(s1('idle'));
    await t.go(true);
    expect(t.native.holds).toEqual([true]);
  });

  it.each(['background', 'enabled'] as const)('while it rests after the last one, the switch (%s) lets go at once', async (which) => {
    const t = await setup();
    await t.list(s1('idle'));
    await (which === 'background' ? t.live.setBackground(false) : t.live.setEnabled(false));
    await flush();
    expect(t.native.holds).toEqual([true, false]);
    expect(t.wakers.at(-1)).toBeNull();
  });

  it('never starts with nothing active, nor for one that failed or finished', async () => {
    const t = await setup({ sessions: [s1('idle'), { id: 's2', title: 'B', state: 'error' }] });
    expect(t.native.holds).toEqual([]);
  });

  it('is asked for only in front: one that begins in the background waits for the app to be back', async () => {
    const t = await setup({ sessions: [s1('idle')] });
    await t.go(false);
    await t.list(s1('working'));
    expect(t.native.holds).toEqual([]);
    await t.go(true);
    expect(t.native.holds).toEqual([true]);
  });

  it('goes on in the background, and while its machine is out of reach, then leaves the end to the native side', async () => {
    const t = await setup();
    await t.go(false);
    t.fleet.set([m1([], { state: 'connecting', listed: false })]);
    await flush();
    expect(t.native.holds).toEqual([true]);
    t.clock.advance(KEEP_MS);
    await flush();
    expect(t.native.ended).toEqual(['m1/s1']);
    expect(t.native.holds).toEqual([true]);
  });

  it('tells the native side when one ends for being out of reach too long, so its time is not counted twice', async () => {
    const t = await setup({ sessions: [s1('working'), { id: 's2', title: 'B', state: 'working' }] });
    await t.go(false);
    await t.list(s1('working'));
    expect(t.native.ended).toEqual(['m1/s2']);
    expect(t.native.lapsed).toEqual([]);
    t.fleet.set([m1([], { state: 'connecting', listed: false })]);
    t.clock.advance(KEEP_MS - 1);
    await flush();
    expect(t.native.ended).toEqual(['m1/s2']);
    t.clock.advance(1);
    await flush();
    expect(t.native.ended).toEqual(['m1/s2', 'm1/s1']);
    expect(t.native.lapsed).toEqual(['m1/s1']);
  });

  it('says the same of one kept from before the app started, and not of one whose machine was removed', async () => {
    const native = FakeLive.withBackground();
    native.stored = [{ key: 'm1/s9', machineId: 'm1', via: null, hub: null, aliases: [], sessionId: 's9', state: 'working' }];
    const t = await setup({ native, sessions: [], view: { state: 'connecting', listed: false } });
    t.clock.advance(KEEP_MS);
    await flush();
    expect(native.lapsed).toEqual(['m1/s9']);
    const removed = await setup();
    removed.fleet.set([]);
    await flush();
    expect(removed.native.ended).toEqual(['m1/s1']);
    expect(removed.native.lapsed).toEqual([]);
  });

  it('closed from Recents without push, posts the active cards again before asking to be held once the app is back, and no finished one', async () => {
    const t = await setup({ sessions: [s1('working'), { id: 's2', title: 'B', state: 'working' }] });
    await t.go(false);
    await t.list(s1('working'), { id: 's2', title: 'B', state: 'idle' });
    t.native.emit('onLiveHold', { on: false, cleared: true });
    const before = t.native.order.length;
    await t.go(true);
    expect(t.native.order.slice(before)).toEqual(['post m1/s1:working', 'hold true']);
    await t.go(false);
    await t.go(true);
    expect(t.native.order.slice(before)).toEqual(['post m1/s1:working', 'hold true', 'hold true']);
  });

  it('ended with its card kept, posts nothing again', async () => {
    const t = await setup();
    await t.go(false);
    t.native.emit('onLiveHold', { on: false, cleared: false });
    await t.go(true);
    expect(t.native.order).toEqual(['post m1/s1:working', 'hold true', 'hold true']);
  });

  it.each(['refuses', 'throws'] as const)('when Android %s, the card goes on as before and it is asked for again only when the app is back in front', async (how) => {
    const native = FakeLive.withBackground();
    native.holding = how;
    const t = await setup({ native });
    await t.list(s1('waiting'));
    await t.list(s1('working'));
    expect(native.holds).toEqual([true]);
    expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:needs', 'm1/s1:working']);
    expect(t.wakers.filter((waker) => waker !== null)).toEqual([]);
    native.holding = 'takes';
    await t.go(false);
    await t.go(true);
    expect(native.holds).toEqual([true, true]);
    expect(t.wakers.at(-1)).not.toBeNull();
  });

  it('ended by the system or a swipe, stops asking for wakes and does not insist until the app is back', async () => {
    const t = await setup();
    t.native.emit('onLiveHold', { on: false });
    expect(t.wakers.at(-1)).toBeNull();
    await t.list(s1('waiting'));
    expect(t.native.holds).toEqual([true]);
    await t.go(true);
    expect(t.native.holds).toEqual([true, true]);
  });

  it('lets go when stopped, and hears nothing more', async () => {
    const t = await setup();
    t.live.stop();
    await flush();
    expect(t.native.holds).toEqual([true, false]);
    expect(t.wakers.at(-1)).toBeNull();
    expect(t.watchers.size).toBe(0);
    t.native.emit('onLiveWake', {});
    expect(t.woken).not.toHaveBeenCalled();
  });
});

it('gives the native side the words for when nobody is active, in the app`s language', async () => {
  const t = await setup();
  expect(t.native.labels).toMatchObject({ resting: 'No active agents in sight', keepMs: KEEP_MS });
});

describe('its switch', () => {
  it('is on unless the person turned it off; off lets go at once and leaves the live updates on', async () => {
    const t = await setup();
    expect(t.live.state().background).toBe(true);
    await t.live.setBackground(false);
    await flush();
    expect(t.native.calls).toEqual(['background false']);
    expect(t.native.holds).toEqual([true, false]);
    expect(t.live.state()).toMatchObject({ enabled: true, background: false });
    await t.list(s1('waiting'));
    expect(t.native.short().at(-1)).toBe('m1/s1:needs');
    expect(t.native.holds).toEqual([true, false]);
    await t.live.setBackground(true);
    await flush();
    expect(t.native.holds).toEqual([true, false, true]);
  });

  it('with the live updates off, nothing is held', async () => {
    const t = await setup();
    await t.live.setEnabled(false);
    await flush();
    expect(t.native.holds).toEqual([true, false]);
  });

  it('a build without it has no switch, holds nothing and posts as before', async () => {
    const t = await setup({ native: new FakeLive() });
    expect(t.live.state().background).toBeUndefined();
    await t.live.setBackground(false);
    expect(t.native.calls).toEqual([]);
    expect(t.native.holds).toEqual([]);
    expect(t.native.short()).toEqual(['m1/s1:working']);
  });
});

describe('what the card says while the conversations are suspended', () => {
  const question: SessionQuestion = { id: 'q2', method: 'confirm', title: 'Push?', message: '', options: [], cut: false };
  const todo = (done: number) => ({ done, doing: 1, blocked: 0, total: 9, rev: done });

  it('takes the plan from the sessions list, not the one the conversation left behind', async () => {
    const t = await setup({ sessions: [s1('working', { todo: todo(3) })], briefs: new Map([['m1/s1', { done: 3, total: 9 }]]) });
    await t.go(false);
    await t.list(s1('working', { todo: todo(5) }));
    expect(t.native.posted.at(-1)).toMatchObject({ done: 5, total: 9 });
  });

  it('keeps the last plan known when the server lists none', async () => {
    const t = await setup({ briefs: new Map([['m1/s1', { done: 3, total: 9 }]]) });
    await t.go(false);
    await t.list(s1('waiting'));
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'needs', done: 3, total: 9 });
  });

  it('a question answered elsewhere no longer holds the card at needs you, and the next one is the one listed', async () => {
    const t = await setup({ sessions: [s1('waiting')], asks: new Map([['m1/s1', { questionId: 'q1', kind: 'choice' }]]) });
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'needs', question: 'q1' });
    await t.go(false);
    await t.list(s1('working'));
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'working', question: '' });
    await t.list(s1('waiting', { question }));
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'needs', question: 'q2', ask: 'confirm', actions: ['open', 'approve', 'deny'] });
  });

  it('a session listed as working with a named question still needs you, until the list names none', async () => {
    const t = await setup({ sessions: [s1('working', { question })], asks: new Map([['m1/s1', { questionId: 'q2', kind: 'confirm' }]]) });
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'needs', question: 'q2' });
    await t.go(false);
    await t.list(s1('working', { question, todo: todo(5) }));
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'needs', question: 'q2', ask: 'confirm', done: 5 });
    await t.list(s1('working', { todo: todo(5) }));
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'working', question: '' });
  });

  it('in front, the open conversation still says it first', async () => {
    const t = await setup({ sessions: [s1('working', { todo: todo(5) })], asks: new Map([['m1/s1', { questionId: 'q1', kind: 'choice' }]]), briefs: new Map([['m1/s1', { done: 6, total: 9 }]]) });
    expect(t.native.posted.at(-1)).toMatchObject({ state: 'needs', question: 'q1', done: 6 });
  });
});

import type { ProviderInfo } from '../model';
import { CANCEL_DRAIN_MS, helperBackoffMs, LoginSession, MIN_HELPER_GAP_MS, resetHelperLimits, type LoginPort } from '../session';
import type { Clock, TimerHandle } from '../../relay/clock';
import type { RelayMessage } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';

/** A manual clock whose time can also step back (a device clock set back), recording every timer's delay and which are still pending. */
class SteppingClock implements Clock {
  private readonly inner = new FakeClock();
  private offset = 0;
  readonly delays: number[] = [];
  readonly pending = new Set<TimerHandle>();

  now(): number {
    return this.inner.now() + this.offset;
  }

  setTimeout(fn: () => void, ms: number): TimerHandle {
    this.delays.push(ms);
    const handle = this.inner.setTimeout(() => {
      this.pending.delete(handle);
      fn();
    }, ms);
    this.pending.add(handle);
    return handle;
  }

  clearTimeout(handle: TimerHandle): void {
    this.pending.delete(handle);
    this.inner.clearTimeout(handle);
  }

  advance(ms: number): void {
    this.inner.advance(ms);
  }

  stepBack(ms: number): void {
    this.offset -= ms;
  }
}

/** The largest delay a JavaScript timer takes as given (2^31-1 ms); a larger one runs at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

const P = { id: 'p', name: 'P', configured: false, source: null, oauth: { label: 'P', subscription: false }, apiKey: { interactive: true } } as unknown as ProviderInfo;

let machines = 0;

// Every machine's limit lives for the app's life: no test inherits another's.
beforeEach(() => resetHelperLimits());

/** One machine's relay port, shared by every visit; each visit is a new session on it. */
function machine(clock: Clock & { advance(ms: number): void } = new FakeClock()) {
  const id = `limit-machine-${++machines}`;
  const sent: RelayMessage[] = [];
  /** When each `login_open` went out (the clock's time). */
  const openedAt: number[] = [];
  let listener: ((m: RelayMessage) => void) | null = null;
  const port: LoginPort = {
    capabilities: { login: true } as LoginPort['capabilities'],
    send: (m) => {
      sent.push(m);
      if (m.type === 'login_open') openedAt.push(clock.now());
    },
    subscribe: (l) => ((listener = l), () => (listener = null)),
  };
  const opens = () => sent.filter((m) => m.type === 'login_open').map((m) => String(m.id));
  const visit = () => {
    const s = new LoginSession(port, clock, { machineId: id });
    s.open();
    const ready = () => {
      listener?.({ type: 'login_opened', id: s.id });
      listener?.({ type: 'login_message', id: s.id, message: { type: 'providers', providers: [P] } });
    };
    /** Begin a sign-in and cancel it; the helper ends the flow at once, and the fresh helper waits. */
    const cancelFlow = () => {
      const helper = s.id;
      s.begin(P, true);
      s.cancel();
      listener?.({ type: 'login_message', id: helper, message: { type: 'error', message: 'Login cancelled' } });
    };
    const say = (message: Record<string, unknown>) => listener?.({ type: 'login_message', id: s.id, message });
    return { s, ready, cancelFlow, say };
  };
  return { id, clock, sent, opens, openedAt, visit, port };
}

describe('the limit on new helpers across visits (per machine)', () => {
  it('a visit right after leaving opens no helper within a second of the last one', () => {
    const m = machine();
    const first = m.visit();
    expect(m.opens()).toEqual([first.s.id]);
    first.ready();
    first.s.close();

    m.clock.advance(200);
    const second = m.visit();
    expect(m.opens()).toEqual([first.s.id]);
    expect(second.s.snapshot()).toMatchObject({ phase: 'opening', startsIn: MIN_HELPER_GAP_MS - 200 });
    m.clock.advance(MIN_HELPER_GAP_MS - 201);
    expect(m.opens()).toEqual([first.s.id]);
    m.clock.advance(1);
    expect(m.opens()).toEqual([first.s.id, second.s.id]);
    expect(second.s.snapshot().startsIn).toBeNull();
  });

  it('leaving while the next helper is held back sends nothing, and the visit after still waits for the gap', () => {
    const m = machine();
    m.visit().s.close();
    const held = m.visit();
    expect(held.s.snapshot().startsIn).toBe(MIN_HELPER_GAP_MS);
    held.s.close();
    m.clock.advance(MIN_HELPER_GAP_MS * 5);
    // Nothing went out for the held-back helper: no open, no close.
    expect(m.opens()).toHaveLength(1);
    expect(m.sent.filter((x) => x.type === 'login_close')).toHaveLength(1);
  });

  it('the cancels in a row of an earlier visit still back off the next visit’s helper', () => {
    const m = machine();
    const first = m.visit();
    first.ready();
    for (let i = 0; i < 4; i++) {
      first.cancelFlow();
      m.clock.advance(Math.max(MIN_HELPER_GAP_MS, helperBackoffMs(i + 1)));
      first.ready();
    }
    first.s.close();
    const opened = m.opens().length;

    m.clock.advance(MIN_HELPER_GAP_MS);
    const second = m.visit();
    // Four cancels in a row: 2 s from the last open, though the gap has passed; one of them already went by.
    expect(second.s.snapshot().startsIn).toBe(helperBackoffMs(4) - MIN_HELPER_GAP_MS);
    m.clock.advance(helperBackoffMs(4) - MIN_HELPER_GAP_MS - 1);
    expect(m.opens()).toHaveLength(opened);
    m.clock.advance(1);
    expect(m.opens()).toHaveLength(opened + 1);

    // A fifth cancel, on this visit, counts on: 4 s.
    second.ready();
    second.cancelFlow();
    expect(second.s.snapshot().startsIn).toBe(helperBackoffMs(5));
  });

  /** A visit with four cancels in a row, left right after its last helper opened; returns how many opens went out. */
  function fourCancels(m: ReturnType<typeof machine>): number {
    const first = m.visit();
    first.ready();
    for (let i = 0; i < 4; i++) {
      first.cancelFlow();
      m.clock.advance(Math.max(MIN_HELPER_GAP_MS, helperBackoffMs(i + 1)));
      first.ready();
    }
    first.s.close();
    return m.opens().length;
  }

  it('the backoff decays with time: a visit long after the last open opens at once', () => {
    const m = machine();
    const opened = fourCancels(m);
    m.clock.advance(60000);
    const second = m.visit();
    expect(second.s.snapshot().startsIn).toBeNull();
    expect(m.opens()).toHaveLength(opened + 1);
    expect(m.opens()[opened]).toBe(second.s.id);
  });

  it('a visit while part of the backoff has passed waits only what remains of it', () => {
    const m = machine();
    const opened = fourCancels(m);
    m.clock.advance(1500);
    const second = m.visit();
    expect(second.s.snapshot().startsIn).toBe(helperBackoffMs(4) - 1500);
    m.clock.advance(helperBackoffMs(4) - 1500 - 1);
    expect(m.opens()).toHaveLength(opened);
    m.clock.advance(1);
    expect(m.opens()).toHaveLength(opened + 1);
    expect(second.s.snapshot().startsIn).toBeNull();
  });

  it('coming back twice while held back never starts the full backoff again', () => {
    const m = machine();
    const opened = fourCancels(m);
    m.clock.advance(500);
    const held = m.visit();
    expect(held.s.snapshot().startsIn).toBe(helperBackoffMs(4) - 500);
    held.s.close();
    m.clock.advance(1000);
    const again = m.visit();
    expect(again.s.snapshot().startsIn).toBe(helperBackoffMs(4) - 1500);
    m.clock.advance(helperBackoffMs(4) - 1500);
    expect(m.opens()).toHaveLength(opened + 1);
    expect(m.opens()[opened]).toBe(again.s.id);
  });

  it('resetHelperLimits forgets every machine’s limit', () => {
    const m = machine();
    fourCancels(m);
    resetHelperLimits();
    const fresh = m.visit();
    expect(fresh.s.snapshot().startsIn).toBeNull();
    expect(m.opens()).toContain(fresh.s.id);
  });

  it('a sign-in that ends by itself resets the count for the next visit too', () => {
    const m = machine();
    const first = m.visit();
    first.ready();
    for (let i = 0; i < 4; i++) {
      first.cancelFlow();
      m.clock.advance(Math.max(MIN_HELPER_GAP_MS, helperBackoffMs(i + 1)));
      first.ready();
    }
    first.s.begin(P, true);
    // The machine's helper reports the sign-in done: the count starts over.
    first.say({ type: 'done', provider: 'p' });
    expect(first.s.snapshot().flow?.finished).toEqual({ ok: true });
    first.s.close();
    m.clock.advance(MIN_HELPER_GAP_MS);
    const second = m.visit();
    expect(second.s.snapshot().startsIn).toBeNull();
    expect(m.opens()).toContain(second.s.id);
  });

  it('another machine is not held back by this one’s helpers', () => {
    const clock = new FakeClock();
    const a = machine(clock);
    const b = machine(clock);
    a.visit().s.close();
    const other = b.visit();
    expect(b.opens()).toEqual([other.s.id]);
    expect(other.s.snapshot().startsIn).toBeNull();
  });

  it('two sessions held back on one machine at the same time still open their helpers a gap apart', () => {
    const clock = new SteppingClock();
    const m = machine(clock);
    const first = m.visit();
    clock.advance(500);
    const b = m.visit();
    const c = m.visit();
    expect(b.s.snapshot().startsIn).toBe(MIN_HELPER_GAP_MS - 500);
    expect(m.opens()).toEqual([first.s.id]);
    clock.advance(MIN_HELPER_GAP_MS - 500);
    // The first held-back helper went; the other waits a whole gap after it.
    expect(m.opens()).toEqual([first.s.id, b.s.id]);
    expect(c.s.snapshot()).toMatchObject({ phase: 'opening', startsIn: MIN_HELPER_GAP_MS });
    clock.advance(MIN_HELPER_GAP_MS - 1);
    expect(m.opens()).toEqual([first.s.id, b.s.id]);
    clock.advance(1);
    expect(m.opens()).toEqual([first.s.id, b.s.id, c.s.id]);
    expect(c.s.snapshot().startsIn).toBeNull();
    expect(m.openedAt).toEqual([0, MIN_HELPER_GAP_MS, 2 * MIN_HELPER_GAP_MS]);
    for (let i = 1; i < m.openedAt.length; i++) expect(m.openedAt[i] - m.openedAt[i - 1]).toBeGreaterThanOrEqual(MIN_HELPER_GAP_MS);
    for (const v of [first, b, c]) v.s.close();
    expect(clock.pending.size).toBe(0);
  });

  it('a session closed while rescheduled sends nothing and leaves no timer', () => {
    const clock = new SteppingClock();
    const m = machine(clock);
    const first = m.visit();
    clock.advance(500);
    const b = m.visit();
    const c = m.visit();
    clock.advance(MIN_HELPER_GAP_MS - 500);
    c.s.close();
    clock.advance(MIN_HELPER_GAP_MS * 5);
    expect(m.opens()).toEqual([first.s.id, b.s.id]);
    first.s.close();
    b.s.close();
    expect(clock.pending.size).toBe(0);
  });

  it('a clock set back far behind the last open holds a new helper only the gap, never a timer beyond 2^31-1 ms', () => {
    const clock = new SteppingClock();
    const m = machine(clock);
    const first = m.visit();
    first.s.close();
    clock.stepBack(2 ** 32);
    const second = m.visit();
    // The last open, now in the future, counts as now: the gap, whole.
    expect(second.s.snapshot()).toMatchObject({ phase: 'opening', startsIn: MIN_HELPER_GAP_MS });
    expect(Math.max(...clock.delays)).toBeLessThanOrEqual(MAX_TIMER_MS);
    clock.advance(MIN_HELPER_GAP_MS - 1);
    expect(m.opens()).toEqual([first.s.id]);
    clock.advance(1);
    expect(m.opens()).toEqual([first.s.id, second.s.id]);
    second.s.close();
    expect(clock.pending.size).toBe(0);
  });

  it('a clock set back after cancels in a row waits at most the largest backoff', () => {
    const clock = new SteppingClock();
    const m = machine(clock);
    const first = m.visit();
    first.ready();
    for (let i = 0; i < 9; i++) {
      first.cancelFlow();
      clock.advance(Math.max(MIN_HELPER_GAP_MS, helperBackoffMs(i + 1)));
      first.ready();
    }
    first.s.close();
    const opened = m.opens().length;
    clock.stepBack(2 ** 40);
    const second = m.visit();
    expect(second.s.snapshot().startsIn).toBe(helperBackoffMs(9));
    expect(helperBackoffMs(9)).toBe(30000);
    expect(Math.max(...clock.delays)).toBeLessThanOrEqual(30000);
    clock.advance(helperBackoffMs(9) - 1);
    expect(m.opens()).toHaveLength(opened);
    clock.advance(1);
    expect(m.opens()).toHaveLength(opened + 1);
    second.s.close();
    expect(clock.pending.size).toBe(0);
  });

  it('cancels made while the screen held back its helper still count after leaving', () => {
    const m = machine();
    const first = m.visit();
    first.ready();
    first.cancelFlow();
    m.clock.advance(CANCEL_DRAIN_MS);
    first.s.close();
    m.clock.advance(MIN_HELPER_GAP_MS);
    // One cancel: no backoff, only the gap (passed): it opens at once.
    const second = m.visit();
    expect(second.s.snapshot().startsIn).toBeNull();
    expect(m.opens()).toHaveLength(3);
  });
});

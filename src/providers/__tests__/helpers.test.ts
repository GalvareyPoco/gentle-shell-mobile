import type { ProviderInfo } from '../model';
import { CANCEL_DRAIN_MS, helperBackoffMs, LoginSession, MIN_HELPER_GAP_MS, OPEN_LIMIT_MS, OPEN_TIMED_OUT, resetHelperLimits, type LoginPort } from '../session';
import type { RelayMessage } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';

type Rec = Record<string, unknown>;

// Every machine's limit on new helpers lives for the app's life: no test inherits another's.
beforeEach(() => resetHelperLimits());

const P = { id: 'p', name: 'P', configured: false, source: null, oauth: { label: 'P', subscription: false }, apiKey: { interactive: true } } as unknown as ProviderInfo;
const PROVIDERS = { type: 'providers', providers: [P] };
const SECRET_PROMPT = (id: number, message = 'k') => ({ type: 'prompt', id, prompt: { type: 'secret', message, placeholder: null } });

function rig() {
  const sent: RelayMessage[] = [];
  const clock = new FakeClock();
  let listener: ((m: RelayMessage) => void) | null = null;
  let stateListener: ((s: string) => void) | null = null;
  const port: LoginPort = {
    capabilities: { login: true } as LoginPort['capabilities'],
    send: (m) => void sent.push(m),
    subscribe: (l) => ((listener = l), () => (listener = null)),
    onState: (l) => ((stateListener = l), () => (stateListener = null)),
  };
  const s = new LoginSession(port, clock);
  const deliver = (m: RelayMessage) => listener?.(m);
  const say = (id: string, message: Rec) => deliver({ type: 'login_message', id, message });
  /** The helper answers its open and lists the providers. */
  const ready = (id = s.id) => {
    deliver({ type: 'login_opened', id });
    say(id, PROVIDERS);
  };
  const of = (type: string) => sent.filter((m) => m.type === type);
  const opens = () => of('login_open').map((m) => String(m.id));
  const closes = () => of('login_close').map((m) => String(m.id));
  return { s, sent, clock, deliver, say, ready, of, opens, closes, state: (x: string) => stateListener?.(x) };
}

/** Begin a sign-in and cancel it; the helper ends the flow at once. */
function cancelFlow(r: ReturnType<typeof rig>) {
  const id = r.s.id;
  r.s.begin(P, true);
  r.s.cancel();
  r.say(id, { type: 'error', message: 'Login cancelled' });
}

describe('every open is bounded', () => {
  it('the bound is ten seconds', () => {
    expect(OPEN_LIMIT_MS).toBe(10000);
    expect(OPEN_TIMED_OUT).toBe('The sign-in helper on the machine did not start within 10 seconds, so it was stopped. Try again to start a new one.');
  });

  it('after a cancel, a new helper that never answers: not "Stopping…" forever; a clear error, the helper closed, and Try again opens a fresh one', () => {
    const r = rig();
    r.s.open();
    const first = r.s.id;
    r.ready();
    r.s.begin(P, true);
    r.s.cancel();
    r.clock.advance(CANCEL_DRAIN_MS);
    const second = r.s.id;
    expect(r.opens()).toEqual([first, second]);
    expect(r.s.snapshot().stopping).toBe(true);
    r.clock.advance(OPEN_LIMIT_MS - 1);
    expect(r.s.snapshot().stopping).toBe(true);
    r.clock.advance(1);
    expect(r.s.snapshot()).toMatchObject({ phase: 'closed', stopping: false, error: OPEN_TIMED_OUT, retryable: true, flow: null });
    expect(r.closes()).toEqual([first, second]);
    // It answering late changes nothing.
    r.ready(second);
    expect(r.s.snapshot().phase).toBe('closed');
    r.s.retry();
    const third = r.s.id;
    expect(third).not.toBe(second);
    expect(r.opens()).toEqual([first, second, third]);
    expect(r.s.snapshot()).toMatchObject({ phase: 'opening', error: null, retryable: false });
    r.ready(third);
    expect(r.s.snapshot()).toMatchObject({ phase: 'open', providers: [P] });
  });

  it('the first open is bounded the same way', () => {
    const r = rig();
    r.s.open();
    r.clock.advance(OPEN_LIMIT_MS);
    expect(r.s.snapshot()).toMatchObject({ phase: 'closed', error: OPEN_TIMED_OUT, retryable: true });
    expect(r.closes()).toEqual([r.opens()[0]]);
  });

  it('an answered open lets its bound go', () => {
    const r = rig();
    r.s.open();
    r.ready();
    r.clock.advance(OPEN_LIMIT_MS * 3);
    expect(r.s.snapshot()).toMatchObject({ phase: 'open', error: null });
    expect(r.closes()).toEqual([]);
  });

  it('Try again after the screen closed or the connection dropped does nothing', () => {
    const r = rig();
    r.s.open();
    r.clock.advance(OPEN_LIMIT_MS);
    r.s.close();
    r.s.retry();
    expect(r.opens()).toHaveLength(1);
  });
});

describe('a modest limit on new helpers', () => {
  it('the limit: one new helper per second; after three cancels in a row, 2, 4, 8, 16 then at most 30 seconds', () => {
    expect(MIN_HELPER_GAP_MS).toBe(1000);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 12].map(helperBackoffMs)).toEqual([0, 0, 0, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it('a cancel answered at once: the next helper opens a second after the last one, not sooner', () => {
    const r = rig();
    r.s.open();
    r.ready();
    cancelFlow(r);
    expect(r.opens()).toHaveLength(1);
    expect(r.s.snapshot()).toMatchObject({ stopping: true, startsIn: MIN_HELPER_GAP_MS });
    r.clock.advance(MIN_HELPER_GAP_MS - 1);
    expect(r.opens()).toHaveLength(1);
    r.clock.advance(1);
    expect(r.opens()).toHaveLength(2);
    expect(r.s.snapshot().startsIn).toBeNull();
  });

  it('repeated cancels back off, counted from the last open; a flow that ends by itself resets the count', () => {
    const r = rig();
    r.s.open();
    r.ready();
    // The time from one open to the next, with each cancel a second after its helper opened.
    const gaps: number[] = [];
    let lastOpen = r.clock.now();
    for (let i = 0; i < 6; i++) {
      r.clock.advance(MIN_HELPER_GAP_MS);
      const before = r.opens().length;
      cancelFlow(r);
      while (r.opens().length === before) r.clock.advance(100);
      gaps.push(r.clock.now() - lastOpen);
      lastOpen = r.clock.now();
      r.ready();
    }
    expect(gaps).toEqual([1000, 1000, 1000, 2000, 4000, 8000]);
    // A sign-in that ends by itself (done) resets the count.
    const id = r.s.id;
    r.s.begin(P, true);
    r.say(id, { type: 'done', provider: 'p' });
    r.s.cancel();
    r.clock.advance(MIN_HELPER_GAP_MS);
    const before = r.opens().length;
    cancelFlow(r);
    r.clock.advance(100);
    expect(r.opens().length).toBe(before + 1);
  });

  it('Try again opens one helper at a time: pressed again while it opens, nothing more is sent', () => {
    const r = rig();
    r.s.open();
    r.clock.advance(OPEN_LIMIT_MS);
    r.s.retry();
    r.s.retry();
    r.s.retry();
    expect(r.opens()).toHaveLength(2);
  });
});

describe('helper isolation after a cancel (the verifier’s probes)', () => {
  it('late messages of the old helper, in any order and before or after the bound, never reach the new flow; the answer goes to the new helper only', () => {
    const r = rig();
    r.s.open();
    const old = r.s.id;
    r.ready();
    r.s.begin(P, false);
    r.say(old, SECRET_PROMPT(1));
    r.s.cancel();
    expect(r.s.snapshot().stopping).toBe(true);
    r.clock.advance(CANCEL_DRAIN_MS);
    const neu = r.s.id;
    expect(neu).not.toBe(old);
    r.ready(neu);
    r.s.begin(P, false);
    for (const m of [SECRET_PROMPT(1, 'OLD'), { type: 'error', message: 'old err' }, { type: 'done', provider: 'p' }, { type: 'event', event: { type: 'auth_url', url: 'https://evil.example', instructions: null } }]) r.say(old, m);
    r.deliver({ type: 'login_opened', id: old });
    r.deliver({ type: 'login_closed', id: old });
    r.deliver({ type: 'error', id: old, message: 'x' });
    const flow = r.s.snapshot().flow!;
    expect(flow).toMatchObject({ prompt: null, finished: null, authUrl: null });
    expect(r.s.snapshot().phase).toBe('open');
    r.say(neu, SECRET_PROMPT(1, 'k2'));
    r.s.answer(flow.seq, 1, 'SECRET');
    expect(r.of('login_input').filter((m) => (m.request as Rec).type === 'response')).toEqual([{ type: 'login_input', id: neu, request: { type: 'response', id: 1, value: 'SECRET' } }]);
    r.s.close();
    expect(r.closes()).toEqual([old, neu]);
  });

  it('the bound and the real end at the same moment: one close for the old helper', () => {
    const r = rig();
    r.s.open();
    const old = r.s.id;
    r.ready();
    r.s.begin(P, true);
    r.s.cancel();
    r.say(old, { type: 'error', message: 'cancelled' });
    r.clock.advance(CANCEL_DRAIN_MS);
    r.say(old, { type: 'done', provider: null });
    expect(r.closes()).toEqual([old]);
    expect(r.opens()).toHaveLength(2);
  });

  it('cancel, then the screen closes: only the old helper is closed, once; no new one opens', () => {
    const r = rig();
    r.s.open();
    const old = r.s.id;
    r.ready();
    r.s.begin(P, true);
    r.s.cancel();
    r.s.close();
    r.clock.advance(60000);
    r.say(old, { type: 'error', message: 'x' });
    expect(r.closes()).toEqual([old]);
    expect(r.opens()).toHaveLength(1);
  });

  it('cancel, then the connection drops: nothing more is sent', () => {
    const r = rig();
    r.s.open();
    r.ready();
    r.s.begin(P, true);
    r.s.cancel();
    const n = r.sent.length;
    r.state('reconnecting');
    r.clock.advance(60000);
    expect(r.sent.length).toBe(n);
    expect(r.s.snapshot().stopping).toBe(false);
  });

  it('rapid cancel and retry: every helper opened is closed by the end', () => {
    const r = rig();
    r.s.open();
    r.ready();
    for (let i = 0; i < 20; i++) {
      const before = r.opens().length;
      cancelFlow(r);
      // The new helper opens when the limit allows, and answers at once.
      while (r.opens().length === before) r.clock.advance(100);
      r.ready();
    }
    r.s.close();
    expect(r.closes().sort()).toEqual(r.opens().sort());
    expect(new Set(r.opens()).size).toBe(21);
  });

  it('a host error while a flow runs, then close: one close', () => {
    const r = rig();
    r.s.open();
    const id = r.s.id;
    r.ready();
    r.s.begin(P, true);
    r.deliver({ type: 'error', id, message: 'boom' });
    r.s.close();
    expect(r.closes()).toEqual([id]);
  });
});

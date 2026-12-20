import { DesktopLink, WRITE_LIVE_LIMIT_MS, WriteCancel } from '../../controls/desktopLink';
import type { Clock } from '../../relay/clock';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { SessionsBrowser } from '../browser';
import type { SavedSession } from '../sessions';

function manualClock() {
  const timers: ({ fn: () => void; ms: number } | null)[] = [];
  const clock: Clock = {
    now: () => 0,
    setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1,
    clearTimeout: (handle) => {
      timers[handle as number] = null;
    },
  };
  const fire = (ms: number) => {
    for (let i = 0; i < timers.length; i++) {
      const t = timers[i];
      if (t && t.ms === ms) {
        timers[i] = null;
        t.fn();
      }
    }
  };
  /** Timers still alive. */
  const alive = () => timers.filter(Boolean).length;
  return { clock, fire, alive };
}

const live: { stop(): void }[] = [];
afterEach(() => {
  for (const item of live.splice(0)) item.stop();
});

const OTHER: SavedSession = { id: 'ps-2', name: 'Other', firstMessage: 'retries', project: 'shop', modified: 1, messageCount: 2, current: false } as unknown as SavedSession;

async function setup() {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  await pump();
  const time = manualClock();
  // The link is made now and the session is still attaching: nothing is live yet.
  const link = new DesktopLink(relay.client, 's1', { clock: time.clock });
  live.push(link, { stop: () => relay.client.close() });
  const cancel = new WriteCancel();
  const closed: string[] = [];
  const browser = new SessionsBrowser({ link, cwd: '/home/me/shop', machine: 'Workstation', onClose: () => closed.push('closed'), cancel: () => cancel });
  const desktop = (method: string) => relay.sent('desktop').map((m) => JSON.parse(String(m.payload))).filter((p) => p.method === method);
  const newSessions = () => relay.commands().filter((c) => c.type === 'new_session');
  return { relay, link, time, cancel, closed, browser, desktop, newSessions };
}

const NOT_LIVE =
  'This tab’s conversation was not changed: the machine is not reachable: its session was not ready within 5 seconds, so nothing was sent.';
const CANCELLED = 'This tab’s conversation was not changed: the screen was closed before the session was ready, so nothing was sent.';

describe('switch_session is bounded and cancellable', () => {
  it('not live within the limit: not sent, then or later; it says nothing changed; no timer left', async () => {
    const t = await setup();
    t.browser.open(OTHER);
    expect(t.browser.state.opening).toBe('ps-2');
    t.time.fire(WRITE_LIVE_LIMIT_MS);
    await pump();
    expect(t.browser.state).toMatchObject({ opening: null, error: NOT_LIVE });
    expect(t.closed).toEqual([]);
    await pump();
    expect(t.link.conversation.view.status).toBe('live');
    expect(t.desktop('switch_session')).toEqual([]);
    expect(t.time.alive()).toBe(0);
  });

  it('cancelled (the screen closed) while waiting: not sent, then or later; no timer left', async () => {
    const t = await setup();
    t.browser.open(OTHER);
    t.cancel.cancel();
    await pump();
    expect(t.browser.state).toMatchObject({ opening: null, error: CANCELLED });
    expect(t.time.alive()).toBe(0);
    await pump();
    expect(t.desktop('switch_session')).toEqual([]);
    expect(t.closed).toEqual([]);
  });

  it('the link stopped while waiting: not sent; no timer left', async () => {
    const t = await setup();
    t.browser.open(OTHER);
    t.link.stop();
    await pump();
    expect(t.browser.state).toMatchObject({ opening: null, error: CANCELLED });
    expect(t.time.alive()).toBe(0);
    await pump();
    expect(t.desktop('switch_session')).toEqual([]);
  });
});

describe('new_session is bounded and cancellable', () => {
  it('not live within the limit: not sent, then or later; it says nothing changed; no timer left', async () => {
    const t = await setup();
    const done = t.browser.newSession();
    t.time.fire(WRITE_LIVE_LIMIT_MS);
    await done;
    expect(t.browser.state.error).toBe(NOT_LIVE);
    expect(t.closed).toEqual([]);
    await pump();
    expect(t.link.conversation.view.status).toBe('live');
    expect(t.newSessions()).toEqual([]);
    expect(t.time.alive()).toBe(0);
  });

  it('cancelled (the screen closed) while waiting: not sent, then or later; no timer left', async () => {
    const t = await setup();
    const done = t.browser.newSession();
    t.cancel.cancel();
    await done;
    expect(t.browser.state.error).toBe(CANCELLED);
    expect(t.time.alive()).toBe(0);
    await pump();
    expect(t.newSessions()).toEqual([]);
    expect(t.closed).toEqual([]);
  });

  it('sent, and the connection drops before the answer: the outcome is unknown and the tab is read again', async () => {
    const t = await setup();
    // A list read makes the session live.
    await t.browser.load();
    expect(t.link.conversation.view.status).toBe('live');
    const reload = jest.spyOn(t.link, 'reload');
    const done = t.browser.newSession();
    // Sent at once (the session is live); the answer never comes.
    expect(t.newSessions()).toHaveLength(1);
    t.relay.conn().drop('gone');
    await done;
    expect(t.browser.state.error).toBe('The outcome is unknown (connection closed): this tab’s conversation may or may not have changed; it is being read again.');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(t.closed).toEqual([]);
    expect(t.time.alive()).toBe(0);
  });

  it('two rapid calls send one new_session and close the screen once', async () => {
    const t = await setup();
    await pump();
    const first = t.browser.newSession();
    const second = t.browser.newSession();
    await Promise.all([first, second]);
    await pump();
    expect(t.newSessions()).toHaveLength(1);
    expect(t.closed).toEqual(['closed']);
    expect(t.time.alive()).toBe(0);
  });

  it('two rapid calls while the session is not live yet: one waits, and a call after it failed may try again', async () => {
    const t = await setup();
    const first = t.browser.newSession();
    const second = t.browser.newSession();
    t.time.fire(WRITE_LIVE_LIMIT_MS);
    await Promise.all([first, second]);
    expect(t.browser.state.error).toBe(NOT_LIVE);
    expect(t.newSessions()).toEqual([]);
    expect(t.time.alive()).toBe(0);
    // The guard is released: a later call goes out once the session is live.
    await pump();
    await t.browser.newSession();
    await pump();
    expect(t.newSessions()).toHaveLength(1);
    expect(t.closed).toEqual(['closed']);
  });

  it('live: sent at once, and it closes', async () => {
    const t = await setup();
    await pump();
    await t.browser.newSession();
    await pump();
    expect(t.newSessions()).toHaveLength(1);
    expect(t.closed).toEqual(['closed']);
    expect(t.time.alive()).toBe(0);
  });
});

import { DesktopLink, WRITE_LIVE_LIMIT_MS, WriteCancel } from '../../controls/desktopLink';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import type { Clock } from '../../relay/clock';
import { DesktopRequestError } from '../../relay/desktop';
import { RelayRequestError } from '../../relay/errors';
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
  const alive = () => timers.filter(Boolean).length;
  return { clock, fire, alive };
}

const live: { stop(): void }[] = [];
afterEach(() => {
  resetLanguageForTest();
  for (const item of live.splice(0)) item.stop();
});

const OTHER: SavedSession = { id: 'ps-2', name: 'Other', firstMessage: 'retries', project: 'shop', modified: 1, messageCount: 2, current: false } as unknown as SavedSession;

async function setup() {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  await pump();
  const time = manualClock();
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

describe('a switch whose answer is lost', () => {
  async function switching() {
    const t = await setup();
    await t.browser.load();
    const reload = jest.spyOn(t.link, 'reload');
    const attaches = () => t.relay.sent('attach').length;
    const before = attaches();
    return { ...t, reload, reattached: () => attaches() - before };
  }

  it('is unknown: the session is read again once connected, and the sheet stays with why', async () => {
    const t = await switching();
    t.browser.open(OTHER);
    expect(t.desktop('switch_session')).toHaveLength(1);
    t.relay.conn().drop('gone');
    await pump();
    expect(t.browser.state).toMatchObject({
      opening: null,
      error: 'The outcome is unknown (connection closed): this tab’s conversation may or may not have changed; it is being read again.',
    });
    expect(t.reload).toHaveBeenCalledTimes(1);
    expect(t.closed).toEqual([]);
    t.relay.client.reconnectNow();
    await pump();
    expect(t.reattached()).toBe(1);
  });

  it('while still connected: the session is attached again at once', async () => {
    const t = await switching();
    jest.spyOn(t.link, 'write').mockRejectedValue(new RelayRequestError('switch_session timed out', 'timeout'));
    t.browser.open(OTHER);
    await pump();
    expect(t.reattached()).toBe(1);
    expect(t.closed).toEqual([]);
  });

  it('a new_session unanswered while still connected attaches it again too', async () => {
    const t = await switching();
    jest.spyOn(t.link, 'commandWrite').mockRejectedValue(new RelayRequestError('request timed out', 'timeout'));
    await t.browser.newSession();
    await pump();
    expect(t.reattached()).toBe(1);
  });

  it('a refusal, or a request never sent, reads nothing again', async () => {
    const t = await switching();
    const write = jest.spyOn(t.link, 'write');
    for (const error of [new DesktopRequestError('No such session', 'not_found'), new RelayRequestError('not connected', 'not-connected')]) {
      write.mockRejectedValueOnce(error);
      t.browser.open(OTHER);
      await pump();
      expect(t.browser.state.error).toBeTruthy();
    }
    jest.spyOn(t.link, 'commandWrite').mockRejectedValue(new RelayRequestError('no', 'host'));
    await t.browser.newSession();
    expect(t.reload).not.toHaveBeenCalled();
    expect(t.reattached()).toBe(0);
  });
});

describe('another switch under way', () => {
  const SWITCHING = new DesktopRequestError('A session switch is in progress; retry after it answers', 'session_switching');

  it.each([
    ['en', 'This session is changing its conversation. Try again once it shows.'],
    ['es', 'Esta sesión está cambiando de conversación. Inténtalo de nuevo cuando aparezca.'],
  ] as const)('says so in %s for a switch and for the list, and nothing is read again', async (language, text) => {
    const t = await setup();
    await pump();
    setLanguageForTest(language);
    const reload = jest.spyOn(t.link, 'reload');
    jest.spyOn(t.link, 'write').mockRejectedValue(SWITCHING);
    t.browser.open(OTHER);
    await pump();
    expect(t.browser.state).toMatchObject({ opening: null, error: text });
    jest.spyOn(t.link, 'request').mockRejectedValue(SWITCHING);
    await t.browser.load();
    expect(t.browser.state.error).toBe(text);
    expect(reload).not.toHaveBeenCalled();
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
    await t.browser.load();
    expect(t.link.conversation.view.status).toBe('live');
    const reload = jest.spyOn(t.link, 'reload');
    const done = t.browser.newSession();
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

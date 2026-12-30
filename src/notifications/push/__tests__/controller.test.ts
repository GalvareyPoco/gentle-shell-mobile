import { waitFor } from '@testing-library/react-native';

import { MemoryStorage } from '../../../machines/store';
import { FakeClock } from '../../../testing/fakeClock';
import { flush } from '../../../testing/relayHarness';
import { themeChanged, themeNow } from '../../../theme/store';
import { notificationColor, pillColor } from '../../look';
import type { TapTarget } from '../../notifier';
import { PUSH_KEY, PhonePush, type PushOptions } from '../controller';
import { ENDPOINT, FakeUnifiedPush, KEYS, NTFY, fakeFleet, fakeHttp, fakeLinking, machineView, type Seen } from '../../../testing/notifications/push/fakes';

const ADDRESS = 'https://box.tail1.ts.net/';
const API = 'https://box.tail1.ts.net/api/push';

function setup(options: { respond?: Parameters<typeof fakeHttp>[0]; stored?: object; allowed?: boolean; extra?: Partial<PushOptions> } = {}) {
  const native = new FakeUnifiedPush();
  const net = fakeHttp(options.respond);
  const storage = new MemoryStorage();
  if (options.stored) void storage.setItem(PUSH_KEY, JSON.stringify(options.stored));
  const fleet = fakeFleet([machineView('m1', 'box.tail1.ts.net'), machineView('m2', 'lab.tail1.ts.net', { via: 'box' })]);
  const asked: string[] = [];
  const taps: TapTarget[] = [];
  const clock = new FakeClock();
  const push = new PhonePush({
    native,
    storage,
    http: net.http,
    fleet,
    permission: async () => (asked.push('permission'), options.allowed ?? true),
    onTap: (t) => taps.push(t),
    endpointTimeoutMs: 20,
    clock,
    ...options.extra,
  });
  const kept = async () => JSON.parse((await storage.getItem(PUSH_KEY)) ?? 'null') as unknown;
  return { native, net, storage, push, asked, taps, kept, fleet, clock };
}

const on = { machineId: 'm1', address: ADDRESS, distributor: NTFY.id };

describe('turning push on', () => {
  it('reads the machine, registers with the distributor and subscribes the endpoint with this phone’s keys', async () => {
    const t = setup();
    await t.push.start();
    expect(t.push.state()).toMatchObject({ distributors: [NTFY], enabled: false, error: null });
    await t.push.enable(on);
    expect(t.asked).toEqual(['permission']);
    expect(t.net.short()).toEqual([
      ['GET', API, undefined],
      ['POST', API, { subscribe: { endpoint: ENDPOINT, keys: KEYS } }],
    ]);
    expect(t.net.requests[1].headers['Content-Type']).toBe('application/json');
    expect(t.native.calls).toEqual(['register io.heckel.ntfy m1']);
    expect(t.push.state()).toMatchObject({ enabled: true, busy: false, endpoint: ENDPOINT, machineId: 'm1', address: ADDRESS, distributor: NTFY.id, error: null });
    expect(await t.kept()).toEqual({ enabled: true, machineId: 'm1', address: ADDRESS, distributor: NTFY.id, endpoint: ENDPOINT });
    t.push.stop();
  });

  it('gives the notifications the theme’s accent, the channel and the app’s link scheme', async () => {
    const t = setup();
    await t.push.start();
    await t.push.enable(on);
    expect(t.native.look).toMatchObject({ color: expect.stringMatching(/^#[0-9a-f]{6}$/), channel: 'Sessions', scheme: 'gentlemobile' });
    t.push.stop();
  });

  it('gives them the new accent as soon as the theme changes, with push off, until stopped', async () => {
    const { version: _version, ...before } = themeNow();
    const t = setup();
    themeChanged({ ...before, theme: 'Gentle' });
    await t.push.start();
    expect(t.native.look?.color).toBe(notificationColor('Gentle'));
    expect(notificationColor('Clay')).not.toBe(notificationColor('Gentle'));
    themeChanged({ ...before, theme: 'Koi Pond' });
    expect(t.native.look).toMatchObject({ color: pillColor('Koi Pond'), accent: notificationColor('Koi Pond') });
    themeChanged({ ...before, theme: 'Clay' });
    expect(t.native.look).toMatchObject({ color: notificationColor('Clay'), accent: notificationColor('Clay'), channel: 'Sessions', scheme: 'gentlemobile' });
    expect(t.native.calls).toEqual([]);
    t.push.stop();
    themeChanged({ ...before, theme: 'Gentle' });
    expect(t.native.look?.color).toBe(notificationColor('Clay'));
    themeChanged(before);
  });

  it('without a distributor, says so and asks nothing', async () => {
    const t = setup();
    t.native.list = [];
    await t.push.start();
    await t.push.enable(on);
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'no-distributor' } });
    expect(t.net.requests).toEqual([]);
    expect(t.native.calls).toEqual([]);
    expect(await t.kept()).toBeNull();
    t.push.stop();
  });

  it('denied the notification permission, stays off', async () => {
    const t = setup({ allowed: false });
    await t.push.start();
    await t.push.enable(on);
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'denied' } });
    expect(t.net.requests).toEqual([]);
    expect(t.native.calls).toEqual([]);
    t.push.stop();
  });

  it.each([
    ['unreachable (phone access off, or no tailscale serve)', 'network' as const, { kind: 'web-off' }],
    ['answered by tailscale serve with nothing behind it', { status: 502 }, { kind: 'web-off' }],
    ['not served there', { status: 404, body: { error: 'not found' } }, { kind: 'web-off' }],
    ['refused (not the owner)', { status: 403, body: { error: "me@x is not this machine's owner in Tailscale" } }, { kind: 'refused', why: "me@x is not this machine's owner in Tailscale" }],
    ['without notifications', { status: 503, body: { error: 'notifications are not available' } }, { kind: 'unavailable' }],
  ])('when the machine is %s, says it and registers nothing', async (_name, answer, error) => {
    const t = setup({ respond: () => answer });
    await t.push.start();
    await t.push.enable(on);
    expect(t.push.state()).toMatchObject({ enabled: false, busy: false, error });
    expect(t.native.calls).toEqual([]);
    expect(await t.kept()).toBeNull();
    t.push.stop();
  });

  it('refuses an endpoint that is not https (the machine sends only there) and unregisters', async () => {
    const t = setup();
    t.native.answer = { endpoint: 'http://ntfy.home/upX?up=1' };
    await t.push.start();
    await t.push.enable(on);
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'not-https' } });
    expect(t.net.short()).toEqual([['GET', API, undefined]]);
    expect(t.native.calls).toEqual(['register io.heckel.ntfy m1', 'unregister']);
    t.push.stop();
  });

  it('when the distributor fails the registration, says it and unregisters', async () => {
    const t = setup();
    t.native.answer = 'failed';
    await t.push.start();
    await t.push.enable(on);
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'no-endpoint' } });
    expect(t.native.calls).toEqual(['register io.heckel.ntfy m1', 'unregister']);
    t.push.stop();
  });

  it('when the distributor never answers, waits its time, then says it and unregisters', async () => {
    const t = setup();
    t.native.answer = 'silent';
    await t.push.start();
    const enabling = t.push.enable(on);
    await waitFor(() => expect(t.clock.pending).toBe(1));
    t.clock.advance(19);
    await flush();
    expect(t.push.state()).toMatchObject({ busy: true, error: null });
    t.clock.advance(1);
    await enabling;
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'no-endpoint' } });
    expect(t.native.calls).toEqual(['register io.heckel.ntfy m1', 'unregister']);
    t.push.stop();
  });

  it('without a clock, waits for the endpoint on the system’s timers', async () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    try {
      const t = setup({ extra: { clock: undefined } });
      await t.push.start();
      await t.push.enable(on);
      expect(set).toHaveBeenCalledWith(expect.any(Function), 20);
      expect(t.push.state()).toMatchObject({ enabled: true, endpoint: ENDPOINT });
      t.push.stop();
    } finally {
      set.mockRestore();
    }
  });

  it('when the machine refuses the subscription, says why and unregisters', async () => {
    const t = setup({ respond: (r: Seen) => (r.method === 'GET' ? { status: 200, body: { key: 'k', subscribed: false } } : { status: 400, body: { error: 'the endpoint must be an https URL' } }) });
    await t.push.start();
    await t.push.enable(on);
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'rejected', why: 'the endpoint must be an https URL' } });
    expect(t.native.calls).toEqual(['register io.heckel.ntfy m1', 'unregister']);
    expect(await t.kept()).toBeNull();
    t.push.stop();
  });

  it('refuses an address that is not https', async () => {
    const t = setup();
    await t.push.start();
    await t.push.enable({ ...on, address: 'http://box.tail1.ts.net/' });
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'no-address' } });
    expect(t.net.requests).toEqual([]);
    t.push.stop();
  });
});

describe('turning push off', () => {
  it('unsubscribes the endpoint at the machine, unregisters, and keeps it off', async () => {
    const t = setup();
    await t.push.start();
    await t.push.enable(on);
    await t.push.disable();
    expect(t.net.short().slice(2)).toEqual([['POST', API, { unsubscribe: ENDPOINT }]]);
    expect(t.native.calls).toEqual(['register io.heckel.ntfy m1', 'unregister']);
    expect(t.push.state()).toMatchObject({ enabled: false, endpoint: null, error: null });
    expect(await t.kept()).toEqual({ enabled: false, machineId: 'm1', address: ADDRESS, distributor: NTFY.id, endpoint: null });
    t.push.stop();
  });

  it('off even when the machine can’t be told, with a note that it drops this phone later', async () => {
    let reachable = true;
    const t = setup({ respond: (r) => (reachable ? (r.method === 'GET' ? { status: 200, body: { key: 'k', subscribed: false } } : { status: 200, body: { ok: true } }) : 'network') });
    await t.push.start();
    await t.push.enable(on);
    reachable = false;
    await t.push.disable();
    expect(t.native.calls).toEqual(['register io.heckel.ntfy m1', 'unregister']);
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'left-subscribed' } });
    t.push.stop();
  });
});

describe('a new endpoint', () => {
  it('from the distributor while on: the old one unsubscribed, the new one subscribed and kept', async () => {
    const t = setup();
    await t.push.start();
    await t.push.enable(on);
    t.native.newEndpoint('https://ntfy.sh/upNew?up=1');
    await flush();
    await flush();
    expect(t.net.short().slice(2)).toEqual([
      ['POST', API, { unsubscribe: ENDPOINT }],
      ['POST', API, { subscribe: { endpoint: 'https://ntfy.sh/upNew?up=1', keys: KEYS } }],
    ]);
    expect(t.push.state().endpoint).toBe('https://ntfy.sh/upNew?up=1');
    expect(await t.kept()).toMatchObject({ endpoint: 'https://ntfy.sh/upNew?up=1' });
    t.push.stop();
  });

  it('given while the app was closed: changed at the machine when the app starts', async () => {
    const t = setup({ stored: { enabled: true, machineId: 'm1', address: ADDRESS, distributor: NTFY.id, endpoint: ENDPOINT } });
    t.native.current = { distributor: NTFY.id, endpoint: 'https://ntfy.sh/upLater?up=1', keys: KEYS };
    await t.push.start();
    await flush();
    expect(t.net.short()).toEqual([
      ['POST', API, { unsubscribe: ENDPOINT }],
      ['POST', API, { subscribe: { endpoint: 'https://ntfy.sh/upLater?up=1', keys: KEYS } }],
    ]);
    expect(t.push.state()).toMatchObject({ enabled: true, endpoint: 'https://ntfy.sh/upLater?up=1' });
    t.push.stop();
  });

  it('the same as kept: nothing asked of the machine at start', async () => {
    const t = setup({ stored: { enabled: true, machineId: 'm1', address: ADDRESS, distributor: NTFY.id, endpoint: ENDPOINT } });
    t.native.current = { distributor: NTFY.id, endpoint: ENDPOINT, keys: KEYS };
    await t.push.start();
    await flush();
    expect(t.net.requests).toEqual([]);
    expect(t.push.state()).toMatchObject({ enabled: true, endpoint: ENDPOINT });
    t.push.stop();
  });
});

describe('the distributor drops this app', () => {
  it('while on: off, the old endpoint unsubscribed, with a note', async () => {
    const t = setup();
    await t.push.start();
    await t.push.enable(on);
    t.native.dropped();
    await flush();
    expect(t.net.short().slice(2)).toEqual([['POST', API, { unsubscribe: ENDPOINT }]]);
    expect(t.push.state()).toMatchObject({ enabled: false, endpoint: null, error: { kind: 'unregistered' } });
    expect(await t.kept()).toMatchObject({ enabled: false, endpoint: null });
    t.push.stop();
  });

  it('while the app was closed: off at start, with the note', async () => {
    const t = setup({ stored: { enabled: true, machineId: 'm1', address: ADDRESS, distributor: NTFY.id, endpoint: ENDPOINT } });
    await t.push.start();
    await flush();
    expect(t.push.state()).toMatchObject({ enabled: false, error: { kind: 'unregistered' } });
    expect(t.net.short()).toEqual([['POST', API, { unsubscribe: ENDPOINT }]]);
    t.push.stop();
  });
});

describe('without the native module (iOS, or a build without it)', () => {
  it('is unsupported and never asks anything', async () => {
    const t = setup({ extra: { native: null } });
    await t.push.start();
    await t.push.enable(on);
    expect(t.push.state()).toMatchObject({ supported: false, enabled: false });
    expect(t.net.requests).toEqual([]);
    expect(t.push.seen('a|waiting')).toBe(false);
    t.push.stop();
  });
});

describe('what was shown (dedupe with the local notifications)', () => {
  it('says nothing was shown while push is off, and marks nothing', async () => {
    const t = setup();
    await t.push.start();
    t.native.shown.add('s1|waiting');
    expect(t.push.seen('s1|waiting')).toBe(false);
    t.push.mark('s2|idle');
    expect(t.native.shown.has('s2|idle')).toBe(false);
    t.push.stop();
  });

  it('while on, reads and marks the shared record of shown notifications', async () => {
    const t = setup();
    await t.push.start();
    await t.push.enable(on);
    t.native.shown.add('s1|waiting');
    expect(t.push.seen('s1|waiting')).toBe(true);
    expect(t.push.seen('s1|idle')).toBe(false);
    t.push.mark('s2|idle');
    expect(t.native.shown.has('s2|idle')).toBe(true);
    t.push.stop();
  });
});

describe('tapping a pushed notification', () => {
  it('opens the session through the app’s link: the host itself, and a machine it lists', async () => {
    const linking = fakeLinking('gentlemobile://push?via=m1&machine=this&session=s1&title=Fix%20it');
    const t = setup({ extra: { linking } });
    await t.push.start();
    await flush();
    linking.open('gentlemobile://push?via=m1&machine=tailscale%3A%2F%2Flab.tail1.ts.net%3A47471&session=s2&title=Docs');
    linking.open('gentlemobile://push?via=m1&machine=ssh%3A%2F%2Felsewhere&session=s3&title=X');
    linking.open('gentlemobile://add?address=box.tail1.ts.net');
    expect(t.taps).toEqual([
      { machineId: 'm1', sessionId: 's1', title: 'Fix it' },
      { machineId: 'm2', sessionId: 's2', title: 'Docs' },
    ]);
    t.push.stop();
  });

  it('stops listening when stopped', async () => {
    const linking = fakeLinking();
    const t = setup({ extra: { linking } });
    await t.push.start();
    t.push.stop();
    linking.open('gentlemobile://push?via=m1&machine=this&session=s1&title=Fix');
    expect(t.taps).toEqual([]);
    expect(t.native.listening('onEndpoint')).toBe(0);
  });
});

import { DesktopLink, LinkDownError, LinkNotLiveError, WRITE_LIVE_LIMIT_MS, WriteCancelledError } from '../desktopLink';
import type { Clock } from '../../relay/clock';
import { parseConfigState, readConfig, StoreWriter, writeOutcome, type ConfigState } from '../../settings/desktopConfig';
import { fakeRelay, pump } from '../../testing/relayHarness';

function manualClock() {
  const timers: ({ fn: () => void; ms: number } | null)[] = [];
  const clock: Clock = {
    now: () => 0,
    setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1,
    clearTimeout: (handle) => {
      timers[handle as number] = null;
    },
  };
  /** Fire every pending timer of `ms`. */
  const fire = (ms: number) => {
    for (let i = 0; i < timers.length; i++) {
      const t = timers[i];
      if (t && t.ms === ms) {
        timers[i] = null;
        t.fn();
      }
    }
  };
  const pending = (ms: number) => timers.filter((t) => t && t.ms === ms).length;
  return { clock, fire, pending };
}

async function setup() {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/x', state: 'idle' }] });
  await pump();
  const time = manualClock();
  const link = new DesktopLink(relay.client, 's1', { clock: time.clock });
  const methods = () => relay.sent('desktop').map((m) => (JSON.parse(String(m.payload)) as { method: string }).method);
  return { relay, link, time, methods };
}

describe('DesktopLink.write: a bounded wait for a live session', () => {
  it('the limit is a few seconds', () => {
    expect(WRITE_LIVE_LIMIT_MS).toBe(5000);
  });

  it('not live within the limit: rejected as not reachable, never sent, not even once the session is live', async () => {
    const env = await setup();
    const result = env.link.write('apply_profile', { profile: 'deep', mode: 'session' }).then(
      () => 'sent',
      (error: unknown) => error,
    );
    // The session is still attaching: the limit passes first.
    env.time.fire(WRITE_LIVE_LIMIT_MS);
    const error = await result;
    expect(error).toBeInstanceOf(LinkNotLiveError);
    expect(String((error as Error).message)).toBe('the machine is not reachable: its session was not ready within 5 seconds, so nothing was sent');
    expect(writeOutcome(error)).toBe('refused');
    await pump();
    expect(env.link.conversation.view.status).toBe('live');
    expect(env.methods()).not.toContain('apply_profile');
    env.link.stop();
  });

  it('live within the limit: sent, and the limit’s timer is let go', async () => {
    const env = await setup();
    await env.link.request('get_profile_binding');
    const sent = env.link.write('clear_profile_binding');
    await pump();
    await sent;
    expect(env.methods()).toContain('clear_profile_binding');
    expect(env.time.pending(WRITE_LIVE_LIMIT_MS)).toBe(0);
    env.link.stop();
  });

  it('reconnecting after it was live: the same bound applies', async () => {
    const env = await setup();
    await env.link.request('get_profile_binding');
    (env.link.conversation as unknown as { update(patch: object): void }).update({ status: 'reconnecting' });
    const result = env.link.write('clear_profile_binding').then(
      () => 'sent',
      (error: unknown) => error,
    );
    env.time.fire(WRITE_LIVE_LIMIT_MS);
    expect(await result).toBeInstanceOf(LinkNotLiveError);
    (env.link.conversation as unknown as { update(patch: object): void }).update({ status: 'live' });
    await pump();
    expect(env.methods()).not.toContain('clear_profile_binding');
    env.link.stop();
  });
});

describe('stop() cancels every pending wait: nothing is sent afterwards (A5)', () => {
  it('a write waiting for the session: stopped, it is reported as not sent and never goes out once the session is live', async () => {
    const env = await setup();
    const result = env.link.write('apply_profile', { profile: 'deep', mode: 'session' }).then(
      () => 'sent',
      (error: unknown) => error,
    );
    env.link.stop();
    const error = await result;
    expect(error).toBeInstanceOf(WriteCancelledError);
    expect(String((error as Error).message)).toBe('the screen was closed before the session was ready, so nothing was sent');
    expect(writeOutcome(error)).toBe('refused');
    // The bound's timer is let go with it.
    expect(env.time.pending(WRITE_LIVE_LIMIT_MS)).toBe(0);
    await pump();
    expect(env.methods()).not.toContain('apply_profile');
  });

  it('a read waiting for the session settles too (not sent)', async () => {
    const env = await setup();
    const result = env.link.request('get_profile_binding').then(
      () => 'sent',
      (error: unknown) => error,
    );
    env.link.stop();
    expect(await result).toBeInstanceOf(LinkDownError);
    await pump();
    expect(env.methods()).not.toContain('get_profile_binding');
  });

  it('a write on a live session goes out at once: a stop right after it can no longer take it back (its answer may be lost: an unknown outcome, never "not sent")', async () => {
    const env = await setup();
    await env.link.request('get_profile_binding');
    const sent = env.link.write('clear_profile_binding').then(
      () => 'answered',
      (error: unknown) => error,
    );
    expect(env.methods()).toContain('clear_profile_binding');
    env.link.stop();
    await pump();
    const result = await sent;
    expect(result).not.toBeInstanceOf(WriteCancelledError);
    if (result !== 'answered') expect(writeOutcome(result)).toBe('unknown');
  });
});

describe('a store write re-checks its token when the link becomes live (A2)', () => {
  /** The persona store as read through the link, and a writer over it whose state the test can replace. */
  async function persona() {
    const env = await setup();
    const box: { state: ConfigState | null } = { state: null };
    await env.link.request('get_status');
    box.state = await readConfig(env.link, 'persona');
    const writer = new StoreWriter<'persona'>(env.link, () => box.state);
    // The session drops back to reconnecting: the next write waits for it.
    (env.link.conversation as unknown as { update(patch: object): void }).update({ status: 'reconnecting' });
    const goLive = () => (env.link.conversation as unknown as { update(patch: object): void }).update({ status: 'live' });
    return { ...env, box, writer, goLive };
  }

  it('the store was read again with a new revision while the write waited: not sent, "changed meanwhile; read it again"', async () => {
    const env = await persona();
    const sent = env.writer.write('persona', { mode: 'neutral' }, { kind: 'field' });
    env.relay.host.desktop.externalEdit('persona');
    env.box.state = await readConfigLive(env);
    env.goLive();
    expect(await sent).toEqual({ ok: false, kind: 'blocked', why: 'Nothing was written: the persona store changed meanwhile; read it again.' });
    await pump();
    expect(env.methods().filter((m) => m === 'set_config')).toEqual([]);
    expect(env.relay.host.desktop.configWrites).toEqual([]);
    expect(env.writer.locked).toBe(false);
    env.link.stop();
  });

  it('a re-read still in progress when the link becomes live: not sent', async () => {
    const env = await persona();
    const sent = env.writer.write('persona', { mode: 'neutral' }, { kind: 'field' });
    const reading = env.writer.read('persona', (s) => (env.box.state = s));
    env.goLive();
    expect(await sent).toMatchObject({ ok: false, kind: 'blocked', why: 'Nothing was written: the persona store changed meanwhile; read it again.' });
    await pump();
    await reading;
    expect(env.relay.host.desktop.configWrites).toEqual([]);
    env.link.stop();
  });

  it('the same state when the link becomes live: sent once', async () => {
    const env = await persona();
    const sent = env.writer.write('persona', { mode: 'neutral' }, { kind: 'field' });
    env.goLive();
    await pump();
    expect((await sent).ok).toBe(true);
    expect(env.relay.host.desktop.configWrites).toHaveLength(1);
    env.link.stop();
  });
});

/** Read the persona store over the fake host while the link waits (straight through the conversation). */
async function readConfigLive(env: { link: DesktopLink }): Promise<ConfigState> {
  const data = env.link.conversation.desktopRequest('get_config', { store: 'persona' });
  await pump();
  return parseConfigState(await data, 'persona');
}

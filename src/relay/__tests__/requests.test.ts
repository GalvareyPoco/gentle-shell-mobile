import type { ConversationRelay } from '../../conversation/relayPort';
import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, isSettled, silentRelay } from '../../testing/relayHarness';
import { RelayRequestError } from '../client';

const SHORT = { requestTimeoutMs: 5000 };

async function silent() {
  const clock = new FakeClock();
  const relay = await silentRelay({}, { clock, ...SHORT });
  return { ...relay, clock };
}

describe('answers are matched by id', () => {
  it('an opened answer goes to its open while unrelated sessions arrive', async () => {
    const relay = await silent();
    const first = relay.client.open('/home/me/shop');
    const firstSent = relay.last()!;
    expect(firstSent).toEqual({ type: 'open', id: expect.any(String), cwd: '/home/me/shop' });
    const second = relay.client.open('/tmp');
    const secondSent = relay.last()!;
    expect(secondSent.id).not.toEqual(firstSent.id);

    relay.conn().deliver({ type: 'sessions', sessions: [{ id: 's-9', title: 'other', state: 'idle' }] });
    expect(await isSettled(first)).toBe(false);
    relay.conn().deliver({ type: 'opened', id: secondSent.id, session: 's-2' });
    expect(await isSettled(first)).toBe(false);
    relay.conn().deliver({ type: 'opened', id: firstSent.id, session: 's-1' });

    await expect(first).resolves.toBe('s-1');
    await expect(second).resolves.toBe('s-2');
    expect(relay.client.sessions).toEqual([{ id: 's-9', title: 'other', state: 'idle' }]);
  });

  it('a folder answer goes to its browse', async () => {
    const relay = await silent();
    const answer = relay.client.browse('~');
    const sent = relay.last()!;
    expect(sent).toEqual({ type: 'browse', id: expect.any(String), path: '~' });
    relay.conn().deliver({ type: 'folder', id: sent.id, path: '/home/me', entries: [{ name: 'shop', dir: true, repo: true }] });
    await expect(answer).resolves.toEqual({ path: '/home/me', entries: [{ name: 'shop', dir: true, repo: true }] });
  });

  it('a request is {type:"request", session, id, command}, resolved with the whole response of its id', async () => {
    const relay = await silent();
    const answer = relay.client.request('s-1', { type: 'prompt', message: 'hi' });
    const sent = relay.last()!;
    expect(sent).toEqual({ type: 'request', session: 's-1', id: expect.any(String), command: { type: 'prompt', message: 'hi' } });

    const other = relay.client.request('s-1', { type: 'abort' });
    const otherId = relay.last()!.id;
    expect(otherId).not.toEqual(sent.id);

    relay.conn().deliver({ type: 'response', session: 's-1', id: otherId, record: { type: 'response', command: 'abort', success: true } });
    relay.conn().deliver({ type: 'response', session: 's-1', id: sent.id, record: { type: 'response', command: 'prompt', success: true } });
    await expect(answer).resolves.toEqual({
      type: 'response',
      session: 's-1',
      id: sent.id,
      record: { type: 'response', command: 'prompt', success: true },
    });
    await expect(other).resolves.toMatchObject({ id: otherId });
  });

  it('is what a conversation needs: RelayClient satisfies ConversationRelay as is', async () => {
    const relay = await connectedRelay();
    const port: ConversationRelay = relay.client;
    expect(typeof port.request).toBe('function');
  });
});

describe('timeouts, on the injected clock', () => {
  it('a browse the host never answers times out; a late answer changes nothing and the next one still works', async () => {
    const relay = await silent();
    const answer = relay.client.browse('/srv');
    relay.clock.advance(4999);
    expect(await isSettled(answer)).toBe(false);
    relay.clock.advance(1);
    await expect(answer).rejects.toMatchObject({ kind: 'timeout', message: 'browse timed out after 5000 ms' });

    const late = relay.last()!;
    relay.conn().deliver({ type: 'folder', id: late.id, path: '/srv', entries: [] });
    const next = relay.client.browse('/srv');
    const nextSent = relay.last()!;
    expect(nextSent.id).not.toEqual(late.id);
    relay.conn().deliver({ type: 'folder', id: nextSent.id, path: '/srv', entries: [] });
    await expect(next).resolves.toEqual({ path: '/srv', entries: [] });
  });

  it('a request the host never answers times out', async () => {
    const relay = await silent();
    const answer = relay.client.request('s-1', { type: 'prompt', message: 'hi' });
    relay.clock.advance(4999);
    expect(await isSettled(answer)).toBe(false);
    relay.clock.advance(1);
    await expect(answer).rejects.toMatchObject({ kind: 'timeout', message: 'request timed out after 5000 ms' });
  });

  it('`timeout: false` waits past the request timeout and resolves with its response', async () => {
    const relay = await silent();
    const answer = relay.client.request('s-1', { type: 'bash', command: 'sleep 60' }, { timeout: false });
    const id = relay.last()!.id;
    relay.clock.advance(60_000);
    expect(await isSettled(answer)).toBe(false);
    relay.conn().deliver({ type: 'response', session: 's-1', id, record: { type: 'response', command: 'bash', success: true, data: { exitCode: 0 } } });
    await expect(answer).resolves.toMatchObject({ id });
  });

  it('a request without a timer still fails when the connection is lost', async () => {
    const relay = await silent();
    const answer = relay.client.request('s-1', { type: 'bash', command: 'sleep 60' }, { timeout: false });
    relay.conn().drop('gone');
    await expect(answer).rejects.toMatchObject({ kind: 'closed' });
  });

  it('a request of a session this client detaches fails: the host drops it with the attachment (session.rs `Link::disconnect`)', async () => {
    const relay = await silent();
    const answer = relay.client.request('s-1', { type: 'bash', command: 'sleep 60' }, { timeout: false });
    const other = relay.client.request('s-2', { type: 'get_state' });
    const otherId = relay.last()!.id;
    void relay.client.detach('s-1').catch(() => undefined);
    await expect(answer).rejects.toMatchObject({ kind: 'closed' });
    relay.conn().deliver({ type: 'response', session: 's-2', id: otherId, record: { type: 'response', command: 'get_state', success: true } });
    await expect(other).resolves.toMatchObject({ id: otherId });
  });
});

describe('raw send', () => {
  it('sends answer, close and login_* messages as they are', async () => {
    const relay = await silent();
    const allowed = [
      { type: 'answer', session: 's1', id: 'q1', value: 'yes' },
      { type: 'close', session: 's1' },
      { type: 'login_open', id: 'gn-login-1' },
      { type: 'login_input', id: 'gn-login-1', request: { type: 'list' } },
      { type: 'login_close', id: 'gn-login-1' },
    ];
    for (const message of allowed) relay.client.send(message);
    expect(relay.wire()).toEqual(allowed);
  });

  it.each([
    ['a hand-built desktop message', { type: 'desktop', session: 's1', id: 'x', payload: '{"method":"set_config"}' }],
    ['a request', { type: 'request', session: 's1', id: 'x', command: { type: 'prompt', message: 'hi' } }],
    ['an open', { type: 'open', id: 'x', cwd: '/tmp' }],
    ['a message with no type', { session: 's1' }],
    ['a login-like type that is not login_*', { type: 'loginopen', id: 'x' }],
    ['a login_ name the app never sends', { type: 'login_foo', id: 'x' }],
    ['a host answer name (login_opened)', { type: 'login_opened', id: 'x' }],
    ['a bare login_', { type: 'login_', id: 'x' }],
    ['a login name with a suffix', { type: 'login_open_x', id: 'x' }],
    ['an upper-case login name', { type: 'LOGIN_OPEN', id: 'x' }],
  ])('refuses %s and sends nothing', async (_what, message) => {
    const relay = await silent();
    let error: unknown = null;
    try {
      relay.client.send(message);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(RelayRequestError);
    expect((error as RelayRequestError).kind).toBe('unsupported');
    expect(relay.wire()).toEqual([]);
  });

  it('reads the type once and sends a plain copy, so a getter cannot turn it into another message after the check', async () => {
    const relay = await silent();
    let reads = 0;
    const message = {
      session: 's1',
      id: 'q1',
      get type() {
        reads += 1;
        return reads === 1 ? 'answer' : 'desktop';
      },
    };
    Object.defineProperty(message, 'type', { enumerable: true });
    relay.client.send(message);
    expect(reads).toBe(1);
    expect(relay.wire()).toHaveLength(1);
    const sent = relay.wire()[0];
    expect(sent).not.toBe(message);
    expect(Object.getOwnPropertyDescriptor(sent, 'type')).toMatchObject({ value: 'answer' });
    expect(sent).toEqual({ session: 's1', id: 'q1', type: 'answer' });
    expect(reads).toBe(1);
  });

  it('a getter that says desktop on the first read is refused and nothing is sent', async () => {
    const relay = await silent();
    let reads = 0;
    const message = {
      get type() {
        reads += 1;
        return reads === 1 ? 'desktop' : 'answer';
      },
    };
    Object.defineProperty(message, 'type', { enumerable: true });
    expect(() => relay.client.send(message)).toThrow(RelayRequestError);
    expect(reads).toBe(1);
    expect(relay.wire()).toEqual([]);
  });

  it('sends a deep plain copy: a getter inside the payload is read once, when copied, never again', async () => {
    const relay = await silent();
    let reads = 0;
    const request = {
      get type() {
        reads += 1;
        return reads === 1 ? 'list' : 'logout';
      },
    };
    relay.client.send({ type: 'login_input', id: 'gn-login-1', request });
    expect(reads).toBe(1);
    expect(relay.wire()).toHaveLength(1);
    const sent = relay.wire()[0];
    expect(sent.request).not.toBe(request);
    expect(Object.getOwnPropertyDescriptor(sent.request, 'type')).toMatchObject({ value: 'list' });
    expect(sent).toEqual({ type: 'login_input', id: 'gn-login-1', request: { type: 'list' } });
    expect(reads).toBe(1);
  });

  it('the copy is JSON-safe and shares nothing with the message', async () => {
    const relay = await silent();
    const value = ['a', { x: 1, at: new Date(0) }];
    relay.client.send({ type: 'answer', session: 's1', id: 'q1', value, skipped: undefined });
    const sent = relay.wire()[0];
    expect(sent).toStrictEqual(JSON.parse(JSON.stringify(sent)));
    expect(sent).toStrictEqual({ type: 'answer', session: 's1', id: 'q1', value: ['a', { x: 1, at: '1970-01-01T00:00:00.000Z' }] });
    expect(sent.value).not.toBe(value);
    expect((sent.value as unknown[])[1]).not.toBe(value[1]);
    value.push('later');
    expect(sent.value).toHaveLength(2);
  });

  it('copies only own enumerable fields', async () => {
    const relay = await silent();
    const message = Object.create({ inherited: 'no' }) as Record<string, unknown>;
    message.type = 'close';
    message.session = 's1';
    Object.defineProperty(message, 'hidden', { value: 'no', enumerable: false });
    relay.client.send(message);
    expect(Object.keys(relay.wire()[0])).toEqual(['type', 'session']);
    expect(relay.wire()[0]).toEqual({ type: 'close', session: 's1' });
  });
});

describe('a request never carries a /gentle:desktop prompt', () => {
  it.each([
    ['a prompt', { type: 'prompt', message: '/gentle:desktop {"method":"set_config"}' }],
    ['a prompt with leading space', { type: 'prompt', message: '  \n/gentle:desktop x' }],
    ['a steer', { type: 'steer', message: '/gentle:desktop x' }],
    ['a follow-up', { type: 'follow_up', message: '/gentle:desktop' }],
    ['upper case', { type: 'prompt', message: '/GENTLE:DESKTOP x' }],
    ['mixed case', { type: 'prompt', message: '/Gentle:Desktop x' }],
    ['a leading NEL (U+0085)', { type: 'prompt', message: '\u0085/gentle:desktop x' }],
    ['a leading BOM (U+FEFF)', { type: 'prompt', message: '\uFEFF/gentle:desktop x' }],
    ['a leading no-break space', { type: 'prompt', message: '\u00A0/gentle:desktop x' }],
    ['leading Unicode spaces and separators', { type: 'prompt', message: '\u2028\u3000\u2003\u0085\uFEFF/GENTLE:desktop x' }],
  ])('refuses %s starting with /gentle:desktop and sends nothing, leaving no timer behind', async (_what, command) => {
    const relay = await silent();
    const timers = relay.clock.pending;
    await expect(relay.client.request('s1', command)).rejects.toMatchObject({ name: 'RelayRequestError', kind: 'unsupported' });
    expect(relay.wire()).toEqual([]);
    expect(relay.clock.pending).toBe(timers);
  });

  it('reads the message once and sends a command whose message is that same value', async () => {
    const relay = await silent();
    let reads = 0;
    const command = {
      type: 'prompt',
      get message() {
        reads += 1;
        return reads === 1 ? 'hello' : '/gentle:desktop {"method":"set_config"}';
      },
    };
    void relay.client.request('s1', command).catch(() => undefined);
    expect(reads).toBe(1);
    expect(relay.wire()).toHaveLength(1);
    const sent = relay.wire()[0].command as Record<string, unknown>;
    expect(Object.getOwnPropertyDescriptor(sent, 'message')).toMatchObject({ value: 'hello' });
    expect(sent).toEqual({ type: 'prompt', message: 'hello' });
    expect(reads).toBe(1);
  });

  it('a message that reads as /gentle:desktop first is refused, read once, and nothing is sent', async () => {
    const relay = await silent();
    let reads = 0;
    const command = {
      type: 'prompt',
      get message() {
        reads += 1;
        return reads === 1 ? '/gentle:desktop x' : 'hello';
      },
    };
    await expect(relay.client.request('s1', command)).rejects.toMatchObject({ name: 'RelayRequestError', kind: 'unsupported' });
    expect(reads).toBe(1);
    expect(relay.wire()).toEqual([]);
  });

  it('still sends an ordinary prompt, and one that names /gentle:desktop later in its text, each with its timer', async () => {
    const relay = await silent();
    const timers = relay.clock.pending;
    void relay.client.request('s1', { type: 'prompt', message: 'what does /gentle:desktop do?' }).catch(() => undefined);
    void relay.client.request('s1', { type: 'prompt', message: '/review' }).catch(() => undefined);
    expect(relay.wire().map((m) => (m.command as { message: string }).message)).toEqual(['what does /gentle:desktop do?', '/review']);
    expect(relay.clock.pending).toBe(timers + 2);
  });

  it('compares ASCII case only: a non-ASCII letter that lowers to k is not the desktop prompt', async () => {
    const relay = await silent();
    // U+212A KELVIN SIGN lowers to "k" in Unicode, but the host compares ASCII case only.
    void relay.client.request('s1', { type: 'prompt', message: '/gentle:des\u212Atop x' }).catch(() => undefined);
    expect(relay.wire()).toHaveLength(1);
  });
});

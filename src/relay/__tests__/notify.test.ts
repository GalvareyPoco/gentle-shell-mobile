import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, flush } from '../../testing/relayHarness';
import { RelayRequestError } from '../client';
import type { FakeNotifyOptions } from '../fakeNotify';
import { checkNotifyMessage, isNtfyUrl, NotifyMessageRefused, parseNotifyStatus, parseNotifyTested, readNtfySetting } from '../notify';

const TOKEN = 'tk_s3cr3t-Token';
const URL = 'https://ntfy.sh/gentle-x1';

function connected(notify: FakeNotifyOptions = {}, clock?: FakeClock) {
  return connectedRelay({ sessions: [], notify }, { clock });
}

/** Every console call's arguments, as text. */
function watchConsole() {
  const seen: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
    jest.spyOn(console, name).mockImplementation((...args: unknown[]) => {
      seen.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack ?? ''}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    }),
  );
  return { seen, restore: () => spies.forEach((s) => s.mockRestore()) };
}

/** The error a call threw, synchronously. */
function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  return null;
}

describe('ntfy settings (relay.rs NtfySetting::parse, is_ntfy_url)', () => {
  it.each([
    ['https://ntfy.sh/gentle-x1', true],
    ['https://ntfy.example.com/a/b?x=1', true],
    ['https://ntfy.sh//topic/', true],
    ['http://ntfy.sh/topic', false],
    ['https://ntfy.sh/', false],
    ['https://ntfy.sh', false],
    ['https://ntfy.sh/?q=1', false],
    ['https:///topic', false],
    ['https://me:pw@ntfy.sh/topic', false],
    ['https://ntfy.sh/topic#frag', false],
    ['https://ntfy.sh/to pic', false],
    ['https://ntfy.sh/tópico', false],
    [`https://ntfy.sh/${'a'.repeat(2048 - 'https://ntfy.sh/'.length)}`, true],
    [`https://ntfy.sh/${'a'.repeat(2049 - 'https://ntfy.sh/'.length)}`, false],
  ])('%s is a topic URL: %s', (url, ok) => {
    expect(isNtfyUrl(url)).toBe(ok);
  });

  it('trims the URL and the token; an empty token sends none; a token left out keeps the server’s', () => {
    expect(readNtfySetting({ url: `  ${URL} ` })).toEqual({ setting: { url: URL } });
    expect(readNtfySetting({ url: URL, token: `  ${TOKEN}\n` })).toEqual({ setting: { url: URL, token: TOKEN } });
    expect(readNtfySetting({ url: URL, token: '   ' })).toEqual({ setting: { url: URL, token: null } });
    expect(readNtfySetting({ url: URL, token: null })).toEqual({ setting: { url: URL, token: null } });
  });

  it('refuses a token with spaces or past 256 characters, naming the field only', () => {
    expect(readNtfySetting({ url: URL, token: 'tk with space' })).toEqual({ refused: 'token' });
    expect(readNtfySetting({ url: URL, token: 'x'.repeat(257) })).toEqual({ refused: 'token' });
    expect(readNtfySetting({ url: URL, token: 'x'.repeat(256) })).toEqual({ setting: { url: URL, token: 'x'.repeat(256) } });
    expect(readNtfySetting({ url: 'ntfy.sh/x', token: TOKEN })).toEqual({ refused: 'url' });
  });

  it('reads `notify` and `notify_tested` as relay.rs does', () => {
    expect(parseNotifyStatus({ type: 'notify', ntfy: null, pushPhones: 2 })).toEqual({ ntfy: null, pushPhones: 2 });
    expect(parseNotifyStatus({ type: 'notify', ntfy: { url: URL, tokenSet: true }, pushPhones: 0 })).toEqual({ ntfy: { url: URL, tokenSet: true }, pushPhones: 0 });
    expect(parseNotifyStatus({ type: 'notify', ntfy: null })).toBeNull();
    expect(parseNotifyStatus({ type: 'notify', ntfy: { tokenSet: true }, pushPhones: 0 })).toBeNull();
    expect(parseNotifyTested({ type: 'notify_tested', channel: 'ntfy', ok: true, error: null })).toEqual({ channel: 'ntfy', error: null });
    expect(parseNotifyTested({ type: 'notify_tested', channel: 'ntfy', ok: false, error: 'ntfy answered 403: forbidden' })).toEqual({ channel: 'ntfy', error: 'ntfy answered 403: forbidden' });
    expect(parseNotifyTested({ type: 'notify_tested', channel: 'mail', ok: true })).toBeNull();
  });
});

// Every shape the server takes, and every malformed one.
describe('the notify barrier', () => {
  it.each([
    ['a status read', { type: 'notify' }],
    ['ntfy off', { type: 'notify', ntfy: null }],
    ['a URL, the token kept', { type: 'notify', ntfy: { url: URL } }],
    ['a URL and a token', { type: 'notify', ntfy: { url: URL, token: TOKEN } }],
    ['a 256-character token', { type: 'notify', ntfy: { url: URL, token: 'a'.repeat(256) } }],
    ['a URL, no token', { type: 'notify', ntfy: { url: URL, token: null } }],
    ['a test through ntfy', { type: 'notify_test', channel: 'ntfy' }],
  ])('lets through %s', (_what, message) => {
    expect(() => checkNotifyMessage(message)).not.toThrow();
  });

  it.each([
    ['extra top field', { type: 'notify', ntfy: { url: URL }, extra: 1 }],
    ['extra with read', { type: 'notify', id: 'x' }],
    ['extra ntfy field', { type: 'notify', ntfy: { url: URL, topic: 'x' } }],
    ['extra ntfy field beside a token', { type: 'notify', ntfy: { url: URL, token: TOKEN, extra: 1 } }],
    ['own __proto__ key', JSON.parse('{"type":"notify","__proto__":{"a":1}}')],
    ['own __proto__ in ntfy', JSON.parse('{"type":"notify","ntfy":{"url":"' + URL + '","__proto__":{"a":1}}}')],
    ['constructor key', { type: 'notify', ntfy: { url: URL, constructor: 'x' } }],
    ['http', { type: 'notify', ntfy: { url: 'http://ntfy.sh/x' } }],
    ['no topic', { type: 'notify', ntfy: { url: 'https://ntfy.sh/' } }],
    ['creds', { type: 'notify', ntfy: { url: 'https://u:p@ntfy.sh/x' } }],
    ['fragment', { type: 'notify', ntfy: { url: URL + '#f' } }],
    ['space', { type: 'notify', ntfy: { url: URL + ' x' } }],
    ['untrimmed url', { type: 'notify', ntfy: { url: ' ' + URL } }],
    ['newline url', { type: 'notify', ntfy: { url: URL + '\n' } }],
    ['non-ascii url', { type: 'notify', ntfy: { url: 'https://ntfy.sh/é' } }],
    ['long url', { type: 'notify', ntfy: { url: 'https://ntfy.sh/' + 'a'.repeat(2040) } }],
    ['token with space', { type: 'notify', ntfy: { url: URL, token: 'with space' } }],
    ['token 257', { type: 'notify', ntfy: { url: URL, token: 'a'.repeat(257) } }],
    ['token non-ascii', { type: 'notify', ntfy: { url: URL, token: 'tókén' } }],
    ['token crlf', { type: 'notify', ntfy: { url: URL, token: 'a\r\nX: y' } }],
    ['token number', { type: 'notify', ntfy: { url: URL, token: 5 } }],
    ['token undefined', { type: 'notify', ntfy: { url: URL, token: undefined } }],
    ['ntfy string', { type: 'notify', ntfy: URL }],
    ['ntfy off as a word', { type: 'notify', ntfy: 'off' }],
    ['ntfy array', { type: 'notify', ntfy: [URL] }],
    ['ntfy undefined', { type: 'notify', ntfy: undefined }],
    ['test push', { type: 'notify_test', channel: 'push' }],
    ['test none', { type: 'notify_test' }],
    ['test extra', { type: 'notify_test', channel: 'ntfy', x: 1 }],
    ['test with an id', { type: 'notify_test', channel: 'ntfy', id: '1' }],
    ['test moshi', { type: 'notify_test', channel: 'moshi' }],
    ['an answer type', { type: 'notify_tested' }],
    ['a tool message', { type: 'exec', argv: ['ls'] }],
  ])('refuses %s', (_what, message) => {
    expect(() => checkNotifyMessage(message as never)).toThrow(NotifyMessageRefused);
  });

  it('never words a refusal with the token', () => {
    const error = thrown(() => checkNotifyMessage({ type: 'notify', ntfy: { url: URL, token: `${TOKEN} x` } }));
    expect(error).toBeInstanceOf(NotifyMessageRefused);
    expect(String((error as Error).message)).not.toContain(TOKEN);
  });
});

describe('the notify requests at the wire', () => {
  it('reads how the channels stand', async () => {
    const relay = await connected({ pushPhones: 1 });
    await expect(relay.client.notifyStatus()).resolves.toEqual({ ntfy: null, pushPhones: 1 });
    expect(relay.sent('notify')).toEqual([{ type: 'notify' }]);
    relay.client.close();
  });

  it('sets ntfy with a token, which comes back only as tokenSet; left out, the token is kept; null turns ntfy off', async () => {
    const relay = await connected();
    const set = await relay.client.setNtfy({ url: URL, token: TOKEN });
    expect(set).toEqual({ ntfy: { url: URL, tokenSet: true }, pushPhones: 0 });
    expect(JSON.stringify(set)).not.toContain(TOKEN);
    expect(relay.host.notify.ntfy).toEqual({ url: URL, token: TOKEN });
    await expect(relay.client.setNtfy({ url: URL })).resolves.toEqual({ ntfy: { url: URL, tokenSet: true }, pushPhones: 0 });
    await expect(relay.client.setNtfy(null)).resolves.toEqual({ ntfy: null, pushPhones: 0 });
    expect(relay.sent('notify')).toEqual([
      { type: 'notify', ntfy: { url: URL, token: TOKEN } },
      { type: 'notify', ntfy: { url: URL } },
      { type: 'notify', ntfy: null },
    ]);
    relay.client.close();
  });

  it('refuses an invalid setting before sending, without the token in the error', async () => {
    const relay = await connected();
    for (const bad of [{ url: 'http://ntfy.sh/x', token: TOKEN }, { url: URL, token: `${TOKEN} with space` }]) {
      const error = await relay.client.setNtfy(bad).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NotifyMessageRefused);
      expect((error as Error).message).not.toContain(TOKEN);
    }
    expect(relay.sent('notify')).toEqual([]);
    expect(relay.host.notify.ntfy).toBeNull();
    relay.client.close();
  });

  it('sends a test through ntfy and hears how it went', async () => {
    const relay = await connected({ ntfy: { url: URL, token: TOKEN } });
    await expect(relay.client.notifyTest()).resolves.toBeUndefined();
    expect(relay.sent('notify_test')).toEqual([{ type: 'notify_test', channel: 'ntfy' }]);
    relay.host.notify.testError = 'ntfy answered 403: forbidden';
    const error = await relay.client.notifyTest().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RelayRequestError);
    expect((error as RelayRequestError).message).toBe('ntfy answered 403: forbidden');
    expect((error as RelayRequestError).kind).toBe('host');
    relay.client.close();
  });

  it('reports the owner-only refusal (no id on the error) to the request that caused it', async () => {
    const relay = await connected({ owner: false });
    const read = await relay.client.notifyStatus().catch((e: unknown) => e);
    expect(read).toBeInstanceOf(RelayRequestError);
    expect((read as RelayRequestError).message).toBe("only this machine's owner may change its notifications");
    const test = await relay.client.notifyTest().catch((e: unknown) => e);
    expect((test as RelayRequestError).message).toBe("only this machine's owner may change its notifications");
    relay.client.close();
  });

  it('an id-less error refuses the pending notify request; with none pending it reaches the listeners', async () => {
    const relay = await connected();
    const seen: unknown[] = [];
    relay.client.subscribe((m) => seen.push(m));
    relay.host.notify.handle = () => undefined;
    const status = relay.client.notifyStatus().catch((e: unknown) => e);
    await flush();
    relay.conn().deliver({ type: 'error', message: 'boom' });
    expect(((await status) as Error).message).toBe('boom');
    expect(seen).toEqual([]);
    relay.conn().deliver({ type: 'error', message: 'later' });
    expect(seen).toEqual([{ type: 'error', message: 'later' }]);
    relay.client.close();
  });

  it('answers requests made together in order', async () => {
    const relay = await connected();
    const [first, second] = await Promise.all([relay.client.setNtfy({ url: URL, token: TOKEN }), relay.client.notifyStatus()]);
    expect(first.ntfy?.tokenSet).toBe(true);
    expect(second.ntfy).toEqual({ url: URL, tokenSet: true });
    relay.client.close();
  });

  it('goes one at a time on the injected clock: 30 s for a test, 15 s for a status read; the token never shows in the error', async () => {
    const clock = new FakeClock();
    const relay = await connected({}, clock);
    relay.host.notify.handle = () => undefined;
    const test = relay.client.notifyTest().catch((e: unknown) => e);
    const status = relay.client.notifyStatus().catch((e: unknown) => e);
    const set = relay.client.setNtfy({ url: URL, token: 'SECRETTOKEN' }).catch((e: unknown) => e);
    await flush();
    expect(relay.sent('notify_test')).toHaveLength(1);
    expect(relay.sent('notify')).toHaveLength(0);
    clock.advance(29999);
    await flush();
    expect(relay.sent('notify')).toHaveLength(0);
    clock.advance(1);
    expect(((await test) as RelayRequestError).kind).toBe('timeout');
    await flush();
    expect(relay.sent('notify')).toEqual([{ type: 'notify' }]);
    clock.advance(14999);
    await flush();
    expect(relay.sent('notify')).toHaveLength(1);
    clock.advance(1);
    expect(((await status) as RelayRequestError).kind).toBe('timeout');
    await flush();
    expect(relay.sent('notify')).toHaveLength(2);
    clock.advance(15000);
    const error = (await set) as RelayRequestError;
    expect(error.kind).toBe('timeout');
    expect(error.message).not.toContain('SECRETTOKEN');
    relay.client.close();
  });

  it('raw `send` refuses every notify message, an inherited type too, and never words it with the token: only the notify methods carry them', async () => {
    const relay = await connected();
    for (const message of [
      { type: 'notify', ntfy: { url: URL, token: TOKEN } },
      { type: 'notify', ntfy: null },
      { type: 'notify' },
      { type: 'notify_test', channel: 'ntfy' },
      Object.create({ type: 'notify' }) as Record<string, unknown>,
    ]) {
      const error = thrown(() => relay.client.send(message));
      expect(error).toBeInstanceOf(RelayRequestError);
      expect((error as Error).message).not.toContain(TOKEN);
    }
    expect(relay.sent('notify')).toEqual([]);
    expect(relay.sent('notify_test')).toEqual([]);
    relay.client.close();
  });

  it('logs nothing with the token, from setting it to testing it to a refusal', async () => {
    const watch = watchConsole();
    try {
      const relay = await connected();
      await relay.client.setNtfy({ url: URL, token: TOKEN });
      await relay.client.notifyTest();
      await relay.client.setNtfy({ url: URL, token: `${TOKEN} bad` }).catch(() => undefined);
      relay.host.notify.owner = false;
      await relay.client.setNtfy({ url: URL, token: TOKEN }).catch(() => undefined);
      relay.client.close();
      await flush();
    } finally {
      watch.restore();
    }
    expect(watch.seen.filter((line) => line.includes(TOKEN))).toEqual([]);
  });

  it('fails at once while not connected', async () => {
    const relay = await connected();
    relay.client.close();
    await expect(relay.client.notifyStatus()).rejects.toMatchObject({ kind: 'not-connected' });
  });
});

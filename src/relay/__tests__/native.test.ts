import { FAKE_PAIRING_REASONS, FakeTransport } from '../fakeTransport';
import { fromNative, getTransport, identityDir, type NativeRelayModule } from '../index';
import { PairingStartError, type PairingListener } from '../transport';

const FP = `SHA256:${'A'.repeat(43)}`;
const CODE = 'SeCrEtCoDe123';
const link = (code = CODE, fp = FP, host = 'studio.local', port = 47470) => `gentle-shell://pair?v=1&host=${host}&port=${port}&code=${code}&fp=${fp}`;

type Heard = { kind: 'code'; code: string } | { kind: 'connected'; hello: Record<string, unknown> } | { kind: 'message'; message: Record<string, unknown> } | { kind: 'closed'; reason: string };

function listening(): { listener: PairingListener; heard: Heard[] } {
  const heard: Heard[] = [];
  return {
    heard,
    listener: {
      onPairingCode: (code) => heard.push({ kind: 'code', code }),
      onConnected: (hello) => heard.push({ kind: 'connected', hello }),
      onMessage: (message) => heard.push({ kind: 'message', message }),
      onClosed: (reason) => heard.push({ kind: 'closed', reason }),
    },
  };
}

type NativeListener = Parameters<NativeRelayModule['connectTailnet']>[2];

/** A thrown `RelayError` as the generated bindings make it: an `Error` with a `tag`, and `inner` for data. */
function relayError(tag: 'InvalidMessage' | 'NotConnected' | 'Closed', inner?: { reason: string }): Error {
  return Object.assign(new Error(`RelayError.${tag}`), { tag, ...(inner ? { inner } : {}) });
}

/** A stand-in for `gentle-shell-mobile-relay`: `connectTailnet` and a connection object with `send` and `close`. */
function standIn(sendError: Error | null = null) {
  const sent: string[] = [];
  const calls: { host: string; port: number }[] = [];
  let closes = 0;
  let listener: NativeListener | undefined;
  const native: NativeRelayModule = {
    connectTailnet: (host, port, l) => {
      calls.push({ host, port });
      listener = l;
      return {
        send: (json: string) => {
          if (sendError) throw sendError;
          sent.push(json);
        },
        close: () => {
          closes += 1;
        },
      };
    },
  };
  return { native, sent, calls, listener: () => listener!, closes: () => closes };
}

const recorder = () => {
  const got: unknown[] = [];
  return {
    got,
    listener: {
      onConnected: (hello: Record<string, unknown>) => got.push(['connected', hello]),
      onMessage: (message: Record<string, unknown>) => got.push(['message', message]),
      onClosed: (reason: string) => got.push(['closed', reason]),
    },
  };
};

describe('getTransport', () => {
  it('returns the fake transport when the native module is absent', () => {
    expect(getTransport(null)).toBeInstanceOf(FakeTransport);
  });

  it('wraps the native module when it is present', () => {
    const { native } = standIn();
    expect(getTransport(native)).not.toBeInstanceOf(FakeTransport);
  });
});

describe('fromNative', () => {
  it('dials with the host and port, and passes messages as JSON text both ways', () => {
    const { native, sent, calls, listener, closes } = standIn();
    const { got, listener: app } = recorder();
    const conn = fromNative(native).connectTailnet('box', 47471, app);

    listener().onConnected('{"type":"hello","version":1}');
    conn.send({ type: 'list' });
    listener().onMessage('{"type":"sessions","sessions":[]}');
    conn.close();
    listener().onClosed('closed');

    expect(calls).toEqual([{ host: 'box', port: 47471 }]);
    expect(sent).toEqual(['{"type":"list"}']);
    expect(closes()).toBe(1);
    expect(got).toEqual([
      ['connected', { type: 'hello', version: 1 }],
      ['message', { type: 'sessions', sessions: [] }],
      ['closed', 'closed'],
    ]);
  });

  it('reports a connect failure as closed, with the bridge’s reason', () => {
    const { native, listener } = standIn();
    const { got, listener: app } = recorder();
    fromNative(native).connectTailnet('gone-box', 47471, app);
    listener().onClosed('could not reach gone-box:47471');
    expect(got).toEqual([['closed', 'could not reach gone-box:47471']]);
  });

  it.each([
    ['NotConnected', undefined, 'the connection is not up yet'],
    ['Closed', undefined, 'the connection is closed'],
    ['InvalidMessage', { reason: 'expected value' }, 'not a JSON object: expected value'],
  ] as const)('turns a RelayError.%s from send into a thrown Error', (tag, inner, text) => {
    const { native } = standIn(relayError(tag, inner));
    const conn = fromNative(native).connectTailnet('box', 47471, recorder().listener);
    let thrown: unknown;
    try {
      conn.send({ type: 'list' });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(text);
  });

  it('passes any other send failure through unchanged', () => {
    const odd = new Error('something else');
    const { native } = standIn(odd);
    const conn = fromNative(native).connectTailnet('box', 47471, recorder().listener);
    expect(() => conn.send({ type: 'list' })).toThrow(odd);
  });
});

describe('pairing through the native module', () => {
  function native() {
    const calls: { fn: string; args: unknown[] }[] = [];
    const listeners: Record<string, (value: string) => void>[] = [];
    const conn = { send: jest.fn(), close: jest.fn() };
    const module = {
      connectTailnet: (...args: unknown[]) => {
        calls.push({ fn: 'connectTailnet', args });
        listeners.push(args[2] as Record<string, (value: string) => void>);
        return conn;
      },
      parsePairingLink: (text: string) => {
        calls.push({ fn: 'parsePairingLink', args: [] });
        if (!text.startsWith('gentle-shell://pair?')) throw Object.assign(new Error('not a Gentle Shell pairing link'), { tag: 'InvalidLink' });
        return { host: 'studio.local', port: 47470, fingerprint: FP };
      },
      pairHost: (...args: unknown[]) => {
        calls.push({ fn: 'pairHost', args: args.slice(1, 3) });
        listeners.push(args[3] as Record<string, (value: string) => void>);
        if (!String(args[1]).trim()) throw Object.assign(new Error('pairing needs a device name'), { tag: 'InvalidName' });
        return conn;
      },
      connectPaired: (...args: unknown[]) => {
        calls.push({ fn: 'connectPaired', args: args.slice(0, 4) });
        listeners.push(args[4] as Record<string, (value: string) => void>);
        return conn;
      },
    };
    return { module: module as unknown as NativeRelayModule, calls, listeners, conn };
  }

  it('pairs with the link, the name and the private identity folder, and hands the code on', () => {
    const { module, calls, listeners, conn } = native();
    const transport = fromNative(module, () => '/data/user/0/app/files/remote-identity');
    const { listener, heard } = listening();
    const pairing = transport.pair(link(), 'Pixel', listener);
    expect(pairing.host).toEqual({ host: 'studio.local', port: 47470, fingerprint: FP });
    expect(calls).toEqual([
      { fn: 'parsePairingLink', args: [] },
      { fn: 'pairHost', args: ['Pixel', '/data/user/0/app/files/remote-identity'] },
    ]);
    listeners[0].onPairingCode('123 456');
    listeners[0].onConnected('{"type":"hello","version":1}');
    expect(heard).toEqual([
      { kind: 'code', code: '123 456' },
      { kind: 'connected', hello: { type: 'hello', version: 1 } },
    ]);
    pairing.connection.close();
    expect(conn.close).toHaveBeenCalledTimes(1);
  });

  it('turns the bridge’s pairing errors into the app’s, without the link', () => {
    const { module } = native();
    const transport = fromNative(module, () => '/x');
    const { listener } = listening();
    const caught = (fn: () => void) => {
      try {
        fn();
      } catch (error) {
        return error as PairingStartError;
      }
      throw new Error('expected a throw');
    };
    const badLink = caught(() => transport.pair(`nope${CODE}`, 'Pixel', listener));
    expect(badLink).toBeInstanceOf(PairingStartError);
    expect(badLink.kind).toBe('link');
    expect(badLink.message).not.toContain(CODE);
    expect(caught(() => transport.pair(link(), ' ', listener)).kind).toBe('name');
  });

  it('reconnects a paired host with its pinned fingerprint and the same identity folder', () => {
    const { module, calls, listeners } = native();
    const transport = fromNative(module, () => '/id');
    const { listener, heard } = listening();
    transport.connectPaired({ host: '192.168.1.9', port: 47470, fingerprint: FP }, listener);
    expect(calls).toEqual([{ fn: 'connectPaired', args: ['192.168.1.9', 47470, FP, '/id'] }]);
    listeners[0].onClosed(FAKE_PAIRING_REASONS.notPaired);
    expect(heard).toEqual([{ kind: 'closed', reason: FAKE_PAIRING_REASONS.notPaired }]);
  });

  it('keeps the tailnet connection as it was, with a pairing code method that does nothing', () => {
    const { module, calls, listeners } = native();
    const transport = fromNative(module, () => '/id');
    const heard: string[] = [];
    transport.connectTailnet('box', 47471, { onConnected: () => heard.push('up'), onMessage: () => undefined, onClosed: (r) => heard.push(r) });
    expect(calls).toEqual([{ fn: 'connectTailnet', args: ['box', 47471, listeners[0]] }]);
    listeners[0].onPairingCode('123 456');
    listeners[0].onConnected('{"type":"hello"}');
    listeners[0].onClosed('closed');
    expect(heard).toEqual(['up', 'closed']);
  });

  it('a module without pairing says the build can’t pair, never synchronously for a reconnect', async () => {
    const transport = fromNative({ connectTailnet: jest.fn() } as unknown as NativeRelayModule, () => '/id');
    const { listener, heard } = listening();
    let thrown: unknown = null;
    try {
      transport.pair(link(), 'Pixel', listener);
    } catch (error) {
      thrown = error;
    }
    expect((thrown as PairingStartError).kind).toBe('unsupported');
    transport.connectPaired({ host: 'h', port: 1, fingerprint: FP }, listener);
    expect(heard).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(heard).toEqual([{ kind: 'closed', reason: "failed: This build of the app can't pair without Tailscale. Update the app." }]);
  });

  it('keeps the identity in a private folder the platform does not back up, as a plain path', () => {
    // Android: no_backup beside the app's cache (Context.getNoBackupFilesDir), never backed up.
    expect(identityDir('file:///data/user/0/com.gentlemobile/cache/', 'android')).toBe('/data/user/0/com.gentlemobile/no_backup/remote-identity');
    // iOS: Library/Application Support beside Library/Caches; the Rust core marks it excluded from backup.
    expect(identityDir('file:///var/mobile/Containers/Data/Application/A%20B/Library/Caches/', 'ios')).toBe(
      '/var/mobile/Containers/Data/Application/A B/Library/Application Support/remote-identity',
    );
    expect(identityDir('file:///var/mobile/Containers/Data/Application/AB/Library/Caches', 'ios')).toBe(
      '/var/mobile/Containers/Data/Application/AB/Library/Application Support/remote-identity',
    );
  });
});

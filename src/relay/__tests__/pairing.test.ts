import { FAKE_PAIRING_REASONS, FakeHost, FakeTransport } from '../fakeTransport';
import { describePairingFailure, isPairingRefusal, pairingFailureKind } from '../pairing';
import { PairingStartError, type PairingListener } from '../transport';
import { flush } from '../../testing/relayHarness';

const FP = `SHA256:${'A'.repeat(43)}`;
const OTHER_FP = `SHA256:${'B'.repeat(42)}A`;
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

function setup() {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('studio.local', 47470, new FakeHost());
  const pairing = host.enablePairing(FP, CODE);
  return { transport, host, pairing };
}

describe('a bridge reason', () => {
  it('reads its kind from the prefix the bridge writes, anything else is a plain failure', () => {
    expect(pairingFailureKind(FAKE_PAIRING_REASONS.code)).toBe('code');
    expect(pairingFailureKind(FAKE_PAIRING_REASONS.declined)).toBe('declined');
    expect(pairingFailureKind(FAKE_PAIRING_REASONS.unanswered)).toBe('unanswered');
    expect(pairingFailureKind(FAKE_PAIRING_REASONS.notPaired)).toBe('not_paired');
    expect(pairingFailureKind(FAKE_PAIRING_REASONS.fingerprint)).toBe('fingerprint');
    expect(pairingFailureKind(FAKE_PAIRING_REASONS.unreachable('h', 1))).toBe('unreachable');
    expect(pairingFailureKind('timeout: authentication timed out')).toBe('timeout');
    expect(pairingFailureKind('refused: the host refused: the host stopped listening')).toBe('refused');
    expect(pairingFailureKind('closed')).toBe('failed');
    expect(pairingFailureKind('weird: thing')).toBe('failed');
    expect(isPairingRefusal(FAKE_PAIRING_REASONS.notPaired)).toBe(true);
    expect(isPairingRefusal(FAKE_PAIRING_REASONS.fingerprint)).toBe(true);
    expect(isPairingRefusal(FAKE_PAIRING_REASONS.unreachable('h', 1))).toBe(false);
  });

  it('is explained in words that name the machine', () => {
    expect(describePairingFailure('code', 'studio.local')).toMatch(/wrong, expired or already used/);
    expect(describePairingFailure('declined', 'studio.local')).toBe('The owner of studio.local declined this phone.');
    expect(describePairingFailure('unreachable', 'studio.local')).toMatch(/^studio\.local can't be reached/);
    expect(describePairingFailure('timeout', 'studio.local')).toMatch(/took too long/);
    expect(describePairingFailure('fingerprint', 'studio.local')).toMatch(/key doesn't match/);
    expect(describePairingFailure('not_paired', 'studio.local')).toMatch(/no longer lists this phone/);
  });
});

describe('the fake pairing host', () => {
  it('spends the code, shows the six digits, and connects once the owner confirms', async () => {
    const { transport, pairing } = setup();
    const { listener, heard } = listening();
    const started = transport.pair(link(), 'Pixel', listener);
    expect(started.host).toEqual({ host: 'studio.local', port: 47470, fingerprint: FP });
    await flush();
    expect(heard).toEqual([{ kind: 'code', code: '123 456' }]);
    expect(pairing.asking?.name).toBe('Pixel');
    expect(pairing.devices.size).toBe(0);

    pairing.confirm();
    await flush();
    expect(heard[1]).toEqual({ kind: 'connected', hello: { type: 'hello', version: 1 } });
    expect([...pairing.devices.values()]).toEqual(['Pixel']);

    // Later, the paired phone connects with the pinned key alone.
    const again = listening();
    transport.connectPaired(started.host, again.listener);
    await flush();
    expect(again.heard).toEqual([{ kind: 'connected', hello: { type: 'hello', version: 1 } }]);
  });

  it('refuses a wrong, an expired and a used code, listing nobody', async () => {
    const { transport, pairing } = setup();
    const wrong = listening();
    transport.pair(link('xEcReTcOdE123'), 'Pixel', wrong.listener);
    await flush();
    expect(wrong.heard).toEqual([{ kind: 'closed', reason: FAKE_PAIRING_REASONS.code }]);

    const first = listening();
    transport.pair(link(), 'Pixel', first.listener);
    await flush();
    pairing.decline();
    await flush();
    expect(first.heard.at(-1)).toEqual({ kind: 'closed', reason: FAKE_PAIRING_REASONS.declined });

    const used = listening();
    transport.pair(link(), 'Pixel', used.listener);
    await flush();
    expect(used.heard).toEqual([{ kind: 'closed', reason: FAKE_PAIRING_REASONS.code }]);
    expect(pairing.devices.size).toBe(0);
  });

  it('reports a host nobody answers for, another key, and a revoked phone', async () => {
    const { transport, host, pairing } = setup();
    const unanswered = listening();
    transport.pair(link(), 'Pixel', unanswered.listener);
    await flush();
    pairing.leaveUnanswered();
    await flush();
    expect(unanswered.heard.at(-1)).toEqual({ kind: 'closed', reason: FAKE_PAIRING_REASONS.unanswered });

    const impostor = listening();
    transport.pair(link(CODE, OTHER_FP), 'Pixel', impostor.listener);
    await flush();
    expect(impostor.heard).toEqual([{ kind: 'closed', reason: FAKE_PAIRING_REASONS.fingerprint }]);

    const off = listening();
    host.reachable = false;
    transport.connectPaired({ host: 'studio.local', port: 47470, fingerprint: FP }, off.listener);
    await flush();
    expect(off.heard).toEqual([{ kind: 'closed', reason: FAKE_PAIRING_REASONS.unreachable('studio.local', 47470) }]);

    host.reachable = true;
    const revoked = listening();
    transport.connectPaired({ host: 'studio.local', port: 47470, fingerprint: FP }, revoked.listener);
    await flush();
    expect(revoked.heard).toEqual([{ kind: 'closed', reason: FAKE_PAIRING_REASONS.notPaired }]);
  });

  it('refuses an unreadable link or an empty name at once, never repeating the link', () => {
    const { transport } = setup();
    const { listener, heard } = listening();
    const attempt = (text: string, name = 'Pixel') => {
      try {
        transport.pair(text, name, listener);
      } catch (error) {
        return error;
      }
      return null;
    };
    const bad = attempt(`gentle-shell://pair?v=1&host=studio.local&port=0&code=${CODE}&fp=${FP}`);
    expect(bad).toBeInstanceOf(PairingStartError);
    expect((bad as PairingStartError).kind).toBe('link');
    expect((bad as Error).message).not.toContain(CODE);
    const noName = attempt(link(), '   ');
    expect((noName as PairingStartError).kind).toBe('name');
    expect(transport.connections).toHaveLength(0);
    expect(heard).toEqual([]);
  });
});

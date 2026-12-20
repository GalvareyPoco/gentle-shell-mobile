import type { ControlsPort } from '../../controls/controls';
import { DesktopLink } from '../../controls/desktopLink';
import { readConfig, StoreWriter, type ConfigState } from '../../settings/desktopConfig';
import { connectedRelay, fakeRelay, pump, silentRelay } from '../../testing/relayHarness';
import { FakeDesktop } from '../fakeControls';
import { claimConfigWrite, configWritePayload, DESKTOP_READS, DESKTOP_SCHEMA, DESKTOP_WRITES, desktopMethodKind, DesktopMethodRefused, desktopPayload } from '../desktop';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { readdirSync, readFileSync, statSync } = require('fs') as {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
  statSync(path: string): { isDirectory(): boolean };
};
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

/** The store write's name, built at runtime: no literal to grep for. */
const STORE_WRITE = ['set', 'config'].join('_');
const PARAMS = { store: 'persona', data: { mode: 'neutral' }, expectedRevision: 'w-persona-global-1' };

/** A Desktop link to session `s1`, live after one read. */
async function linked() {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  await pump();
  const link = new DesktopLink(relay.client, 's1');
  const live = link.request('get_status');
  await pump();
  await live;
  const methods = () => relay.sent('desktop').map((m) => (JSON.parse(String(m.payload)) as { method: string }).method);
  return { relay, link, methods };
}

/** What a call did: `'sent'` when it resolved, else the error (a synchronous throw counts). */
const outcome = (call: () => unknown): Promise<unknown> =>
  Promise.resolve()
    .then(call)
    .then(
      () => 'sent',
      (error: unknown) => error,
    );

describe('a desktop message', () => {
  it('is {type:"desktop", session, id, payload}, resolved with the response of its id', async () => {
    const relay = await silentRelay();
    // A payload as the app builds it: the barrier lets only those out.
    const payload = desktopPayload('d-1', 'list_jobs');
    const answer = relay.client.desktop('s-1', payload);
    const sent = relay.last()!;
    expect(sent).toEqual({ type: 'desktop', session: 's-1', id: expect.any(String), payload });
    relay.conn().deliver({ type: 'response', session: 's-1', id: 'other', record: {} });
    relay.conn().deliver({ type: 'response', session: 's-1', id: sent.id, record: { success: true } });
    await expect(answer).resolves.toMatchObject({ id: sent.id, record: { success: true } });
  });

  it('is rejected with the host’s error for its id (a host from before `desktop`)', async () => {
    const relay = await connectedRelay({ sessions: [{ id: 's-1', title: '' }], desktop: { unsupported: true } });
    await expect(relay.client.desktop('s-1', desktopPayload('d-1', 'list_jobs'))).rejects.toMatchObject({ kind: 'host', message: 'unknown message type' });
  });

  it('of an attached session is answered with a response, then its widget, to that connection', async () => {
    const relay = await connectedRelay({ sessions: [{ id: 's-1', title: '' }] });
    const events: Record<string, unknown>[] = [];
    relay.client.subscribe((m) => m.type === 'event' && events.push(m.record as Record<string, unknown>));
    await relay.client.attach('s-1');
    const payload = JSON.stringify({ schema: 'gentle-shell.desktop-rpc/v1', requestId: 'd-1', method: 'list_jobs', params: {} });
    await expect(relay.client.desktop('s-1', payload)).resolves.toMatchObject({ type: 'response', record: { success: true } });
    await pump();
    const line = JSON.parse(String((events.at(-1)?.widgetLines as string[])[0]));
    expect(events.at(-1)).toMatchObject({ type: 'extension_ui_request', method: 'setWidget', widgetKey: 'gentle-desktop-rpc' });
    expect(line).toMatchObject({ type: 'response', requestId: 'd-1', ok: true, data: { jobs: expect.any(Array) } });
  });

  it('for a session the connection has not attached is refused by the host', async () => {
    const relay = await connectedRelay({ sessions: [{ id: 's-1', title: '' }] });
    await expect(relay.client.desktop('s-1', '{"requestId":"d-1","method":"list_jobs"}')).rejects.toMatchObject({ kind: 'host' });
  });
});

describe('the generic Desktop request functions refuse what is not classified (A1)', () => {
  it.each([
    ['set_config written out', 'set_config'],
    ['set_config built at runtime', STORE_WRITE],
    ['a Desktop method the app does not use', 'set_telemetry'],
    ['an unknown method', 'format_disk'],
  ])('%s: every generic function throws before sending, and nothing goes out', async (_what, method) => {
    const env = await linked();
    const before = env.methods().length;
    const port: ControlsPort = env.link.conversation;
    const calls: [string, () => unknown][] = [
      ['DesktopLink.request', () => env.link.request(method as never, PARAMS)],
      ['DesktopLink.write', () => env.link.write(method as never, PARAMS)],
      ['ConversationSession.desktopRequest', () => env.link.conversation.desktopRequest(method as never, PARAMS)],
      ['SessionControls’ desktopRequest port', () => port.desktopRequest(method as never, PARAMS)],
      ['SessionControls’ write port', () => port.desktopWrite(method as never, PARAMS)],
      ['desktopPayload', () => desktopPayload('r-1', method as never, PARAMS)],
      ['RelayClient.desktop', () => env.relay.client.desktop('s1', JSON.stringify({ schema: DESKTOP_SCHEMA, requestId: 'r-1', method, params: PARAMS }))],
    ];
    for (const [name, call] of calls) {
      const error = await outcome(call);
      expect([name, error]).toEqual([name, expect.any(DesktopMethodRefused)]);
      expect((error as Error).message).toMatch(/Nothing was sent\.$/);
    }
    await pump();
    expect(env.methods().length).toBe(before);
    expect(env.relay.host.desktop.configWrites).toEqual([]);
    env.link.stop();
  });

  it('a write function takes only named writes: a read through it is refused too', async () => {
    const env = await linked();
    const before = env.methods().length;
    expect(await outcome(() => env.link.write('get_status' as never))).toBeInstanceOf(DesktopMethodRefused);
    expect(await outcome(() => env.link.conversation.desktopWrite('get_status' as never, {}))).toBeInstanceOf(DesktopMethodRefused);
    await pump();
    expect(env.methods().length).toBe(before);
    env.link.stop();
  });

  it('set_config is not expressible on the ports features get (type-level)', () => {
    const link = null as unknown as DesktopLink;
    const controls = null as unknown as ControlsPort;
    const check = () => {
      // @ts-expect-error the store write is not a Desktop method a feature can name.
      void link.request('set_config');
      // @ts-expect-error nor a named write.
      void link.write('set_config');
      // @ts-expect-error nor through the controls' port.
      void controls.desktopRequest('set_config');
    };
    expect(typeof check).toBe('function');
  });

  it('the store write capability is held by writeConfig alone: it can’t be claimed again or forged', async () => {
    expect(() => claimConfigWrite()).toThrow(DesktopMethodRefused);
    expect(() => configWritePayload({} as never, 'r-1', PARAMS)).toThrow(DesktopMethodRefused);
    const env = await linked();
    const before = env.methods().length;
    expect(await outcome(() => env.link.configWrite({} as never, PARAMS))).toBeInstanceOf(DesktopMethodRefused);
    expect(await outcome(() => env.link.conversation.desktopConfigWrite({} as never, PARAMS))).toBeInstanceOf(DesktopMethodRefused);
    await pump();
    expect(env.methods().length).toBe(before);
    env.link.stop();
  });

  it('the guard’s own write still goes: one set_config through the link', async () => {
    const env = await linked();
    let state: ConfigState | null = await readConfig(env.link, 'persona');
    const writer = new StoreWriter<'persona'>(env.link, () => state);
    const sent = await writer.write('persona', { mode: 'neutral' }, { kind: 'field' });
    expect(sent.ok).toBe(true);
    state = null;
    expect(env.methods().filter((m) => m === STORE_WRITE)).toHaveLength(1);
    expect(env.relay.host.desktop.configWrites).toHaveLength(1);
    env.link.stop();
  });
});

describe('every Desktop method the app sends is classified', () => {
  /** Whether the fake host answers `method` (asked through its own `answer`, a fresh one each time): every method the app's features are tested against. */
  const handles = (method: string): boolean => {
    try {
      const answer = new FakeDesktop().answer('s1', method, {}) as { error?: { message?: string } };
      return !String(answer.error?.message ?? '').startsWith('Unknown method');
    } catch {
      // Answered, only not with these empty params.
      return true;
    }
  };
  /** Handled by the fake host for completeness, never sent by the app: refused by the barrier. */
  const unused = ['reload_credentials'];

  it('reads and named writes are disjoint, and the store write is neither', () => {
    expect(DESKTOP_READS.filter((m) => (DESKTOP_WRITES as readonly string[]).includes(m))).toEqual([]);
    expect([...DESKTOP_READS, ...DESKTOP_WRITES]).not.toContain(STORE_WRITE);
    expect(desktopMethodKind(STORE_WRITE)).toBe('store-write');
    for (const m of DESKTOP_READS) expect([m, desktopMethodKind(m)]).toEqual([m, 'read']);
    for (const m of DESKTOP_WRITES) expect([m, desktopMethodKind(m)]).toEqual([m, 'write']);
  });

  it('the fake host answers every classified method (and the store write); one it answers that the app never sends is refused', () => {
    expect(handles('no_such_method')).toBe(false);
    const classified = [...DESKTOP_READS, ...DESKTOP_WRITES, STORE_WRITE];
    expect(classified.length).toBeGreaterThan(20);
    expect(classified.filter((m) => !handles(m))).toEqual([]);
    for (const m of unused) {
      expect(handles(m)).toBe(true);
      expect(desktopMethodKind(m)).toBeNull();
    }
  });

  it('no app source sends a Desktop method that is not classified', () => {
    const root = join(__dirname, '..', '..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== '__tests__' && name !== 'testing') walk(path);
        } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !/^fake/.test(name)) files.push(path);
      }
    };
    walk(root);
    const calls = new Set<string>();
    for (const file of files) {
      // A Desktop call names its method first; a store writer's `write('profiles', …)` names a store.
      for (const m of readFileSync(file, 'utf8').matchAll(/\b(\w+)\.(?:request|write|desktopRequest|desktopWrite)\(\s*'([a-z_]+)'/g)) if (!/[wW]riter$/.test(m[1])) calls.add(m[2]);
    }
    expect(calls.size).toBeGreaterThan(15);
    const unclassified = [...calls].filter((m) => desktopMethodKind(m) !== 'read' && desktopMethodKind(m) !== 'write');
    expect(unclassified).toEqual([]);
    expect([...calls].filter((m) => !handles(m))).toEqual([]);
  });
});

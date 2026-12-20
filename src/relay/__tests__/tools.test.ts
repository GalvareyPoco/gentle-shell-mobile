import { FakeClock } from '../../testing/fakeClock';
import { answers, connectedRelay, fakeRelay, isSettled, silentRelay } from '../../testing/relayHarness';
import { RelayRequestError, type RelayClient, type ToolRequest } from '../client';
import { TOOLS_HELLO } from '../fakeToolsSample';

/** A client whose host offers every tool (less `off`) and answers nothing: the test answers. */
function offering(off: Record<string, false> = {}, clock = new FakeClock()) {
  let n = 0;
  return silentRelay({ hello: { ...TOOLS_HELLO, ...off } }, { clock, randomId: () => `rand-${++n}` });
}

const tool = <T>(call: (c: RelayClient) => Promise<T>, sent: Record<string, unknown>, answer: (id: string) => Record<string, unknown>, expected: T) =>
  answers(call, sent, answer, expected, TOOLS_HELLO);

describe('what the host offers', () => {
  it('reads every flag from the connection’s hello, only an explicit true counts', async () => {
    const relay = await connectedRelay({ hello: { type: 'hello', version: 1, exec: true, files: 'yes', engram: 1, terminalSessions: true } });
    expect(relay.client.capabilities).toEqual({
      exec: true,
      terminalSessions: true,
      files: false,
      engram: false,
      botDefinitions: false,
      botDelete: false,
      botAssignments: false,
      botAssignmentReplies: false,
      botAssignmentRuns: false,
      botActivations: false,
      host: false,
      login: false,
    });
  });

  it('reads `login` (relay.rs: sign in to providers there) only as an explicit true', async () => {
    expect((await connectedRelay({ hello: { type: 'hello', version: 1, login: true } })).client.capabilities.login).toBe(true);
    expect((await connectedRelay({ hello: { type: 'hello', version: 1, login: 'true' } })).client.capabilities.login).toBe(false);
  });

  it('is nothing before it connects', () => {
    const relay = fakeRelay({ hello: TOOLS_HELLO });
    expect(Object.values(relay.client.capabilities).every((flag) => flag === false)).toBe(true);
  });
});

describe('exec', () => {
  it('sends cwd and argv (env and timeoutMs only when given) and answers exec_result', () =>
    tool(
      (c) => c.exec({ cwd: '/home/me/shop', argv: ['git', 'status'], timeoutMs: 20000 }),
      { type: 'exec', cwd: '/home/me/shop', argv: ['git', 'status'], timeoutMs: 20000 },
      (id) => ({ type: 'exec_result', id, code: 0, stdout: ' M a\n', stderr: '', truncated: false }),
      { code: 0, stdout: ' M a\n', stderr: '', truncated: false },
    ));

  it('a signal-ended program has no code', () =>
    tool(
      (c) => c.exec({ cwd: '/x', argv: ['git', 'log'] }),
      { type: 'exec', cwd: '/x', argv: ['git', 'log'] },
      (id) => ({ type: 'exec_result', id, code: null, stdout: '', stderr: '', truncated: true }),
      { code: null, stdout: '', stderr: '', truncated: true },
    ));

  it('rejects with exec_error’s reason', async () => {
    const relay = await offering();
    const run = relay.client.exec({ cwd: '/x', argv: ['nope'] });
    relay.conn().deliver({ type: 'exec_error', id: relay.last()!.id, error: 'program not found: nope' });
    await expect(run).rejects.toMatchObject({ kind: 'host', message: 'program not found: nope' });
  });

  // The program's own time and ANSWER_MARGIN (30 s) for the answer to come back.
  it('waits for an exec with a time of its own that time and 30 s more', async () => {
    const clock = new FakeClock();
    const relay = await offering({}, clock);
    const run = relay.client.exec({ cwd: '/x', argv: ['slow'], timeoutMs: 120000 });
    clock.advance(120000 + 30000 - 1);
    expect(await isSettled(run)).toBe(false);
    clock.advance(1);
    await expect(run).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('the answer arriving inside the margin still resolves the exec', async () => {
    const clock = new FakeClock();
    const relay = await offering({}, clock);
    const run = relay.client.exec({ cwd: '/x', argv: ['slow'], timeoutMs: 20000 });
    clock.advance(49999);
    relay.conn().deliver({ type: 'exec_result', id: relay.last()!.id, code: 0, stdout: 'done', stderr: '', truncated: false });
    await expect(run).resolves.toEqual({ code: 0, stdout: 'done', stderr: '', truncated: false });
  });

  it('an exec without a time of its own keeps the request timeout (15 s)', async () => {
    const clock = new FakeClock();
    const relay = await offering({}, clock);
    const run = relay.client.exec({ cwd: '/x', argv: ['git', 'status'] });
    clock.advance(14999);
    expect(await isSettled(run)).toBe(false);
    clock.advance(1);
    await expect(run).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('other tools keep the request timeout (15 s)', async () => {
    const clock = new FakeClock();
    const relay = await offering({}, clock);
    const listing = relay.client.fsList('/home/me');
    clock.advance(14999);
    expect(await isSettled(listing)).toBe(false);
    clock.advance(1);
    await expect(listing).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('files', () => {
  it('fs_list answers fs_list_result', () =>
    tool(
      (c) => c.fsList('/home/me/shop'),
      { type: 'fs_list', path: '/home/me/shop', showIgnored: false },
      (id) => ({
        type: 'fs_list_result',
        id,
        entries: [
          { name: 'src', isDir: true, hidden: false, ignored: false },
          { name: '.env', isDir: false, hidden: true, ignored: true },
        ],
      }),
      {
        entries: [
          { name: 'src', isDir: true, hidden: false, ignored: false },
          { name: '.env', isDir: false, hidden: true, ignored: true },
        ],
        truncated: false,
      },
    ));

  it('fs_read answers fs_read_result with its bytes decoded', () =>
    tool(
      (c) => c.fsRead('/home/me/shop/a.txt', 65536),
      { type: 'fs_read', path: '/home/me/shop/a.txt', limit: 65536 },
      (id) => ({ type: 'fs_read_result', id, len: 3, modified: 1765000000000, data: 'aGkK', truncated: false }),
      { len: 3, modified: 1765000000000, data: new Uint8Array([104, 105, 10]), truncated: false },
    ));
});

describe('engram', () => {
  it('a search sends q, limit and the project, answering engram_result', () =>
    tool(
      (c) => c.engram({ kind: 'search', q: 'auth bug', project: 'shop', limit: 40 }),
      { type: 'engram', read: { kind: 'search', q: 'auth bug', project: 'shop', limit: 40 } },
      (id) => ({ type: 'engram_result', id, status: 200, body: [{ id: 1, title: 'Fixed' }] }),
      { status: 200, body: [{ id: 1, title: 'Fixed' }] },
    ));

  it('every project leaves project out', () =>
    tool(
      (c) => c.engram({ kind: 'recent', limit: 61 }),
      { type: 'engram', read: { kind: 'recent', limit: 61 } },
      (id) => ({ type: 'engram_result', id, status: 502 }),
      { status: 502 },
    ));
});

describe('machines', () => {
  it('machines (no id) answers the host’s machines', async () => {
    const relay = await offering();
    const list = relay.client.machines();
    expect(relay.last()).toEqual({ type: 'machines' });
    const machines = [{ name: 'Laptop', host: 'laptop', port: 47471, fingerprint: 'tailscale://laptop:47471' }];
    relay.conn().deliver({ type: 'machines', host: true, hostMoved: null, machines });
    await expect(list).resolves.toEqual({ host: true, hostMoved: null, machines });
  });
});

// The seam the feature modules use (bots.ts, terminals.ts): a closed set of types, nothing else goes out.
describe('the tool seam', () => {
  it('refuses a type outside its closed set, sending nothing', async () => {
    const relay = await offering();
    for (const type of ['desktop', 'request', 'answer', 'login_open', 'constructor']) {
      await expect(relay.client.tool(type as ToolRequest, {})).rejects.toMatchObject({ kind: 'unsupported' });
      expect(() => relay.client.notice(type as 'terminal_input', {})).toThrow(RelayRequestError);
    }
    expect(relay.wire()).toEqual([]);
  });

  it('keeps its own type and a fresh id whatever the fields carry', async () => {
    const relay = await offering();
    void relay.client.tool('fs_list', { type: 'desktop', id: 'mine', path: '/x', showIgnored: false }).catch(() => undefined);
    expect(relay.last()).toEqual({ type: 'fs_list', id: expect.stringMatching(/^gn-/), path: '/x', showIgnored: false });
    relay.client.notice('terminal_input', { type: 'desktop', id: 'mine', terminal: 't', data: 'eA==' });
    expect(relay.last()).toEqual({ type: 'terminal_input', id: expect.stringMatching(/^gn-/), terminal: 't', data: 'eA==' });
  });

  it('fresh ids come from randomId when given', async () => {
    const relay = await offering();
    expect([relay.client.freshId('submission'), relay.client.freshId('reply')]).toEqual(['rand-1', 'rand-2']);
  });
});

describe('a tool the host does not offer', () => {
  const cases: [string, (c: RelayClient) => Promise<unknown>][] = [
    ['exec', (c) => c.exec({ cwd: '/x', argv: ['git', 'status'] })],
    ['files', (c) => c.fsList('/x')],
    ['files', (c) => c.fsRead('/x/a', 1)],
    ['engram', (c) => c.engram({ kind: 'projects' })],
    ['host', (c) => c.machines()],
  ];

  it.each(cases)('without %s nothing is sent and the call is refused', async (flag, call) => {
    const relay = await offering({ [flag]: false });
    await expect(call(relay.client)).rejects.toBeInstanceOf(RelayRequestError);
    await expect(call(relay.client)).rejects.toMatchObject({ kind: 'unsupported' });
    expect(relay.wire()).toEqual([]);
  });
});

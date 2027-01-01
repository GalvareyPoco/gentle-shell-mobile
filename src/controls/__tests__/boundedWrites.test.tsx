import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ConversationSession } from '../../conversation/session';
import { FakeClock } from '../../testing/fakeClock';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { SessionControls, type ModelOption } from '../controls';
import { WRITE_LIVE_LIMIT_MS, WriteCancel } from '../desktopLink';
import { ProfileSheet } from '../sheets/ProfileSheet';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const MODEL: ModelOption = { id: 'claude-opus-4-1', name: 'Claude Opus 4.1', provider: 'anthropic', providerName: 'Anthropic', contextWindow: 200000, reasoning: true, images: true };

async function setup() {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  await pump();
  const clock = new FakeClock();
  const session = new ConversationSession({ relay: relay.client, session: 's1', clock });
  const controls = new SessionControls(session);
  const methods = () => relay.sent('desktop').map((m) => (JSON.parse(String(m.payload)) as { method: string }).method);
  const commands = () => relay.commands().map((c) => String(c.type));
  const goLive = async () => {
    session.start();
    await pump();
    expect(session.view.status).toBe('live');
  };
  return { relay, clock, session, controls, methods, commands, goLive };
}

const WRITES: [string, (c: SessionControls, cancel?: WriteCancel) => Promise<unknown>, { desktop?: string; command?: string }][] = [
  ['set_permission_mode (persist)', (c, k) => c.setPermission('auto', k), { desktop: 'set_permission_mode' }],
  ['set_review_mode', (c, k) => c.setReview(true, 'clone', undefined, k), { desktop: 'set_review_mode' }],
  ['apply_profile', (c, k) => c.applyProfile('balanced', undefined, k), { desktop: 'apply_profile' }],
  ['cancel_subagent', (c, k) => c.cancelAgent('agent-1', k), { desktop: 'cancel_subagent' }],
  ['cancel_job', (c, k) => c.cancelJob('job-1', k), { desktop: 'cancel_job' }],
  ['set_model', (c, k) => c.setModel(MODEL, k), { command: 'set_model' }],
  ['set_thinking_level', (c, k) => c.setLevel('high', k), { command: 'set_thinking_level' }],
  ['compact', (c, k) => c.compact(k), { command: 'compact' }],
  ['set_auto_compaction', (c, k) => c.setAutoCompaction(false, k), { command: 'set_auto_compaction' }],
];

const settled = (p: Promise<unknown>) =>
  p.then(
    () => 'done',
    (error: unknown) => error,
  );

describe('session-control writes wait a bounded time for the session (A6)', () => {
  it.each(WRITES)('%s: not live within the limit, it is not sent, then or later', async (_name, run, what) => {
    const env = await setup();
    const result = settled(run(env.controls));
    await pump();
    env.clock.advance(WRITE_LIVE_LIMIT_MS - 1);
    await pump();
    expect(env.methods().filter((m) => m === what.desktop)).toEqual([]);
    env.clock.advance(1);
    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/nothing was sent/);
    await env.goLive();
    await pump();
    if (what.desktop) expect(env.methods()).not.toContain(what.desktop);
    if (what.command) expect(env.commands()).not.toContain(what.command);
    env.session.stop();
  });

  it.each(WRITES)('%s: cancelled (its sheet closed) while waiting, it is not sent', async (_name, run, what) => {
    const env = await setup();
    const cancel = new WriteCancel();
    const result = settled(run(env.controls, cancel));
    cancel.cancel();
    const error = await result;
    expect((error as Error).message).toMatch(/nothing was sent/);
    await env.goLive();
    await pump();
    if (what.desktop) expect(env.methods()).not.toContain(what.desktop);
    if (what.command) expect(env.commands()).not.toContain(what.command);
    env.session.stop();
  });

  it.each(WRITES)('%s: live, it is sent at once', async (_name, run, what) => {
    const env = await setup();
    await env.goLive();
    const result = settled(run(env.controls, new WriteCancel()));
    await pump();
    if (what.desktop) expect(env.methods()).toContain(what.desktop);
    if (what.command) expect(env.commands()).toContain(what.command);
    await result;
    env.session.stop();
  });
});

describe('an unknown outcome is said as such and the control is read again (A6)', () => {
  it.each([
    ['set_permission_mode', (c: SessionControls) => c.setPermission('auto'), 'get_permission_mode'],
    ['apply_profile', (c: SessionControls) => c.applyProfile('balanced'), 'get_config'],
    ['cancel_job', (c: SessionControls) => c.cancelJob('job-1'), 'list_jobs'],
    ['cancel_subagent', (c: SessionControls) => c.cancelAgent('agent-1'), 'list_subagents'],
  ] as const)('%s with no answer', async (method, run, reread) => {
    const env = await setup();
    await env.goLive();
    env.relay.host.desktop.swallow.add(method);
    const result = settled(run(env.controls));
    await pump();
    const before = env.methods().filter((m) => m === reread).length;
    env.clock.advance(30000);
    const error = await result;
    expect((error as Error).message).toMatch(/^The outcome is unknown/);
    expect((error as Error).message).toMatch(/being read again/);
    await pump();
    expect(env.methods().filter((m) => m === reread).length).toBe(before + 1);
    env.session.stop();
  });
});

describe('long-running commands: no request timer once sent, a bounded wait before (A6)', () => {
  it('compact goes without a request timer', async () => {
    const env = await setup();
    await env.goLive();
    const request = jest.spyOn(env.relay.client, 'request');
    void settled(env.controls.compact());
    await pump();
    expect(request.mock.calls.find(([, c]) => (c as { type: string }).type === 'compact')?.[2]).toEqual({ timeout: false });
    env.session.stop();
  });

  it('a change of model has no limit of ours either; the other writes keep theirs', async () => {
    const env = await setup();
    await env.goLive();
    const request = jest.spyOn(env.relay.client, 'request');
    await env.controls.setModel(MODEL);
    await env.controls.setLevel('high');
    await env.controls.setAutoCompaction(false);
    const options = (type: string) => request.mock.calls.find(([, c]) => (c as { type: string }).type === type)?.[2];
    expect(options('set_model')).toEqual({ timeout: false });
    expect([options('set_thinking_level'), options('set_auto_compaction')]).toEqual([undefined, undefined]);
    env.session.stop();
  });

  it('a `!` line waits at most the limit for the session, then shows why and sends nothing; once live it has no request timer', async () => {
    const env = await setup();
    const sent = env.session.send('!ls');
    env.clock.advance(WRITE_LIVE_LIMIT_MS);
    await sent;
    expect(env.commands()).not.toContain('bash');
    expect(JSON.stringify(env.session.view.transcript.items)).toMatch(/nothing was sent/);
    await env.goLive();
    const request = jest.spyOn(env.relay.client, 'request');
    void env.session.send('!ls');
    await pump();
    expect(request.mock.calls.find(([, c]) => (c as { type: string }).type === 'bash')?.[2]).toEqual({ timeout: false });
    env.session.stop();
  });
});

describe('ProfileSheet: closing the sheet cancels an apply still waiting (A6)', () => {
  it('nothing is applied after the sheet closed, and the apply said it was not sent', async () => {
    const env = await setup();
    const list = { names: ['balanced', 'deep'], summary: {}, unavailable: null };
    const view = await render(<ProfileSheet controls={env.controls} list={list as never} current={null} onClose={() => undefined} />);
    const apply = jest.spyOn(env.controls, 'applyProfile');
    await act(async () => {
      fireEvent.press(screen.getByText('deep'));
    });
    expect(screen.getByText('Applying "deep" in Gentle Shell…')).toBeTruthy();
    await act(async () => view.unmount());
    expect(await settled(apply.mock.results[0].value as Promise<unknown>)).toMatchObject({ message: expect.stringMatching(/nothing was sent/) });
    await env.goLive();
    env.clock.advance(WRITE_LIVE_LIMIT_MS);
    await pump();
    expect(env.methods()).not.toContain('apply_profile');
    env.session.stop();
  });
});

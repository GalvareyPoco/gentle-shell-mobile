import { RelayRequestError } from '../relay/client';
import { checkDesktopPayload, claimConfigWrite, DesktopMethodRefused } from '../relay/desktop';
import { FakeClock } from '../testing/fakeClock';
import { PortRelay } from '../testing/portRelay';
import { WRITE_LIVE_LIMIT_MS, WriteCancel } from './liveWait';
import { RUN_START_LIMIT_MS, SessionRequests } from './requests';
import { confirmRequest, event, SESSION, snapshot } from '../testing/conversation/testFixtures';
import { loadSnapshot } from './transcript';

const CONFIG = claimConfigWrite();
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const settledAs = (promise: Promise<unknown>) => promise.then((value) => ({ value }), (error: Error) => ({ error: error.message }));

function setup(status = 'live') {
  const relay = new PortRelay();
  const clock = new FakeClock();
  const listeners = new Set<() => void>();
  const chat = {
    view: { status, endedReason: null as string | null, restarting: false },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  let transcript = loadSnapshot(snapshot({ questions: [confirmRequest] }), { now: 0 });
  const free: boolean[] = [];
  const requests: SessionRequests = new SessionRequests({
    relay,
    session: SESSION,
    clock,
    answerTimeoutMs: 5000,
    desktopTimeoutMs: 30000,
    chat,
    change: (edit) => void (transcript = edit(transcript)),
    settled: () => void free.push(!requests.busy),
  });
  const become = (next: string) => {
    chat.view.status = next;
    for (const listener of [...listeners]) listener();
  };
  const payload = (at: number) => JSON.parse(relay.desktops[at]!.payload) as Record<string, unknown>;
  const answers = (at: number, line: Record<string, unknown>) =>
    requests.receive(event({ type: 'extension_ui_request', method: 'setWidget', widgetKey: 'gentle-desktop-rpc', widgetLines: [JSON.stringify({ requestId: payload(at).requestId, ...line })] }));
  const reply = async (at: number, record: Record<string, unknown>) => {
    relay.requests[at]!.answer.resolve({ type: 'response', record });
    await flush();
  };
  return { relay, clock, chat, requests, free, become, payload, answers, reply, question: () => transcript.questions[0] };
}

it('each desktop request has its own id and ends with the answer that carries it, once', async () => {
  const env = setup();
  const [jobs, changes] = [settledAs(env.requests.desktop('list_jobs', {})), settledAs(env.requests.desktop('get_changes', { root: 'r' }))];
  expect(env.payload(0).requestId).not.toBe(env.payload(1).requestId);
  expect(env.answers(1, { ok: true, data: { files: [] } })).toBe(true);
  expect([env.requests.busy, env.free]).toEqual([true, [false]]);
  expect(env.answers(0, { ok: false, error: { code: 'busy', message: 'Later' } })).toBe(true);
  expect(env.answers(0, { ok: true, data: 'late' })).toBe(false);
  expect([await jobs, await changes]).toEqual([{ error: 'Later' }, { value: { files: [] } }]);
  env.relay.desktops[0]!.answer.reject(new Error('late too'));
  await flush();
  expect([env.requests.busy, env.free, env.clock.pending]).toEqual([false, [false, true], 0]);
});

it('what never gets its answer ends in its time', async () => {
  const env = setup();
  const [asked, answered] = [settledAs(env.requests.desktop('list_jobs', {})), settledAs(env.requests.answer('q-confirm', { confirmed: true }))];
  env.clock.advance(5000);
  expect(env.question()).toMatchObject({ state: 'open', error: 'the machine took too long to answer' });
  expect(env.requests.busy).toBe(true);
  env.clock.advance(25000);
  expect([await answered, await asked]).toEqual([{ error: 'the machine took too long to answer' }, { error: 'the machine took too long to answer' }]);
  expect(env.requests.busy).toBe(false);
});

it('an answer keeps its question sending until the machine takes or refuses it', async () => {
  const env = setup();
  const refused = settledAs(env.requests.answer('q-confirm', { confirmed: true }));
  expect([env.question()?.state, env.relay.sent]).toEqual(['sending', [{ type: 'answer', session: SESSION, id: 'q-confirm', confirmed: true }]]);
  expect(env.requests.receive({ type: 'error', id: 'q-confirm', message: 'too late' })).toBe(true);
  expect([await refused, env.question()]).toMatchObject([{ error: 'too late' }, { state: 'open', error: 'too late' }]);
  const taken = settledAs(env.requests.answer('q-confirm', { confirmed: true }));
  expect(env.requests.receive({ type: 'resolved', id: 'q-confirm' })).toBe(true);
  expect([await taken, env.question()]).toEqual([{ value: undefined }, undefined]);
});

it('a second answer to a question takes the place of the first, whose end changes nothing', async () => {
  const env = setup();
  const send = jest.spyOn(env.relay, 'send');
  const first = settledAs(env.requests.answer('q-confirm', { confirmed: true }));
  const second = settledAs(env.requests.answer('q-confirm', { confirmed: false }));
  expect(await first).toEqual({ error: expect.any(String) });
  env.clock.advance(4999);
  expect([env.question()?.state, send.mock.calls.length, env.clock.pending]).toEqual(['sending', 2, 1]);
  env.requests.receive({ type: 'resolved', id: 'q-confirm' });
  expect(await second).toEqual({ value: undefined });
});

it('a desktop request the machine refuses, or that can’t leave, ends with why', async () => {
  const env = setup();
  const refused = settledAs(env.requests.desktop('list_jobs', {}));
  env.relay.desktops[0]!.answer.resolve({ type: 'response', record: { success: false, error: 'not attached' } });
  expect(await refused).toEqual({ error: 'not attached' });
  env.relay.state = 'unreachable';
  expect(await settledAs(env.requests.desktop('list_jobs', {}))).toEqual({ error: 'not connected' });
  expect([env.requests.busy, env.clock.pending]).toEqual([false, 0]);
});

it('leaves to the session what answers none of its requests', () => {
  const { requests } = setup();
  for (const message of [event({ type: 'agent_start' }), { type: 'error', message: 'gone' }, { type: 'detached' }, snapshot()]) expect(requests.receive(message)).toBe(false);
});

it('closed, ends all of them with why and leaves no timer', async () => {
  const env = setup();
  const all = [env.requests.desktop('list_jobs', {}), env.requests.desktop('get_changes', {}), env.requests.answer('q-confirm', { confirmed: true })].map(settledAs);
  env.requests.close('left');
  expect(await Promise.all(all)).toEqual([{ error: 'left' }, { error: 'left' }, { error: 'left' }]);
  expect([env.question()?.state, env.requests.busy, env.clock.pending]).toEqual(['open', false, 0]);
});

it('sends nothing while the session changes its conversation', async () => {
  const env = setup();
  env.chat.view.restarting = true;
  const held = { error: 'This session is changing its conversation. Try again once it shows.' };
  const { requests } = env;
  const all = [requests.command({ type: 'abort' }), requests.commandWrite({ type: 'compact' }), requests.desktop('list_jobs', {}), requests.desktopWrite('cancel_job', {}), requests.configWrite(CONFIG, {}), requests.answer('q-confirm', { confirmed: true })];
  expect(await Promise.all(all.map(settledAs))).toEqual(all.map(() => held));
  expect([env.relay.requests, env.relay.desktops, env.relay.sent, env.question()?.state, env.clock.pending]).toEqual([[], [], [], 'open', 0]);
});

it('a method the barrier refuses never goes out, and a store write’s payload goes once', async () => {
  const { requests, relay } = setup();
  await expect(requests.desktop('set_config' as never, {})).rejects.toBeInstanceOf(DesktopMethodRefused);
  await expect(requests.desktopWrite('get_changes' as never, {})).rejects.toBeInstanceOf(DesktopMethodRefused);
  expect(relay.desktops).toEqual([]);
  void requests.configWrite(CONFIG, { theme: 'x' });
  expect(() => checkDesktopPayload(relay.desktops[0]!.payload)).toThrow(DesktopMethodRefused);
});

it('a write waits for the session for a while, and one given up on is never sent', async () => {
  const env = setup('attaching');
  const cancel = new WriteCancel();
  const cancelled = settledAs(env.requests.desktopWrite('cancel_job', {}, cancel));
  const sent = jest.fn();
  void env.requests.commandWrite({ type: 'compact' }, { timeout: false, onSent: sent });
  cancel.cancel();
  expect([env.relay.requests, sent.mock.calls]).toEqual([[], []]);
  env.become('live');
  expect([env.relay.requests, env.relay.desktops, sent.mock.calls.length]).toMatchObject([[{ command: { type: 'compact' }, timeout: false }], [], 1]);
  env.become('attaching');
  const late = settledAs(env.requests.commandWrite({ type: 'compact' }));
  env.clock.advance(WRITE_LIVE_LIMIT_MS);
  env.become('live');
  expect(env.relay.requests).toHaveLength(1);
  for (const given of [await cancelled, await late]) expect(given).toEqual({ error: expect.stringContaining('nothing was sent') });
});

describe('a command', () => {
  it('ends with its record, or with why the machine or the agent refused it', async () => {
    const env = setup();
    const all = [{ type: 'a' }, { type: 'b' }, { type: 'c' }].map((command) => settledAs(env.requests.command(command)));
    await env.reply(0, { success: true, data: 1 });
    await env.reply(1, { success: false, error: 'busy' });
    env.relay.requests[2]!.answer.reject(new RelayRequestError('lost', 'closed'));
    expect(await Promise.all(all)).toEqual([{ value: { success: true, data: 1 } }, { error: 'busy' }, { error: 'lost' }]);
    expect(env.free).toEqual([false, false, true]);
  });

  it('that starts a run is under way until the run begins, a snapshot tells, or its time ends', async () => {
    for (const ends of [
      (env: ReturnType<typeof setup>) => env.requests.runBegan(),
      (env: ReturnType<typeof setup>) => env.requests.forgetRun(),
      (env: ReturnType<typeof setup>) => env.clock.advance(RUN_START_LIMIT_MS),
    ]) {
      const env = setup();
      void env.requests.command({ type: 'prompt' });
      await env.reply(0, { data: { disposition: 'started' } });
      expect(env.requests.busy).toBe(true);
      ends(env);
      expect([env.requests.busy, env.clock.pending]).toEqual([false, 0]);
    }
  });

  it('whose run began before its answer, or whose chat was left, waits for no run', async () => {
    const env = setup();
    void env.requests.command({ type: 'prompt' });
    env.requests.runBegan();
    await env.reply(0, { data: { disposition: 'started' } });
    expect(env.requests.busy).toBe(false);
    void env.requests.command({ type: 'prompt' });
    env.become('idle');
    await env.reply(1, { data: { disposition: 'started' } });
    expect([env.requests.busy, env.clock.pending]).toEqual([false, 0]);
  });
});

import { FakeClock } from '../testing/fakeClock';
import { PortRelay } from '../testing/portRelay';
import { RelayRequestError } from '../relay/client';
import { checkDesktopPayload, claimConfigWrite, DesktopMethodRefused, type DesktopMethod, type DesktopWriteMethod } from '../relay/desktop';
import { WRITE_LIVE_LIMIT_MS, WriteCancel, WriteCancelledError } from './liveWait';
import { ConversationSession } from './session';
import { event, SESSION, snapshot } from '../testing/conversation/testFixtures';

const SCHEMA = 'gentle-shell.desktop-rpc/v1';

const widget = (line: Record<string, unknown>) => ({
  type: 'extension_ui_request',
  id: 'w-1',
  method: 'setWidget',
  widgetKey: 'gentle-desktop-rpc',
  widgetLines: [JSON.stringify({ schema: SCHEMA, ...line })],
});
const okAnswer = (requestId: string, data: unknown) => event(widget({ type: 'response', requestId, ok: true, data }));
const accepted = { type: 'response', session: SESSION, id: 'gn-9', record: { type: 'response', command: 'prompt', success: true } };

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function live() {
  const relay = new PortRelay();
  const clock = new FakeClock();
  const conv = new ConversationSession({ relay, session: SESSION, clock, desktopTimeoutMs: 30000 });
  conv.start();
  relay.deliver(snapshot());
  const payload = (i: number) => JSON.parse(relay.desktops[i].payload) as Record<string, unknown>;
  return { relay, clock, conv, payload };
}

describe('desktopRequest', () => {
  it('sends one relay `desktop` message for the session with the Desktop payload and a fresh requestId', () => {
    const { relay, conv, payload } = live();
    void conv.desktopRequest('get_change_diff', { root: 'r1', path: 'src/a.ts' });
    void conv.desktopRequest('list_jobs');
    expect(relay.desktops.map((d) => d.session)).toEqual([SESSION, SESSION]);
    expect(payload(0)).toEqual({ schema: SCHEMA, requestId: expect.any(String), method: 'get_change_diff', params: { root: 'r1', path: 'src/a.ts' } });
    expect(payload(1)).toEqual({ schema: SCHEMA, requestId: expect.any(String), method: 'list_jobs', params: {} });
    const [a, b] = [payload(0).requestId as string, payload(1).requestId as string];
    expect(a).not.toBe(b);
    for (const id of [a, b]) expect(id.length).toBeGreaterThanOrEqual(1);
    for (const id of [a, b]) expect(id.length).toBeLessThanOrEqual(64);
    expect(relay.requests).toEqual([]);
  });

  it('resolves each request with the widget answer carrying its requestId, past unrelated widget events', async () => {
    const { relay, conv, payload } = live();
    const jobs = conv.desktopRequest('list_jobs');
    const changes = conv.desktopRequest('get_changes');
    relay.desktops[0].answer.resolve(accepted);
    relay.desktops[1].answer.resolve(accepted);
    const done = jest.fn();
    void jobs.then(done);
    relay.deliver(okAnswer('someone-else-1', { jobs: ['not ours'] }));
    relay.deliver(event(widget({ seq: 12, event: 'config_changed', data: {} })));
    relay.deliver(event({ type: 'extension_ui_request', id: 'w-2', method: 'setWidget', widgetKey: 'other', widgetLines: ['x'] }));
    await flush();
    expect(done).not.toHaveBeenCalled();
    relay.deliver(okAnswer(payload(1).requestId as string, { files: [] }));
    relay.deliver(okAnswer(payload(0).requestId as string, { jobs: [{ id: 'j1' }] }));
    await expect(changes).resolves.toEqual({ files: [] });
    await expect(jobs).resolves.toEqual({ jobs: [{ id: 'j1' }] });
  });

  it('an answer that arrives before the host accepted the message still resolves it', async () => {
    const { relay, conv, payload } = live();
    const jobs = conv.desktopRequest('list_jobs');
    relay.deliver(okAnswer(payload(0).requestId as string, { jobs: [] }));
    relay.desktops[0].answer.resolve(accepted);
    await expect(jobs).resolves.toEqual({ jobs: [] });
  });

  it('rejects with the refusal when the widget answers ok: false, keeping its code', async () => {
    const { relay, conv, payload } = live();
    const asked = conv.desktopRequest('list_jobs');
    relay.desktops[0].answer.resolve(accepted);
    relay.deliver(event(widget({ type: 'response', requestId: payload(0).requestId, ok: false, error: { code: 'jobs_unavailable', message: 'No jobs here' } })));
    await expect(asked).rejects.toMatchObject({ message: 'No jobs here', kind: 'host', code: 'jobs_unavailable' });
  });

  it('rejects when the host refuses the message: an error for its id, or a failed response', async () => {
    const { relay, conv } = live();
    const one = conv.desktopRequest('list_jobs');
    const two = conv.desktopRequest('get_changes');
    relay.desktops[0].answer.reject(new RelayRequestError('unknown message type', 'host'));
    relay.desktops[1].answer.resolve({ ...accepted, record: { type: 'response', command: 'prompt', success: false, error: 'not attached' } });
    await expect(one).rejects.toMatchObject({ message: 'unknown message type', kind: 'host' });
    await expect(two).rejects.toMatchObject({ message: 'not attached', kind: 'host' });
  });

  it('times out when no answer comes, and ignores the late one', async () => {
    const { relay, clock, conv, payload } = live();
    const asked = conv.desktopRequest('get_changes');
    relay.desktops[0].answer.resolve(accepted);
    await flush();
    clock.advance(29999);
    const settled = jest.fn();
    asked.then(settled, settled);
    await flush();
    expect(settled).not.toHaveBeenCalled();
    clock.advance(1);
    await expect(asked).rejects.toMatchObject({ kind: 'timeout', message: 'the machine took too long to answer' });
    expect(() => relay.deliver(okAnswer(payload(0).requestId as string, { files: [] }))).not.toThrow();
  });

  it('rejects what is pending when the conversation stops', async () => {
    const { conv } = live();
    const asked = conv.desktopRequest('list_jobs');
    conv.stop();
    await expect(asked).rejects.toMatchObject({ kind: 'closed' });
  });

  it('keeps Desktop answers out of the transcript', () => {
    const { relay, conv, payload } = live();
    void conv.desktopRequest('list_jobs');
    const before = conv.view.transcript;
    relay.deliver(okAnswer(payload(0).requestId as string, { jobs: [] }));
    expect(conv.view.transcript).toBe(before);
  });
});

describe('what is refused or waits before anything is sent', () => {
  const waiting = () => {
    const relay = new PortRelay();
    relay.state = 'unreachable';
    const clock = new FakeClock();
    const conv = new ConversationSession({ relay, session: SESSION, clock });
    conv.start();
    const live = () => {
      relay.setState('connected');
      relay.deliver(snapshot());
    };
    return { relay, clock, conv, live };
  };

  it('a method it does not know, a store write, or a read sent as a write', async () => {
    const { relay, conv } = live();
    await expect(conv.desktopRequest('erase' as DesktopMethod)).rejects.toBeInstanceOf(DesktopMethodRefused);
    await expect(conv.desktopRequest('set_config' as DesktopMethod)).rejects.toBeInstanceOf(DesktopMethodRefused);
    await expect(conv.desktopWrite('list_jobs' as DesktopWriteMethod)).rejects.toBeInstanceOf(DesktopMethodRefused);
    await expect(conv.desktopConfigWrite({} as never, {})).rejects.toBeInstanceOf(DesktopMethodRefused);
    expect(relay.desktops).toEqual([]);
  });

  it('a store write goes with its own id, and its payload can’t be sent again', async () => {
    const { relay, conv, payload } = live();
    const written = conv.desktopConfigWrite(claimConfigWrite(), { theme: 'x' });
    void conv.desktopRequest('list_jobs');
    expect(payload(0)).toMatchObject({ method: 'set_config', params: { theme: 'x' } });
    expect(payload(0).requestId).not.toBe(payload(1).requestId);
    expect(() => checkDesktopPayload(relay.desktops[0].payload)).toThrow(DesktopMethodRefused);
    relay.deliver(okAnswer(payload(0).requestId as string, { saved: true }));
    await expect(written).resolves.toEqual({ saved: true });
  });

  it('a write waits until the session is live, and then goes once', async () => {
    const { relay, clock, conv, live } = waiting();
    void conv.desktopWrite('cancel_job', { id: 'j1' });
    const onSent = jest.fn();
    void conv.commandWrite({ type: 'compact' }, { timeout: false, onSent });
    await flush();
    expect([relay.desktops, relay.requests, onSent.mock.calls]).toEqual([[], [], []]);
    live();
    expect(relay.desktops.map(({ payload }) => JSON.parse(payload))).toMatchObject([{ method: 'cancel_job', params: { id: 'j1' } }]);
    expect(relay.requests).toMatchObject([{ command: { type: 'compact' }, timeout: false }]);
    expect(onSent).toHaveBeenCalledTimes(1);
    clock.advance(WRITE_LIVE_LIMIT_MS);
    relay.deliver(snapshot());
    expect([relay.desktops.length, relay.requests.length]).toEqual([1, 1]);
  });

  it('a write not live in time, cancelled, or whose session ended is never sent', async () => {
    const { relay, clock, conv, live } = waiting();
    const cancel = new WriteCancel();
    const cancelled = conv.desktopWrite('cancel_job', {}, { cancel });
    const late = conv.commandWrite({ type: 'compact' });
    cancel.cancel();
    await expect(cancelled).rejects.toBeInstanceOf(WriteCancelledError);
    clock.advance(WRITE_LIVE_LIMIT_MS);
    await expect(late).rejects.toMatchObject({ name: 'LinkNotLiveError' });
    live();
    relay.deliver({ type: 'error', session: SESSION, message: 'gone' });
    await expect(conv.commandWrite({ type: 'compact' })).rejects.toThrow('gone');
    expect([relay.desktops, relay.requests]).toEqual([[], []]);
  });

  it('a request while the machine is away fails at once and leaves no timer', async () => {
    const { clock, conv } = waiting();
    await expect(conv.desktopRequest('list_jobs')).rejects.toMatchObject({ kind: 'not-connected' });
    expect(clock.pending).toBe(0);
  });
});

describe('command', () => {
  it('sends any RPC command through `request` and resolves with its record', async () => {
    const { relay, conv } = live();
    const models = conv.command({ type: 'get_available_models' });
    expect(relay.requests[0].command).toEqual({ type: 'get_available_models' });
    relay.requests[0].answer.resolve({ type: 'response', record: { type: 'response', success: true, data: { models: [] } } });
    await expect(models).resolves.toMatchObject({ data: { models: [] } });
  });
});

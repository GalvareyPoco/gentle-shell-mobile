import { FakeClock } from '../testing/fakeClock';
import { PortRelay } from '../testing/portRelay';
import { RelayRequestError } from '../relay/client';
import { ConversationSession } from './session';
import { event, SESSION, snapshot } from './testFixtures';

const SCHEMA = 'gentle-shell.desktop-rpc/v1';

/** The widget record Gentle Shell answers with (`setWidget` of `gentle-desktop-rpc`). */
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
    // Nothing goes as a `/gentle:desktop` prompt.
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
    // Another client's answer, a Desktop event (no requestId) and another widget.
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
    await expect(asked).rejects.toMatchObject({ kind: 'timeout', message: 'get_changes timed out after 30000 ms' });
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

describe('command', () => {
  it('sends any RPC command through `request` and resolves with its record', async () => {
    const { relay, conv } = live();
    const models = conv.command({ type: 'get_available_models' });
    expect(relay.requests[0].command).toEqual({ type: 'get_available_models' });
    relay.requests[0].answer.resolve({ type: 'response', record: { type: 'response', success: true, data: { models: [] } } });
    await expect(models).resolves.toMatchObject({ data: { models: [] } });
  });
});

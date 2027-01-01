import { FakeClock } from '../testing/fakeClock';
import { PortRelay as FakeRelay } from '../testing/portRelay';
import { RelayRequestError } from '../relay/client';
import { ConversationSession, type ConversationView } from './session';
import { assistantMessage, confirmRequest, event, PNG, selectRequest, SESSION, snapshot, STATE, toolCall, toolResult, userMessage } from '../testing/conversation/testFixtures';
import type { ToolItem } from './types';

const RECORD_DROPPED = "Part of this session's output was over 32 MiB and was dropped. The session keeps running; the conversation was reloaded without it.";
const respond = (relay: FakeRelay, i: number, record: Record<string, unknown>) =>
  relay.requests[i].answer.resolve({ type: 'response', session: SESSION, id: `gn-${i}`, record: { type: 'response', ...record } });
const notify = (message: string, notifyType = 'info') => event({ type: 'extension_ui_request', id: `n-${message}`, method: 'notify', message, notifyType });
const page = (start: number, count: number, total: number, generation = 'g') => ({
  messages: Array.from({ length: count }, (_, i) => userMessage(`m${start + i}`)),
  historyPage: { generation, total, start, before: start > 0 ? `${generation}:${start}` : null, after: start + count < total ? `${generation}:after` : null },
});
const texts = (conv: ConversationSession) => conv.view.transcript.items.map((i) => (i.kind === 'user' ? i.text : i.kind));

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function setup(options: { connected?: boolean } = {}) {
  const relay = new FakeRelay();
  if (options.connected === false) relay.state = 'unreachable';
  const clock = new FakeClock();
  const conv = new ConversationSession({ relay, session: SESSION, clock, answerTimeoutMs: 5000 });
  const views: ConversationView[] = [];
  conv.subscribe((view) => views.push(view));
  return { relay, clock, conv, views };
}

function live(extra: Record<string, unknown> = {}) {
  const env = setup();
  env.conv.start();
  env.relay.deliver(snapshot(extra));
  return env;
}

describe('attach', () => {
  it('attaches on start, asking for history pages (relay.rs paged_attach), and is live with the snapshot', () => {
    const { relay, conv, views } = setup();
    conv.start();
    expect(relay.attaches.map((a) => [a.session, a.historyPaging])).toEqual([[SESSION, true]]);
    expect(conv.view.status).toBe('attaching');
    relay.deliver(snapshot());
    expect(conv.view.status).toBe('live');
    expect(conv.view.transcript.items).toHaveLength(6);
    expect(views.at(-1)).toBe(conv.view);
  });

  it('ignores records of other sessions and records before the snapshot', () => {
    const { relay, conv } = setup();
    conv.start();
    relay.deliver(event({ type: 'message_start', message: userMessage('early') }));
    relay.deliver(snapshot({ messages: [] }));
    relay.deliver(event({ type: 'message_start', message: userMessage('elsewhere') }, 'other'));
    relay.deliver(event({ type: 'message_start', message: userMessage('here') }));
    expect(conv.view.transcript.items.map((i) => (i.kind === 'user' ? i.text : i.kind))).toEqual(['here']);
  });

  it('applies records and resolved', () => {
    const { relay, conv } = live();
    relay.deliver(event(confirmRequest));
    expect(conv.view.transcript.questions.map((q) => q.id)).toEqual(['q-confirm']);
    relay.deliver({ type: 'resolved', session: SESSION, id: 'q-confirm' });
    expect(conv.view.transcript.questions).toEqual([]);
  });

  it('re-attaches after detached, and loads the new snapshot', () => {
    const { relay, conv } = live();
    relay.deliver({ type: 'detached', session: SESSION, reason: 'restarted' });
    expect(relay.attaches).toHaveLength(2);
    expect(conv.view.status).toBe('attaching');
    relay.deliver(snapshot({ messages: [userMessage('fresh')] }));
    expect(conv.view.status).toBe('live');
    expect(conv.view.transcript.items).toHaveLength(1);
  });

  describe('a snapshot while it is live, of the agent that woke behind it', () => {
    const woken = (extra: Record<string, unknown> = {}) => snapshot({ messages: [userMessage('before'), userMessage('Go on')], state: { ...STATE, isStreaming: true }, ...extra });

    it('is the conversation from then on, with no new attach', () => {
      const { relay, conv } = live({ messages: [userMessage('before')] });
      relay.deliver(woken());
      expect(texts(conv)).toEqual(['before', 'Go on']);
      expect(conv.view).toMatchObject({ status: 'live', transcript: { agent: { working: true } } });
      relay.deliver(event({ type: 'message_start', message: userMessage('More') }));
      expect(texts(conv)).toEqual(['before', 'Go on', 'More']);
      expect(relay.attaches).toHaveLength(1);
    });

    it('leaves the message that woke it to its own answer', async () => {
      const { relay, conv } = live({ messages: [userMessage('before')] });
      const sent = conv.send('Go on');
      relay.deliver(woken());
      respond(relay, 0, { command: 'prompt', success: true });
      await expect(sent).resolves.toMatchObject({ success: true });
    });

    it('keeps the ! command that woke it, and its output', async () => {
      const { relay, conv } = live({ messages: [userMessage('before')] });
      const sent = conv.send('!ls');
      await flush();
      relay.deliver(woken({ state: STATE }));
      expect(conv.view.transcript.items.at(-1)).toMatchObject({ kind: 'shell', command: 'ls', status: 'running' });
      respond(relay, 0, { command: 'bash', success: true, data: { exitCode: 0, output: 'README.md' } });
      await sent;
      expect(conv.view.transcript.items.filter((item) => item.kind === 'shell')).toMatchObject([{ command: 'ls', status: 'done', output: 'README.md' }]);
    });
  });

  it('a detached before the snapshot belongs to the previous attachment', () => {
    const { relay, conv } = setup();
    conv.start();
    relay.deliver({ type: 'detached', session: SESSION });
    expect(relay.attaches).toHaveLength(1);
  });

  it('waits for the connection, re-attaches when it comes back', () => {
    const { relay, conv } = setup({ connected: false });
    conv.start();
    expect(relay.attaches).toHaveLength(0);
    expect(conv.view.status).toBe('reconnecting');
    relay.setState('connected');
    expect(relay.attaches).toHaveLength(1);
    relay.deliver(snapshot());
    relay.setState('unreachable');
    expect(conv.view.status).toBe('reconnecting');
    expect(conv.view.transcript.items).toHaveLength(6);
    relay.setState('connected');
    expect(relay.attaches).toHaveLength(2);
    relay.deliver(snapshot());
    expect(conv.view.status).toBe('live');
  });

  it('ends when the host refuses the attach', async () => {
    const { relay, conv } = setup();
    conv.start();
    relay.attaches[0].answer.reject(new RelayRequestError('no such session', 'host'));
    await flush();
    expect(conv.view).toMatchObject({ status: 'ended', endedReason: 'The server refused this session: no such session.', endedLog: [] });
    relay.setState('unreachable');
    relay.setState('connected');
    expect(relay.attaches).toHaveLength(1);
  });

  it('a record too large for the relay resyncs (detach, then attach) and says so after the new snapshot (session.rs resync, events.rs RECORD_DROPPED)', async () => {
    const { relay, conv } = live();
    relay.deliver({ type: 'error', session: SESSION, message: 'session record exceeds the relay line limit' });
    await flush();
    expect(relay.detaches).toEqual([SESSION]);
    expect(relay.attaches).toHaveLength(2);
    expect(relay.attaches[1].historyPaging).toBe(true);
    relay.deliver(snapshot());
    expect(conv.view.transcript.items.at(-1)).toMatchObject({ kind: 'notice', tone: 'warn', text: RECORD_DROPPED });
  });

  it('another refusal without an id ends the session with the desktop words', () => {
    const { relay, conv } = live();
    relay.deliver({ type: 'error', session: SESSION, message: 'that session hibernated' });
    expect(conv.view).toMatchObject({ status: 'ended', endedReason: 'The server refused this session: that session hibernated.', endedLog: [] });
  });

  it('stop unsubscribes and detaches', () => {
    const { relay, conv } = live();
    conv.stop();
    expect(relay.detaches).toEqual([SESSION]);
    expect(relay.listening).toBe(0);
    expect(conv.view.status).toBe('idle');
  });
});

describe('an agent that stops (pi-rpc remote/session.rs 8cb2aa0: AGENT_STOPPED, stop_details, stderr_tail.rs)', () => {
  const STOPPED = "the session's agent stopped";
  const stopped = (extra: Record<string, unknown> = {}) => ({ type: 'detached', session: SESSION, reason: STOPPED, ...extra });

  it('before the first snapshot, ends with its exit code and stderr lines, and attaches no more', () => {
    const { relay, conv } = setup();
    conv.start();
    relay.deliver(stopped({ exitCode: 1, stderr: ['Error: no API key', 'at main.js:3'] }));
    expect(conv.view).toMatchObject({
      status: 'ended',
      endedReason: "The session's agent stopped: the agent exited with code 1.",
      endedLog: ['Error: no API key', 'at main.js:3'],
    });
    relay.setState('unreachable');
    relay.setState('connected');
    expect(relay.attaches).toHaveLength(1);
  });

  it('without an exit code or stderr, says only that it stopped', () => {
    const { relay, conv } = setup();
    conv.start();
    relay.deliver(stopped());
    expect(conv.view).toMatchObject({ status: 'ended', endedReason: "The session's agent stopped.", endedLog: [] });
  });

  it('ignores wrongly typed and out-of-range fields', () => {
    for (const exitCode of ['1', 1.5, 2 ** 31, -(2 ** 31) - 1, null, true]) {
      const { relay, conv } = setup();
      conv.start();
      relay.deliver(stopped({ exitCode, stderr: 'boom' }));
      expect(conv.view).toMatchObject({ endedReason: "The session's agent stopped.", endedLog: [] });
    }
    const { relay, conv } = setup();
    conv.start();
    relay.deliver(stopped({ exitCode: -(2 ** 31), stderr: [3, null, 'kept', { line: 'x' }] }));
    expect(conv.view).toMatchObject({ endedReason: "The session's agent stopped: the agent exited with code -2147483648.", endedLog: ['kept'] });
  });

  it('keeps the last 12 non-blank stderr lines, without line ends, each cut to 240 characters with an ellipsis', () => {
    const { relay, conv } = setup();
    conv.start();
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}\r\n`);
    relay.deliver(stopped({ exitCode: 2, stderr: [...lines, '   ', '', 'é'.repeat(1000)] }));
    const log = conv.view.endedLog;
    expect(log).toHaveLength(12);
    expect(log.slice(0, 11)).toEqual(Array.from({ length: 11 }, (_, i) => `line ${i + 10}`));
    expect(log[11]).toBe(`${'é'.repeat(239)}…`);
  });

  it('after the snapshot, re-attaches as for any detach', () => {
    const { relay, conv } = live();
    relay.deliver(stopped({ exitCode: 1 }));
    expect(relay.attaches).toHaveLength(2);
    expect(conv.view).toMatchObject({ status: 'attaching', endedReason: null, endedLog: [] });
  });

  it('before the snapshot of a re-attach it may belong to the previous attachment: ignored', () => {
    const { relay, conv } = live();
    relay.deliver({ type: 'detached', session: SESSION, reason: 'restarted' });
    relay.deliver(stopped({ exitCode: 1 }));
    expect(conv.view.status).toBe('attaching');
    expect(relay.attaches).toHaveLength(2);
  });

  it('after a reconnect, before the new connection’s first snapshot, it ends the session', () => {
    const { relay, conv } = live();
    relay.setState('unreachable');
    relay.setState('connected');
    relay.deliver(stopped({ exitCode: 3 }));
    expect(conv.view).toMatchObject({ status: 'ended', endedReason: "The session's agent stopped: the agent exited with code 3." });
  });

  it('a refusal carrying a stopped agent’s details shows them (relay.rs error_with_details)', () => {
    const { relay, conv } = live();
    relay.deliver({ type: 'error', session: SESSION, message: STOPPED, exitCode: 1, stderr: ['fatal: bad config'] });
    expect(conv.view).toMatchObject({ status: 'ended', endedReason: "The server refused this session: the session's agent stopped.", endedLog: ['fatal: bad config'] });
  });

  it('a refused attach carrying them shows them too', async () => {
    const { relay, conv } = setup();
    conv.start();
    relay.attaches[0].answer.reject(new RelayRequestError(STOPPED, 'host', { type: 'error', session: SESSION, message: STOPPED, exitCode: 127, stderr: ['pi: not found'] }));
    await flush();
    expect(conv.view).toMatchObject({ status: 'ended', endedReason: "The server refused this session: the session's agent stopped.", endedLog: ['pi: not found'] });
  });
});

describe('commands', () => {
  it('prompt sends the command with its images', async () => {
    const { relay, conv } = live();
    const sent = conv.prompt('Fix it', [{ type: 'image', mimeType: 'image/png', data: PNG.data }]);
    expect(relay.requests[0].session).toBe(SESSION);
    expect(relay.requests[0].command).toEqual({ type: 'prompt', message: 'Fix it', images: [{ type: 'image', mimeType: 'image/png', data: PNG.data }] });
    relay.requests[0].answer.resolve({ type: 'response', session: SESSION, id: 'gn-1', record: { type: 'response', command: 'prompt', success: true } });
    await expect(sent).resolves.toMatchObject({ command: 'prompt', success: true });
  });

  it('prompt without images sends no images field', () => {
    const { relay, conv } = live();
    void conv.prompt('hello');
    expect(relay.requests[0].command).toEqual({ type: 'prompt', message: 'hello' });
  });

  it('send prompts while idle and, while the agent works, prompts with streamingBehavior steer (attachments.rs prompt_command)', () => {
    const { relay, conv } = live();
    void conv.send('first');
    relay.deliver(event({ type: 'agent_start' }));
    void conv.send('change course', [{ type: 'image', mimeType: 'image/png', data: PNG.data }]);
    expect(relay.requests.map((r) => r.command)).toEqual([
      { type: 'prompt', message: 'first' },
      { type: 'prompt', message: 'change course', images: [{ type: 'image', mimeType: 'image/png', data: PNG.data }], streamingBehavior: 'steer' },
    ]);
  });

  describe('! shell commands (submit.rs `send` 245-270, `run_shell` 306-337; events.rs 190-194; transcript.rs `start_shell` 451-471, `finish_shell` 524-541, `reject_shell` 506-522)', () => {
    const shells = (conv: ConversationSession) => conv.view.transcript.items.filter((i) => i.kind === 'shell');

    it('a line starting with ! runs through the RPC bash command, shows a running shell item, streams its output and ends with the exit code', async () => {
      const { relay, conv } = live({ messages: [] });
      const sent = conv.send('  !ls -la ');
      expect(relay.requests.map((r) => r.command)).toEqual([{ type: 'bash', command: 'ls -la', excludeFromContext: false }]);
      expect(shells(conv)).toEqual([expect.objectContaining({ kind: 'shell', command: 'ls -la', output: '', exitCode: null, status: 'running' })]);
      relay.deliver(event({ type: 'bash_execution_update', delta: 'total 8\n' }));
      relay.deliver(event({ type: 'bash_execution_update', delta: 'a.txt\n' }));
      expect(shells(conv)[0]).toMatchObject({ output: 'total 8\na.txt\n', status: 'running' });
      expect(conv.view.transcript.diagnostics.ignoredTypes.bash_execution_update).toBeUndefined();
      respond(relay, 0, { command: 'bash', success: true, data: { output: 'total 8\na.txt\n', exitCode: 0, cancelled: false, truncated: false } });
      await expect(sent).resolves.toMatchObject({ command: 'bash' });
      expect(shells(conv)[0]).toMatchObject({ output: 'total 8\na.txt\n', exitCode: 0, status: 'done' });
    });

    it('!! keeps the output out of the agent’s context; a non-zero exit fails; the final output fills a shell that streamed none', async () => {
      const { relay, conv } = live({ messages: [] });
      void conv.send('!!cat .env.example');
      expect(relay.requests[0].command).toEqual({ type: 'bash', command: 'cat .env.example', excludeFromContext: true });
      respond(relay, 0, { command: 'bash', success: true, data: { output: 'no such file\n', exitCode: 1 } });
      await flush();
      expect(shells(conv)[0]).toMatchObject({ output: 'no such file\n', exitCode: 1, status: 'failed' });
    });

    it('a bare ! sends nothing; ! goes as bash while the agent works too, never as a steer', () => {
      const { relay, conv } = live({ messages: [] });
      void conv.send('!  ');
      void conv.send('!!');
      expect(relay.requests).toEqual([]);
      expect(shells(conv)).toEqual([]);
      relay.deliver(event({ type: 'agent_start' }));
      void conv.send('!pwd');
      expect(relay.requests.map((r) => r.command)).toEqual([{ type: 'bash', command: 'pwd', excludeFromContext: false }]);
    });

    it('a refused bash becomes a result card with what it printed and the error', async () => {
      const { relay, conv } = live({ messages: [] });
      const sent = conv.send('!make');
      relay.deliver(event({ type: 'bash_execution_update', delta: 'make: starting\n' }));
      respond(relay, 0, { command: 'bash', success: false, error: 'Bash is disabled' });
      await sent.catch(() => undefined);
      await flush();
      expect(shells(conv)).toEqual([]);
      const card = conv.view.transcript.items.find((i) => i.kind === 'commandOutput');
      expect(card).toMatchObject({ command: 'make', notices: [{ tone: 'info', text: 'make: starting\n' }, { tone: 'bad', text: 'Bash is disabled' }] });
    });
  });

  it('requeue sends steer or follow_up by the message’s queue (rpc.rs requeue); abort sends abort', () => {
    const { relay, conv } = live({ state: { ...STATE, isStreaming: true } });
    void conv.requeue({ kind: 'steering', text: 'wait' });
    void conv.requeue({ kind: 'followUp', text: 'then' });
    void conv.abort();
    expect(relay.requests.map((r) => r.command)).toEqual([{ type: 'steer', message: 'wait' }, { type: 'follow_up', message: 'then' }, { type: 'abort' }]);
  });

  it('a refused command rejects with the backend error', async () => {
    const { relay, conv } = live();
    const sent = conv.prompt('x');
    relay.requests[0].answer.resolve({ type: 'response', session: SESSION, id: 'gn-1', record: { type: 'response', command: 'prompt', success: false, error: 'busy' } });
    await expect(sent).rejects.toThrow('busy');
  });
});

describe('answers', () => {
  it.each([
    [{ confirmed: true }, 'q-confirm'],
    [{ confirmed: false }, 'q-confirm'],
    [{ value: 'Allow' }, 'q-select'],
    [{ cancelled: true as const }, 'q-select'],
  ])('sends the relay answer shape %j and records it once resolved', async (payload, id) => {
    const { relay, conv } = live({ questions: [confirmRequest, selectRequest] });
    const done = conv.answer(id, payload);
    expect(relay.sent).toEqual([{ type: 'answer', session: SESSION, id, ...payload }]);
    expect(conv.view.transcript.questions.find((q) => q.id === id)?.state).toBe('sending');
    relay.deliver({ type: 'resolved', session: SESSION, id });
    await expect(done).resolves.toBeUndefined();
    expect(conv.view.transcript.questions.find((q) => q.id === id)).toBeUndefined();
    expect(conv.view.transcript.items).toHaveLength(6);
  });

  it('a refused answer reopens the question with the error', async () => {
    const { relay, conv } = live({ questions: [confirmRequest] });
    const done = conv.answer('q-confirm', { confirmed: true });
    relay.deliver({ type: 'error', session: SESSION, id: 'q-confirm', message: 'already answered' });
    await expect(done).rejects.toThrow('already answered');
    expect(conv.view.transcript.questions[0]).toMatchObject({ state: 'open', error: 'already answered' });
  });

  it('an answer that is not confirmed in time fails', async () => {
    const { clock, conv } = live({ questions: [confirmRequest] });
    const done = conv.answer('q-confirm', { confirmed: true });
    clock.advance(5000);
    await expect(done).rejects.toThrow('the machine took too long to answer');
    expect(conv.view.transcript.questions[0].state).toBe('open');
  });

  it('a second answer to the same question takes the place of the first', async () => {
    const { relay, clock, conv } = live({ questions: [selectRequest] });
    const first = conv.answer('q-select', { value: 'Allow' });
    const second = conv.answer('q-select', { value: 'Block' });
    await expect(first).rejects.toMatchObject({ kind: 'closed' });
    expect(conv.view.transcript.questions[0]).toMatchObject({ state: 'sending', error: '' });
    relay.deliver({ type: 'resolved', session: SESSION, id: 'q-select' });
    await expect(second).resolves.toBeUndefined();
    expect(clock.pending).toBe(0);
  });

  it.each([
    ['left', (conv: ConversationSession) => conv.stop()],
    ['put in the background', (conv: ConversationSession) => conv.suspend()],
  ])('one still waiting when the conversation is %s fails and opens its question again', async (_how, leave) => {
    const { clock, conv } = live({ questions: [confirmRequest] });
    const done = conv.answer('q-confirm', { confirmed: true });
    const asked = conv.desktopRequest('list_jobs');
    leave(conv);
    const why = await done.catch((error: Error) => error.message);
    await expect(done).rejects.toMatchObject({ kind: 'closed' });
    await expect(asked).rejects.toMatchObject({ kind: 'closed', message: why });
    expect(conv.view.transcript.questions[0]).toMatchObject({ state: 'open', error: why });
    expect(clock.pending).toBe(0);
  });

  it('a refusal of something nobody waits for any more does not end the session', async () => {
    const { relay, clock, conv } = live({ questions: [confirmRequest] });
    const done = conv.answer('q-confirm', { confirmed: true });
    clock.advance(5000);
    await expect(done).rejects.toMatchObject({ kind: 'timeout' });
    relay.deliver({ type: 'error', session: SESSION, id: 'q-confirm', message: 'already answered' });
    expect(conv.view).toMatchObject({ status: 'live', transcript: { questions: [{ state: 'open', error: 'the machine took too long to answer' }] } });
    relay.deliver({ type: 'resolved', session: SESSION, id: 'q-confirm' });
    expect(conv.view.transcript.questions).toEqual([]);
  });

  it('an answer while disconnected fails at once', async () => {
    const { relay, conv } = live({ questions: [confirmRequest] });
    relay.setState('unreachable');
    await expect(conv.answer('q-confirm', { confirmed: true })).rejects.toThrow('not connected');
    expect(conv.view.transcript.questions[0]).toMatchObject({ state: 'open', error: 'not connected' });
  });
});

describe('surface outcomes', () => {
  it("hands the generative UI extension's answers to its listeners, and nothing else", () => {
    const { relay, conv } = live();
    const seen: unknown[] = [];
    const off = conv.onSurfaceOutcome((o) => seen.push(o));
    const { items, diagnostics } = conv.view.transcript;
    const outcome = (line: Record<string, unknown>) =>
      event({ type: 'extension_ui_request', id: 'w', method: 'setWidget', widgetKey: 'gentle-ui.outcome', widgetLines: [JSON.stringify(line)] });
    relay.deliver(outcome({ id: 'setup', version: 1, ok: false, error: 'stale' }));
    relay.deliver(event({ type: 'extension_ui_request', id: 'w', method: 'setWidget', widgetKey: 'gentle-ui.outcome' }));
    expect(seen).toEqual([{ id: 'setup', version: 1, ok: false, error: 'stale' }]);
    expect(conv.view.transcript.items).toBe(items);
    expect(conv.view.transcript.diagnostics).toEqual(diagnostics);
    off();
    relay.deliver(outcome({ id: 'setup', version: 1, ok: true }));
    expect(seen).toHaveLength(1);
  });
});

describe('extension command output (rpc.rs send_prompt_as, builtins.rs Capture)', () => {
  it('gathers the notices of a /command until 1.5 s after Pi says handled, into one card', async () => {
    const { relay, clock, conv } = live({ messages: [] });
    void conv.send('/gentle:doctor');
    relay.deliver(notify('checking'));
    relay.deliver(notify('broken', 'error'));
    expect(conv.view.transcript.items).toEqual([]);
    respond(relay, 0, { command: 'prompt', success: true, data: { disposition: 'handled' } });
    await flush();
    clock.advance(1000);
    relay.deliver(notify('late but in time', 'warning'));
    clock.advance(500);
    expect(conv.view.transcript.items).toEqual([
      {
        kind: 'commandOutput',
        key: expect.any(String),
        command: '/gentle:doctor',
        notices: [
          { tone: 'info', text: 'checking' },
          { tone: 'bad', text: 'broken' },
          { tone: 'warn', text: 'late but in time' },
        ],
      },
    ]);
  });

  it('a command that started a turn gathers nothing; outside a command only an error shows, as a notice', async () => {
    const { relay, conv } = live({ messages: [] });
    void conv.send('/skill:docs');
    respond(relay, 0, { command: 'prompt', success: true, data: { disposition: 'prompt' } });
    await flush();
    relay.deliver(notify('Saved'));
    relay.deliver(notify('Careful', 'warning'));
    relay.deliver(notify('Broke', 'error'));
    expect(conv.view.transcript.items.map((i) => i.kind === 'notice' && [i.tone, i.text])).toEqual([['bad', 'Broke']]);
  });
});

describe('images sent by reference (view.rs fetch_image)', () => {
  it('fetchImage asks get_image and resolves with the image', async () => {
    const { relay, conv } = live();
    const got = conv.fetchImage('ab12-300');
    expect(relay.requests[0].command).toEqual({ type: 'get_image', ref: 'ab12-300' });
    respond(relay, 0, { command: 'get_image', success: true, data: { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' } });
    await expect(got).resolves.toEqual({ mimeType: 'image/jpeg', data: 'AAAA' });
  });

  it('one the server no longer has resolves null; another failure rejects (asked again later)', async () => {
    const { relay, conv } = live();
    const gone = conv.fetchImage('a');
    const lost = conv.fetchImage('b');
    respond(relay, 0, { command: 'get_image', success: false, error: 'that image is no longer here: it is too large to send' });
    relay.requests[1].answer.reject(new RelayRequestError('connection closed', 'closed'));
    await expect(gone).resolves.toBeNull();
    await expect(lost).rejects.toThrow('connection closed');
  });
});

describe('history pages (history.rs)', () => {
  it('a paged snapshot can load older pages; each adjacent page goes before what is shown', async () => {
    const { relay, conv } = live(page(60, 50, 110));
    expect(conv.view.history).toEqual({ older: true, status: null });
    conv.loadOlder();
    expect(conv.view.history.status).toBe('loading');
    expect(relay.requests.map((r) => r.command)).toEqual([{ type: 'get_history_page', cursor: 'g:60' }]);
    conv.loadOlder();
    expect(relay.requests).toHaveLength(1);
    relay.deliver(event({ type: 'message_start', message: userMessage('live') }));
    respond(relay, 0, { command: 'get_history_page', success: true, data: page(10, 50, 110) });
    await flush();
    expect(texts(conv)).toEqual([...Array.from({ length: 100 }, (_, i) => `m${10 + i}`), 'live']);
    expect(new Set(conv.view.transcript.items.map((i) => i.key)).size).toBe(101);
    expect(conv.view.history).toEqual({ older: true, status: null });
    conv.loadOlder();
    respond(relay, 1, { command: 'get_history_page', success: true, data: page(0, 10, 110) });
    await flush();
    expect(texts(conv)[0]).toBe('m0');
    expect(conv.view.history).toEqual({ older: false, status: null });
    conv.loadOlder();
    expect(relay.requests).toHaveLength(2);
  });

  it('after older pages load, the newest messages stay in place: scrolling back down needs no re-attach (the desktop pages back down over a 3-page window, history.rs `WINDOW`; the phone keeps every page)', async () => {
    const { relay, conv } = live(page(60, 50, 110));
    conv.loadOlder();
    respond(relay, 0, { command: 'get_history_page', success: true, data: page(10, 50, 110) });
    await flush();
    conv.loadOlder();
    respond(relay, 1, { command: 'get_history_page', success: true, data: page(0, 10, 110) });
    await flush();
    relay.deliver(event({ type: 'message_start', message: userMessage('newest') }));
    expect(texts(conv).slice(-3)).toEqual(['m108', 'm109', 'newest']);
    expect(texts(conv)).toHaveLength(111);
    expect(relay.attaches).toHaveLength(1);
    expect(relay.requests.map((r) => r.command.type)).toEqual(['get_history_page', 'get_history_page']);
  });

  it('after a reload mid-step, the open step runs, and loading older pages keeps what it shows (running, then done)', async () => {
    const newest = page(60, 49, 110);
    const messages = [...newest.messages, assistantMessage([toolCall('c9', 'bash', { command: 'npm test' })], { stopReason: 'toolUse' })];
    const { relay, conv } = live({ messages, historyPage: { ...newest.historyPage, after: null }, state: { ...STATE, isStreaming: true } });
    const step = () => conv.view.transcript.items.filter((i): i is ToolItem => i.kind === 'tool').map((s) => s.status);
    expect(step()).toEqual(['running']);
    conv.loadOlder();
    respond(relay, 0, { command: 'get_history_page', success: true, data: page(10, 50, 110) });
    await flush();
    expect(texts(conv)[0]).toBe('m10');
    expect(step()).toEqual(['running']);
    relay.deliver(event({ type: 'tool_execution_end', toolCallId: 'c9', toolName: 'bash', result: { content: [{ type: 'text', text: 'ok' }] }, isError: false, durationMs: 5 }));
    expect(step()).toEqual(['done']);
    conv.loadOlder();
    respond(relay, 1, { command: 'get_history_page', success: true, data: page(0, 10, 110) });
    await flush();
    expect(texts(conv)[0]).toBe('m0');
    expect(step()).toEqual(['done']);
  });

  it('a step shown as an orphan result gains its call’s name and arguments when the page holding the call loads', async () => {
    const newest = page(60, 50, 110);
    const orphan = { role: 'toolResult', toolCallId: 'c1', content: [{ type: 'text', text: '# readme' }], isError: false };
    const { relay, conv } = live({ ...newest, messages: [orphan, ...newest.messages.slice(1)] });
    const steps = () => conv.view.transcript.items.filter((i): i is ToolItem => i.kind === 'tool').map(({ callId, name, args, output, status }) => ({ callId, name, args, output, status }));
    expect(steps()).toEqual([{ callId: 'c1', name: '', args: {}, output: '# readme', status: 'done' }]);
    conv.loadOlder();
    const older = page(10, 50, 110);
    const call = assistantMessage([toolCall('c1', 'read', { path: 'README.md' })], { stopReason: 'toolUse' });
    respond(relay, 0, { command: 'get_history_page', success: true, data: { ...older, messages: [...older.messages.slice(0, 49), call] } });
    await flush();
    expect(steps()).toEqual([{ callId: 'c1', name: 'read', args: { path: 'README.md' }, output: '# readme', status: 'done' }]);
    expect(texts(conv).slice(47, 52)).toEqual(['m57', 'm58', 'assistant', 'tool', 'm61']);
    expect(new Set(conv.view.transcript.items.map((i) => i.key)).size).toBe(conv.view.transcript.items.length);
  });

  it('a call id repeated across pages keeps each occurrence’s own content and state; the open one still runs, then ends alone', async () => {
    const newest = page(60, 49, 110);
    const messages = [...newest.messages, assistantMessage([toolCall('c1', 'bash', { command: 'new' })], { stopReason: 'toolUse' })];
    const { relay, conv } = live({ messages, historyPage: { ...newest.historyPage, after: null }, state: { ...STATE, isStreaming: true } });
    const steps = () => conv.view.transcript.items.filter((i): i is ToolItem => i.kind === 'tool').map(({ callId, args, output, status }) => ({ callId, args, output, status }));
    expect(steps()).toEqual([{ callId: 'c1', args: { command: 'new' }, output: '', status: 'running' }]);
    conv.loadOlder();
    const older = page(10, 50, 110);
    const repeated = [assistantMessage([toolCall('c1', 'bash', { command: 'old' })], { stopReason: 'toolUse' }), toolResult('c1', 'bash', 'old out', true)];
    respond(relay, 0, { command: 'get_history_page', success: true, data: { ...older, messages: [...older.messages.slice(0, 47), ...repeated, older.messages[49]] } });
    await flush();
    const both = [
      { callId: 'c1', args: { command: 'old' }, output: 'old out', status: 'failed' },
      { callId: 'c1', args: { command: 'new' }, output: '', status: 'running' },
    ];
    expect(steps()).toEqual(both);
    expect(new Set(conv.view.transcript.items.map((i) => i.key)).size).toBe(conv.view.transcript.items.length);
    relay.deliver(event({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'bash', result: { content: [{ type: 'text', text: 'new out' }] }, isError: false, durationMs: 5 }));
    const ended = [both[0], { callId: 'c1', args: { command: 'new' }, output: 'new out', status: 'done' }];
    expect(steps()).toEqual(ended);
    conv.loadOlder();
    respond(relay, 1, { command: 'get_history_page', success: true, data: page(0, 10, 110) });
    await flush();
    expect(texts(conv)[0]).toBe('m0');
    expect(steps()).toEqual(ended);
    expect(new Set(conv.view.transcript.items.map((i) => i.key)).size).toBe(conv.view.transcript.items.length);
  });

  describe('when the agent that woke sends its snapshot, whose pages are new', () => {
    const numbered = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `m${from + i}`);

    it('leaves the pages loaded before, which can be read again', async () => {
      const { relay, conv } = live(page(60, 50, 110));
      conv.loadOlder();
      respond(relay, 0, { command: 'get_history_page', success: true, data: page(10, 50, 110) });
      await flush();
      relay.deliver(snapshot(page(62, 50, 112, 'h')));
      expect(texts(conv)).toEqual(numbered(62, 112));
      expect(conv.view.history).toEqual({ older: true, status: null });
      conv.loadOlder();
      expect(relay.requests[1].command).toEqual({ type: 'get_history_page', cursor: 'h:62' });
      respond(relay, 1, { command: 'get_history_page', success: true, data: page(12, 50, 112, 'h') });
      await flush();
      expect(texts(conv)).toEqual(numbered(12, 112));
      expect(new Set(conv.view.transcript.items.map((i) => i.key)).size).toBe(100);
    });

    it.each([
      ['its page', { success: true, data: page(10, 50, 110) }],
      ['a refusal', { success: false, error: 'history page unavailable or expired' }],
    ])('takes %s asked for before for nothing, and loads on', async (_, late) => {
      const { relay, conv } = live(page(60, 50, 110));
      conv.loadOlder();
      expect(conv.view.history.status).toBe('loading');
      relay.deliver(snapshot(page(62, 50, 112, 'h')));
      expect(conv.view.history).toEqual({ older: true, status: null });
      respond(relay, 0, { command: 'get_history_page', ...late });
      await flush();
      expect(texts(conv)).toEqual(numbered(62, 112));
      expect(conv.view.history).toEqual({ older: true, status: null });
      conv.loadOlder();
      respond(relay, 1, { command: 'get_history_page', success: true, data: page(12, 50, 112, 'h') });
      await flush();
      expect(texts(conv)).toEqual(numbered(12, 112));
    });

    it('and is short enough for no pages, has it all', async () => {
      const { relay, conv } = live(page(60, 50, 110));
      conv.loadOlder();
      relay.deliver(snapshot({ messages: [userMessage('one')] }));
      respond(relay, 0, { command: 'get_history_page', success: true, data: page(10, 50, 110) });
      await flush();
      expect(texts(conv)).toEqual(['one']);
      expect(conv.view.history).toEqual({ older: false, status: null });
    });
  });

  it('a failed or non-adjacent page offers a retry of the same request', async () => {
    const { relay, conv } = live(page(60, 50, 110));
    conv.loadOlder();
    respond(relay, 0, { command: 'get_history_page', success: true, data: page(0, 10, 110) });
    await flush();
    expect(conv.view.history.status).toBe('retry');
    expect(texts(conv)[0]).toBe('m60');
    conv.retryHistory();
    expect(relay.requests[1].command).toEqual({ type: 'get_history_page', cursor: 'g:60' });
    respond(relay, 1, { command: 'get_history_page', success: false, error: 'history page unavailable or expired' });
    await flush();
    expect(conv.view.history.status).toBe('retry');
  });

  it('an unpaged snapshot, or one whose page has newer ones after it, loads no older pages', () => {
    const { relay, conv } = live({ omittedMessages: 3 });
    expect(conv.view.history.older).toBe(false);
    conv.loadOlder();
    expect(relay.requests).toHaveLength(0);
    const other = live({ messages: page(0, 10, 20).messages, historyPage: { generation: 'g', total: 20, start: 0, before: null, after: 'g:1' } });
    expect(other.conv.view.history.older).toBe(false);
  });

  it('a page of one huge message fetches its last chunk (get_history_chunk) and shows it', async () => {
    const huge = { role: 'user', content: '…', historyRef: 'r1', historyBytes: 196615, historyLast: 196608 };
    const { relay, conv } = live({ messages: [huge], historyPage: { generation: 'g', total: 5, start: 4, before: 'g:4', after: null } });
    expect(relay.requests[0].command).toEqual({ type: 'get_history_chunk', ref: 'r1', offset: 196608 });
    respond(relay, 0, { command: 'get_history_chunk', success: true, data: { text: 'the end', start: 196608, previous: 131072, next: null } });
    await flush();
    expect(texts(conv)).toEqual(['the end']);
  });
});

describe('what was on its way when the conversation is read again', () => {
  const huge = { role: 'user', content: '…', historyRef: 'r1', historyBytes: 7, historyLast: 0 };
  const chunk = { command: 'get_history_chunk', success: true, data: { text: 'the end', start: 0, previous: null, next: null } };
  const loading = () => {
    const env = live(page(60, 50, 110));
    env.conv.loadOlder();
    return env;
  };
  const again = snapshot(page(62, 50, 112, 'h'));

  it.each([
    ['a reconnection', ({ relay }: ReturnType<typeof live>) => (relay.setState('unreachable'), relay.setState('connected'))],
    ['the background', ({ conv }: ReturnType<typeof live>) => (conv.suspend(), conv.resume())],
    ['a detach', ({ relay }: ReturnType<typeof live>) => relay.deliver({ type: 'detached', session: SESSION, reason: 'restarted' })],
    ['a reload', ({ conv }: ReturnType<typeof live>) => conv.reload()],
  ])('a page asked for before %s is taken for nothing, before the new snapshot and after it', async (_what, away) => {
    for (const late of [false, true]) {
      const env = loading();
      const answer = () => respond(env.relay, 0, { command: 'get_history_page', success: true, data: page(10, 50, 110) });
      away(env);
      if (!late) answer();
      await flush();
      env.conv.loadOlder();
      env.conv.retryHistory();
      expect(env.relay.requests).toHaveLength(1);
      env.relay.deliver(again);
      if (late) answer();
      await flush();
      expect([texts(env.conv).length, texts(env.conv)[0], env.conv.view.history]).toEqual([50, 'm62', { older: true, status: null }]);
    }
  });

  it('a page lost with the connection asks for nothing and offers no Retry until it is back', async () => {
    const { relay, conv } = loading();
    relay.setState('unreachable');
    relay.requests[0].answer.reject(new RelayRequestError('connection closed', 'closed'));
    await flush();
    expect(conv.view.history).toEqual({ older: true, status: 'loading' });
    relay.setState('connected');
    relay.deliver(again);
    expect(conv.view.history).toEqual({ older: true, status: null });
  });

  it('nothing is asked for while the machine is away', async () => {
    const failed = loading();
    respond(failed.relay, 0, { command: 'get_history_page', success: false, error: 'expired' });
    await flush();
    failed.relay.setState('unreachable');
    failed.conv.retryHistory();
    const idle = live(page(60, 50, 110));
    idle.relay.setState('unreachable');
    idle.conv.loadOlder();
    expect([failed.relay.requests.length, idle.relay.requests.length]).toEqual([1, 0]);
  });

  it('a failed page is not asked for again once a new snapshot came', async () => {
    const { relay, conv } = loading();
    respond(relay, 0, { command: 'get_history_page', success: false, error: 'expired' });
    await flush();
    relay.deliver(again);
    conv.retryHistory();
    expect([relay.requests.length, conv.view.history.status]).toEqual([1, null]);
  });

  it('a snapshot is one change: live, with its messages and whether there are older ones', () => {
    const { relay, conv, views } = setup();
    conv.start();
    const before = views.length;
    relay.deliver(snapshot(page(60, 50, 110)));
    expect(views.slice(before)).toMatchObject([{ status: 'live', history: { older: true, status: null } }]);
    expect(views.at(-1)?.transcript.items).toHaveLength(50);
  });

  it('a huge message that fails to come offers Retry, and then shows once', async () => {
    const { relay, conv } = live({ messages: [huge], historyPage: { generation: 'g', total: 2, start: 1, before: 'g:1', after: null } });
    respond(relay, 0, { command: 'get_history_chunk', success: false, error: 'gone' });
    await flush();
    expect(conv.view.history).toEqual({ older: true, status: 'retry' });
    conv.retryHistory();
    expect(relay.requests[1].command).toEqual(relay.requests[0].command);
    respond(relay, 1, chunk);
    await flush();
    expect([texts(conv), conv.view.history]).toEqual([['the end'], { older: true, status: null }]);
    conv.loadOlder();
    respond(relay, 2, { command: 'get_history_page', success: true, data: page(0, 1, 2) });
    await flush();
    expect(texts(conv)).toEqual(['m0', 'the end']);
  });

  it('an older huge message is read from its chunk, retried too, and goes before what is shown', async () => {
    const { relay, conv } = live(page(1, 1, 2));
    conv.loadOlder();
    respond(relay, 0, { command: 'get_history_page', success: true, data: { messages: [huge], historyPage: { generation: 'g', total: 2, start: 0, before: null, after: 'g:after' } } });
    await flush();
    expect([relay.requests[1].command, conv.view.history.status]).toEqual([{ type: 'get_history_chunk', ref: 'r1', offset: 0 }, 'loading']);
    relay.requests[1].answer.reject(new RelayRequestError('late', 'timeout'));
    await flush();
    conv.retryHistory();
    respond(relay, 2, chunk);
    await flush();
    expect([texts(conv), conv.view.history]).toEqual([['the end', 'm1'], { older: false, status: null }]);
  });
});

describe('abort while the agent asks: Pi answers it only once its dialogs are over', () => {
  const working = () => live({ messages: [], state: { ...STATE, isStreaming: true } });
  const cancelled = (relay: FakeRelay) => relay.sent.map(({ id, cancelled: yes, value, confirmed }) => [id, yes, value, confirmed]);
  const NO = [true, undefined, undefined];
  const settled = event({ type: 'agent_settled', aborted: true });

  it('goes first, and then every open question is cancelled without waiting for its answer', async () => {
    const { relay, conv } = working();
    relay.deliver(event(confirmRequest));
    relay.deliver(event(selectRequest));
    const order: string[] = [];
    const [request, send] = [relay.request.bind(relay), relay.send.bind(relay)];
    relay.request = (session, command, options) => (order.push(String(command.type)), request(session, command, options));
    relay.send = (message) => (order.push(String(message.id)), send(message));
    const stopping = conv.abort();
    expect(order).toEqual(['abort', 'q-confirm', 'q-select']);
    expect(cancelled(relay)).toEqual([['q-confirm', ...NO], ['q-select', ...NO]]);
    for (const id of ['q-confirm', 'q-select']) relay.deliver({ type: 'resolved', session: SESSION, id });
    expect(conv.view.transcript.questions).toEqual([]);
    respond(relay, 0, { command: 'abort', success: true });
    await expect(stopping).resolves.toMatchObject({ success: true });
  });

  it('cancels one that comes meanwhile, but none of a later run', async () => {
    const { relay, conv } = working();
    void conv.abort();
    expect(relay.sent).toEqual([]);
    relay.deliver(event(selectRequest));
    expect(cancelled(relay)).toEqual([['q-select', ...NO]]);
    relay.deliver({ type: 'resolved', session: SESSION, id: 'q-select' });
    relay.deliver(settled);
    relay.deliver(event({ type: 'agent_start' }));
    relay.deliver(event(confirmRequest));
    expect(relay.sent).toHaveLength(1);
  });

  it('leaves alone a question being answered, and cancels it when that answer fails', async () => {
    const { relay, conv } = working();
    relay.deliver(event(confirmRequest));
    const answered = conv.answer('q-confirm', { confirmed: true });
    void conv.abort();
    expect(relay.sent).toHaveLength(1);
    relay.deliver({ type: 'error', session: SESSION, id: 'q-confirm', message: 'try again' });
    await expect(answered).rejects.toThrow('try again');
    expect(cancelled(relay).at(-1)).toEqual(['q-confirm', ...NO]);
  });

  it('that was never confirmed goes on cancelling, and takes no message into the run that ends', async () => {
    const { relay, conv } = working();
    const stopping = conv.abort();
    relay.requests[0].answer.reject(new RelayRequestError('late', 'timeout'));
    await expect(stopping).rejects.toThrow('late');
    await expect(conv.send('And this')).rejects.toThrow('The agent is stopping. Send it once it has stopped.');
    relay.deliver(event(selectRequest));
    expect(cancelled(relay)).toEqual([['q-select', ...NO]]);
    expect(relay.requests).toHaveLength(1);
    relay.deliver(settled);
    void conv.send('And this');
    expect(relay.requests.at(-1)?.command).toEqual({ type: 'prompt', message: 'And this' });
  });

  it('that was refused changes nothing: the run goes on and takes messages', async () => {
    const { relay, conv } = working();
    const stopping = conv.abort();
    respond(relay, 0, { command: 'abort', success: false, error: 'busy' });
    await expect(stopping).rejects.toThrow('busy');
    relay.deliver(event(selectRequest));
    expect(relay.sent).toEqual([]);
    void conv.send('And this');
    expect(relay.requests.at(-1)?.command).toMatchObject({ message: 'And this', streamingBehavior: 'steer' });
  });
});

describe('the open steps of a turn that ends', () => {
  const running = () => {
    const env = live({ messages: [], state: { ...STATE, isStreaming: true } });
    for (const id of ['c1', 'c2']) env.relay.deliver(event({ type: 'tool_execution_start', toolCallId: id, toolName: 'bash', args: {} }));
    return env;
  };
  const fails = (id: string, text: string) => event({ type: 'tool_execution_end', toolCallId: id, toolName: 'bash', result: { content: [{ type: 'text', text }] }, isError: true });
  const statuses = (conv: ConversationSession) => conv.view.transcript.items.flatMap((item) => (item.kind === 'tool' ? [item.status] : []));

  it('are stopped when the person stops it, whatever their result says; one that failed before stays failed', () => {
    const { relay, conv } = running();
    relay.deliver(fails('c1', 'exit 1'));
    void conv.abort();
    relay.deliver(fails('c2', 'The user didn’t allow bash.'));
    expect(statuses(conv)).toEqual(['failed', 'stopped']);
    relay.deliver(event({ type: 'agent_settled' }));
    expect(statuses(conv)).toEqual(['failed', 'stopped']);
  });

  it('fail as always when the stop was refused', async () => {
    const { relay, conv } = running();
    const stopping = conv.abort();
    respond(relay, 0, { command: 'abort', success: false, error: 'busy' });
    await expect(stopping).rejects.toThrow('busy');
    relay.deliver(fails('c1', 'exit 1'));
    expect(statuses(conv)).toEqual(['failed', 'running']);
  });

  it.each([
    ['are stopped when the session was ended', { message: 'there is no such session' }, 'stopped'],
    ['failed when its agent did', { message: "that session's agent stopped: the agent exited with code 3", exitCode: 3 }, 'failed'],
  ])('%s', (_, refused, status) => {
    const { relay, conv } = running();
    relay.deliver({ type: 'detached', session: SESSION, reason: "the session's agent stopped" });
    relay.deliver({ type: 'error', session: SESSION, ...refused });
    expect(conv.view.status).toBe('ended');
    expect(statuses(conv)).toEqual([status, status]);
  });
});

describe('extension commands (rpc.rs run_extension_command 1963-1988)', () => {
  it('sends a plain prompt, gathers nothing, and resolves only when Pi says handled', async () => {
    const { relay, conv } = live({ messages: [] });
    const ok = conv.runExtensionCommand('/gentle-ui:event {"id":"a"}');
    const not = conv.runExtensionCommand('/gentle-ui:event {"id":"b"}');
    expect(relay.requests.map((r) => r.command)).toEqual([
      { type: 'prompt', message: '/gentle-ui:event {"id":"a"}' },
      { type: 'prompt', message: '/gentle-ui:event {"id":"b"}' },
    ]);
    relay.deliver(notify('kept out'));
    respond(relay, 0, { command: 'prompt', success: true, data: { disposition: 'handled' } });
    respond(relay, 1, { command: 'prompt', success: true, data: { disposition: 'prompt' } });
    await expect(ok).resolves.toBeUndefined();
    await expect(not).rejects.toThrow('Gentle Shell did not run /gentle-ui:event {"id":"b"} (disposition "prompt"). Is gentle-pi up to date?');
    expect(conv.view.transcript.items).toEqual([]);
  });
});

describe('the turn’s clock', () => {
  const HOUR = 3_600_000;
  const listed = (relay: FakeRelay, since: unknown, state = 'working') => {
    relay.sessions = [{ id: SESSION, title: 'T', state, since: since as number }];
  };
  const busy = snapshot({ state: { ...STATE, isStreaming: true } });
  const at = (ms: number, since?: unknown, state?: string) => {
    const env = setup();
    env.clock.advance(ms);
    if (since !== undefined) listed(env.relay, since, state);
    env.conv.start();
    env.relay.deliver(busy);
    return env;
  };
  const clockOf = (conv: ConversationSession) => conv.view.transcript.agent.startedAt;

  it('opened while it works, runs since the list says the session works', () => {
    expect(clockOf(at(HOUR, HOUR - 90_000).conv)).toBe(HOUR - 90_000);
  });

  it.each([
    ['says nothing', undefined, 'working'],
    ['is ahead of the phone', HOUR + 1, 'working'],
    ['isn’t a time', 'soon', 'working'],
    ['is before any', -5, 'working'],
    ['is of another state', 10, 'idle'],
  ])('runs from now when the list %s', (_what, since, state) => {
    expect(clockOf(at(HOUR, since, state).conv)).toBe(HOUR);
  });

  it('goes on after a reconnection, a pause in the background and a snapshot that arrives live', () => {
    const { relay, clock, conv } = at(HOUR);
    clock.advance(30_000);
    relay.setState('connecting');
    relay.setState('connected');
    relay.deliver(busy);
    expect(clockOf(conv)).toBe(HOUR);
    clock.advance(30_000);
    conv.suspend();
    conv.resume();
    relay.deliver(busy);
    expect(clockOf(conv)).toBe(HOUR);
    clock.advance(30_000);
    listed(relay, HOUR + 60_000);
    relay.deliver(busy);
    expect(clockOf(conv)).toBe(HOUR);
  });

  it('a turn that began while it was away has its own', () => {
    const { relay, clock, conv } = at(HOUR);
    clock.advance(30_000);
    relay.setState('connecting');
    clock.advance(60_000);
    listed(relay, HOUR + 50_000);
    relay.setState('connected');
    relay.deliver(busy);
    expect(clockOf(conv)).toBe(HOUR + 50_000);
  });

  describe('waiting already as it reconnects', () => {
    const said = (timestamp: number, message: Record<string, unknown>) => ({ ...message, timestamp });
    const OLD = [said(HOUR - 1000, userMessage('Go')), said(HOUR + 1000, assistantMessage([toolCall('c1', 'ask', {})], { stopReason: 'toolUse' }))];
    const ENDED = said(HOUR + 2000, assistantMessage([{ type: 'text', text: 'Done' }]));
    const back = (messages?: Record<string, unknown>[], since = HOUR + 70_000) => {
      const { relay, clock, conv } = at(HOUR);
      clock.advance(30_000);
      relay.setState('connecting');
      clock.advance(60_000);
      listed(relay, since, 'waiting');
      relay.setState('connected');
      relay.deliver(messages ? { ...busy, messages } : busy);
      return clockOf(conv);
    };

    it('a new turn has its own start, also before the new list comes', () => {
      const fresh = [...OLD, ENDED, said(HOUR + 50_000, userMessage('And this')), said(HOUR + 60_000, assistantMessage([toolCall('c2', 'ask', {})], { stopReason: 'toolUse' }))];
      expect(back(fresh)).toBe(HOUR + 50_000);
      expect(back(fresh, HOUR + 10_000)).toBe(HOUR + 50_000);
    });

    it('a turn nothing says to be the old one runs since the list says', () => {
      expect(back()).toBe(HOUR + 70_000);
    });

    it('the same turn keeps its start', () => {
      expect(back(OLD)).toBe(HOUR);
    });
  });
});

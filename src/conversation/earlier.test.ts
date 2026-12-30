import { RelayRequestError } from '../relay/client';
import { FakeClock } from '../testing/fakeClock';
import { PortRelay } from '../testing/portRelay';
import { ConversationSession } from './session';
import { assistantMessage, confirmRequest, event, SESSION, snapshot, STATE, toolCall, toolResult, userMessage } from '../testing/conversation/testFixtures';

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const SUMMARY = { role: 'compactionSummary', summary: 'They fixed the form.', tokensBefore: 200_000, timestamp: 5 };
const says = (from: number, count: number) => Array.from({ length: count }, (_, i) => userMessage(`m${from + i}`));
const state = { ...STATE, sessionFile: '/s/one.jsonl' };
const kept = (extra: Record<string, unknown> = {}) => snapshot({ messages: [SUMMARY, ...says(100, 3)], state, ...extra });
const texts = (conv: ConversationSession) => conv.view.transcript.items.map((item) => (item.kind === 'user' ? item.text : item.kind === 'notice' ? `[${item.text}]` : item.kind));
const keys = (conv: ConversationSession) => conv.view.transcript.items.map(({ key }) => key);

function live(first = kept()) {
  const relay = new PortRelay();
  const clock = new FakeClock();
  const conv = new ConversationSession({ relay, session: SESSION, clock });
  conv.start();
  relay.deliver(first);
  return { relay, conv, clock };
}
const respond = async (relay: PortRelay, i: number, data: object) => {
  relay.requests[i].answer.resolve({ type: 'response', session: SESSION, id: 'x', record: { type: 'response', success: true, data } });
  await flush();
};
async function readBack(env = live(), data: object = { messages: says(50, 50), historyBefore: 'e50' }) {
  env.conv.loadOlder();
  env.relay.deliver(kept({ historyBefore: 'e100' }));
  await respond(env.relay, env.relay.requests.length - 1, data);
  return env;
}

describe('reading a conversation back past a compaction (relay.rs get_earlier_history)', () => {
  it('says where it was compacted', () => {
    expect(texts(live().conv)).toEqual(['[Context compacted from 200k]', 'm100', 'm101', 'm102']);
  });

  it('asks the server where the messages before it are, attaching without pages, then reads the page before', async () => {
    const { relay, conv } = live();
    expect(conv.view.history).toEqual({ older: true, status: null });
    conv.loadOlder();
    expect(relay.detaches).toEqual([SESSION]);
    expect(relay.attaches.map((a) => a.historyPaging)).toEqual([true, false]);
    expect(conv.view.history.status).toBe('loading');
    relay.deliver(kept({ historyBefore: 'e100' }));
    expect(relay.requests.map((r) => r.command)).toEqual([{ type: 'get_earlier_history', before: 'e100' }]);
    expect(conv.view.history.status).toBe('loading');
    await respond(relay, 0, { messages: says(50, 50), historyBefore: 'e50' });
    expect(texts(conv)).toEqual([...Array.from({ length: 50 }, (_, i) => `m${50 + i}`), '[Context compacted from 200k]', 'm100', 'm101', 'm102']);
    expect(conv.view.history).toEqual({ older: true, status: null });
  });

  it('keeps every shown row’s key, so the reader’s place stays', async () => {
    const env = live();
    const first = keys(env.conv);
    await readBack(env);
    expect(keys(env.conv).slice(-4)).toEqual(first);
    const second = keys(env.conv);
    env.conv.loadOlder();
    await respond(env.relay, 1, { messages: says(0, 50), historyBefore: null });
    expect(keys(env.conv).slice(-54)).toEqual(second);
    expect(new Set(keys(env.conv)).size).toBe(104);
  });

  it('stops at the first message', async () => {
    const { relay, conv } = await readBack(live(), { messages: says(90, 10), historyBefore: null });
    expect(conv.view.history).toEqual({ older: false, status: null });
    conv.loadOlder();
    expect(relay.requests).toHaveLength(1);
  });

  it('an older server names no place: the conversation starts at the compaction, asked once', () => {
    const { relay, conv } = live();
    conv.loadOlder();
    relay.deliver(kept());
    expect(conv.view.history).toEqual({ older: false, status: null });
    expect(texts(conv)).toHaveLength(4);
    relay.setState('unreachable');
    relay.setState('connected');
    expect(relay.attaches.at(-1)?.historyPaging).toBe(true);
    relay.deliver(kept());
    expect(conv.view.history.older).toBe(false);
  });

  it('one never compacted attaches once and offers nothing older', () => {
    const { relay, conv } = live(snapshot({ state }));
    conv.loadOlder();
    expect([conv.view.history.older, relay.attaches.length]).toEqual([false, 1]);
  });

  it('goes on from the pages of a long conversation, once their first is the compaction', async () => {
    const page = (start: number, messages: object[]) => ({ messages, historyPage: { generation: 'g', total: 51, start, before: start ? 'g:1' : null, after: start ? null : 'g:0' } });
    const { relay, conv } = live(snapshot({ state, ...page(1, says(100, 50)) }));
    conv.loadOlder();
    await respond(relay, 0, page(0, [SUMMARY]));
    expect(conv.view.history).toEqual({ older: true, status: null });
    const before = keys(conv);
    conv.loadOlder();
    relay.deliver(snapshot({ state, messages: [SUMMARY, ...says(100, 50)], historyBefore: 'e100' }));
    await respond(relay, 1, { messages: says(98, 2), historyBefore: null });
    expect(keys(conv).slice(-51)).toEqual(before);
    expect(texts(conv).slice(0, 3)).toEqual(['m98', 'm99', '[Context compacted from 200k]']);
  });

  it('a page that fails offers Retry, which asks for the same one', async () => {
    const env = await readBack();
    env.conv.loadOlder();
    env.relay.requests[1].answer.reject(new RelayRequestError('timed out', 'timeout'));
    await flush();
    expect(env.conv.view.history).toEqual({ older: true, status: 'retry' });
    env.conv.retryHistory();
    expect(env.relay.requests[2].command).toEqual({ type: 'get_earlier_history', before: 'e50' });
  });

  it.each([
    ['no messages', { historyBefore: null }],
    ['the same place again', { messages: says(0, 2), historyBefore: 'e50' }],
    ['an unreadable place', { messages: says(0, 2), historyBefore: 7 }],
    ['nothing, with more before it', { messages: [], historyBefore: 'e40' }],
  ])('an answer with %s is a failure, not a page', async (_, data) => {
    const env = await readBack();
    const shown = texts(env.conv);
    env.conv.loadOlder();
    await respond(env.relay, 1, data);
    expect([env.conv.view.history.status, texts(env.conv)]).toEqual(['retry', shown]);
  });

  it('keeps what was read when the agent that woke sends its snapshot, with a page on its way', async () => {
    const env = await readBack();
    const before = [texts(env.conv), keys(env.conv)];
    env.conv.loadOlder();
    env.relay.deliver(kept({ historyBefore: 'e100' }));
    expect([texts(env.conv), keys(env.conv)]).toEqual(before);
    expect(env.conv.view.history).toEqual({ older: true, status: null });
    await respond(env.relay, 1, { messages: says(0, 50), historyBefore: null });
    expect(texts(env.conv)).toEqual(before[0]);
    env.conv.loadOlder();
    expect(env.relay.requests[2].command).toEqual({ type: 'get_earlier_history', before: 'e50' });
    await respond(env.relay, 2, { messages: says(0, 50), historyBefore: null });
    expect(texts(env.conv)).toHaveLength(104);
    expect(env.conv.view.history).toEqual({ older: false, status: null });
  });

  it('survives a reconnection: what was read stays in its place, and goes on from there', async () => {
    const env = await readBack();
    const before = [texts(env.conv), keys(env.conv)];
    env.relay.setState('unreachable');
    expect(texts(env.conv)).toEqual(before[0]);
    env.relay.setState('connected');
    expect(env.relay.attaches.at(-1)?.historyPaging).toBe(false);
    env.relay.deliver(kept({ historyBefore: 'e100' }));
    expect([texts(env.conv), keys(env.conv)]).toEqual(before);
    expect(env.conv.view.history).toEqual({ older: true, status: null });
    env.conv.loadOlder();
    expect(env.relay.requests.at(-1)?.command).toEqual({ type: 'get_earlier_history', before: 'e50' });
  });

  it('another conversation after the reconnection keeps nothing of the first', async () => {
    const env = await readBack();
    env.relay.setState('unreachable');
    env.relay.setState('connected');
    env.relay.deliver(kept({ historyBefore: 'e100', state: { ...state, sessionFile: '/s/two.jsonl' } }));
    expect(texts(env.conv)).toEqual(['[Context compacted from 200k]', 'm100', 'm101', 'm102']);
  });

  it('waits for what is on its way before it attaches again, so no answer is lost', async () => {
    const { relay, conv } = live();
    void conv.command({ type: 'prompt', message: 'hi' });
    conv.loadOlder();
    expect([relay.attaches.length, conv.view.history.status]).toEqual([1, 'loading']);
    await respond(relay, 0, {});
    expect(relay.attaches).toHaveLength(2);
  });

  describe('while something is being written', () => {
    const working = (messages: object[] = [SUMMARY, userMessage('go')]) => kept({ messages, state: { ...state, isStreaming: true } });
    const writes = (relay: PortRelay, delta: string) => relay.deliver(event({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta } }));
    const answer = assistantMessage([{ type: 'text', text: 'Half and half' }]);
    const shown = (conv: ConversationSession) => JSON.stringify(conv.view.transcript.items);

    it('the answer stays whole, and the page before comes once the agent is done', async () => {
      const { relay, conv } = live(working());
      relay.deliver(event({ type: 'message_start', message: assistantMessage([]) }));
      writes(relay, 'Half ');
      conv.loadOlder();
      expect([relay.attaches.length, conv.view.history]).toEqual([1, { older: true, status: 'loading' }]);
      writes(relay, 'and half');
      expect(shown(conv)).toContain('Half and half');
      relay.deliver(event({ type: 'message_end', message: answer }));
      relay.deliver(event({ type: 'agent_end' }));
      expect(relay.attaches).toHaveLength(1);
      relay.deliver(event({ type: 'agent_settled' }));
      expect(relay.attaches.map((a) => a.historyPaging)).toEqual([true, false]);
      expect([shown(conv).includes('Half and half'), conv.view.history.status]).toEqual([true, 'loading']);
      relay.deliver(kept({ messages: [SUMMARY, userMessage('go'), answer], historyBefore: 'e100' }));
      await respond(relay, 0, { messages: says(99, 1), historyBefore: null });
      expect(texts(conv)).toEqual(['m99', '[Context compacted from 200k]', 'go', 'assistant']);
      expect(shown(conv)).toContain('Half and half');
      expect(conv.view.history).toEqual({ older: false, status: null });
    });

    it('a message the agent has just taken counts as a run, before its first record', async () => {
      const { relay, conv } = live();
      void conv.command({ type: 'prompt', message: 'hi' });
      conv.loadOlder();
      await respond(relay, 0, { disposition: 'started' });
      expect(relay.attaches).toHaveLength(1);
      relay.deliver(event({ type: 'agent_start' }));
      expect(relay.attaches).toHaveLength(1);
      relay.deliver(event({ type: 'agent_settled' }));
      expect(relay.attaches).toHaveLength(2);
    });

    it('the end of the run before it is not the end of the one a message starts', async () => {
      const { relay, conv, clock } = live(working());
      conv.loadOlder();
      void conv.command({ type: 'prompt', message: 'hi' });
      relay.deliver(event({ type: 'agent_settled' }));
      await respond(relay, 0, { disposition: 'started' });
      expect([relay.attaches.length, conv.view.history.status]).toEqual([1, 'loading']);
      relay.deliver(event({ type: 'agent_start' }));
      relay.deliver(event({ type: 'message_start', message: assistantMessage([]) }));
      writes(relay, 'Half and half');
      clock.advance(60_000);
      expect(relay.attaches).toHaveLength(1);
      expect(shown(conv)).toContain('Half and half');
      relay.deliver(event({ type: 'message_end', message: answer }));
      relay.deliver(event({ type: 'agent_settled' }));
      expect(relay.attaches).toHaveLength(2);
    });

    it('a run whose records came before the answer to its message is waited for no more', async () => {
      const { relay, conv, clock } = live();
      void conv.command({ type: 'prompt', message: 'hi' });
      conv.loadOlder();
      for (const type of ['agent_start', 'agent_settled']) relay.deliver(event({ type }));
      await respond(relay, 0, { disposition: 'started' });
      expect([relay.attaches.length, clock.pending]).toEqual([2, 0]);
    });

    it('a run that dies before its first record is waited for 5 s at most', async () => {
      const { relay, conv, clock } = live();
      void conv.command({ type: 'prompt', message: 'hi' });
      conv.loadOlder();
      await respond(relay, 0, { disposition: 'started' });
      clock.advance(4999);
      expect([relay.attaches.length, conv.view.history.status]).toEqual([1, 'loading']);
      clock.advance(1);
      expect(relay.attaches).toHaveLength(2);
    });

    it('a run that starts in that time is still waited for past it, and leaving leaves no timer', async () => {
      const { relay, conv, clock } = live();
      void conv.command({ type: 'prompt', message: 'hi' });
      conv.loadOlder();
      await respond(relay, 0, { disposition: 'started' });
      relay.deliver(event({ type: 'agent_start' }));
      clock.advance(60_000);
      expect(relay.attaches).toHaveLength(1);
      relay.deliver(event({ type: 'agent_settled' }));
      expect(relay.attaches).toHaveLength(2);
      const left = live();
      void left.conv.command({ type: 'prompt', message: 'hi' });
      await respond(left.relay, 0, { disposition: 'started' });
      left.conv.stop();
      expect(left.clock.pending).toBe(0);
    });

    it('a run is no longer waited for once a snapshot says how things are, nor after the chat was left', async () => {
      const { relay, conv, clock } = live();
      void conv.command({ type: 'prompt', message: 'hi' });
      await respond(relay, 0, { disposition: 'started' });
      expect(clock.pending).toBe(1);
      relay.deliver(kept());
      expect(clock.pending).toBe(0);
      void conv.command({ type: 'prompt', message: 'hi' });
      conv.stop();
      await respond(relay, 1, { disposition: 'started' });
      expect(clock.pending).toBe(0);
    });

    it('a connection that comes back meanwhile asks for the place at once', async () => {
      const { relay, conv } = live(working());
      conv.loadOlder();
      relay.setState('unreachable');
      relay.setState('connected');
      expect(relay.attaches.map((a) => a.historyPaging)).toEqual([true, false]);
      relay.deliver({ ...working(), historyBefore: 'e100' });
      expect(relay.requests.map((r) => r.command)).toEqual([{ type: 'get_earlier_history', before: 'e100' }]);
      expect(conv.view.history.status).toBe('loading');
    });

    it('a long ! command keeps its output, and the page before comes once it ends', async () => {
      const { relay, conv } = live();
      void conv.send('!sleep 9000');
      conv.loadOlder();
      relay.deliver(event({ type: 'bash_execution_update', delta: 'tick' }));
      expect([relay.attaches.length, conv.view.history.status]).toEqual([1, 'loading']);
      expect(conv.view.transcript.items.at(-1)).toMatchObject({ kind: 'shell', status: 'running', output: 'tick' });
      await respond(relay, 0, { output: 'tick', exitCode: 0 });
      expect(relay.attaches).toHaveLength(2);
    });
  });

  it('a step whose call is before the compaction and its result after shows once, whole', async () => {
    const result = toolResult('c1', 'bash', 'ok');
    const env = live(kept({ messages: [SUMMARY, result, ...says(100, 1)] }));
    env.conv.loadOlder();
    env.relay.deliver(kept({ messages: [SUMMARY, result, ...says(100, 1)], historyBefore: 'e9' }));
    await respond(env.relay, 0, { messages: [assistantMessage([toolCall('c1', 'bash', { command: 'ls' })])], historyBefore: null });
    const tools = env.conv.view.transcript.items.filter((item) => item.kind === 'tool');
    expect(tools).toMatchObject([{ callId: 'c1', args: { command: 'ls' }, status: 'done', output: 'ok' }]);
  });

  it('waits too for the answer to a question and for the desktop’s', async () => {
    const answering = live(kept({ questions: [confirmRequest] }));
    const answered = answering.conv.answer('q-confirm', { confirmed: true });
    answering.conv.loadOlder();
    expect(answering.relay.attaches).toHaveLength(1);
    answering.relay.deliver({ type: 'resolved', session: SESSION, id: 'q-confirm' });
    await answered;
    expect(answering.relay.attaches).toHaveLength(2);
    const asking = live();
    const jobs = asking.conv.desktopRequest('list_jobs');
    asking.conv.loadOlder();
    expect(asking.relay.attaches).toHaveLength(1);
    asking.relay.desktops[0].answer.reject(new RelayRequestError('no', 'host'));
    await expect(jobs).rejects.toThrow('no');
    expect(asking.relay.attaches).toHaveLength(2);
  });

  it('a page that shows nothing is followed by the one before it', async () => {
    const env = await readBack(live(), { messages: [{ role: 'custom', customType: 'x', content: 'hidden', display: false }], historyBefore: 'e50' });
    expect(env.relay.requests[1].command).toEqual({ type: 'get_earlier_history', before: 'e50' });
    expect(env.conv.view.history).toEqual({ older: true, status: 'loading' });
    await respond(env.relay, 1, { messages: says(49, 1), historyBefore: null });
    expect(texts(env.conv)).toEqual(['m49', '[Context compacted from 200k]', 'm100', 'm101', 'm102']);
    expect(env.conv.view.history).toEqual({ older: false, status: null });
  });

  it('live messages stay last while it reads back', async () => {
    const env = live();
    env.conv.loadOlder();
    env.relay.deliver(kept({ historyBefore: 'e100' }));
    env.relay.deliver(event({ type: 'message_start', message: userMessage('live') }));
    await respond(env.relay, 0, { messages: says(99, 1), historyBefore: null });
    expect(texts(env.conv)).toEqual(['m99', '[Context compacted from 200k]', 'm100', 'm101', 'm102', 'live']);
  });
});

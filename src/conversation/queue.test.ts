import { waitFor } from '@testing-library/react-native';

import { RelayRequestError } from '../relay/errors';
import type { RelayMessage } from '../relay/protocol';
import { FakeClock } from '../testing/fakeClock';
import { editTargetAt, GONE_MS, oneLine, parseQueue, PromptQueue, queueOn, queueOnSnapshot, splitForEdit, type QueueSession } from './queue';
import { QueuedPhotos } from './queuedPhotos';
import type { AgentState, Item, QueuedMessage } from './types';

const steer = (text: string): QueuedMessage => ({ kind: 'steering', text });
const follow = (text: string): QueuedMessage => ({ kind: 'followUp', text });

describe('the queue (message_queue.rs)', () => {
  it('lists steering first, then follow-ups, in order', () => {
    expect(parseQueue({ type: 'queue_update', steering: ['a', 'b'], followUp: ['c'] })).toEqual([steer('a'), steer('b'), follow('c')]);
    expect(parseQueue({ type: 'queue_update' })).toEqual([]);
    expect(parseQueue({ steering: [1, 'a', null], followUp: 'c' })).toEqual([steer('a')]);
  });

  it('a queue_update lists it, a settled turn empties it, other records keep it; a reattach keeps it only while the turn runs', () => {
    const queue = [steer('a')];
    expect(queueOn([], { type: 'queue_update', steering: ['a'], followUp: ['b'] })).toEqual([steer('a'), follow('b')]);
    expect(queueOn(queue, { type: 'agent_settled' })).toEqual([]);
    expect(queueOn(queue, { type: 'agent_end' })).toBe(queue);
    expect(queueOnSnapshot(queue, true)).toBe(queue);
    expect(queueOnSnapshot(queue, false)).toEqual([]);
  });

  it('a reattach drops what was delivered meanwhile: by the count the agent gives, or by its last messages when it gives none', () => {
    const queue = [steer('a'), steer('b'), follow('c')];
    const said = (...texts: string[]): Item[] => texts.map((text, i) => ({ kind: 'user', key: `user-${i}`, text, images: [] }));
    expect(queueOnSnapshot(queue, true, [], 1)).toEqual([follow('c')]);
    expect(queueOnSnapshot(queue, true, [], 0)).toEqual([]);
    expect(queueOnSnapshot(queue, true, said('a'), 5)).toBe(queue);
    expect(queueOnSnapshot(queue, true, said('go', 'a', 'b'), null)).toEqual([follow('c')]);
    expect(queueOnSnapshot(queue, true, said('a', 'go'), null)).toBe(queue);
  });

  it('a row shows the message on one line', () => {
    expect(oneLine('  fix the\n\ntests  now ')).toBe('fix the tests now');
  });

  it('a target counts its place within its own queue', () => {
    const queue = [steer('a'), steer('b'), follow('b')];
    expect(editTargetAt(queue, 2)).toEqual({ kind: 'followUp', index: 0, shown: ['b'] });
    expect(editTargetAt(queue, 3)).toBeNull();
  });

  it('editing while running takes the message and requeues the rest', () => {
    const queue = [steer('a'), steer('b'), follow('c')];
    expect(splitForEdit(queue, editTargetAt(queue, 1)!, true)).toEqual({ composer: [steer('b')], requeue: [steer('a'), follow('c')], found: true });
  });

  it('a message delivered meanwhile is not invented', () => {
    expect(splitForEdit([steer('b')], editTargetAt([steer('a'), steer('b')], 0)!, true)).toEqual({ composer: [], requeue: [steer('b')], found: false });
    const target = editTargetAt([steer('c')], 0)!;
    expect(splitForEdit([follow('c')], target, true)).toEqual({ composer: [], requeue: [follow('c')], found: false });
    expect(splitForEdit([], target, true)).toEqual({ composer: [], requeue: [], found: false });
  });

  it('once the turn ended everything goes to the composer, edited first', () => {
    const queue = [steer('a'), steer('b'), follow('c')];
    const target = editTargetAt(queue, 1)!;
    expect(splitForEdit(queue, target, false)).toEqual({ composer: [steer('b'), steer('a'), follow('c')], requeue: [], found: true });
    expect(splitForEdit([follow('c')], target, false)).toEqual({ composer: [follow('c')], requeue: [], found: false });
  });

  it('an earlier delivery still finds the picked message', () => {
    const queue = [steer('a'), steer('b'), follow('c')];
    expect(splitForEdit([steer('b'), follow('c')], editTargetAt(queue, 1)!, true)).toEqual({ composer: [steer('b')], requeue: [follow('c')], found: true });
    const edit = splitForEdit([follow('f2')], editTargetAt([follow('f1'), follow('f2')], 1)!, true);
    expect(edit.found).toBe(true);
    expect(edit.composer).toEqual([follow('f2')]);
    expect(splitForEdit([steer('x'), steer('x')], editTargetAt([steer('x'), steer('x')], 1)!, true)).toEqual({ composer: [steer('x')], requeue: [steer('x')], found: true });
  });

  it('a delivered message is not taken for an equal one left', () => {
    const target = editTargetAt([steer('x'), steer('x')], 0)!;
    expect(splitForEdit([steer('x')], target, true)).toEqual({ composer: [], requeue: [steer('x')], found: false });
    expect(splitForEdit([steer('x'), steer('x')], target, true)).toEqual({ composer: [steer('x')], requeue: [steer('x')], found: true });
    const edit = splitForEdit([follow('x'), follow('x')], editTargetAt([follow('x'), follow('x'), follow('x')], 1)!, true);
    expect(edit).toEqual({ composer: [follow('x')], requeue: [follow('x')], found: true });
  });

  it('a message queued meanwhile is queued again', () => {
    expect(splitForEdit([steer('a'), steer('x')], editTargetAt([steer('a')], 0)!, true)).toEqual({ composer: [steer('a')], requeue: [steer('x')], found: true });
  });
});

function fakeSession(queue: QueuedMessage[], agent: Partial<AgentState> = {}) {
  const photos = new QueuedPhotos();
  for (const { text } of queue) photos.add(text, []);
  const listeners = new Set<() => void>();
  const sent: Record<string, unknown>[] = [];
  const pending: { command: Record<string, unknown>; resolve(r: RelayMessage): void; reject(e: Error): void }[] = [];
  const wait = (command: Record<string, unknown>) => {
    sent.push(command);
    return new Promise<RelayMessage>((resolve, reject) => pending.push({ command, resolve, reject }));
  };
  const session = {
    view: { status: 'idle', transcript: { agent: { working: true, startedAt: 100, model: null, thinkingLevel: null, queue, ...agent } as AgentState, items: [] } },
    photos,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    command: wait,
    abort: () => wait({ type: 'abort' }),
    prompt: (message: string) => wait({ type: 'prompt', message }),
    requeue: (m: QueuedMessage) => wait({ type: m.kind === 'steering' ? 'steer' : 'follow_up', message: m.text }),
  } satisfies QueueSession;
  return {
    session,
    sent,
    listeners,
    agent(change: Partial<AgentState>, status?: string) {
      session.view = { status: status ?? session.view.status, transcript: { agent: { ...session.view.transcript.agent, ...change }, items: [] } };
      for (const l of [...listeners]) l();
    },
    async answer(data?: unknown) {
      pending.shift()!.resolve({ type: 'response', success: true, data } as RelayMessage);
      await settle();
    },
    async fail() {
      pending.shift()!.reject(new RelayRequestError('busy', 'host'));
      await settle();
    },
    pendingTypes: () => pending.map((p) => p.command.type),
  };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const cleared = (...texts: string[]) => ({ steering: texts });

describe('PromptQueue', () => {
  it('shows the agent’s queue as rows and follows the session', () => {
    const fake = fakeSession([steer('a'), follow('b')]);
    const queue = new PromptQueue(fake.session);
    const heard = jest.fn();
    const off = queue.subscribe(heard);
    expect(queue.state).toEqual({ rows: ['a', 'b'], editing: false, stopping: false, gone: false, putBack: null });
    expect(queue.state).toBe(queue.state);
    fake.agent({ queue: [] });
    expect(heard).toHaveBeenCalled();
    expect(queue.state.rows).toEqual([]);
    off();
    expect(fake.listeners.size).toBe(0);
  });

  it('edit hides the rows and holds until clear_queue answers; then the picked one goes back, focused, and the rest is queued again in order', async () => {
    const fake = fakeSession([steer('a'), steer('b'), follow('c')]);
    const queue = new PromptQueue(fake.session);
    const edited = queue.edit(1);
    expect(queue.state).toMatchObject({ rows: [], editing: true });
    void queue.edit(0);
    expect(fake.sent).toEqual([{ type: 'clear_queue' }]);
    await fake.answer({ steering: ['a', 'b'], followUp: ['c'] });
    expect(queue.state).toMatchObject({ editing: false, gone: false, putBack: { id: 1, text: 'b' } });
    await expect(edited).resolves.toBe(true);
    expect(fake.sent).toEqual([{ type: 'clear_queue' }, { type: 'steer', message: 'a' }, { type: 'follow_up', message: 'c' }]);
  });

  it('a requeue that fails puts its text back', async () => {
    const fake = fakeSession([steer('a'), steer('b')]);
    const queue = new PromptQueue(fake.session);
    void queue.edit(0);
    await fake.answer(cleared('a', 'b'));
    expect(queue.state.putBack).toMatchObject({ id: 1, text: 'a' });
    await fake.fail();
    expect(queue.state.putBack).toMatchObject({ text: 'a\n\nb' });
  });

  it('a failed clear_queue brings the rows back and sends nothing else', async () => {
    const fake = fakeSession([steer('a'), steer('b')]);
    const queue = new PromptQueue(fake.session);
    void queue.edit(1);
    expect(queue.state.rows).toEqual([]);
    await fake.fail();
    expect(queue.state).toEqual({ rows: ['a', 'b'], editing: false, stopping: false, gone: false, putBack: null });
    expect(fake.sent).toEqual([{ type: 'clear_queue' }]);
  });

  it('a message delivered meanwhile says "already sent" for GONE_MS, then hides itself', async () => {
    const clock = new FakeClock();
    const fake = fakeSession([steer('a')]);
    const queue = new PromptQueue(fake.session, { clock });
    const heard = jest.fn();
    queue.subscribe(heard);
    void queue.edit(0);
    await fake.answer(cleared());
    expect(queue.state).toMatchObject({ gone: true, putBack: null, editing: false });
    await expect(queue.edit(5)).resolves.toBe(false);
    expect(fake.sent).toEqual([{ type: 'clear_queue' }]);
    clock.advance(GONE_MS - 1);
    expect(queue.state.gone).toBe(true);
    heard.mockClear();
    clock.advance(1);
    expect(queue.state.gone).toBe(false);
    expect(heard).toHaveBeenCalled();
  });

  it('dismissing the notice, or a new edit, hides it and drops its timer', async () => {
    const clock = new FakeClock();
    const fake = fakeSession([steer('a')]);
    const queue = new PromptQueue(fake.session, { clock });
    void queue.edit(0);
    await fake.answer(cleared());
    queue.dismissGone();
    expect(queue.state.gone).toBe(false);
    expect(clock.pending).toBe(0);

    void queue.edit(0);
    await fake.answer(cleared());
    expect(queue.state.gone).toBe(true);
    void queue.edit(0);
    expect(queue.state.gone).toBe(false);
    expect(clock.pending).toBe(0);
    queue.dispose();
  });

  it('without a clock, the notice hides itself on the real timers', async () => {
    const fake = fakeSession([steer('a')]);
    const queue = new PromptQueue(fake.session, { goneMs: 1 });
    void queue.edit(0);
    await fake.answer(cleared());
    expect(queue.state.gone).toBe(true);
    await waitFor(() => expect(queue.state.gone).toBe(false));
  });

  it('an edit answered after the turn ended puts every text back, the edited one first, and queues nothing', async () => {
    const fake = fakeSession([steer('a'), steer('b')]);
    const queue = new PromptQueue(fake.session);
    void queue.edit(1);
    fake.agent({ working: false, startedAt: null });
    await fake.answer(cleared('a', 'b'));
    expect(queue.state.putBack).toMatchObject({ id: 1, text: 'b\n\na' });
    expect(fake.sent).toEqual([{ type: 'clear_queue' }]);
  });

  it('Send now clears the queue, aborts and sends the joined text as a new prompt; stopping until the turn ends', async () => {
    const fake = fakeSession([steer('a'), follow('b')]);
    const queue = new PromptQueue(fake.session);
    void queue.sendNow();
    expect(queue.state.stopping).toBe(true);
    await fake.answer(cleared('a', 'b'));
    await fake.answer();
    expect(fake.sent).toEqual([{ type: 'clear_queue' }, { type: 'abort' }, { type: 'prompt', message: 'a\n\nb' }]);
    await fake.answer();
    expect(queue.state.putBack).toBeNull();
    fake.agent({ working: true, startedAt: 200 });
    expect(queue.state.stopping).toBe(false);
  });

  it('Send now puts the text back when the abort or the prompt fails', async () => {
    let fake = fakeSession([steer('a')]);
    let queue = new PromptQueue(fake.session);
    void queue.sendNow();
    await fake.answer(cleared('a'));
    await fake.fail();
    expect(fake.sent.map((c) => c.type)).toEqual(['clear_queue', 'abort']);
    expect(queue.state.putBack).toMatchObject({ id: 1, text: 'a' });

    fake = fakeSession([steer('a')]);
    queue = new PromptQueue(fake.session);
    void queue.sendNow();
    await fake.answer(cleared('a'));
    await fake.answer();
    await fake.fail();
    expect(queue.state.putBack).toMatchObject({ id: 1, text: 'a' });
  });

  it('Stop takes the queue back unsent; a failed clear only aborts', async () => {
    let fake = fakeSession([steer('a'), steer('b')]);
    let queue = new PromptQueue(fake.session);
    void queue.stop();
    await fake.answer(cleared('a', 'b'));
    await fake.answer();
    expect(fake.sent).toEqual([{ type: 'clear_queue' }, { type: 'abort' }]);
    expect(queue.state.putBack).toMatchObject({ id: 1, text: 'a\n\nb' });

    fake = fakeSession([steer('a')]);
    queue = new PromptQueue(fake.session);
    void queue.stop();
    await fake.fail();
    await fake.answer();
    expect(fake.sent).toEqual([{ type: 'clear_queue' }, { type: 'abort' }]);
    expect(queue.state.putBack).toBeNull();
  });

  it('an edit answered while a stop is on its way puts every text back and queues nothing', async () => {
    const fake = fakeSession([steer('a'), steer('b')]);
    const queue = new PromptQueue(fake.session);
    void queue.edit(0);
    void queue.stop();
    expect(fake.pendingTypes()).toEqual(['clear_queue', 'clear_queue']);
    await fake.answer(cleared('a', 'b'));
    expect(queue.state.putBack).toMatchObject({ id: 1, text: 'a\n\nb' });
    expect(fake.sent).toEqual([{ type: 'clear_queue' }, { type: 'clear_queue' }]);
  });

  it('stopping is false once the session ended', () => {
    const fake = fakeSession([]);
    const queue = new PromptQueue(fake.session);
    void queue.stop();
    expect(queue.state.stopping).toBe(true);
    fake.agent({}, 'ended');
    expect(queue.state.stopping).toBe(false);
  });
});

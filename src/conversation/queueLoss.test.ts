import { RelayRequestError } from '../relay/client';
import { PortRelay } from '../testing/portRelay';
import { retainConversation, sharedConversation } from './follow';
import { PromptQueue } from './queue';
import { event, SESSION, snapshot, STATE, userMessage } from '../testing/conversation/testFixtures';
import type { OutgoingImage } from './types';

const photo = (data: string): OutgoingImage => ({ type: 'image', mimeType: 'image/png', data });
const A = photo('AAAA');
const B = photo('BBBB');
const NO_PHOTOS = 'Some queued messages were sent from another device or before the app restarted. If they had photos, those were not kept: attach them again.';
const UNSURE = 'The answer never came (connection closed), so this may already be queued or sent. Check the conversation before sending it again.';

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function open(relay = new PortRelay()) {
  const session = sharedConversation(relay, SESSION);
  const release = retainConversation(relay, session);
  relay.deliver(snapshot({ messages: [], state: { ...STATE, isStreaming: true } }));
  const queue = new PromptQueue(session);
  const sent = () => relay.requests.map((r) => r.command);
  let answered = 0;
  const next = () => relay.requests[answered++].answer;
  return {
    relay,
    session,
    release,
    queue,
    sent,
    async ok(data?: unknown) {
      next().resolve({ type: 'response', session: SESSION, record: { type: 'response', success: true, data } });
      await settle();
    },
    async refuse(error = 'busy') {
      next().resolve({ type: 'response', session: SESSION, record: { type: 'response', success: false, error } });
      await settle();
    },
    async lose(count = 1) {
      for (let i = 0; i < count; i++) next().reject(new RelayRequestError('connection closed', 'closed'));
      await settle();
    },
    queued(...steering: string[]) {
      relay.deliver(event({ type: 'queue_update', steering, followUp: [] }));
    },
    async steer(text: string, images?: OutgoingImage[]) {
      const done = session.send(text, images);
      await this.ok();
      await done;
    },
  };
}

type Env = ReturnType<typeof open>;

async function withQueue(messages: [string, OutgoingImage[]?][]): Promise<Env> {
  const env = open();
  for (const [text, images] of messages) await env.steer(text, images);
  env.queued(...messages.map(([text]) => text));
  return env;
}

const cleared = (...steering: string[]) => ({ steering, followUp: [] });
const since = (env: Env, type: string) => env.sent().slice(env.sent().findIndex((c) => c.type === type));

describe('a stop that was not confirmed', () => {
  const late = () => new RelayRequestError('the machine took too long to answer', 'timeout');
  const NOT_CONFIRMED = 'It was not confirmed that it stopped (the machine took too long to answer), and it may still stop.';

  it.each(['sendNow', 'stop'] as const)('%s says so, keeps the message with its photo and sends nothing', async (how) => {
    const env = await withQueue([['one', [A]]]);
    void env.queue[how]();
    env.queued();
    await env.ok(cleared('one'));
    env.relay.requests.at(-1)!.answer.reject(late());
    await settle();
    expect(env.queue.state.putBack).toMatchObject({ text: 'one', images: [A], notes: [NOT_CONFIRMED] });
    expect(env.queue.state.stopping).toBe(true);
    expect(since(env, 'clear_queue')).toEqual([{ type: 'clear_queue' }, { type: 'abort' }]);
    env.relay.deliver(event({ type: 'agent_settled' }));
    await settle();
    expect(env.queue.state.stopping).toBe(false);
    expect(since(env, 'clear_queue')).toHaveLength(2);
  });

  it('says so with nothing queued too', async () => {
    const env = open();
    void env.queue.stop();
    await env.ok(cleared());
    env.relay.requests.at(-1)!.answer.reject(late());
    await settle();
    expect(env.queue.state.putBack).toMatchObject({ text: '', notes: [NOT_CONFIRMED] });
  });

  it('when it was refused, it no longer says that it is stopping', async () => {
    const env = open();
    void env.queue.stop();
    await env.ok(cleared());
    await env.refuse('no');
    expect(env.queue.state).toMatchObject({ stopping: false, putBack: { notes: ["Couldn't stop it: no"] } });
  });
});

describe('photos of queued messages', () => {
  it('Edit brings the photos back with the text and queues the others again with theirs', async () => {
    const env = await withQueue([['one', [A]], ['two', [B]]]);
    void env.queue.edit(0);
    env.queued();
    await env.ok(cleared('one', 'two'));
    expect(env.queue.state.putBack).toMatchObject({ text: 'one', images: [A], notes: [] });
    expect(since(env, 'clear_queue')).toEqual([{ type: 'clear_queue' }, { type: 'steer', message: 'two', images: [B] }]);
  });

  it('a photo queued again is still known at the next edit', async () => {
    const env = await withQueue([['one', []], ['two', [B]]]);
    void env.queue.edit(0);
    env.queued();
    await env.ok(cleared('one', 'two'));
    env.queued('two');
    await env.ok();
    env.queue.take();
    void env.queue.edit(0);
    env.queued();
    await env.ok(cleared('two'));
    expect(env.queue.state.putBack).toMatchObject({ text: 'two', images: [B], notes: [] });
  });

  it('Stop puts every photo in the composer, also of a message that is only a photo', async () => {
    const env = await withQueue([['one', [A]], ['', [B]]]);
    void env.queue.stop();
    env.queued();
    await env.ok(cleared('one', ''));
    await env.ok();
    expect(env.queue.state.putBack).toMatchObject({ text: 'one', images: [A, B], notes: [] });
  });

  it('Send now sends the photos with the text', async () => {
    const env = await withQueue([['one', [A]], ['', [B]]]);
    void env.queue.sendNow();
    env.queued();
    await env.ok(cleared('one', ''));
    await env.ok();
    expect(since(env, 'clear_queue')).toEqual([{ type: 'clear_queue' }, { type: 'abort' }, { type: 'prompt', message: 'one', images: [A, B] }]);
    await env.ok();
    expect(env.queue.state.putBack).toBeNull();
  });

  it('are kept when the turn settles before the queue is taken out, and forgotten once another begins', async () => {
    const env = await withQueue([['one', [A]]]);
    void env.queue.edit(0);
    env.relay.deliver(event({ type: 'agent_settled' }));
    await env.ok(cleared('one'));
    expect(env.queue.take()).toMatchObject({ text: 'one', images: [A], notes: [] });

    env.relay.deliver(event({ type: 'agent_start' }));
    await env.steer('two', [B]);
    env.relay.deliver(event({ type: 'agent_settled' }));
    env.relay.deliver(event({ type: 'agent_start' }));
    env.queued('two');
    void env.queue.stop();
    await env.ok(cleared('two'));
    await env.ok();
    expect(env.queue.state.putBack).toMatchObject({ text: 'two', images: [], notes: [NO_PHOTOS] });
  });

  it('are kept while the conversation is left and opened again', async () => {
    const env = await withQueue([['one', [A]]]);
    env.release();
    const again = open(env.relay);
    again.queued('one');
    void again.queue.edit(0);
    again.queued();
    env.relay.requests.at(-1)!.answer.resolve({ type: 'response', session: SESSION, record: { type: 'response', success: true, data: cleared('one') } });
    await settle();
    expect(again.queue.state.putBack).toMatchObject({ text: 'one', images: [A], notes: [] });
  });

  it.each([
    ['was refused', (env: Env) => env.refuse(), false],
    ['ran as a command', (env: Env) => env.ok({ disposition: 'handled' }), false],
    ['has an answer that was lost', (env: Env) => env.lose(), true],
  ])('of a message that %s: known later only if it may be queued', async (_what, ends, known) => {
    const env = open();
    const sent = env.session.send('one', [A]).catch(() => undefined);
    await ends(env);
    await sent;
    env.queued('one');
    void env.queue.edit(0);
    env.queued();
    await env.ok(cleared('one'));
    expect(env.queue.state.putBack).toMatchObject({ text: 'one', images: known ? [A] : [], notes: known ? [] : [NO_PHOTOS] });
  });

  it('are forgotten once the conversation is read again with nothing running', async () => {
    const env = await withQueue([['one', [A]]]);
    env.relay.deliver(snapshot({ messages: [] }));
    env.relay.deliver(snapshot({ messages: [], state: { ...STATE, isStreaming: true } }));
    env.queued('one');
    void env.queue.edit(0);
    env.queued();
    await env.ok(cleared('one'));
    expect(env.queue.state.putBack).toMatchObject({ images: [], notes: [NO_PHOTOS] });
  });

  it('a delivered photo is not given to a later message with the same text', async () => {
    const env = await withQueue([['again', [A]]]);
    env.queued();
    env.relay.deliver(event({ type: 'message_start', message: userMessage('again', [{ ...A }]) }));
    env.queued('again');
    void env.queue.edit(0);
    env.queued();
    await env.ok(cleared('again'));
    expect(env.queue.state.putBack).toMatchObject({ text: 'again', images: [], notes: [NO_PHOTOS] });
  });

  it('a message this app did not send says its photos were not kept, on Edit, Stop and Send now', async () => {
    for (const act of ['edit', 'stop', 'sendNow'] as const) {
      const env = open();
      env.queued('from the desktop');
      if (act === 'edit') void env.queue.edit(0);
      else void env.queue[act]();
      env.queued();
      await env.ok(cleared('from the desktop'));
      if (act !== 'edit') await env.ok();
      if (act === 'sendNow') await env.ok();
      expect([act, env.queue.state.putBack]).toMatchObject([act, { text: act === 'sendNow' ? '' : 'from the desktop', notes: [NO_PHOTOS] }]);
    }
  });
});

describe('a queued message whose answer is lost', () => {
  async function editing(...others: string[]) {
    const env = await withQueue([['one', []], ...others.map((text): [string, OutgoingImage[]] => [text, [B]])]);
    void env.queue.edit(0);
    env.queued();
    await env.ok(cleared('one', ...others));
    env.queue.take();
    return env;
  }

  it('is not put back when the queue lists it: it would be sent twice', async () => {
    const env = await editing('two');
    env.queued('two');
    await env.lose();
    expect(env.queue.state.putBack).toBeNull();
    expect(env.queue.state.rows).toEqual(['two']);
  });

  it('is not put back when the agent already took it', async () => {
    const env = await editing('two');
    env.relay.deliver(event({ type: 'message_start', message: userMessage('two') }));
    await env.lose();
    expect(env.queue.state.putBack).toBeNull();
  });

  it('with no sign of it comes back with its photos, saying it may have been sent', async () => {
    const env = await editing('two');
    await env.lose();
    expect(env.queue.state.putBack).toMatchObject({ text: 'two', images: [B], notes: [UNSURE] });
  });

  it('two equal ones, one of them queued: only the other comes back', async () => {
    const env = await editing('two', 'two');
    env.queued('two');
    await env.lose(2);
    expect(env.queue.state.putBack).toMatchObject({ text: 'two', images: [B] });
  });

  it('several lost at once all come back, in order', async () => {
    const env = await editing('two', 'three');
    await env.lose(2);
    expect(env.queue.state.putBack).toMatchObject({ text: 'two\n\nthree', images: [B, B], notes: [UNSURE] });
  });

  it('one the agent refused comes back with why', async () => {
    const env = await editing('two');
    await env.refuse('no room');
    expect(env.queue.state.putBack).toMatchObject({ text: 'two', images: [B], notes: ['Not sent: no room'] });
  });

  it('Send now does not put back a prompt whose turn already shows', async () => {
    const env = await withQueue([['one', [A]]]);
    void env.queue.sendNow();
    env.queued();
    await env.ok(cleared('one'));
    await env.ok();
    env.relay.deliver(event({ type: 'message_start', message: userMessage('one', [{ ...A }]) }));
    await env.lose();
    expect(env.queue.state.putBack).toBeNull();
  });

  it('a queue taken out whose answer is lost comes back instead of disappearing', async () => {
    const env = await withQueue([['one', [A]], ['two', []]]);
    void env.queue.edit(0);
    env.queued();
    await env.lose();
    expect(env.queue.state.putBack).toMatchObject({ text: 'one\n\ntwo', images: [A], notes: [UNSURE] });
  });
});

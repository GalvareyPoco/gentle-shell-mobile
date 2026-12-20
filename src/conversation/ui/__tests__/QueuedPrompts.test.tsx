import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { RelayMessage } from '../../../relay/protocol';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { fakeAppState } from '../../../ui/testKeyboard';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };
const EDIT_HINT = 'Edit this message; the others stay queued (queued images are dropped)';
const SEND_NOW_HINT = 'Stop the current turn and send all queued text now (without images)';

type Relay = ReturnType<typeof fakeRelay>;

const field = () => screen.getByLabelText('Message to the agent');
async function type(text: string) {
  await fireEvent.changeText(field(), text);
}

/** A running turn with `first` then `second` queued as steering. */
async function queued(texts = ['first', 'second']): Promise<Relay> {
  const relay = fakeRelay({ sessions: [SESSION] });
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
  await pump();
  await type('List the files');
  await fireEvent.press(screen.getByLabelText('Send'));
  await pump();
  await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
  await pump();
  for (const text of texts) {
    await type(text);
    await fireEvent.press(screen.getByLabelText('Steer the running agent'));
    await pump();
  }
  return relay;
}

/** Hold every `clear_queue` request on its way to the host until released (or answered with a failure). */
function holdClear(relay: Relay) {
  const conn = relay.conn();
  const pass = conn.onSend!;
  const held: RelayMessage[] = [];
  conn.onSend = (message) => {
    if (message.type === 'request' && (message.command as RelayMessage | undefined)?.type === 'clear_queue') held.push(message);
    else pass(message);
  };
  return {
    release: () => {
      conn.onSend = pass;
      for (const message of held.splice(0)) pass(message);
    },
    fail: () => {
      conn.onSend = pass;
      for (const message of held.splice(0)) {
        conn.deliver({ type: 'response', session: 's-1', id: message.id, record: { type: 'response', command: 'clear_queue', success: false, error: 'busy' } });
      }
    },
  };
}

/** The queue commands sent after the first `clear_queue`. */
const afterClear = (relay: Relay) => {
  const all = relay.actions();
  return all.slice(all.findIndex((c) => c.type === 'clear_queue'));
};

describe('queued prompts', () => {
  it('lists each queued prompt over the composer with its Edit, the count chip and Send now, each with the desktop’s hint', async () => {
    await queued();
    expect(screen.getByLabelText('Queued: first. Edit')).toBeTruthy();
    expect(screen.getByLabelText('Queued: second. Edit')).toBeTruthy();
    expect(screen.getByText('2 queued')).toBeTruthy();
    expect(screen.getByLabelText('Queued: first. Edit').props.accessibilityHint).toBe(EDIT_HINT);
    expect(screen.getByLabelText('Send now').props.accessibilityHint).toBe(SEND_NOW_HINT);
  });

  it('Edit takes the rows away at once and holds Send until clear_queue answers; then the picked one goes ahead of the draft and the other is queued again', async () => {
    const relay = await queued();
    const hold = holdClear(relay);
    await fireEvent.press(screen.getByLabelText('Queued: first. Edit'));
    await pump();
    // The rows and the chip go at once: no second edit of the same queue.
    expect(screen.queryByLabelText('Queued: first. Edit')).toBeNull();
    expect(screen.queryByLabelText('Queued: second. Edit')).toBeNull();
    expect(screen.queryByText('2 queued')).toBeNull();
    expect(relay.actions().at(-1)).toEqual({ type: 'clear_queue' });

    // Enter sends nothing while the edit waits; the draft stays.
    await type('also');
    await fireEvent.press(screen.getByLabelText('Steer the running agent'));
    await pump();
    expect(relay.actions().at(-1)).toEqual({ type: 'clear_queue' });
    expect(field().props.value).toBe('also');

    hold.release();
    await pump();
    expect(field().props.value).toBe('first\n\nalso');
    expect(afterClear(relay)).toEqual([{ type: 'clear_queue' }, { type: 'steer', message: 'second' }]);
    expect(screen.getByLabelText('Queued: second. Edit')).toBeTruthy();
    expect(screen.queryByLabelText('Queued: first. Edit')).toBeNull();
    expect(screen.getByText('1 queued')).toBeTruthy();
    expect(screen.queryByText('That message was already sent')).toBeNull();

    // Once the edit is done, Send goes again (a steer, the turn still runs).
    await fireEvent.press(screen.getByLabelText('Steer the running agent'));
    await pump();
    expect(relay.actions().at(-1)).toEqual({ type: 'prompt', message: 'first\n\nalso', streamingBehavior: 'steer' });
  });

  it('editing a prompt the agent took meanwhile says it was already sent and invents nothing (rpc.rs 1579-1582)', async () => {
    const relay = await queued(['first']);
    const hold = holdClear(relay);
    await fireEvent.press(screen.getByLabelText('Queued: first. Edit'));
    await pump();
    // The turn reaches its next step and takes the queued prompt in.
    const conversation = relay.host.conversation('s-1');
    await act(() => {
      conversation.playUntil('tool_execution_end');
      conversation.step();
    });
    await pump();
    hold.release();
    await pump();
    expect(screen.getByText('That message was already sent')).toBeTruthy();
    expect(field().props.value).toBe('');
    expect(afterClear(relay)).toEqual([{ type: 'clear_queue' }]);
    // A tap dismisses it.
    await fireEvent.press(screen.getByText('That message was already sent'));
    expect(screen.queryByText('That message was already sent')).toBeNull();
  });

  it('a failed clear_queue brings the rows back while the turn runs (rpc.rs 1564-1569)', async () => {
    const relay = await queued();
    const hold = holdClear(relay);
    await fireEvent.press(screen.getByLabelText('Queued: second. Edit'));
    await pump();
    expect(screen.queryByText('2 queued')).toBeNull();
    hold.fail();
    await pump();
    expect(screen.getByLabelText('Queued: first. Edit')).toBeTruthy();
    expect(screen.getByLabelText('Queued: second. Edit')).toBeTruthy();
    expect(screen.getByText('2 queued')).toBeTruthy();
    expect(field().props.value).toBe('');
    expect(afterClear(relay)).toEqual([{ type: 'clear_queue' }]);
  });

  it('Send now clears the queue, stops the turn and sends the queued text as a new prompt (no steer)', async () => {
    const relay = await queued();
    await fireEvent.press(screen.getByLabelText('Send now'));
    await pump();
    expect(afterClear(relay)).toEqual([{ type: 'clear_queue' }, { type: 'abort' }, { type: 'prompt', message: 'first\n\nsecond' }]);
  });

  it('Stop takes the queue back into the composer, unsent', async () => {
    const relay = await queued();
    await fireEvent.press(screen.getByLabelText('Stop the agent'));
    await pump();
    expect(afterClear(relay)).toEqual([{ type: 'clear_queue' }, { type: 'abort' }]);
    expect(field().props.value).toBe('first\n\nsecond');
    expect(screen.queryByText(/queued$/)).toBeNull();
  });

  it('on a narrow pane (under 420, view.rs TINY) Edit and Send now show their icons only; wide, their words', async () => {
    await queued();
    await fireEvent(screen.getByTestId('queue-lines'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 70 } } });
    expect(screen.queryByText('Send now')).toBeNull();
    expect(screen.queryByText('Edit')).toBeNull();
    expect(screen.getByLabelText('Send now')).toBeTruthy();
    expect(screen.getByLabelText('Queued: first. Edit')).toBeTruthy();
    expect(screen.getByText('2 queued')).toBeTruthy();
    await fireEvent(screen.getByTestId('queue-lines'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 800, height: 70 } } });
    expect(screen.getByText('Send now')).toBeTruthy();
    expect(screen.getAllByText('Edit')).toHaveLength(2);
  });

  it('the queue outlives the app going to the background; a turn that ended meanwhile leaves no stale rows', async () => {
    const app = fakeAppState();
    try {
      const relay = await queued();
      await app.set('background');
      await pump();
      await app.set('active');
      await pump();
      expect(screen.getByLabelText('Queued: first. Edit')).toBeTruthy();
      expect(screen.getByText('2 queued')).toBeTruthy();

      await app.set('background');
      await pump();
      // Away, the turn takes the queue in and ends.
      await act(() => relay.host.conversation('s-1').playAll());
      await pump();
      await app.set('active');
      await pump();
      expect(screen.queryByLabelText('Queued: first. Edit')).toBeNull();
      expect(screen.queryByText(/queued$/)).toBeNull();
    } finally {
      app.restore();
    }
  });
});

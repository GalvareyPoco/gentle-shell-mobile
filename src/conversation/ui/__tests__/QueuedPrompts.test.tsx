import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { RelayClient } from '../../../relay/client';
import type { RelayMessage } from '../../../relay/protocol';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { fakeAppState } from '../../../testing/ui/testKeyboard';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };
const EDIT_HINT = 'Edit this message; the others stay queued';
const SEND_NOW_HINT = 'Stop the current turn and send all queued messages now';

type Relay = ReturnType<typeof fakeRelay>;

const field = () => screen.getByLabelText('Message to the agent');
async function type(text: string) {
  await fireEvent.changeText(field(), text);
}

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
    expect(screen.queryByLabelText('Queued: first. Edit')).toBeNull();
    expect(screen.queryByLabelText('Queued: second. Edit')).toBeNull();
    expect(screen.queryByText('2 queued')).toBeNull();
    expect(relay.actions().at(-1)).toEqual({ type: 'clear_queue' });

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

    await fireEvent.press(screen.getByLabelText('Steer the running agent'));
    await pump();
    expect(relay.actions().at(-1)).toEqual({ type: 'prompt', message: 'first\n\nalso', streamingBehavior: 'steer' });
  });

  it('editing a prompt the agent took meanwhile says it was already sent and invents nothing (rpc.rs 1579-1582)', async () => {
    const relay = await queued(['first']);
    const hold = holdClear(relay);
    await fireEvent.press(screen.getByLabelText('Queued: first. Edit'));
    await pump();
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

  describe('with a question open', () => {
    const show = (relay: RelayClient) => render(<ConversationView relay={relay} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);

    async function asked() {
      const relay = fakeRelay({ sessions: [SESSION] });
      await pump();
      const view = await show(relay.client);
      await pump();
      await type('List the files and confirm');
      await fireEvent.press(screen.getByLabelText('Send'));
      await pump();
      await act(() => relay.host.conversation('s-1').playAll());
      await pump();
      for (const text of ['first', 'second']) {
        await type(text);
        await fireEvent.press(screen.getByLabelText('Steer the running agent'));
        await pump();
      }
      return { relay, view };
    }

    const otherClient = (relay: Relay) => {
      relay.client.close();
      const client = new RelayClient({ transport: relay.transport, host: 'box', port: 47471 });
      client.start();
      return client;
    };

    it.each([
      ['the view is left and opened again', (relay: Relay) => relay.client],
      ['the whole app is drawn again with other clients (font scale, language)', otherClient],
    ])('%s: the same rows, count and Send now, which sends them without a notice', async (_how, clientOf) => {
      const { relay, view } = await asked();
      expect(screen.getByText('2 queued')).toBeTruthy();
      await view.unmount();
      await pump();
      await show(clientOf(relay));
      await pump();
      expect(screen.getByLabelText('Queued: first. Edit')).toBeTruthy();
      expect(screen.getByLabelText('Queued: second. Edit')).toBeTruthy();
      expect(screen.getByText('2 queued')).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('Send now'));
      await pump();
      await fireEvent.press(screen.getAllByLabelText('Send now').at(-1)!);
      await pump();
      expect(afterClear(relay)).toEqual([{ type: 'clear_queue' }, { type: 'abort' }, { type: 'prompt', message: 'first\n\nsecond' }]);
      expect(screen.queryByText(/queued$/)).toBeNull();
      expect(screen.queryByText(/another device/)).toBeNull();
    });

    it('what left the queue meanwhile is not shown again', async () => {
      const { relay, view } = await asked();
      await view.unmount();
      await pump();
      relay.host.conversation('s-1').command({ type: 'clear_queue' });
      relay.host.conversation('s-1').command({ type: 'steer', message: 'second' });
      await show(relay.client);
      await pump();
      expect(screen.queryByLabelText('Queued: first. Edit')).toBeNull();
      expect(screen.getByLabelText('Queued: second. Edit')).toBeTruthy();
      expect(screen.getByText('1 queued')).toBeTruthy();
    });
  });
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { TextInput } from 'react-native';

import { tableDetails } from '../../../genui/testing/fixtures';
import { MemoryStorage } from '../../../machines/store';
import { DraftStore } from '../../drafts';
import type { PickedImage } from '../images';
import { PortRelay } from '../../../testing/portRelay';
import { assistantMessage, SESSION, snapshot, toolCall } from '../../testFixtures';
import { ConversationView } from '../ConversationView';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

fakeTimeHere();

const uiCall = (callId: string, args: Record<string, unknown>) => assistantMessage([toolCall(callId, 'gentle_ui', args)], { stopReason: 'toolUse' });
const uiResult = (callId: string, details: unknown) => ({
  role: 'toolResult',
  toolCallId: callId,
  toolName: 'gentle_ui',
  content: [{ type: 'text', text: 'Shown' }],
  isError: false,
  details,
});

async function open() {
  const relay = new PortRelay();
  // Each test its own drafts: the app's store would carry the last test's text.
  const drafts = new DraftStore<PickedImage>({ storage: new MemoryStorage() });
  await render(<ConversationView relay={relay} sessionId={SESSION} title="Tidy" machineName="Workstation" drafts={drafts} onBack={() => undefined} />);
  // The view asks to attach to the session before the history comes.
  await waitFor(() => expect(relay.attaches.map((a) => a.session)).toEqual([SESSION]));
  await act(async () => relay.deliver(snapshot({ messages: [uiCall('ui-1', { action: 'show', id: 'options' }), uiResult('ui-1', tableDetails)], state: { isStreaming: false } })));
  await screen.findByLabelText('Ask about row Alpha');
  return relay;
}

const prompts = (relay: PortRelay) => relay.requests.filter((r) => ['prompt', 'steer', 'follow_up'].includes(String(r.command.type)));

describe('Ask about this in the conversation', () => {
  it('puts `About the row “…” …: ` at the composer’s cursor, focuses it and sends nothing', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus');
    const relay = await open();
    const composer = screen.getByLabelText('Message to the agent');
    await fireEvent.changeText(composer, 'Hi there');
    await fireEvent(composer, 'selectionChange', { nativeEvent: { selection: { start: 3, end: 3 } } });

    await fireEvent.press(screen.getByLabelText('Ask about row Alpha'));

    await waitFor(() => expect(screen.getByLabelText('Message to the agent').props.value).toBe('Hi About the row “Alpha” (a) in the “Options” table (options): there'));
    expect(focus).toHaveBeenCalled();
    expect(prompts(relay)).toEqual([]);
    focus.mockRestore();
  });

  it('into an empty composer, the text is the whole draft', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Ask about row Gamma'));
    await waitFor(() => expect(screen.getByLabelText('Message to the agent').props.value).toBe('About the row “Gamma” (c) in the “Options” table (options): '));
    expect(prompts(relay)).toEqual([]);
  });
});

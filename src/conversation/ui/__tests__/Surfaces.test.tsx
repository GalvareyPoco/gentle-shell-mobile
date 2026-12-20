import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { tableDetails } from '../../../genui/testing/fixtures';
import { RelayRequestError } from '../../../relay/client';
import type { RelayMessage } from '../../../relay/protocol';
import { PortRelay } from '../../../testing/portRelay';
import { assistantMessage, event, SESSION, snapshot, toolCall } from '../../testFixtures';
import { ConversationView } from '../ConversationView';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

// The conversation's own timers (the session controls' Desktop requests wait 30 s for answers this
// relay never gives) must not outlive the tests.
fakeTimeHere();

const FORM = {
  id: 'setup',
  version: 1,
  kind: 'form',
  title: 'Setup',
  spec: { fields: [{ id: 'name', type: 'text', label: 'Project name', required: true }], submitLabel: 'Create' },
};

const uiCall = (callId: string, args: Record<string, unknown>) => assistantMessage([toolCall(callId, 'gentle_ui', args)], { stopReason: 'toolUse' });
const uiResult = (callId: string, details: unknown) => ({
  role: 'toolResult',
  toolCallId: callId,
  toolName: 'gentle_ui',
  content: [{ type: 'text', text: 'Shown' }],
  isError: false,
  details,
});

async function open(messages: Record<string, unknown>[], state: Record<string, unknown> = {}) {
  const relay = new PortRelay();
  await render(<ConversationView relay={relay} sessionId={SESSION} title="Tidy" machineName="Workstation" onBack={() => undefined} />);
  // The view asks to attach to the session before the history comes.
  await waitFor(() => expect(relay.attaches.map((a) => a.session)).toEqual([SESSION]));
  await act(async () => relay.deliver(snapshot({ messages, state: { isStreaming: false, ...state } })));
  return relay;
}

const deliver = async (relay: PortRelay, record: Record<string, unknown>) => {
  await act(async () => relay.deliver(event(record) as RelayMessage));
};

/** The `/gentle-ui:event` requests sent, with their answers. */
const uiRequests = (relay: PortRelay) => relay.requests.filter((r) => String(r.command.message ?? '').startsWith('/gentle-ui:event '));

/** Fills and submits the form; the card says Sending… */
async function submit(name: string) {
  await fireEvent.changeText(await screen.findByLabelText('Project name'), name);
  await fireEvent.press(screen.getByText('Create'));
  expect(await screen.findByText('Sending…')).toBeTruthy();
}

const expectedPrompt = (name: string) =>
  `/gentle-ui:event ${JSON.stringify({
    id: 'setup',
    version: 1,
    changes: [{ op: 'submit', values: { name } }],
    summary: [`submitted the form (Project name: ${name})`],
    spec: { ...FORM.spec, values: { name }, submitted: true },
  })}`;

describe('generative UI in the conversation', () => {
  it('draws a surface at its latest call; the older call reads "v1 · updated below" (features/genui/mod.rs render_tool)', async () => {
    const relay = await open([uiCall('ui-1', { action: 'show', id: 'options' }), uiResult('ui-1', tableDetails)]);
    expect(await screen.findByText('Options')).toBeTruthy();
    expect(screen.getByLabelText('Select Alpha')).toBeTruthy();
    expect(screen.queryByLabelText(/^Table, /)).toBeNull(); // no generic row for the call that shows it

    await deliver(relay, { type: 'tool_execution_start', toolCallId: 'ui-2', toolName: 'gentle_ui', args: { action: 'update', id: 'options' } });
    await deliver(relay, {
      type: 'tool_execution_end',
      toolCallId: 'ui-2',
      toolName: 'gentle_ui',
      result: { content: [{ type: 'text', text: 'Updated' }], details: { ...tableDetails, version: 4, title: 'Options, updated' } },
      isError: false,
    });
    // The card, now at the update's call, and the first call's row.
    expect(await screen.findAllByText('Options, updated')).toHaveLength(1);
    expect(screen.getAllByLabelText('Select Alpha')).toHaveLength(1);
    expect(screen.getByText('Options')).toBeTruthy();
    expect(screen.getByText(`v${tableDetails.version} · updated below`)).toBeTruthy();
  });

  it('a call still on its way reads "Drawing…"; one that failed shows why; a closed surface has no card', async () => {
    const relay = await open([uiCall('ui-1', { action: 'show', id: 'options' }), uiResult('ui-1', tableDetails)]);
    expect(await screen.findByLabelText('Select Alpha')).toBeTruthy();
    await deliver(relay, { type: 'tool_execution_start', toolCallId: 'ui-2', toolName: 'gentle_ui', args: { action: 'show', kind: 'chart', title: 'Sales' } });
    expect(await screen.findByText('Drawing…')).toBeTruthy();
    await deliver(relay, { type: 'tool_execution_end', toolCallId: 'ui-2', toolName: 'gentle_ui', result: { content: [{ type: 'text', text: 'chart spec needs series' }] }, isError: true });
    expect(await screen.findByText('chart spec needs series')).toBeTruthy();
    await deliver(relay, { type: 'tool_execution_start', toolCallId: 'ui-3', toolName: 'gentle_ui', args: { action: 'close', id: 'options' } });
    await deliver(relay, {
      type: 'tool_execution_end',
      toolCallId: 'ui-3',
      toolName: 'gentle_ui',
      result: { content: [{ type: 'text', text: 'Closed' }], details: { ...tableDetails, version: tableDetails.version + 1, closed: true } },
      isError: false,
    });
    expect(await screen.findByText('closed by the agent')).toBeTruthy();
    expect(screen.queryByLabelText('Select Alpha')).toBeNull();
  });

  it('shows the error card for an invalid spec', async () => {
    await open([uiCall('ui-1', { action: 'show', id: 'bad' }), uiResult('ui-1', { id: 'bad', version: 1, kind: 'table', title: 'Bad', spec: { rows: [] } })]);
    expect(await screen.findByText('This surface could not be shown.')).toBeTruthy();
    expect(screen.getByText('The table spec needs a "columns" list.')).toBeTruthy();
  });

  it('sends a submitted form as the exact /gentle-ui:event prompt, waits, and the next version clears the wait', async () => {
    const relay = await open([uiCall('ui-1', { action: 'show', id: 'setup' }), uiResult('ui-1', FORM)]);
    await submit('shop');
    const [sent] = uiRequests(relay);
    expect(sent.session).toBe(SESSION);
    expect(sent.command).toEqual({ type: 'prompt', message: expectedPrompt('shop') });

    await act(async () => sent.answer.resolve({ type: 'response', record: { type: 'response', command: 'prompt', success: true, data: { disposition: 'handled' } } }));
    expect(await screen.findByText('Sent · waiting for the agent')).toBeTruthy();
    expect(screen.getByText('Submitted')).toBeTruthy();

    // The extension records the edit as the next version, and answers.
    await deliver(relay, {
      type: 'message_end',
      message: { role: 'custom', customType: 'gentle-ui.event', display: true, content: 'The user edited the form', details: { ...FORM, version: 2, spec: { ...FORM.spec, values: { name: 'shop' }, submitted: true } } },
    });
    await waitFor(() => expect(screen.queryByText('Sent · waiting for the agent')).toBeNull());
    expect(screen.getByText('Submitted')).toBeTruthy();
  });

  it('a failed send shows the error and Retry, which sends the same prompt again', async () => {
    const relay = await open([uiCall('ui-1', { action: 'show', id: 'setup' }), uiResult('ui-1', FORM)]);
    await submit('shop');
    await act(async () => uiRequests(relay)[0].answer.reject(new RelayRequestError('not connected', 'not-connected')));
    expect(await screen.findByText('Not sent: not connected')).toBeTruthy();
    expect(screen.queryByText('Sent · waiting for the agent')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Retry sending'));
    expect(await screen.findByText('Sending…')).toBeTruthy();
    const again = uiRequests(relay);
    expect(again).toHaveLength(2);
    expect(again[1].command).toEqual({ type: 'prompt', message: expectedPrompt('shop') });
  });

  it("the extension's refusal (its outcome) shows its error with Retry", async () => {
    const relay = await open([uiCall('ui-1', { action: 'show', id: 'setup' }), uiResult('ui-1', FORM)]);
    await submit('shop');
    await act(async () => uiRequests(relay)[0].answer.resolve({ type: 'response', record: { success: true, data: { disposition: 'handled' } } }));
    expect(await screen.findByText('Sent · waiting for the agent')).toBeTruthy();
    await deliver(relay, {
      type: 'extension_ui_request',
      id: 'w-1',
      method: 'setWidget',
      widgetKey: 'gentle-ui.outcome',
      widgetLines: [JSON.stringify({ id: 'setup', version: 1, ok: false, error: 'The agent changed this form meanwhile (now v2).' })],
    });
    expect(await screen.findByText('The agent changed this form meanwhile (now v2).')).toBeTruthy();
    expect(screen.getByLabelText('Retry sending')).toBeTruthy();
  });

  it('while the agent works the edit still goes as a plain prompt (rpc.rs run_extension_command: Pi runs it at once), not a steer', async () => {
    const relay = await open([uiCall('ui-1', { action: 'show', id: 'setup' }), uiResult('ui-1', FORM)]);
    await deliver(relay, { type: 'agent_start' });
    expect(await screen.findByLabelText('State: Working')).toBeTruthy();
    await submit('shop');
    expect(uiRequests(relay).map((r) => r.command)).toEqual([{ type: 'prompt', message: expectedPrompt('shop') }]);
  });
});

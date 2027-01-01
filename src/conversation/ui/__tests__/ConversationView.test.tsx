import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../../i18n/store';
import { colors } from '../../../theme';
import { FakeClock } from '../../../testing/fakeClock';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { fakeAppState } from '../../../testing/ui/testKeyboard';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };

async function open(history: Record<string, unknown>[] = []) {
  const relay = fakeRelay({ sessions: [SESSION] });
  relay.host.conversation('s-1').messages.push(...history);
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
  await pump();
  return relay;
}

async function type(text: string) {
  await fireEvent.changeText(screen.getByLabelText('Message to the agent'), text);
}

afterEach(resetLanguageForTest);

describe('ConversationView', () => {
  it('shows the header with title, machine and state', async () => {
    await open();
    expect(screen.getByText('Tidy the repo')).toBeTruthy();
    expect(screen.getByText('Workstation')).toBeTruthy();
    expect(screen.getByLabelText('State: Open')).toBeTruthy();
    expect(screen.getByText('No messages yet. Write the first one below.')).toBeTruthy();
  });

  it('an agent that stops before its first snapshot ends the conversation with its exit code and its last stderr lines', async () => {
    const relay = fakeRelay({ sessions: [SESSION] });
    relay.host.detachOnAttach = { type: 'detached', reason: "the session's agent stopped", exitCode: 1, stderr: ['Error: no API key', '    at main.js:3'] };
    await pump();
    await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
    await pump();
    expect(screen.getByText('This session ended')).toBeTruthy();
    expect(screen.getByText("The session's agent stopped: the agent exited with code 1.")).toBeTruthy();
    expect(screen.getByTestId('ended-log').props.children).toBe('Error: no API key\n    at main.js:3');
    expect(screen.queryByLabelText('Message to the agent')).toBeNull();
  });

  it('opening it tries its machine at once, however long the next retry is away', async () => {
    const clock = new FakeClock();
    const relay = fakeRelay({ sessions: [SESSION] }, { clock });
    relay.host.reachable = false;
    await pump();
    clock.advance(5000);
    await pump();
    clock.advance(4000);
    relay.host.reachable = true;
    expect(relay.client.state).toBe('unreachable');
    await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
    await pump();
    expect(relay.client.state).toBe('connected');
  });

  it('coming back to the app connects again at once, without waiting for the next retry', async () => {
    const app = fakeAppState();
    try {
      const relay = await open();
      await app.set('background');
      await act(async () => relay.conn().drop('the phone was locked'));
      await pump();
      expect(relay.client.state).toBe('connecting');
      await app.set('active');
      await pump();
      expect(relay.client.state).toBe('connected');
      expect(screen.getByLabelText('State: Open')).toBeTruthy();
    } finally {
      app.restore();
    }
  });

  it('under the shell’s tab strip it draws no header of its own (the tab carries title and state)', async () => {
    const relay = fakeRelay({ sessions: [SESSION] });
    await pump();
    await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" underTabStrip onBack={() => undefined} />);
    await pump();
    expect(screen.queryByText('Tidy the repo')).toBeNull();
    expect(screen.queryByText('Workstation')).toBeNull();
    expect(screen.queryByLabelText(/^State:/)).toBeNull();
    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.getByText('No messages yet. Write the first one below.')).toBeTruthy();
    expect(screen.getByLabelText('Message to the agent')).toBeTruthy();
  });

  it('sends a prompt and shows the streamed reply: text, a thinking block and a tool step going running → done', async () => {
    const relay = await open();
    await type('List the files');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    expect(relay.actions()).toEqual([{ type: 'prompt', message: 'List the files' }]);

    await act(() => relay.host.conversation('s-1').playUntil('thinking_delta'));
    await pump();
    expect(screen.getByText('List the files')).toBeTruthy();
    expect(screen.queryByLabelText('Thinking…')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Working…' }));
    expect(screen.getByLabelText('Thinking…').props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByLabelText('State: Working')).toBeTruthy();
    expect(screen.getByTestId('activity-row')).toBeTruthy();
    expect(screen.getByText('✿ working…')).toBeTruthy();

    await act(() => relay.host.conversation('s-1').playUntil('tool_execution_update'));
    await pump();
    expect(screen.getByText('Let me look at the folder.')).toBeTruthy();
    expect(screen.getByLabelText('Thought').props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByText('The user wants the files listed. I will run ls.')).toBeNull();
    expect(screen.getByLabelText('Bash, ls -la, running')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Let me look at the folder' })).toBeTruthy();
    expect(screen.getByText('✿ exploring…')).toBeTruthy();
    expect(screen.getByText('Bash ls -la')).toBeTruthy();

    await act(() => relay.host.conversation('s-1').playAll());
    await pump();
    expect(screen.getByLabelText('Bash, ls -la, done')).toBeTruthy();
    expect(screen.queryByLabelText('Bash, ls -la, running')).toBeNull();
    expect(screen.getByText('Three entries')).toBeTruthy();
    expect(screen.getByLabelText('State: Open')).toBeTruthy();

    expect(screen.queryByText(/^✿ /)).toBeNull();
    expect(screen.getByRole('button', { name: 'Ran 1 command' }).props.accessibilityState).toMatchObject({ expanded: true });

    await fireEvent.press(screen.getByLabelText('Thought'));
    expect(screen.getByText('The user wants the files listed. I will run ls.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Bash, ls -la, done'));
    expect(screen.getByLabelText('Output')).toBeTruthy();
  });

  it('the activity line leaves the step to the title that names it, and names it when the title is the agent’s own words', async () => {
    const relay = await open();
    const play = async (record: Record<string, unknown>) => {
      await act(async () => relay.conn().deliver({ type: 'event', session: 's-1', record }));
      await pump();
    };
    await play({ type: 'agent_start' });
    await play({ type: 'tool_execution_start', toolCallId: '1', toolName: 'read', args: { path: 'src/view.rs' } });
    const activity = () => within(screen.getByTestId('activity-row'));
    expect(screen.getByRole('button', { name: 'Reading view.rs' })).toBeTruthy();
    expect(activity().getByText('✿ exploring…')).toBeTruthy();
    expect(activity().queryByText('Read src/view.rs')).toBeNull();
    await play({ type: 'message_start', message: { role: 'assistant', content: [] } });
    await play({ type: 'message_end', message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'text', text: 'Now the tests.' }, { type: 'toolCall', id: '2', name: 'read', arguments: {} }] } });
    await play({ type: 'tool_execution_start', toolCallId: '2', toolName: 'read', args: { path: 'src/tests.rs' } });
    expect(screen.getByRole('button', { name: 'Now the tests' })).toBeTruthy();
    expect(activity().getByText('Read src/tests.rs')).toBeTruthy();
  });

  it('a line starting with ! runs as a shell on the machine and shows the desktop’s shell card (submit.rs `run_shell`, view.rs `card_spec` 3386-3410)', async () => {
    const relay = await open();
    await type('!ls');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    expect(relay.actions()).toEqual([{ type: 'bash', command: 'ls', excludeFromContext: false }]);
    expect(screen.getByText('Shell')).toBeTruthy();
    expect(screen.getByText(/README\.md/)).toBeTruthy();
    expect(screen.getByLabelText('Message to the agent').props.value).toBe('');
  });

  describe('a failed session', () => {
    const PICTURE = { type: 'image', data: 'aGk=', mimeType: 'image/png' };
    const failed = async (history: Record<string, unknown>[]) => {
      const relay = fakeRelay({ sessions: [SESSION] });
      relay.host.conversation('s-1').messages.push(...history);
      await pump();
      await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" sessionError="529 overloaded" onBack={() => undefined} />);
      await pump();
      return relay;
    };
    const said = (text: string) => ({ role: 'user', content: [{ type: 'text', text }] });

    it('says why, shows the last message and sends it again once, on the tap only', async () => {
      const relay = await failed([said('First one'), said('Run the tests')]);
      expect(screen.getByText('529 overloaded')).toBeTruthy();
      expect(within(screen.getByTestId('failure')).getByText('Run the tests')).toBeTruthy();
      expect(relay.actions()).toEqual([]);
      const retry = screen.getByRole('button', { name: 'Retry' });
      await act(async () => {
        fireEvent.press(retry);
        fireEvent.press(retry);
      });
      await pump();
      expect(relay.actions()).toEqual([{ type: 'prompt', message: 'Run the tests' }]);
    });

    it.each([
      ['nothing was said', []],
      ['the last message had pictures', [said('Run the tests'), { role: 'user', content: [{ type: 'text', text: 'Look' }, PICTURE] }]],
    ])('offers no Retry when %s', async (_, history) => {
      await failed(history);
      expect(screen.getByText('529 overloaded')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    });
  });

  it('turns Send into Stop while the agent works; Stop sends abort', async () => {
    const relay = await open();
    await type('List the files');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
    await pump();

    await fireEvent.press(screen.getByLabelText('Stop the agent'));
    await pump();
    expect(relay.actions()).toEqual([{ type: 'prompt', message: 'List the files' }, { type: 'clear_queue' }, { type: 'abort' }]);
    expect(screen.getByLabelText('Send')).toBeTruthy();
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    await type('again');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
    await pump();
    await type('only the src folder');
    await fireEvent.press(screen.getByLabelText('Steer the running agent'));
    await pump();
    expect(relay.actions().at(-1)).toEqual({ type: 'prompt', message: 'only the src folder', streamingBehavior: 'steer' });
    expect(screen.getByLabelText('Queued: only the src folder. Edit')).toBeTruthy();
    expect(screen.getByText('1 queued')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Send now'));
    await pump();
    const types = relay.commands().map((c) => c.type);
    expect(types.lastIndexOf('clear_queue')).toBeGreaterThan(-1);
    expect(types.lastIndexOf('abort')).toBeGreaterThan(types.lastIndexOf('clear_queue'));
  });

  describe('with a question open', () => {
    const asked = async () => {
      const relay = await open();
      await act(async () =>
        relay.host.conversation('s-1').ask(
          { id: 'q1', method: 'select', title: 'Go on?', options: ['Yes', 'No'] },
          { id: 'q2', method: 'select', title: 'Sure?', options: ['Yes', 'No'] },
        ),
      );
      await pump();
      expect(screen.getByText('Go on?')).toBeTruthy();
      return relay;
    };
    const gone = (relay: Awaited<ReturnType<typeof asked>>) => {
      expect(screen.queryByLabelText('Question from the agent')).toBeNull();
      expect(relay.host.conversation('s-1').answers).toEqual([{ id: 'q1', payload: { cancelled: true } }]);
    };

    const confirms = () => within(screen.getByLabelText('Send now? sheet'));
    const withQueue = async () => {
      const relay = await asked();
      await act(async () => relay.host.conversation('s-1').command({ type: 'steer', message: 'Do this' }));
      await pump();
      await fireEvent.press(screen.getByLabelText('Send now'));
      await pump();
      return relay;
    };

    it('Send now asks first, saying that the question will be cancelled; Cancel leaves queue, question and turn', async () => {
      const relay = await withQueue();
      expect(confirms().getByText('The question waiting for you will be cancelled, and what is queued goes to the agent.')).toBeTruthy();
      expect(relay.actions()).toEqual([]);
      await fireEvent.press(confirms().getByRole('button', { name: 'Cancel' }));
      await pump();
      expect(screen.queryByLabelText('Send now? sheet')).toBeNull();
      expect(relay.actions()).toEqual([]);
      expect(relay.host.conversation('s-1').answers).toEqual([]);
      expect(screen.getByText('Go on?')).toBeTruthy();
      expect(screen.getByLabelText('Queued: Do this. Edit')).toBeTruthy();
      expect(screen.getByLabelText('Stop the agent')).toBeTruthy();
    });

    it('Send now’s confirmation goes with the question, and sends nothing by itself', async () => {
      const relay = await withQueue();
      await act(async () => {
        relay.host.conversation('s-1').settleAsk({ value: 'Yes' });
        relay.host.conversation('s-1').settleAsk({ value: 'Yes' });
      });
      await pump();
      expect(screen.queryByLabelText('Send now? sheet')).toBeNull();
      expect(relay.actions()).toEqual([]);
    });

    it('says that it needs you, never that it works, with the clock going on', async () => {
      await asked();
      const activity = within(screen.getByTestId('activity-row'));
      expect(activity.getByText('✿ needs you…')).toBeTruthy();
      expect(activity.getByText(/^\d+s$/)).toBeTruthy();
      expect(screen.queryByText(/working…/i)).toBeNull();
      expect(screen.queryByLabelText('Working…')).toBeNull();
    });

    it('Stop ends the turn at once: the question goes, cancelled, for every client', async () => {
      const relay = await asked();
      await fireEvent.press(screen.getByLabelText('Stop the agent'));
      await pump();
      gone(relay);
      expect(relay.actions()).toEqual([{ type: 'clear_queue' }, { type: 'abort' }]);
      expect(relay.host.sessions[0].state).toBe('idle');
      expect(screen.queryByText('Sure?')).toBeNull();
      expect(screen.getByLabelText('Send')).toBeTruthy();
    });

    it('Send now sends the queued message once, as a new prompt, after the turn ended', async () => {
      const relay = await asked();
      await act(async () => relay.host.conversation('s-1').command({ type: 'steer', message: 'Do this' }));
      await pump();
      const conn = relay.conn();
      const deliver = conn.deliver.bind(conn);
      const seen: string[] = [];
      conn.deliver = (message) => {
        const record = message.record as { type?: string } | undefined;
        if (message.type === 'event' && record?.type === 'agent_settled') seen.push(`settled after ${relay.actions().length}`);
        deliver(message);
      };
      relay.host.conversation('s-1').command({ type: 'follow_up', message: 'Then that' });
      await pump();
      await fireEvent.press(screen.getByLabelText('Send now'));
      await pump();
      await fireEvent.press(confirms().getByRole('button', { name: 'Send now' }));
      await pump();
      gone(relay);
      const actions = relay.actions();
      expect(actions.map(({ type }) => type)).toEqual(['clear_queue', 'abort', 'prompt']);
      expect(actions[2]).toEqual({ type: 'prompt', message: 'Do this\n\nThen that' });
      expect(seen).toEqual(['settled after 2']);
    });
  });

  describe('a command', () => {
    const footer = (word: string) => StyleSheet.flatten(screen.getByText(word).props.style).color;
    const running = async () => {
      const relay = await open();
      await type('List the files');
      await fireEvent.press(screen.getByLabelText('Send'));
      await pump();
      await act(() => relay.host.conversation('s-1').playUntil('tool_execution_update'));
      await pump();
      return relay;
    };

    it.each(['en', 'es'] as const)('the person stopped says so, in the neutral colour, now and read again (%s)', async (language) => {
      const relay = await running();
      const [word, failed] = language === 'en' ? ['Stopped', 'Failed'] : ['Detenido', 'Falló'];
      await fireEvent.press(screen.getByLabelText('Stop the agent'));
      await act(async () => setLanguageForTest(language));
      await pump();
      expect(screen.queryByText(failed)).toBeNull();
      for (const said of screen.getAllByText(word)) expect(StyleSheet.flatten(said.props.style).color).toBe(colors.muted);
      await screen.unmount();
      await render(<ConversationView relay={relay.client} sessionId="s-1" title="T" machineName="W" onBack={() => undefined} />);
      await pump();
      expect(screen.queryByText(failed)).toBeNull();
      expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    });

    it('whose question Send now cancelled says Stopped, never Failed, now and read again', async () => {
      const relay = await open();
      const agent = relay.host.conversation('s-1');
      await type('Please confirm');
      await fireEvent.press(screen.getByLabelText('Send'));
      await pump();
      await act(() => agent.playUntil('extension_ui_request'));
      await act(async () => agent.command({ type: 'steer', message: 'Do this' }));
      await pump();
      await fireEvent.press(screen.getByLabelText('Send now'));
      await pump();
      await fireEvent.press(within(screen.getByLabelText('Send now? sheet')).getByRole('button', { name: 'Send now' }));
      await pump();
      await act(() => agent.playAll());
      await pump();
      expect(screen.queryByText('Failed')).toBeNull();
      await screen.unmount();
      await render(<ConversationView relay={relay.client} sessionId="s-1" title="T" machineName="W" onBack={() => undefined} />);
      await pump();
      expect(screen.queryByText('Failed')).toBeNull();
      expect(footer('Stopped')).toBe(colors.muted);
    });

    it('that failed by itself still says Failed, in red, also in a turn stopped later', async () => {
      const relay = await running();
      await act(async () =>
        relay.conn().deliver({ type: 'event', session: 's-1', record: { type: 'tool_execution_end', toolCallId: 'call_1', toolName: 'bash', result: { content: [{ type: 'text', text: 'boom\n\nCommand exited with code 2' }] }, isError: true } }),
      );
      await pump();
      expect(footer('Failed')).toBe(colors.danger);
      await act(async () => relay.conn().deliver({ type: 'event', session: 's-1', record: { type: 'agent_settled', aborted: true } }));
      await pump();
      expect(footer('Failed')).toBe(colors.danger);
      expect(screen.queryByText('Stopped')).toBeNull();
    });
  });

  it('shows a confirm question as the desktop dialog above the composer; Yes sends confirmed: true', async () => {
    const relay = await open();
    await type('Please confirm before you run it');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    await act(() => relay.host.conversation('s-1').playUntil('extension_ui_request'));
    await pump();

    const dialog = screen.getByLabelText('Question from the agent');
    expect(within(dialog).getByText('Run this command?')).toBeTruthy();
    expect(within(dialog).getByLabelText('No')).toBeTruthy();
    expect(within(dialog).getByLabelText('Cancel')).toBeTruthy();
    expect(screen.getByLabelText('State: Needs you')).toBeTruthy();

    await fireEvent.press(within(dialog).getByLabelText('Yes'));
    await pump();
    expect(relay.sent('answer')).toEqual([{ type: 'answer', session: 's-1', id: 'q-1', confirmed: true }]);
    expect(screen.queryByText(/^Approved · /)).toBeNull();
    expect(screen.queryByLabelText('Question from the agent')).toBeNull();

    await act(() => relay.host.conversation('s-1').playAll());
    await pump();
    await fireEvent.press(screen.getByLabelText('Ran 1 command'));
    expect(screen.getByLabelText('Bash, ls -la, done')).toBeTruthy();
  });

  it('shows "Jump to latest" only when the reader scrolled away from the end', async () => {
    await open([
      { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'hi there' }], stopReason: 'stop' },
    ]);
    expect(screen.getByText('hi there')).toBeTruthy();
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    const list = screen.getByTestId('transcript');
    const at = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 800 } } });
    await fireEvent.scroll(list, at(400));
    expect(screen.getByLabelText('Jump to latest')).toBeTruthy();
    await fireEvent.scroll(list, at(20));
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    await fireEvent.scroll(list, at(600));
    await fireEvent.press(screen.getByLabelText('Jump to latest'));
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
  });

  it('“Jump to latest” is the desktop’s small round arrow, 12 px above the end, not a wide pill over the cards', async () => {
    await open([
      { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'hi there' }], stopReason: 'stop' },
    ]);
    const list = screen.getByTestId('transcript');
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 400 }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 800 } } });
    const jump = screen.getByLabelText('Jump to latest');
    const look = StyleSheet.flatten(typeof jump.props.style === 'function' ? jump.props.style({ pressed: false }) : jump.props.style) as Record<string, number>;
    expect([look.width, look.height, look.borderRadius]).toEqual([32, 32, 16]);
    expect(screen.queryByText('Latest')).toBeNull();
    const place = StyleSheet.flatten(screen.getByTestId('jump-latest-place').props.style) as Record<string, number | string>;
    expect(place).toMatchObject({ position: 'absolute', bottom: 12 });
  });

  it("the header's pill is the desktop tab's state: the agent's run and questions, not the list's other work; error after a failure", async () => {
    const relay = await open();
    expect(screen.getByLabelText('State: Open')).toBeTruthy();
    const live = (state: string) => act(() => relay.host.setSessions([{ ...SESSION, state }]));

    await live('working');
    await pump();
    expect(screen.getByLabelText('State: Open')).toBeTruthy();

    await live('waiting');
    await pump();
    expect(screen.getByLabelText('State: Open')).toBeTruthy();

    await live('error');
    await pump();
    expect(screen.getByLabelText('State: Failed')).toBeTruthy();
  });

  it('the pill stays working from agent_end until agent_settled, as the desktop tab does', async () => {
    const relay = await open();
    await type('List the files');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    await act(() => relay.host.conversation('s-1').playUntil('agent_end'));
    await pump();
    expect(screen.getByLabelText('State: Working')).toBeTruthy();
    await act(() => relay.host.conversation('s-1').playAll());
    await pump();
    expect(screen.getByLabelText('State: Open')).toBeTruthy();
  });

  it('the pill goes working → open with the run and shows needs-you while a question is open', async () => {
    const relay = await open();
    await type('Please confirm before you run it');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
    await pump();
    expect(screen.getByLabelText('State: Working')).toBeTruthy();
    await act(() => relay.host.conversation('s-1').playUntil('extension_ui_request'));
    await pump();
    expect(screen.getByLabelText('State: Needs you')).toBeTruthy();
    await fireEvent.press(within(screen.getByLabelText('Question from the agent')).getByLabelText('Yes'));
    await pump();
    await act(() => relay.host.conversation('s-1').playAll());
    await pump();
    expect(screen.getByLabelText('State: Open')).toBeTruthy();
  });

  it('shows that the session ended when the host refuses it', async () => {
    const relay = fakeRelay({ sessions: [] });
    await pump();
    await render(<ConversationView relay={relay.client} sessionId="gone" title="Old" machineName="Workstation" onBack={() => undefined} />);
    await pump();
    expect(screen.getByText('This session ended')).toBeTruthy();
    expect(screen.getByText('The server refused this session: no such session.')).toBeTruthy();
    expect(screen.queryByTestId('ended-log')).toBeNull();
    expect(screen.queryByLabelText('Message to the agent')).toBeNull();
  });
});

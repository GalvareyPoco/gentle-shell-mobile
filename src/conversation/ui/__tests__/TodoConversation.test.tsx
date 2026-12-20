import { act, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MemoryStorage } from '../../../machines/store';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { TODO_BAND } from '../../../controls/TodoIsland';
import { applyAppearance, DEFAULT_APPEARANCE, setStyle } from '../../../theme/appearance';
import { ConversationView } from '../ConversationView';
import { LINE_ROOM } from '../TodoViews';
import { setBrief } from '../todoBriefs';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };
const tasks = [
  { title: 'Read the code', status: 'done' },
  { title: 'Write the tests', status: 'in_progress' },
  { title: 'Fix the bug', status: 'pending' },
];
const history = [
  { role: 'user', content: [{ type: 'text', text: 'plan it' }] },
  { role: 'assistant', content: [{ type: 'toolCall', id: 't1', name: 'todo', arguments: { action: 'set' } }], stopReason: 'toolUse' },
  { role: 'toolResult', toolCallId: 't1', toolName: 'todo', content: [{ type: 'text', text: 'ok' }], isError: false, details: { gentleTodo: { tasks } } },
];

async function open() {
  const relay = fakeRelay({ sessions: [SESSION] });
  relay.host.conversation('s-1').messages.push(...history);
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" tabKey="m1:s-1" onBack={() => undefined} />);
  await pump();
}

const style = (todoStyle: Parameters<typeof setStyle>[1]['todoStyle']) => act(() => setStyle(new MemoryStorage(), { todoStyle }));
const band = () => StyleSheet.flatten(screen.getByTestId('todo-band').props.style).height;

describe('the plan where the chosen look puts it', () => {
  it('island by default; line keeps its own room at the top; corner floats; panel is the island', async () => {
    await open();
    expect(screen.getByTestId('todo-layer')).toBeTruthy();
    expect(band()).toBe(TODO_BAND);
    await style('line');
    expect(screen.queryByTestId('todo-layer')).toBeNull();
    expect(screen.getByTestId('todo-line')).toBeTruthy();
    expect(band()).toBe(LINE_ROOM);
    await style('corner');
    expect(screen.getByTestId('todo-corner')).toBeTruthy();
    expect(screen.queryByTestId('todo-band')).toBeNull();
    await style('panel');
    expect(screen.getByTestId('todo-layer')).toBeTruthy();
  });

  it('chip sits in the composer beside the model and effort; card and board sit above the composer; drawer’s ring by the status icons', async () => {
    await open();
    await style('chip');
    expect(within(screen.getByTestId('composer-card')).getByTestId('todo-chip')).toBeTruthy();
    await style('card');
    expect(screen.getByTestId('todo-card')).toBeTruthy();
    expect(within(screen.getByTestId('composer-card')).queryByTestId('todo-chip')).toBeNull();
    await style('board');
    expect(screen.getByTestId('todo-board')).toBeTruthy();
    await style('drawer');
    expect(within(screen.getByTestId('activity-row')).getByTestId('todo-ring')).toBeTruthy();
  });

  it('tells its tab the plan’s progress', async () => {
    const seen: unknown[] = [];
    await open();
    // The brief is the store's; reading it back through a fresh report keeps the test on the public surface.
    setBrief('probe', null);
    const { useBriefs } = jest.requireActual('../todoBriefs') as typeof import('../todoBriefs');
    function Probe() {
      seen.push(useBriefs().get('m1:s-1'));
      return null;
    }
    await render(<Probe />);
    expect(seen.at(-1)).toEqual({ done: 1, total: 3, blocked: 0 });
  });
});

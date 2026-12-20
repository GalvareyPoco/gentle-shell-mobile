import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MemoryStorage } from '../../../machines/store';
import { TabStrip } from '../../../shell/TabStrip';
import { applyAppearance, DEFAULT_APPEARANCE, setStyle, type TodoStyle } from '../../../theme/appearance';
import { planChanges, type TodoTask } from '../../plan';
import type { Item, ToolItem } from '../../types';
import { TodoAbove, TodoChip, TodoDrawer, TodoNotices, TodoOver, TodoRing } from '../TodoViews';
import { setBrief } from '../todoBriefs';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

const task = (title: string, status: string, note = ''): TodoTask => ({ title, status, note });
const plan = (tasks: TodoTask[], key = 'todo-1'): ToolItem => ({ kind: 'tool', key, callId: key, name: 'todo', args: {}, status: 'done', output: '', images: [], details: { gentleTodo: { tasks } }, durationMs: null });
const read = (path: string, status: ToolItem['status'] = 'done'): ToolItem => ({ kind: 'tool', key: `r-${path}`, callId: path, name: 'read', args: { path }, status, output: '', images: [], details: null, durationMs: null });

const FIVE = [task('Read the code', 'done'), task('Write the tests', 'in_progress'), task('Fix the bug', 'pending'), task('Ship it', 'pending'), task('Tell the team', 'pending')];
const items: Item[] = [plan(FIVE), read('a.ts', 'running')];

describe('planChanges (todo_view.rs changes)', () => {
  it('names the tasks that became done; the first list is the plan and says nothing', () => {
    const after = [task('Read the code', 'done'), task('Write the tests', 'done'), task('New step', 'done'), task('Wait', 'blocked')];
    expect(planChanges([], after)).toEqual([]);
    expect(planChanges(FIVE, after)).toEqual([{ kind: 'done', title: 'Write the tests' }, { kind: 'done', title: 'New step' }, { kind: 'blocked', title: 'Wait' }]);
    expect(planChanges(after, after)).toEqual([]);
  });
});

describe('Chip: beside the model and effort; the list opens above it', () => {
  it('names the count and the task in hand; a tap opens the list', async () => {
    const toggles: number[] = [];
    await render(<TodoChip items={items} open={false} onToggle={() => toggles.push(1)} />);
    expect(screen.getByText('1/5 · Write the tests')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Show tasks' }));
    expect(toggles).toEqual([1]);
  });

  it('open, the list shows above the composer', async () => {
    await render(<TodoAbove look="chip" items={items} open onToggle={() => undefined} />);
    const list = screen.getByTestId('todo-chip-list');
    expect(within(list).getByLabelText('Fix the bug, pending')).toBeTruthy();
  });
});

describe('Line: a progress line along the top with the task in hand; unfolds below', () => {
  it('one segment per task in its status color; a tap unfolds the list', async () => {
    const view = await render(<TodoOver look="line" items={items} open={false} onToggle={() => undefined} />);
    const row = screen.getByRole('button', { name: 'Show tasks' });
    expect(row.props.accessibilityState).toMatchObject({ expanded: false });
    expect(within(screen.getByTestId('todo-line')).getByText('Write the tests')).toBeTruthy();
    expect(screen.getAllByTestId('todo-segment')).toHaveLength(5);
    expect(screen.queryByLabelText('Fix the bug, pending')).toBeNull();
    await view.rerender(<TodoOver look="line" items={items} open onToggle={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Hide tasks' }).props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByLabelText('Fix the bug, pending')).toBeTruthy();
  });
});

describe('Card: at the end of the conversation, above the composer', () => {
  it('folded, three rows around the task in hand and "+2 more"; open, all and "Show less"', async () => {
    const toggles: number[] = [];
    const view = await render(<TodoAbove look="card" items={items} open={false} onToggle={() => toggles.push(1)} />);
    const card = screen.getByTestId('todo-card');
    expect(within(card).getByText('Todos')).toBeTruthy();
    expect(within(card).getByText('1/5')).toBeTruthy();
    expect(within(card).getAllByLabelText(/, (done|in progress|pending)$/)).toHaveLength(3);
    await fireEvent.press(within(card).getByRole('button', { name: '+2 more' }));
    expect(toggles).toEqual([1]);
    await view.rerender(<TodoAbove look="card" items={items} open onToggle={() => undefined} />);
    expect(within(screen.getByTestId('todo-card')).getAllByLabelText(/, (done|in progress|pending)$/)).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Show less' })).toBeTruthy();
  });
});

describe('Corner: a small widget in the chosen corner', () => {
  it('sits in the corner chosen, with its progress, the task in hand and the next one; a tap unfolds it', async () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, todoStyle: 'corner', todoCorner: 'top-left' });
    await render(<TodoOver look="corner" items={items} open={false} onToggle={() => undefined} />);
    const widget = screen.getByTestId('todo-corner');
    expect(StyleSheet.flatten(widget.props.style)).toMatchObject({ top: 16, left: 16 });
    expect(within(widget).getByText('Write the tests')).toBeTruthy();
    expect(within(widget).getByText('Next: Fix the bug')).toBeTruthy();
    expect(within(widget).getByRole('button', { name: 'Show tasks' })).toBeTruthy();
  });
});

describe('Drawer: a ring over the composer; the list rises from behind it', () => {
  it('the ring shows the count and opens the drawer; the drawer closes from its own button', async () => {
    const toggles: number[] = [];
    await render(<TodoRing items={items} open={false} onToggle={() => toggles.push(1)} />);
    expect(screen.getByText('1/5')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Show tasks' }));
    await render(<TodoDrawer items={items} open onToggle={() => toggles.push(2)} />);
    expect(screen.getByTestId('todo-drawer')).toBeTruthy();
    expect(screen.getByLabelText('Tell the team, pending')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide tasks' }));
    expect(toggles).toEqual([1, 2]);
  });
});

describe('Board: above the composer, scrolling on a phone', () => {
  it('a header naming the task in hand, then To-dos and Activity (the run’s steps); the header folds it', async () => {
    const toggles: number[] = [];
    await render(<TodoAbove look="board" items={items} open onToggle={() => toggles.push(1)} />);
    const board = screen.getByTestId('todo-board');
    expect(within(board).getByText('Activity')).toBeTruthy();
    expect(within(board).getByLabelText('Fix the bug, pending')).toBeTruthy();
    expect(within(board).getByText('a.ts')).toBeTruthy();
    await fireEvent.press(within(board).getByRole('button', { name: 'Fold the board' }));
    expect(toggles).toEqual([1]);
  });
});

describe('Panel and Island', () => {
  it.each(['island', 'panel'] as TodoStyle[])('%s: drawn by the island, nothing here', async (look) => {
    await render(<TodoAbove look={look} items={items} open onToggle={() => undefined} />);
    expect(screen.toJSON()).toBeNull();
  });
});

describe('Task notices', () => {
  it('with notices on, a task that became done shows a short banner; the first list and notices off show none', async () => {
    const view = await render(<TodoNotices items={[plan(FIVE)]} />);
    expect(screen.queryByTestId('task-notice')).toBeNull();
    await act(() => setStyle(new MemoryStorage(), { todoToasts: true }));
    const done = FIVE.map((x) => (x.title === 'Write the tests' ? { ...x, status: 'done' } : x));
    await view.rerender(<TodoNotices items={[plan(FIVE), plan(done, 'todo-2')]} />);
    const banner = screen.getByTestId('task-notice');
    expect(within(banner).getByText('Task done · 2/5')).toBeTruthy();
    expect(within(banner).getByText('Write the tests')).toBeTruthy();
    // Announced as an alert (a live region on Android); it is pressable, so its content is a button, and a press dismisses it.
    expect(banner.props).toMatchObject({ accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' });
    const dismiss = within(banner).getByRole('button');
    expect(dismiss.props.accessibilityHint).toBe('Hide this notice');
    expect(within(dismiss).getByText('Write the tests')).toBeTruthy();
    await fireEvent.press(dismiss);
    expect(screen.queryByTestId('task-notice')).toBeNull();
    await act(() => setStyle(new MemoryStorage(), { todoToasts: false }));
    const more = done.map((x) => (x.title === 'Fix the bug' ? { ...x, status: 'done' } : x));
    await view.rerender(<TodoNotices items={[plan(FIVE), plan(done, 'todo-2'), plan(more, 'todo-3')]} />);
    expect(screen.queryByText('Fix the bug')).toBeNull();
  });
});

describe('Progress on tab', () => {
  it('on, a tab whose session has a plan shows its ring with the count; off, none', async () => {
    const tabs = [{ key: 'm1:s1', title: 'Repo', mark: 'idle' as const }];
    setBrief('m1:s1', { done: 1, total: 5, blocked: 0 });
    const strip = () => <TabStrip tabs={tabs} active="m1:s1" onShow={() => undefined} onClose={() => undefined} onMenu={() => undefined} onNew={() => undefined} />;
    const view = await render(strip());
    expect(screen.queryByLabelText('Todos 1/5')).toBeNull();
    await act(() => setStyle(new MemoryStorage(), { todoTabProgress: true }));
    await view.rerender(strip());
    expect(screen.getByLabelText('Todos 1/5')).toBeTruthy();
    setBrief('m1:s1', null);
  });
});

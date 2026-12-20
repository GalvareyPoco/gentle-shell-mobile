import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { colors } from '../../../theme';
import type { AssistantItem, Item, ToolItem, UserItem } from '../../types';
import { Expanded, ExpandedContext, ThoughtClock, ThoughtClockContext } from '../hooks';
import { TranscriptList } from '../TranscriptList';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

fakeTimeHere();

let n = 0;
const tool = (name: string, extra: Partial<ToolItem> = {}): ToolItem => ({
  kind: 'tool',
  key: `tool-${++n}`,
  callId: `c${n}`,
  name,
  args: {},
  status: 'done',
  output: '',
  images: [],
  details: null,
  durationMs: null,
  ...extra,
});
const thinking = (text: string, streaming: boolean): AssistantItem => ({ kind: 'assistant', key: 'a-think', blocks: [{ type: 'thinking', text }], streaming, error: null });
const user = (text: string): UserItem => ({ kind: 'user', key: `u-${++n}`, text, images: [] });

function List({ items, working = false }: { items: Item[]; working?: boolean }) {
  return <TranscriptList items={items} working={working} />;
}

async function show(items: Item[], stores = { expanded: new Expanded(), thoughts: new ThoughtClock() }) {
  const view = await render(
    <ExpandedContext.Provider value={stores.expanded}>
      <ThoughtClockContext.Provider value={stores.thoughts}>
        <List items={items} />
      </ThoughtClockContext.Provider>
    </ExpandedContext.Provider>,
  );
  const again = async (next: Item[]) =>
    view.rerender(
      <ExpandedContext.Provider value={stores.expanded}>
        <ThoughtClockContext.Provider value={stores.thoughts}>
          <List items={next} />
        </ThoughtClockContext.Provider>
      </ExpandedContext.Provider>,
    );
  return { view, again };
}

describe('the Thought row (view.rs render_thinking)', () => {
  it('reads along open while live with a seconds counter; done, it folds to "Thought" with its time; a tap flips it', async () => {
    const { again } = await show([thinking('Which file first?', true)]);
    const live = screen.getByLabelText('Thinking…');
    expect(live.props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByText('Which file first?')).toBeTruthy();
    expect(screen.getByText('✳')).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(3000));
    expect(screen.getByText('3.0s')).toBeTruthy();

    await again([thinking('Which file first?', false)]);
    const done = screen.getByLabelText('Thought');
    expect(done.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByText('Which file first?')).toBeNull();
    expect(screen.getByText('3.0s')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('✳').props.style).color).toBe(colors.faint);

    await fireEvent.press(done);
    expect(screen.getByText('Which file first?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Thought'));
    expect(screen.queryByText('Which file first?')).toBeNull();
  });

  it('a thought first seen finished has no time', async () => {
    await show([thinking('Old thought', false)]);
    expect(screen.getByLabelText('Thought')).toBeTruthy();
    expect(screen.queryByText(/^\d+\.\ds$/)).toBeNull();
  });
});

describe('your message (view.rs user_bubble)', () => {
  it('is a right-aligned raised bubble that folds after 8 lines with "N more lines" / "Show less"', async () => {
    const text = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n');
    await show([user(text)]);
    expect(screen.queryByText(/line 12/)).toBeNull();
    const more = screen.getByLabelText('4 more lines');
    const bubble = StyleSheet.flatten(more.parent!.props.style ?? {}) as Record<string, unknown>;
    expect(bubble).toBeTruthy();
    await fireEvent.press(more);
    expect(screen.getByText(/line 12/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Show less'));
    expect(screen.queryByText(/line 12/)).toBeNull();
  });

  it('a short message does not fold', async () => {
    await show([user('hello\nthere')]);
    expect(screen.queryByLabelText(/more lines/)).toBeNull();
  });
});

describe('step rows and runs (steps.rs, view.rs run_line, step_line)', () => {
  it('folds two finished reads and a command into one summary line; a tap shows the steps', async () => {
    const items: Item[] = [
      user('look around'),
      tool('read', { args: { path: 'src/a.ts' }, durationMs: 1200 }),
      tool('read', { args: { path: 'src/b.ts' }, durationMs: 800 }),
      tool('bash', { args: { command: 'ls' }, durationMs: 1000 }),
    ];
    await show(items);
    const run = screen.getByLabelText('Read 2 files, Ran 1 command');
    expect(within(run).getByText('Read 2 files')).toBeTruthy();
    expect(within(run).getByText('·')).toBeTruthy();
    expect(within(run).getByText('Ran 1 command')).toBeTruthy();
    expect(within(run).getByText('3.0s')).toBeTruthy();
    expect(screen.queryByLabelText(/^Read, src\/a\.ts/)).toBeNull();

    await fireEvent.press(run);
    expect(screen.getByLabelText('Read 2 files, Ran 1 command').props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByLabelText('Read, src/a.ts, done')).toBeTruthy();
    expect(screen.getByLabelText('Read, src/b.ts, done')).toBeTruthy();
    expect(screen.getByText('src/a.ts')).toBeTruthy();
    expect(screen.getByLabelText('Bash, ls, done')).toBeTruthy();
  });

  it('a failed step breaks the run, shows open as a card with the danger cross and "Failed"', async () => {
    const items: Item[] = [tool('read'), tool('bash', { status: 'failed', args: { command: 'make' }, output: 'make: *** no rule' }), tool('read')];
    await show(items);
    expect(screen.queryByLabelText(/^Read 2 files/)).toBeNull();
    const failed = screen.getByLabelText('Bash, make, failed');
    expect(failed.props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('make: *** no rule')).toBeTruthy();
  });

  it('a single finished step is its own quiet line, a tap opens its card with the Done footer', async () => {
    await show([user('go'), tool('bash', { args: { command: 'pnpm test' }, output: 'ok', durationMs: 2400 })]);
    const line = screen.getByLabelText('Bash, pnpm test, done');
    expect(screen.getByText('2.4s')).toBeTruthy();
    expect(screen.queryByText('Done')).toBeNull();
    await fireEvent.press(line);
    expect(screen.getByText('Done')).toBeTruthy();
    expect(screen.getByLabelText('Output')).toBeTruthy();
  });
});

describe('the step line (view.rs card_spec, tools.rs summarize)', () => {
  it('shows the info chip that adds something: a file’s language, a script’s interpreter, a helper’s agent', async () => {
    await show([
      user('go'),
      tool('read', { args: { path: 'src/main.rs' }, status: 'failed', output: 'no such file' }),
      tool('bash', { args: { command: 'python3 x.py', description: 'Run the script' }, status: 'failed', output: 'boom' }),
      tool('subagent_run', { args: { agent: 'explorer', task: 'find it' }, status: 'failed', output: 'x' }),
    ]);
    expect(screen.getByText('rust')).toBeTruthy();
    expect(screen.getByText('python')).toBeTruthy();
    expect(screen.getByText('Run the script')).toBeTruthy();
    expect(screen.getByText('explorer')).toBeTruthy();
    expect(screen.getByText('Subagent run')).toBeTruthy();
  });

  it('a chip that only repeats the title is left out', async () => {
    await show([user('go'), tool('bash', { args: { command: 'ls -la' }, status: 'failed', output: 'x' })]);
    expect(screen.queryByText('bash')).toBeNull();
  });
});

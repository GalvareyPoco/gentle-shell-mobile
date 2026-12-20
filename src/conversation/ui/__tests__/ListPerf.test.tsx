import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { AssistantItem, Item, ToolItem, UserItem } from '../../types';
import { Expanded, ExpandedContext, ThoughtClock, ThoughtClockContext } from '../hooks';
import { TranscriptList } from '../TranscriptList';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../../theme/appearance';
import { colors } from '../../../theme/colors';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const mockCounts = { parse: 0, highlight: 0, user: 0, step: 0 };
jest.mock('../../../markdown/parse', () => {
  const actual = jest.requireActual('../../../markdown/parse');
  return {
    ...actual,
    incrementalParser: () => {
      const parse = actual.incrementalParser();
      return (text: string) => {
        mockCounts.parse++;
        return parse(text);
      };
    },
  };
});
jest.mock('../../../markdown/highlight', () => {
  const actual = jest.requireActual('../../../markdown/highlight');
  return {
    ...actual,
    highlight: (code: string, lang: string) => {
      mockCounts.highlight++;
      return actual.highlight(code, lang);
    },
  };
});
jest.mock('../UserBubble', () => {
  const actual = jest.requireActual('../UserBubble');
  return {
    ...actual,
    UserBubble: (props: never) => {
      mockCounts.user++;
      return actual.UserBubble(props);
    },
  };
});
jest.mock('../StepRow', () => {
  const actual = jest.requireActual('../StepRow');
  return {
    ...actual,
    StepRow: (props: never) => {
      mockCounts.step++;
      return actual.StepRow(props);
    },
  };
});

const ANSWER = (i: number) =>
  [
    `## Step ${i}: what changed`,
    '',
    'The form now validates the **email** before the amount, and the error reads in place. '.repeat(4),
    '',
    '| Field | Rule | Message |',
    '| --- | --- | --- |',
    '| email | has @ | Enter a valid email |',
    '| amount | > 0 | Enter an amount |',
    '',
    '```ts',
    ...Array.from({ length: 30 }, (_, l) => `export const rule${l} = (value: string): boolean => value.trim().length > ${l}; // line ${l}`),
    '```',
    '',
    '- one\n- two\n- three',
  ].join('\n');

/** A long session: 40 turns of a prompt, a thought, 6 steps (a folded run), an answer. */
function session(): Item[] {
  const items: Item[] = [];
  for (let t = 0; t < 44; t++) {
    items.push({ kind: 'user', key: `user-m${t}`, text: `Turn ${t}: fix the next field`, images: [] } satisfies UserItem);
    items.push({ kind: 'assistant', key: `assistant-m${t}a`, blocks: [{ type: 'thinking', text: 'Look first. '.repeat(20) }], streaming: false, error: null } satisfies AssistantItem);
    for (let s = 0; s < 6; s++) {
      items.push({ kind: 'tool', key: `tool-c${t}-${s}`, callId: `c${t}-${s}`, name: s % 2 ? 'grep' : 'read', args: { path: `src/f${s}.ts` }, status: 'done', output: 'x\n'.repeat(20), images: [], details: null, durationMs: 120 } satisfies ToolItem);
    }
    items.push({ kind: 'assistant', key: `assistant-m${t}b`, blocks: [{ type: 'text', text: ANSWER(t) }], streaming: false, error: null } satisfies AssistantItem);
    if (t % 10 === 9) items.push({ kind: 'notice', key: `notice-${t}`, tone: 'warn', text: 'Retrying…' } as Item);
  }
  // A few single steps between turns, not in runs, so step rows render on their own.
  items.push({ kind: 'tool', key: 'tool-last', callId: 'last', name: 'bash', args: { command: 'pnpm test' }, status: 'failed', output: 'FAIL', images: [], details: null, durationMs: 900 });
  return items;
}

const reset = () => Object.assign(mockCounts, { parse: 0, highlight: 0, user: 0, step: 0 });

it('measures first mount, a streamed delta, a thought toggled and a scroll on a 400-item session', async () => {
  const items = session();
  expect(items.length).toBeGreaterThanOrEqual(400);
  const expanded = new Expanded();
  const thoughts = new ThoughtClock();
  const tree = (list: Item[]) => (
    <ExpandedContext.Provider value={expanded}>
      <ThoughtClockContext.Provider value={thoughts}>
        <TranscriptList items={list} working={false} />
      </ThoughtClockContext.Provider>
    </ExpandedContext.Provider>
  );
  reset();
  const started = Date.now();
  const view = await render(tree(items));
  const mount = { ...mockCounts, ms: Date.now() - started };
  // Past the 300 ms entrance window: rows render once more as they stop animating; measure after
  // it.
  const now = Date.now() + 1000;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  await view.rerender(tree(items));

  // A streamed delta: the live answer at the end grows; every other item stays `===`.
  const live: AssistantItem = { kind: 'assistant', key: 'assistant-live', blocks: [{ type: 'text', text: 'Work' }], streaming: true, error: null };
  await view.rerender(tree([...items, live]));
  reset();
  await view.rerender(tree([...items, { ...live, blocks: [{ type: 'text', text: 'Working on' }] }]));
  const streamed = { ...mockCounts };

  reset();
  await fireEvent.press(screen.getAllByLabelText('Thought')[0]);
  const toggled = { ...mockCounts };

  reset();
  await act(async () => {
    fireEvent.scroll(screen.getByTestId('transcript'), { nativeEvent: { contentOffset: { x: 0, y: 2000 }, contentSize: { width: 400, height: 40000 }, layoutMeasurement: { width: 400, height: 800 } } });
  });
  const scrolled = { ...mockCounts };

  // A new theme with the list open redraws each mounted row once, parses and highlights nothing
  // again, and keeps every row (no remount).
  const rows = screen.getAllByTestId(/.*/).length;
  reset();
  await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Studio Light' }));
  const themed = { ...mockCounts };
  expect(colors.bg).toBe('#F7F6F3');
  reset();
  await view.rerender(tree([...items, { ...live, blocks: [{ type: 'text', text: 'Working on it' }] }]));
  const afterTheme = { ...mockCounts };
  await act(async () => applyAppearance(DEFAULT_APPEARANCE));

  console.log('PERF', JSON.stringify({ items: items.length, mount, streamed, toggled, scrolled, themed, afterTheme }));
  expect(themed.user + themed.step).toBeGreaterThan(0);
  expect(themed.user + themed.step).toBeLessThanOrEqual(mount.user + mount.step);
  expect(themed.parse + themed.highlight).toBe(0);
  expect(afterTheme.user + afterTheme.step + afterTheme.parse + afterTheme.highlight).toBe(0);
  expect(screen.getAllByTestId(/.*/).length).toBe(rows);
  // A delta or a toggle renders no unchanged row again and parses or highlights nothing again.
  expect(streamed.user + streamed.step).toBe(0);
  expect(streamed.parse + streamed.highlight).toBe(0);
  expect(toggled.user + toggled.step).toBe(0);
  expect(toggled.parse + toggled.highlight).toBe(0);
  expect(scrolled.user + scrolled.step + scrolled.parse).toBe(0);
  clock.mockRestore();
});

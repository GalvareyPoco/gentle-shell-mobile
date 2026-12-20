import { act, render, screen } from '@testing-library/react-native';

import { MemoryStorage } from '../../../machines/store';
import { applyAppearance, DEFAULT_APPEARANCE, setStyle } from '../../../theme/appearance';
import { stepRun } from '../../steps';
import type { AssistantItem, Item, ToolItem } from '../../types';
import { Expanded, ExpandedContext, ThoughtClock, ThoughtClockContext } from '../hooks';
import { TranscriptList } from '../TranscriptList';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

let n = 0;
const read = (path: string): ToolItem => ({ kind: 'tool', key: `t-${++n}`, callId: `c${n}`, name: 'read', args: { path }, status: 'done', output: '', images: [], details: null, durationMs: null });
const thought = (text: string, streaming = false): AssistantItem => ({ kind: 'assistant', key: `a-${++n}`, blocks: [{ type: 'thinking', text }], streaming, error: null });

const stores = { expanded: new Expanded(), thoughts: new ThoughtClock() };
const show = (items: Item[]) =>
  render(
    <ExpandedContext.Provider value={stores.expanded}>
      <ThoughtClockContext.Provider value={stores.thoughts}>
        <TranscriptList items={items} />
      </ThoughtClockContext.Provider>
    </ExpandedContext.Provider>,
  );

describe('hiding thinking (thinking_view.rs)', () => {
  it('a message that only thought shows nothing, so the reads around it fold into one run', () => {
    const items = [read('a.ts'), thought('Which next?'), read('b.ts')];
    expect(stepRun(items, 0)).toBeNull();
    expect(stepRun(items, 0, false)).toEqual({ start: 0, end: 3 });
  });

  it('applies at once: the thought goes, the run folds; shown again, it comes back', async () => {
    const storage = new MemoryStorage();
    const items = [read('a.ts'), thought('Which file next?'), read('b.ts')];
    await show(items);
    expect(screen.getByLabelText('Thought')).toBeTruthy();
    await act(() => setStyle(storage, { hideThinking: true }));
    expect(screen.queryByLabelText('Thought')).toBeNull();
    expect(screen.getByText('Read 2 files')).toBeTruthy();
    await act(() => setStyle(storage, { hideThinking: false }));
    expect(screen.getByLabelText('Thought')).toBeTruthy();
  });

  it('while it thinks with thinking hidden, "Working…" stands in', async () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, hideThinking: true });
    await show([thought('Hmm, let me see', true)]);
    expect(screen.queryByLabelText('Thinking…')).toBeNull();
    expect(screen.queryByText('Hmm, let me see')).toBeNull();
    expect(screen.getByText('Working…')).toBeTruthy();
  });
});

import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, FlatList, Platform } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { resetLanguageForTest, setLanguageForTest } from '../../../i18n/store';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../../theme/appearance';
import type { AssistantItem, Block, Item, ToolItem, UserItem } from '../../types';
import { Expanded, ExpandedContext, ThoughtClock, ThoughtClockContext } from '../hooks';
import { TranscriptList } from '../TranscriptList';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));
const reducedMotion = Reanimated.useReducedMotion as jest.Mock;

const mockDrawn = { user: 0, step: 0, run: 0 };
jest.mock('../UserBubble', () => {
  const actual = jest.requireActual('../UserBubble');
  return {
    ...actual,
    UserBubble: (props: never) => {
      mockDrawn.user++;
      return actual.UserBubble(props);
    },
  };
});
jest.mock('../StepRow', () => {
  const actual = jest.requireActual('../StepRow');
  return {
    ...actual,
    StepRow: (props: never) => {
      mockDrawn.step++;
      return actual.StepRow(props);
    },
  };
});
jest.mock('../RunLine', () => {
  const actual = jest.requireActual('../RunLine');
  return {
    ...actual,
    RunLine: (props: never) => {
      mockDrawn.run++;
      return actual.RunLine(props);
    },
  };
});

fakeTimeHere();
afterEach(async () => {
  reducedMotion.mockReturnValue(false);
  await act(async () => {
    applyAppearance(DEFAULT_APPEARANCE);
    resetLanguageForTest();
  });
});

const user = (key: string): UserItem => ({ kind: 'user', key, text: `ask ${key}`, images: [] });
const read = (id: string, path: string, status: ToolItem['status'] = 'done', extra: Partial<ToolItem> = {}): ToolItem => ({ kind: 'tool', key: `tool-${id}`, callId: id, name: 'read', args: { path }, status, output: '', images: [], details: null, durationMs: 100, ...extra });
const says = (key: string, blocks: Block[], streaming = false): AssistantItem => ({ kind: 'assistant', key, blocks, streaming, error: null });
const CALL: Block = { type: 'toolCall', callId: 'x', name: 'read' };
const text = (value: string): Block => ({ type: 'text', text: value });
const thinking = (value: string): Block => ({ type: 'thinking', text: value });

async function show(first: Item[], running = true) {
  const stores = { expanded: new Expanded(), thoughts: new ThoughtClock() };
  const tree = (items: Item[], working: boolean) => (
    <ExpandedContext.Provider value={stores.expanded}>
      <ThoughtClockContext.Provider value={stores.thoughts}>
        <TranscriptList items={items} working={working} />
      </ThoughtClockContext.Provider>
    </ExpandedContext.Provider>
  );
  const view = await render(tree(first, running));
  return async (items: Item[], working = true) => view.rerender(tree(items, working));
}
const line = (name: string) => screen.getByRole('button', { name });
const expanded = (name: string) => line(name).props.accessibilityState.expanded;

describe('the live line of a turn at work (view.rs run_line, sync_relay)', () => {
  it('is one line whose title moves on, and the summary once the turn ends', async () => {
    const next = await show([user('u'), says('a', [], true)]);
    expect(line('Working…')).toBeTruthy();
    const first = [user('u'), says('a', [CALL])];
    await next([...first, read('1', 'src/view.rs', 'running')]);
    expect(line('Reading view.rs')).toBeTruthy();
    expect(screen.queryByLabelText('Read, src/view.rs, running')).toBeNull();
    expect(screen.queryByLabelText('Working…')).toBeNull();
    const more = [...first, read('1', 'src/view.rs'), says('b', [text('Now the tests. They cover it.'), CALL])];
    await next([...more, read('2', 'src/tests.rs', 'running')]);
    expect(line('Now the tests')).toBeTruthy();
    expect(screen.queryByText('Now the tests. They cover it.')).toBeNull();
    await next([...more, read('2', 'src/tests.rs'), says('c', [text('Fixed.')])], false);
    expect(line('Read 2 files')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Now the tests' })).toBeNull();
  });

  it('follows a language chosen meanwhile, live and finished', async () => {
    const next = await show([read('1', 'a.rs'), read('2', 'src/view.rs', 'running')]);
    await act(async () => setLanguageForTest('es'));
    expect(line('Leyendo view.rs')).toBeTruthy();
    await next([read('1', 'a.rs'), read('2', 'src/view.rs')], false);
    expect(line('Leyó 2 archivos')).toBeTruthy();
    await act(async () => setLanguageForTest('en'));
    expect(line('Read 2 files')).toBeTruthy();
  });

  it('older pages arriving while the turn works stay summed up: only the last run is live', async () => {
    const now = [user('u'), read('3', 'src/view.rs', 'running')];
    const next = await show(now);
    await next([read('1', 'a.rs'), read('2', 'b.rs'), ...now]);
    expect(line('Read 2 files')).toBeTruthy();
    expect(line('Reading view.rs')).toBeTruthy();
  });

  it('a failed step, a picture and an error stay in view while the work goes on in a line after them', async () => {
    const shot = read('2', 'b.png', 'done', { images: [{ mimeType: 'image/png', data: 'AA==' }] });
    const broken = { ...says('e', [text('Trying'), CALL]), error: 'overloaded' };
    await show([read('1', 'a.rs', 'failed'), shot, broken, read('3', 'c.rs', 'running')]);
    expect(screen.getByLabelText('Read, a.rs, failed')).toBeTruthy();
    expect(screen.getByLabelText('Read, b.png, done')).toBeTruthy();
    expect(screen.getByText('overloaded')).toBeTruthy();
    expect(line('Reading c.rs')).toBeTruthy();
  });

  it('with thoughts hidden, a thought gives no title and opening the group does not show it', async () => {
    await show([read('1', 'a.rs'), says('t', [thinking('**Checking the scroll**'), CALL]), read('2', 'b.rs', 'running')]);
    expect(line('Checking the scroll')).toBeTruthy();
    await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, hideThinking: true }));
    await fireEvent.press(line('Reading b.rs'));
    expect(screen.queryByLabelText('Thought')).toBeNull();
    expect(screen.getByLabelText('Read, b.rs, running')).toBeTruthy();
  });

  it('a thought that streamed inside the folded group still knows how long it took', async () => {
    const next = await show([user('u'), says('a', [thinking('Which one')], true)]);
    await act(async () => jest.advanceTimersByTime(3000));
    await next([user('u'), says('a', [thinking('Which one'), text('This one.')])], false);
    expect(within(screen.getByLabelText('Thought')).getByText('3.0s')).toBeTruthy();
  });
});

describe('a group the person opened', () => {
  it('stays open while steps arrive, when the turn ends, and when the conversation is loaded again', async () => {
    const next = await show([says('assistant-1', [], true)]);
    await fireEvent.press(line('Working…'));
    expect(expanded('Working…')).toBe(true);
    await next([says('assistant-1', [CALL]), read('1', 'a.rs', 'running')]);
    expect(expanded('Reading a.rs')).toBe(true);
    expect(screen.getByLabelText('Read, a.rs, running')).toBeTruthy();
    await fireEvent.press(line('Reading a.rs'));
    expect(screen.queryByLabelText('Read, a.rs, running')).toBeNull();
    await fireEvent.press(line('Reading a.rs'));
    await next([says('assistant-1', [CALL]), read('1', 'a.rs'), read('2', 'b.rs', 'running')]);
    expect(screen.getByLabelText('Read, b.rs, running')).toBeTruthy();
    await next([says('assistant-m7', [CALL]), read('1', 'a.rs'), read('2', 'b.rs')], false);
    expect(expanded('Read 2 files')).toBe(true);
    await fireEvent.press(line('Read 2 files'));
    expect(expanded('Read 2 files')).toBe(false);
  });

  it('says once that the agent works: no second indicator inside the group', async () => {
    await show([read('1', 'a.rs'), says('b', [], true)]);
    await fireEvent.press(line('Reading a.rs'));
    expect(screen.getByLabelText('Read, a.rs, done')).toBeTruthy();
    expect(screen.queryByLabelText('Working…')).toBeNull();
  });
});

describe('a long conversation while a step streams', () => {
  it('draws no finished row again, and the live line only when its title changes', async () => {
    const past: Item[] = [];
    for (let i = 0; i < 6; i++) past.push(user(`u${i}`), read(`f${i}`, 'x.rs', 'failed'), user(`v${i}`), read(`a${i}`, 'a.rs'), read(`b${i}`, 'b.rs'));
    past.push(user('now'));
    const step = read('live', 'src/view.rs', 'running');
    const next = await show([...past, step]);
    await act(async () => jest.advanceTimersByTime(1000));
    await next([...past, { ...step, output: 'x' }]);
    await next([...past, { ...step, output: 'xx' }]);
    expect(mockDrawn.user + mockDrawn.step).toBeGreaterThan(0);
    Object.assign(mockDrawn, { user: 0, step: 0, run: 0 });
    for (let i = 3; i <= 22; i++) await next([...past, { ...step, output: 'x'.repeat(i) }]);
    const note = (value: string) => says('n', [text(value)], true);
    for (const value of ['N', 'Now', 'Now the', 'Now the tests']) await next([...past, read('live', 'src/view.rs'), note(value)]);
    expect(mockDrawn).toEqual({ user: 0, step: 0, run: 0 });
    await next([...past, read('live', 'src/view.rs'), note('Now the tests. ')]);
    expect(line('Now the tests')).toBeTruthy();
    expect(mockDrawn).toEqual({ user: 0, step: 0, run: 1 });
  });
});

describe('the reading position', () => {
  const at = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 800 } } });
  const list = () => screen.getByTestId('transcript');

  it('scrolled up, the group growing and closing into its summary scrolls nothing and keeps the list’s anchor', async () => {
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
    const start = [user('u'), says('a', [CALL])];
    const next = await show([...start, read('1', 'a.rs', 'running')]);
    await act(async () => fireEvent.scroll(list(), at(500)));
    const steps: [Item[], boolean, string][] = [
      [[...start, read('1', 'a.rs'), read('2', 'b.rs', 'running')], true, 'Reading b.rs'],
      [[...start, read('1', 'a.rs'), read('2', 'b.rs')], false, 'Read 2 files'],
    ];
    for (const [items, working, name] of steps) {
      await next(items, working);
      await act(async () => fireEvent(list(), 'contentSizeChange', 400, 3100));
      expect(line(name)).toBeTruthy();
      expect(list().props.maintainVisibleContentPosition).toMatchObject({ minIndexForVisible: 0 });
    }
    expect(scroll).not.toHaveBeenCalled();
    scroll.mockRestore();
  });
});

describe('how the title changes', () => {
  const change = async () => {
    const next = await show([read('1', 'a.rs', 'running')]);
    await next([read('1', 'a.rs'), read('2', 'b.rs', 'running')]);
  };
  const drawn = (value: string) => screen.queryByText(value, { includeHiddenElements: true });

  it('the old title leaves as the new one comes in, then it is gone', async () => {
    await change();
    expect(drawn('Reading b.rs')).toBeTruthy();
    expect(drawn('Reading a.rs')).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(300));
    expect(drawn('Reading a.rs')).toBeNull();
  });

  it('with reduced motion the new title is simply there', async () => {
    reducedMotion.mockReturnValue(true);
    await change();
    expect(drawn('Reading b.rs')).toBeTruthy();
    expect(drawn('Reading a.rs')).toBeNull();
  });

  it('is a polite live region while live, and no longer once finished', async () => {
    const next = await show([read('1', 'a.rs'), read('2', 'b.rs', 'running')]);
    expect(line('Reading b.rs').props.accessibilityLiveRegion).toBe('polite');
    await next([read('1', 'a.rs'), read('2', 'b.rs')], false);
    expect(line('Read 2 files').props.accessibilityLiveRegion).toBe('none');
  });

  it('on iOS, VoiceOver hears the title that settled, queued, not each one that flew by', async () => {
    const os = Platform.OS;
    Platform.OS = 'ios';
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
    try {
      const next = await show([read('1', 'a.rs', 'running')]);
      await next([read('1', 'a.rs'), read('2', 'b.rs', 'running')]);
      await next([read('1', 'a.rs'), read('2', 'b.rs'), read('3', 'c.rs', 'running')]);
      expect(said).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTime(1500));
      expect(said.mock.calls).toEqual([['Reading c.rs', { queue: true }]]);
    } finally {
      Platform.OS = os;
      said.mockRestore();
    }
  });
});

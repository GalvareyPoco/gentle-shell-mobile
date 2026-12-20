import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { FlatList, StyleSheet } from 'react-native';

import type { AssistantItem, Item, UserItem } from '../../types';
import { Expanded, ExpandedContext, ThoughtClock, ThoughtClockContext } from '../hooks';
import { TranscriptList } from '../TranscriptList';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let n = 0;
const user = (text: string): UserItem => ({ kind: 'user', key: `u-${++n}`, text, images: [] });
const reply = (text: string, streaming = false): AssistantItem => ({ kind: 'assistant', key: `a-${++n}`, blocks: [{ type: 'text', text }], streaming, error: null });

let scrolls: { offset: number; animated?: boolean | null }[] = [];
beforeEach(() => {
  scrolls = [];
  jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation((params) => void scrolls.push(params));
});
afterEach(() => jest.restoreAllMocks());

const stores = { expanded: new Expanded(), thoughts: new ThoughtClock() };
const tree = (items: Item[]) => (
  <ExpandedContext.Provider value={stores.expanded}>
    <ThoughtClockContext.Provider value={stores.thoughts}>
      <TranscriptList items={items} />
    </ThoughtClockContext.Provider>
  </ExpandedContext.Provider>
);

const at = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 800 } } });
const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height } } });

async function show(items: Item[]) {
  const view = await render(tree(items));
  const list = () => screen.getByTestId('transcript');
  const grow = async (next: Item[], height: number) => {
    await view.rerender(tree(next));
    await act(async () => fireEvent(list(), 'contentSizeChange', 400, height));
  };
  return { view, list, grow };
}

/** The scrolls that brought the list back to its end. */
const toEnd = () => scrolls.filter((s) => s.offset === 0);

describe('following the end (transcript_list.rs FollowMode::Tail)', () => {
  it('near the end, a new message, streamed text and a longer last row bring it back to the end, at once', async () => {
    const first = [user('hello'), reply('hi')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(20)));
    const streaming = reply('Let me', true);
    await grow([...first, user('more'), streaming], 1400);
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
    scrolls = [];
    await act(async () => fireEvent.scroll(list(), at(12)));
    await grow([...first, user('more'), { ...streaming, blocks: [{ type: 'text', text: 'Let me look at the folder and the files' }] }], 1600);
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
  });

  it('near the end, a layout change that is not an append (the question card closing after Allow, the keyboard) brings it back to the end', async () => {
    const { list } = await show([user('hello'), reply('hi')]);
    await act(async () => fireEvent.scroll(list(), at(25)));
    // The question card above the composer went away: the list got taller.
    await act(async () => fireEvent(list(), 'layout', layout(820)));
    expect(toEnd()).toHaveLength(1);
    scrolls = [];
    await act(async () => fireEvent.scroll(list(), at(15)));
    // The keyboard came up: the list got shorter.
    await act(async () => fireEvent(list(), 'layout', layout(420)));
    expect(toEnd()).toHaveLength(1);
  });

  it('already at the end, growth and layout changes call no scroll: the inverted list stays at offset 0 by itself', async () => {
    const first = [user('hello'), reply('hi')];
    const { list, grow } = await show(first);
    // At first, and after the reader comes back to exactly the end.
    await grow([...first, user('more')], 1400);
    await act(async () => fireEvent(list(), 'layout', layout(600)));
    await act(async () => fireEvent.scroll(list(), at(300)));
    await act(async () => fireEvent.scroll(list(), at(0)));
    await grow([...first, user('more'), reply('streamed', true)], 1600);
    await act(async () => fireEvent(list(), 'layout', layout(820)));
    expect(scrolls).toEqual([]);
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
  });

  it('two appends in quick succession (no scroll event between) pin once: after the first, the list is at its end', async () => {
    const first = [user('a'), reply('b')];
    const { list, view } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(20)));
    await view.rerender(tree([...first, user('c')]));
    await view.rerender(tree([...first, user('c'), user('d')]));
    await act(async () => fireEvent(list(), 'contentSizeChange', 400, 1500));
    await act(async () => fireEvent(list(), 'contentSizeChange', 400, 1700));
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
  });

  it('follows within 48 px of the end and not beyond (transcript_list.rs `at_bottom`)', async () => {
    const first = [user('hello'), reply('hi')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(48)));
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    await grow([...first, user('one')], 1500);
    expect(toEnd()).toHaveLength(1);
    scrolls = [];
    await act(async () => fireEvent.scroll(list(), at(49)));
    expect(screen.getByLabelText('Jump to latest')).toBeTruthy();
    await grow([...first, user('one'), user('two')], 1700);
    expect(scrolls).toEqual([]);
  });

  it('within the threshold of the end still counts as at the end (a small bounce does not stop following)', async () => {
    const first = [user('hello'), reply('hi')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(30)));
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    scrolls = [];
    await grow([...first, user('again')], 1500);
    expect(toEnd().length).toBeGreaterThan(0);
  });

  it('scrolled up, nothing moves it: no growth or layout change scrolls, and "Jump to latest" shows', async () => {
    const first = [user('hello'), reply('hi')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(400)));
    expect(screen.getByLabelText('Jump to latest')).toBeTruthy();
    scrolls = [];
    await grow([...first, user('more'), reply('streamed', true)], 1800);
    await act(async () => fireEvent(list(), 'layout', layout(820)));
    expect(scrolls).toEqual([]);
    expect(screen.getByLabelText('Jump to latest')).toBeTruthy();
    // Away, the list keeps the reader's place as rows arrive at the end, and never jumps on its own.
    expect(list().props.maintainVisibleContentPosition).toMatchObject({ minIndexForVisible: 0 });
    expect(list().props.maintainVisibleContentPosition?.autoscrollToTopThreshold).toBeUndefined();
  });

  it('while the reader drags, it does not pull the list back, even near the end', async () => {
    const first = [user('hello'), reply('hi')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent(list(), 'scrollBeginDrag', at(10)));
    scrolls = [];
    await grow([...first, user('more')], 1500);
    expect(scrolls).toEqual([]);
  });

  it('back at the end, by scrolling or with "Jump to latest", it follows again', async () => {
    const first = [user('hello'), reply('hi')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(500)));
    await act(async () => fireEvent.scroll(list(), at(40)));
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    scrolls = [];
    await grow([...first, user('one')], 1500);
    expect(toEnd().length).toBeGreaterThan(0);

    await act(async () => fireEvent.scroll(list(), at(700)));
    await act(async () => fireEvent.press(screen.getByLabelText('Jump to latest')));
    scrolls = [];
    await grow([...first, user('one'), user('two')], 1700);
    expect(toEnd().length).toBeGreaterThan(0);
  });

  it('older rows arriving at the top while scrolled up move nothing', async () => {
    const first = [user('a'), reply('b')];
    const { list, view } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(900)));
    scrolls = [];
    await view.rerender(tree([user('older'), reply('older'), ...first]));
    await act(async () => fireEvent(list(), 'contentSizeChange', 400, 2400));
    expect(scrolls).toEqual([]);
  });

  it('when the finger lifts near the end, it follows again', async () => {
    const first = [user('a'), reply('b')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent(list(), 'scrollBeginDrag', at(5)));
    await act(async () => fireEvent(list(), 'scrollEndDrag', at(5)));
    scrolls = [];
    await grow([...first, user('x')], 1500);
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
  });
});

describe('"Jump to latest" over the end (rail.rs render_jump_down, the column\'s bottom fade)', () => {
  const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, number | string>;
  const room = () => flat(screen.getByTestId('transcript').props.contentContainerStyle).paddingTop;
  const fade = () => screen.getByTestId('transcript-fade');

  it('the end keeps room for the button and a fade under it, the same whether it shows or not, so nothing shifts as it appears', async () => {
    const { list } = await show([user('hello'), reply('hi')]);
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    const near = { room: room(), fade: flat(fade().props.style), touch: fade().props.pointerEvents };
    // Scrolled to the end, the newest row ends above where the button sits (12 px up, 32 px tall).
    expect(near.room).toBeGreaterThanOrEqual(12 + 32);
    // The fade lies over that room only: the last line at the end stays clear, and it never takes a touch.
    expect(near.fade).toMatchObject({ position: 'absolute', left: 0, right: 0, bottom: 0, height: near.room });
    expect(near.touch).toBe('none');

    await act(async () => fireEvent.scroll(list(), at(49)));
    expect(screen.getByLabelText('Jump to latest')).toBeTruthy();
    expect({ room: room(), fade: flat(fade().props.style), touch: fade().props.pointerEvents }).toEqual(near);

    await act(async () => fireEvent.scroll(list(), at(10)));
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    expect({ room: room(), fade: flat(fade().props.style), touch: fade().props.pointerEvents }).toEqual(near);
  });

  it('a press glides back to the newest message and the button goes', async () => {
    const { list } = await show([user('hello'), reply('hi')]);
    await act(async () => fireEvent.scroll(list(), at(700)));
    scrolls = [];
    await act(async () => fireEvent.press(screen.getByLabelText('Jump to latest')));
    expect(scrolls).toEqual([{ offset: 0, animated: true }]);
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    expect(fade()).toBeTruthy();
  });
});

describe('momentum after the finger lifts', () => {
  it('a momentum scroll that ends near the end follows again; one that ends away does not', async () => {
    const first = [user('a'), reply('b')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(600)));
    expect(screen.getByLabelText('Jump to latest')).toBeTruthy();
    await act(async () => fireEvent(list(), 'momentumScrollEnd', at(10)));
    expect(screen.queryByLabelText('Jump to latest')).toBeNull();
    scrolls = [];
    await grow([...first, user('c')], 1500);
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
    await act(async () => fireEvent(list(), 'momentumScrollEnd', at(300)));
    expect(screen.getByLabelText('Jump to latest')).toBeTruthy();
    scrolls = [];
    await grow([...first, user('c'), user('d')], 1700);
    expect(scrolls).toEqual([]);
  });

  it('a momentum scroll that began away from the end is not pulled back while it runs, even passing near the end', async () => {
    const first = [user('a'), reply('b')];
    const { list, grow } = await show(first);
    // The finger lifts 30 px from the end, flinging up.
    await act(async () => fireEvent(list(), 'scrollBeginDrag', at(10)));
    await act(async () => fireEvent(list(), 'scrollEndDrag', at(30)));
    await act(async () => fireEvent(list(), 'momentumScrollBegin', at(30)));
    scrolls = [];
    await grow([...first, user('c')], 1500);
    await act(async () => fireEvent(list(), 'layout', layout(600)));
    expect(scrolls).toEqual([]);
    // Coasting back through the threshold: still the reader's scroll.
    await act(async () => fireEvent.scroll(list(), at(200)));
    await act(async () => fireEvent.scroll(list(), at(20)));
    await grow([...first, user('c'), user('d')], 1700);
    expect(scrolls).toEqual([]);
    // It stopped near the end: following again.
    await act(async () => fireEvent(list(), 'momentumScrollEnd', at(20)));
    await grow([...first, user('c'), user('d'), user('e')], 1900);
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
  });

  it('a momentum bounce that begins at the end keeps following', async () => {
    const first = [user('a'), reply('b')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(30)));
    await act(async () => fireEvent(list(), 'momentumScrollBegin', at(0)));
    await act(async () => fireEvent.scroll(list(), at(12)));
    scrolls = [];
    await grow([...first, user('c')], 1500);
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
  });

  it('a new drag or "Jump to latest" ends the protection of a momentum scroll whose end never came', async () => {
    const first = [user('a'), reply('b')];
    const { list, grow } = await show(first);
    await act(async () => fireEvent.scroll(list(), at(400)));
    await act(async () => fireEvent(list(), 'momentumScrollBegin', at(400)));
    await act(async () => fireEvent.press(screen.getByLabelText('Jump to latest')));
    scrolls = [];
    await grow([...first, user('c')], 1500);
    expect(toEnd()).toHaveLength(1);
    await act(async () => fireEvent(list(), 'momentumScrollBegin', at(30)));
    await act(async () => fireEvent(list(), 'scrollBeginDrag', at(30)));
    await act(async () => fireEvent(list(), 'scrollEndDrag', at(20)));
    scrolls = [];
    await grow([...first, user('c'), user('d')], 1700);
    expect(scrolls).toEqual([{ offset: 0, animated: false }]);
  });
});

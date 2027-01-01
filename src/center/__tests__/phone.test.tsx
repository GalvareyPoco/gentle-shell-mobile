import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, ScrollView, StyleSheet } from 'react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import type { FakeAsk } from '../../relay/fakeConversation';
import { FakeHost } from '../../relay/fakeTransport';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { fakeBack } from '../../testing/shell/testBack';
import { PHONE, restoreWindow } from '../../testing/shell/testWindow';
import { boxesInWindow, fakeKeyboard } from '../../testing/ui/testKeyboard';
import { tabKey } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { agent, bench, card, crew, home, note, press, s, said } from '../../testing/center/testBench';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
let now = 1_800_000_000_000;
beforeEach(() => {
  back = fakeBack();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  jest.restoreAllMocks();
  resetLanguageForTest();
  await restoreWindow();
});

const later = (ms: number) => {
  now += ms;
};

const COLOR: FakeAsk = { id: 'q1', method: 'select', title: 'Which color should the pay button have when the form is not valid?', options: ['Red', 'Blue', 'Type something.'], own: 'Type something.' };
const EVERY = (): SessionEntry[] => [
  s('ask', 'Pick a color', 'working'),
  s('bad', 'Broke the build', 'error', { error: 'npm test failed\nexit 1' }),
  s('busy', 'Write the notes', 'working', { subagents: crew(1, 1, agent('1', 'running')) }),
  s('calm', 'Quiet one', 'idle'),
  s('nap', 'Sleepy one', 'idle', { hibernated: true }),
];

async function phone(sessions: SessionEntry[] = EVERY(), { asks = {}, cards = true, hosted = false }: { asks?: Record<string, FakeAsk[]>; cards?: boolean; hosted?: boolean } = {}) {
  const env = await bench(sessions, { cards });
  stop = env.stop;
  let minutes = 9;
  for (const [id, list] of Object.entries(asks)) env.host.conversation(id).ask(...list.map((ask) => ({ asked: now - minutes-- * 60_000, ...ask })));
  await pump();
  const mounted = await env.mount({ hosted });
  later(1000);
  return { ...env, ...mounted, madeAgain: (meanwhile?: () => void) => env.madeAgain(mounted, meanwhile), answers: (id: string) => env.host.conversation(id).answers.map(({ payload }) => payload) };
}

const styleOf = (view: { props: { style?: unknown } }) => {
  const { style } = view.props;
  return StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style) as Record<string, number>;
};
const count = (name: string) => within(home()).getByRole('button', { name: new RegExp(`^${name}: `) });
const rows = () => within(home()).queryAllByTestId('center-asks');
const sheet = () => screen.queryByTestId('center-panel');
const inSheet = () => within(sheet()!);
const dock = () => within(within(home()).getByTestId('center-dock', { includeHiddenElements: true }));
const target = () => within(home()).getByTestId('center-target');
const close = () => press(inSheet().getByRole('button', { name: 'Close' }));
const lift = async () => {
  await act(async () => void (await new Promise((done) => setTimeout(done, 60))));
  const { props } = within(home()).getByTestId('center-frame', { includeHiddenElements: true });
  return ({ ...styleOf({ props }), ...(props.jestAnimatedStyle as { value?: Record<string, number> } | undefined)?.value } as Record<string, number>).paddingBottom;
};
const opacity = (title: string) => styleOf(card(title)).opacity ?? 1;

describe('the counts at the top', () => {
  it('are five, always, each with its number and one word', async () => {
    await phone(EVERY(), { asks: { ask: [COLOR] } });
    expect(within(within(home()).getByTestId('center-counts')).getAllByRole('button').map((one) => one.props.accessibilityLabel)).toEqual(['Needs you: 1', 'Failed: 1', 'Working: 1', 'Done: 0', 'Paused: 2']);
  });

  it('are in Spanish too', async () => {
    setLanguageForTest('es');
    await phone();
    expect(within(within(home()).getByTestId('center-counts')).getAllByRole('button').map((one) => one.props.accessibilityLabel)).toEqual(['Te necesita: 0', 'Con error: 1', 'Trabajando: 2', 'Terminó: 0', 'Pausa: 2']);
  });

  it('dim the other cards when one is pressed, go to the first, and pressed again undo it', async () => {
    const scrolled = jest.spyOn(ScrollView.prototype as unknown as { scrollTo(to: { y: number }): void }, 'scrollTo').mockImplementation(() => undefined);
    await phone([...Array.from({ length: 20 }, (_, i) => s(`w${i}`, `Work ${i}`, 'working')), ...EVERY()]);
    expect(count('Failed').props.accessibilityState).toMatchObject({ selected: false });
    await press(count('Failed'));
    expect(count('Failed').props.accessibilityState).toMatchObject({ selected: true });
    expect(opacity('Broke the build')).toBe(1);
    expect(opacity('Work 3')).toBeLessThan(0.5);
    expect(scrolled.mock.calls.at(-1)![0].y).toBeGreaterThan(1000);
    await press(count('Failed'));
    expect(opacity('Work 3')).toBe(1);
  });

  it('do nothing at zero, and let go by themselves when nobody is left in that state', async () => {
    const env = await phone();
    expect(count('Done').props.accessibilityState).toMatchObject({ disabled: true });
    await press(count('Failed'));
    await env.change('bad', { state: 'working', error: undefined });
    expect(opacity('Write the notes')).toBe(1);
    await env.change('bad', { state: 'error', error: 'again' });
    expect(opacity('Write the notes')).toBe(1);
  });

  it('have their dot in the same row as their number, with as much room on the other side', async () => {
    await phone();
    for (const name of ['Needs you', 'Failed', 'Working', 'Done', 'Paused']) {
      const row = within(count(name)).getByTestId('center-count-number');
      expect(styleOf(row).flexDirection).toBe('row');
      const [mark, number, room] = (row.children as { props: { style?: unknown } }[]).map(styleOf);
      expect([mark.position, number.position]).toEqual([undefined, undefined]);
      expect(mark.width).toBeGreaterThan(0);
      expect(room.width).toBe(mark.width);
    }
  });

  it('look the same at zero and with more digits, and are 44 dp to the finger', async () => {
    await phone(Array.from({ length: 12 }, (_, i) => s(`w${i}`, `Work ${i}`, 'working')));
    const number = (name: string, text: string) => styleOf(within(count(name)).getByText(text));
    const [zero, dozen] = [number('Failed', '0'), number('Working', '12')];
    expect([zero.fontSize, zero.fontWeight, zero.textAlign]).toEqual([dozen.fontSize, dozen.fontWeight, dozen.textAlign]);
    expect(styleOf(count('Working')).minHeight).toBeGreaterThanOrEqual(44);
  });
});

describe('who needs the person', () => {
  it('is a row each, with the question in two lines and whole for a screen reader, its session and place', async () => {
    await phone(EVERY(), { asks: { ask: [COLOR] } });
    expect(rows().map((row) => row.props.accessibilityLabel)).toEqual([`1. ${COLOR.title}, Pick a color, shop, 9m`]);
    expect(within(rows()[0]).getByText(COLOR.title!).props.numberOfLines).toBe(2);
    expect(styleOf(rows()[0]).minHeight).toBeGreaterThanOrEqual(44);
  });

  it('has no control or direction characters, and is named by its session when the machine doesn’t say what it asks', async () => {
    await phone([s('ask', 'Pick a color', 'working'), s('old', 'Approve the plan', 'waiting')], { asks: { ask: [{ ...COLOR, title: 'De\u202elete it?\u0007' }] } });
    expect(rows().map((row) => row.props.accessibilityLabel)).toEqual(['1. Delete it?, Pick a color, shop, 9m', '2. Approve the plan, shop, 1m']);
  });

  it('folds past three', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    await phone(ids.map((id) => s(id, `Session ${id}`, 'working')), { asks: Object.fromEntries(ids.map((id) => [id, [{ ...COLOR, title: `Question ${id}` }]])) });
    expect(rows()).toHaveLength(3);
    await press(within(home()).getByRole('button', { name: '2 more' }));
    expect(rows()).toHaveLength(5);
  });

  it('takes no room when nobody does', async () => {
    await phone();
    expect(rows()).toEqual([]);
    expect(within(home()).queryByText(/needs you|need you/)).toBeNull();
  });
});

describe('the map', () => {
  it('has everything a card says, and why it failed', async () => {
    await phone([s('bad', 'Broke the build', 'error', { error: 'npm test failed\nexit 1', todo: { done: 2, doing: 1, blocked: 0, total: 5, rev: 1, now: 'Run it' } })]);
    expect(card('Broke the build').props.accessibilityLabel).toBe('Broke the build, shop, failed, 1m, 2 of 5 tasks, Run it, npm test failed');
    for (const text of ['Broke the build', 'npm test failed', 'Run it', '2 of 5']) expect(within(card('Broke the build')).getByText(text)).toBeTruthy();
  });

  it.each([1.3, 2])('grows its cards with a text of %d', async (fontScale) => {
    const env = await phone();
    const before = styleOf(card('Broke the build')).height;
    await act(async () => Dimensions.set({ window: { ...PHONE, scale: 2, fontScale }, screen: { ...PHONE, scale: 2, fontScale } }));
    expect(styleOf(card('Broke the build')).height).toBeGreaterThan(before);
    expect(env.host.sessions).toHaveLength(5);
  });

  it('keeps the search, the terminal and the machine’s connection', async () => {
    const env = await phone();
    await fireEvent.changeText(within(home()).getByLabelText('Find a session'), 'sleepy');
    expect(within(home()).getAllByTestId('center-card').map((one) => (one.props.accessibilityLabel as string).split(',')[0])).toEqual(['Sleepy one']);
    expect(within(home()).getByRole('button', { name: 'Terminal' })).toBeTruthy();
    await act(async () => env.host.dropAll());
    await pump();
    expect(within(home()).getByText('Connecting')).toBeTruthy();
  });
});

describe('a session’s sheet', () => {
  it('opens from its card without moving the map or who the field at the bottom writes to', async () => {
    const scrolled = jest.spyOn(ScrollView.prototype as unknown as { scrollTo(to: unknown): void }, 'scrollTo').mockImplementation(() => undefined);
    await phone();
    await fireEvent.changeText(within(home()).getByTestId('center-field'), 'A new thing');
    scrolled.mockClear();
    await press(card('Write the notes'));
    expect(inSheet().getByRole('header', { name: 'Write the notes' })).toBeTruthy();
    expect(inSheet().getByText(/^shop · working · 1m$/)).toBeTruthy();
    expect(inSheet().getByTestId('center-field').props.placeholder).toBe('Write to “Write the notes”');
    expect(dock().getByTestId('center-field', { includeHiddenElements: true }).props.value).toBe('A new thing');
    expect(scrolled.mock.calls.filter(([to]) => (to as { animated?: boolean }).animated)).toEqual([]);
    await close();
    expect(sheet()).toBeNull();
    expect(within(home()).getByTestId('center-field').props.value).toBe('A new thing');
    expect(target().props.accessibilityLabel).toMatch(/^New session in shop/);
  });

  it('closes with Back, which then leaves as before', async () => {
    await phone();
    await press(card('Write the notes'));
    await act(async () => expect(back.press()).toBe(true));
    await pump();
    expect(sheet()).toBeNull();
    await act(async () => expect(back.press()).toBe(false));
  });

  it('takes the screen reader in, hides what is under it, and gives it back to the card', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
    await phone();
    focus.mockClear();
    await press(card('Write the notes'));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(within(home()).queryAllByTestId('center-card')).toEqual([]);
    expect(rows()).toEqual([]);
    await close();
    expect(focus).toHaveBeenCalledTimes(2);
    expect(focus.mock.calls.map(([, event]) => event)).toEqual(['focus', 'focus']);
    expect(within(home()).getAllByTestId('center-card').length).toBeGreaterThan(0);
  });

  it('tells why it failed, what it was asked, did and said, and opens it', async () => {
    const env = await phone();
    env.host.told.set('bad', { card: { asked: 'Fix the total', steps: [{ text: 'Run npm test', state: 'failed' }] } });
    env.host.conversation('bad').messages.push(said('It fails in the cart.'));
    await press(card('Broke the build'));
    for (const text of ['npm test failed\nexit 1', 'Fix the total', 'Run npm test', 'It fails in the cart.']) expect(inSheet().getByText(text)).toBeTruthy();
    await press(inSheet().getByRole('button', { name: 'Open session' }));
    expect(env.store.snapshot().active).toBe(tabKey(env.boxId, 'bad'));
    await act(async () => env.store.activate(null));
    await pump();
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toMatch(/^New session/);
  });

  it('writes to it from its own field, and says there what came of it', async () => {
    const env = await phone();
    await press(card('Broke the build'));
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'Try again');
    await press(inSheet().getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Try again']);
    expect(inSheet().getByTestId('center-note')).toHaveTextContent(/^Sent to “Broke the build”/);
    await close();
    expect(note()).toHaveTextContent(/^Sent to “Broke the build”/);
  });

  it('keeps a place of one height for what came of it, before, while and after it is said', async () => {
    const env = await phone(EVERY(), { asks: { ask: [{ ...COLOR, options: ['Red', 'Blue'], own: undefined }] } });
    await press(rows()[0]);
    const place = () => inSheet().getByTestId('center-note-place');
    const { height } = styleOf(place());
    expect(height).toBeGreaterThanOrEqual(32);
    expect(within(place()).queryByTestId('center-note')).toBeNull();
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'Hurry');
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'Date'] });
    try {
      await press(inSheet().getByRole('button', { name: 'Send' }));
      expect(within(place()).getByTestId('center-note')).toHaveTextContent(/Its question still waits for your answer\.$/);
      expect(styleOf(place()).height).toBe(height);
      expect(inSheet().getAllByRole('button', { name: 'Open session' })).toHaveLength(1);
      await act(async () => void jest.advanceTimersByTime(8000));
    } finally {
      jest.useRealTimers();
    }
    expect(within(place()).queryByTestId('center-note')).toBeNull();
    expect(styleOf(place()).height).toBe(height);
    expect(env.prompts()).toEqual(['Hurry']);
  });

  it('of a subagent goes to its session and tells the same', async () => {
    await phone();
    await press(within(home()).getAllByTestId('center-agent')[0]);
    expect(inSheet().getByRole('header', { name: 'Worker 1, Task 1' })).toBeTruthy();
    expect(inSheet().getByText('It only listens to “Write the notes”. What you write below goes there and names this subagent.')).toBeTruthy();
    await press(inSheet().getByRole('button', { name: 'See “Write the notes”' }));
    expect(inSheet().getByRole('header', { name: 'Write the notes' })).toBeTruthy();
    await press(inSheet().getAllByTestId('center-agent')[0]);
    expect(inSheet().getByRole('header', { name: 'Worker 1, Task 1' })).toBeTruthy();
  });

  it('offers to go only to another one: of a subagent it lists none, of a session it has no “See”, and both keep the field under it', async () => {
    const env = await phone();
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Quiet one/ }));
    await press(within(home()).getAllByTestId('center-agent')[0]);
    expect(inSheet().queryAllByTestId('center-agent')).toEqual([]);
    await press(inSheet().getByRole('button', { name: 'See “Write the notes”' }));
    expect(inSheet().queryByRole('button', { name: /^See “/ })).toBeNull();
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'Skip the lint');
    await press(inSheet().getByRole('button', { name: 'Send' }));
    expect(inSheet().getByTestId('center-note')).toHaveTextContent(/^Sent to “Write the notes”/);
    expect(inSheet().queryByRole('button', { name: /^See “/ })).toBeNull();
    await press(inSheet().getAllByTestId('center-agent')[0]);
    expect(inSheet().getByRole('header', { name: 'Worker 1, Task 1' })).toBeTruthy();
    expect(inSheet().queryAllByTestId('center-agent')).toEqual([]);
    await close();
    expect(target().props.accessibilityLabel).toBe('Quiet one · shop');
    expect(env.prompts()).toEqual(['Skip the lint']);
  });

  it('goes once where it is told, also pressed twice before it is drawn again', async () => {
    await phone();
    const twice = async (find: () => Parameters<typeof fireEvent.press>[0]) => {
      const found = find();
      await act(async () => {
        fireEvent.press(found);
        fireEvent.press(found);
      });
      await pump();
    };
    await press(card('Write the notes'));
    await twice(() => inSheet().getAllByTestId('center-agent')[0]);
    expect(inSheet().getByRole('header', { name: 'Worker 1, Task 1' })).toBeTruthy();
    await twice(() => inSheet().getByRole('button', { name: 'See “Write the notes”' }));
    expect(inSheet().getByRole('header', { name: 'Write the notes' })).toBeTruthy();
    await close();
    expect(target().props.accessibilityLabel).toMatch(/^New session in shop/);
  });

  it('opens on the session with the rest of its subagents', async () => {
    await phone();
    await press(within(home()).getByRole('button', { name: '1 more subagent' }));
    expect(inSheet().getByRole('header', { name: 'Write the notes' })).toBeTruthy();
  });

  it('goes over the whole app where there is a host, and still knows the finger on it', async () => {
    const env = await phone(EVERY(), { asks: { ask: [COLOR, { ...COLOR, id: 'q2', title: 'And the size?' }] }, hosted: true });
    await press(rows()[0]);
    later(1000);
    const over = within(screen.getByTestId('sheet-host')).getByTestId('center-panel');
    await fireEvent(over, 'touchStart', { stopPropagation: () => undefined });
    await act(async () => env.host.conversation('ask').settleAsk());
    await pump();
    expect(within(over).getByRole('header', { name: COLOR.title })).toBeTruthy();
    await press(within(over).getAllByTestId('center-option')[0]);
    await fireEvent(over, 'touchEnd', { stopPropagation: () => undefined });
    await pump();
    expect(env.answers('ask')).toEqual([]);
    expect(within(over).getByText('This question is no longer waiting: it asks something else now.')).toBeTruthy();
  });
});

describe('a sheet that was open when the screen went', () => {
  const field = () => within(home()).getByTestId('center-field');
  async function writingInBoth(options?: { hosted: boolean }) {
    const env = await phone(EVERY(), options);
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Write the notes/ }));
    await fireEvent.changeText(field(), 'Skip the lint');
    await press(card('Broke the build'));
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'Try again');
    return env;
  }
  const backToWhoItWroteTo = () => {
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toBe('Write the notes · shop');
    expect(field().props.value).toBe('Skip the lint');
  };

  it('is there with what was written when the system makes it again, and closing it gives the field back', async () => {
    const env = await writingInBoth();
    await env.madeAgain();
    expect(inSheet().getByRole('header', { name: 'Broke the build' })).toBeTruthy();
    expect(inSheet().getByTestId('center-field').props.value).toBe('Try again');
    await close();
    backToWhoItWroteTo();
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Skip the lint']);
    await press(card('Broke the build'));
    expect(inSheet().getByTestId('center-field').props.value).toBe('Try again');
  });

  it('is there over who the field wrote to after the window was wide for a while', async () => {
    await writingInBoth();
    const measure = (width: number) => fireEvent(home(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 800 } } });
    await measure(900);
    await measure(PHONE.width);
    expect(inSheet().getByTestId('center-field').props.value).toBe('Try again');
    await close();
    backToWhoItWroteTo();
  });

  it('gives the field back when its session closed meanwhile', async () => {
    const env = await writingInBoth();
    await env.madeAgain(() => env.host.setSessions(env.host.sessions.filter(({ id }) => id !== 'bad')));
    backToWhoItWroteTo();
  });

  describe('and the person went to a conversation with it open', () => {
    async function gone(hosted: boolean) {
      const env = await writingInBoth({ hosted });
      expect(inSheet().getByRole('header', { name: 'Broke the build' })).toBeTruthy();
      await act(async () => void env.store.open({ machineId: env.boxId, sessionId: 'calm', title: 'Quiet one' }));
      await pump();
      expect(screen.queryByTestId('home')).toBeNull();
      expect(sheet()).toBeNull();
      return env;
    }
    const comesBack = async (env: Awaited<ReturnType<typeof gone>>) => {
      await act(async () => env.store.activate(null));
      await pump();
    };

    it.each([false, true])('is closed on coming back, and the field at the bottom has who it wrote to; what was written in the sheet is there when it opens again (hosted: %s)', async (hosted) => {
      const env = await gone(hosted);
      await comesBack(env);
      backToWhoItWroteTo();
      await press(card('Broke the build'));
      expect(inSheet().getByTestId('center-field').props.value).toBe('Try again');
    });

    it('opened again on coming back, it is there when the system makes the screen again', async () => {
      const env = await gone(false);
      await comesBack(env);
      await press(card('Broke the build'));
      await env.madeAgain();
      expect(inSheet().getByRole('header', { name: 'Broke the build' })).toBeTruthy();
      expect(inSheet().getByTestId('center-field').props.value).toBe('Try again');
    });

    it('stays closed when the system makes the screen again while in the conversation', async () => {
      const env = await gone(false);
      await env.madeAgain();
      await comesBack(env);
      backToWhoItWroteTo();
    });
  });

  it('once closed stays closed when the system makes the screen again', async () => {
    const env = await writingInBoth();
    await close();
    await env.madeAgain();
    backToWhoItWroteTo();
  });
});

describe('where Send goes', () => {
  const sentTo = (env: Awaited<ReturnType<typeof phone>>) =>
    env.transport.sent('request').flatMap(({ session, command }) => ((command as RelayMessage).type === 'prompt' ? [[session, (command as RelayMessage).message]] : []));
  const send = (where: typeof dock) => press(where().getByRole('button', { name: 'Send' }));
  const writeTo = async (name: RegExp) => {
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name }));
  };
  const inBoth = async () => {
    const env = await phone();
    await writeTo(/^Quiet one/);
    await fireEvent.changeText(dock().getByTestId('center-field'), 'For the quiet one');
    await press(card('Write the notes'));
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'For the notes');
    return env;
  };
  const QUIET = ['calm', 'For the quiet one'];
  const NOTES = ['busy', 'For the notes'];

  it('after moving inside the sheet: to who it shows, and then to who the field had', async () => {
    const env = await inBoth();
    await press(inSheet().getAllByTestId('center-agent')[0]);
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'Skip it');
    await send(inSheet);
    await press(inSheet().getByRole('button', { name: 'See “Write the notes”' }));
    await send(inSheet);
    await close();
    await send(dock);
    expect(sentTo(env)).toEqual([['busy', 'About your subagent gentle-ai-worker 1 (Task 1): Skip it'], NOTES, QUIET]);
  });

  it('with the sheet closed and the screen made again: to who the field had, and the sheet’s to its own', async () => {
    const env = await inBoth();
    await close();
    await env.madeAgain();
    await send(dock);
    await press(card('Write the notes'));
    await send(inSheet);
    expect(sentTo(env)).toEqual([QUIET, NOTES]);
  });

  it('after leaving the Center with the sheet open and coming back: the same', async () => {
    const env = await inBoth();
    await act(async () => void env.store.open({ machineId: env.boxId, sessionId: 'bad', title: 'Broke the build' }));
    await pump();
    await act(async () => env.store.activate(null));
    await pump();
    await send(dock);
    await press(card('Write the notes'));
    await send(inSheet);
    expect(sentTo(env)).toEqual([QUIET, NOTES]);
  });

  it('to a question once a wide window shows it: what the field at the bottom held is its answer', async () => {
    const env = await phone(EVERY(), { asks: { ask: [{ id: 'q1', method: 'input', title: 'What name?' }] } });
    await writeTo(/^Pick a color/);
    await close();
    await act(async () => env.center.talk.choose({ machineId: env.boxId, sessionId: 'ask', title: 'Pick a color' }));
    await fireEvent.changeText(dock().getByTestId('center-field'), 'Rosa');
    expect(dock().getByRole('button', { name: 'Send' })).toBeTruthy();
    await fireEvent(home(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 900, height: 800 } } });
    later(1000);
    await press(within(home()).getByRole('button', { name: 'Answer' }));
    expect(env.answers('ask')).toEqual([{ value: 'Rosa' }]);
    expect(sentTo(env)).toEqual([]);
  });
});

it('a sheet opened from “To” gives the screen reader back to no card opened before', async () => {
  const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
  await phone(EVERY(), { asks: { ask: [COLOR] } });
  await press(card('Write the notes'));
  await close();
  await press(target());
  await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Pick a color/ }));
  expect(sheet()).toBeTruthy();
  focus.mockClear();
  await close();
  expect(sheet()).toBeNull();
  expect(focus).not.toHaveBeenCalled();
});

it('Cancel takes back the words of the question drawn, though another session is chosen under the finger', async () => {
  const quiet = { stopPropagation: () => undefined };
  const NEVER_ASKS = { ...COLOR, own: undefined };
  const env = await phone([s('one', 'Session a', 'working'), s('two', 'Session b', 'working')], { asks: { one: [NEVER_ASKS], two: [NEVER_ASKS] } });
  const { talk } = env.center;
  const passes = async (row: number, words: string) => {
    await press(rows()[row]);
    later(1000);
    await fireEvent.changeText(inSheet().getByTestId('center-field'), words);
    await press(inSheet().getByRole('button', { name: 'Answer' }));
    expect(inSheet().getByRole('button', { name: 'Cancel' })).toBeTruthy();
  };
  await passes(0, 'For a');
  await close();
  const before = talk.snapshot().passing;
  await passes(rows().findIndex((row) => (row.props.accessibilityLabel as string).includes('Session b')), 'For b');
  expect(talk.snapshot().passing).toHaveLength(2);
  later(1000);
  await fireEvent(sheet()!, 'touchStart', quiet);
  await act(async () => talk.choose({ machineId: env.boxId, sessionId: 'one', title: 'Session a' }));
  expect(inSheet().getByRole('header', { name: 'Session b' })).toBeTruthy();
  await press(inSheet().getByRole('button', { name: 'Cancel' }));
  await fireEvent(sheet()!, 'touchEnd', quiet);
  await pump();
  expect(talk.snapshot().passing).toEqual(before);
});

describe('what a question is about', () => {
  const drawn = () => JSON.stringify(screen.toJSON());
  const inOrder = (...texts: string[]) => {
    const places = texts.map((text) => drawn().lastIndexOf(text));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  };
  const CARD: RelayMessage = { asked: 'Make the form warn first', said: 'I read the form.', steps: [{ text: 'Run the 24 tests', state: 'done' }] };

  it('comes before it: what was asked, then all the agent says of it, then the question and its options', async () => {
    const env = await phone(EVERY(), { asks: { ask: [{ ...COLOR, details: { number: 1, of: 2, context: { happening: 'The form takes letters', risk: 'It may nag' } } }] } });
    env.host.told.set('ask', { card: CARD });
    await press(rows()[0]);
    inOrder('You asked', 'Make the form warn first', 'What is happening', 'The form takes letters', 'What can go wrong', 'It may nag', COLOR.title!, '"Red"');
    expect(inSheet().getByText('Question 1 of 2')).toBeTruthy();
    expect(within(inSheet().getByTestId('center-about')).queryByText('I read the form.')).toBeNull();
    expect(inSheet().getByText('I read the form.')).toBeTruthy();
  });

  it('is what it last said and did before asking when the agent says nothing of it', async () => {
    const env = await phone(EVERY(), { asks: { ask: [COLOR] } });
    env.host.told.set('ask', { card: CARD });
    await press(rows()[0]);
    inOrder('You asked', 'Make the form warn first', 'The last it said before asking', 'I read the form.', 'The last it did', 'Run the 24 tests', COLOR.title!, '"Red"');
    expect(inSheet().getAllByText('I read the form.')).toHaveLength(1);
  });

  it('says nothing of what isn’t known', async () => {
    await phone(EVERY(), { asks: { ask: [COLOR] }, cards: false });
    await press(rows()[0]);
    expect(inSheet().queryByTestId('center-about')).toBeNull();
    expect(inSheet().queryByText('You asked')).toBeNull();
  });
});

describe('answering in the sheet', () => {
  it('goes on to the next question in place, and closes when none is left, saying what was sent', async () => {
    const env = await phone([s('a', 'Session a', 'working'), s('b', 'Session b', 'working')], { asks: { a: [COLOR], b: [{ ...COLOR, title: 'Ship it?' }] } });
    await press(rows()[0]);
    later(1000);
    await press(inSheet().getAllByTestId('center-option')[0]);
    expect(env.answers('a')).toEqual([{ value: 'Red' }]);
    expect(inSheet().getByRole('header', { name: 'Session b' })).toBeTruthy();
    expect(inSheet().getByRole('header', { name: 'Ship it?' })).toBeTruthy();
    later(1000);
    await press(inSheet().getAllByTestId('center-option')[1]);
    expect(env.answers('b')).toEqual([{ value: 'Blue' }]);
    expect(sheet()).toBeNull();
    expect(note()).toHaveTextContent('Sent to “Session b”: Blue');
    expect(rows()).toEqual([]);
  });

  it('starts each question from its top, and gives the field at the bottom back to who it wrote to', async () => {
    const scrolled = jest.spyOn(ScrollView.prototype as unknown as { scrollTo(to: unknown): void }, 'scrollTo').mockImplementation(() => undefined);
    await phone([s('a', 'Session a', 'working'), s('b', 'Session b', 'working'), s('calm', 'Quiet one', 'idle')], { asks: { a: [COLOR], b: [COLOR] } });
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Quiet one/ }));
    await press(rows()[0]);
    later(1000);
    scrolled.mockClear();
    await press(inSheet().getAllByTestId('center-option')[0]);
    expect(scrolled.mock.calls).toEqual([[{ y: 0, animated: false }]]);
    later(1000);
    await press(inSheet().getAllByTestId('center-option')[0]);
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toBe('Quiet one · shop');
    expect(note()).toHaveTextContent('Sent to “Session b”: Red');
  });

  it('Later closes it, puts the question last, and Undo is over the field', async () => {
    await phone([s('a', 'Session a', 'working'), s('b', 'Session b', 'working')], { asks: { a: [{ ...COLOR, title: 'First' }], b: [{ ...COLOR, title: 'Second' }] } });
    const order = () => rows().map((row) => (row.props.accessibilityLabel as string).split(',')[0]);
    await press(rows()[0]);
    await press(inSheet().getByRole('button', { name: 'Later' }));
    expect(sheet()).toBeNull();
    expect(order()).toEqual(['1. Second', '2. First']);
    await press(within(home()).getByRole('button', { name: 'Undo' }));
    expect(order()).toEqual(['1. First', '2. Second']);
  });
});

describe('the field at the bottom', () => {
  it('writes to the session chosen in “To”, and never answers a question that isn’t on screen', async () => {
    const env = await phone();
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Write the notes/ }));
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toBe('Write the notes · shop');
    await act(async () => env.host.conversation('busy').ask({ ...COLOR, method: 'input' }));
    await pump();
    expect(within(home()).getByTestId('center-field').props.placeholder).toBe('Write to “Write the notes”');
    await fireEvent.changeText(within(home()).getByTestId('center-field'), 'Skip the lint');
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.answers('busy')).toEqual([]);
    expect(env.prompts()).toEqual(['Skip the lint']);
    await press(card('Broke the build'));
    await close();
    expect(target().props.accessibilityLabel).toBe('Write the notes · shop');
  });

  it('names who it writes to while the machine of the open sheet has no list yet', async () => {
    const env = await phone();
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Write the notes/ }));
    await press(card('Broke the build'));
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'Try again');
    later(1000);
    Object.defineProperty(env.fleet.client(env.boxId)!, 'sessions', { configurable: true, get: () => null });
    await act(async () => env.host.dropAll());
    await pump();
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toMatch(/^Broke the build/);
    expect(within(home()).getByTestId('center-field').props.value).toBe('Try again');
  });

  it('sends as a message, never as an answer, while the sheet of a question has no list yet', async () => {
    const env = await phone(EVERY(), { asks: { ask: [{ ...COLOR, method: 'input', options: undefined, own: undefined }] } });
    await press(rows()[0]);
    expect(inSheet().getByTestId('center-field').props.placeholder).toMatch(/answer/i);
    later(1000);
    const client = env.fleet.client(env.boxId)!;
    const host = env.host as unknown as { handle(conn: unknown, message: RelayMessage): void };
    const serve = host.handle.bind(env.host);
    host.handle = (conn, message) => (message.type === 'list' ? undefined : serve(conn, message));
    Object.defineProperty(client, 'sessions', { configurable: true, get: () => null });
    await act(async () => env.host.dropAll());
    await pump();
    await act(async () => env.clock.advance(60_000));
    await pump();
    expect(client.state).toBe('connected');
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toMatch(/^Pick a color/);
    expect(within(home()).getByTestId('center-field').props.placeholder).toBe('Write to “Pick a color”');
    await fireEvent.changeText(within(home()).getByTestId('center-field'), 'Use the brand one');
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Use the brand one']);
    expect(env.answers('ask')).toEqual([]);
  });

  it('sends what it has, and nothing of a session that closed under the finger', async () => {
    const env = await phone();
    await press(card('Write the notes'));
    await fireEvent.changeText(inSheet().getByTestId('center-field'), 'For the notes');
    await close();
    await fireEvent.changeText(dock().getByTestId('center-field'), 'Mine');
    later(1000);
    await fireEvent(home(), 'touchStart');
    await env.change('busy', null);
    await press(dock().getByRole('button', { name: 'Send' }));
    await fireEvent(home(), 'touchEnd');
    await pump();
    expect(env.prompts()).toEqual(['Mine']);
    expect(dock().getByTestId('center-field').props.value).toBe('');
    expect(within(screen.getByTestId('draft-offer')).getByText('For the notes')).toBeTruthy();
  });

  describe('with a finger down while the sheet over it closes', () => {
    const quiet = { stopPropagation: () => undefined };
    async function overWriteTheNotes() {
      const env = await phone(EVERY(), { asks: { ask: [COLOR] } });
      await press(target());
      await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Write the notes/ }));
      await fireEvent.changeText(within(home()).getByTestId('center-field'), 'Skip the lint');
      await press(rows()[0]);
      later(1000);
      return env;
    }
    const writesToTheNotes = async (env: Awaited<ReturnType<typeof overWriteTheNotes>>) => {
      expect(sheet()).toBeNull();
      expect(target().props.accessibilityLabel).toBe('Write the notes · shop');
      expect(within(home()).getByTestId('center-field').props.value).toBe('Skip the lint');
      later(1000);
      await press(within(home()).getByRole('button', { name: 'Send' }));
      expect(env.transport.sent('request').filter((m) => (m.command as RelayMessage).type === 'prompt').map((m) => m.session)).toEqual(['busy']);
      expect(env.prompts()).toEqual(['Skip the lint']);
    };

    it.each(['Close', 'Later'])('by its %s, names who it writes to before the finger is up', async (name) => {
      const env = await overWriteTheNotes();
      await fireEvent(sheet()!, 'touchStart', quiet);
      await press(inSheet().getByRole('button', { name }));
      expect(sheet()).toBeNull();
      expect(target().props.accessibilityLabel).toBe('Write the notes · shop');
      await fireEvent(home(), 'touchEnd', quiet);
      await writesToTheNotes(env);
    });

    it.each(['Close', 'Later'])('because its session closed, and %s is what the finger was on, keeps who it writes to', async (name) => {
      const env = await overWriteTheNotes();
      await fireEvent(sheet()!, 'touchStart', quiet);
      await env.change('ask', null);
      expect(inSheet().getByRole('header', { name: 'Pick a color' })).toBeTruthy();
      await press(inSheet().getByRole('button', { name }));
      await fireEvent(home(), 'touchEnd', quiet);
      await pump();
      await writesToTheNotes(env);
    });
  });

  it('writes to who is chosen in “To” while the sheet has no list yet, and opens nothing on it', async () => {
    const env = await phone();
    env.transport.addHost('lap', 47471, new FakeHost({ sessions: [s('far', 'Far one', 'idle')] }));
    await act(async () => void (await env.fleet.store.add({ name: 'Laptop', address: 'lap' })));
    await pump();
    await press(card('Broke the build'));
    later(1000);
    Object.defineProperty(env.fleet.client(env.boxId)!, 'sessions', { configurable: true, get: () => null });
    await act(async () => env.host.dropAll());
    await pump();
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Far one/ }));
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toMatch(/^Far one/);
    await fireEvent.changeText(within(home()).getByTestId('center-field'), 'Go on');
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.transport.sent('request').filter((m) => (m.command as RelayMessage).type === 'prompt').map((m) => m.session)).toEqual(['far']);
  });

  it('goes back to who it wrote to when the session of the open sheet is closed', async () => {
    const env = await phone();
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Write the notes/ }));
    await press(card('Broke the build'));
    later(1000);
    await env.change('bad', null);
    expect(sheet()).toBeNull();
    expect(target().props.accessibilityLabel).toBe('Write the notes · shop');
    await fireEvent.changeText(within(home()).getByTestId('center-field'), 'Skip the lint');
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Skip the lint']);
  });

  it('choosing there one that asks opens its question', async () => {
    await phone(EVERY(), { asks: { ask: [COLOR] } });
    await press(target());
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Pick a color/ }));
    expect(inSheet().getByRole('header', { name: COLOR.title })).toBeTruthy();
  });

  it('leaves the last message in a line once its note is gone', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate', 'clearImmediate', 'performance', 'Date'] });
    try {
      await phone([s('calm', 'Quiet one', 'idle')]);
      expect(within(home()).queryByTestId('center-last')).toBeNull();
      await press(target());
      await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Quiet one/ }));
      await fireEvent.changeText(within(home()).getByTestId('center-field'), 'Wake\nup');
      await press(within(home()).getByRole('button', { name: 'Send' }));
      expect(note()).toBeTruthy();
      await act(async () => jest.advanceTimersByTime(9000));
      expect(note()).toBeNull();
      expect(within(home()).getByTestId('center-last')).toHaveTextContent('You → Quiet one Wake up');
    } finally {
      jest.useRealTimers();
    }
  });

  it('rides over the keyboard, with the map still there to scroll', async () => {
    const undo = boxesInWindow(88, PHONE.height - 88);
    const keyboard = fakeKeyboard('ios');
    try {
      await phone();
      await fireEvent(home(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: PHONE.width, height: PHONE.height - 88 } } });
      await keyboard.show(300);
      expect(await lift()).toBe(300);
      expect(within(home()).getByTestId('center-scroll')).toContainElement(card('Write the notes'));
      expect(within(home()).getByTestId('center-scroll')).not.toContainElement(within(home()).getByTestId('center-field'));
      await press(card('Write the notes'));
      expect(styleOf(within(home()).getByTestId('center-frame', { includeHiddenElements: true })).paddingBottom).toBe(0);
    } finally {
      keyboard.restore();
      undo();
    }
  });
});

describe('with no sessions yet', () => {
  it('asks what to do and has the field, with no counts of nothing', async () => {
    await phone([]);
    expect(within(home()).getByRole('header', { name: 'What are you going to do today?' })).toBeTruthy();
    expect(within(home()).getByText('No sessions yet')).toBeTruthy();
    expect(within(home()).queryByTestId('center-counts')).toBeNull();
    expect(within(home()).getByTestId('center-field')).toBeTruthy();
  });
});

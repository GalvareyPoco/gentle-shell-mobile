import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { fakeBack } from '../../shell/testBack';
import { restoreWindow } from '../../shell/testWindow';
import { pump } from '../../testing/relayHarness';
import { agent, bench, card, crew, home, press, s } from '../testBench';
import { stateColor } from '../words';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));
jest.mock('../words', () => {
  const actual = jest.requireActual('../words');
  return { ...actual, stateColor: jest.fn(actual.stateColor) };
});

const reducedMotion = Reanimated.useReducedMotion as jest.Mock;
const drawnCards = jest.mocked(stateColor);
const HIDDEN = { includeHiddenElements: true };

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
  reducedMotion.mockReturnValue(false);
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  resetLanguageForTest();
  await restoreWindow();
});

const of = (id: string, title: string, state = 'working', over: Partial<SessionEntry> = {}) => s(id, title, state, { ...over, sessionFile: `/s/2026_pi-${id}.jsonl` } as Partial<SessionEntry>);
const SESSIONS = () => [of('pay', 'Pay form'), of('notes', 'Release notes', 'working', { subagents: crew(1, 0, agent('1', 'running')) }), of('plan', 'Migration plan', 'idle'), of('bad', 'Broke it', 'error', { error: 'npm test failed' })];
const to = (id: string, text: string, over: RelayMessage = {}): RelayMessage => ({ from: {}, to: { session: `pi-${id}`, name: 'Then' }, said: 'message', text, ...over });

async function phone(sessions: SessionEntry[] = SESSIONS()) {
  const env = await bench(sessions, { cards: true });
  stop = env.stop;
  const mounted = await env.mount();
  const push = async (id: string, ...messages: RelayMessage[]) => {
    await act(async () => env.host.tell(id, ...messages));
    await pump();
  };
  return { ...env, ...mounted, push };
}

const all = (testID: string) => within(home()).queryAllByTestId(testID, HIDDEN);
const last = () => within(home()).queryByTestId('center-last');
const saidSheet = () => screen.queryByTestId('center-said-sheet');
const letters = () => within(saidSheet()!).getAllByTestId('center-letter').map((one) => one.props.accessibilityLabel as string);
const passes = (ms: number) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const cardNames = () => within(home()).getAllByTestId('center-card').map((one) => (one.props.accessibilityLabel as string).split(',')[0]);
const wrapperOf = (title: string) => {
  let view = card(title).parent;
  while (view && !(view.props as { jestAnimatedStyle?: unknown }).jestAnimatedStyle) view = view.parent;
  return (view!.props as { jestAnimatedStyle: { value: Record<string, unknown> } }).jestAnimatedStyle.value;
};

describe('the last message', () => {
  it('is of any session, by the names they have now, and isn’t read out by itself', async () => {
    const { push } = await phone();
    expect(last()).toBeNull();
    await push('pay', to('notes', 'Changed how people pay'));
    expect(last()).toHaveTextContent(/Pay form → Release notes\s+Changed how people pay/);
    expect(last()!.props.accessibilityLabel).toBe('Pay form to Release notes: Changed how people pay');
    expect(last()!.props.accessibilityLiveRegion).toBeUndefined();
    await push('notes', { from: { subagent: '1', name: 'Then' }, to: {}, said: 'result', text: 'Found it' });
    expect(last()!.props.accessibilityLabel).toBe('Worker 1 to Release notes: Found it');
  });

  it('opens all they said since the app opened, the newest first, over the map', async () => {
    const { push } = await phone();
    await push('pay', to('notes', 'One'));
    await push('notes', { from: { subagent: '1' }, to: {}, said: 'failure', text: 'No file' });
    await press(last()!);
    expect(within(saidSheet()!).getByRole('header', { name: 'What they said' })).toBeTruthy();
    expect(letters()).toEqual(['Worker 1 to Release notes: No file, Failure, now', 'Pay form to Release notes: One, Message, now']);
    expect(within(home()).queryAllByTestId('center-card')).toEqual([]);
    await act(async () => expect(back.press()).toBe(true));
    await pump();
    expect(saidSheet()).toBeNull();
    expect(within(home()).getAllByTestId('center-card').length).toBeGreaterThan(0);
  });

  it('is in Spanish too', async () => {
    setLanguageForTest('es');
    const { push } = await phone();
    await push('pay', { from: { you: true }, to: {}, said: 'message', text: 'Sigue' });
    expect(last()!.props.accessibilityLabel).toBe('Tú a Pay form: Sigue');
    await press(last()!);
    expect(within(saidSheet()!).getByRole('header', { name: 'Lo que se dijeron' })).toBeTruthy();
    expect(within(saidSheet()!).getByText('Desde que abriste la app')).toBeTruthy();
  });
});

describe('the arrows', () => {
  it('stay between two sessions, also a quiet one, which has its card then', async () => {
    const { push } = await phone();
    expect(cardNames()).toEqual(['Pay form', 'Release notes', 'Broke it']);
    await push('pay', to('plan', 'Is it stored?'));
    expect(cardNames()).toEqual(['Pay form', 'Release notes', 'Migration plan', 'Broke it']);
    expect(all('center-arrow-line')).toHaveLength(1);
    expect(within(home()).queryByTestId('center-arrow')).toBeNull();
    expect(within(home()).getByText('stored?', HIDDEN)).toBeTruthy();
  });

  it('open what those two said', async () => {
    const { push } = await phone();
    await push('pay', to('notes', 'One'));
    await push('notes', to('pay', 'Two'));
    await push('bad', to('pay', 'Three'));
    await press(all('center-arrow').at(-1)!);
    expect(letters()).toHaveLength(2);
    expect(letters()[0]).toMatch(/: Two, /);
  });

  it('dim with their cards when a count is pressed, and stay lit when one of the two is', async () => {
    const { push } = await phone();
    await push('pay', to('notes', 'One'));
    await push('bad', to('pay', 'Two'));
    await passes(300);
    const strength = () => all('center-arrow-line').map((one) => ((one.props as { jestAnimatedStyle: { value: { opacity: number } } }).jestAnimatedStyle.value.opacity).toFixed(2));
    expect(strength()).toEqual(['1.00', '1.00']);
    await press(within(home()).getByRole('button', { name: 'Failed: 1' }));
    await passes(50);
    expect(strength()).toEqual(['0.28', '1.00']);
  });

  it('are drawn in small pieces, however far apart the two are', async () => {
    const { push } = await phone(Array.from({ length: 28 }, (_, i) => of(`w${i}`, `Work ${i}`)));
    await push('w0', to('w27', 'Far'));
    const tiles = all('center-arrow-tile').map((one) => Number(one.props.bbHeight));
    expect(tiles.length).toBeGreaterThan(3);
    expect(Math.max(...tiles)).toBeLessThanOrEqual(330);
  });

  it('are words in the card when the other one isn’t on the map', async () => {
    const { push } = await phone();
    await push('pay', { from: {}, to: { session: 'pi-gone', name: 'Api' }, said: 'message', text: 'Hi there' });
    expect(all('center-arrow-line')).toEqual([]);
    expect(within(card('Pay form')).getByText('→ Api: Hi there')).toBeTruthy();
    expect(card('Pay form').props.accessibilityLabel).toMatch(/→ Api: Hi there$/);
  });
});

describe('a message as it goes', () => {
  it('is a light, a flash and a note, hidden from the screen reader, that leave nothing behind', async () => {
    const { push } = await phone();
    await push('pay', to('notes', 'Changed how people pay'));
    expect(all('center-light')).toHaveLength(1);
    expect(all('center-flash')).toHaveLength(1);
    expect(within(all('center-told')[0]).getByText('From Pay form', HIDDEN)).toBeTruthy();
    expect(within(home()).queryByTestId('center-told')).toBeNull();
    await passes(520);
    expect(all('center-light')).toEqual([]);
    expect(all('center-told')).toHaveLength(1);
    await passes(2600);
    expect(all('center-told')).toEqual([]);
  });

  it('draws no card again while it moves', async () => {
    const { push } = await phone();
    await push('pay', to('notes', 'One'));
    drawnCards.mockClear();
    await passes(400);
    expect(drawnCards).not.toHaveBeenCalled();
  });

  it('goes to who gets what the person writes from the field', async () => {
    const env = await phone();
    await press(within(home()).getByTestId('center-target'));
    await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name: /^Pay form/ }));
    await fireEvent.changeText(within(home()).getByTestId('center-field'), 'Go on');
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Go on']);
    expect(within(all('center-told')[0]).getByText('From you', HIDDEN)).toBeTruthy();
    await env.push('pay', { from: { you: true }, to: {}, said: 'message', text: 'Go on' });
    expect(all('center-told')).toHaveLength(1);
  });

  it('is only written under a sheet, with nothing waiting when it closes', async () => {
    const { push } = await phone();
    await press(card('Broke it'));
    await push('pay', to('notes', 'One'));
    expect(all('center-light')).toEqual([]);
    await press(within(screen.getByTestId('center-panel')).getByRole('button', { name: 'Close' }));
    expect(all('center-light')).toEqual([]);
    expect(all('center-told')).toEqual([]);
    expect(all('center-arrow-line')).toHaveLength(1);
    expect(last()!.props.accessibilityLabel).toBe('Pay form to Release notes: One');
  });

  it('sent from a sheet, goes to its card as the sheet closes, without what others said meanwhile', async () => {
    const { push, prompts } = await phone();
    await press(card('Pay form'));
    const sheet = () => screen.getByTestId('center-panel');
    await fireEvent.changeText(within(sheet()).getByTestId('center-field'), 'Go on');
    await press(within(sheet()).getByRole('button', { name: 'Send' }));
    expect(prompts()).toEqual(['Go on']);
    await push('bad', to('notes', 'One'));
    expect(all('center-told')).toEqual([]);
    await press(within(sheet()).getByRole('button', { name: 'Close' }));
    expect(all('center-light')).toHaveLength(1);
    expect(within(all('center-told')[0]).getByText('From you', HIDDEN)).toBeTruthy();
    expect(within(all('center-told')[0]).getByText('Go on', HIDDEN)).toBeTruthy();
  });

  it('answered in a sheet, goes to its card as the sheet closes by itself', async () => {
    const env = await phone([of('ask', 'Asks'), ...SESSIONS()]);
    await act(async () => env.host.conversation('ask').ask({ id: 'q1', method: 'select', title: 'Publish?', options: ['Yes', 'No'] }));
    await pump();
    await press(card('Asks'));
    await passes(600);
    await press(within(screen.getByTestId('center-panel')).getAllByTestId('center-option')[0]);
    expect(screen.queryByTestId('center-panel')).toBeNull();
    expect(within(all('center-told')[0]).getByText('From you', HIDDEN)).toBeTruthy();
    expect(within(all('center-told')[0]).getByText('Yes', HIDDEN)).toBeTruthy();
  });

  it('is there at once with reduced motion: the line, who gets it and the note', async () => {
    reducedMotion.mockReturnValue(true);
    const { push } = await phone();
    await push('pay', to('notes', 'One'));
    expect(all('center-light')).toEqual([]);
    expect(all('center-light-line').length).toBeGreaterThan(0);
    for (const id of ['center-flash', 'center-told']) expect(all(id)).toHaveLength(1);
    const flash = StyleSheet.flatten((all('center-flash')[0].props as { style: object }).style) as { opacity?: number };
    expect(flash.opacity).toBe(1);
  });
});

describe('the map as it changes', () => {
  it('shows a new card in its place by opacity, and the ones under it go there', async () => {
    const { host } = await phone();
    const before = wrapperOf('Broke it').transform;
    await act(async () => host.setSessions([host.sessions[0], of('new', 'Fresh one'), ...host.sessions.slice(1)]));
    await pump();
    expect(wrapperOf('Fresh one').opacity).toBeLessThan(0.9);
    await passes(450);
    expect(wrapperOf('Fresh one').opacity).toBe(1);
    expect(wrapperOf('Broke it').transform).not.toEqual(before);
  });

  it('goes on from where it is when something else changes on the way', async () => {
    const { host } = await phone();
    const y = () => (wrapperOf('Broke it').transform as { translateY: number }[])[0].translateY;
    const add = async (id: string) => {
      await act(async () => host.setSessions([host.sessions[0], of(id, `Fresh ${id}`), ...host.sessions.slice(1)]));
      await pump();
    };
    const start = y();
    await add('one');
    await passes(60);
    const onTheWay = y();
    expect(onTheWay).toBeGreaterThan(start);
    expect(onTheWay).toBeLessThan(start + 68);
    await add('two');
    expect(y()).toBeGreaterThanOrEqual(onTheWay);
    expect(y()).toBeLessThan(start + 136);
    await passes(450);
    expect(y()).toBeCloseTo(start + 136);
  });

  it('breathes only in the cards at work that are seen, and in none under a sheet', async () => {
    await phone(Array.from({ length: 20 }, (_, i) => of(`w${i}`, `Work ${i}`)));
    const breathing = () => all('center-breathes').length;
    const scroll = within(home()).getByTestId('center-scroll');
    const at = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y }, layout: { x: 0, y: 0, width: 390, height: 300 } } });
    await fireEvent(scroll, 'layout', at(0));
    const few = breathing();
    expect(few).toBeGreaterThan(0);
    expect(few).toBeLessThan(8);
    await fireEvent(scroll, 'momentumScrollEnd', at(1e6));
    expect(breathing()).toBe(0);
    await fireEvent(scroll, 'momentumScrollEnd', at(0));
    expect(breathing()).toBe(few);
    await press(card('Work 0'));
    expect(breathing()).toBe(0);
  });

  it('goes there at once with reduced motion', async () => {
    reducedMotion.mockReturnValue(true);
    const { host } = await phone();
    await act(async () => host.setSessions([host.sessions[0], of('new', 'Fresh one'), ...host.sessions.slice(1)]));
    await pump();
    expect(wrapperOf('Fresh one').opacity).toBe(1);
  });
});

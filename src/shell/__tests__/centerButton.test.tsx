import { NavigationContext } from '@react-navigation/native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AppState, Dimensions, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { Letters } from '../../center/live/letters';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { bench, press, s } from '../../testing/center/testBench';
import { pump } from '../../testing/relayHarness';
import { fakeBack } from '../../testing/shell/testBack';
import { PHONE, restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { colors } from '../../theme';
import { cover } from '../../ui/covers';
import { CenterButton } from '../CenterButton';
import { TopBar, type TopBarProps } from '../TopBar';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));

const reducedMotion = Reanimated.useReducedMotion as jest.Mock;
type Props = Record<string, unknown>;
type Node = { props: Props; children?: readonly (Node | string)[] };

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
let uncover = () => undefined as void;
let states: ((state: string) => void)[] = [];
beforeEach(() => {
  back = fakeBack();
  states = [];
  reducedMotion.mockReturnValue(false);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
    states.push(fn);
    return { remove: () => void (states = states.filter((other) => other !== fn)) };
  }) as never);
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  jest.restoreAllMocks();
  resetLanguageForTest();
  await restoreWindow();
});

const of = (id: string, state: string, over: Partial<SessionEntry> = {}) => s(id, `Session ${id}`, state, { ...over, sessionFile: `/s/2026_pi-${id}.jsonl` } as Partial<SessionEntry>);
const passes = (ms: number) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const goes = (state: string) => act(async () => [...states].forEach((fn) => fn(state)));

async function shell(sessions: SessionEntry[], { width = PHONE.width, shown = sessions[0]?.id as string | null } = {}) {
  await setWindow(width);
  const env = await bench(sessions, { cards: true });
  stop = env.stop;
  const mounted = await env.mount();
  const show = async (id: string | null) => {
    await act(async () => (id ? mounted.store.open({ machineId: env.boxId, sessionId: id, title: `Session ${id}`, cwd: '/home/me/shop' }) : mounted.store.activate(null)));
    await pump();
  };
  if (shown) await show(shown);
  const says = async (id: string, ...messages: RelayMessage[]) => {
    await act(async () => env.host.tell(id, ...messages));
    await pump();
  };
  return { ...env, ...mounted, show, says };
}

const bar = () => within(screen.getByTestId('title-bar'));
const button = () => bar().getByTestId('center-button');
const named = () => button().props.accessibilityLabel as string;
const strokes = (node: Node): unknown[] => [...('stroke' in node.props ? [node.props.stroke] : []), ...(node.children ?? []).flatMap((c) => (typeof c === 'string' ? [] : strokes(c)))];
const animated = (testID: string) => {
  const { style, jestAnimatedStyle } = bar().getByTestId(testID).props as { style: object; jestAnimatedStyle?: { value: object } };
  return { ...(StyleSheet.flatten(style) as Props), ...jestAnimatedStyle?.value } as Props;
};
const edges = () =>
  Object.fromEntries(
    bar()
      .getAllByTestId(/^center-button-edge-/)
      .map((one) => (one.props as Props).testID as string)
      .map((id) => [id.replace('center-button-edge-', ''), animated(id).opacity as number]),
  );
const lit = () => {
  const [group] = Object.entries(edges()).find(([, opacity]) => opacity === 1) ?? [null];
  return group && { group, color: animated(`center-button-edge-${group}`).borderColor };
};
const pulse = () => animated('center-button-pulse').opacity as number;
const beat = () => (animated('center-button-pulse').transform as { scale: number }[])[0].scale;
const sampled = async (read: () => number, ms: number) => {
  const seen: number[] = [];
  for (let gone = 0; gone < ms; gone += 100) {
    seen.push(read());
    await passes(100);
  }
  return { least: Math.min(...seen), most: Math.max(...seen) };
};
const flash = () => bar().queryByTestId('center-button-flash');

const said = (kind: string, text = kind): RelayMessage => ({ id: text, from: { subagent: 't1', name: 'Reader' }, to: {}, said: kind, text });

describe('the Command center’s button in the title bar', () => {
  it.each([
    ['a phone', PHONE.width],
    ['a wide window', 1200],
  ])('is at the left, beside the workspace selector, on %s: 44 dp to the finger and the bar as tall as it was', async (_where, width) => {
    await shell([of('a', 'idle')], { width });
    const ids = bar().getAllByRole('button').map((one) => one.props.testID as string | undefined);
    expect(ids.slice(0, 2)).toEqual(['center-button', 'workspace-chip']);
    const { style, hitSlop } = button().props as { style: object; hitSlop?: { top: number; bottom: number } };
    const size = StyleSheet.flatten(style) as { width: number; height: number };
    const height = StyleSheet.flatten(screen.getByTestId('title-bar').props.style as object) as { minHeight: number };
    expect(height.minHeight).toBe(width === 1200 ? 36 : 44);
    expect(size.height).toBeLessThanOrEqual(height.minHeight);
    expect(size.width).toBeGreaterThanOrEqual(44);
    expect(size.height + (hitSlop?.top ?? 0) + (hitSlop?.bottom ?? 0)).toBeGreaterThanOrEqual(44);
    expect((bar().getByTestId('workspace-chip').props as { hitSlop: { left: number } }).hitSlop.left).toBe(0);
    expect(bar().queryByText('Command center')).toBeNull();
  });

  it.each([PHONE.width, 1200])('at %i dp shows the Center with the tabs left open, and says that it is what is shown', async (width) => {
    const { store } = await shell([of('a', 'idle')], { width });
    expect(button().props.accessibilityState).toMatchObject({ selected: false });
    await press(button());
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(store.snapshot()).toMatchObject({ active: null, tabs: { length: 1 } });
    expect(button().props.accessibilityState).toMatchObject({ selected: true });
    expect(strokes(button() as never)).toContain(colors.petal);
    await press(button());
    expect(screen.getByTestId('home')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(store.snapshot().active).not.toBeNull();
  });
});

describe('what goes on, on its border', () => {
  it('is the most urgent state, in the theme’s colours and in words, as the sessions change', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'waiting'), of('c', 'waiting'), of('d', 'error'), of('e', 'working')]);
    const settle = () => passes(320);
    await settle();
    expect(lit()).toEqual({ group: 'needs', color: colors.warning });
    expect(named()).toBe('Command center · 2 sessions need you');
    expect(within(button() as never).getByText('2')).toBeTruthy();
    await env.change('b', { state: 'idle' });
    expect(named()).toBe('Command center · 1 session needs you');
    await env.change('c', { state: 'idle' });
    await settle();
    expect(lit()).toEqual({ group: 'failed', color: colors.danger });
    expect(named()).toBe('Command center · 1 failed');
    expect(within(button() as never).queryByText(/\d/)).toBeNull();
    await env.change('d', null);
    await settle();
    expect(lit()).toEqual({ group: 'working', color: colors.accent });
    expect(named()).toBe('Command center · 1 working');
    await env.change('e', { state: 'idle' });
    await settle();
    expect(lit()).toEqual({ group: 'review', color: colors.success });
    expect(named()).toBe('Command center · 1 finished');
    await env.show('e');
    await settle();
    expect(lit()).toEqual({ group: 'paused', color: colors.faint });
    expect(named()).toBe('Command center · 4 idle');
  });

  it('is the plain button with no sessions', async () => {
    await shell([]);
    await passes(320);
    expect(lit()).toBeNull();
    expect(named()).toBe('Command center');
    expect(pulse()).toBe(1);
  });

  it('is said in Spanish too', async () => {
    setLanguageForTest('es');
    const env = await shell([of('a', 'idle'), of('b', 'working'), of('c', 'waiting')]);
    expect(named()).toBe('Command center · 1 sesión te necesita');
    await env.change('c', { state: 'working' });
    expect(named()).toBe('Command center · 2 trabajando');
  });

  it('changes colour through both, not at once', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'working')]);
    await passes(320);
    await env.change('b', { state: 'error' });
    const seen = await sampledEdges();
    expect(seen.some(({ working, failed }) => working > 0 && working < 1 && failed > 0 && failed < 1)).toBe(true);
    await passes(320);
    expect(edges()).toMatchObject({ working: 0, failed: 1 });
  });
});

async function sampledEdges() {
  const seen: Record<string, number>[] = [];
  for (let i = 0; i < 8; i++) {
    seen.push(edges());
    await passes(30);
  }
  return seen;
}

describe('its motion', () => {
  it('breathes as the working dot does while a session works, in a chat too, and rests after', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'working')]);
    const { least, most } = await sampled(pulse, 1500);
    expect(least).toBeLessThan(0.5);
    expect(least).toBeGreaterThanOrEqual(0.35);
    expect(most).toBeGreaterThan(0.9);
    expect(beat()).toBe(1);
    await env.change('b', { state: 'idle' });
    await passes(320);
    expect(await sampled(pulse, 400)).toEqual({ least: 1, most: 1 });
  });

  it('beats, whole in colour, while someone needs the person', async () => {
    await shell([of('a', 'idle'), of('b', 'working'), of('c', 'waiting')]);
    await passes(320);
    const { least, most } = await sampled(beat, 2600);
    expect(least).toBeLessThan(1.02);
    expect(most).toBeGreaterThan(1.08);
    expect(pulse()).toBe(1);
  });

  it('is none with reduced motion: the colour, at once, and the number', async () => {
    reducedMotion.mockReturnValue(true);
    const env = await shell([of('a', 'idle'), of('b', 'working')]);
    expect(lit()).toEqual({ group: 'working', color: colors.accent });
    expect(await sampled(pulse, 600)).toEqual({ least: 1, most: 1 });
    await env.says('b', said('result'));
    expect(flash()).toBeNull();
    await env.change('b', { state: 'waiting' });
    expect(lit()).toEqual({ group: 'needs', color: colors.warning });
    expect(within(button() as never).getByText('1')).toBeTruthy();
    expect(await sampled(beat, 600)).toEqual({ least: 1, most: 1 });
  });

  it.each([
    ['in the background', () => goes('background'), () => goes('active')],
    ['while a page covers the bar', () => press(screen.getByLabelText('Search')), () => act(async () => void back.press())],
    ['while a sheet covers it', () => act(async () => void (uncover = cover())), () => act(async () => uncover())],
  ])('stops %s, flashes nothing of then, and goes on after', async (_when, covers, shows) => {
    const env = await shell([of('a', 'idle'), of('b', 'working')]);
    const breathes = async () => expect((await sampled(pulse, 900)).least).toBeLessThan(0.8);
    await breathes();
    await covers();
    await passes(320);
    expect(await sampled(pulse, 500)).toEqual({ least: 1, most: 1 });
    await env.says('b', said('result'));
    expect(flash()).toBeNull();
    await shows();
    await pump();
    expect(flash()).toBeNull();
    await breathes();
  });
});

describe('a message', () => {
  it('flashes the icon once in its colour while a chat is shown, and says nothing', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'working')]);
    expect(screen.queryByTestId('home')).toBeNull();
    const name = named();
    await env.says('b', said('result'));
    expect(strokes(flash() as never)).toEqual(expect.arrayContaining([colors.success]));
    expect(animated('center-button-flash').opacity).toBe(0);
    expect(named()).toBe(name);
    expect(button().props.accessibilityLiveRegion).toBeUndefined();
    const { most } = await sampled(() => (flash() ? (animated('center-button-flash').opacity as number) : 0), 700);
    expect(most).toBeGreaterThan(0.5);
    await passes(700);
    expect(flash()).toBeNull();
    await passes(700);
    expect(flash()).toBeNull();
    expect(env.center.letters.snapshot().lights).toEqual([]);
  });

  it('flashes with the Center shown too', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'working')], { shown: null });
    await env.says('b', said('failure'));
    expect(strokes(flash() as never)).toEqual(expect.arrayContaining([colors.danger]));
  });

  it('flashes for what the person writes from the Center', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'working')], { shown: null });
    await act(async () => env.center.talk.choose({ machineId: env.boxId, sessionId: 'b', title: 'Session b' }));
    await fireEvent.changeText(within(screen.getByTestId('home')).getByTestId('center-field'), 'Go on');
    expect(flash()).toBeNull();
    await press(within(screen.getByTestId('home')).getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Go on']);
    expect(strokes(flash() as never)).toEqual(expect.arrayContaining([colors.petal]));
  });

  it('sent from a sheet lights its card as the sheet closes, and the button, covered then, flashes nothing', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'working')], { shown: null });
    const sheet = () => within(screen.getByTestId('center-panel'));
    await press(within(screen.getByTestId('home')).getAllByTestId('center-card')[0]);
    await fireEvent.changeText(sheet().getByTestId('center-field'), 'Go on');
    await press(sheet().getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Go on']);
    expect(flash()).toBeNull();
    await press(sheet().getByRole('button', { name: 'Close' }));
    expect(env.center.letters.snapshot().lights.map(({ message }) => message.text)).toEqual(['Go on']);
    expect(flash()).toBeNull();
  });

  it('goes on lighting the map with reduced motion, and leaves the button’s flash with nothing to time', async () => {
    reducedMotion.mockReturnValue(true);
    const env = await shell([of('a', 'idle'), of('b', 'working')], { shown: null });
    await env.says('b', { from: { you: true }, to: {}, said: 'message', text: 'Go on' });
    expect(env.center.letters.snapshot().lights).toHaveLength(1);
    expect(env.center.letters.flashes.snapshot()).toBeNull();
    expect(flash()).toBeNull();
  });

  it('doesn’t pile up: what comes during a flash waits, and only the last one flashes next', async () => {
    const env = await shell([of('a', 'idle'), of('b', 'working'), of('c', 'working'), of('d', 'working')]);
    await env.says('b', said('result'));
    await env.says('c', said('failure'));
    await env.says('d', said('question'));
    expect(bar().getAllByTestId('center-button-flash')).toHaveLength(1);
    expect(strokes(flash() as never)).toEqual(expect.arrayContaining([colors.success]));
    const colorsSeen = new Set<unknown>();
    for (let i = 0; i < 26; i++) {
      await passes(100);
      if (flash()) strokes(flash() as never).filter((c) => typeof c === 'string' && c !== 'none').forEach((c) => colorsSeen.add(c));
    }
    expect([...colorsSeen]).toEqual([colors.success, colors.warning]);
    expect(flash()).toBeNull();
  });
});

describe('a message that was there before', () => {
  const button = (letters: Letters, key = 'one', onScreen = true) => (
    <CenterButton key={key} tells={{ group: null, count: 0, moves: null }} letters={letters} shown={false} onScreen={onScreen} onShow={() => undefined} />
  );
  const tells = (letters: Letters, text: string, key = 'k') => act(async () => letters.wrote({ key, title: `Session ${key}` }, text));
  const flashed = () => screen.queryByTestId('center-button-flash');

  it('isn’t flashed when the button is first shown; the next one is', async () => {
    const letters = new Letters();
    letters.look(() => true);
    letters.watch(true);
    letters.wrote({ key: 'k', title: 'Session k' }, 'Before');
    expect(letters.snapshot().lights).toHaveLength(1);
    await render(button(letters));
    expect(flashed()).toBeNull();
    await passes(50);
    expect(flashed()).toBeNull();
    await tells(letters, 'After', 'other');
    expect(flashed()).toBeTruthy();
    await act(async () => letters.watch(false));
  });

  it('isn’t flashed again by a button made again while it flashes', async () => {
    const letters = new Letters();
    const { rerender } = await render(button(letters));
    await tells(letters, 'Once');
    expect(flashed()).toBeTruthy();
    await rerender(button(letters, 'two'));
    expect(flashed()).toBeNull();
    await passes(50);
    expect(flashed()).toBeNull();
    await tells(letters, 'Twice');
    expect(flashed()).toBeTruthy();
  });

  it('isn’t flashed again when the button is seen again', async () => {
    const letters = new Letters();
    const { rerender } = await render(button(letters));
    await tells(letters, 'Once');
    await rerender(button(letters, 'one', false));
    await rerender(button(letters));
    await passes(50);
    expect(flashed()).toBeNull();
  });

  it('isn’t flashed at the app’s start, nor with the first list of a connection that came back', async () => {
    const told = { messages: [said('result', 'old')] } as unknown as Partial<SessionEntry>;
    const env = await shell([of('a', 'idle'), of('b', 'working', told)]);
    expect(flash()).toBeNull();
    env.host.sessions = [of('a', 'idle'), of('b', 'working', { messages: [said('result', 'meanwhile')] } as unknown as Partial<SessionEntry>)];
    await act(async () => env.host.dropAll());
    await pump();
    await act(async () => env.clock.advance(60_000));
    await pump();
    expect(env.fleet.client(env.boxId)!.state).toBe('connected');
    expect(env.center.letters.snapshot().latest?.message.text).toBe('meanwhile');
    expect(flash()).toBeNull();
    await env.says('b', said('failure', 'new'));
    expect(flash()).toBeTruthy();
  });
});

describe('the selector’s room beside it', () => {
  const nothing = () => undefined;
  const at = async (width: number, fontScale: number, over: Partial<TopBarProps> = {}) => {
    const size = { width, height: 640, scale: 2, fontScale };
    await act(async () => Dimensions.set({ window: size, screen: size }));
    await render(
      <NavigationContext.Provider value={undefined}>
        <TopBar
          top={0}
          name="gentlenative"
          elsewhere="needs"
          unread={7}
          files
          center={{ tells: { group: 'needs', count: 120, moves: 'beats' }, shown: false, onScreen: true, onShow: nothing }}
          onChip={nothing}
          onFiles={nothing}
          onNotices={nothing}
          onPalette={nothing}
          onMenu={nothing}
          {...over}
        />
      </NavigationContext.Provider>,
    );
  };
  const flat = (node: Node) => StyleSheet.flatten(node.props.style as object) as Record<string, number>;
  const parts = () => {
    const chip = screen.getByTestId('workspace-chip') as unknown as Node;
    const drawn = (chip.children ?? []).filter((c): c is Node => typeof c !== 'string');
    const name = drawn.findIndex((c) => c.children?.includes('gentlenative'));
    return drawn.map((c, i) => (i === name ? 'name' : c.props.testID === 'chip-elsewhere' ? 'dot' : i < name ? 'folder' : 'chevron'));
  };
  const roomForName = (width: number) => {
    const whole = screen.getByTestId('title-bar') as unknown as Node;
    const chip = screen.getByTestId('workspace-chip') as unknown as Node;
    const kids = (node: Node) => (node.children ?? []).filter((c): c is Node => typeof c !== 'string');
    const beside = kids(whole).filter((c) => c !== chip).reduce((sum, c) => sum + (flat(c).width ?? 0), 0);
    const { paddingLeft, paddingRight, gap, borderWidth, flexShrink } = flat(chip);
    expect(flexShrink).toBe(1);
    const name = kids(chip).find((c) => c.children?.includes('gentlenative'))!;
    const rest = kids(chip).filter((c) => c !== name);
    const inside = rest.reduce((sum, c) => sum + (flat(c)?.width ?? 12), 0) + gap * rest.length + paddingLeft + paddingRight + 2 * borderWidth;
    return width - (flat(whole).paddingLeft ?? 0) - (flat(whole).paddingRight ?? 0) - beside - inside;
  };

  it.each([
    [320, 1, 48],
    [320, 2, 72],
    [360, 1, 48],
    [360, 2, 72],
    [412, 1, 48],
    [412, 2, 72],
  ])('at %i dp with the system’s text at %d is %d dp for the name at least', async (width, fontScale, least) => {
    await at(width, fontScale);
    expect(roomForName(width)).toBeGreaterThanOrEqual(least);
  });

  it('is kept at 320 dp with pages open too, and nothing leaves the bar', async () => {
    await at(320, 1, { pages: 2, onPages: nothing });
    expect(roomForName(320)).toBeGreaterThanOrEqual(48);
    for (const label of [/^Notifications/, 'Search', 'Menu', 'Open or manage browser pages']) expect(screen.getByLabelText(label)).toBeTruthy();
  });

  it('counts the music button once it shows', async () => {
    await at(360, 1, { music: { capabilities: {}, exec: async () => Promise.reject(new Error('no player')), browse: async () => Promise.reject(new Error('no folder')) } as never });
    expect(parts()).toEqual(['folder', 'name', 'dot', 'chevron']);
    await fireEvent(screen.getByTestId('music-slot'), 'layout', { nativeEvent: { layout: { width: 40 } } });
    expect(parts()).toEqual(['name', 'dot', 'chevron']);
  });

  it.each<[number, number, string[]]>([
    [412, 0, ['folder', 'name', 'dot', 'chevron']],
    [320, 0, ['name', 'dot', 'chevron']],
    [328, 2, ['name', 'dot']],
    [320, 2, ['name']],
  ])('at %i dp with %i pages gives way the folder’s icon, then the chevron, and last the dot of a session elsewhere, which it always says in words', async (width, pages, left) => {
    await at(width, 1, { pages, onPages: nothing });
    expect(parts()).toEqual(left);
    expect(roomForName(width)).toBeGreaterThanOrEqual(48);
    expect(screen.getByTestId('workspace-chip').props.accessibilityLabel).toBe('Switch workspace · an agent in another one needs you');
  });

  it('has both icons at 320 dp when no session elsewhere needs the dot', async () => {
    await at(320, 1, { elsewhere: null });
    expect(parts()).toEqual(['folder', 'name', 'chevron']);
  });

  it('is the window’s: in the shell nothing at the sides makes the bar narrower than it', async () => {
    await shell([of('a', 'idle')]);
    const sides = /^(padding|margin|border)?(Left|Right|Start|End|Horizontal|Width)?$|^(left|right|start|end|width|maxWidth|padding|margin)$/;
    for (let node = screen.getByTestId('title-bar').parent; node; node = node.parent) {
      const style = (StyleSheet.flatten(node.props.style as object) ?? {}) as Props;
      expect(Object.keys(style).filter((key) => sides.test(key))).toEqual([]);
    }
  });
});

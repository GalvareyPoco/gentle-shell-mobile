import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, Keyboard, View } from 'react-native';

import { FakeClock } from '../../testing/fakeClock';
import { lastWebView, pageMessage } from '../../testing/webviewMock';
import { HARDENED_WEBVIEW } from '../../ui/SandboxedHtml';
import { SCENE_CSP } from '../../scenes';
import { t } from '../../i18n';
import { MemoryStorage } from '../../machines/store';
import { applyAppearance, DEFAULT_APPEARANCE, setStyle, type Appearance } from '../appearance';
import { FIRST_FRAME_MS, IDLE_MS, QUIET_MS, SceneBackdrop, STATS_EVERY_MS, useIdleRest } from '../SceneBackdrop';

/** A touchable area with the backdrop behind it, resting as the shell's does. */
function Area({ clock }: { clock: FakeClock }) {
  const { idle, touched } = useIdleRest(clock);
  return (
    <View testID="area" onTouchStart={touched}>
      <SceneBackdrop scene="aurora" idle={idle} clock={clock} />
    </View>
  );
}

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));

let appState: (state: string) => void;
let reduceMotion: (on: boolean) => void;
let reducedAtStart = false;
const keyboard: Record<string, () => void> = {};

beforeEach(() => {
  reducedAtStart = false;
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
    appState = fn;
    return { remove: () => undefined };
  }) as unknown as typeof AppState.addEventListener);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => Promise.resolve(reducedAtStart));
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, fn: (on: boolean) => void) => {
    reduceMotion = fn;
    return { remove: () => undefined };
  }) as unknown as typeof AccessibilityInfo.addEventListener);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, fn: () => void) => {
    keyboard[event] = fn;
    return { remove: () => undefined };
  }) as unknown as typeof Keyboard.addListener);
});
afterEach(() => {
  jest.restoreAllMocks();
  applyAppearance(DEFAULT_APPEARANCE);
});

/** The last control the app sent the page. */
function lastSet() {
  const calls = lastWebView().injected.filter((c) => c.startsWith('window.__gn'));
  const last = calls[calls.length - 1];
  return last ? JSON.parse(/window\.__gn\((.*)\);true;$/.exec(last)![1]) : null;
}

async function shown(props: Partial<Parameters<typeof SceneBackdrop>[0]> = {}, appearance: Partial<Appearance> = {}) {
  applyAppearance({ ...DEFAULT_APPEARANCE, ...appearance });
  const result = await render(<SceneBackdrop scene="aurora" {...props} />);
  await act(async () => undefined);
  return result;
}

/** The layer is hidden from accessibility, so queries must look at hidden elements too. */
const HIDDEN = { includeHiddenElements: true };

const ready = async () => act(async () => pageMessage({ type: 'ready', scene: 'aurora' }));

describe('SceneBackdrop', () => {
  it('runs the scene page in a hardened, transparent, untouchable WebView hidden from accessibility', async () => {
    await shown();
    const view = lastWebView().props;
    for (const [key, value] of Object.entries(HARDENED_WEBVIEW)) expect(view[key]).toEqual(value);
    expect(view.javaScriptEnabled).toBe(true);
    expect(view.source.html).toContain(`content="${SCENE_CSP}"`);
    expect(view.source.html).toContain('SCENES');
    expect(view.focusable).toBe(false);
    expect(view.scrollEnabled).toBe(false);
    expect(view.style).toMatchObject({ backgroundColor: 'transparent' });
    expect(view.onShouldStartLoadWithRequest({ url: 'https://example.com', isTopFrame: true })).toBe(false);
    const layer = screen.getByTestId('scene-backdrop', HIDDEN);
    expect(layer.props.pointerEvents).toBe('none');
    expect(layer.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(layer.props.accessibilityElementsHidden).toBe(true);
  });

  it('starts the page with the stored motion, then sends it again once the page is ready', async () => {
    await shown({}, { sceneMotion: 'calm' });
    const settings = JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(lastWebView().props.source.html)![1]);
    expect(settings).toMatchObject({ name: 'aurora', motion: 'calm', moving: true });
    expect(lastSet()).toBeNull();
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'calm', moving: true });
  });

  it('follows backdropMotion live: Still holds the scene on one frame', async () => {
    await shown();
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, sceneMotion: 'fluid' }));
    expect(lastSet()).toEqual({ type: 'set', motion: 'fluid', moving: true });
    await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, sceneMotion: 'still' }));
    expect(lastSet()).toEqual({ type: 'set', motion: 'still', moving: false });
  });

  it('pauses while the app is in the background and resumes when it is back', async () => {
    await shown();
    await ready();
    await act(async () => appState('background'));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => appState('active'));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
  });

  it('holds still with reduced motion, from the start and when it is turned on', async () => {
    reducedAtStart = true;
    await shown();
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => reduceMotion(false));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await act(async () => reduceMotion(true));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
  });

  it('runs nothing when decorations are hidden', async () => {
    await shown({}, { decorations: 'hidden' });
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
    await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE }));
    expect(screen.getByTestId('scene-backdrop', HIDDEN)).toBeTruthy();
    await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, decorations: 'hidden' }));
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
  });

  it('runs nothing for a scene that is not bundled', async () => {
    await shown({ scene: 'not-a-scene' });
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
  });

  it('keeps moving while the agent works when animate while you work is on (the default)', async () => {
    await shown({ working: true });
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await act(async () => keyboard.keyboardDidShow());
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
  });

  it('with animate while you work off, holds still while the agent works or the keyboard is up, until 5 s after', async () => {
    const clock = new FakeClock();
    const view = await shown({ working: true, clock }, { animateWhileWorking: false });
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => view.rerender(<SceneBackdrop scene="aurora" working={false} clock={clock} />));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => clock.advance(QUIET_MS - 1));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => clock.advance(1));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await act(async () => keyboard.keyboardDidShow());
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => keyboard.keyboardDidHide());
    await act(async () => clock.advance(QUIET_MS));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    expect(QUIET_MS).toBe(5000);
  });

  it('a renderer restart gets the motion and pause of now once its page is ready', async () => {
    await shown();
    await ready();
    const first = lastWebView();
    await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, sceneMotion: 'fluid' }));
    await act(async () => appState('background'));
    await act(async () => first.props.onRenderProcessGone());
    const second = lastWebView();
    expect(second).not.toBe(first);
    expect(lastSet()).toBeNull();
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'fluid', moving: false });
    await act(async () => appState('active'));
    expect(lastSet()).toEqual({ type: 'set', motion: 'fluid', moving: true });
  });

  it('makes the page again when the theme’s colors, light flag or code font change', async () => {
    const view = await shown();
    const settings = () => JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(lastWebView().props.source.html)![1]);
    expect(settings().theme).toMatchObject({ bg: '#060407', light: false });
    await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Cloud Drift', codeFont: 'serif' }));
    await act(async () => view.rerender(<SceneBackdrop scene="aurora" />));
    expect(settings().theme).toMatchObject({ bg: '#D8ECFA', light: true });
    expect(settings().fontFamily).toBe('"serif", monospace');
  });

  it('draws the glyphs in the bundled DejaVu Sans Mono while the code font is the default (ui.rs mono)', async () => {
    await shown();
    const settings = JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(lastWebView().props.source.html)![1]);
    expect(settings.fontFamily).toBe('"DejaVu Sans Mono", monospace');
  });

  it('sizes the cell by the scene scale setting (Middle by default) unless told another, and makes the page again for a new one', async () => {
    const view = await shown();
    const settings = () => JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(lastWebView().props.source.html)![1]);
    expect(settings().cellScale).toBe('middle');
    const first = lastWebView().props.source.html;
    await act(async () => view.rerender(<SceneBackdrop scene="aurora" cellScale="fixed22" />));
    expect(settings().cellScale).toBe('fixed22');
    expect(lastWebView().props.source.html).not.toBe(first);
  });

  it('a live scene scale change makes the page again with the new scale, and the rebuilt page’s ready and stats are taken', async () => {
    const onStats = jest.fn();
    await shown({ onStats });
    const settings = () => JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(lastWebView().props.source.html)![1]);
    await ready();
    await act(async () => pageMessage({ type: 'stats', frames: 1, average: 2, worst: 2, totalAverage: 5, totalWorst: 5, interval: 50 }));
    expect(onStats).toHaveBeenCalledTimes(1);
    const first = lastWebView().props.source.html;
    await act(async () => setStyle(new MemoryStorage(), { sceneScale: 'desktop' }));
    expect(settings()).toMatchObject({ name: 'aurora', cellScale: 'desktop' });
    expect(lastWebView().props.source.html).not.toBe(first);
    // The rebuilt page waits for its own ready.
    await act(async () => pageMessage({ type: 'stats', frames: 1, average: 3, worst: 3, totalAverage: 6, totalWorst: 6, interval: 50 }));
    expect(onStats).toHaveBeenCalledTimes(1);
    await act(async () => lastWebView().props.onLoadStart());
    await ready();
    await act(async () => pageMessage({ type: 'stats', frames: 1, average: 4, worst: 4, totalAverage: 7, totalWorst: 7, interval: 50 }));
    expect(onStats).toHaveBeenLastCalledWith({ frames: 1, average: 4, worst: 4, totalAverage: 7, totalWorst: 7, interval: 50 });
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
  });

  it('a ready heard before its page’s load start still lets the stats through (react-native-webview 14 sends the load start on its own channel)', async () => {
    const onStats = jest.fn();
    await shown({ onStats });
    await ready();
    await act(async () => lastWebView().props.onLoadStart());
    await act(async () => pageMessage({ type: 'stats', frames: 1, average: 2, worst: 2, totalAverage: 5, totalWorst: 5, interval: 50 }));
    expect(onStats.mock.calls).toEqual([[{ frames: 1, average: 2, worst: 2, totalAverage: 5, totalWorst: 5, interval: 50 }]]);
  });

  it('paints the theme’s sky and veil and runs at its speed and cell size', async () => {
    await shown({ sky: ['#102030', '#405060'], veil: 0.35, speed: 2, cell: 30 });
    const html = lastWebView().props.source.html as string;
    expect(html).toContain('<div id="gn-sky"></div>');
    expect(html).toContain('<div id="gn-veil"></div>');
    expect(JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(html)![1])).toMatchObject({ speed: 2, cell: 30 });
  });

  it('rests when idle (no input for two minutes)', async () => {
    const view = await shown();
    await ready();
    await act(async () => view.rerender(<SceneBackdrop scene="aurora" idle />));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => view.rerender(<SceneBackdrop scene="aurora" />));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
  });

  it('rests after two minutes without a touch or the keyboard, and moves again at the next one (mod.rs IDLE)', async () => {
    const clock = new FakeClock();
    applyAppearance(DEFAULT_APPEARANCE);
    await render(<Area clock={clock} />);
    await act(async () => undefined);
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await act(async () => clock.advance(IDLE_MS - 1000));
    await act(async () => fireEvent(screen.getByTestId('area'), 'touchStart'));
    await act(async () => clock.advance(IDLE_MS - 1));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await act(async () => clock.advance(1));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => fireEvent(screen.getByTestId('area'), 'touchStart'));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await act(async () => clock.advance(IDLE_MS));
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: false });
    await act(async () => keyboard.keyboardDidShow());
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    expect(IDLE_MS).toBe(120_000);
  });

  it('says so when its renderer restarts give up, instead of waiting', async () => {
    const onError = jest.fn();
    await shown({ onError });
    for (let i = 0; i < 4; i++) await act(async () => lastWebView().props.onRenderProcessGone());
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
    expect(onError.mock.calls).toEqual([[t('native.scene.gave_up')]]);
  });

  it('says so when no first frame comes within the bound, counting only while the app is in front', async () => {
    const clock = new FakeClock();
    const onError = jest.fn();
    await shown({ onError, clock });
    await ready();
    await act(async () => clock.advance(FIRST_FRAME_MS - 1000));
    await act(async () => appState('background'));
    await act(async () => clock.advance(60_000));
    expect(onError).not.toHaveBeenCalled();
    await act(async () => appState('active'));
    await act(async () => clock.advance(FIRST_FRAME_MS - 1));
    expect(onError).not.toHaveBeenCalled();
    await act(async () => clock.advance(1));
    expect(onError.mock.calls).toEqual([[t('native.scene.no_frame', { seconds: FIRST_FRAME_MS / 1000 })]]);
    expect(FIRST_FRAME_MS).toBe(15_000);
  });

  it('without a clock, times the first frame on the system’s timers', async () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    await shown();
    await ready();
    expect(set).toHaveBeenCalledWith(expect.any(Function), FIRST_FRAME_MS);
  });

  it('without a clock, the rest waits on the system’s timers', async () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    function Resting() {
      useIdleRest();
      return null;
    }
    await render(<Resting />);
    expect(set).toHaveBeenCalledWith(expect.any(Function), IDLE_MS);
  });

  it('a first frame in time is no error', async () => {
    const clock = new FakeClock();
    const onError = jest.fn();
    await shown({ onError, clock });
    await ready();
    await act(async () => pageMessage({ type: 'stats', frames: 1, average: 2, worst: 2, totalAverage: 5, totalWorst: 5, interval: 50 }));
    await act(async () => clock.advance(FIRST_FRAME_MS * 4));
    expect(onError).not.toHaveBeenCalled();
  });

  it('takes one ready per page, for its own scene, one error, and stats no more than once a second', async () => {
    const clock = new FakeClock();
    const onReady = jest.fn();
    const onStats = jest.fn();
    const onError = jest.fn();
    await shown({ onReady, onStats, onError, clock });
    // A ready naming another scene is not this page's.
    await act(async () => pageMessage({ type: 'ready', scene: 'petals' }));
    expect(onReady).not.toHaveBeenCalled();
    expect(lastSet()).toBeNull();
    await ready();
    await ready();
    expect(onReady.mock.calls).toEqual([['aurora']]);
    const sets = lastWebView().injected.length;
    await act(async () => {
      for (let i = 0; i < 1000; i++) pageMessage({ type: 'stats', frames: 1, average: 2, worst: 2, totalAverage: 5, totalWorst: 5, interval: 50 });
    });
    expect(onStats).toHaveBeenCalledTimes(1);
    await act(async () => clock.advance(STATS_EVERY_MS));
    await act(async () => pageMessage({ type: 'stats', frames: 2, average: 3, worst: 3, totalAverage: 6, totalWorst: 6, interval: 50 }));
    expect(onStats).toHaveBeenCalledTimes(2);
    expect(STATS_EVERY_MS).toBe(1000);
    await act(async () => pageMessage({ type: 'error', message: 'Error: one' }));
    await act(async () => pageMessage({ type: 'error', message: 'Error: two' }));
    expect(onError.mock.calls).toEqual([['Error: one']]);
    expect(lastWebView().injected.length).toBe(sets);
  });

  it('passes on only the page’s allowed messages', async () => {
    const onReady = jest.fn();
    const onStats = jest.fn();
    const onError = jest.fn();
    await shown({ onReady, onStats, onError });
    await ready();
    await act(async () => pageMessage({ type: 'stats', frames: 3, average: 2.5, worst: 4, totalAverage: 42.5, totalWorst: 44, interval: 50 }));
    await act(async () => pageMessage({ type: 'link', url: 'https://example.com' }));
    await act(async () => pageMessage({ type: 'stats', frames: 3, average: 2.5, worst: 4, totalAverage: 42.5, totalWorst: 44, interval: 50, extra: 1 }));
    // The old shape, without the totals, is not taken either.
    await act(async () => pageMessage({ type: 'stats', frames: 3, average: 2.5, worst: 4, interval: 50 }));
    await act(async () => pageMessage({ type: 'error', message: 'Error: broken' }));
    expect(onReady).toHaveBeenCalledWith('aurora');
    expect(onStats.mock.calls).toEqual([[{ frames: 3, average: 2.5, worst: 4, totalAverage: 42.5, totalWorst: 44, interval: 50 }]]);
    expect(onError.mock.calls).toEqual([['Error: broken']]);
  });
});

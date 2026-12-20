import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';

import { liveStyle, setStyle } from '../../theme/appearance';
import { MemoryStorage } from '../../machines/store';
import type { SessionControls } from '../controls';
import { EFFORT_MOTION, EffortSheet, effortFillWidth, effortGeometry, effortGlide, effortKnobLeft, effortStopAt } from '../sheets/EffortSheet';
import { endSurge, surgeLevel, surgeNow } from '../surge';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { pump } from '../../testing/relayHarness';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

function fakeControls(refuse: string[] = []) {
  const asked: string[] = [];
  const controls = {
    listLevels: async () => LEVELS,
    setLevel: async (level: string) => {
      asked.push(level);
      if (refuse.includes(level)) throw new Error(`no ${level}`);
    },
  } as unknown as SessionControls;
  return { controls, asked };
}

async function openSheet(refuse: string[] = []) {
  const fake = fakeControls(refuse);
  await render(<EffortSheet controls={fake.controls} current="medium" onClose={() => undefined} />);
  await pump();
  return fake;
}

const at = (pageX: number, pageY = 10) => ({ nativeEvent: { pageX, pageY, locationX: pageX, locationY: pageY, touches: [], changedTouches: [], identifier: 1, target: 1, timestamp: 0 } });

afterEach(async () => {
  const now = surgeNow();
  if (now) endSurge(now.run);
  await setStyle(new MemoryStorage(), { hideThinking: false });
  resetLanguageForTest();
});

describe('the effort card’s thinking row (effort.rs `thinking_switch`)', () => {
  it('says the desktop’s words and shows the Appearance setting, Show by default', async () => {
    await openSheet();
    const card = screen.getByLabelText('Effort sheet');
    expect(within(card).getByText('Thinking in the chat')).toBeTruthy();
    expect(within(card).getByText('Only what you see; the effort stays.')).toBeTruthy();
    const row = within(card).getByLabelText('Thinking in the chat');
    expect(row.props.accessibilityRole).toBe('tablist');
    expect(within(row).getByRole('tab', { name: 'Show', selected: true })).toBeTruthy();
    expect(within(row).getByRole('tab', { name: 'Hide', selected: false })).toBeTruthy();
  });

  it('hiding it here sets Appearance’s `hideThinking`, and a change there shows here at once', async () => {
    await openSheet();
    await fireEvent.press(screen.getByRole('tab', { name: 'Hide' }));
    await pump();
    expect(liveStyle().hideThinking).toBe(true);
    expect(screen.getByRole('tab', { name: 'Hide', selected: true })).toBeTruthy();
    // Appearance (or anything else) sets it back: the row follows.
    await act(async () => setStyle(new MemoryStorage(), { hideThinking: false }));
    expect(screen.getByRole('tab', { name: 'Show', selected: true })).toBeTruthy();
  });

  it('is in Spanish with the desktop’s Spanish words', async () => {
    await act(async () => setLanguageForTest('es'));
    await openSheet();
    expect(screen.getByText('Pensamiento en el chat')).toBeTruthy();
    expect(screen.getByText('Solo cambia lo que ves; el esfuerzo se mantiene.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Ocultar' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Mostrar', selected: true })).toBeTruthy();
  });
});

describe('dragging across the slider (effort.rs `effort_slider` zones)', () => {
  it('a stop is the zone between the midpoints around it', () => {
    const { stops } = effortGeometry(LEVELS, 'off', 286);
    expect(effortStopAt(stops, 0)).toBe(0);
    expect(effortStopAt(stops, stops[0])).toBe(0);
    expect(effortStopAt(stops, (stops[2] + stops[3]) / 2 - 0.5)).toBe(2);
    expect(effortStopAt(stops, (stops[2] + stops[3]) / 2 + 0.5)).toBe(3);
    expect(effortStopAt(stops, 286)).toBe(6);
    expect(effortStopAt(stops, 900)).toBe(6);
    expect(effortStopAt(stops, -40)).toBe(0);
  });

  it('a sideways drag sets each level it crosses, one stop at a time', async () => {
    const { asked } = await openSheet();
    const track = screen.getByTestId('effort-track');
    const { stops } = effortGeometry(LEVELS, 'medium', 286);
    await act(async () => void track.props.onStartShouldSetResponderCapture(at(stops[3])));
    // A small move is not a drag yet.
    expect(track.props.onMoveShouldSetResponderCapture(at(stops[3] + 3))).toBe(false);
    expect(track.props.onMoveShouldSetResponderCapture(at(stops[3] + 20, 12))).toBe(true);
    await act(async () => void track.props.onResponderGrant(at(stops[3] + 20, 12)));
    await act(async () => void track.props.onResponderMove(at(stops[4])));
    await pump();
    await act(async () => void track.props.onResponderMove(at(stops[4] + 4)));
    await act(async () => void track.props.onResponderMove(at(stops[6])));
    await pump();
    await act(async () => void track.props.onResponderRelease(at(stops[6])));
    await pump();
    expect(asked).toEqual(['high', 'max']);
    expect(screen.getByTestId('effort-level').props.children).toBe('max');
    // Once it drags it keeps the touch: the sheet's scroll can't take it mid-drag.
    expect(track.props.onResponderTerminationRequest()).toBe(false);
  });

  it('a vertical move is the sheet’s scroll, never a drag', async () => {
    const { asked } = await openSheet();
    const track = screen.getByTestId('effort-track');
    await act(async () => void track.props.onStartShouldSetResponderCapture(at(100, 10)));
    expect(track.props.onMoveShouldSetResponderCapture(at(108, 60))).toBe(false);
    // A touch never claims the track on its own: a tap goes to the stop under it.
    expect(track.props.onStartShouldSetResponderCapture(at(100, 10))).toBe(false);
    expect(asked).toEqual([]);
  });

  it('a diagonal move more up or down than sideways is the sheet’s scroll, even past the slop', async () => {
    const { asked } = await openSheet();
    const track = screen.getByTestId('effort-track');
    await act(async () => void track.props.onStartShouldSetResponderCapture(at(100, 10)));
    // |dx| 12 > the 8 px slop, but |dy| 30 > |dx|: not a drag.
    expect(track.props.onMoveShouldSetResponderCapture(at(112, 40))).toBe(false);
    expect(track.props.onMoveShouldSetResponderCapture(at(88, -20))).toBe(false);
    // As far up or down as sideways is not a drag either; more sideways is.
    expect(track.props.onMoveShouldSetResponderCapture(at(112, 22))).toBe(false);
    expect(track.props.onMoveShouldSetResponderCapture(at(112, 21))).toBe(true);
    expect(asked).toEqual([]);
  });

  it('maps the finger through the track’s place on screen, not the screen’s left edge', async () => {
    const proto = (View as unknown as { prototype: { measure: unknown } }).prototype;
    const measure = proto.measure;
    // The track 286 wide, 100 px in from the screen's left edge.
    proto.measure = (cb: (...a: number[]) => void) => cb(0, 0, 286, 40, 100, 50);
    try {
      const { asked } = await openSheet();
      const track = screen.getByTestId('effort-track');
      const { stops } = effortGeometry(LEVELS, 'medium', 286);
      await act(async () => void track.props.onStartShouldSetResponderCapture(at(100 + stops[3])));
      await act(async () => void track.props.onResponderGrant(at(100 + stops[5])));
      await pump();
      await act(async () => void track.props.onResponderMove(at(100 + stops[1])));
      await pump();
      expect(asked).toEqual(['xhigh', 'minimal']);
      expect(screen.getByTestId('effort-level').props.children).toBe('minimal');
    } finally {
      proto.measure = measure;
    }
  });

  it('a tap on a stop still sets it', async () => {
    const { asked } = await openSheet();
    await fireEvent.press(screen.getByTestId('effort-stop-low'));
    await pump();
    expect(asked).toEqual(['low']);
    expect(screen.getByTestId('effort-level').props.children).toBe('low');
  });

  it('a level the session refuses goes back, and plays no surge', async () => {
    const { asked } = await openSheet(['max']);
    await fireEvent.press(screen.getByTestId('effort-stop-max'));
    await pump();
    expect(asked).toEqual(['max']);
    expect(screen.getByTestId('effort-level').props.children).toBe('medium');
    expect(surgeNow()).toBeNull();
  });
});

/** Controls whose `setLevel` answers only when the test says, in any order. */
function heldControls() {
  const asked: string[] = [];
  const pending = new Map<string, { resolve(): void; reject(e: Error): void }>();
  const controls = {
    listLevels: async () => LEVELS,
    setLevel: (level: string) => {
      asked.push(level);
      return new Promise<void>((resolve, reject) => pending.set(level, { resolve, reject }));
    },
  } as unknown as SessionControls;
  const take = async (level: string) => {
    await act(async () => pending.get(level)!.resolve());
    await pump();
  };
  const refuse = async (level: string) => {
    await act(async () => pending.get(level)!.reject(new Error(`no ${level}`)));
    await pump();
  };
  return { controls, asked, take, refuse };
}

describe('a fast drag: only the latest pick’s answer counts', () => {
  async function dragHighThenMax() {
    const held = heldControls();
    await render(<EffortSheet controls={held.controls} current="medium" onClose={() => undefined} />);
    await pump();
    const track = screen.getByTestId('effort-track');
    const { stops } = effortGeometry(LEVELS, 'medium', 286);
    await act(async () => void track.props.onStartShouldSetResponderCapture(at(stops[3])));
    await act(async () => void track.props.onResponderGrant(at(stops[4])));
    await pump();
    await act(async () => void track.props.onResponderMove(at(stops[6])));
    await pump();
    expect(held.asked).toEqual(['high', 'max']);
    return held;
  }

  it('a late refusal of an earlier pick does not undo a later accepted one', async () => {
    const held = await dragHighThenMax();
    await held.take('max');
    expect(surgeNow()?.level).toEqual(surgeLevel('max'));
    await held.refuse('high');
    expect(screen.getByTestId('effort-level').props.children).toBe('max');
    expect(screen.queryByText('no high')).toBeNull();
    expect(surgeNow()?.level).toEqual(surgeLevel('max'));
  });

  it('an earlier pick taken late plays no surge over the later one’s', async () => {
    const held = await dragHighThenMax();
    await held.take('max');
    await held.take('high');
    expect(screen.getByTestId('effort-level').props.children).toBe('max');
    expect(surgeNow()?.level).toEqual(surgeLevel('max'));
  });

  it('the latest refused goes back to the last level the session took', async () => {
    const held = await dragHighThenMax();
    await held.take('high');
    await held.refuse('max');
    expect(screen.getByTestId('effort-level').props.children).toBe('high');
    expect(screen.getByText('no max')).toBeTruthy();
  });

  it('both refused goes back to where the drag began', async () => {
    const held = await dragHighThenMax();
    await held.refuse('high');
    await held.refuse('max');
    expect(screen.getByTestId('effort-level').props.children).toBe('medium');
    expect(screen.getByText('no max')).toBeTruthy();
    expect(surgeNow()).toBeNull();
  });
});

describe('the knob’s glide and the surge', () => {
  it('glides 420 ms on `ui::spring`: from where it was to the new stop, with a soft overshoot', () => {
    expect(EFFORT_MOTION).toBe(420);
    expect(effortGlide(0.2, 0.8, 0)).toBeCloseTo(0.2, 6);
    expect(effortGlide(0.2, 0.8, 1)).toBeCloseTo(0.8, 6);
    let peak = 0;
    for (let i = 0; i <= 100; i++) peak = Math.max(peak, effortGlide(0, 1, i / 100));
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(1.05);
  });

  it('a level the session takes plays its surge over the window', async () => {
    await openSheet();
    await fireEvent.press(screen.getByTestId('effort-stop-xhigh'));
    await pump();
    expect(surgeNow()?.level).toEqual(surgeLevel('xhigh'));
    await fireEvent.press(screen.getByTestId('effort-stop-off'));
    await pump();
    // Off has no surge; the one playing goes on.
    expect(surgeNow()?.level).toEqual(surgeLevel('xhigh'));
  });
});

// The desktop's fill and knob glide together on one spring (the fill's width is
// `effort_fill_w(glide(t))`, the knob's left `EFFORT_INSET + EFFORT_SPAN * glide(t)`), so the fill
// always ends 3 px past the knob; the card opens at the current level without a glide; the track
// does not clip the knob's glow.
describe('the slider’s fill follows the knob (effort.rs `effort_slider`)', () => {
  const INSET = 3;
  const KNOB = 34;
  type Host = { type?: unknown; props: Record<string, unknown>; children?: unknown[] };
  const hosts = (n: unknown): Host[] => (n && typeof n === 'object' ? [n as Host, ...((n as Host).children ?? []).flatMap(hosts)] : []);
  const animated = (el: { props: Record<string, unknown> }, key: 'jestAnimatedStyle' | 'jestAnimatedProps') =>
    ((el.props[key] as { value?: Record<string, number> } | undefined)?.value ?? {}) as Record<string, number>;
  /** Where the slider's parts are now: the fill's width and the knob's left. */
  function parts() {
    const fill = animated(screen.getByTestId('effort-fill'), 'jestAnimatedStyle').width;
    const knob = animated(screen.getByTestId('effort-knob'), 'jestAnimatedStyle').left;
    return { fill, knob };
  }
  /** The gradient's painted rect (react-native-svg's host Rect filled with `url(#effort)`). */
  function paint() {
    const paints = hosts((screen as unknown as { root: unknown }).root).filter((n) => (n.props.fill as { brushRef?: string } | undefined)?.brushRef === 'effort');
    expect(paints).toHaveLength(1);
    return paints[0].props;
  }
  /** The gradient rect's width as its animated props set it now (what react-native-svg paints). */
  function paintWidth(): number {
    paint();
    const host = hosts((screen as unknown as { root: unknown }).root).find((n) => (n.props.fill as { brushRef?: string } | undefined)?.brushRef === 'effort') as unknown as {
      unstable_fiber: Fiber;
    };
    type Fiber = { memoizedProps?: Record<string, unknown>; return: Fiber | null };
    for (let f: Fiber | null = host.unstable_fiber; f; f = f.return) {
      if (f.memoizedProps?.jestAnimatedProps) return animated({ props: f.memoizedProps }, 'jestAnimatedProps').width;
    }
    throw new Error('the gradient rect has no animated props');
  }
  /** Exactly equal up to floating point (1e-6), with both values in the message when not. */
  function expectSame(what: string, actual: number, expected: number) {
    expect({ what, actual, close: Math.abs(actual - expected) <= 1e-6 }).toEqual({ what, actual, close: true });
  }

  it('the fill (and the gradient painted to its width) ends 3 px past the knob at every point of the glide, overshoot included', () => {
    for (const span of [246, 300]) {
      for (let i = 0; i <= 100; i++) {
        const g = effortGlide(0.2, 1, i / 100);
        expect(effortFillWidth(span, g) - effortKnobLeft(span, g)).toBeCloseTo(KNOB + INSET, 9);
      }
      for (const level of LEVELS) {
        const at = effortGeometry(LEVELS, level, span + 2 * INSET + KNOB);
        expect(effortFillWidth(span, at.fraction)).toBeCloseTo(at.fill, 9);
        expect(effortKnobLeft(span, at.fraction)).toBeCloseTo(at.knobLeft, 9);
      }
    }
  });

  it('paints the gradient on a track-sized canvas, a rounded rect as tall as the track that starts at a positive width', async () => {
    await openSheet();
    const rect = paint();
    expect(rect.width).toBeGreaterThanOrEqual(2 * INSET + KNOB);
    expect(rect.height).toBe(40);
    expect(rect.rx).toBe(20);
  });

  // Reanimated's UI-thread frames run on Jest's timers.
  describe('frame by frame', () => {
    fakeTimeHere();

    it('opens at the current level: the fill ends just past the knob, with no glide from the lowest stop', async () => {
      await openSheet();
      // One frame for the UI thread's mapper: a glide from the lowest stop would have barely moved.
      await act(async () => void jest.advanceTimersByTime(32));
      const at = effortGeometry(LEVELS, 'medium', 286);
      const now = parts();
      expect(now.knob).toBeCloseTo(at.knobLeft, 6);
      expect(now.fill).toBeCloseTo(at.fill, 6);
      expect(now.fill).toBeCloseTo(now.knob + KNOB + INSET, 6);
    });

    it('during the 420 ms glide the fill and its gradient end where the knob does, frame by frame, and rest at the new stop', async () => {
      await openSheet();
      await fireEvent.press(screen.getByTestId('effort-stop-max'));
      await pump();
      const knobs: number[] = [];
      for (let ms = 0; ms <= EFFORT_MOTION + 80; ms += 16) {
        const now = parts();
        knobs.push(now.knob);
        expect(now.fill).toBeCloseTo(now.knob + KNOB + INSET, 6);
        // The gradient's painted rect is exactly as wide as the fill, frame by frame (not the target's width).
        expectSame(`paint at ${ms} ms`, paintWidth(), now.fill);
        await act(async () => void jest.advanceTimersByTime(16));
      }
      // It moved through the glide (not a jump), and came to rest at max.
      expect(new Set(knobs.map((k) => Math.round(k))).size).toBeGreaterThan(5);
      const at = effortGeometry(LEVELS, 'max', 286);
      const end = parts();
      expect(end.knob).toBeCloseTo(at.knobLeft, 6);
      expect(end.fill).toBeCloseTo(at.fill, 6);
      expectSame('paint at rest', paintWidth(), end.fill);
      expectSame('paint at rest vs max', paintWidth(), at.fill);
    });

    it('a new width (the sheet re-measured) moves the fill, its gradient, the knob and the sparkles with it', async () => {
      await openSheet();
      await act(async () => void fireEvent(screen.getByTestId('effort-track'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 340, height: 40 } } }));
      await pump();
      await act(async () => void jest.advanceTimersByTime(32));
      const at = effortGeometry(LEVELS, 'medium', 340);
      const now = parts();
      expect(now.knob).toBeCloseTo(at.knobLeft, 6);
      expect(now.fill).toBeCloseTo(at.fill, 6);
      // The gradient's canvas spans the new track, so the fill's end is painted all the way to the top stop.
      const canvas = hosts((screen as unknown as { root: unknown }).root).find(
        (n) => n.type === 'RNSVGSvgView' && hosts(n).some((c) => (c.props.fill as { brushRef?: string } | undefined)?.brushRef === 'effort'),
      )!;
      expect(StyleSheet.flatten(canvas.props.style as never)).toMatchObject({ width: 340, height: 40 });
      const sparkle = screen.getByTestId('effort-sparkle-15');
      expect(StyleSheet.flatten(sparkle.props.style as never)).toMatchObject({ left: 0.95 * 340 });
    });
  });

  it('the track does not clip the knob’s glow; the fill keeps its own rounded clip', async () => {
    await openSheet();
    expect(StyleSheet.flatten(screen.getByTestId('effort-track').props.style as never).overflow).not.toBe('hidden');
    expect(StyleSheet.flatten(screen.getByTestId('effort-fill').props.style as never)).toMatchObject({ overflow: 'hidden', borderRadius: 20 });
  });
});

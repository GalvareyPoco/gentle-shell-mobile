import { act, render, screen } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { endSurge, playSurge, surgeDuration, surgeEnd, surgeLevel, surgeNow, type SurgeLevel } from '../../controls/surge';
import { MemoryStorage } from '../../machines/store';
import { setStyle } from '../../theme/appearance';
import * as SurgeModule from '../Surge';
import { SurgeLayer, useSurge } from '../Surge';
import { marksFleet, mountShell } from '../testShell';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));
const reducedMotion = Reanimated.useReducedMotion as jest.Mock;
/** The layer is hidden from accessibility, so the queries have to look for hidden elements. */
const HIDDEN = { includeHiddenElements: true };


let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  const now = surgeNow();
  if (now) await act(async () => endSurge(now.run));
  await setStyle(new MemoryStorage(), { sceneMotion: 'smooth' });
  reducedMotion.mockReturnValue(false);
  jest.useRealTimers();
});

function Host() {
  return <SurgeLayer surge={useSurge()} />;
}

describe('the surge’s levels (surge.rs `Level::of`, `end`, `duration`)', () => {
  it('each level plays the share of the show surge.rs gives it, for as long', () => {
    const rows: [string, number, boolean, number, boolean, boolean, number][] = [
      // name, lap, flare, tremble, hatch, rose, duration in ms
      ['minimal', 0.25, false, 0, false, false, 4400 * (0.42 * (0.45 + 0.55 * 0.25) + 0.12)],
      ['low', 0.5, false, 0, false, false, 4400 * (0.42 * (0.45 + 0.55 * 0.5) + 0.12)],
      ['medium', 1, true, 0, false, false, 4400 * 0.7],
      ['high', 1, true, 0.45, false, false, 4400 * 0.74],
      ['xhigh', 1, true, 0.75, true, false, 4400],
      ['max', 1, true, 1, true, true, 4400],
    ];
    for (const [name, lap, flare, tremble, hatch, rose, ms] of rows) {
      expect(surgeLevel(name)).toEqual({ lap, flare, tremble, hatch, rose });
      expect(surgeDuration(surgeLevel(name)!)).toBeCloseTo(ms, 6);
    }
    expect(surgeLevel('off')).toBeNull();
    expect(surgeLevel('turbo')).toBeNull();
  });
});

describe('the surge’s run', () => {
  // Each run renders about a hundred animated SVG elements; under the whole suite's load a restart
  // test can take longer than Jest's 5 s default.
  jest.setTimeout(20_000);

  it('never takes Back, and leaves no timer once its host unmounts', async () => {
    jest.useFakeTimers();
    const add = jest.spyOn(BackHandler, 'addEventListener');
    try {
      const view = await render(<Host />);
      const base = jest.getTimerCount();
      await act(async () => playSurge('max'));
      expect(jest.getTimerCount()).toBeGreaterThan(base);
      expect(screen.getByTestId('effort-surge', HIDDEN)).toBeTruthy();
      expect(add).not.toHaveBeenCalled();
      await act(async () => view.unmount());
      // Reanimated's own frame timers drain within a frame or two; the run's timer must not outlive its host.
      await act(async () => void jest.advanceTimersByTime(200));
      expect(jest.getTimerCount()).toBeLessThanOrEqual(base);
    } finally {
      add.mockRestore();
    }
  });

  it('a run still playing when the shell unmounts does not replay on the next mount', async () => {
    jest.useFakeTimers();
    const first = await render(<Host />);
    await act(async () => playSurge('max'));
    expect(screen.getByTestId('effort-surge', HIDDEN)).toBeTruthy();
    await act(async () => first.unmount());
    expect(surgeNow()).toBeNull();
    await render(<Host />);
    expect(screen.queryByTestId('effort-surge', HIDDEN)).toBeNull();
  });

  it('a new change restarts it at the new level; the old run’s timer cannot end the new one', async () => {
    jest.useFakeTimers();
    await render(<Host />);
    const base = jest.getTimerCount();
    await act(async () => playSurge('minimal'));
    const first = surgeNow()!;
    await act(async () => void jest.advanceTimersByTime(500));
    await act(async () => playSurge('max'));
    const second = surgeNow()!;
    expect(second.run).toBeGreaterThan(first.run);
    expect(second.level).toEqual(surgeLevel('max'));
    // Past where the first run would have ended: the second goes on.
    await act(async () => void jest.advanceTimersByTime(surgeDuration(first.level) - 400));
    expect(surgeNow()).toBe(second);
    await act(async () => void jest.advanceTimersByTime(4400));
    expect(surgeNow()).toBeNull();
    expect(jest.getTimerCount()).toBeLessThanOrEqual(base);
  });
});

describe('the effort surge over the shell', () => {
  it('plays over the whole shell when a level is set, taking no touch and hidden from accessibility', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    expect(screen.queryByTestId('effort-surge', HIDDEN)).toBeNull();
    await act(async () => playSurge('max'));
    const layer = screen.getByTestId('effort-surge', HIDDEN);
    expect(layer.props.pointerEvents).toBe('none');
    expect(layer.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(layer.props.accessibilityElementsHidden).toBe(true);
    // At max the rose blooms out of the hatch.
    expect(screen.getByTestId('effort-surge-rose', HIDDEN)).toBeTruthy();
    // Lower levels play the start of the same show: no hatch, no rose.
    await act(async () => playSurge('medium'));
    expect(screen.getByTestId('effort-surge', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('effort-surge-rose', HIDDEN)).toBeNull();
  });

  it('plays nothing with the motion setting at Still', async () => {
    await setStyle(new MemoryStorage(), { sceneMotion: 'still' });
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await act(async () => playSurge('max'));
    expect(screen.queryByTestId('effort-surge', HIDDEN)).toBeNull();
  });

  it('plays nothing under the system’s reduced motion', async () => {
    reducedMotion.mockReturnValue(true);
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await act(async () => playSurge('max'));
    expect(screen.queryByTestId('effort-surge', HIDDEN)).toBeNull();
  });

  it('ends when its level’s show does, as the desktop’s timer ends it', async () => {
    await render(<Host />);
    // The run's timer on Jest's clock (set once the layer shows).
    jest.useFakeTimers();
    await act(async () => playSurge('minimal'));
    expect(screen.getByTestId('effort-surge', HIDDEN)).toBeTruthy();
    const length = surgeDuration(surgeLevel('minimal')!);
    await act(async () => void jest.advanceTimersByTime(length - 50));
    expect(screen.getByTestId('effort-surge', HIDDEN)).toBeTruthy();
    await act(async () => void jest.advanceTimersByTime(100));
    expect(screen.queryByTestId('effort-surge', HIDDEN)).toBeNull();
    expect(surgeNow()).toBeNull();
  });
});

// Android's RadialGradient throws "ending radius must be > 0" (and kills the app) when a
// gradient-filled circle's radius is 0 or less; react-native-svg falls back to the shape's empty
// bounds and draws it even at opacity 0.
const LEVEL_NAMES = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
const SOFT_BRUSH = 'surge-soft';
type Node = { type?: unknown; props?: Record<string, unknown> & { fill?: { brushRef?: string }; r?: unknown }; children?: unknown[] };
const nodes = (n: unknown): Node[] => (n && typeof n === 'object' ? [n as Node, ...((n as Node).children ?? []).flatMap(nodes)] : []);
const softCircles = () => nodes((screen as unknown as { root: unknown }).root).filter((n) => n.props?.fill?.brushRef === SOFT_BRUSH);
/** Every point the sweep looks at: a fine step plus each beat's edges. */
function timeline(level: SurgeLevel, step: number): number[] {
  const end = surgeEnd(level);
  const ts = new Set<number>();
  for (let t = 0; t <= end + 1e-9; t += step) ts.add(Math.min(end, Number(t.toFixed(6))));
  for (const beat of [0, 0.46, 0.64, 0.64 + 0.1, end]) if (beat <= end) ts.add(beat);
  return [...ts].sort((a, b) => a - b);
}

describe('the surge’s soft glows never get a radius of 0', () => {
  jest.setTimeout(60_000);

  it('the clamp turns 0, negatives and NaN into a small positive radius and keeps larger ones', () => {
    const { SOFT_MIN_R, softR } = SurgeModule;
    expect(SOFT_MIN_R).toBeGreaterThan(0);
    expect(softR(0)).toBe(SOFT_MIN_R);
    expect(softR(-12)).toBe(SOFT_MIN_R);
    expect(softR(Number.NaN)).toBe(SOFT_MIN_R);
    expect(softR(Number.POSITIVE_INFINITY)).toBe(SOFT_MIN_R);
    expect(softR(65)).toBe(65);
  });

  it('every level, rendered at each point of its timeline, gives every gradient-filled circle a radius above 0', async () => {
    const bad: string[] = [];
    for (const name of LEVEL_NAMES) {
      const play = { level: surgeLevel(name)!, run: 1 };
      const view = await render(<SurgeLayer surge={{ play, t: Reanimated.makeMutable(0) }} />);
      // Every beat’s edges and a 0.2 step between them.
      for (const t of timeline(play.level, 0.2)) {
        // A fresh mount evaluates every mark's animated props at `t`.
        await view.rerender(<SurgeLayer key={`${name}-${t}`} surge={{ play, t: Reanimated.makeMutable(t) }} />);
        const circles = softCircles();
        if (!circles.length) bad.push(`${name} t=${t}: no soft glows`);
        for (const c of circles) {
          const r = c.props!.r;
          if (typeof r !== 'number' || !Number.isFinite(r) || r <= 0 || r < SurgeModule.SOFT_MIN_R) bad.push(`${name} t=${t}: r=${String(r)}`);
        }
      }
      await view.unmount();
    }
    expect(bad).toEqual([]);
  });

  it('the core, the comet’s head, its trail’s glows and the rose’s halo keep a radius above 0 across every level’s whole timeline', () => {
    const { SOFT_MIN_R, surgeFrame, coreOuterProps, coreInnerProps, headHaloProps, headGlowProps, roseHaloProps, trailGlowProps } = SurgeModule;
    const bad: string[] = [];
    const check = (what: string, r: number | undefined) => {
      if (typeof r !== 'number' || !Number.isFinite(r) || r < SOFT_MIN_R) bad.push(`${what}: r=${String(r)}`);
    };
    for (const name of LEVEL_NAMES) {
      const level = surgeLevel(name)!;
      for (const [w, h] of [
        [360, 780],
        [750, 1334],
        [60, 40],
      ]) {
        const f = surgeFrame(w, h, level);
        for (const t of timeline(level, 0.001)) {
          const at = `${name} ${w}x${h} t=${t}`;
          check(`${at} core outer`, coreOuterProps(t, level.hatch).r);
          check(`${at} core inner`, coreInnerProps(t, level.hatch).r);
          check(`${at} head halo`, headHaloProps(t, f).r);
          check(`${at} head glow`, headGlowProps(t, f).r);
          check(`${at} rose halo`, roseHaloProps(t, f).r);
          for (let i = 0; i < 24; i += 3) check(`${at} trail glow ${i}`, trailGlowProps(i, t, f).r);
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('every level, at every frame size from 35x35 to 1600x1024, keeps every soft glow’s radius finite and at least SOFT_MIN_R from before the start to past the end', () => {
    const { SOFT_MIN_R, surgeFrame, coreOuterProps, coreInnerProps, headHaloProps, headGlowProps, roseHaloProps, trailGlowProps } = SurgeModule;
    const frames = [
      [35, 35],
      [36, 40],
      [34.5, 200],
      [200, 35],
      [360, 780],
      [1024, 1600],
      [1600, 1024],
    ];
    const bad: string[] = [];
    let checked = 0;
    for (const name of LEVEL_NAMES) {
      const level = surgeLevel(name)!;
      for (const [w, h] of frames) {
        const f = surgeFrame(w, h, level);
        // -0.2 to 1.6 in 2 ms steps of max's timeline: before the start, every beat, and past every level's end.
        for (let k = 0; k <= 900; k++) {
          const t = -0.2 + k * 0.002;
          const radii: [string, number | undefined][] = [
            ['core outer', coreOuterProps(t, level.hatch).r],
            ['core inner', coreInnerProps(t, level.hatch).r],
            ['head halo', headHaloProps(t, f).r],
            ['head glow', headGlowProps(t, f).r],
            ['rose halo', roseHaloProps(t, f).r],
          ];
          for (let i = 0; i < 24; i += 3) radii.push([`trail glow ${i}`, trailGlowProps(i, t, f).r]);
          for (const [what, r] of radii) {
            checked++;
            if (typeof r !== 'number' || !Number.isFinite(r) || r < SOFT_MIN_R) bad.push(`${name} ${w}x${h} t=${t.toFixed(3)} ${what}: r=${String(r)}`);
          }
        }
      }
    }
    expect(checked).toBe(6 * 7 * 901 * 13);
    expect(bad.slice(0, 10)).toEqual([]);
  });
});

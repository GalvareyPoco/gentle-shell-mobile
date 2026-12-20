import {
  SURGE_BLOOM,
  SURGE_DURATION,
  SURGE_JOLT,
  SURGE_JOLT_GAIN,
  SURGE_MAX,
  SURGE_SHAKE,
  SURGE_SHAKE_START,
  endSurge,
  playSurge,
  surgeBump,
  surgeDuration,
  surgeLevel,
  surgeNow,
  surgePerimeter,
  surgePoint,
  surgeShake,
  type SurgeLevel,
} from '../surge';

afterEach(() => {
  const now = surgeNow();
  if (now) endSurge(now.run);
});

const close = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;

describe('the surge (surge.rs)', () => {
  it('the comet laps the rounded edge clockwise from the top', () => {
    const [w, h, r] = [800, 600, 10];
    const length = surgePerimeter(w, h, r);
    expect(close(surgePoint(w, h, r, 0), [400, 0])).toBe(true);
    expect(close(surgePoint(w, h, r, length), [400, 0])).toBe(true);
    expect(close(surgePoint(w, h, r, 100), [500, 0])).toBe(true);
    const arc = (Math.PI / 2) * r;
    const toRight = (w - 2 * r) / 2 + arc + (h - 2 * r) / 2;
    expect(close(surgePoint(w, h, r, toRight), [800, 300])).toBe(true);
    expect(close(surgePoint(w, h, r, length / 2), [400, 600])).toBe(true);
    expect(close(surgePoint(w, h, r, length - toRight), [0, 300])).toBe(true);
    for (let i = 0; i < 400; i++) {
      const [x, y] = surgePoint(w, h, r, (length * i) / 400);
      const onSide = Math.abs(x) < 0.01 || Math.abs(x - w) < 0.01 || Math.abs(y) < 0.01 || Math.abs(y - h) < 0.01;
      const cx = Math.min(w - r, Math.max(r, x));
      const cy = Math.min(h - r, Math.max(r, y));
      const onCorner = Math.abs(Math.hypot(x - cx, y - cy) - r) < 0.01;
      expect(onSide || onCorner).toBe(true);
    }
  });

  it('the window trembles harder before the hatch, jolts, then stills', () => {
    const peak = (from: number, to: number, level: SurgeLevel = SURGE_MAX) => {
      let most = 0;
      for (let i = 0; i < 200; i++) {
        const [dx, dy] = surgeShake(from + ((to - from) * i) / 200, level);
        most = Math.max(most, Math.abs(dx), Math.abs(dy));
      }
      return most;
    };
    expect(surgeShake(0.2, SURGE_MAX)).toEqual([0, 0]);
    expect(surgeShake(SURGE_BLOOM + SURGE_JOLT + 0.01, SURGE_MAX)).toEqual([0, 0]);
    expect(surgeShake(0.99, SURGE_MAX)).toEqual([0, 0]);
    const span = SURGE_BLOOM - SURGE_SHAKE_START;
    expect(peak(SURGE_BLOOM - span * 0.25, SURGE_BLOOM)).toBeGreaterThan(2 * peak(SURGE_SHAKE_START, SURGE_SHAKE_START + span * 0.25));
    const jolt = peak(SURGE_BLOOM, SURGE_BLOOM + SURGE_JOLT * 0.3);
    expect(jolt).toBeGreaterThan(peak(SURGE_SHAKE_START, SURGE_BLOOM));
    expect(jolt).toBeLessThanOrEqual(SURGE_SHAKE * SURGE_JOLT_GAIN);
  });

  it('each effort level builds on the one below, 1.6 s to 4.4 s, and off has none', () => {
    const names = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    const levels = names.map((n) => surgeLevel(n)!);
    expect(surgeLevel('off')).toBeNull();
    expect(surgeLevel('ultra')).toBeNull();
    expect(levels[5]).toEqual(SURGE_MAX);
    const tremble = (level: SurgeLevel) => {
      let most = 0;
      for (let i = 0; i < 400; i++) {
        const [dx, dy] = surgeShake(i / 400, level);
        most = Math.max(most, Math.abs(dx), Math.abs(dy));
      }
      return most;
    };
    for (let i = 0; i + 1 < levels.length; i++) {
      const [lower, higher] = [levels[i], levels[i + 1]];
      expect(surgeDuration(lower)).toBeLessThanOrEqual(surgeDuration(higher));
      expect(tremble(lower)).toBeLessThanOrEqual(tremble(higher));
      expect(lower.lap).toBeLessThanOrEqual(higher.lap);
      expect(!lower.flare || higher.flare).toBe(true);
      expect(!lower.hatch || higher.hatch).toBe(true);
      expect(!lower.rose || higher.rose).toBe(true);
    }
    expect(tremble(surgeLevel('medium')!)).toBe(0);
    expect(tremble(surgeLevel('high')!)).toBeGreaterThan(0);
    expect(surgeDuration(levels[4])).toBe(SURGE_DURATION);
    expect(surgeDuration(SURGE_MAX)).toBe(4400);
    // `end` on max's timeline: minimal's comet runs a quarter lap, then its tail fades.
    expect(surgeDuration(levels[0])).toBeCloseTo(4400 * (0.42 * (0.45 + 0.55 * 0.25) + 0.12), 6);
    expect(surgeDuration(levels[2])).toBeCloseTo(4400 * (0.42 + 0.04 + 0.24), 6);
    expect(surgeDuration(levels[3])).toBeCloseTo(4400 * (0.64 + 0.1), 6);
  });

  it('bump rises, peaks and falls inside its window', () => {
    expect(surgeBump(0.1, 0.2, 0.5, 0.9)).toBe(0);
    expect(surgeBump(0.95, 0.2, 0.5, 0.9)).toBe(0);
    expect(surgeBump(0.5, 0.2, 0.5, 0.9)).toBeCloseTo(1, 6);
    expect(surgeBump(0.3, 0.2, 0.5, 0.9)).toBeGreaterThan(0);
    expect(surgeBump(0.3, 0.2, 0.5, 0.9)).toBeLessThan(1);
    expect(surgeBump(0.8, 0.2, 0.5, 0.9)).toBeGreaterThan(0);
    expect(surgeBump(0.8, 0.2, 0.5, 0.9)).toBeLessThan(1);
  });

  it('a change plays its level, another change restarts it at the new level, and off plays nothing (overlays.rs `play_surge`)', () => {
    expect(surgeNow()).toBeNull();
    playSurge('off');
    expect(surgeNow()).toBeNull();
    playSurge('high');
    const first = surgeNow()!;
    expect(first.level).toEqual(surgeLevel('high'));
    playSurge('max');
    const second = surgeNow()!;
    expect(second.run).toBeGreaterThan(first.run);
    expect(second.level).toEqual(SURGE_MAX);
    // The first run's end comes too late to stop the second.
    endSurge(first.run);
    expect(surgeNow()).toBe(second);
    endSurge(second.run);
    expect(surgeNow()).toBeNull();
  });
});

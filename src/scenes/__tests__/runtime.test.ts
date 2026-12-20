import { readSceneMessage } from '../messages';
import { SCENE_NAMES, sceneSource } from '..';
import { runPage } from '../testing/sceneHarness';

// Every other frame draws one more rect, so no frame follows the one before it.
const DRAWS = "let k = 0; SCENES.x = { draw(g, t) { k++; g.rect(0, 0, 10, 10, '#ffffff'); if (k % 2) g.rect(0, 0, 1, 1, '#ffffff'); } };";

describe('pace (scene.rs pace, mod.rs Motion::pace)', () => {
  const { parts } = runPage(DRAWS);

  it('gives each motion its frame rate and CPU share', () => {
    expect(parts.paceOf('fluid')).toEqual({ period: 1000 / 60, share: 0.5 });
    // The phone's Smooth share (the desktop's is 0.04: phonePace.test.ts).
    expect(parts.paceOf('smooth')).toEqual({ period: 50, share: 0.25 });
    expect(parts.paceOf('calm')).toEqual({ period: 1000 / 12, share: 0.04 });
    expect(parts.paceOf('still')).toEqual({ period: 1000 / 12, share: 0.04 });
  });

  it('draws a frame that costs more than its share less often: cost ÷ share, between the period and 4 s', () => {
    const smooth = parts.paceOf('smooth');
    expect(parts.pace(1, smooth)).toBe(50);
    expect(parts.pace(12.5, smooth)).toBe(50);
    expect(parts.pace(25, smooth)).toBe(100);
    expect(parts.pace(1000, smooth)).toBe(4000);
    const fluid = parts.paceOf('fluid');
    expect(parts.pace(5, fluid)).toBe(1000 / 60);
    expect(parts.pace(10, fluid)).toBe(20);
    // A period longer than 4 s is kept.
    expect(parts.pace(1, { period: 5000, share: 0.04 })).toBe(5000);
  });

  it('starts a frame a little early (at most 5 ms, a sixteenth of the gap) and caps a stalled step', () => {
    expect(parts.slack(50)).toBe(50 / 16);
    expect(parts.slack(100)).toBe(5);
    expect(parts.sceneStep(50, 30)).toBe(30);
    expect(parts.sceneStep(50, 10_000)).toBe(250);
    expect(parts.sceneStep(4000, 10_000)).toBe(4005);
  });
});

describe('the loop', () => {
  it('says ready, then draws at the motion pace and reports its cost', () => {
    const page = runPage(DRAWS, { cost: () => 25 });
    page.load();
    expect(page.posted[0]).toEqual({ type: 'ready', scene: 'test' });
    page.advance(10_000);
    // 25 ms a frame at Smooth (the phone's share 0.25): one every 100 ms, started 5 ms early.
    const gaps = page.times.slice(5).map((t, i) => Math.round((t - page.times[i + 4]) * 1000));
    expect(new Set(gaps)).toEqual(new Set([95]));
    expect(page.times.length).toBeGreaterThan(100);
    const stats = page.posted.filter((m) => m.type === 'stats');
    expect(stats[0]).toEqual({ type: 'stats', frames: 1, average: 25, worst: 25, totalAverage: 25, totalWorst: 25, interval: 100 });
    expect(stats.length).toBe(2); // after the first frame, then 5 s later (the next is due just past 10 s)
    expect(stats[1]).toMatchObject({ average: 25, worst: 25, interval: 100 });
  });

  it('draws a heavy scene less often instead of taking more of the CPU, down to one frame in 4 s', () => {
    const page = runPage(DRAWS, { cost: () => 400, motion: 'calm' });
    page.load();
    page.advance(20_000);
    const gaps = page.times.slice(1).map((t, i) => Math.round((t - page.times[i]) * 1000) / 1000);
    expect(gaps.every((g) => g === 3.995)).toBe(true);
    expect(page.posted.filter((m) => m.type === 'stats').pop()).toMatchObject({ worst: 400, interval: 4000 });
  });

  it('follows a new motion from the app', () => {
    const page = runPage(DRAWS, { cost: () => 1 });
    page.load();
    page.advance(1000);
    page.control({ type: 'set', motion: 'fluid', moving: true });
    const before = page.times.length;
    page.advance(1000);
    // Fluid: 60 a second at most (16.7 ms, 1 ms early).
    expect(page.times.length - before).toBeGreaterThanOrEqual(58);
    expect(page.times.length - before).toBeLessThanOrEqual(65);
  });

  it('stops after three failing frames in a row and says why, once', () => {
    const page = runPage("SCENES.x = { draw(g, t) { throw new Error('broken at ' + Math.floor(t)); } };");
    page.load();
    page.advance(60_000);
    expect(page.times).toHaveLength(3);
    const errors = page.posted.filter((m) => m.type === 'error');
    expect(errors).toEqual([{ type: 'error', message: 'Error: broken at 0' }]);
    expect(page.timers).toEqual([]);
    // A stopped page ignores the app.
    page.control({ type: 'set', motion: 'fluid', moving: true });
    page.advance(1000);
    expect(page.times).toHaveLength(3);
  });

  it('keeps going when a failing frame is followed by a good one', () => {
    const page = runPage("let n = 0; SCENES.x = { draw(g) { n++; if (n % 3 === 0) throw new Error('every third'); } };");
    page.load();
    page.advance(5000);
    expect(page.posted.filter((m) => m.type === 'error')).toEqual([]);
    // Its empty frames follow one another: computed 8 times a second at Smooth (tween.test.ts).
    expect(page.times.length).toBeGreaterThan(30);
  });

  it('counts a frame that took longer than the 500 ms budget as failed', () => {
    const page = runPage(DRAWS, { cost: () => 600 });
    page.load();
    page.advance(60_000);
    expect(page.times).toHaveLength(3);
    expect(page.posted.filter((m) => m.type === 'error')).toEqual([{ type: 'error', message: 'Error: the frame took longer than 500 ms' }]);
  });

  it('draws one frame, 20 s into the scene, when still, and again only for a new size', () => {
    const page = runPage(DRAWS, { motion: 'still' });
    page.load();
    page.advance(30_000);
    expect(page.times).toEqual([20]);
    expect(page.posted.filter((m) => m.type === 'stats')).toHaveLength(1);
    page.resize(500, 900);
    page.advance(1000);
    expect(page.times).toEqual([20, 20]);
    expect(page.canvas).toMatchObject({ width: 1000, height: 1800 });
  });

  it('holds still when the app pauses it, and resumes without jumping the scene time', () => {
    const page = runPage(DRAWS, { cost: () => 1 });
    page.load();
    page.advance(1000);
    page.control({ type: 'set', motion: 'smooth', moving: false });
    page.advance(100);
    const held = page.times.length;
    const at = page.times[held - 1];
    page.advance(60_000);
    expect(page.times.length).toBe(held);
    page.control({ type: 'set', motion: 'smooth', moving: true });
    page.advance(1000);
    expect(page.times.length).toBeGreaterThan(held + 15);
    // The minute it rested is not scene time.
    expect(page.times[held] - at).toBeLessThan(0.3);
  });

  it('a paused scene that has not drawn yet shows its still moment', () => {
    const page = runPage(DRAWS, { moving: false });
    page.load();
    page.advance(5000);
    expect(page.times).toEqual([20]);
  });

  it('reports a scene that adds nothing, or fails to load, instead of ready', () => {
    const empty = runPage('const nothing = 1;');
    empty.load();
    expect(empty.posted).toEqual([{ type: 'error', message: 'the scene adds nothing to SCENES' }]);
    const broken = runPage('SCENES.x = {');
    broken.load();
    expect(broken.posted).toHaveLength(1);
    expect(broken.posted[0].type).toBe('error');
    expect(String(broken.posted[0].message)).toMatch(/SyntaxError/);
  });

  it('names the scene file line of a load error', () => {
    const page = runPage(DRAWS);
    const sceneLine = JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(page.html)![1]).sceneLine;
    page.fireError({ message: 'Uncaught ReferenceError: oops is not defined', lineno: sceneLine + 2 });
    page.load();
    expect(page.posted).toEqual([{ type: 'error', message: 'Uncaught ReferenceError: oops is not defined (line 3)' }]);
  });

  it('keeps its control read-only for the scene', () => {
    const page = runPage(DRAWS);
    const control = page.window.__gn;
    expect(() => {
      'use strict';
      page.window.__gn = () => undefined;
    }).toThrow();
    expect(page.window.__gn).toBe(control);
  });
});

describe('messages the page posts', () => {
  it('are only ready, stats and error, each one the app accepts, for every bundled scene', () => {
    const seen = new Set<string>();
    for (const name of SCENE_NAMES) {
      // 40 ms a frame at Smooth: one a second, so the recorded calls stay few.
      const page = runPage(sceneSource(name)!, { name, cost: () => 40 });
      page.load();
      page.advance(5500);
      expect(page.posted.filter((m) => m.type === 'error')).toEqual([]);
      expect(page.fake.drawn().length).toBeGreaterThan(0);
      for (const raw of page.raw) {
        const message = readSceneMessage(raw);
        expect(message).not.toBeNull();
        seen.add(message!.type);
      }
    }
    expect([...seen].sort()).toEqual(['ready', 'stats']);
  });
});

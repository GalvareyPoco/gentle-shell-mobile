import { readSceneMessage } from '../messages';
import { runPage } from '../testing/sceneHarness';

// Every other frame draws one more rect: no frame follows the one before it, so each is painted as computed.
const ALTERNATING = "let k = 0; SCENES.x = { draw(g, t) { k++; g.rect(0, 0, 10, 10, '#ffffff'); if (k % 2) g.rect(0, 0, 1, 1, '#ffffff'); } };";
// The same shape every frame: at Fluid and Smooth the page moves between frames (tween.test.ts).
const STABLE = "SCENES.x = { draw(g, t) { g.rect(0, 0, 10, 10, '#ffffff'); } };";
const SECONDS = 20;
const COMPUTE = 2;
const PAINT = 40;

type Motion = 'fluid' | 'smooth' | 'calm';

/** The page thread's busy share over SECONDS: every frame's compute and every painting. */
function busy(code: string, motion: Motion) {
  const page = runPage(code, { motion, cost: () => COMPUTE, paintCost: PAINT });
  page.load();
  page.advance(SECONDS * 1000);
  const frames = page.times.length;
  const paints = page.fake.calls.filter((c) => c.call === 'clearRect').length;
  return { frames, paints, share: (frames * COMPUTE + paints * PAINT) / (SECONDS * 1000), errors: page.posted.filter((m) => m.type === 'error') };
}

describe('the page thread’s share (2 ms of scene work, 40 ms of painting)', () => {
  // The pace (each frame painted as computed) and the tween (the page moving between frames).
  const cases: [string, Motion, number, string][] = [
    ['each frame painted', 'fluid', 0.5, ALTERNATING],
    // Smooth: the phone's 25 % (phonePace.test.ts), for the scene and its tween.
    ['each frame painted', 'smooth', 0.25, ALTERNATING],
    ['each frame painted', 'calm', 0.04, ALTERNATING],
    ['moving between frames', 'fluid', 0.08, STABLE],
    ['moving between frames', 'smooth', 0.25, STABLE],
    ['a steady scene painted', 'calm', 0.04, STABLE],
  ];
  it.each(cases)('%s at %s keeps within its share (%s)', (_label, motion, share, code) => {
    const r = busy(code, motion);
    expect(r.errors).toEqual([]);
    expect(r.frames).toBeGreaterThan(0);
    expect(r.paints).toBeGreaterThan(0);
    expect(r.share).toBeLessThanOrEqual(share * 1.1);
  });

  it('a light painting still moves between frames, within the tween’s share', () => {
    const page = runPage(STABLE, { motion: 'fluid', cost: () => COMPUTE, paintCost: 1 });
    page.load();
    page.advance(SECONDS * 1000);
    const frames = page.times.length, paints = page.fake.calls.filter((c) => c.call === 'clearRect').length;
    expect(paints).toBeGreaterThan(frames * 2);
    expect((frames * COMPUTE + paints) / (SECONDS * 1000)).toBeLessThanOrEqual(0.08 * 1.1);
  });
});

describe('a slow first painting (it sizes the canvas)', () => {
  /** The gaps between the starts of the first frames, at Calm, each frame painted as computed. */
  function gaps(paintCost: number | ((n: number) => number)) {
    const page = runPage(ALTERNATING, { motion: 'calm', cost: () => COMPUTE, paintCost });
    page.load();
    page.advance(SECONDS * 1000);
    expect(page.posted.filter((m) => m.type === 'error')).toEqual([]);
    return { page, gaps: page.clock.slice(1).map((at, i) => at - page.clock[i]) };
  }

  it('a 300 ms first painting, then 40 ms ones: the normal pace again within two frames, not the slowest one', () => {
    const steady = gaps(PAINT).gaps;
    const slow = gaps((n) => (n === 0 ? 300 : PAINT));
    // The normal pace at Calm: (2 + 40) ÷ 0.04 = 1050 ms, less the slack.
    expect(steady[2]).toBeGreaterThan(1000);
    expect(steady[2]).toBeLessThanOrEqual(1050);
    // From the second frame on, the same gaps as a page whose paintings all took 40 ms.
    for (let i = 1; i < 8; i++) expect(slow.gaps[i]).toBeCloseTo(steady[i], 0);
    expect(Math.max(...slow.gaps.slice(1, 8))).toBeLessThan(1100);
  });

  it('still counts the slow first painting in the total of its frame', () => {
    const { page } = gaps((n) => (n === 0 ? 300 : PAINT));
    const first = page.posted.find((m) => m.type === 'stats') as Record<string, number>;
    expect(first).toMatchObject({ frames: 1, average: 2, totalAverage: 302, totalWorst: 302 });
  });
});

describe('the stats: the scene’s frame and the total with painting', () => {
  it('reports both, each frame painted as computed, in a message the app accepts', () => {
    const page = runPage(ALTERNATING, { motion: 'calm', cost: () => COMPUTE, paintCost: PAINT });
    page.load();
    page.advance(10_000);
    const raw = page.raw.filter((m) => JSON.parse(m).type === 'stats');
    expect(raw.length).toBeGreaterThan(1);
    for (const m of raw) expect(readSceneMessage(m)).toMatchObject({ type: 'stats', average: 2, worst: 2, totalAverage: 42, totalWorst: 42 });
  });

  it('counts the page’s own draws between frames in the total of the frame after them', () => {
    const page = runPage(STABLE, { motion: 'fluid', cost: () => COMPUTE, paintCost: 1 });
    page.load();
    page.advance(SECONDS * 1000);
    const frames = page.times.length, paints = page.fake.calls.filter((c) => c.call === 'clearRect').length;
    const last = page.posted.filter((m) => m.type === 'stats').pop() as Record<string, number>;
    expect(last).toMatchObject({ average: 2, worst: 2 });
    // About paints ÷ frames paintings of 1 ms to each frame of 2 ms.
    expect(last.totalAverage).toBeCloseTo(2 + paints / frames, 0);
    expect(last.totalWorst).toBeGreaterThanOrEqual(last.totalAverage);
  });
});

describe('failed frames on the page thread', () => {
  it('a painting longer than 2000 ms is a failed frame: three in a row stop the scene', () => {
    const page = runPage(ALTERNATING, { cost: () => 1, paintCost: 5000 });
    page.load();
    page.advance(120_000);
    expect(page.times).toHaveLength(3);
    expect(page.posted.filter((m) => m.type === 'error')).toEqual([{ type: 'error', message: 'Error: the painting took longer than 2000 ms' }]);
    expect(page.timers).toEqual([]);
  });

  it('a painting of exactly 2000 ms is not', () => {
    const page = runPage(ALTERNATING, { cost: () => 1, paintCost: 2000 });
    page.load();
    page.advance(30_000);
    expect(page.posted.filter((m) => m.type === 'error')).toEqual([]);
    expect(page.times.length).toBeGreaterThan(3);
  });

  it('a painting that throws is a failed frame', () => {
    const page = runPage(ALTERNATING, { cost: () => 1 });
    page.fake.ctx.clearRect = () => {
      throw new Error('no canvas');
    };
    page.load();
    page.advance(60_000);
    expect(page.times).toHaveLength(3);
    expect(page.posted.filter((m) => m.type === 'error')).toEqual([{ type: 'error', message: 'Error: no canvas' }]);
  });

  it('the 500 ms budget is on the scene’s frame only: a 600 ms painting is no failure, a 600 ms frame is', () => {
    const slowPaint = runPage(ALTERNATING, { cost: () => 1, paintCost: 600 });
    slowPaint.load();
    slowPaint.advance(30_000);
    expect(slowPaint.posted.filter((m) => m.type === 'error')).toEqual([]);
    expect(slowPaint.times.length).toBeGreaterThan(3);
    const slowScene = runPage(ALTERNATING, { cost: () => 600 });
    slowScene.load();
    slowScene.advance(60_000);
    expect(slowScene.times).toHaveLength(3);
    expect(slowScene.posted.filter((m) => m.type === 'error')).toEqual([{ type: 'error', message: 'Error: the frame took longer than 500 ms' }]);
  });
});

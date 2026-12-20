import { runPage } from '../testing/sceneHarness';

// Every other frame draws one more rect: each frame painted as computed.
const ALTERNATING = "let k = 0; SCENES.x = { draw(g, t) { k++; g.rect(0, 0, 10, 10, '#ffffff'); if (k % 2) g.rect(0, 0, 1, 1, '#ffffff'); } };";
// The same shape every frame: at Smooth the page moves between frames.
const STABLE = "SCENES.x = { draw(g, t) { g.rect(t * 10, 0, 10, 10, '#ffffff'); } };";
const SECONDS = 20;
// koi-pond on the user's phone: the scene's frame, and its painting (10.8 ms in all).
const KOI_FRAME = 1.45;
const KOI_PAINT = 10.8 - KOI_FRAME;
const PHONE_SMOOTH = 0.25;

function run(code: string, paint: number, motion: 'smooth' | 'calm' | 'fluid' = 'smooth') {
  const page = runPage(code, { motion, cost: () => KOI_FRAME, paintCost: paint });
  page.load();
  page.advance(SECONDS * 1000);
  const frames = page.times.length;
  const paints = page.fake.calls.filter((c) => c.call === 'clearRect').length;
  const stats = page.posted.filter((m) => m.type === 'stats') as Record<string, number>[];
  return {
    frames,
    paints,
    busy: (frames * KOI_FRAME + paints * paint) / (SECONDS * 1000),
    interval: stats[stats.length - 1]?.interval,
    errors: page.posted.filter((m) => m.type === 'error'),
  };
}

describe('the phone’s shares (page.ts PACES, TWEENS)', () => {
  const { parts } = runPage(ALTERNATING);

  it('Smooth takes 25 % of the page thread on a phone; Calm and Still keep 4 %, Fluid 50 %', () => {
    expect(parts.paceOf('smooth')).toEqual({ period: 50, share: PHONE_SMOOTH });
    expect(parts.paceOf('calm')).toEqual({ period: 1000 / 12, share: 0.04 });
    expect(parts.paceOf('still')).toEqual({ period: 1000 / 12, share: 0.04 });
    expect(parts.paceOf('fluid')).toEqual({ period: 1000 / 60, share: 0.5 });
  });

  it('Smooth’s tween draws and computes at Smooth’s 20 a second and takes as much as Smooth itself', () => {
    expect(parts.tweenOf('smooth', 'koi-pond')).toEqual({ every: 50, pace: { period: 50, share: PHONE_SMOOTH } });
    expect(parts.tweenOf('fluid', 'koi-pond')).toEqual({ every: 1000 / 60, pace: { period: 1000 / 15, share: 0.08 } });
  });
});

describe('koi-pond at Smooth (1.45 ms a frame, 10.8 ms with its painting)', () => {
  it('painted as computed: a frame every 50 ms (20 a second), within 25 % of the page thread', () => {
    const r = run(ALTERNATING, KOI_PAINT);
    expect(r.errors).toEqual([]);
    expect(r.interval).toBeLessThanOrEqual(50);
    expect(r.frames / SECONDS).toBeGreaterThanOrEqual(19.5);
    expect(r.paints).toBe(r.frames);
    expect(r.busy).toBeLessThanOrEqual(PHONE_SMOOTH * 1.1);
  });

  it('moved between frames: drawn 20 times a second, within 25 % of the page thread', () => {
    const r = run(STABLE, KOI_PAINT);
    expect(r.errors).toEqual([]);
    expect(r.paints / SECONDS).toBeGreaterThanOrEqual(19.5);
    expect(r.busy).toBeLessThanOrEqual(PHONE_SMOOTH * 1.1);
  });

  it('Calm keeps the desktop’s 4 %: (1.45 + 9.35) ÷ 0.04 = 270 ms a frame', () => {
    const r = run(ALTERNATING, KOI_PAINT, 'calm');
    expect(r.interval).toBeCloseTo(270, 0);
    expect(r.busy).toBeLessThanOrEqual(0.04 * 1.1);
  });
});

describe('a tweened Smooth scene is never drawn less often than an untweened one', () => {
  it.each([KOI_PAINT, 20, 40, 80])('with %s ms paintings', (paint) => {
    const tweened = run(STABLE, paint);
    const untweened = run(ALTERNATING, paint);
    expect(tweened.errors).toEqual([]);
    // The untweened loop's frames start up to 5 ms early (the slack): compare with its pace.
    expect(tweened.paints).toBeGreaterThanOrEqual(Math.floor((SECONDS * 1000) / untweened.interval) - 1);
    expect(tweened.busy).toBeLessThanOrEqual(PHONE_SMOOTH * 1.1);
    expect(untweened.busy).toBeLessThanOrEqual(PHONE_SMOOTH * 1.1);
  });
});

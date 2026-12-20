import { readSceneMessage, SCENE_MESSAGE_LIMIT } from '../messages';
import { scenePage, veilAlpha } from '../page';
import { PAGE_DEFAULTS, runPage } from '../testing/sceneHarness';

/** A rect moving right at 100 px a second: the same shape every frame. */
const SLIDES = "SCENES.x = { draw(g, t) { g.rect(t * 100, 10, 10, 10, '#ffffff'); } };";
/** One more rect each frame: never the same shapes. */
const GROWS = "let k = 0; SCENES.x = { draw(g, t) { k++; for (let i = 0; i < k % 5 + 1; i++) g.rect(i, 0, 1, 1, '#ffffff'); } };";

/** How many times the page painted the canvas. */
const paints = (page: ReturnType<typeof runPage>) => page.fake.calls.filter((c) => c.call === 'clearRect').length;
/** The x of every rect painted, in order. */
const xs = (page: ReturnType<typeof runPage>) => page.fake.calls.filter((c) => c.call === 'fillRect').map((c) => c.args[0] as number);

describe('the tween policy (mod.rs Motion::tween)', () => {
  const { parts } = runPage(SLIDES);

  it('draws at 60 a second at Fluid and computes 15 within 8 %; draws and computes 20 within 25 % at Smooth (the phone’s); Calm and Still draw only the frames', () => {
    expect(parts.tweenOf('fluid', 'aurora')).toEqual({ every: 1000 / 60, pace: { period: 1000 / 15, share: 0.08 } });
    expect(parts.tweenOf('smooth', 'aurora')).toEqual({ every: 50, pace: { period: 50, share: 0.25 } });
    expect(parts.tweenOf('calm', 'aurora')).toBeNull();
    expect(parts.tweenOf('still', 'aurora')).toBeNull();
  });

  it('keeps the rain scenes at the motion’s own pace: their cells come and go', () => {
    expect(parts.tweenOf('fluid', 'context-rain')).toBeNull();
    expect(parts.tweenOf('smooth', 'heavy-rain-forest')).toBeNull();
  });
});

describe('tweening two frames (scene.rs tween)', () => {
  const { parts } = runPage(SLIDES);
  const frame = (cmds: number[], pts: number[] = [], h = 100) => ({ cmds: Float64Array.from(cmds), n: cmds.length / 10, pts: Float64Array.from(pts), pairs: pts.length / 2, w: 100, h, follows: true, at: 0 });

  it('moves what moves smoothly and takes what changes in steps (colors, glyphs, bold, path ranges) from the later frame', () => {
    // rect: x, y, w, h, radius, color, alpha
    const a = frame([1, 0, 0, 10, 10, 0, 0xff0000, 0.25, 0, 0]);
    const b = frame([1, 100, 50, 30, 10, 4, 0x00ff00, 0.75, 0, 0]);
    const half = parts.tweenFrame(a, b, 0.5, false);
    expect(Array.from(half.cmds)).toEqual([1, 50, 25, 20, 10, 2, 0x00ff00, 0.5, 0, 0]);
    // glyph: x, y, size, code point, color, alpha, bold
    const g = parts.tweenFrame(frame([3, 0, 0, 10, 65, 0xffffff, 0, 0, 0, 0]), frame([3, 10, 10, 20, 66, 0x000000, 1, 1, 0, 0]), 0.25, false);
    expect(Array.from(g.cmds)).toEqual([3, 2.5, 2.5, 12.5, 66, 0x000000, 0.25, 1, 0, 0]);
    expect(parts.steps(7, 1)).toBe(true);
    expect(parts.steps(7, 3)).toBe(false);
    expect(parts.steps(4, 4)).toBe(true);
  });

  it('moves path points but leaves the ends of subpaths alone, and a petal wrapping to the top of rosefall stays where it is', () => {
    const a = frame([7, 0, 3, 0, 0xffffff, 1, 0, 0, 0, 0], [0, 0, 10, 10, NaN, 1, 90, 90]);
    const b = frame([7, 0, 3, 0, 0xffffff, 1, 0, 0, 0, 0], [10, 10, 20, 20, NaN, 1, 0, 0]);
    const plain = Array.from(parts.tweenFrame(a, b, 0.5, false).pts);
    expect(plain.slice(0, 4)).toEqual([5, 5, 15, 15]);
    expect(Number.isNaN(plain[4])).toBe(true);
    expect(plain.slice(5)).toEqual([1, 45, 45]);
    // Rosefall: a path whose every point rose more than half the window wrapped; it is not swept back up.
    const rose = Array.from(parts.tweenFrame(a, b, 0.5, true).pts);
    expect(rose.slice(0, 4)).toEqual([5, 5, 15, 15]);
    expect(rose.slice(6)).toEqual([0, 0]);
  });

  it('follows only a frame with the same commands in the same order over the same points (scene.rs same_shapes)', () => {
    const a = frame([1, 0, 0, 10, 10, 0, 1, 1, 0, 0, 7, 0, 2, 0, 1, 1, 0, 0, 0, 0], [0, 0, 1, 1]);
    expect(parts.sameShapes(a, Float64Array.from([1, 5, 5, 10, 10, 0, 2, 1, 0, 0, 7, 0, 2, 3, 1, 1, 0, 0, 0, 0]), 2, Float64Array.from([2, 2, 3, 3]), 2)).toBe(true);
    expect(parts.sameShapes(a, Float64Array.from([2, 5, 5, 10, 10, 0, 2, 1, 0, 0, 7, 0, 2, 3, 1, 1, 0, 0, 0, 0]), 2, Float64Array.from([2, 2, 3, 3]), 2)).toBe(false);
    expect(parts.sameShapes(a, Float64Array.from([1, 5, 5, 10, 10, 0, 2, 1, 0, 0, 7, 1, 2, 3, 1, 1, 0, 0, 0, 0]), 2, Float64Array.from([2, 2, 3, 3]), 2)).toBe(false);
    expect(parts.sameShapes(a, Float64Array.from([1, 5, 5, 10, 10, 0, 2, 1, 0, 0]), 1, Float64Array.from([2, 2, 3, 3]), 2)).toBe(false);
    expect(parts.sameShapes(a, Float64Array.from([1, 5, 5, 10, 10, 0, 2, 1, 0, 0, 7, 0, 2, 3, 1, 1, 0, 0, 0, 0]), 2, Float64Array.from([2, 2]), 1)).toBe(false);
  });

  it('shows the frame due, and the next one with how far along when it follows (scene.rs shown_at)', () => {
    const at = (t: number, follows = true) => ({ ...frame([]), at: t, follows });
    const frames = [at(0), at(100), at(280, false)];
    expect(parts.shownAt(frames, -5)).toEqual([frames[0], null, 0]);
    expect(parts.shownAt(frames, 25)).toEqual([frames[0], frames[1], 0.25]);
    expect(parts.shownAt(frames, 160)).toEqual([frames[1], null, 0]);
    expect(parts.shownAt(frames, 300)).toEqual([frames[2], null, 0]);
    expect(parts.shownAt([], 0)).toBeNull();
  });
});

describe('the page between frames', () => {
  it('at Fluid computes a following scene 15 times a second and draws it 60 times, moving the shape in between', () => {
    const page = runPage(SLIDES, { cost: () => 1, motion: 'fluid' });
    page.load();
    // Stats come with the first frame, then every 5 s.
    page.advance(6000);
    // Painted positions fall between the computed ones: the rect moves at every paint.
    const painted = xs(page).slice(10, 100);
    const computed = new Set(page.times.map((t) => t * 100));
    expect(painted.filter((x) => !computed.has(x)).length).toBeGreaterThan(50);
    for (let i = 1; i < painted.length; i++) expect(painted[i]).toBeGreaterThanOrEqual(painted[i - 1]);
    expect(page.posted.filter((m) => m.type === 'stats').pop()).toMatchObject({ interval: 66.67 });
  });

  it('draws a frame and a half behind the scene: each paint shows where the scene was 1.5 intervals before it', () => {
    // Wall time of every computed frame, and of every paint with the x it drew.
    const computedAt: { at: number; x: number }[] = [];
    let page: ReturnType<typeof runPage> | null = null;
    page = runPage(SLIDES, { cost: (t) => (computedAt.push({ at: page!.now(), x: t * 100 }), 20) });
    page.load();
    const start = page.now();
    const painted: { at: number; x: number }[] = [];
    let seen = 0;
    for (let ms = 0; ms < 4000; ms++) {
      page.advance(1);
      const rects = page.fake.calls.filter((c) => c.call === 'fillRect');
      if (rects.length > seen) painted.push({ at: page.now(), x: rects[rects.length - 1].args[0] as number });
      seen = rects.length;
    }
    // Where the scene's rect was at wall time `at`, between the frames computed around it.
    const sceneAt = (at: number) => {
      for (let i = 1; i < computedAt.length; i++) {
        const [a, b] = [computedAt[i - 1], computedAt[i]];
        if (at >= a.at && at <= b.at) return a.x + ((b.x - a.x) * (at - a.at)) / (b.at - a.at);
      }
      return null;
    };
    const interval = 80;
    // After the ten frames too slow in a row that start the tween (page.ts SLOW_FRAMES), and two more to follow.
    const checked = painted.filter((p) => p.at > start + 1500 && sceneAt(p.at - interval * 1.5) !== null);
    expect(checked.length).toBeGreaterThan(40);
    for (const p of checked) expect(p.x).toBeCloseTo(sceneAt(p.at - interval * 1.5)!, 0);
    // Not one interval behind, nor none.
    expect(checked.filter((p) => Math.abs(p.x - sceneAt(p.at - interval)!) < 1).length).toBeLessThan(checked.length / 4);
  });

  it('at Fluid computes 15 a second and draws 60', () => {
    const page = runPage(SLIDES, { cost: () => 1, motion: 'fluid' });
    page.load();
    page.advance(5000);
    expect(page.times.length).toBeGreaterThanOrEqual(72);
    expect(page.times.length).toBeLessThanOrEqual(82);
    expect(paints(page)).toBeGreaterThanOrEqual(290);
    expect(paints(page)).toBeLessThanOrEqual(305);
  });

  it('a heavier scene keeps the tween’s share: 25 % at Smooth (the phone’s)', () => {
    const page = runPage(SLIDES, { cost: () => 50 });
    page.load();
    page.advance(10_000);
    // 50 ms ÷ 0.25 = 200 ms a frame, drawn 20 times a second between them.
    expect(page.posted.filter((m) => m.type === 'stats').pop()).toMatchObject({ interval: 200 });
    // Once ten frames in a row were too slow (2 s at 200 ms), and the next two follow one another.
    expect(paints(page)).toBeGreaterThanOrEqual(150);
  });

  it('draws every frame as it comes at Calm, for the rain scenes and when frames do not follow', () => {
    const calm = runPage(SLIDES, { cost: () => 1, motion: 'calm' });
    calm.load();
    calm.advance(5000);
    expect(paints(calm)).toBe(calm.times.length);
    const rain = runPage(SLIDES, { cost: () => 1, name: 'context-rain' });
    rain.load();
    rain.advance(5000);
    expect(paints(rain)).toBe(rain.times.length);
    expect(rain.times.length).toBeGreaterThan(95);
    const grows = runPage(GROWS, { cost: () => 1 });
    grows.load();
    grows.advance(5000);
    expect(paints(grows)).toBe(grows.times.length);
  });

  it('held still while it moves between frames, it shows the latest frame and stops drawing', () => {
    const page = runPage(SLIDES, { cost: () => 1, motion: 'fluid' });
    page.load();
    page.advance(2000);
    page.control({ type: 'set', motion: 'smooth', moving: false });
    page.advance(200);
    const last = page.times[page.times.length - 1];
    expect(xs(page).pop()).toBe(last * 100);
    const before = paints(page);
    page.advance(60_000);
    expect(paints(page)).toBe(before);
    expect(page.timers).toEqual([]);
  });

  it('follows a new motion: from Smooth’s tween to Calm draws each frame again', () => {
    const page = runPage(SLIDES, { cost: () => 20 });
    page.load();
    page.advance(3000);
    page.control({ type: 'set', motion: 'calm', moving: true });
    page.advance(200);
    const paintsBefore = paints(page);
    const framesBefore = page.times.length;
    page.advance(2000);
    expect(paints(page) - paintsBefore).toBe(page.times.length - framesBefore);
  });
});

describe('the sky and the veil (mod.rs paint_sky, paint_veil, veil_alpha)', () => {
  it('veil: clear at the sides, 0.85 × veil in the middle, smoothstep shoulders from 0.1 to 0.36 and 0.64 to 0.9', () => {
    expect(veilAlpha(0.5, 0)).toBe(0);
    expect(veilAlpha(0.5, 0.1)).toBe(0);
    expect(veilAlpha(0.5, 0.5)).toBeCloseTo(0.425, 6);
    expect(veilAlpha(0.5, 0.36)).toBeCloseTo(0.425, 6);
    expect(veilAlpha(0.5, 0.23)).toBeCloseTo(0.2125, 6);
    expect(veilAlpha(1, 0.77)).toBeCloseTo(0.425, 6);
    expect(veilAlpha(0.5, 1)).toBe(0);
  });

  it('paints the sky under the scene and the veil over it, in the theme’s bg; none without them', () => {
    const html = scenePage({ ...PAGE_DEFAULTS, code: SLIDES, sky: ['#102030', '#405060', '#708090'], veil: 0.5, theme: { ...PAGE_DEFAULTS.theme, bg: '#0a0b0c' } })!;
    expect(html).toContain('#gn-sky{position:fixed;inset:0;background:linear-gradient(180deg,#102030 0%,#405060 50%,#708090 100%)}');
    expect(html).toMatch(/#gn-veil\{position:fixed;inset:0;pointer-events:none;background:linear-gradient\(90deg,rgba\(10,11,12,0\) 0%,rgba\(10,11,12,0\) 10%,.*rgba\(10,11,12,0\.425\) 50%,.*rgba\(10,11,12,0\) 100%\)\}/);
    expect(html.indexOf('<div id="gn-sky">')).toBeLessThan(html.indexOf('<canvas id="scene">'));
    expect(html.indexOf('<div id="gn-veil">')).toBeGreaterThan(html.indexOf('<canvas id="scene">'));
    const one = scenePage({ ...PAGE_DEFAULTS, code: SLIDES, sky: ['#102030'] })!;
    expect(one).toContain('#gn-sky{position:fixed;inset:0;background:#102030}');
    const none = scenePage({ ...PAGE_DEFAULTS, code: SLIDES })!;
    expect(none).not.toContain('gn-sky');
    expect(none).not.toContain('gn-veil');
  });

  it('writes only #rrggbb colors into the page’s style', () => {
    const html = scenePage({ ...PAGE_DEFAULTS, code: SLIDES, sky: ['red;}</style><script>', '#112233'], veil: 0.5, theme: { ...PAGE_DEFAULTS.theme, bg: 'x}' } })!;
    expect(html).toContain('background:#112233}');
    expect(html).not.toContain('red;');
    expect(html).not.toContain('gn-veil');
  });
});

describe('an error that serialises long', () => {
  it('is cut to fit the message cap rather than dropped', () => {
    const page = runPage(`SCENES.x = { draw() { throw '\\u0001'.repeat(2000); } };`);
    page.load();
    page.advance(5000);
    const last = page.raw[page.raw.length - 1];
    expect(last.length).toBeLessThanOrEqual(SCENE_MESSAGE_LIMIT);
    const message = readSceneMessage(last);
    expect(message?.type).toBe('error');
    expect((message as { message: string }).message.length).toBeGreaterThan(300);
  });
});

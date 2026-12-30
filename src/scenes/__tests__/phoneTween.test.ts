import { fakeContext, kitFrame, runPage } from '../../testing/scenes/sceneHarness';

const NOW_AND_THEN = "let k = 0; SCENES.x = { draw(g, t) { k++; g.rect(t * 100, 10, 10, 10, '#ffffff'); if (k % 3 === 0) g.rect(0, 0, 1, 1, '#ffffff'); } };";
const SLIDES = "SCENES.x = { draw(g, t) { g.rect(t * 100, 10, 10, 10, '#ffffff'); } };";

const paints = (page: ReturnType<typeof runPage>) => page.fake.calls.filter((c) => c.call === 'clearRect').length;
const moving = (page: ReturnType<typeof runPage>) => page.fake.calls.filter((c) => c.call === 'fillRect' && c.args[2] === 10).map((c) => c.args[0] as number);

describe('when the page moves between frames at Smooth (page.ts tweening)', () => {
  const { parts } = runPage(SLIDES);
  const smooth = parts.tweenOf('smooth', 'x');
  const fluid = parts.tweenOf('fluid', 'x');

  it('at Fluid (computed slower than drawn) always', () => {
    expect(parts.tweening(fluid, 0, false)).toBe(true);
    expect(parts.tweening(fluid, 1, true)).toBe(true);
  });

  it('never without a tween (Calm, Still, the rain scenes)', () => {
    expect(parts.tweening(null, 1000, true)).toBe(false);
  });

  it('at Smooth only past 1.3 draw gaps a frame (frame and painting ÷ 25 %), and until back within 1.1', () => {
    expect(parts.tweening(smooth, 16, false)).toBe(false);
    expect(parts.tweening(smooth, 17, false)).toBe(true);
    expect(parts.tweening(smooth, 14, true)).toBe(true);
    expect(parts.tweening(smooth, 13.5, true)).toBe(false);
  });
});

describe('a scene whose frames follow only now and then (petals, jellyfish)', () => {
  it('cheap enough: every painting is a frame just computed, 20 a second, none held or repeated', () => {
    const page = runPage(NOW_AND_THEN, { cost: () => 1, paintCost: 2 });
    page.load();
    page.advance(10_000);
    expect(page.times.length / 10).toBeGreaterThanOrEqual(19.5);
    expect(paints(page)).toBe(page.times.length);
    const xs = moving(page);
    expect(xs).toEqual(page.times.map((t) => t * 100));
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]);
  });

  it('too slow to draw as computed: after a few frames that don’t follow, drawn as computed again, steadily', () => {
    const page = runPage(NOW_AND_THEN, { cost: () => 20 });
    page.load();
    page.advance(5000);
    const [frames, painted] = [page.times.length, paints(page)];
    page.advance(5000);
    expect(paints(page) - painted).toBe(page.times.length - frames);
    expect(moving(page).slice(painted)).toEqual(page.times.slice(frames).map((t) => t * 100));
    const gaps = page.clock.slice(frames).map((at, i, all) => (i ? at - all[i - 1] : 80)).slice(1);
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(74);
  });
});

describe('a scene whose frames always follow', () => {
  it('a few slow frames (a long collection) don’t start moving between frames: it stays drawn as computed', () => {
    let n = 0;
    const page = runPage(SLIDES, { cost: () => (++n >= 20 && n < 26 ? 40 : 1) });
    page.load();
    page.advance(10_000);
    expect(paints(page)).toBe(page.times.length);
  });

  it('too slow to draw as computed (aurora on a slow phone): moved between frames, drawn 20 a second', () => {
    const page = runPage(SLIDES, { cost: () => 25 });
    page.load();
    page.advance(3000);
    const [frames, painted] = [page.times.length, paints(page)];
    page.advance(5000);
    expect((page.times.length - frames) / 5).toBeGreaterThanOrEqual(9.8);
    expect((page.times.length - frames) / 5).toBeLessThanOrEqual(10.6);
    expect((paints(page) - painted) / 5).toBeGreaterThanOrEqual(19);
  });
});

describe('the painter’s fewer calls, the same picture', () => {
  const parts = runPage(SLIDES).parts;

  function counted(withRoundRect: boolean) {
    const fake = fakeContext();
    const sets: string[] = [];
    let fill: unknown = '#000';
    Object.defineProperty(fake.ctx, 'fillStyle', {
      get: () => fill,
      set: (v) => {
        fill = v;
        if (typeof v === 'string') sets.push(v);
      },
    });
    if (withRoundRect) fake.ctx.roundRect = (...args: unknown[]) => void fake.calls.push({ call: 'roundRect', args });
    return { fake, sets };
  }
  function paint(body: string, withRoundRect: boolean) {
    const frame = kitFrame(`SCENES.x = { draw(g) { ${body} } };`);
    const { fake, sets } = counted(withRoundRect);
    parts.paint(fake.ctx, frame.api.out(), frame.n, frame.points, frame.pairs, 'monospace');
    return { calls: fake.calls, drawn: fake.drawn(), sets };
  }

  it('a rounded quad is the canvas’s own roundRect where it has one, with the corners clamped as before', () => {
    const { calls, drawn } = paint(`g.rect(10, 20, 30, 40, '#ff0000', 0.5, 4); g.ellipse(50, 60, 8, 4, '#0000ff', 0.25); g.rect(0, 0, 4, 4, '#ffffff', 1, 9);`, true);
    expect(calls.filter((c) => c.call === 'roundRect').map((c) => c.args)).toEqual([
      [10, 20, 30, 40, 4],
      [42, 56, 16, 8, 4],
      [0, 0, 4, 4, 2],
    ]);
    expect(calls.filter((c) => c.call === 'arcTo')).toEqual([]);
    expect(drawn.map((c) => [c.call, c.fillStyle])).toEqual([
      ['fill', 'rgba(255,0,0,0.5)'],
      ['fill', 'rgba(0,0,255,0.25)'],
      ['fill', 'rgba(255,255,255,1)'],
    ]);
  });

  it('without roundRect it is traced with arcs, as before', () => {
    const { calls } = paint(`g.rect(10, 20, 30, 40, '#ff0000', 0.5, 4);`, false);
    expect(calls.filter((c) => c.call === 'arcTo')).toHaveLength(4);
  });

  it('a color is handed to the canvas only when it changes; each shape is filled in its own', () => {
    const { drawn, sets } = paint(`
      g.rect(0, 0, 1, 1, '#ff0000'); g.rect(2, 0, 1, 1, '#ff0000'); g.text(5, 5, 'a', '#ff0000');
      g.glow(10, 10, 5, '#ffffff'); g.rect(4, 0, 1, 1, '#ff0000'); g.rect(6, 0, 1, 1, '#00ff00');
    `, true);
    expect(drawn.map((c) => c.fillStyle)).toEqual(['rgba(255,0,0,1)', 'rgba(255,0,0,1)', 'rgba(255,0,0,1)', expect.objectContaining({ kind: 'radial' }), 'rgba(255,0,0,1)', 'rgba(0,255,0,1)']);
    expect(sets).toEqual(['rgba(255,0,0,1)', 'rgba(255,0,0,1)', 'rgba(0,255,0,1)']);
  });

  it('colors read the same past the number it keeps (4096), and a glyph’s text is its code point', () => {
    for (let i = 0; i < 5000; i++) parts.color(0x102030, i / 5000);
    expect(parts.color(0x102030, 0.5)).toBe('rgba(16,32,48,0.5)');
    expect(parts.color(0x123456, 2)).toBe('rgba(18,52,86,1)');
    const { drawn } = paint(`g.text(5, 5, '🌸', '#ffffff'); g.text(9, 5, '🌸', '#ffffff');`, true);
    expect(drawn.map((c) => c.args[0])).toEqual(['🌸', '🌸']);
  });
});

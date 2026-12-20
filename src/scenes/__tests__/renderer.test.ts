import { FAKE_ASCENT, FAKE_DESCENT, fakeContext, kitFrame, runPage, type FakeGradient } from '../testing/sceneHarness';

const parts = runPage("SCENES.x = { draw() {} };").parts;

/** Draw `body` (a draw(g) body) through the kit, then paint it. */
function drawn(body: string, family = 'monospace') {
  const frame = kitFrame(`SCENES.x = { draw(g) { ${body} } };`);
  const fake = fakeContext();
  parts.paint(fake.ctx, frame.api.out(), frame.n, frame.points, Math.min(frame.pairs, frame.points.length / 2), family);
  return { ops: frame.commands.map((c) => c[0]), commands: frame.commands, calls: fake.calls, drawn: fake.drawn() };
}

describe('kit op codes', () => {
  it('are the ten-number commands kit.js writes for each drawing call', () => {
    const { ops, commands } = drawn(`
      g.rect(10, 20, 30, 40, '#ff0000', 0.5, 4);
      g.ellipse(50, 60, 8, 4, '#0000ff');
      g.text(100, 100, 'A', '#123456', 1, 20, true);
      g.glow(70, 80, 16, '#ffffff');
      g.gradient(0, 0, 100, 50, 180, '#000000', '#ffffff', 0.5);
      g.line(0, 0, 10, 10, 'rgb(1, 2, 3)', 1, 2);
      g.poly([0, 0, 10, 0, 10, 10], '#ff00ff');
      path().rect(20, 20, 10, 10).fillGradient(90, '#ff0000', '#0000ff');
    `);
    expect(ops).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(commands.every((c) => c.length === 10)).toBe(true);
    // rect: x, y, w, h, radius, color, alpha
    expect(commands[0].slice(1, 8)).toEqual([10, 20, 30, 40, 4, 0xff0000, 0.5]);
  });
});

describe('painting each op', () => {
  it('1 rect: a quad with rounded corners, or a plain fill without a radius; faint ones skipped', () => {
    const { drawn: d, calls } = drawn(`
      g.rect(10, 20, 30, 40, '#ff0000', 0.5, 4);
      g.rect(1, 2, 3, 4, '#00ff0080');
      g.rect(0, 0, 9, 9, '#ffffff', 0.004);
    `);
    expect(d.map((c) => [c.call, c.fillStyle])).toEqual([
      ['fill', 'rgba(255,0,0,0.5)'],
      ['fillRect', 'rgba(0,255,0,0.5019607843137255)'],
    ]);
    expect(calls.filter((c) => c.call === 'arcTo')).toHaveLength(4);
    expect(calls.find((c) => c.call === 'arcTo')!.args).toEqual([40, 20, 40, 60, 4]);
    expect(d[1].args).toEqual([1, 2, 3, 4]);
  });

  it('2 ellipse: the bounds quad with corners of the smaller radius (GPUI)', () => {
    const { drawn: d, calls } = drawn(`g.ellipse(50, 60, 8, 4, '#0000ff', 0.25); g.circle(5, 5, 3, '#ffffff');`);
    expect(d.map((c) => [c.call, c.fillStyle])).toEqual([
      ['fill', 'rgba(0,0,255,0.25)'],
      ['fill', 'rgba(255,255,255,1)'],
    ]);
    expect(calls.find((c) => c.call === 'moveTo')!.args).toEqual([42 + 4, 56]);
    expect(calls.find((c) => c.call === 'arcTo')!.args).toEqual([58, 56, 58, 64, 4]);
  });

  it('3 glyph: centered on its cell, its size clamped to 4–200, bold, in the code font', () => {
    const { drawn: d } = drawn(`g.text(100, 100, 'AB', '#123456', 1, 20, true); g.text(5, 5, 'z', '#ffffff', 1, 400); g.text(5, 5, 'q', '#ffffff', 0.009);`, '"Fira Code", monospace');
    // paint_run: the baseline at y + (ascent − descent) / 2 of the font's box (here 3/4 and 1/4 of
    // the size).
    const baseline = (y: number, size: number) => y + (size * FAKE_ASCENT - size * FAKE_DESCENT) / 2;
    expect(d.map((c) => [c.args, c.font, c.fillStyle, c.textBaseline])).toEqual([
      [['A', 94, baseline(100, 20)], 'bold 20px "Fira Code", monospace', 'rgba(18,52,86,1)', 'alphabetic'],
      [['B', 106, baseline(100, 20)], 'bold 20px "Fira Code", monospace', 'rgba(18,52,86,1)', 'alphabetic'],
      [['z', 5, baseline(5, 200)], '200px "Fira Code", monospace', 'rgba(255,255,255,1)', 'alphabetic'],
    ]);
  });

  it('4 glow: a disc of the desktop falloff, the alpha in 64 steps; none when it rounds to 0', () => {
    const { drawn: d, calls } = drawn(`g.glow(70, 80, 16, '#ffffff', 1); g.glow(0, 0, 10, '#ffffff', 0.007);`);
    expect(d).toHaveLength(1);
    const g = d[0].fillStyle as FakeGradient;
    expect(g.kind).toBe('radial');
    expect(g.args).toEqual([70, 80, 0, 70, 80, 16]);
    // glow_picture: 1 − (1 − 0.085)^discs, 28 discs at the middle, 1 at the edge.
    expect(g.stops[0]).toEqual([0, `rgba(255,255,255,${1 - (1 - 0.085) ** 28})`]);
    expect(g.stops[g.stops.length - 1][0]).toBe(1);
    expect(g.stops[g.stops.length - 1][1]).toBe(`rgba(255,255,255,${1 - (1 - 0.085) ** 1})`);
    expect(calls.find((c) => c.call === 'arc')!.args).toEqual([70, 80, 16, 0, Math.PI * 2]);
  });

  it('5 gradient: a linear gradient over its box, 180° from top to bottom, each end with its alpha', () => {
    const { drawn: d } = drawn(`g.gradient(0, 0, 100, 50, 180, '#000000', '#ffffff', 0.5);`);
    expect(d[0].call).toBe('fillRect');
    expect(d[0].args).toEqual([0, 0, 100, 50]);
    const g = d[0].fillStyle as FakeGradient;
    expect(g.kind).toBe('linear');
    expect(g.args.map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([50, 0, 50, 50]);
    expect(g.stops).toEqual([
      [0, 'rgba(0,0,0,0.5)'],
      [1, 'rgba(255,255,255,0.5)'],
    ]);
  });

  it('6 line: a stroke at least half a pixel wide', () => {
    const { drawn: d, calls } = drawn(`g.line(0, 0, 10, 10, 'rgb(1, 2, 3)', 1, 2); g.line(1, 1, 2, 2, '#ffffff', 1, 0.1);`);
    expect(d.map((c) => [c.call, c.strokeStyle, c.lineWidth])).toEqual([
      ['stroke', 'rgba(1,2,3,1)', 2],
      ['stroke', 'rgba(255,255,255,1)', 0.5],
    ]);
    expect(calls.filter((c) => c.call === 'lineTo')[0].args).toEqual([10, 10]);
  });

  it('7 path: a polygon fills closed (even-odd), a polyline strokes open, a closed path strokes closed', () => {
    const { ops, drawn: d, calls } = drawn(`
      g.poly([0, 0, 10, 0, 10, 10], '#ff00ff');
      g.polyline([0, 0, 5, 5, 10, 0], '#00ffff', 1, 3);
      path().moveTo(0, 0).lineTo(4, 0).lineTo(4, 4).close().stroke('#ffff00', 1, 2);
    `);
    expect(ops).toEqual([7, 7, 7]);
    expect(d.map((c) => [c.call, c.args, c.fillStyle, c.strokeStyle, c.lineWidth])).toEqual([
      ['fill', ['evenodd'], 'rgba(255,0,255,1)', '#000', 1],
      ['stroke', [], 'rgba(255,0,255,1)', 'rgba(0,255,255,1)', 3],
      ['stroke', [], 'rgba(255,0,255,1)', 'rgba(255,255,0,1)', 2],
    ]);
    // Closed: the polygon and the closed path; the polyline stays open.
    const segments = calls.map((c) => c.call).join(' ').split('beginPath').slice(1);
    expect(segments.map((s) => s.includes('closePath'))).toEqual([true, false, true]);
  });

  it('7 path: a command pointing past the points draws nothing', () => {
    const fake = fakeContext();
    parts.paint(fake.ctx, [7, 0, 5, 0, 0xffffff, 1, 0, 0, 0, 0], 1, new Float64Array([0, 0, 1, 1, NaN, 1]), 3, 'monospace');
    expect(fake.drawn()).toEqual([]);
  });

  it('8 path gradient: a filled path with a linear gradient over its bounds', () => {
    const { drawn: d } = drawn(`path().rect(20, 20, 10, 10).fillGradient(90, '#ff0000', '#0000ff', 0.5);`);
    expect(d.map((c) => [c.call, c.args])).toEqual([['fill', ['evenodd']]]);
    const g = d[0].fillStyle as FakeGradient;
    // 90°: left to right across the bounds 20–30.
    expect(g.args.map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([20, 25, 30, 25]);
    expect(g.stops).toEqual([
      [0, 'rgba(255,0,0,0.5)'],
      [1, 'rgba(0,0,255,0.5)'],
    ]);
  });

  it('follows the kit transforms: translated shapes stay quads, turned ones become outlines', () => {
    const { ops, commands } = drawn(`g.translate(10, 5); g.rect(0, 0, 4, 4, '#ffffff'); g.rotate(0.5); g.rect(0, 0, 4, 4, '#ffffff');`);
    expect(ops).toEqual([1, 7]);
    expect(commands[0].slice(1, 5)).toEqual([10, 5, 4, 4]);
  });

  it('draws pixel art as one rect per run', () => {
    const { drawn: d } = drawn(`g.pixels(pixels(['aab.'], { a: '#ff0000', b: '#00ff00' }), 0, 0, 2);`);
    expect(d.map((c) => [c.call, c.args, c.fillStyle])).toEqual([
      ['fillRect', [0, 0, 4, 2], 'rgba(255,0,0,1)'],
      ['fillRect', [4, 0, 2, 2], 'rgba(0,255,0,1)'],
    ]);
  });
});

describe('ASCII scenes', () => {
  it('replay the cell and sprite engine through the same buffer: grid lines, cell squares and glyphs', () => {
    const frame = kitFrame(`SCENES.x = { cell: (x, y) => (x === 1 && y === 1 ? { bg: '#102030', fg: '#ffffff', ch: '#', a: 1 } : undefined) };`, 44, 44);
    // 3 + 3 grid lines (op 1, alpha 0.05), the cell's square (op 1, radius 3) and its glyph (op 3).
    expect(frame.commands.map((c) => c[0])).toEqual([1, 1, 1, 1, 1, 1, 1, 3]);
    const fake = fakeContext();
    parts.paint(fake.ctx, frame.api.out(), frame.n, frame.points, frame.pairs, 'monospace');
    const d = fake.drawn();
    expect(d.slice(0, 6).every((c) => c.call === 'fillRect' && c.fillStyle === 'rgba(160,180,255,0.05)')).toBe(true);
    expect([d[6].call, d[6].fillStyle]).toEqual(['fill', 'rgba(16,32,48,1)']);
    // kit.js `__put` sets the glyph's bold flag (its eighth number) to 1.
    expect([d[7].call, d[7].args, d[7].font]).toEqual(['fillText', ['#', 33, 34 + (13 * FAKE_ASCENT - 13 * FAKE_DESCENT) / 2], 'bold 13px monospace']);
  });
});

describe('colors', () => {
  it('reads the kit color as the desktop does: the low 24 bits, the alpha clamped to 0–1', () => {
    expect(parts.color(0x123456, 2)).toBe('rgba(18,52,86,1)');
    expect(parts.color(0x1ff0000, -1)).toBe('rgba(255,0,0,0)');
    expect(parts.color(NaN, NaN)).toBe('rgba(0,0,0,0)');
  });
});

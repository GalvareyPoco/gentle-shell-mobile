import { chartLayout, niceMax } from '../layout/chart';
import { chartDetails } from '../../testing/genui/fixtures';
import type { ChartSpec } from '../types';

describe('chart scales', () => {
  it('rounds the domain up to 1, 2, 5 or 10 times a power of ten', () => {
    expect([niceMax(0), niceMax(-3), niceMax(37), niceMax(100), niceMax(101), niceMax(0.3)]).toEqual([1, 1, 50, 100, 200, 0.5]);
  });

  it('sizes grouped bars to the largest value and labels the axis with the unit', () => {
    const layout = chartLayout(chartDetails.spec as ChartSpec);
    if (layout.type !== 'cartesian') throw new Error('expected axes');
    expect(layout.max).toBe(50);
    expect(layout.grid.map((g) => g.label)).toEqual(['0k', '25k', '50k']);
    expect(layout.bars).toHaveLength(6);
    const q3 = layout.bars.filter((b) => b.label === 'Q3');
    expect(q3[0].x + q3[0].w).toBeLessThanOrEqual(q3[1].x);
    expect(q3[1].h).toBeCloseTo((40 / 50) * layout.H);
  });

  it('stacks bars on each other and sizes the domain to the totals', () => {
    const layout = chartLayout({ ...(chartDetails.spec as ChartSpec), stacked: true });
    if (layout.type !== 'cartesian') throw new Error('expected axes');
    expect(layout.sums).toEqual([15, 35, 70]);
    expect(layout.max).toBe(100);
    const [north, south] = layout.bars.filter((b) => b.label === 'Q2');
    expect(south.y + south.h).toBeCloseTo(north.y);
    expect(north.x).toBe(south.x);
  });

  it('cuts a pie into slices whose angles sum to 360°, negatives counting as 0', () => {
    for (const type of ['pie', 'donut'] as const) {
      const layout = chartLayout({ type, labels: ['a', 'b', 'c', 'd'], series: [{ name: 's', values: [1, 2, 3, -4] }] });
      if (layout.type !== 'pie') throw new Error('expected a pie');
      expect(layout.slices.reduce((a, s) => a + s.sweep, 0)).toBeCloseTo(360);
      expect(layout.slices.map((s) => s.percent)).toEqual([17, 33, 50, 0]);
      expect(layout.slices[0].start).toBe(-90);
      expect(layout.donut).toBe(type === 'donut');
    }
  });

  it('draws one line or area point per label, and scatter on both axes', () => {
    const line = chartLayout({ type: 'area', labels: ['a', 'b', 'c'], series: [{ name: 's', values: [1, 3, 2] }] });
    if (line.type !== 'cartesian') throw new Error('expected axes');
    expect(line.lines[0].points.split(' ')).toHaveLength(3);
    expect(line.lines[0].area).toMatch(/z$/);
    const scatter = chartLayout({ type: 'scatter', series: [{ name: 's', points: [[3, 40], { x: 7, y: 9 }] }] });
    if (scatter.type !== 'cartesian') throw new Error('expected axes');
    expect([scatter.maxX, scatter.max]).toEqual([10, 50]);
    expect(scatter.dots).toHaveLength(2);
    expect(scatter.dots[1].cx).toBeGreaterThan(scatter.dots[0].cx);
  });
});

import { axisLabels, DAY, DAY_W, timelineLayout, timelineRows, todayChip } from '../layout/timeline';
import { timelineDetails } from '../testing/fixtures';
import type { TimelineSpec } from '../types';

describe('timelineRows and timelineLayout', () => {
  it('reads tasks as the reference does: inclusive ends, durations, progress as a fraction', () => {
    const rows = timelineRows(timelineDetails.spec as TimelineSpec);
    const start = Date.UTC(2026, 0, 12);
    expect(rows.map((r) => r.id)).toEqual(['design', 'build', 'ship']);
    expect(rows[1]).toMatchObject({ start, end: start + 9 * DAY, progress: 0.4 });
    expect(rows[0].progress).toBe(1);
    expect(rows[2]).toMatchObject({ milestone: true, start: rows[2].end });
    expect(timelineRows({ tasks: [{ id: 'x', start: 'soon' }] })).toEqual([]);
  });

  const layout = timelineLayout(timelineDetails.spec as TimelineSpec, 300)!;
  const row = (id: string) => layout.rows.find((r) => r.id === id)!;

  it('scales the bars from the first start to the day after the last end', () => {
    expect(row('design').x0).toBe(layout.trackX);
    const days = (Date.UTC(2026, 0, 24) - Date.UTC(2026, 0, 5)) / DAY;
    expect(row('design').x1 - row('design').x0).toBeCloseTo((5 / days) * 300);
    expect(row('build').x0).toBeGreaterThan(row('design').x1);
    expect(row('build').fill).toBeCloseTo((row('build').x1 - row('build').x0) * 0.4);
    expect(layout.scale.map((s) => s.label)).toEqual(['Jan 5', 'Jan 23']);
  });

  it('puts each group under its heading, rows in order, without overlap', () => {
    expect(layout.groups.map((g) => g.label)).toEqual(['Phase 1', 'Phase 2']);
    expect(layout.groups[0].y).toBeLessThan(row('design').y);
    expect(row('design').y).toBeLessThan(row('build').y);
    expect(layout.groups[1].y).toBeGreaterThan(row('build').y);
    expect(layout.groups[1].y).toBeLessThan(row('ship').y);
  });

  it('draws each dependency from the end of the earlier task to the start of the later one', () => {
    expect(layout.deps.map((d) => `${d.from}->${d.to}`)).toEqual(['design->build', 'build->ship']);
    const dep = layout.deps[0];
    expect(dep.points[0]).toEqual({ x: row('design').x1, y: row('design').y });
    expect(dep.points[dep.points.length - 1]).toEqual({ x: row('build').x0, y: row('build').y });
  });
});

const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (d: number) => {
  const date = new Date(d * 86400000);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};
const FONT = 10.5;
const CHAR = FONT * 0.6;
const box = (l: { x: number; text: string }) => ({ a: l.x, b: l.x + l.text.length * CHAR });

function expectNoOverlap(boxes: { a: number; b: number }[]) {
  const sorted = [...boxes].sort((p, q) => p.a - q.a);
  for (let i = 1; i < sorted.length; i++) expect(sorted[i].a).toBeGreaterThanOrEqual(sorted[i - 1].b);
}

describe('axisLabels', () => {
  const origin = day(2026, 12, 16);
  const last = day(2027, 1, 10);

  it('Today on Dec 18: no label covers another or sits under the chip; each month is named once', () => {
    const today = day(2026, 12, 18);
    const chip = todayChip(origin, today, 44);
    const labels = axisLabels({ origin, last, today, month, fontSize: FONT, chipW: 44 });
    expectNoOverlap([...labels.map(box), { a: chip.x, b: chip.x + chip.w }]);
    expect(labels.filter((l) => l.text === 'Dec 2026')).toHaveLength(1);
    expect(labels.filter((l) => l.text === 'Jan 2027')).toHaveLength(1);
    // The chip sits on today's line.
    expect(chip.x + 22).toBe((today - origin) * DAY_W + DAY_W / 2);
    // Day numbers fill the free days.
    expect(labels.some((l) => l.text === '25')).toBe(true);
    // A label is on its day.
    for (const l of labels) expect(l.x).toBe((l.day - origin) * DAY_W + 4);
  });

  it('without Today on the axis the month label is on the first day, and the numbers after it start where it ends', () => {
    const labels = axisLabels({ origin, last, today: day(2025, 1, 1), month, fontSize: FONT, chipW: 44 });
    expect(labels[0]).toEqual({ day: origin, x: 4, text: 'Dec 2026' });
    expectNoOverlap(labels.map(box));
    expect(labels.find((l) => l.day === origin + 1)).toBeUndefined();
    expect(labels[1].text).toMatch(/^\d+$/);
    expect(labels[1].x).toBeGreaterThanOrEqual(box(labels[0]).b);
    expect(labels[1].day).toBeLessThanOrEqual(origin + 3);
    expect(labels.find((l) => l.day === day(2027, 1, 1))?.text).toBe('Jan 2027');
  });

  it('too dense: numbers that have no room are left out', () => {
    const big = 20;
    const labels = axisLabels({ origin, last, today: null, month, fontSize: big, chipW: 44 });
    const boxes = labels.map((l) => ({ a: l.x, b: l.x + l.text.length * big * 0.6 }));
    expectNoOverlap(boxes);
    const numbers = labels.filter((l) => /^\d+$/.test(l.text));
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.length).toBeLessThan(last - origin);
  });
});

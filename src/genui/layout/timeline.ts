import { formatShortDate } from '../../i18n';
import { days as daysOf, groupsOf, type Timeline } from '../model/timeline';
import { COLORS, color } from '../palette';
import type { TimelineSpec } from '../types';
import { arr, isObject, str } from '../util';

export const DAY = 86400000;

const dateOf = (text: unknown): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text || ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
};

export interface TimelineRow {
  id: string;
  label: string;
  start: number;
  /** Inclusive, as the start of its day. */
  end: number;
  progress: number;
  group: string;
  milestone: boolean;
  tint: unknown;
  dependsOn: string[];
}

export function timelineRows(spec: TimelineSpec): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const t of arr<Record<string, unknown>>(spec.tasks)) {
    if (!isObject(t)) continue;
    const start = dateOf(t.start);
    if (start == null) continue;
    const end = dateOf(t.end) ?? (Number(t.duration) > 0 ? start + (Number(t.duration) - 1) * DAY : start);
    let progress = Number(t.progress) || 0;
    if (progress > 1) progress /= 100;
    const deps = Array.isArray(t.dependsOn) ? t.dependsOn.map(str) : t.dependsOn != null ? [str(t.dependsOn)] : [];
    rows.push({
      id: str(t.id),
      label: str(t.label || t.id),
      start,
      end: Math.max(start, end),
      progress: Math.min(1, Math.max(0, progress)),
      group: str(t.group || ''),
      milestone: Boolean(t.milestone),
      tint: t.color,
      dependsOn: deps.filter(Boolean),
    });
  }
  return rows;
}

/** A day as the scale says it ("Mar 5" / "5 mar"), on the UTC calendar. */
export const formatDay = (t: number): string => formatShortDate(Math.floor(t / DAY));

export interface PlacedTask extends TimelineRow {
  y: number;
  x0: number;
  x1: number;
  fill: number;
  color: string;
}

export interface PlacedDependency {
  from: string;
  to: string;
  late: boolean;
  points: { x: number; y: number }[];
}

export interface TimelineLayout {
  width: number;
  height: number;
  trackX: number;
  trackW: number;
  labelW: number;
  rows: PlacedTask[];
  groups: { label: string; y: number }[];
  deps: PlacedDependency[];
  scale: { x: number; label: string; anchor: 'start' | 'end' }[];
}

export const LABEL_W = 112;
const SCALE_H = 22;
const GROUP_H = 22;
const ROW_H = 30;

export function timelineLayout(spec: TimelineSpec, trackW = 320): TimelineLayout | null {
  const rows = timelineRows(spec);
  if (!rows.length) return null;
  const min = Math.min(...rows.map((r) => r.start));
  const max = Math.max(...rows.map((r) => r.end)) + DAY;
  const span = max - min;
  const trackX = LABEL_W + 8;
  const xOf = (t: number) => trackX + ((t - min) / span) * trackW;

  const groups: TimelineLayout['groups'] = [];
  const placed: PlacedTask[] = [];
  let y = SCALE_H;
  for (const g of [...new Set(rows.map((r) => r.group))]) {
    if (g) {
      groups.push({ label: g, y: y + GROUP_H / 2 });
      y += GROUP_H;
    }
    for (const r of rows.filter((row) => row.group === g)) {
      const x0 = xOf(r.start);
      const x1 = r.milestone ? x0 : xOf(r.end + DAY);
      placed.push({
        ...r,
        y: y + ROW_H / 2,
        x0,
        x1,
        fill: (x1 - x0) * r.progress,
        color: color(r.tint, r.milestone ? COLORS.gold : COLORS.pink),
      });
      y += ROW_H;
    }
  }

  const byId = new Map(placed.map((r) => [r.id, r]));
  const deps: PlacedDependency[] = [];
  for (const task of placed) {
    for (const on of task.dependsOn) {
      const dep = byId.get(on);
      if (!dep || dep === task) continue;
      const mx = dep.x1 + 6;
      deps.push({
        from: dep.id,
        to: task.id,
        late: dep.milestone ? task.start < dep.start : task.start <= dep.end,
        points: [
          { x: dep.x1, y: dep.y },
          { x: mx, y: dep.y },
          { x: mx, y: task.y },
          { x: task.x0, y: task.y },
        ],
      });
    }
  }
  return {
    width: trackX + trackW + 8,
    height: y + 4,
    trackX,
    trackW,
    labelW: LABEL_W,
    rows: placed,
    groups,
    deps,
    scale: [
      { x: trackX, label: formatDay(min), anchor: 'start' },
      { x: trackX + trackW, label: formatDay(max - DAY), anchor: 'end' },
    ],
  };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DAY_W = 26;
export const GANTT_ROW = 36;
export const BAR_H = 20;
export const GROUP_ROW = 30;
export const GANTT_LABEL_W = 190;
const MARGIN_DAYS = 2;

export interface GanttLayout {
  origin: number;
  last: number;
  bars: Rect[];
  rows: Rect[];
  groups: { name: string; rect: Rect }[];
  links: [number, number, { x: number; y: number }[]][];
  bounds: Rect;
}

export const xOfDay = (l: GanttLayout, day: number): number => (day - l.origin) * DAY_W;

export interface AxisLabel {
  day: number;
  x: number;
  text: string;
}

const LABEL_INSET = 4;
const LABEL_GAP = 4;
const CHIP_BACK = 22;

export function todayChip(origin: number, today: number, w: number): { x: number; w: number } {
  return { x: (today - origin) * DAY_W + DAY_W / 2 - CHIP_BACK, w };
}

export interface AxisSpec {
  origin: number;
  last: number;
  today: number | null;
  month: (day: number) => string;
  fontSize: number;
  chipW: number;
}

export function axisLabels({ origin, last, today, month, fontSize, chipW }: AxisSpec): AxisLabel[] {
  const taken: { a: number; b: number }[] = [];
  if (today != null && today >= origin && today <= last) {
    const chip = todayChip(origin, today, chipW);
    taken.push({ a: chip.x, b: chip.x + chip.w });
  }
  const char = fontSize * 0.6;
  const at = (day: number, text: string) => {
    const x = (day - origin) * DAY_W + LABEL_INSET;
    return { day, x, text, a: x, b: x + text.length * char };
  };
  const free = (box: { a: number; b: number }) => taken.every((t) => box.b + LABEL_GAP <= t.a || box.a >= t.b + LABEL_GAP);
  const dateOf = (day: number) => new Date(day * DAY).getUTCDate();
  const labels: AxisLabel[] = [];
  const named = new Set<number>();
  const place = (l: ReturnType<typeof at>) => {
    taken.push(l);
    labels.push({ day: l.day, x: l.x, text: l.text });
  };
  for (let day = origin; day <= last; day++) {
    if (day !== origin && dateOf(day) !== 1) continue;
    const text = month(day);
    for (let d = day; d <= last && (d === day || dateOf(d) !== 1); d++) {
      const l = at(d, text);
      if (!free(l)) continue;
      place(l);
      named.add(d);
      break;
    }
  }
  for (let day = origin; day <= last; day++) {
    if (named.has(day) || day === origin || dateOf(day) === 1) continue;
    const l = at(day, String(dateOf(day)));
    if (free(l)) place(l);
  }
  return labels.sort((p, q) => p.day - q.day);
}

const contains = (r: Rect, p: { x: number; y: number }, by = 0) => p.x >= r.x - by && p.x <= r.x + r.w + by && p.y >= r.y - by && p.y <= r.y + r.h + by;

export function taskAt(l: GanttLayout, p: { x: number; y: number }): number | null {
  const bar = l.bars.findIndex((r) => contains(r, p, 3));
  if (bar >= 0) return bar;
  const row = l.rows.findIndex((r) => contains(r, p));
  return row >= 0 ? row : null;
}

/** The Gantt of `tl`, with day `origin` at x = 0 when given (a drag keeps the axis still). */
export function ganttLayout(tl: Timeline, origin?: number): GanttLayout {
  const first = tl.tasks.length ? Math.min(...tl.tasks.map((t) => t.start)) : 0;
  const lastEnd = tl.tasks.length ? Math.max(...tl.tasks.map((t) => t.end)) : first + 14;
  const o = origin ?? first - MARGIN_DAYS;
  const last = lastEnd + MARGIN_DAYS + 1;
  const x = (day: number) => (day - o) * DAY_W;
  const width = x(last + 1);
  const bars: Rect[] = tl.tasks.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  const rows: Rect[] = tl.tasks.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  const groups: GanttLayout['groups'] = [];
  let y = 0;
  for (const group of groupsOf(tl)) {
    if (group != null) {
      groups.push({ name: group, rect: { x: -GANTT_LABEL_W, y, w: GANTT_LABEL_W + width, h: GROUP_ROW } });
      y += GROUP_ROW;
    }
    tl.tasks.forEach((t, i) => {
      if (t.group !== group) return;
      rows[i] = { x: -GANTT_LABEL_W, y, w: GANTT_LABEL_W + width, h: GANTT_ROW };
      const mid = y + GANTT_ROW / 2;
      bars[i] = t.milestone
        ? { x: x(t.start) + DAY_W / 2 - BAR_H / 2, y: mid - BAR_H / 2, w: BAR_H, h: BAR_H }
        : { x: x(t.start), y: mid - BAR_H / 2, w: daysOf(t) * DAY_W, h: BAR_H };
      y += GANTT_ROW;
    });
  }
  const links: GanttLayout['links'] = [];
  tl.tasks.forEach((t, ti) => {
    for (const d of t.dependsOn) {
      const di = tl.tasks.findIndex((x2) => x2.id === d);
      if (di >= 0) links.push([di, ti, link(bars[di], bars[ti])]);
    }
  });
  return { origin: o, last, bars, rows, groups, links, bounds: { x: -GANTT_LABEL_W, y: 0, w: GANTT_LABEL_W + width, h: Math.max(y, GANTT_ROW) } };
}

export function link(from: Rect, to: Rect): { x: number; y: number }[] {
  const STUB = 20;
  const a = { x: from.x + from.w, y: from.y + from.h / 2 };
  const b = { x: to.x, y: to.y + to.h / 2 };
  const level = Math.abs(a.y - b.y) < 1;
  if (level && b.x >= a.x) return [a, b];
  if (!level && b.x - a.x >= 2 * STUB) {
    const x = b.x - STUB;
    return [a, { x, y: a.y }, { x, y: b.y }, b];
  }
  const y = b.y + (a.y < b.y ? -GANTT_ROW / 2 : GANTT_ROW / 2);
  const out = a.x + STUB;
  const back = b.x - STUB;
  return [a, { x: out, y: a.y }, { x: out, y }, { x: back, y }, { x: back, y: b.y }, b];
}

export function roundedPath(points: { x: number; y: number }[], r = 6): string {
  if (points.length < 2) return '';
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [p, c, n] = [points[i - 1], points[i], points[i + 1]];
    const r1 = Math.min(r, Math.hypot(c.x - p.x, c.y - p.y) / 2, Math.hypot(n.x - c.x, n.y - c.y) / 2);
    const toward = (q: { x: number; y: number }) => {
      const len = Math.hypot(q.x - c.x, q.y - c.y) || 1;
      return { x: c.x + ((q.x - c.x) / len) * r1, y: c.y + ((q.y - c.y) / len) * r1 };
    };
    const s = toward(p);
    const e = toward(n);
    d += ` L${s.x},${s.y} Q${c.x},${c.y} ${e.x},${e.y}`;
  }
  const end = points[points.length - 1];
  return `${d} L${end.x},${end.y}`;
}

import { seriesColor } from '../palette';
import type { ChartSpec } from '../types';
import { arr, clip, isObject, str } from '../util';

export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);

export interface Slice {
  /** Degrees, clockwise from 3 o'clock; the first starts at -90. */
  start: number;
  sweep: number;
  d: string;
  color: string;
  value: number;
  label: string;
  percent: number;
  index: number;
}

export interface PieLayout {
  type: 'pie';
  donut: boolean;
  size: number;
  total: number;
  slices: Slice[];
  cx: number;
  cy: number;
  radius: number;
  inner: number;
}

export interface CartesianLayout {
  type: 'cartesian';
  kind: 'bar' | 'line' | 'area' | 'scatter';
  W: number;
  H: number;
  L: number;
  B: number;
  width: number;
  height: number;
  max: number;
  maxX: number;
  sums: number[];
  bars: { x: number; y: number; w: number; h: number; color: string; series: string; label: string; value: number; si: number; index: number }[];
  lines: { points: string; area: string | null; color: string; series: string }[];
  dots: { cx: number; cy: number; color: string; series: string; value: [number, number]; si: number; index: number }[];
  xLabels: { x: number; label: string }[];
  grid: { y: number; label: string }[];
}

export type ChartLayout = PieLayout | CartesianLayout;

const R = 100;
const INNER = 58;

export const PLOT_H = 256;
const ROOM = { left: 44, bottom: 24, top: 10, right: 14 };

export interface ChartSize {
  width: number;
  height: number;
}

function slicePath(start: number, sweep: number, inner: number, outer: number): string {
  const p = (a: number, r: number) => `${Math.cos(a) * r},${Math.sin(a) * r}`;
  const a1 = start;
  const a2 = start + sweep;
  const large = sweep > Math.PI ? 1 : 0;
  if (sweep >= Math.PI * 2 - 1e-6) {
    const ring = `M${p(0, outer)} A${outer},${outer} 0 1 1 ${p(Math.PI, outer)} A${outer},${outer} 0 1 1 ${p(0, outer)} z`;
    return inner ? `${ring} M${p(0, inner)} A${inner},${inner} 0 1 0 ${p(Math.PI, inner)} A${inner},${inner} 0 1 0 ${p(0, inner)} z` : ring;
  }
  return `M${p(a1, outer)} A${outer},${outer} 0 ${large} 1 ${p(a2, outer)} ${inner ? `L${p(a2, inner)} A${inner},${inner} 0 ${large} 0 ${p(a1, inner)}` : 'L0,0'} z`;
}

export function chartLayout(spec: ChartSpec, size?: ChartSize): ChartLayout {
  const type = spec.type || 'bar';
  const labels = arr(spec.labels).map(str);
  const series = arr<Record<string, unknown>>(spec.series).filter((x) => isObject(x));

  if (type === 'pie' || type === 'donut') {
    const values = arr(series[0]?.values)
      .map(Number)
      .map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
    const sum = values.reduce((a, b) => a + b, 0);
    const total = sum || 1;
    let angle = -Math.PI / 2;
    const radius = size ? Math.max(20, Math.min(size.width, size.height) / 2 - 12) : R;
    const inner = type === 'donut' ? (size ? radius * 0.58 : INNER) : 0;
    const slices = values.map((v, i): Slice => {
      const sweep = (v / total) * Math.PI * 2;
      const slice = {
        start: (angle * 180) / Math.PI,
        sweep: (sweep * 180) / Math.PI,
        d: slicePath(angle, sweep, inner, radius),
        color: seriesColor(i),
        value: v,
        label: labels[i] || `#${i + 1}`,
        percent: Math.round((v / total) * 100),
        index: i,
      };
      angle += sweep;
      return slice;
    });
    // Nothing to divide: the circle still closes, as one empty turn.
    if (!sum && slices.length) slices[slices.length - 1].sweep = 360 - slices.slice(0, -1).reduce((a, s) => a + s.sweep, 0);
    const cx = size ? size.width / 2 : 0;
    const cy = size ? size.height / 2 : 0;
    return { type: 'pie', donut: type === 'donut', size: 2 * R + 20, total: sum, slices, cx, cy, radius, inner };
  }

  const W = size ? Math.max(40, size.width - ROOM.left - ROOM.right) : Math.max(300, labels.length * (type === 'bar' ? Math.max(18, series.length * 12 + 8) : 28));
  const H = size ? Math.max(40, size.height - ROOM.top - ROOM.bottom) : 180;
  const L = size ? ROOM.left : 36;
  const B = size ? ROOM.bottom : 34;
  const top = size ? ROOM.top : 4;
  const out: CartesianLayout = {
    type: 'cartesian',
    kind: type === 'scatter' ? 'scatter' : type === 'line' || type === 'area' ? type : 'bar',
    W,
    H,
    L,
    B,
    width: size ? size.width : W + L + 8,
    height: size ? size.height : H + B + 8,
    max: 1,
    maxX: 0,
    sums: [],
    bars: [],
    lines: [],
    dots: [],
    xLabels: [],
    grid: [],
  };
  const point = (p: unknown): [number, number] =>
    Array.isArray(p) ? [num(p[0]), num(p[1])] : isObject(p) ? [num(p.x), num(p.y)] : [0, 0];

  if (type === 'scatter') {
    const pts = series.flatMap((x) => arr(x.points).map(point));
    out.maxX = niceMax(Math.max(0, ...pts.map((p) => p[0])));
    out.max = niceMax(Math.max(0, ...pts.map((p) => p[1])));
    series.forEach((x, i) =>
      arr(x.points)
        .map(point)
        .forEach((p, j) =>
          out.dots.push({ cx: L + (p[0] / out.maxX) * W, cy: top + H - (p[1] / out.max) * H, color: seriesColor(i), series: str(x.name), value: p, si: i, index: j }),
        ),
    );
  } else {
    const stacked = Boolean(spec.stacked);
    out.sums = labels.map((_, j) => series.reduce((a, x) => a + Math.max(0, num(arr(x.values)[j])), 0));
    out.max = niceMax(stacked ? Math.max(0, ...out.sums) : Math.max(0, ...series.flatMap((x) => arr(x.values).map(num))));
    const step = W / Math.max(1, labels.length);
    const y = (v: number) => top + H - (v / out.max) * H;
    if (type === 'bar') {
      const bw = stacked ? step * 0.6 : (step * 0.7) / Math.max(1, series.length);
      labels.forEach((label, j) => {
        let base = 0;
        series.forEach((x, i) => {
          const v = Math.max(0, num(arr(x.values)[j]));
          const x0 = L + j * step + step * (stacked ? 0.2 : 0.15) + (stacked ? 0 : i * bw);
          const barTop = y(base + v);
          out.bars.push({ x: x0, y: barTop, w: Math.max(1, bw - 2), h: Math.max(0, y(base) - barTop), color: seriesColor(i), series: str(x.name), label, value: v, si: i, index: j });
          if (stacked) base += v;
        });
      });
    } else {
      const base = labels.map(() => 0);
      series.forEach((x, i) => {
        const tops = labels.map((_, j) => {
          const v = num(arr(x.values)[j]);
          return stacked && type === 'area' ? base[j] + Math.max(0, v) : v;
        });
        const pts = labels.map((_, j) => `${L + j * step + step / 2},${y(tops[j])}`);
        labels.forEach((_, j) =>
          out.dots.push({ cx: L + j * step + step / 2, cy: y(tops[j]), color: seriesColor(i), series: str(x.name), value: [j, num(arr(x.values)[j])], si: i, index: j }),
        );
        let area: string | null = null;
        if (type === 'area') {
          const floor =
            stacked && i > 0
              ? labels.map((_, j) => `${L + j * step + step / 2},${y(base[j])}`).reverse().join(' L')
              : `${L + (labels.length - 0.5) * step},${y(0)} L${L + step / 2},${y(0)}`;
          area = `M${pts.join(' L')} L${floor} z`;
        }
        if (stacked && type === 'area') tops.forEach((t, j) => (base[j] = t));
        out.lines.push({ points: pts.join(' '), area, color: seriesColor(i), series: str(x.name) });
      });
    }
    const every = size ? Math.max(1, Math.ceil(56 / Math.max(1, step))) : labels.length > 12 ? Math.ceil(labels.length / 12) : 1;
    labels.forEach((label, j) => {
      if (j % every) return;
      out.xLabels.push({ x: L + j * step + step / 2, label: clip(label, 10) });
    });
  }
  for (const f of [0, 0.5, 1]) {
    out.grid.push({ y: top + H - f * H, label: `${+(out.max * f).toPrecision(3)}${spec.unit || ''}` });
  }
  return out;
}

export function formatNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

export interface Mark {
  si: number;
  index: number;
}

export function markText(spec: ChartSpec, mark: Mark): { title: string; value: string } | null {
  const type = spec.type || 'bar';
  const series = arr<Record<string, unknown>>(spec.series).filter((x) => isObject(x));
  const s = series[mark.si];
  if (!s) return null;
  const unit = spec.unit ? ` ${str(spec.unit)}` : '';
  const name = str(s.name);
  if (type === 'scatter') {
    const p = arr(s.points)[mark.index];
    if (p == null) return null;
    const [x, y] = Array.isArray(p) ? [num(p[0]), num(p[1])] : isObject(p) ? [num(p.x), num(p.y)] : [0, 0];
    return { title: name, value: `${formatNumber(x)}, ${formatNumber(y)}${unit}` };
  }
  const values = arr(s.values).map(num);
  if (mark.index >= values.length) return null;
  const v = values[mark.index];
  const labels = arr(spec.labels).map(str);
  const label = labels[mark.index] ?? String(mark.index + 1);
  const round = type === 'pie' || type === 'donut';
  const title = round || series.length === 1 ? label : `${name} · ${label}`;
  let value = `${formatNumber(v)}${unit}`;
  if (round) {
    const total = values.reduce((a, b) => a + b, 0);
    if (total > 0) value += ` (${Math.round((v / total) * 100)} %)`;
  }
  return { title, value };
}

export function hitMark(layout: ChartLayout, p: { x: number; y: number }, reach = 24): Mark | null {
  if (layout.type === 'pie') {
    const dx = p.x - layout.cx;
    const dy = p.y - layout.cy;
    const r = Math.hypot(dx, dy);
    if (r > layout.radius || r < layout.inner) return null;
    const angle = (((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360;
    const slice = layout.slices.find((s) => s.sweep > 0 && angle >= s.start + 90 && angle < s.start + 90 + s.sweep);
    return slice ? { si: 0, index: slice.index } : null;
  }
  for (const b of layout.bars) {
    const w = Math.max(b.w, 20);
    const x = b.x + b.w / 2 - w / 2;
    if (p.x >= x && p.x <= x + w && p.y >= b.y - 2 && p.y <= b.y + b.h + 4) return { si: b.si, index: b.index };
  }
  let best: { mark: Mark; d: number } | null = null;
  for (const d of layout.dots) {
    const dist = Math.hypot(p.x - d.cx, p.y - d.cy);
    if (dist <= reach && (!best || dist < best.d)) best = { mark: { si: d.si, index: d.index }, d: dist };
  }
  return best?.mark ?? null;
}

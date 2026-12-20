import { COLORS, color } from '../palette';
import { arr, clip, str } from '../util';

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  w: number;
  h: number;
}

export const PAD = 16;

export function edgePoint(a: Box, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && !dy) return { x: a.x, y: a.y };
  const sx = dx ? a.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? a.h / 2 / Math.abs(dy) : Infinity;
  const t = Math.min(sx, sy);
  return { x: a.x + dx * t, y: a.y + dy * t };
}

export function arrowHead(tip: Point, from: Point, size = 7): string {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const back = (side: number) => {
    const a = angle + Math.PI + side * 0.46;
    return `${tip.x + Math.cos(a) * size},${tip.y + Math.sin(a) * size}`;
  };
  return `${tip.x},${tip.y} ${back(1)} ${back(-1)}`;
}

export interface EdgeGeometry {
  d: string;
  start: Point;
  end: Point;
  arrow: string;
  labelAt: Point;
}

export function edgeGeometry(a: Box, b: Box, bend = 0): EdgeGeometry {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * bend;
  const ny = (dx / len) * bend;
  const p = edgePoint(a, { x: b.x + nx, y: b.y + ny });
  const q = edgePoint(b, { x: a.x + nx, y: a.y + ny });
  const cx = (p.x + q.x) / 2 + nx * 2;
  const cy = (p.y + q.y) / 2 + ny * 2;
  const d = bend ? `M${p.x},${p.y} Q${cx},${cy} ${q.x},${q.y}` : `M${p.x},${p.y} L${q.x},${q.y}`;
  return {
    d,
    start: p,
    end: q,
    arrow: arrowHead(q, bend ? { x: cx, y: cy } : p),
    labelAt: { x: (p.x + q.x) / 4 + cx / 2, y: (p.y + q.y) / 4 + cy / 2 },
  };
}

export function bends(edges: { from: string; to: string }[], back: Set<string>) {
  const pairs = new Set(edges.map((e) => `${e.from}\n${e.to}`));
  return (e: { from: string; to: string }): number =>
    pairs.has(`${e.to}\n${e.from}`) ? 18 : back.has(`${e.from}\n${e.to}`) ? 34 : 0;
}

export interface GroupBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  tint: string;
  icon?: string;
}

export function groupBoxes(groups: unknown, nodes: (Box & { group?: unknown })[]): GroupBox[] {
  const out: GroupBox[] = [];
  for (const group of arr<Record<string, unknown>>(groups)) {
    if (!group || group.id == null) continue;
    const members = nodes.filter((n) => n.group != null && String(n.group) === String(group.id));
    if (!members.length) continue;
    const x0 = Math.min(...members.map((n) => n.x - n.w / 2)) - 10;
    const y0 = Math.min(...members.map((n) => n.y - n.h / 2)) - 22;
    const x1 = Math.max(...members.map((n) => n.x + n.w / 2)) + 10;
    const y1 = Math.max(...members.map((n) => n.y + n.h / 2)) + 10;
    out.push({
      id: String(group.id),
      x: x0,
      y: y0,
      w: x1 - x0,
      h: y1 - y0,
      label: clip(str(group.label ?? group.id), 32),
      tint: color(group.color, COLORS.gray),
      icon: typeof group.icon === 'string' ? group.icon : undefined,
    });
  }
  return out;
}

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CORNER = 10;
const PORT_GAP = 24;
const PORT_INSET = 14;
const LANE = 8;
const LABEL_CHAR = 6.2;
const LABEL_PADDING = 28;
export const LABEL_MAX_W = 240;
const LABEL_H = 22;
const LABEL_LINE = 14;
const LABEL_CAPTION = 12;
const LABEL_PAD = 6;
const ARROW_LEN = 8;
const ARROW_HALF = 4.5;

export const intersects = (a: Area, b: Area) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const inflate = (a: Area, by: number): Area => ({ x: a.x - by, y: a.y - by, w: a.w + 2 * by, h: a.h + 2 * by });
export const contains = (a: Area, p: Point) => p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h;
export const centre = (a: Area): Point => ({ x: a.x + a.w / 2, y: a.y + a.h / 2 });

export function union(areas: Area[]): Area | null {
  if (!areas.length) return null;
  const x0 = Math.min(...areas.map((a) => a.x));
  const y0 = Math.min(...areas.map((a) => a.y));
  const x1 = Math.max(...areas.map((a) => a.x + a.w));
  const y1 = Math.max(...areas.map((a) => a.y + a.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export interface Route {
  points: Point[];
  d: string;
  chevron: string;
}

function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i > 0; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if ((Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01)) out.splice(i, 1);
  }
  return out;
}

const fmt = (n: number) => Math.round(n * 100) / 100;

export function roundedPath(points: Point[], radius = CORNER): string {
  const p = simplify(points);
  if (!p.length) return '';
  let d = `M${fmt(p[0].x)},${fmt(p[0].y)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const lin = Math.hypot(b.x - a.x, b.y - a.y);
    const lout = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, lin / 2, lout / 2);
    const p1 = { x: b.x - ((b.x - a.x) / lin) * r, y: b.y - ((b.y - a.y) / lin) * r };
    const p2 = { x: b.x + ((c.x - b.x) / lout) * r, y: b.y + ((c.y - b.y) / lout) * r };
    d += ` L${fmt(p1.x)},${fmt(p1.y)} Q${fmt(b.x)},${fmt(b.y)} ${fmt(p2.x)},${fmt(p2.y)}`;
  }
  const last = p[p.length - 1];
  return `${d} L${fmt(last.x)},${fmt(last.y)}`;
}

export function chevronAt(points: Point[]): string {
  const p = simplify(points);
  if (p.length < 2) return '';
  const tip = p[p.length - 1];
  const from = p[p.length - 2];
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const [dx, dy] = [(tip.x - from.x) / len, (tip.y - from.y) / len];
  const back = { x: tip.x - dx * ARROW_LEN, y: tip.y - dy * ARROW_LEN };
  const l = { x: back.x - dy * ARROW_HALF, y: back.y + dx * ARROW_HALF };
  const r = { x: back.x + dy * ARROW_HALF, y: back.y - dx * ARROW_HALF };
  return `${fmt(l.x)},${fmt(l.y)} ${fmt(tip.x)},${fmt(tip.y)} ${fmt(r.x)},${fmt(r.y)}`;
}

export function route(points: Point[], arrow = true): Route {
  const p = simplify(points);
  return { points: p, d: roundedPath(p), chevron: arrow ? chevronAt(p) : '' };
}

export function pointAlong(points: Point[], t: number): Point {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (!total) return points[0] ?? { x: 0, y: 0 };
  let left = total * Math.min(1, Math.max(0, t));
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const k = lengths[i] ? left / lengths[i] : 0;
      return { x: points[i].x + (points[i + 1].x - points[i].x) * k, y: points[i].y + (points[i + 1].y - points[i].y) * k };
    }
    left -= lengths[i];
  }
  return points[points.length - 1];
}

export function distanceTo(points: Point[], p: Point): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y))));
  }
  return best;
}

export function labelSize(text: string, caption = false): { w: number; h: number } {
  const natural = [...text].length * LABEL_CHAR + LABEL_PADDING;
  const lines = natural > LABEL_MAX_W ? 2 : 1;
  return { w: Math.min(LABEL_MAX_W, Math.ceil(natural)), h: LABEL_H + (lines - 1) * LABEL_LINE + (caption ? LABEL_CAPTION : 0) };
}

export function placeLabels(routes: Point[][], sizes: ({ w: number; h: number } | null)[], boxes: Area[]): (Point | null)[] {
  const taken: Area[] = [];
  const free = (a: Area) => !boxes.some((b) => intersects(inflate(b, LABEL_PAD), a)) && !taken.some((b) => intersects(b, a));
  return routes.map((points, i) => {
    const size = sizes[i];
    if (!size || points.length < 2) return null;
    const at = (p: Point): Area => ({ x: p.x - size.w / 2, y: p.y - size.h / 2, w: size.w, h: size.h });
    const spots = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88].map((t) => pointAlong(points, t));
    const nudged = spots.flatMap((p) => [p, { x: p.x, y: p.y - size.h }, { x: p.x, y: p.y + size.h }, { x: p.x - size.w / 2 - 4, y: p.y }, { x: p.x + size.w / 2 + 4, y: p.y }]);
    const spot = spots.find((p) => free(at(p))) ?? nudged.find((p) => free(at(p))) ?? spots[0];
    taken.push(inflate(at(spot), 2));
    return spot;
  });
}

type Side = 'top' | 'bottom' | 'left' | 'right';

interface Plan {
  index: number;
  a: Area;
  b: Area;
  kind: 'down' | 'up' | 'across' | 'loop' | 'straight';
  out: Side;
  into: Side;
}

const ALIGNED = 1;

export function routeEdges(boxes: Map<string, Area>, edges: readonly { from: string; to: string }[], direction: 'TB' | 'LR'): Route[] {
  const lr = direction === 'LR';
  const flip = (a: Area): Area => (lr ? { x: a.y, y: a.x, w: a.h, h: a.w } : a);
  const back = (p: Point): Point => (lr ? { x: p.y, y: p.x } : p);
  const all = [...boxes.values()].map(flip);
  const plans: (Plan | null)[] = edges.map((e, index) => {
    const A = boxes.get(e.from);
    const B = boxes.get(e.to);
    if (!A || !B) return null;
    const [a, b] = [flip(A), flip(B)];
    if (e.from === e.to) return { index, a, b, kind: 'loop', out: 'right', into: 'right' };
    if (b.y >= a.y + a.h + ALIGNED) return { index, a, b, kind: 'down', out: 'bottom', into: 'top' };
    if (a.y >= b.y + b.h + ALIGNED) return { index, a, b, kind: 'up', out: 'top', into: 'bottom' };
    if (b.x >= a.x + a.w) return { index, a, b, kind: 'across', out: 'right', into: 'left' };
    if (a.x >= b.x + b.w) return { index, a, b, kind: 'across', out: 'left', into: 'right' };
    return { index, a, b, kind: 'straight', out: 'right', into: 'left' };
  });
  // Ports: the ends sharing a box's side spread along it, ordered by where the other end is.
  const ports = new Map<string, { plan: Plan; end: 'out' | 'into'; key: number }[]>();
  const boxKey = (a: Area) => `${a.x},${a.y},${a.w},${a.h}`;
  for (const plan of plans) {
    if (!plan || plan.kind === 'loop' || plan.kind === 'straight') continue;
    for (const end of ['out', 'into'] as const) {
      const [self, other] = end === 'out' ? [plan.a, plan.b] : [plan.b, plan.a];
      const side = plan[end];
      const horizontal = side === 'top' || side === 'bottom';
      const key = horizontal ? other.x + other.w / 2 : other.y + other.h / 2;
      const id = `${boxKey(self)}|${side}`;
      (ports.get(id) ?? ports.set(id, []).get(id)!).push({ plan, end, key });
    }
  }
  const offset = new Map<string, number>();
  for (const [id, list] of ports) {
    list.sort((p, q) => p.key - q.key || p.plan.index - q.plan.index);
    const side = id.split('|')[1] as Side;
    const self = list[0].end === 'out' ? list[0].plan.a : list[0].plan.b;
    const length = side === 'top' || side === 'bottom' ? self.w : self.h;
    const step = list.length > 1 ? Math.min(PORT_GAP, (length - 2 * PORT_INSET) / (list.length - 1)) : 0;
    list.forEach((p, i) => offset.set(`${p.plan.index}|${p.end}`, (i - (list.length - 1) / 2) * Math.max(0, step)));
  }
  const portPoint = (plan: Plan, end: 'out' | 'into'): Point => {
    const box = end === 'out' ? plan.a : plan.b;
    const o = offset.get(`${plan.index}|${end}`) ?? 0;
    switch (plan[end]) {
      case 'top':
        return { x: box.x + box.w / 2 + o, y: box.y };
      case 'bottom':
        return { x: box.x + box.w / 2 + o, y: box.y + box.h };
      case 'left':
        return { x: box.x, y: box.y + box.h / 2 + o };
      case 'right':
        return { x: box.x + box.w, y: box.y + box.h / 2 + o };
    }
  };
  // Lanes: the edges that turn in one gap each get their own run across it.
  const gaps = new Map<string, Plan[]>();
  for (const plan of plans) {
    if (!plan) continue;
    const s = portPoint(plan, 'out');
    const t = portPoint(plan, 'into');
    if (plan.kind === 'down' || plan.kind === 'up') {
      if (Math.abs(s.x - t.x) < ALIGNED) continue;
      const [lo, hi] = plan.kind === 'down' ? [plan.b.y - gapAbove(plan.b, all), plan.b.y] : [plan.b.y + plan.b.h, plan.b.y + plan.b.h + gapBelow(plan.b, all)];
      const key = `y${Math.round(lo * 2)},${Math.round(hi * 2)}`;
      (gaps.get(key) ?? gaps.set(key, []).get(key)!).push(plan);
    } else if (plan.kind === 'across') {
      if (Math.abs(s.y - t.y) < ALIGNED) continue;
      const key = `x${Math.round(Math.min(s.x, t.x) * 2)},${Math.round(Math.max(s.x, t.x) * 2)}`;
      (gaps.get(key) ?? gaps.set(key, []).get(key)!).push(plan);
    }
  }
  const lane = new Map<number, number>();
  for (const list of gaps.values()) {
    list.sort((p, q) => portPoint(p, 'out').x - portPoint(q, 'out').x || p.index - q.index);
    list.forEach((p, i) => lane.set(p.index, (i - (list.length - 1) / 2) * LANE));
  }
  return plans.map((plan) => {
    if (!plan) return { points: [], d: '', chevron: '' };
    const s = portPoint(plan, 'out');
    const t = portPoint(plan, 'into');
    let points: Point[];
    switch (plan.kind) {
      case 'loop': {
        const x = plan.a.x + plan.a.w;
        const cy = plan.a.y + plan.a.h / 2;
        points = [{ x, y: cy - 10 }, { x: x + 24, y: cy - 10 }, { x: x + 24, y: cy + 10 }, { x, y: cy + 10 }];
        break;
      }
      case 'down':
      case 'up': {
        const mid =
          plan.kind === 'down'
            ? plan.b.y - Math.min(gapAbove(plan.b, all), plan.b.y - (plan.a.y + plan.a.h)) / 2
            : plan.b.y + plan.b.h + Math.min(gapBelow(plan.b, all), plan.a.y - (plan.b.y + plan.b.h)) / 2;
        const y = mid + (lane.get(plan.index) ?? 0);
        points = [s, { x: s.x, y }, { x: t.x, y }, t];
        // A run through another box goes around it, on the right of everything it would cross.
        if (crosses(points, all, plan)) {
          const y1 = s.y + (plan.kind === 'down' ? 16 : -16);
          const y2 = t.y + (plan.kind === 'down' ? -16 : 16);
          const span = { y0: Math.min(y1, y2), y1: Math.max(y1, y2) };
          const blockers = all.filter((b) => b !== plan.a && b !== plan.b && b.y < span.y1 && b.y + b.h > span.y0);
          const x = Math.max(s.x, t.x, ...blockers.map((b) => b.x + b.w)) + 20 + Math.abs(lane.get(plan.index) ?? 0);
          points = [s, { x: s.x, y: y1 }, { x, y: y1 }, { x, y: y2 }, { x: t.x, y: y2 }, t];
        }
        break;
      }
      case 'across': {
        const x = (s.x + t.x) / 2 + (lane.get(plan.index) ?? 0);
        points = [s, { x, y: s.y }, { x, y: t.y }, t];
        break;
      }
      default:
        points = [centre(plan.a), centre(plan.b)];
    }
    return route(points.map(back));
  });
}

function gapAbove(box: Area, all: Area[]): number {
  const over = all.filter((o) => o !== box && o.y + o.h <= box.y && o.x < box.x + box.w + 200 && o.x + o.w > box.x - 200);
  return Math.min(120, ...over.map((o) => box.y - (o.y + o.h)));
}

function gapBelow(box: Area, all: Area[]): number {
  const under = all.filter((o) => o !== box && o.y >= box.y + box.h && o.x < box.x + box.w + 200 && o.x + o.w > box.x - 200);
  return Math.min(120, ...under.map((o) => o.y - (box.y + box.h)));
}

function crosses(points: Point[], all: Area[], plan: Plan): boolean {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const run: Area = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) || 0.5, h: Math.abs(a.y - b.y) || 0.5 };
    if (all.some((o) => o !== plan.a && o !== plan.b && intersects(inflate(o, -1), run))) return true;
  }
  return false;
}

export function labelBox(at: Point, text: string): { text: string; x: number; y: number; w: number } {
  const t = clip(text, 28);
  const w = Math.ceil(t.length * 11 * 0.56) + 10;
  return { text: t, x: at.x - w / 2, y: at.y - 9, w };
}

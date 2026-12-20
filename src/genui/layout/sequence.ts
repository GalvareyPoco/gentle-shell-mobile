import { bars as barsOf, indexOf, laneOf, type Fragment, type Sequence } from '../model/sequence';
import { COLORS, color } from '../palette';
import type { SequenceSpec } from '../types';
import { arr, clip, str, textWidth } from '../util';
import { arrowHead } from './graph';

export interface Lane {
  id: string;
  label: string;
  x: number;
  tint: string;
  icon?: string;
}

export interface PlacedMessage {
  id: string;
  y: number;
  x1: number;
  x2: number;
  kind: 'sync' | 'async' | 'return';
  self: boolean;
  label: string;
  note: string;
  d: string;
  arrow: string;
  labelAt: { x: number; y: number; anchor: 'middle' | 'start' };
}

export interface PlacedFragment {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  elses: { y: number; label: string }[];
}

export interface SequenceLayout {
  width: number;
  height: number;
  colW: number;
  headH: number;
  rowH: number;
  cols: Lane[];
  messages: PlacedMessage[];
  fragments: PlacedFragment[];
}

const HEAD_H = 34;
const ROW_H = 46;

export function sequenceLayout(spec: SequenceSpec): SequenceLayout | null {
  const messages = arr<Record<string, unknown>>(spec.messages).filter((m) => m && m.from != null && m.to != null);
  const people = new Map<string, Lane>();
  for (const p of arr<unknown>(spec.participants)) {
    const raw = typeof p === 'string' ? { id: p } : (p as Record<string, unknown> | null);
    if (raw?.id == null) continue;
    const icon = typeof raw.icon === 'string' && raw.icon ? raw.icon : undefined;
    people.set(String(raw.id), { id: String(raw.id), label: str(raw.label ?? raw.id), x: 0, tint: color(raw.color, COLORS.pink), icon });
  }
  for (const m of messages) {
    for (const id of [String(m.from), String(m.to)]) {
      if (!people.has(id)) people.set(id, { id, label: id, x: 0, tint: COLORS.pink });
    }
  }
  const cols = [...people.values()];
  if (!cols.length) return null;
  const colW = Math.max(110, ...cols.map((c) => textWidth(clip(c.label, 22)) + 24 + (c.icon ? 20 : 0)));
  cols.forEach((c, i) => (c.x = i * colW + colW / 2));
  const at = new Map(cols.map((c) => [c.id, c.x]));
  const width = cols.length * colW;
  const height = HEAD_H + 18 + messages.length * ROW_H + 10;
  const rowY = (i: number) => HEAD_H + 18 + i * ROW_H + ROW_H / 2;

  const index = (ref: unknown) => (typeof ref === 'number' ? ref - 1 : messages.findIndex((m) => m.id === ref));
  const fragments: PlacedFragment[] = [];
  for (const f of arr<Record<string, unknown>>(spec.fragments)) {
    if (!f) continue;
    const a = index(f.from);
    const b = index(f.to);
    if (a < 0 || b < a) continue;
    const y0 = rowY(a) - ROW_H / 2 + 2;
    const y1 = rowY(b) + ROW_H / 2 - 2;
    const elses: PlacedFragment['elses'] = [];
    for (const e of arr<Record<string, unknown>>(f.else)) {
      const at2 = index(e?.at);
      if (at2 < 0) continue;
      elses.push({ y: rowY(at2) - ROW_H / 2, label: `else ${clip(str(e.label || ''), 30)}` });
    }
    fragments.push({
      x: 4,
      y: y0,
      w: width - 8,
      h: y1 - y0,
      label: `${str(f.kind || 'opt')}${f.label ? ` ${clip(str(f.label), 30)}` : ''}`,
      elses,
    });
  }

  const placed = messages.map((m, i): PlacedMessage => {
    const y = rowY(i);
    const x1 = at.get(String(m.from))!;
    const x2 = at.get(String(m.to))!;
    const kind = m.kind || (m.from === m.to ? 'self' : 'sync');
    const label = clip(str(m.label || ''), 34);
    const note = clip(str(m.note || ''), 40);
    const id = m.id == null ? `m${i + 1}` : String(m.id);
    if (x1 === x2 || kind === 'self') {
      const end = { x: x1 + 2, y: y + 8 };
      return {
        id,
        y,
        x1,
        x2: x1,
        kind: 'sync',
        self: true,
        label,
        note,
        d: `M${x1},${y - 8} h 28 v 16 h -26`,
        arrow: arrowHead(end, { x: x1 + 28, y: y + 8 }),
        labelAt: { x: x1 + 34, y: y + 4, anchor: 'start' },
      };
    }
    const tipX = x2 + (x2 > x1 ? -2 : 2);
    return {
      id,
      y,
      x1,
      x2,
      kind: kind === 'return' ? 'return' : kind === 'async' ? 'async' : 'sync',
      self: false,
      label,
      note,
      d: `M${x1},${y} L${tipX},${y}`,
      arrow: arrowHead({ x: tipX, y }, { x: x1, y }),
      labelAt: { x: (x1 + x2) / 2, y: y - 6, anchor: 'middle' },
    };
  });
  return { width, height, colW, headH: HEAD_H, rowH: ROW_H, cols, messages: placed, fragments };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LANE = 200;
export const HEAD_W = 150;
export const SEQ_HEAD_H = 48;
export const ROW = 46;
export const SELF_ROW = 64;
export const BAR_W = 10;
export const SELF_LOOP = 44;
const FIRST_ROW = SEQ_HEAD_H + 30;
const FRAGMENT_HEAD = 26;
const BRANCH_GAP = 22;
const FRAGMENT_FOOT = 10;

export interface MessageGeom {
  from: Point;
  to: Point;
  row: Rect;
  label: Point;
  selfLoop: boolean;
}

export interface FragmentGeom {
  rect: Rect;
  branches: { y: number; label?: string }[];
}

export interface SequenceGeometry {
  heads: Rect[];
  lifelineEnd: number;
  messages: MessageGeom[];
  fragments: FragmentGeom[];
  bars: [number, Rect][];
  bounds: Rect;
}

type Point = { x: number; y: number };

export const laneCenter = (lane: number): number => lane * LANE + HEAD_W / 2;

export function laneAt(g: SequenceGeometry, x: number): number {
  const last = Math.max(0, g.heads.length - 1);
  return Math.min(last, Math.max(0, Math.round((x - HEAD_W / 2) / LANE)));
}

export function insertAt(g: SequenceGeometry, y: number, without: number | null): number {
  return g.messages.filter((m, i) => i !== without && m.from.y < y).length;
}

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const inflate = (r: Rect, d: number): Rect => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d });

export function sequenceGeometry(seq: Sequence): SequenceGeometry {
  const n = seq.messages.length;
  const heads: Rect[] = seq.participants.map((_, lane) => ({ x: laneCenter(lane) - HEAD_W / 2, y: 0, w: HEAD_W, h: SEQ_HEAD_H }));
  const span = (f: Fragment): [number, number] => {
    const a = indexOf(seq, f.first);
    const b = indexOf(seq, f.last);
    return a < 0 || b < 0 ? [0, 0] : [Math.min(a, b), Math.max(a, b)];
  };
  const spans = seq.fragments.map(span);
  const branchAt = (f: Fragment, [a, b]: [number, number]) =>
    f.branches.flatMap((br) => {
      const ix = indexOf(seq, br.at);
      return ix > a && ix <= b ? [{ ix, label: br.label }] : [];
    });
  // Fragments starting at a message, outermost (longest) first; ending at one, innermost first.
  const starting: number[][] = Array.from({ length: n }, () => []);
  const ending: number[][] = Array.from({ length: n }, () => []);
  const branchesAt = new Array<number>(n).fill(0);
  if (n) {
    seq.fragments.forEach((f, fi) => {
      const [a, b] = spans[fi];
      starting[a].push(fi);
      ending[b].push(fi);
      for (const { ix } of branchAt(f, [a, b])) branchesAt[ix] += 1;
    });
  }
  for (const list of starting) list.sort((x, y) => spans[y][1] - spans[x][1]);
  for (const list of ending) list.sort((x, y) => spans[y][0] - spans[x][0]);

  const tops = new Array<number>(n).fill(0);
  const fragTop = new Array<number>(seq.fragments.length).fill(0);
  const fragBottom = new Array<number>(seq.fragments.length).fill(0);
  const branchY = new Array<number>(n).fill(0);
  let y = FIRST_ROW;
  seq.messages.forEach((m, i) => {
    if (branchesAt[i] > 0) {
      branchY[i] = y + 4;
      y += BRANCH_GAP;
    }
    for (const fi of starting[i]) {
      fragTop[fi] = y;
      y += FRAGMENT_HEAD;
    }
    tops[i] = y;
    y += m.kind === 'self' ? SELF_ROW : ROW;
    ending[i].forEach((fi, k) => (fragBottom[fi] = y + FRAGMENT_FOOT * (k + 1)));
    y += FRAGMENT_FOOT * ending[i].length;
  });
  const lifelineEnd = y + 28;
  const arrowY = (i: number) => tops[i] + ROW * 0.62;

  const list = barsOf(seq);
  const placedBars: [number, Rect][] = [];
  const covering: [number, number][][] = Array.from({ length: n }, () => []);
  list.forEach(([lane, first, last]) => {
    const depth = placedBars.filter((_, k) => list[k][0] === lane && list[k][1] <= first && list[k][2] >= first).length;
    const x = laneCenter(lane) - BAR_W / 2 + depth * BAR_W * 0.6;
    for (let i = first; i <= last && i < n; i++) covering[i].push([lane, x]);
    placedBars.push([lane, { x, y: arrowY(first) - 6, w: BAR_W, h: arrowY(last) - arrowY(first) + 12 }]);
  });

  const messages: MessageGeom[] = seq.messages.map((m, i) => {
    const a = laneOf(seq, m.from);
    const b = laneOf(seq, m.to);
    const zero = { x: 0, y: 0 };
    if (a < 0 || b < 0) return { from: zero, to: zero, row: { x: 0, y: 0, w: 0, h: 0 }, label: zero, selfLoop: false };
    const ay = arrowY(i);
    const edge = (lane: number, right: boolean) => {
      const xs = covering[i].filter(([l]) => l === lane).map(([, x]) => x);
      return right ? Math.max(laneCenter(lane), ...xs.map((x) => x + BAR_W)) : Math.min(laneCenter(lane), ...xs);
    };
    if (a === b) {
      const x = edge(a, true);
      return {
        from: { x, y: ay },
        to: { x, y: ay + 22 },
        row: { x: laneCenter(a) - 20, y: tops[i], w: SELF_LOOP + 40, h: SELF_ROW },
        label: { x: x + SELF_LOOP + 76, y: ay + 11 },
        selfLoop: true,
      };
    }
    const right = b > a;
    const from = { x: edge(a, right), y: ay };
    const to = { x: edge(b, !right), y: ay };
    return {
      row: { x: Math.min(from.x, to.x), y: tops[i], w: Math.abs(to.x - from.x), h: ROW },
      label: { x: (from.x + to.x) / 2, y: ay - 13 },
      from,
      to,
      selfLoop: false,
    };
  });

  const fragments: FragmentGeom[] = seq.fragments.map((f, fi) => {
    const [a, b] = spans[fi];
    const inner = Math.min(3, spans.filter(([c, d], gi) => gi !== fi && c >= a && d <= b && !(c === a && d === b)).length);
    const pad = 56 + 12 * inner;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = a; i <= Math.min(b, n - 1); i++) {
      const m = seq.messages[i];
      for (const lane of [laneOf(seq, m.from), laneOf(seq, m.to)]) {
        if (lane < 0) continue;
        lo = Math.min(lo, laneCenter(lane));
        hi = Math.max(hi, laneCenter(lane));
      }
      if (messages[i].selfLoop) hi = Math.max(hi, messages[i].from.x + SELF_LOOP);
    }
    if (!Number.isFinite(lo)) [lo, hi] = [0, 0];
    return {
      rect: { x: lo - pad, y: fragTop[fi], w: hi - lo + 2 * pad, h: fragBottom[fi] - fragTop[fi] },
      branches: branchAt(f, [a, b]).map(({ ix, label }) => ({ y: branchY[ix], label })),
    };
  });

  const boxes: Rect[] = [
    ...heads,
    ...fragments.map((f) => f.rect),
    ...messages.map((m) => inflate(m.row, 10)),
    ...messages.filter((m) => m.selfLoop).map((m) => ({ x: m.label.x - 70, y: m.label.y - 10, w: 140, h: 20 })),
    { x: 0, y: 0, w: HEAD_W, h: lifelineEnd },
  ];
  const bounds = boxes.reduce(union);
  return { heads, lifelineEnd, messages, fragments, bars: placedBars, bounds };
}

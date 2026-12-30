import type { Area, Point } from '../../genui/layout/graph';

export const orthogonal = (points: Point[]) => points.every((p, i) => i === 0 || p.x === points[i - 1].x || p.y === points[i - 1].y);

export const onEdge = (p: Point, a: Area) =>
  ((Math.abs(p.x - a.x) < 0.01 || Math.abs(p.x - (a.x + a.w)) < 0.01) && p.y >= a.y && p.y <= a.y + a.h) ||
  ((Math.abs(p.y - a.y) < 0.01 || Math.abs(p.y - (a.y + a.h)) < 0.01) && p.x >= a.x && p.x <= a.x + a.w);

export const inside = (inner: Area, outer: Area) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

type Centred = { x: number; y: number; w: number; h: number };

export const overlaps = (a: Centred, b: Centred) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

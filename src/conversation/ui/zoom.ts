export interface Zoom {
  scale: number;
  x: number;
  y: number;
}

export interface Box {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Spread {
  distance: number;
  center: Point;
}

export const MIN_SCALE = 1;
export const MAX_SCALE = 5;
export const DOUBLE_TAP_SCALE = 2.5;
export const DOUBLE_TAP_MS = 300;
export const TAP_SLOP = 10;
export const STEP = 1.5;

export const IDENTITY: Zoom = { scale: 1, x: 0, y: 0 };

const finite = (...values: number[]) => values.every(Number.isFinite);
const finitePoint = (p: Point) => finite(p.x, p.y);
const finiteBox = (box: Box) => finite(box.width, box.height);

const sane = (zoom: Zoom) => finite(zoom.scale, zoom.x, zoom.y);

export function clampScale(scale: number): number {
  if (Number.isNaN(scale)) return MIN_SCALE;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

export function clampPan(zoom: Zoom, box: Box): Zoom {
  if (!finite(zoom.scale)) return IDENTITY;
  const room = (side: number) => (Number.isFinite(side) ? ((zoom.scale - 1) * side) / 2 : 0);
  const bound = (v: number, max: number) => (max <= 0 || Number.isNaN(v) ? 0 : Math.min(max, Math.max(-max, v)));
  return { scale: zoom.scale, x: bound(zoom.x, room(box.width)), y: bound(zoom.y, room(box.height)) };
}

export function pan(start: Zoom, delta: { dx: number; dy: number }, box: Box): Zoom {
  if (!sane(start)) return IDENTITY;
  if (!finite(delta.dx, delta.dy) || !finiteBox(box)) return start;
  return clampPan({ scale: start.scale, x: start.x + delta.dx, y: start.y + delta.dy }, box);
}

function about(start: Zoom, scale: number, from: Point, to: Point, box: Box): Zoom {
  if (!sane(start)) return IDENTITY;
  if (!finite(scale) || !finitePoint(from) || !finitePoint(to) || !finiteBox(box)) return start;
  const s = clampScale(scale);
  const imageX = (from.x - start.x) / start.scale;
  const imageY = (from.y - start.y) / start.scale;
  const next = clampPan({ scale: s, x: to.x - s * imageX, y: to.y - s * imageY }, box);
  return sane(next) ? next : start;
}

export function pinch(start: Zoom, begin: Spread, now: Spread, box: Box): Zoom {
  if (!sane(start)) return IDENTITY;
  if (!finite(begin.distance, now.distance) || begin.distance <= 0) return start;
  return about(start, start.scale * (now.distance / begin.distance), begin.center, now.center, box);
}

export function doubleTap(zoom: Zoom, point: Point, box: Box): Zoom {
  if (!sane(zoom) || zoom.scale > MIN_SCALE) return IDENTITY;
  return about(zoom, DOUBLE_TAP_SCALE, point, point, box);
}

export function stepZoom(zoom: Zoom, direction: 1 | -1, box: Box): Zoom {
  const center = { x: 0, y: 0 };
  return about(zoom, zoom.scale * STEP ** direction, center, center, box);
}

export function spreadOf(a: { pageX: number; pageY: number }, b: { pageX: number; pageY: number }, origin: Point): Spread {
  return {
    distance: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY),
    center: { x: (a.pageX + b.pageX) / 2 - origin.x, y: (a.pageY + b.pageY) / 2 - origin.y },
  };
}

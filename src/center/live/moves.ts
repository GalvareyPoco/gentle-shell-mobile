import type { MapLayout } from '../phone/mapLayout';
import type { Sight } from './ways';

const UNFOLDS = 340;
const FOLDS = 220;

export interface Track {
  from?: number;
  to: number;
  ms: number;
}

export interface Plan {
  layout: MapLayout;
  still: boolean;
  tracks: ReadonlyMap<string, Track>;
}

export interface Seeing {
  still: boolean;
  sight: Sight;
}

export const tracks = {
  x: (item: string) => `x ${item}`,
  y: (item: string) => `y ${item}`,
  seen: (item: string) => `seen ${item}`,
  box: (machineId: string) => `box ${machineId}`,
  high: (machineId: string) => `high ${machineId}`,
  map: 'map',
} as const;

function pressedIn(was: MapLayout, now: MapLayout) {
  for (const item of now.items) {
    if (item.kind !== 'fold') continue;
    const before = was.items.find((other) => other.key === item.key);
    if (before?.kind === 'fold' && before.open !== item.open) return { machineId: item.machineId, top: before.top, opens: item.open };
  }
  return null;
}

export function planMoves(was: MapLayout | null, now: MapLayout, { still, sight }: Seeing): Plan {
  const plan = new Map<string, Track>();
  const goes = !still && was !== null && was.width === now.width && was.scale === now.scale;
  const pressed = goes ? pressedIn(was, now) : null;
  const ms = pressed && !pressed.opens ? FOLDS : UNFOLDS;
  const seen = (one: number, other: number, height: number) => Math.min(one, other) < sight.bottom && Math.max(one, other) + height > sight.top;
  const before = new Map(goes ? was.items.map((item) => [item.key, item]) : []);

  for (const { key, kind, machineId, left, top, height } of now.items) {
    const had = before.get(key);
    const out = kind === 'quiet' && pressed?.opens && pressed.machineId === machineId ? pressed.top : null;
    const comes = goes && !had && seen(top, out ?? top, height);
    const shows = !!had && seen(had.top, top, height);
    plan.set(tracks.x(key), { to: left, ms: shows && had.left !== left ? ms : 0 });
    plan.set(tracks.y(key), comes && out !== null ? { from: out, to: top, ms } : { to: top, ms: shows && had.top !== top ? ms : 0 });
    plan.set(tracks.seen(key), comes ? { from: 0, to: 1, ms } : { to: 1, ms: 0 });
  }
  const boxes = new Map(goes ? was.boxes.map((spot) => [spot.box.machineId, spot]) : []);
  for (const { box, top, height } of now.boxes) {
    const had = boxes.get(box.machineId);
    const shows = !!had && seen(had.top, top, Math.max(had.height, height));
    plan.set(tracks.box(box.machineId), { to: top, ms: shows && had.top !== top ? ms : 0 });
    plan.set(tracks.high(box.machineId), { to: height, ms: shows && had.height !== height ? ms : 0 });
  }
  const shrinks = goes && was.height > now.height && seen(now.height, was.height, 0);
  plan.set(tracks.map, { to: now.height, ms: shrinks ? ms : 0 });
  return { layout: now, still, tracks: plan };
}

import { type Machine, type MachineState, type StateKind, transitionText } from '../model/state';
import { COLORS, color } from '../palette';
import type { StateSpec } from '../types';
import { arr, clip, str, textWidth } from '../util';
import { FIT_MARGIN, GROUP_HEADER, GROUP_PAD, ICON_ROOM, type GraphLayout, type PlacedEdge, type PlacedNode } from './diagram';
import { type Area, arrowHead, bends, edgeGeometry, groupBoxes, inflate, labelSize, placeLabels, type Point, type Route, routeEdges, union } from './graph';
import { layered, type LayoutNode, NODE_H } from './layered';

export const STATE_W = 200;
export const STATE_H = 64;
const STATE_RANK_GAP = 96;
const STATE_NODE_GAP = 32;

export function stateRadius(kind: StateKind): number {
  return kind === 'initial' ? 11 : kind === 'final' ? 13 : kind === 'choice' ? 20 : 0;
}

export interface StateCanvas {
  bounds: Area;
  slots: Map<string, Area>;
  shapes: Map<string, Area>;
  groups: Map<string, Area>;
  edges: Route[];
  labels: (Point | null)[];
}

const shapeOf = (slot: Area, s: MachineState): Area => {
  const r = stateRadius(s.kind);
  if (!r) return slot;
  return { x: slot.x + slot.w / 2 - r, y: slot.y + slot.h / 2 - r, w: 2 * r, h: 2 * r };
};

export function stateCanvas(m: Machine): StateCanvas {
  const groupRank = new Map(m.groups.map((g, i) => [g.id, i + 1]));
  const groupOf = new Map(m.states.map((s) => [s.id, s.group]));
  const rank = (n: LayoutNode) => groupRank.get(groupOf.get(n.id) ?? '') ?? 0;
  const boxes: LayoutNode[] = m.states.map((s) => ({ id: s.id, w: STATE_W, h: STATE_H, x: 0, y: 0 }));
  layered(boxes, m.transitions, m.direction, {
    rankGap: STATE_RANK_GAP,
    nodeGap: STATE_NODE_GAP,
    order: (a, b) => rank(a) - rank(b),
    gap: (a, b) => (groupOf.get(a.id) !== groupOf.get(b.id) ? STATE_NODE_GAP + 2 * GROUP_PAD : STATE_NODE_GAP),
  });
  const slots = new Map<string, Area>();
  const shapes = new Map<string, Area>();
  m.states.forEach((s, i) => {
    const b = boxes[i];
    const slot = s.x !== undefined && s.y !== undefined ? { x: s.x, y: s.y, w: STATE_W, h: STATE_H } : { x: b.x - STATE_W / 2, y: b.y - STATE_H / 2, w: STATE_W, h: STATE_H };
    slots.set(s.id, slot);
    shapes.set(s.id, shapeOf(slot, s));
  });
  const groups = new Map<string, Area>();
  for (const g of m.groups) {
    const members = union(m.states.filter((s) => s.group === g.id).map((s) => slots.get(s.id)!));
    if (!members) continue;
    const box = inflate(members, GROUP_PAD);
    groups.set(g.id, { ...box, y: box.y - GROUP_HEADER, h: box.h + GROUP_HEADER });
  }
  const edges = routeEdges(shapes, m.transitions, m.direction);
  const texts = m.transitions.map(transitionText);
  const labels = placeLabels(
    edges.map((r) => r.points),
    texts.map((t) => (t ? labelSize(t) : null)),
    [...shapes.values()],
  );
  const labelAreas = texts.flatMap((t, i) => {
    const p = labels[i];
    if (!p || !t) return [];
    const s = labelSize(t);
    return [{ x: p.x - s.w / 2, y: p.y - s.h / 2, w: s.w, h: s.h }];
  });
  const routeAreas = edges.flatMap((r) => (r.points.length ? [union(r.points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!] : []));
  const content = union([...slots.values(), ...groups.values(), ...labelAreas, ...routeAreas]) ?? { x: 0, y: 0, w: STATE_W, h: STATE_H };
  return { bounds: inflate(content, FIT_MARGIN), slots, shapes, groups, edges, labels };
}

export const transitionLabel = (t: Record<string, unknown>): string =>
  [t.event ? str(t.event) : '', t.guard ? `[${str(t.guard)}]` : '', t.action ? `/ ${str(t.action)}` : ''].filter(Boolean).join(' ');

export function stateLayout(spec: StateSpec): GraphLayout | null {
  const states: PlacedNode[] = arr<Record<string, unknown>>(spec.states)
    .filter((st) => st && st.id != null)
    .map((st) => {
      const kind = typeof st.kind === 'string' ? st.kind : 'normal';
      const round = kind === 'initial' || kind === 'final';
      const label = round ? '' : str(st.label ?? st.id);
      const icon = !round && kind !== 'choice' && typeof st.icon === 'string' && st.icon ? st.icon : undefined;
      const w = round ? 22 : kind === 'choice' ? 36 : Math.min(200, Math.max(90, textWidth(clip(label, 30)) + 28)) + (icon ? ICON_ROOM : 0);
      return {
        id: String(st.id),
        x: 0,
        y: 0,
        w,
        h: round ? 22 : kind === 'choice' ? 36 : NODE_H,
        label,
        sub: '',
        shape: kind === 'initial' ? 'circle' : kind === 'final' ? 'final' : kind === 'choice' ? 'diamond' : 'pill',
        tint: color(st.color, COLORS.pink),
        dashed: false,
        faded: false,
        strong: spec.current != null && String(spec.current) === String(st.id),
        icon,
        title: [label, str(st.description || '')].filter(Boolean).join(' — '),
        group: st.group == null ? undefined : String(st.group),
      };
    });
  if (!states.length) return null;
  const transitions = arr<Record<string, unknown>>(spec.transitions)
    .filter((t) => t && t.from != null && t.to != null)
    .map((t): Record<string, unknown> & { from: string; to: string } => ({ ...t, from: String(t.from), to: String(t.to) }));
  const top = arr(spec.groups).length ? 14 : 0;
  const { width, height, back } = layered(states, transitions, spec.direction === 'LR' ? 'LR' : 'TB');
  for (const n of states) n.y += top;
  const byId = new Map(states.map((n) => [n.id, n]));
  const bend = bends(transitions, back);
  const edges: PlacedEdge[] = [];
  for (const t of transitions) {
    const a = byId.get(t.from);
    const b = byId.get(t.to);
    if (!a || !b) continue;
    const label = transitionLabel(t);
    if (a === b) {
      const x = a.x + a.w / 2;
      const end = { x, y: a.y + 8 };
      edges.push({
        d: `M${x},${a.y - 8} c 26,-18 26,34 0,16`,
        start: { x, y: a.y - 8 },
        end,
        arrow: arrowHead(end, { x: x + 26, y: a.y + 26 }),
        labelAt: { x: x + 30, y: a.y - 14 },
        from: t.from,
        to: t.to,
        label,
        style: 'sync',
      });
    } else {
      edges.push({ ...edgeGeometry(a, b, bend(t)), from: t.from, to: t.to, label, style: 'sync' });
    }
  }
  return { width, height: height + top, nodes: states, edges, groups: groupBoxes(spec.groups, states) };
}

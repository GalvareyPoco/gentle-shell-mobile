import { colors } from '../../theme';
import type { Diagram, Node, NodeKind } from '../model/diagram';
import { COLORS, color } from '../palette';
import type { DiagramSpec } from '../types';
import { arr, clip, str, textWidth } from '../util';
import {
  type Area,
  bends,
  centre,
  edgeGeometry,
  type EdgeGeometry,
  groupBoxes,
  type GroupBox,
  inflate,
  labelSize,
  placeLabels,
  type Point,
  type Route,
  routeEdges,
  union,
} from './graph';
import { layered, type LayoutNode, NODE_H } from './layered';

export type NodeShape = 'box' | 'db' | 'note' | 'pill' | 'circle' | 'final' | 'diamond';

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sub: string;
  shape: NodeShape;
  tint: string;
  dashed: boolean;
  faded: boolean;
  strong: boolean;
  icon?: string;
  title: string;
  group?: string;
}

export interface PlacedEdge extends EdgeGeometry {
  from: string;
  to: string;
  label: string;
  style: 'sync' | 'async' | 'return';
  tint?: string;
}

export interface GraphLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  groups: GroupBox[];
}

export const ICON_ROOM = 22;

const NODE_TINT: Record<string, string> = {
  database: 'teal',
  queue: 'gold',
  cache: 'purple',
  client: 'blue',
  external: 'gray',
  storage: 'teal',
  function: 'green',
  note: 'yellow',
  service: 'pink',
};

const edgeStyle = (style: unknown): PlacedEdge['style'] => (style === 'async' || style === 'return' ? style : 'sync');

export const CARD_W = 208;
export const CARD_H = 88;
export const RANK_GAP = 120;
export const NODE_GAP = 32;
export const GROUP_PAD = 20;
export const GROUP_HEADER = 26;
export const FIT_MARGIN = 24;

export function kindTone(kind: NodeKind): string {
  switch (kind) {
    case 'service':
      return colors.info;
    case 'function':
      return colors.purple;
    case 'database':
      return colors.success;
    case 'storage':
      return colors.teal;
    case 'queue':
      return colors.warning;
    case 'cache':
      return colors.danger;
    case 'client':
      return colors.accent;
    case 'external':
      return colors.muted;
    case 'note':
      return colors.champagne;
  }
}

export const KIND_ICON: Record<NodeKind, string> = {
  service: 'server',
  database: 'database',
  queue: 'layers',
  cache: 'zap',
  client: 'monitor',
  external: 'globe',
  storage: 'hard-drive',
  function: 'square-function',
  note: 'sticky-note',
};

export const nodeTone = (n: Node): string => (n.color ? COLORS[n.color] : kindTone(n.kind));
export const nodeIcon = (n: Node): string => n.icon ?? KIND_ICON[n.kind];

export interface DiagramCanvas {
  bounds: Area;
  nodes: Map<string, Area>;
  groups: Map<string, Area>;
  edges: Route[];
  labels: (Point | null)[];
}

export function diagramCanvas(d: Diagram): DiagramCanvas {
  const groupRank = new Map(d.groups.map((g, i) => [g.id, i + 1]));
  const groupOf = new Map(d.nodes.map((n) => [n.id, n.group]));
  const rank = (n: LayoutNode) => groupRank.get(groupOf.get(n.id) ?? '') ?? 0;
  const boxes: LayoutNode[] = d.nodes.map((n) => ({ id: n.id, w: CARD_W, h: CARD_H, x: 0, y: 0 }));
  layered(boxes, d.edges, d.direction, {
    rankGap: RANK_GAP,
    nodeGap: NODE_GAP,
    order: (a, b) => rank(a) - rank(b),
    gap: (a, b) => (groupOf.get(a.id) !== groupOf.get(b.id) ? NODE_GAP + 2 * GROUP_PAD : NODE_GAP),
  });
  const nodes = new Map<string, Area>();
  d.nodes.forEach((n, i) => {
    const b = boxes[i];
    nodes.set(n.id, n.x !== undefined && n.y !== undefined ? { x: n.x, y: n.y, w: CARD_W, h: CARD_H } : { x: b.x - CARD_W / 2, y: b.y - CARD_H / 2, w: CARD_W, h: CARD_H });
  });
  const groups = new Map<string, Area>();
  for (const g of d.groups) {
    const members = union(d.nodes.filter((n) => n.group === g.id).map((n) => nodes.get(n.id)!));
    if (!members) continue;
    const box = inflate(members, GROUP_PAD);
    groups.set(g.id, { ...box, y: box.y - GROUP_HEADER, h: box.h + GROUP_HEADER });
  }
  const edges = routeEdges(nodes, d.edges, d.direction);
  const labels = placeLabels(
    edges.map((r) => r.points),
    d.edges.map((e) => (e.label ? labelSize(e.label, e.style !== 'sync') : null)),
    [...nodes.values()],
  );
  const labelAreas = d.edges.flatMap((e, i) => {
    const p = labels[i];
    if (!p || !e.label) return [];
    const s = labelSize(e.label, e.style !== 'sync');
    return [{ x: p.x - s.w / 2, y: p.y - s.h / 2, w: s.w, h: s.h }];
  });
  const routeAreas = edges.flatMap((r) => (r.points.length ? [union(r.points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!] : []));
  const content = union([...nodes.values(), ...groups.values(), ...labelAreas, ...routeAreas]) ?? { x: 0, y: 0, w: CARD_W, h: CARD_H };
  return { bounds: inflate(content, FIT_MARGIN), nodes, groups, edges, labels };
}

export function nodeCentres(d: Diagram): Map<string, Point> {
  const laid = diagramCanvas(d);
  return new Map([...laid.nodes].map(([id, a]) => [id, centre(a)]));
}

export function diagramLayout(spec: DiagramSpec): GraphLayout | null {
  const nodes: PlacedNode[] = arr<Record<string, unknown>>(spec.nodes)
    .filter((n) => n && n.id != null)
    .map((n) => {
      const label = str(n.label ?? n.id);
      const sub = str(n.tech || '');
      const icon = typeof n.icon === 'string' && n.icon ? n.icon : undefined;
      const kind = typeof n.kind === 'string' ? n.kind : undefined;
      const w = Math.min(220, Math.max(96, textWidth(clip(label, 30)) + 28, sub ? textWidth(clip(sub, 34), 11) + 24 : 0));
      return {
        id: String(n.id),
        x: 0,
        y: 0,
        w: w + (icon ? ICON_ROOM : 0),
        h: sub ? NODE_H + 10 : NODE_H,
        label,
        sub,
        shape: kind === 'database' || kind === 'storage' ? 'db' : kind === 'note' ? 'note' : kind === 'client' ? 'pill' : 'box',
        tint: n.status === 'risk' ? COLORS.red : color(n.color || (kind ? NODE_TINT[kind] : undefined), COLORS.pink),
        dashed: kind === 'external' || n.status === 'planned',
        faded: n.status === 'deprecated',
        strong: false,
        icon,
        title: [label, str(n.description || '')].filter(Boolean).join(' — '),
        group: n.group == null ? undefined : String(n.group),
      };
    });
  if (!nodes.length) return null;
  const edges = arr<Record<string, unknown>>(spec.edges)
    .filter((e) => e && e.from != null && e.to != null)
    .map((e): Record<string, unknown> & { from: string; to: string } => ({ ...e, from: String(e.from), to: String(e.to) }));
  const top = arr(spec.groups).length ? 14 : 0;
  const { width, height, back } = layered(nodes, edges, spec.direction === 'LR' ? 'LR' : 'TB');
  for (const n of nodes) n.y += top;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const bend = bends(edges, back);
  const placed: PlacedEdge[] = [];
  for (const e of edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b || a === b) continue;
    placed.push({
      ...edgeGeometry(a, b, bend(e)),
      from: e.from,
      to: e.to,
      label: str(e.label || ''),
      style: edgeStyle(e.style),
      tint: e.color ? color(e.color) : undefined,
    });
  }
  return { width, height: height + top, nodes, edges: placed, groups: groupBoxes(spec.groups, nodes) };
}

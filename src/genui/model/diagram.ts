import { makeEvent, type Change as WireChange, type GenUiEvent } from '../events';
import { tintName, type TintName } from '../palette';
import type { GenUiSurface } from '../types';
import { arr, isObject } from '../util';

export interface Editable<S, C> {
  /** Changes turning `old` into `new`, in an order `apply` accepts. */
  diff(old: S, next: S): C[];
  /** `spec` with `change`, or the reason it is refused (the spec is never changed in place). */
  apply(spec: S, change: C): S | string;
  changeValue(change: C): WireChange;
  describe(change: C, before: S, after: S): string;
  toValue(spec: S): unknown;
  extra?(base: S, working: S): [WireChange, string][];
}

export function summarize<S, C>(kind: Editable<S, C>, base: S, working: S): { changes: WireChange[]; summary: string[] } {
  let state = base;
  const changes: WireChange[] = [];
  const summary: string[] = [];
  for (const change of kind.diff(base, working)) {
    const next = kind.apply(state, change);
    if (typeof next === 'string') continue;
    changes.push(kind.changeValue(change));
    summary.push(kind.describe(change, state, next));
    state = next;
  }
  return { changes, summary };
}

export function editEvent<S, C>(
  kind: Editable<S, C>,
  surface: Pick<GenUiSurface, 'id' | 'version' | 'kind'>,
  base: S,
  working: S,
): GenUiEvent {
  const { changes, summary } = summarize(kind, base, working);
  for (const [change, line] of kind.extra?.(base, working) ?? []) {
    changes.push(change);
    summary.push(line);
  }
  return makeEvent(surface, changes, summary, kind.toValue(working));
}

export function changeEvent<S, C>(
  kind: Editable<S, C>,
  surface: Pick<GenUiSurface, 'id' | 'version' | 'kind'>,
  spec: S,
  change: C,
): GenUiEvent | null {
  const next = kind.apply(spec, change);
  if (typeof next === 'string') return null;
  const changes = [kind.changeValue(change)];
  const summary = [kind.describe(change, spec, next)];
  for (const [extra, line] of kind.extra?.(spec, next) ?? []) {
    changes.push(extra);
    summary.push(line);
  }
  return makeEvent(surface, changes, summary, kind.toValue(next));
}

export function freshId(base: string, fallback: string, taken: (id: string) => boolean): string {
  let slug = '';
  for (const c of base.toLowerCase()) {
    if (/[\p{L}\p{N}_]/u.test(c)) slug += c;
    else if (slug && !slug.endsWith('-')) slug += '-';
  }
  slug = slug.replace(/-+$/, '');
  slug = slug ? [...slug].slice(0, MAX_ID - 4).join('') : fallback;
  if (!taken(slug)) return slug;
  for (let n = 2; ; n++) if (!taken(`${slug}-${n}`)) return `${slug}-${n}`;
}

export function freshArrowId(from: string, to: string, taken: (id: string) => boolean): string {
  const base = `${from}->${to}`;
  if (!taken(base)) return base;
  for (let n = 2; ; n++) if (!taken(`${base}#${n}`)) return `${base}#${n}`;
}

export const MAX_ID = 64;
export const MAX_LABEL = 80;
export const MAX_TEXT = 1000;

export function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const s = value.trim();
  if (!s) return undefined;
  const chars = [...s];
  return chars.length <= max ? s : `${chars.slice(0, max - 1).join('')}…`;
}

export function idOf(value: unknown): string | undefined {
  const id = typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  return id ? [...id].slice(0, MAX_ID).join('') : undefined;
}

export const numberOf = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function pinOf(raw: Record<string, unknown>): { x?: number; y?: number } {
  const x = numberOf(raw.x);
  const y = numberOf(raw.y);
  return x !== undefined && y !== undefined ? { x, y } : {};
}

export const plural = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

export function put(out: Record<string, unknown>, key: string, value: unknown) {
  if (value !== undefined) out[key] = value;
}

export const NODE_KINDS = ['service', 'database', 'queue', 'cache', 'client', 'external', 'storage', 'function', 'note'] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
export const STATUSES = ['planned', 'existing', 'deprecated', 'risk'] as const;
export type Status = (typeof STATUSES)[number];
export const EDGE_STYLES = ['sync', 'async', 'data', 'dependency'] as const;
export type EdgeStyle = (typeof EDGE_STYLES)[number];
export type Direction = 'LR' | 'TB';

const MAX_NODES = 200;
const MAX_EDGES = 400;
const MAX_GROUPS = 50;

export function wireEnum<T extends string>(all: readonly T[], value: unknown): T | undefined {
  if (typeof value !== 'string') return undefined;
  const s = value.trim().toLowerCase();
  return all.find((v) => v.toLowerCase() === s);
}

export interface Node {
  id: string;
  label: string;
  kind: NodeKind;
  group?: string;
  description?: string;
  tech?: string;
  status?: Status;
  x?: number;
  y?: number;
  ref?: unknown;
  color?: TintName;
  icon?: string;
}

export interface Edge {
  id: string;
  from: string;
  to: string;
  label?: string;
  style: EdgeStyle;
  color?: TintName;
}

export interface Group {
  id: string;
  label: string;
  description?: string;
  color?: TintName;
}

export interface Diagram {
  nodes: Node[];
  edges: Edge[];
  groups: Group[];
  direction: Direction;
}

const iconOf = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const tintOf = (v: unknown) => tintName(v) ?? undefined;

export function parseDiagram(spec: unknown): Diagram {
  const raw = isObject(spec) ? spec : {};
  const groups: Group[] = [];
  for (const g of arr<Record<string, unknown>>(raw.groups).slice(0, MAX_GROUPS)) {
    const id = isObject(g) ? idOf(g.id) : undefined;
    if (!id || groups.some((x) => x.id === id)) continue;
    groups.push({ id, label: cleanText(g.label, MAX_LABEL) ?? id, description: cleanText(g.description, MAX_TEXT), color: tintOf(g.color) });
  }
  const nodes: Node[] = [];
  for (const n of arr<Record<string, unknown>>(raw.nodes).slice(0, MAX_NODES)) {
    const id = isObject(n) ? idOf(n.id) : undefined;
    if (!id || nodes.some((x) => x.id === id)) continue;
    const group = idOf(n.group);
    nodes.push({
      id,
      label: cleanText(n.label, MAX_LABEL) ?? id,
      kind: wireEnum(NODE_KINDS, n.kind) ?? 'service',
      group: group && groups.some((g) => g.id === group) ? group : undefined,
      description: cleanText(n.description, MAX_TEXT),
      tech: cleanText(n.tech, MAX_LABEL),
      status: wireEnum(STATUSES, n.status),
      ...pinOf(n),
      ref: n.ref ?? undefined,
      color: tintOf(n.color),
      icon: iconOf(n.icon),
    });
  }
  const explicit = new Set(arr<Record<string, unknown>>(raw.edges).map((e) => (isObject(e) ? idOf(e.id) : undefined)).filter(Boolean));
  const edges: Edge[] = [];
  for (const e of arr<Record<string, unknown>>(raw.edges).slice(0, MAX_EDGES)) {
    if (!isObject(e)) continue;
    const from = idOf(e.from);
    const to = idOf(e.to);
    if (!from || !to || !nodes.some((n) => n.id === from) || !nodes.some((n) => n.id === to)) continue;
    let id = idOf(e.id);
    if (id && edges.some((x) => x.id === id)) continue;
    id ??= freshArrowId(from, to, (c) => explicit.has(c) || edges.some((x) => x.id === c));
    edges.push({ id, from, to, label: cleanText(e.label, MAX_LABEL), style: wireEnum(EDGE_STYLES, e.style) ?? 'sync', color: tintOf(e.color) });
  }
  return { nodes, edges, groups, direction: raw.direction === 'TB' ? 'TB' : 'LR' };
}

function nodeValue(n: Node): Record<string, unknown> {
  const out: Record<string, unknown> = { id: n.id, label: n.label, kind: n.kind };
  put(out, 'group', n.group);
  put(out, 'description', n.description);
  put(out, 'tech', n.tech);
  put(out, 'status', n.status);
  if (n.x !== undefined && n.y !== undefined) {
    out.x = Math.round(n.x);
    out.y = Math.round(n.y);
  }
  put(out, 'ref', n.ref);
  put(out, 'color', n.color);
  put(out, 'icon', n.icon);
  return out;
}

function edgeValue(e: Edge): Record<string, unknown> {
  const out: Record<string, unknown> = { id: e.id, from: e.from, to: e.to };
  put(out, 'label', e.label);
  out.style = e.style;
  put(out, 'color', e.color);
  return out;
}

function groupValue(g: Group): Record<string, unknown> {
  const out: Record<string, unknown> = { id: g.id, label: g.label };
  put(out, 'description', g.description);
  put(out, 'color', g.color);
  return out;
}

export const diagramValue = (d: Diagram) => ({
  direction: d.direction,
  groups: d.groups.map(groupValue),
  nodes: d.nodes.map(nodeValue),
  edges: d.edges.map(edgeValue),
});

export const nodeOf = (d: Diagram, id: string) => d.nodes.find((n) => n.id === id);
export const edgeOf = (d: Diagram, id: string) => d.edges.find((e) => e.id === id);
export const groupOf = (d: Diagram, id: string) => d.groups.find((g) => g.id === id);

export const freshNodeId = (d: Diagram, base: string) => freshId(base, 'node', (id) => !!nodeOf(d, id));
export const freshGroupId = (d: Diagram, base: string) => freshId(base, 'group', (id) => !!groupOf(d, id));
export const freshEdgeId = (d: Diagram, from: string, to: string) => freshArrowId(from, to, (id) => !!edgeOf(d, id));

/** A node's fields to change: undefined = unchanged, null = cleared. */
export interface NodePatch {
  label?: string;
  kind?: NodeKind;
  group?: string | null;
  description?: string | null;
  tech?: string | null;
  status?: Status | null;
}

export type DiagramChange =
  | { op: 'move'; node: string; x: number; y: number }
  | { op: 'update_node'; node: string; patch: NodePatch }
  | { op: 'add_node'; node: Node }
  | { op: 'remove_node'; node: string }
  | { op: 'add_edge'; edge: Edge }
  | { op: 'update_edge'; edge: string; label?: string | null; style?: EdgeStyle }
  | { op: 'remove_edge'; edge: string }
  | { op: 'add_group'; group: Group }
  | { op: 'update_group'; group: string; label?: string; description?: string | null }
  | { op: 'remove_group'; group: string }
  | { op: 'set_direction'; direction: Direction };

const patchEmpty = (p: NodePatch) => Object.values(p).every((v) => v === undefined);

function diff(old: Diagram, next: Diagram): DiagramChange[] {
  const removedNodes = new Set(old.nodes.filter((n) => !nodeOf(next, n.id)).map((n) => n.id));
  const removedGroups = new Set(old.groups.filter((g) => !groupOf(next, g.id)).map((g) => g.id));
  const sameEnds = (a: Edge, b: Edge) => a.from === b.from && a.to === b.to;
  const kept = (e: Edge) => {
    const n = edgeOf(next, e.id);
    return n && sameEnds(e, n) ? n : undefined;
  };
  const out: DiagramChange[] = [];
  for (const e of old.edges) {
    const vanished = removedNodes.has(e.from) || removedNodes.has(e.to);
    if (!kept(e) && !vanished) out.push({ op: 'remove_edge', edge: e.id });
  }
  for (const n of old.nodes) if (removedNodes.has(n.id)) out.push({ op: 'remove_node', node: n.id });
  for (const g of old.groups) if (removedGroups.has(g.id)) out.push({ op: 'remove_group', group: g.id });
  for (const g of next.groups) if (!groupOf(old, g.id)) out.push({ op: 'add_group', group: g });
  for (const g of next.groups) {
    const o = groupOf(old, g.id);
    if (!o || (o.label === g.label && o.description === g.description)) continue;
    const change: DiagramChange = { op: 'update_group', group: g.id };
    if (o.label !== g.label) change.label = g.label;
    if (o.description !== g.description) change.description = g.description ?? null;
    out.push(change);
  }
  if (old.direction !== next.direction) out.push({ op: 'set_direction', direction: next.direction });
  for (const n of next.nodes) if (!nodeOf(old, n.id)) out.push({ op: 'add_node', node: n });
  const moves: DiagramChange[] = [];
  for (const n of next.nodes) {
    const o = nodeOf(old, n.id);
    if (!o) continue;
    // Removing a group already took its members out.
    const oldGroup = o.group && !removedGroups.has(o.group) ? o.group : undefined;
    const patch: NodePatch = {};
    if (o.label !== n.label) patch.label = n.label;
    if (o.kind !== n.kind) patch.kind = n.kind;
    if (oldGroup !== n.group) patch.group = n.group ?? null;
    if (o.description !== n.description) patch.description = n.description ?? null;
    if (o.tech !== n.tech) patch.tech = n.tech ?? null;
    if (o.status !== n.status) patch.status = n.status ?? null;
    if (!patchEmpty(patch)) out.push({ op: 'update_node', node: n.id, patch });
    // Unpinning can't be expressed; the UI only ever pins.
    if (n.x !== undefined && n.y !== undefined && (o.x !== n.x || o.y !== n.y)) moves.push({ op: 'move', node: n.id, x: n.x, y: n.y });
  }
  out.push(...moves);
  const updates: DiagramChange[] = [];
  for (const e of next.edges) {
    const o = edgeOf(old, e.id);
    if (!o || !sameEnds(o, e)) {
      out.push({ op: 'add_edge', edge: e });
      continue;
    }
    if (o.label === e.label && o.style === e.style) continue;
    const change: DiagramChange = { op: 'update_edge', edge: e.id };
    if (o.label !== e.label) change.label = e.label ?? null;
    if (o.style !== e.style) change.style = e.style;
    updates.push(change);
  }
  out.push(...updates);
  return out;
}

function apply(d: Diagram, change: DiagramChange): Diagram | string {
  const nodeIndex = (id: string) => d.nodes.findIndex((n) => n.id === id);
  const unknownNode = (id: string) => `unknown node "${id}"`;
  const withNode = (id: string, edit: (n: Node) => Node): Diagram | string => {
    const i = nodeIndex(id);
    if (i < 0) return unknownNode(id);
    return { ...d, nodes: d.nodes.map((n, j) => (j === i ? edit(n) : n)) };
  };
  const checkGroup = (node: string, group: string) => (groupOf(d, group) ? null : `node "${node}": group "${group}" is not in groups`);
  switch (change.op) {
    case 'move':
      return withNode(change.node, (n) => ({ ...n, x: change.x, y: change.y }));
    case 'update_node': {
      const p = change.patch;
      if (typeof p.group === 'string') {
        const bad = checkGroup(change.node, p.group);
        if (bad) return bad;
      }
      return withNode(change.node, (n) => {
        const out = { ...n };
        if (p.label !== undefined) out.label = cleanText(p.label, MAX_LABEL) ?? n.id;
        if (p.kind !== undefined) out.kind = p.kind;
        if (p.group !== undefined) out.group = p.group ?? undefined;
        if (p.description !== undefined) out.description = cleanText(p.description, MAX_TEXT);
        if (p.tech !== undefined) out.tech = cleanText(p.tech, MAX_LABEL);
        if (p.status !== undefined) out.status = p.status ?? undefined;
        return out;
      });
    }
    case 'add_node': {
      const n = change.node;
      if (!n.id.trim()) return 'a new node needs an id';
      if (nodeOf(d, n.id)) return `node "${n.id}" already exists`;
      if (d.nodes.length >= MAX_NODES) return `too many nodes (at most ${MAX_NODES})`;
      if (n.group) {
        const bad = checkGroup(n.id, n.group);
        if (bad) return bad;
      }
      return { ...d, nodes: [...d.nodes, n] };
    }
    case 'remove_node': {
      if (nodeIndex(change.node) < 0) return unknownNode(change.node);
      return {
        ...d,
        nodes: d.nodes.filter((n) => n.id !== change.node),
        edges: d.edges.filter((e) => e.from !== change.node && e.to !== change.node),
      };
    }
    case 'add_edge': {
      const e = change.edge;
      if (!e.id.trim()) return 'a new edge needs an id';
      if (edgeOf(d, e.id)) return `edge "${e.id}" already exists`;
      if (d.edges.length >= MAX_EDGES) return `too many edges (at most ${MAX_EDGES})`;
      for (const end of [e.from, e.to]) if (!nodeOf(d, end)) return `edge "${e.id}": node "${end}" does not exist`;
      return { ...d, edges: [...d.edges, e] };
    }
    case 'update_edge': {
      if (!edgeOf(d, change.edge)) return `unknown edge "${change.edge}"`;
      return {
        ...d,
        edges: d.edges.map((e) => {
          if (e.id !== change.edge) return e;
          const out = { ...e };
          if (change.label !== undefined) out.label = cleanText(change.label, MAX_LABEL);
          if (change.style !== undefined) out.style = change.style;
          return out;
        }),
      };
    }
    case 'remove_edge':
      if (!edgeOf(d, change.edge)) return `unknown edge "${change.edge}"`;
      return { ...d, edges: d.edges.filter((e) => e.id !== change.edge) };
    case 'add_group': {
      const g = change.group;
      if (!g.id.trim()) return 'a new group needs an id';
      if (groupOf(d, g.id)) return `group "${g.id}" already exists`;
      if (d.groups.length >= MAX_GROUPS) return `too many groups (at most ${MAX_GROUPS})`;
      return { ...d, groups: [...d.groups, g] };
    }
    case 'update_group': {
      if (!groupOf(d, change.group)) return `unknown group "${change.group}"`;
      return {
        ...d,
        groups: d.groups.map((g) => {
          if (g.id !== change.group) return g;
          const out = { ...g };
          if (change.label !== undefined) out.label = cleanText(change.label, MAX_LABEL) ?? g.id;
          if (change.description !== undefined) out.description = cleanText(change.description, MAX_TEXT);
          return out;
        }),
      };
    }
    case 'remove_group':
      if (!groupOf(d, change.group)) return `unknown group "${change.group}"`;
      return {
        ...d,
        groups: d.groups.filter((g) => g.id !== change.group),
        nodes: d.nodes.map((n) => (n.group === change.group ? { ...n, group: undefined } : n)),
      };
    case 'set_direction':
      return { ...d, direction: change.direction };
  }
}

function changeValue(change: DiagramChange): WireChange {
  switch (change.op) {
    case 'move':
      return { op: 'move', node: change.node, x: Math.round(change.x), y: Math.round(change.y) };
    case 'update_node': {
      const out: WireChange = { op: 'update_node', node: change.node };
      const p = change.patch;
      put(out, 'label', p.label);
      put(out, 'kind', p.kind);
      put(out, 'group', p.group);
      put(out, 'description', p.description);
      put(out, 'tech', p.tech);
      put(out, 'status', p.status);
      return out;
    }
    case 'add_node':
      return { op: 'add_node', node: nodeValue(change.node) };
    case 'remove_node':
      return { op: 'remove_node', node: change.node };
    case 'add_edge':
      return { op: 'add_edge', edge: edgeValue(change.edge) };
    case 'update_edge': {
      const out: WireChange = { op: 'update_edge', edge: change.edge };
      put(out, 'label', change.label);
      put(out, 'style', change.style);
      return out;
    }
    case 'remove_edge':
      return { op: 'remove_edge', edge: change.edge };
    case 'add_group':
      return { op: 'add_group', group: groupValue(change.group) };
    case 'update_group': {
      const out: WireChange = { op: 'update_group', group: change.group };
      put(out, 'label', change.label);
      put(out, 'description', change.description);
      return out;
    }
    case 'remove_group':
      return { op: 'remove_group', group: change.group };
    case 'set_direction':
      return { op: 'set_direction', direction: change.direction };
  }
}

function nearest(d: Diagram, id: string, centres: Map<string, { x: number; y: number }>): Node | undefined {
  const c = centres.get(id);
  if (!c) return undefined;
  let best: Node | undefined;
  let dist = Infinity;
  for (const n of d.nodes) {
    const o = centres.get(n.id);
    if (n.id === id || !o) continue;
    const h = Math.hypot(o.x - c.x, o.y - c.y);
    if (h < dist) [best, dist] = [n, h];
  }
  return best;
}

function describe(change: DiagramChange, before: Diagram, after: Diagram, centres: Map<string, { x: number; y: number }>): string {
  const label = (id: string) => (nodeOf(after, id) ?? nodeOf(before, id))?.label ?? id;
  const groupLabel = (d: Diagram, id: string) => groupOf(d, id)?.label ?? id;
  const connection = (id: string) => {
    const e = edgeOf(after, id) ?? edgeOf(before, id);
    return e ? `${label(e.from)} → ${label(e.to)}` : id;
  };
  switch (change.op) {
    case 'move': {
      const other = nearest(after, change.node, centres);
      return other ? `moved ${label(change.node)} next to ${other.label}` : `moved ${label(change.node)}`;
    }
    case 'update_node': {
      const name = label(change.node);
      const p = change.patch;
      const parts: string[] = [];
      if (p.label !== undefined) parts.push(`renamed ${nodeOf(before, change.node)?.label ?? change.node} to ${p.label}`);
      if (p.kind !== undefined) parts.push(`changed ${name}'s kind to ${p.kind}`);
      if (p.status === null) parts.push(`cleared ${name}'s status`);
      else if (p.status !== undefined) parts.push(`set ${name}'s status to ${p.status}`);
      if (p.description === null) parts.push(`cleared ${name}'s description`);
      else if (p.description !== undefined) parts.push(`updated ${name}'s description`);
      if (p.tech === null) parts.push(`cleared ${name}'s tech`);
      else if (p.tech !== undefined) parts.push(`updated ${name}'s tech to ${p.tech}`);
      if (typeof p.group === 'string') parts.push(`moved ${name} into ${groupLabel(after, p.group)}`);
      else if (p.group === null) {
        const old = nodeOf(before, change.node)?.group;
        parts.push(old ? `took ${name} out of ${groupLabel(before, old)}` : `took ${name} out of its group`);
      }
      return parts.length ? parts.join(', ') : `updated ${name}`;
    }
    case 'add_node':
      return `added ${change.node.label} (${change.node.kind})`;
    case 'remove_node': {
      const n = before.edges.filter((e) => e.from === change.node || e.to === change.node).length;
      const name = label(change.node);
      return n === 0 ? `removed ${name}` : n === 1 ? `removed ${name} (and its 1 connection)` : `removed ${name} (and its ${n} connections)`;
    }
    case 'add_edge': {
      const e = change.edge;
      return `connected ${label(e.from)} → ${label(e.to)}${e.label ? ` (label: ${e.label})` : ''}`;
    }
    case 'update_edge': {
      const link = connection(change.edge);
      const parts: string[] = [];
      if (change.label === null) parts.push(`removed the label of ${link}`);
      else if (change.label !== undefined) parts.push(`relabeled ${link} to “${change.label}”`);
      if (change.style !== undefined) parts.push(`made ${link} ${change.style}`);
      return parts.length ? parts.join(', ') : `updated ${link}`;
    }
    case 'remove_edge':
      return `disconnected ${connection(change.edge)}`;
    case 'add_group':
      return `created the group ${change.group.label}`;
    case 'update_group': {
      const old = groupLabel(before, change.group);
      const name = change.label ?? old;
      const parts: string[] = [];
      if (change.label !== undefined) parts.push(`renamed the group ${old} to ${change.label}`);
      if (change.description === null) parts.push(`cleared the description of ${name}`);
      else if (change.description !== undefined) parts.push(`updated the description of ${name}`);
      return parts.length ? parts.join(', ') : `updated the group ${name}`;
    }
    case 'remove_group': {
      const name = groupLabel(before, change.group);
      const n = before.nodes.filter((x) => x.group === change.group).length;
      return n === 0
        ? `removed the group ${name}`
        : n === 1
          ? `removed the group ${name} (its 1 node is now ungrouped)`
          : `removed the group ${name} (its ${n} nodes are now ungrouped)`;
    }
    case 'set_direction':
      return change.direction === 'LR' ? 'laid the diagram out left to right' : 'laid the diagram out top to bottom';
  }
}

export function diagramKind(centres: (d: Diagram) => Map<string, { x: number; y: number }> = () => new Map()): Editable<Diagram, DiagramChange> {
  return {
    diff,
    apply,
    changeValue,
    describe: (change, before, after) => describe(change, before, after, change.op === 'move' ? centres(after) : new Map()),
    toValue: diagramValue,
  };
}

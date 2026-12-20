export const NODE_H = 40;
export const GAP_RANK = 64;
export const GAP_NODE = 22;

export interface LayoutNode {
  id: string;
  w: number;
  h: number;
  x: number;
  y: number;
}

export interface LayoutEdge {
  from: string;
  to: string;
}

export interface Layered {
  width: number;
  height: number;
  back: Set<string>;
}

export interface LayeredOptions {
  rankGap?: number;
  nodeGap?: number;
  gap?: (a: LayoutNode, b: LayoutNode) => number;
  order?: (a: LayoutNode, b: LayoutNode) => number;
}

export function layered(nodes: LayoutNode[], edges: LayoutEdge[], direction: 'TB' | 'LR' = 'TB', options: LayeredOptions = {}): Layered {
  const rankGap = options.rankGap ?? GAP_RANK;
  const nodeGap = options.nodeGap ?? GAP_NODE;
  const between = options.gap ?? (() => nodeGap);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  const into = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to) || e.from === e.to) continue;
    out.get(e.from)!.push(e.to);
    into.get(e.to)!.push(e.from);
  }
  // Back edges: those that close a cycle in a depth-first walk.
  const back = new Set<string>();
  const seen = new Map<string, 1 | 2>(); // 1 visiting, 2 done
  const walk = (id: string) => {
    seen.set(id, 1);
    for (const to of out.get(id)!) {
      if (seen.get(to) === 1) back.add(`${id}\n${to}`);
      else if (!seen.has(to)) walk(to);
    }
    seen.set(id, 2);
  };
  for (const n of nodes) if (!into.get(n.id)!.length && !seen.has(n.id)) walk(n.id);
  for (const n of nodes) if (!seen.has(n.id)) walk(n.id);
  const rank = new Map<string, number>();
  const rankOf = (id: string, stack = new Set<string>()): number => {
    const known = rank.get(id);
    if (known !== undefined) return known;
    stack.add(id);
    let r = 0;
    for (const from of into.get(id)!) {
      if (back.has(`${from}\n${id}`) || stack.has(from)) continue;
      r = Math.max(r, rankOf(from, stack) + 1);
    }
    stack.delete(id);
    rank.set(id, r);
    return r;
  };
  for (const n of nodes) rankOf(n.id);
  const ranks: LayoutNode[][] = [];
  for (const n of nodes) (ranks[rank.get(n.id)!] ||= []).push(n);
  // A rank no node reached stays empty: drop the holes so offsets add up.
  const rows = ranks.filter(Boolean);
  const place = new Map<string, number>();
  rows.forEach((row, r) => {
    if (r > 0) {
      const mean = (n: LayoutNode) => {
        const ups = into.get(n.id)!.filter((id) => place.has(id));
        return ups.length ? ups.reduce((a, id) => a + place.get(id)!, 0) / ups.length : Infinity;
      };
      // Stable for equal means (both Infinity included), as Array.sort is.
      row.sort((a, b) => {
        const d = mean(a) - mean(b);
        return Number.isNaN(d) ? 0 : d;
      });
    }
    if (options.order) row.sort(options.order);
    row.forEach((n, i) => place.set(n.id, i));
  });
  const tb = direction !== 'LR';
  const across = (n: LayoutNode) => (tb ? n.w : n.h);
  const along = (n: LayoutNode) => (tb ? n.h : n.w);
  const rowSizes = rows.map((row) => row.reduce((a, n, i) => a + across(n) + (i ? between(row[i - 1], n) : 0), 0));
  const widest = Math.max(0, ...rowSizes);
  const depth = rows.map((row) => Math.max(...row.map(along)));
  let offset = 0;
  rows.forEach((row, r) => {
    let pos = (widest - rowSizes[r]) / 2;
    row.forEach((n, i) => {
      if (i) pos += between(row[i - 1], n);
      const a = pos + across(n) / 2;
      const b = offset + depth[r] / 2;
      n.x = tb ? a : b;
      n.y = tb ? b : a;
      pos += across(n);
    });
    offset += depth[r] + rankGap;
  });
  const total = offset - rankGap;
  return { width: tb ? widest : total, height: tb ? total : widest, back };
}
